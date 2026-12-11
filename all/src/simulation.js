import { CFG } from './config.js';
import { LEVELS } from './levels.js';
import { TAU, clamp, len, norm, rotToward, segAABB, segCircle, circleAABBPush, pushCircles, mulberry32 } from './math.js';
import { routeTo, targetFor, tacticalGoal, aimLength, attackRange, constrainCoreStep, coreObstacleRadius } from './tactics.js';
import { createDrive, resetDrive, stopDrive, stepDrive, clipDrive, sweepBodyStep } from './locomotion.js';
import { createHazard, updateHazard } from './hazard.js';
import { resetPortal, updatePortal, closePortal, spendPortal } from './portal.js';

export class Simulation{
  constructor(seed=20260){this.seed=seed;this.reset()}
  reset(){
    this.rng=mulberry32(this.seed);
    this.time=0;this.phase='combat';this.room=0;this.roomVersion=0;this.nextAttackAt=0;this.nextId=1;
    this.stats={catches:0,redirects:0,kills:0,maxCombo:0,neutralCatches:0,coreHits:0,heroHits:0,teamDamage:0,returnedTeamDamage:0,returnedCoreDamage:0,overheats:0,time:0};
    this.team={hp:CFG.team.hp,max:CFG.team.hp,flash:0};this.defeatReason=null;
    this.core={hp:CFG.core.hp,max:CFG.core.hp,x:0,z:0,radius:CFG.core.radius,flash:0};
    this.heroes=[this.mkHero(0),this.mkHero(1)];
    this.projectiles=[];this.enemies=[];this.spawnQueue=[];this.walls=[];
    this.barrel=null;this.emitter=null;this.waveIndex=0;this.waveT=1.2;this.intermissionT=0;
    this.events=[];this.failT=[0,0];this.endDelay=0;
    this.loadRoom(0,true);
  }
  mkHero(id){const h={id,x:0,z:0,px:0,pz:0,dx:id?0:1,dz:0,pdx:1,pdz:0,vx:0,vz:0,
    slot:null,releaseT:0,stun:0,immunity:0,manualAim:false,drive:createDrive(),releaseKick:0,
    squash:0,catchFlash:0,aggroT:0,moveMag:0,stepPhase:0,failFlash:0};resetPortal(h);return h;}
  loadRoom(i,first=false){
    const def=LEVELS[i];this.room=i;this.roomVersion++;
    this.walls=def.walls.map((w,k)=>({...w,id:k,broken:false}));
    this.core.x=def.core.x;this.core.z=def.core.z;
    if(!first){this.core.hp=Math.min(this.core.max,this.core.hp+CFG.core.healOnRoom);this.team.hp=Math.min(this.team.max,this.team.hp+CFG.team.healOnRoom);}
    this.core.flash=this.team.flash=0;this.failT=[0,0];
    this.projectiles.length=0;this.enemies.length=0;this.spawnQueue.length=0;
    this.waveIndex=0;this.waveT=1.2;this.phase='combat';this.nextAttackAt=this.time;
    this.emitter=createHazard(def);
    this.barrel=def.barrel?{x:def.barrel.x,z:def.barrel.z,vx:0,vz:0,radius:CFG.barrel.radius,inSlot:false,spin:0,px:def.barrel.x,pz:def.barrel.z}:null;
    for(const h of this.heroes){
      const s=def.heroSpawns[h.id];
      h.x=h.px=s.x;h.z=h.pz=s.z;h.dx=h.pdx=0;h.dz=h.pdz=-1;
      h.vx=h.vz=0;resetDrive(h.drive);h.releaseKick=0;h.slot=null;h.releaseT=0;h.stun=0;h.immunity=0;h.manualAim=false;h.squash=h.catchFlash=h.aggroT=h.moveMag=h.stepPhase=h.failFlash=0;resetPortal(h);
    }
    this.events.push({t:'roomStart',room:i,name:def.name,sub:def.sub});
  }
  ev(e){if(e.t==='portalOverheat')this.stats.overheats++;this.events.push(e)}
  addProjectile(o){
    if(this.projectiles.length>=CFG.proj.maxProj)return null;
    const p={id:this.nextId++,kind:o.kind,faction:o.faction,x:o.x,z:o.z,px:o.x,pz:o.z,
      vx:o.vx,vz:o.vz,radius:o.kind==='bomb'?CFG.proj.bombR:o.kind==='barrel'?CFG.barrel.radius:CFG.proj.orbR,
      baseDamage:o.baseDamage,baseSpeed:len(o.vx,o.vz),combo:o.combo||0,age:0,
      // Faction describes provenance/colour/combo. Returned shots are NOT safe.
      teamDamage:o.teamDamage??(o.kind==='bomb'?CFG.team.bombDamage:o.kind==='barrel'?CFG.team.barrelDamage:o.faction==='neutral'?CFG.proj.neutralTeamDmg:CFG.team.orbDamage),
      coreDamage:o.coreDamage??(o.kind==='bomb'?CFG.proj.bombCoreDmg:o.kind==='barrel'?CFG.proj.barrelCoreDmg:o.faction==='neutral'?CFG.proj.neutralCoreDmg:CFG.proj.orbCoreDmg),
      life:o.life??(o.faction==='neutral'?CFG.proj.neutralLife:0),fuse:o.kind==='bomb'?(o.fuse??CFG.proj.bombFuse):0,
      lastOwner:o.lastOwner??-1,lockUntil:o.lockUntil||0,ownerCleared:o.ownerCleared??true,dead:false,hitIds:new Set(),spin:0};
    this.projectiles.push(p);return p;
  }
  addEnemy(type,x,z){
    const c=CFG.enemy[type];
    const e={id:this.nextId++,type,x,z,px:x,pz:z,dx:0,dz:1,hp:c.hp,maxHp:c.hp,radius:c.radius,
      drive:createDrive(),state:'idle',t:0,cd:1+this.rng()*1.2,target:null,anchor:{x,z},open:false,openT:c.openEvery||0,
      flash:0,fireFlash:0,targetKey:null,targetSince:this.time,targetUntil:0,decisionAt:0,targetLoads:[0,0,0],
      navT:0,navSpeed:0,path:[],navGoal:null,relocating:false,relocateGoal:null,relocateT:0,relocateTravel:0,
      orbitSide:this.nextId%2?1:-1,chargeDir:null,rayLen:6,aimLen:5,strafeSeed:this.rng()*TAU,dead:false,kx:0,kz:0};
    this.enemies.push(e);return e;
  }
  losClear(x0,z0,x1,z1,r=.12){
    const dx=x1-x0,dz=z1-z0;
    for(const w of this.walls){if(w.broken)continue;const t=segAABB(x0,z0,dx,dz,r,w);if(t!==null&&t<1)return false}
    return true;
  }
  sectorT(p,h,dt=CFG.dt){
    const ox=h.x+h.dx*CFG.hero.deviceOff,oz=h.z+h.dz*CFG.hero.deviceOff;
    const sp=len(p.vx,p.vz);if(sp<.4)return null;
    const vnx=p.vx/sp,vnz=p.vz/sp;
    if(vnx*h.dx+vnz*h.dz>-.2)return null;
    const dx=p.vx*dt,dz=p.vz*dt;
    const n=clamp(Math.ceil(len(dx,dz)/.12)+1,2,14);
    const cosH=Math.cos(CFG.hero.catchHalf),R=CFG.hero.catchRange+p.radius;
    for(let i=0;i<=n;i++){
      const t=i/n,qx=p.x+dx*t,qz=p.z+dz*t,ax=qx-ox,az=qz-oz,d=Math.hypot(ax,az);
      if(d<=R&&(d<1e-6||(ax*h.dx+az*h.dz)/d>=cosH)&&this.losClear(ox,oz,qx,qz,p.radius))return t;
    }
    return null;
  }
  catchEligible(h,p){
    const partner=this.heroes[1-h.id];
    if(!h.active||h.stun>0)return 'inactive';
    if(p.lastOwner===h.id&&(p.ownerCleared===false||this.time<p.lockUntil))return 'lock';
    if(h.charge<=0||h.cooldown>0)return 'charge';
    if(partner.slot)return 'slot';
    return null;
  }
  doCatch(h,p){
    const partner=this.heroes[1-h.id];
    spendPortal(h,e=>this.ev(e));h.catchFlash=1;h.aggroT=3;h.squash=1;
    const combo=p.faction==='friendly'?Math.min(p.combo+1,CFG.combo.max):0;
    partner.slot={kind:p.kind,baseDamage:p.baseDamage,baseSpeed:p.baseSpeed,teamDamage:p.teamDamage,coreDamage:p.coreDamage,combo,fuse:p.fuse};
    partner.releaseT=CFG.hero.releaseDelay;partner.squash=.7;
    p.dead=true;
    this.stats.catches++;if(p.faction==='neutral')this.stats.neutralCatches++;
    if(combo>0){this.stats.maxCombo=Math.max(this.stats.maxCombo,combo);
      this.ev({t:'comboUp',x:partner.x,z:partner.z,level:combo,mult:1+CFG.combo.per*combo})}
    this.ev({t:'catch',x:p.x,z:p.z,catcher:h.id,receiver:partner.id,kind:p.kind,
      hx:h.x,hz:h.z,tx:partner.x,tz:partner.z});
  }
  failCatch(h,reason){
    if(this.time<this.failT[h.id])return;this.failT[h.id]=this.time+.9;
    h.failFlash=1;this.ev({t:'failCatch',hero:h.id,reason,x:h.x,z:h.z});
  }
  releaseDirection(h){
    const d=norm(h.dx,h.dz);
    return {dx:d.x,dz:d.z};
  }
  releaseTrace(h,maxDistance=CFG.hero.aimPreview){
    // Informational only: this query never modifies aim, damage or trajectory.
    const dir=this.releaseDirection(h),kind=h.slot?.kind||'orb';
    const fuseDistance=kind==='bomb'?CFG.proj.bombSpeed*1.2*(1+CFG.combo.speedPer*(h.slot?.combo||0))*Math.max(1.25,h.slot?.fuse??CFG.proj.bombFuse):Infinity;
    const expires=fuseDistance<=maxDistance;maxDistance=Math.min(maxDistance,fuseDistance);
    const r=kind==='bomb'?CFG.proj.bombR:kind==='barrel'?CFG.barrel.radius:CFG.proj.orbR;
    const dx=dir.dx*maxDistance,dz=dir.dz*maxDistance;
    const launch={ownerCleared:false,vx:dir.dx,vz:dir.dz};
    const circleHit=(x,z,radius)=>this.outboundContact(launch,segCircle(h.x,h.z,dx,dz,r,x,z,radius),h.x-x,h.z-z);
    let t=1,hit=null;
    const consider=(v,k,ref)=>{if(v!==null&&(v<t-1e-6||!hit&&v<=t)){t=v;hit={kind:k,ref};}};
    for(const w of this.walls)if(!w.broken&&!(kind==='barrel'&&w.breakable))consider(this.outboundContact(launch,segAABB(h.x,h.z,dx,dz,r,w),h.x-clamp(h.x,w.x-w.hw,w.x+w.hw),h.z-clamp(h.z,w.z-w.hd,w.z+w.hd)),'wall',w);
    for(const other of this.heroes)if(other!==h)consider(circleHit(other.x,other.z,CFG.hero.radius),'hero',other);
    consider(circleHit(this.core.x,this.core.z,this.core.radius),'core',this.core);
    for(const e of this.enemies){
      if(e.dead||kind==='barrel'&&!this.shieldBlocks(e,h.x,h.z))continue;
      consider(circleHit(e.x,e.z,e.radius),'enemy',e);
    }
    if(kind!=='barrel'&&this.barrel&&!this.barrel.inSlot)consider(segCircle(h.x,h.z,dx,dz,r,this.barrel.x,this.barrel.z,this.barrel.radius),'barrel',this.barrel);
    if(!hit&&expires)hit={kind:'fuse'};
    const x=h.x+dx*t,z=h.z+dz*t;
    let risk=hit?.kind==='hero'?'hero':hit?.kind==='core'?'core':null;
    if(kind==='bomb'&&hit&&!risk){
      if(this.heroes.some(p=>len(p.x-x,p.z-z)<CFG.proj.bombAoE+CFG.hero.radius&&this.blastClear(x,z,p.x,p.z)))risk='blast';
      else if(len(this.core.x-x,this.core.z-z)<CFG.proj.bombAoE+this.core.radius&&this.blastClear(x,z,this.core.x,this.core.z))risk='core';
    }
    return {...dir,length:maxDistance*t,x,z,kind:hit?.kind??null,risk};
  }
  release(h){
    const s=h.slot;if(!s)return;
    const {dx,dz}=this.releaseDirection(h);
    const speed=(s.kind==='barrel'?CFG.barrel.releaseSpeed:(s.kind==='bomb'?CFG.proj.bombSpeed*1.20:CFG.proj.returnSpeed))*(1+CFG.combo.speedPer*s.combo);
    const launched=this.addProjectile({kind:s.kind,faction:'friendly',x:h.x,z:h.z,vx:dx*speed,vz:dz*speed,
      baseDamage:s.baseDamage,teamDamage:s.teamDamage,coreDamage:s.coreDamage,combo:s.combo,fuse:s.kind==='bomb'?Math.max(1.25,s.fuse??CFG.proj.bombFuse):undefined,lastOwner:h.id,ownerCleared:false,lockUntil:this.time+CFG.proj.selfLock});
    if(!launched){h.releaseT=0;return;} // keep the slot until a pool position is free
    h.slot=null;h.squash=1;h.releaseKick=1;this.stats.redirects++;
    this.ev({t:'release',x:h.x,z:h.z,hero:h.id,kind:s.kind,dx,dz,combo:s.combo});
  }
  stunHero(h,fromX,fromZ,power=1,damage=CFG.team.orbDamage,source=null){
    if(h.immunity>0||!this.isLive())return false;
    const d=norm(h.x-fromX,h.z-fromZ);
    h.stun=CFG.hero.stunTime;h.immunity=CFG.hero.stunImmunity;resetDrive(h.drive);
    h.vx=d.x*CFG.hero.knockback*power;h.vz=d.z*CFG.hero.knockback*power;
    closePortal(h,true);h.squash=1;h.moveMag=0;this.stats.heroHits++;
    this.ev({t:'heroStun',x:h.x,z:h.z,hero:h.id,dx:d.x,dz:d.z,power,faction:source});
    if(damage>0)this.damageTeam(damage,h.x,h.z,source);
    return true;
  }
  isLive(){return this.phase==='combat'||this.phase==='intermission'}
  defeat(reason,x,z){if(!this.isLive())return;this.phase='defeat';this.defeatReason=reason;this.endDelay=1.2;if(this.emitter){this.emitter.active=false;this.emitter.aim=null;}this.projectiles.length=0;for(const h of this.heroes){closePortal(h,true);h.slot=null;h.releaseT=0;}this.ev({t:'defeat',reason,x,z});}
  damageTeam(amount,x,z,source=null){
    if(!this.isLive())return;
    const dealt=Math.min(this.team.hp,amount);this.team.hp-=dealt;this.team.flash=1;this.stats.teamDamage+=dealt;
    if(source==='friendly')this.stats.returnedTeamDamage+=dealt;
    this.ev({t:'teamHit',amount:dealt,hp:this.team.hp,x,z,faction:source});
    if(this.team.hp<=0)this.defeat('team',x,z);
  }
  damageCore(amount,x,z,source=null){
    if(!this.isLive())return;
    const dealt=Math.min(this.core.hp,amount);this.core.hp-=dealt;this.core.flash=1;this.stats.coreHits++;
    if(source==='friendly')this.stats.returnedCoreDamage+=dealt;
    this.ev({t:'coreHit',x:this.core.x,z:this.core.z,amount:dealt,hp:this.core.hp,faction:source});
    if(this.core.hp<=0)this.defeat('core',this.core.x,this.core.z);
  }
  shieldBlocks(e,fromX,fromZ){
    if(e.type!=='shield'||e.open)return false;
    const d=norm(fromX-e.x,fromZ-e.z);
    return d.x*e.dx+d.z*e.dz>Math.cos(CFG.enemy.shield.halfArc);
  }
  damageEnemy(e,amount,fromX,fromZ,opts={}){
    if(e.dead)return 0;
    if(this.shieldBlocks(e,fromX,fromZ)){this.ev({t:'blockedShield',x:e.x,z:e.z,enemy:e.id});return 0}
    e.hp-=amount;e.flash=1;
    this.ev({t:'hitEnemy',x:e.x,z:e.z,enemy:e.id,amount,kind:opts.kind||'orb',faction:opts.faction||'friendly'});
    if(e.hp<=0){e.dead=true;this.stats.kills++;this.ev({t:'enemyDie',x:e.x,z:e.z,type:e.type,enemy:e.id})}
    return amount;
  }
  blastClear(x,z,tx,tz){
    const dx=tx-x,dz=tz-z;for(const w of this.walls){if(w.broken)continue;const t=segAABB(x,z,dx,dz,0,w);if(t!==null&&t<.999)return false;}return true;
  }
  explodeProjectile(p,x=p.x,z=p.z){
    const mult=1+CFG.combo.per*p.combo;
    this.explode(x,z,p.faction,p.baseDamage*mult,{teamDamage:p.teamDamage*mult,coreDamage:p.coreDamage*mult});
  }
  explode(x,z,faction,baseDamage,damage={}){
    const R=CFG.proj.bombAoE;
    this.ev({t:'explosion',x,z,faction,radius:R});
    if(faction!=='hostile'){
      for(const e of this.enemies){
        if(e.dead)continue;
        const d=len(e.x-x,e.z-z);
        if(d<R+e.radius&&this.blastClear(x,z,e.x,e.z))this.damageEnemy(e,baseDamage*(1-.4*clamp(d/R,0,1)),x,z,{kind:'bomb',faction});
      }
    }
    {
      let hitTeam=false;
      for(const h of this.heroes){const d=len(h.x-x,h.z-z);if(d<R+CFG.hero.radius&&this.blastClear(x,z,h.x,h.z)&&this.stunHero(h,x,z,1.3,0,faction))hitTeam=true;}
      if(hitTeam)this.damageTeam(damage.teamDamage??CFG.team.bombDamage,x,z,faction);
      const dc=len(this.core.x-x,this.core.z-z);
      if(dc<R+this.core.radius&&this.blastClear(x,z,this.core.x,this.core.z))this.damageCore(damage.coreDamage??CFG.proj.bombCoreDmg,x,z,faction);
    }
    if(this.barrel&&!this.barrel.inSlot){
      const b=this.barrel,d=len(b.x-x,b.z-z);
      if(d<R+1.2&&this.blastClear(x,z,b.x,b.z)){const n=norm(b.x-x,b.z-z),f=6*(1-clamp(d/(R+1.2),0,1));b.vx+=n.x*f;b.vz+=n.z*f;
        this.ev({t:'barrelPush',x:b.x,z:b.z})}
    }
    for(const p of this.projectiles){
      if(p.dead||p.kind!=='bomb')continue;
      if(len(p.x-x,p.z-z)<R&&this.blastClear(x,z,p.x,p.z))p.fuse=Math.min(p.fuse,.12);
    }
  }
  updateHero(h,cmd,dt){
    h.px=h.x;h.pz=h.z;h.pdx=h.dx;h.pdz=h.dz;
    h.squash=Math.max(0,h.squash-dt*4);h.catchFlash=Math.max(0,h.catchFlash-dt*3);h.releaseKick=Math.max(0,h.releaseKick-dt*8);
    h.failFlash=Math.max(0,h.failFlash-dt*2);h.aggroT=Math.max(0,h.aggroT-dt);
    h.immunity=Math.max(0,h.immunity-dt);
    updatePortal(h,cmd.catch,dt,e=>this.ev(e));
    if(h.stun>0){
      h.stun=Math.max(0,h.stun-dt);h.moveMag=0;
      const decay=Math.exp(-CFG.hero.knockbackDrag*dt), travel=(1-decay)/CFG.hero.knockbackDrag;
      h.x+=h.vx*travel;h.z+=h.vz*travel;h.vx*=decay;h.vz*=decay;
      this.collideHero(h);return;
    }
    h.vx=h.vz=0;
    let mx=cmd.mx,mz=cmd.mz;const ml=len(mx,mz);
    if(ml>1){mx/=ml;mz/=ml}
    h.manualAim=!!cmd.turn;
    if(cmd.aim&&len(cmd.aim.x,cmd.aim.z)>.01){const a=norm(cmd.aim.x,cmd.aim.z);h.dx=a.x;h.dz=a.z}
    else if(cmd.turn){const a=Math.atan2(h.dz,h.dx)+clamp(cmd.turn,-1,1)*CFG.hero.manualTurnRate*dt;h.dx=Math.cos(a);h.dz=Math.sin(a)}
    else if(h.active){
      if(ml>.15){const r=rotToward(h.dx,h.dz,mx,mz,CFG.hero.catchTurnRate*dt);h.dx=r.x;h.dz=r.z}
    }else if(ml>.15){
      const r=rotToward(h.dx,h.dz,mx,mz,CFG.hero.turnRate*dt);h.dx=r.x;h.dz=r.z;
    }
    const sp=CFG.hero.speed*(h.active?CFG.hero.catchSpeed:1);
    const travel=stepDrive(h.drive,mx*sp,mz*sp,CFG.hero,dt),before={x:h.x,z:h.z};
    h.x+=travel.x;h.z+=travel.z;
    this.collideHero(h);
    clipDrive(h.drive,travel,{x:h.x-before.x,z:h.z-before.z},dt);
    h.moveMag=Math.min(1,len(h.x-before.x,h.z-before.z)/(sp*dt));
    h.stepPhase+=len(h.x-before.x,h.z-before.z)*2.4;
  }
  collideHero(h){
    const r=CFG.hero.radius,def=LEVELS[this.room];
    h.x=clamp(h.x,-def.hx+r,def.hx-r);h.z=clamp(h.z,-def.hz+r,def.hz-r);
    for(const w of this.walls){if(!w.broken)circleAABBPush(h,r,w)}
    pushCircles(h,r,this.core,this.core.radius,1);
    const other=this.heroes[1-h.id];pushCircles(h,r,other,CFG.hero.radius,.5);
    for(const e of this.enemies){if(!e.dead)pushCircles(h,r,e,e.radius,1)}
    if(this.barrel&&!this.barrel.inSlot){
      const b=this.barrel,before={x:h.x,z:h.z};
      if(pushCircles(h,r,b,b.radius,.25)){
        const push=norm(b.x-h.x,b.z-h.z),hv=len(h.x-before.x,h.z-before.z);
        b.vx+=push.x*(1.6+hv*30);b.vz+=push.z*(1.6+hv*30);
        const bs=len(b.vx,b.vz);if(bs>3.4){b.vx*=3.4/bs;b.vz*=3.4/bs}
      }
    }
    for(const w of this.walls){if(!w.broken)circleAABBPush(h,r,w);}
    h.x=clamp(h.x,-def.hx+r,def.hx-r);h.z=clamp(h.z,-def.hz+r,def.hz-r);
  }
  pickTarget(e){
    const ref=e.targetKey===2?this.core:this.heroes[e.targetKey];
    const current=ref?{x:ref.x,z:ref.z,kind:e.targetKey===2?'core':'hero',ref,key:e.targetKey}:null;
    if(current&&(this.time<e.decisionAt||this.time<e.targetUntil))return current;
    e.decisionAt=this.time+CFG.ai.decisionInterval;
    const target=targetFor(this,e);
    if(target.key!==e.targetKey){
      e.targetKey=target.key;e.targetSince=this.time;e.targetUntil=this.time+CFG.ai.targetCommit;
      e.navT=0;e.navGoal=null;e.relocateGoal=null;
    }
    return target;
  }
  navigate(e,target,range,speed,dt){
    e.navT-=dt;
    if(e.relocating)e.relocateT+=dt;
    if(e.navT<=0){
      e.navT=.55;
      if(e.relocating&&!e.relocateGoal)e.relocateGoal=tacticalGoal(this,e,target,range,{relocate:true,side:e.orbitSide});
      e.navGoal=e.relocating?e.relocateGoal:tacticalGoal(this,e,target,range);
      e.path=routeTo(this,e,e.navGoal);
    }
    const C=CFG.enemy[e.type];
    while(e.path.length&&len(e.path[0].x-e.x,e.path[0].z-e.z)<(e.path.length>1?.12:len(e.drive.vx,e.drive.vz)<.12?.045:.001))e.path.shift();
    let tx=0,tz=0,finalDistance=Infinity;
    if(e.path.length){
      const p=e.path[0],distance=len(p.x-e.x,p.z-e.z),v=norm(p.x-e.x,p.z-e.z);
      let goalSpeed=speed;
      if(e.path.length===1){
        finalDistance=distance;
        goalSpeed=Math.min(speed,Math.sqrt(2*C.braking*Math.max(0,distance-.025)));
      }else{
        const next=e.path[1],out=norm(next.x-p.x,next.z-p.z),alignment=clamp(v.x*out.x+v.z*out.z,-1,1);
        const cornerSpeed=speed*Math.max(.28,Math.sqrt((1+alignment)*.5));
        goalSpeed=Math.min(speed,Math.sqrt(cornerSpeed*cornerSpeed+2*C.braking*distance));
      }
      tx=v.x*goalSpeed;tz=v.z*goalSpeed;
    }
    const before={x:e.x,z:e.z},travel=stepDrive(e.drive,tx,tz,C,dt);
    // A final endpoint may be reached within this fixed step. Do not overshoot,
    // then steer back and forth around it on the next path refresh.
    const distance=len(travel.x,travel.z);
    if(distance>finalDistance){travel.x*=finalDistance/distance;travel.z*=finalDistance/distance;stopDrive(e.drive,dt);}
    this.moveEnemy(e,travel.x/dt,travel.z/dt,dt);
    clipDrive(e.drive,travel,{x:e.x-before.x,z:e.z-before.z},dt);
    e.navSpeed=len(e.drive.vx,e.drive.vz);
    if(e.relocating)e.relocateTravel+=len(e.x-before.x,e.z-before.z);
    if(e.relocating&&((!e.path.length&&e.relocateTravel>=CFG.ai.relocateMin*.75)||e.relocateT>=CFG.ai.relocateMaxTime)){
      e.relocating=false;e.relocateGoal=null;e.navT=0;
    }
  }
  finishEnemyAttack(e){
    // Recent fire saturates a target for a few seconds. Decisions remain
    // committed during a windup; a different target is considered afterwards.
    if(e.targetKey!==null)e.targetLoads[e.targetKey]=Math.min(6,e.targetLoads[e.targetKey]+1.7);
    e.decisionAt=this.time;e.targetUntil=Math.min(e.targetUntil,this.time+CFG.ai.targetCommit*.5);
    e.relocating=e.type!=='rammer';e.relocateGoal=null;e.relocateT=0;e.relocateTravel=0;e.navT=0;
  }
  beginAim(e,target){
    const r=e.type==='bomber'?CFG.proj.bombR:CFG.proj.orbR;
    if(this.time<this.nextAttackAt||len(e.drive.vx,e.drive.vz)>.25||!this.losClear(e.x,e.z,target.x,target.z,r))return false;
    const d=norm(target.x-e.x,target.z-e.z);if(len(d.x,d.z)<.5||d.x*e.dx+d.z*e.dz<.965)return false;
    e.dx=d.x;e.dz=d.z;e.aimLen=aimLength(this,e,d.x,d.z);e.state='aim';e.t=0;e.targetKey=target.key;e.navSpeed=0;stopDrive(e.drive);
    this.nextAttackAt=this.time+CFG.attackSpacing;return true;
  }
  moveEnemy(e,vx,vz,dt){
    const before={x:e.x,z:e.z},coreStep=constrainCoreStep(this,e,before,vx*dt,vz*dt,dt);
    const step=sweepBodyStep(before,coreStep.x,coreStep.z,e.radius,this.walls);
    e.x+=step.x;e.z+=step.z;
    const def=LEVELS[this.room];
    const staticResolve=()=>{
      e.x=clamp(e.x,-def.hx+e.radius,def.hx-e.radius);e.z=clamp(e.z,-def.hz+e.radius,def.hz-e.radius);
      for(const w of this.walls){if(!w.broken)circleAABBPush(e,e.radius,w);}
    };
    staticResolve();
    pushCircles(e,e.radius,this.core,this.core.radius,1);
    for(const h of this.heroes)pushCircles(e,e.radius,h,CFG.hero.radius,1);
    for(const o of this.enemies){if(o!==e&&!o.dead)pushCircles(e,e.radius,o,o.radius,1);}
    // Body separation can also push a gun towards the reactor. Guard the whole
    // resulting step, then reapply static collision so recovery cannot cross cover.
    const coreGuarded=constrainCoreStep(this,e,before,e.x-before.x,e.z-before.z,dt);
    const guarded=sweepBodyStep(before,coreGuarded.x,coreGuarded.z,e.radius,this.walls);
    e.x=before.x+guarded.x;e.z=before.z+guarded.z;
    staticResolve();
    e.x=clamp(e.x,-def.hx+e.radius,def.hx-e.radius);e.z=clamp(e.z,-def.hz+e.radius,def.hz-e.radius);
    // At a cover/standoff intersection, the final wall slide can re-enter the
    // clearance circle. Reject only that conflicting step; never snap a body
    // across cover to satisfy the other constraint.
    const clearance=coreObstacleRadius(this,e)+e.radius;
    if(clearance>this.core.radius+e.radius+1e-6&&len(before.x-this.core.x,before.z-this.core.z)>=clearance-1e-6&&len(e.x-this.core.x,e.z-this.core.z)<clearance-1e-6){
      e.x=before.x;e.z=before.z;
    }
  }
  faceToward(e,x,z,rate,dt){const r=rotToward(e.dx,e.dz,x-e.x,z-e.z,rate*dt);e.dx=r.x;e.dz=r.z}
  fireOrb(e,tx,ty,speed){
    const d=norm(tx-e.x,ty-e.z);
    const off=e.radius+.2;if(!this.losClear(e.x,e.z,e.x+d.x*off,e.z+d.z*off,CFG.proj.orbR))return;
    if(!this.addProjectile({kind:'orb',faction:'hostile',x:e.x+d.x*off,z:e.z+d.z*off,
      vx:d.x*speed,vz:d.z*speed,baseDamage:CFG.proj.orbDmg}))return;
    e.fireFlash=1;this.ev({t:'enemyFire',x:e.x,z:e.z,type:e.type,enemy:e.id,targetKey:e.targetKey,dx:e.dx,dz:e.dz});
  }
  updateEnemy(e,dt){
    e.px=e.x;e.pz=e.z;e.flash=Math.max(0,e.flash-dt*4);e.fireFlash=Math.max(0,e.fireFlash-dt*6);
    for(let i=0;i<e.targetLoads.length;i++)e.targetLoads[i]=Math.max(0,e.targetLoads[i]-dt*.12);
    e.kx*=Math.pow(.01,dt);e.kz*=Math.pow(.01,dt);
    if((e.state==='idle'||e.state==='recover')&&len(e.kx,e.kz)>1e-4)this.moveEnemy(e,e.kx,e.kz,dt);
    const C=CFG.enemy[e.type];
    if(e.state!=='idle')stopDrive(e.drive,dt);
    if(e.type!=='rammer'){
      // A shield remains a defense unit; it only fires during a visible opening.
      if(e.type==='shield'){
        e.openT-=dt;
        if(e.openT<=0&&e.state!=='aim'){e.open=!e.open;e.openT=e.open?C.openTime:C.openEvery;this.ev({t:e.open?'shieldOpen':'shieldClose',x:e.x,z:e.z});}
      }
      if(e.type==='shield'&&e.open)stopDrive(e.drive,dt);
      e.t+=dt;e.cd=Math.max(0,e.cd-dt);
      if(e.state==='aim'){
        if(e.t>=C.telegraph){
          if(e.type==='bomber'){
            const off=e.radius+.3,sp=CFG.proj.bombSpeed;
            if(this.losClear(e.x,e.z,e.x+e.dx*off,e.z+e.dz*off,CFG.proj.bombR)&&this.addProjectile({kind:'bomb',faction:'hostile',x:e.x+e.dx*off,z:e.z+e.dz*off,vx:e.dx*sp,vz:e.dz*sp,baseDamage:CFG.proj.bombDmg})){
              e.fireFlash=1;this.ev({t:'enemyFire',x:e.x,z:e.z,type:e.type,enemy:e.id,targetKey:e.targetKey,dx:e.dx,dz:e.dz});}
          }else{this.fireOrb(e,e.x+e.dx*10,e.z+e.dz*10,CFG.proj.orbSpeed*(e.type==='shield'?.86:1));
            if(e.type==='shield')e.openT=Math.max(e.openT,C.counterWindow);}
          this.finishEnemyAttack(e);
          e.state='recover';e.t=0;e.cd=C.fireCd*(.94+this.rng()*.12);
        }return;
      }
      // Plant the firing chassis long enough for a close cooperative return.
      // Flanking belongs between attacks, never an instant dodge after firing.
      if(e.state==='recover'){if(e.t<(e.type==='shield'?.34:CFG.ai.responseHold))return;e.state='idle';}
      const tg=this.pickTarget(e);e.targetKey=tg.key;
      const range=e.type==='shooter'?C.range:e.type==='bomber'?C.keepDist:C.holdDist;
      if(e.type!=='shield'||!e.open)this.navigate(e,tg,range,e.type==='shooter'?C.strafe:C.speed,dt);
      this.faceToward(e,tg.x,tg.z,e.type==='shield'?C.turnRate:4.2,dt);
      const d=len(tg.x-e.x,tg.z-e.z);
      if(e.cd<=0&&d<=range*1.35&&!e.relocating&&(e.type!=='shield'||e.open))this.beginAim(e,tg);
    }else{
      e.t+=dt;
      if(e.state==='idle'){
        const tg=this.pickTarget(e);e.targetKey=tg.key;
        this.navigate(e,tg,4.6,C.strafe,dt);
        this.faceToward(e,tg.x,tg.z,4,dt);e.cd-=dt;
        const dh=len(tg.x-e.x,tg.z-e.z),dd=norm(tg.x-e.x,tg.z-e.z);
        if(e.cd<=0&&len(e.drive.vx,e.drive.vz)<.35&&dh<7.5&&dh>1.3&&dd.x*e.dx+dd.z*e.dz>.965&&this.time>=this.nextAttackAt&&this.losClear(e.x,e.z,tg.x,tg.z,e.radius)){
          e.state='telegraph';e.t=0;e.navSpeed=0;stopDrive(e.drive);e.chargeDir=dd;e.dx=dd.x;e.dz=dd.z;
          e.rayLen=attackRange(this,e,dd.x,dd.z,C.chargeSpeed*C.chargeTime,e.radius);
          this.nextAttackAt=this.time+CFG.attackSpacing;
          this.finishEnemyAttack(e);
          this.ev({t:'rammerTelegraph',x:e.x,z:e.z});
        }
      }else if(e.state==='telegraph'){
        if(e.t>=C.telegraph){e.state='charge';e.t=0;this.ev({t:'rammerCharge',x:e.x,z:e.z})}
      }else if(e.state==='charge'){
        const step=C.chargeSpeed*dt,dx=e.chargeDir.x*step,dz=e.chargeDir.z*step;
        let bestT=1,hitKind=null,hitRef=null;
        for(const w of this.walls){if(w.broken)continue;const t=segAABB(e.x,e.z,dx,dz,e.radius,w);if(t!==null&&t<bestT){bestT=t;hitKind='wall';hitRef=w}}
        for(const h of this.heroes){const t=segCircle(e.x,e.z,dx,dz,e.radius,h.x,h.z,CFG.hero.radius);if(t!==null&&t<bestT){bestT=t;hitKind='hero';hitRef=h}}
        {const t=segCircle(e.x,e.z,dx,dz,e.radius,this.core.x,this.core.z,this.core.radius);if(t!==null&&t<bestT){bestT=t;hitKind='core'}}
        if(this.barrel&&!this.barrel.inSlot){const t=segCircle(e.x,e.z,dx,dz,e.radius,this.barrel.x,this.barrel.z,this.barrel.radius);
          if(t!==null&&t<bestT){bestT=t;hitKind='barrel'}}
        e.x+=dx*bestT;e.z+=dz*bestT;
        if(hitKind){
          if(hitKind==='hero')this.stunHero(hitRef,e.x-e.chargeDir.x*.1,e.z-e.chargeDir.z*.1,1.4,CFG.team.ramDamage);
          if(hitKind==='core')this.damageCore(C.coreDmg,e.x,e.z);
          if(hitKind==='barrel'){const b=this.barrel;b.vx+=e.chargeDir.x*8;b.vz+=e.chargeDir.z*8;this.ev({t:'barrelPush',x:b.x,z:b.z})}
          this.ev({t:'rammerCrash',x:e.x,z:e.z,kind:hitKind});
          e.state='recover';e.t=0;
        }else if(e.t>=C.chargeTime){e.state='recover';e.t=0}
      }else if(e.state==='recover'){
        if(e.t>=C.recover){e.state='idle';e.navT=0;e.cd=C.cd*(.94+this.rng()*.12)}
      }
    }
  }
  updateProjectile(p,dt){
    p.px=p.x;p.pz=p.z;p.age+=dt;p.spin+=len(p.vx,p.vz)*dt*2;
    if(p.faction==='neutral'&&p.age>p.life){p.dead=true;this.ev({t:'fizzle',x:p.x,z:p.z,kind:p.kind});return}
    if(p.kind==='bomb'){p.fuse-=dt;if(p.fuse<=0){p.dead=true;this.explodeProjectile(p);return}}
    this.sweepProjectile(p,dt);
    this.updateOwnerClearance(p);
  }
  updateOwnerClearance(p){
    if(p.ownerCleared)return;
    const owner=this.heroes[p.lastOwner];
    // One-way geometric exception, only while leaving the issuing collider.
    // It never suppresses a blast, a teammate hit or a later return to owner.
    if(!owner||len(p.x-owner.x,p.z-owner.z)>p.radius+CFG.hero.radius+1e-6)p.ownerCleared=true;
  }
  outboundContact(p,t,nx,nz){
    // A large object begins inside the portal chassis. Initial rear/tangent
    // overlap must not hit a body it is leaving; front contacts still count.
    if(t!==null&&t<=1e-8&&p.ownerCleared===false&&nx*nx+nz*nz>1e-8&&nx*p.vx+nz*p.vz>=0)return null;
    return t;
  }
  settleBarrel(p,x,z){
    const n=norm(p.vx,p.vz),bx=x-n.x*.035,bz=z-n.z*.035;
    this.barrel={x:bx,z:bz,vx:0,vz:0,radius:CFG.barrel.radius,inSlot:false,spin:p.spin,px:bx,pz:bz};
    this.ev({t:'barrelStop',x:bx,z:bz});
  }
  sweepProjectile(p,dt){
    if(dt<=1e-10)return;
    this.updateOwnerClearance(p);
    const dx=p.vx*dt,dz=p.vz*dt;
    const circleHit=(x,z,r)=>this.outboundContact(p,segCircle(p.x,p.z,dx,dz,p.radius,x,z,r),p.x-x,p.z-z);
    let bestT=2,bestKind=null,bestRef=null;const barrelHits=[];
    const consider=(t,kind,ref,prio)=>{
      if(t===null)return;
      if(t<bestT-1e-4||(Math.abs(t-bestT)<=1e-4&&prio<(bestKind==='catch'?0:1))){bestT=t;bestKind=kind;bestRef=ref}
    };
    let catchHero=null,catchT=null,catchFail=null;
    for(const h of this.heroes){
      const t=this.sectorT(p,h,dt);
      if(t===null)continue;
      const fail=this.catchEligible(h,p);
      if(!fail){
        if(catchT===null||t<catchT-1e-4||(Math.abs(t-catchT)<=1e-4&&h.id<catchHero.id)){catchT=t;catchHero=h}
      }else if(fail!=='inactive'&&fail!=='lock'){if(!catchFail||t<catchFail.t)catchFail={h,fail,t}}
    }
    if(catchHero!==null)consider(catchT,'catch',catchHero,0);
    for(const w of this.walls){if(w.broken)continue;consider(this.outboundContact(p,segAABB(p.x,p.z,dx,dz,p.radius,w),p.x-clamp(p.x,w.x-w.hw,w.x+w.hw),p.z-clamp(p.z,w.z-w.hd,w.z+w.hd)),'wall',w,1)}
    for(const h of this.heroes){
      if(p.lastOwner===h.id&&!p.ownerCleared)continue;
      consider(circleHit(h.x,h.z,CFG.hero.radius),'hero',h,1);
    }
    consider(circleHit(this.core.x,this.core.z,this.core.radius),'core',null,1);
    if(p.faction==='friendly'||p.faction==='neutral'){
      if(p.kind==='barrel'&&p.faction==='friendly'){
        for(const e of this.enemies){
          if(e.dead||p.hitIds.has(e.id))continue;
          const t=circleHit(e.x,e.z,e.radius);
          if(t!==null)barrelHits.push({e,t});
        }
      }else{
        for(const e of this.enemies){if(!e.dead)consider(circleHit(e.x,e.z,e.radius),'enemy',e,1)}
      }
    }
    if(p.kind!=='barrel'&&this.barrel&&!this.barrel.inSlot)consider(segCircle(p.x,p.z,dx,dz,p.radius,this.barrel.x,this.barrel.z,this.barrel.radius),'pushBarrel',null,1);
    if(p.kind==='barrel'&&p.faction==='friendly'){
      barrelHits.sort((a,b)=>a.t-b.t||a.e.id-b.e.id);
      for(const {e,t} of barrelHits){if(t>=bestT||e.dead)continue;p.hitIds.add(e.id);
        const dealt=this.damageEnemy(e,p.baseDamage*(1+CFG.combo.per*p.combo),p.x,p.z,{kind:'barrel'});
        if(!dealt){bestT=t;bestKind='barrelBlocked';bestRef=e;break;}
        if(e.type!=='shield'){e.kx+=p.vx*.14;e.kz+=p.vz*.14;}this.ev({t:'barrelHit',x:e.x,z:e.z});}
    }
    if(catchFail&&catchHero===null&&catchFail.t<=bestT)this.failCatch(catchFail.h,catchFail.fail);
    if(bestKind===null){p.x+=dx;p.z+=dz;return}
    const ix=p.x+dx*bestT,iz=p.z+dz*bestT;
    if(bestKind==='catch'){p.x=ix;p.z=iz;this.doCatch(bestRef,p);return}
    p.x=ix;p.z=iz;p.dead=true;
    const mult=1+CFG.combo.per*p.combo;
    if(bestKind==='wall'){
      if(p.kind==='bomb')this.explodeProjectile(p,ix,iz);
      else if(p.kind==='barrel'){
        if(bestRef.breakable){bestRef.broken=true;p.dead=false;p.vx*=.6;p.vz*=.6;
          this.ev({t:'wallBreak',x:bestRef.x,z:bestRef.z});
          // Consume only the remaining time, sweeping again after each break.
          this.sweepProjectile(p,dt*(1-bestT));
        }
        else this.settleBarrel(p,ix,iz);
      }
      else this.ev({t:'fizzle',x:ix,z:iz,kind:p.kind,faction:p.faction});
    }
    else if(bestKind==='hero'){
      if(p.kind==='bomb')this.explodeProjectile(p,ix,iz);
      else{
        this.stunHero(bestRef,ix-p.vx*.1,iz-p.vz*.1,p.kind==='barrel'?1.25:1,p.teamDamage*mult,p.faction);
        if(p.kind==='barrel')this.settleBarrel(p,ix,iz);
        else this.ev({t:'fizzle',x:ix,z:iz,kind:'orb',faction:p.faction});
      }
    }
    else if(bestKind==='core'){
      if(p.kind==='bomb')this.explodeProjectile(p,ix,iz);
      else{
        this.damageCore(p.coreDamage*mult,ix,iz,p.faction);
        if(p.kind==='barrel')this.settleBarrel(p,ix,iz);
        else this.ev({t:'fizzle',x:ix,z:iz,kind:'orb',faction:p.faction});
      }
    }
    else if(bestKind==='enemy'){
      if(p.kind==='bomb')this.explodeProjectile(p,ix,iz);
      else this.damageEnemy(bestRef,p.baseDamage*mult,ix-p.vx*.1,iz-p.vz*.1,{kind:'orb',faction:p.faction});
    }
    else if(bestKind==='barrelBlocked'){
      this.settleBarrel(p,ix,iz);
    }
    else if(bestKind==='pushBarrel'){
      if(p.kind==='bomb'){this.explodeProjectile(p,ix,iz);return;}
      const b=this.barrel,n=norm(p.vx,p.vz);b.vx+=n.x*3;b.vz+=n.z*3;
      this.ev({t:'barrelPush',x:b.x,z:b.z});this.ev({t:'fizzle',x:ix,z:iz,kind:p.kind,faction:p.faction});
    }
  }
  updateBarrel(dt){
    const b=this.barrel;if(!b||b.inSlot)return;
    b.px=b.x;b.pz=b.z;
    const sp=len(b.vx,b.vz);if(sp<1e-8)return;
    const ns=Math.max(0,sp-CFG.barrel.friction*dt);b.vx*=ns/sp;b.vz*=ns/sp;
    if(ns<1e-8)return;
    const dx=b.vx*dt,dz=b.vz*dt;
    let t=1,kind=null,ref=null,normal=null;
    const pick=(hit,k,obj,n=null)=>{if(hit!==null&&(hit<t-1e-6||Math.abs(hit-t)<=1e-6&&k==='catch'&&kind!=='catch')){t=hit;kind=k;ref=obj;normal=n;}};
    // Reject an initial contact if the barrel is already moving away from it.
    for(const w of this.walls){if(w.broken)continue;
      const hit=segAABB(b.x,b.z,dx,dz,b.radius,w);if(hit===null)continue;
      const ax=(b.x+dx*hit-w.x)/(w.hw+b.radius),az=(b.z+dz*hit-w.z)/(w.hd+b.radius);
      const n=Math.abs(ax)>Math.abs(az)?{x:Math.sign(ax)||1,z:0}:{x:0,z:Math.sign(az)||1};
      if(hit<=1e-8&&dx*n.x+dz*n.z>=0)continue;pick(hit,'wall',w,n);
    }
    const solid=(o,r)=>{const hit=segCircle(b.x,b.z,dx,dz,b.radius,o.x,o.z,r);if(hit===null)return;
      let n=norm(b.x+dx*hit-o.x,b.z+dz*hit-o.z);if(len(n.x,n.z)<.5)n=norm(-dx,-dz);
      if(hit<=1e-8&&dx*n.x+dz*n.z>=0)return;pick(hit,'solid',o,n);
    };
    solid(this.core,this.core.radius);
    for(const e of this.enemies)if(!e.dead)solid(e,e.radius);
    for(const h of this.heroes)solid(h,CFG.hero.radius);
    const fake={x:b.x,z:b.z,vx:b.vx,vz:b.vz,radius:b.radius,lastOwner:-1,lockUntil:0,faction:'loose',kind:'barrel',baseDamage:CFG.proj.barrelDmg,baseSpeed:CFG.barrel.releaseSpeed,combo:0};
    if(ns>CFG.barrel.catchMin)for(const h of this.heroes){const hit=this.sectorT(fake,h);if(hit!==null&&!this.catchEligible(h,fake))pick(hit,'catch',h);}
    b.x+=dx*t;b.z+=dz*t;b.spin+=ns*dt*2*t;
    if(kind==='catch'){fake.x=b.x;fake.z=b.z;this.doCatch(ref,fake);b.inSlot=true;return;}
    if(kind==='wall'&&ref.breakable){ref.broken=true;b.vx*=.6;b.vz*=.6;this.ev({t:'wallBreak',x:ref.x,z:ref.z});return;}
    if(normal){const dot=b.vx*normal.x+b.vz*normal.z;if(dot<0){b.vx-=1.4*dot*normal.x;b.vz-=1.4*dot*normal.z;}
      b.vx*=.75;b.vz*=.75;b.x+=normal.x*.004;b.z+=normal.z*.004;}
  }
  updateEmitter(dt){updateHazard(this,dt);}
  updateWaves(dt){
    const def=LEVELS[this.room];
    if(this.phase!=='combat')return;
    if(this.waveIndex<def.waves.length){
      const alive=this.enemies.some(e=>!e.dead);
      if(!alive&&this.spawnQueue.length===0){
        this.waveT-=dt;
        if(this.waveT<=0){
          const wave=def.waves[this.waveIndex];
          for(const s of wave)this.spawnQueue.push({...s,t:CFG.spawnTelegraph+s.delay});
          this.waveIndex++;this.waveT=2.2;
          this.ev({t:'waveStart',wave:this.waveIndex,total:def.waves.length});
        }
      }
    }
    for(const s of this.spawnQueue){
      s.t-=dt;
      if(s.t<=0&&!s.done){s.done=true;this.addEnemy(s.type,s.x,s.z);this.ev({t:'enemySpawn',x:s.x,z:s.z,type:s.type})}
    }
    this.spawnQueue=this.spawnQueue.filter(s=>!s.done);
    if(this.waveIndex>=def.waves.length&&this.enemies.length===0&&this.spawnQueue.length===0){
      if(this.room<LEVELS.length-1){
        this.phase='intermission';this.intermissionT=CFG.intermission;this.projectiles.length=0;for(const h of this.heroes){h.slot=null;h.releaseT=0;}if(this.emitter){this.emitter.aim=null;this.emitter.active=false;}
        this.ev({t:'roomCleared',room:this.room});
      }else{
        this.phase='victory';this.endDelay=1.4;this.projectiles.length=0;for(const h of this.heroes){h.slot=null;h.releaseT=0;closePortal(h,true);}if(this.emitter){this.emitter.aim=null;this.emitter.active=false;}
        this.ev({t:'victory',x:this.core.x,z:this.core.z});
      }
    }
  }
  step(dt,cmds){
    this.time+=dt;this.stats.time=this.time;
    if(this.phase==='defeat'||this.phase==='victory'){
      this.endDelay=Math.max(0,this.endDelay-dt);
      for(const h of this.heroes){h.px=h.x;h.pz=h.z;h.releaseKick=Math.max(0,h.releaseKick-dt*8);h.squash=Math.max(0,h.squash-dt*4);h.stun=Math.max(0,h.stun-dt);h.immunity=Math.max(0,h.immunity-dt);h.catchFlash=Math.max(0,h.catchFlash-dt*3)}
      return;
    }
    if(this.phase==='intermission'){
      this.intermissionT-=dt;
      if(this.intermissionT<=0)this.loadRoom(this.room+1);
    }
    for(const h of this.heroes)this.updateHero(h,cmds[h.id],dt);
    for(const h of this.heroes)if(this.phase==='combat'&&h.slot){h.releaseT-=dt;if(h.releaseT<=0)this.release(h);}
    for(const e of this.enemies){if(!this.isLive())break;if(!e.dead)this.updateEnemy(e,dt);}
    this.enemies=this.enemies.filter(e=>!e.dead);
    this.updateEmitter(dt);
    for(const p of this.projectiles){if(!this.isLive())break;if(!p.dead)this.updateProjectile(p,dt);}
    this.projectiles=this.projectiles.filter(p=>!p.dead);
    if(this.isLive())this.updateBarrel(dt);
    this.core.flash=Math.max(0,this.core.flash-dt*3);this.team.flash=Math.max(0,this.team.flash-dt*3);
    this.updateWaves(dt);
  }
}
