import { CFG } from './config.js';
import { LEVELS, getLevelDef } from './levels.js';
import { ENCOUNTERS, getEncounterDef, getEncounterForLevel, resolveEncounter } from './encounters.js';
import { createObjectiveState, objectiveContacts } from './objectives.js';
import { createEncounterDirector, canBeginEnemyAttack, holdActSpawn } from './encounter-director.js';
import { validateGameContent } from './content-validation.js';
import { filterControlCommand } from './control-policy.js';
import { createOperation, getOperationControlPolicy, getOperationAction, stepOperationCinematic, collectOperationEdges, applyOperationSupport, applyOperationInteractions, stepOperationWork, stepOperationClock, cargoReady, cancelOperationBoarding, operationShieldContact } from './operation.js';
import { RUN_NODES, createRunState, getRunNode, completeRunEncounter, applyRunCommand, cancelRunDeparture, arriveActStop } from './run.js';
import { ACT_NODES, getActNode, ACT_REPAIR_KIT_TIME } from './act.js';
import { actEncounter, actLevel } from './act-encounters.js';
import { TAU, clamp, len, norm, rotToward, segAABB, segCircle, circleAABBPush, pushCircles, mulberry32 } from './math.js';
import { routeTo, targetFor, tacticalGoal, aimLength, attackRange, constrainCoreStep, coreObstacleRadius } from './tactics.js';
import { createDrive, resetDrive, stopDrive, stepDrive, clipDrive, sweepBodyStep, sweepHeroBoost, bodyMotionPosition, movingBodyContact } from './locomotion.js';
import { createHazard, updateHazard } from './hazard.js';
import { resetPortal, updatePortal, closePortal, spendPortal } from './portal.js';
import { stepProjectiles, traceProjectileContact, traceProjectilePairContact } from './projectiles.js';
import { updateAim, resolvedAimDirection, payloadSpeed, returnedShotSpecs } from './aim.js';
import { rigDrive, rigPortal, RIG_TUNING, steerRig, stepSentry } from './rig.js';
import { createTutorial, updateTutorial, recordTutorialEvent, updateTutorialEnemy } from './tutorial.js';
import { resetHeroAbility, updateHeroAbility, finishHeroAbilityStep, interruptHeroAbility } from './hero-abilities.js';
import { getEffectiveUpgrades } from './upgrades.js';

validateGameContent({levels:LEVELS,encounters:ENCOUNTERS,nodes:RUN_NODES});

export class Simulation{
  constructor(seed=20260,options={}){this.seed=seed;this.actOne=options.actOne===true;this.tutorialEnabled=options.tutorial??false;this.operationsEnabled=options.operations??true;this.reset()}
  reset(){
    this.rng=mulberry32(this.seed);
    this.time=0;this.phase='combat';this.room=0;this.roomVersion=0;this.nextAttackAt=0;this.nextId=1;
    this.stats={catches:0,redirects:0,manualReleases:0,autoReleases:0,absorbed:0,projectileClashes:0,kills:0,maxCombo:0,neutralCatches:0,coreHits:0,heroHits:0,teamDamage:0,returnedTeamDamage:0,returnedCoreDamage:0,overheats:0,time:0};
    this.defeatReason=null;this.stats.repairs=0;
    this.run=createRunState(this.seed,this.actOne&&this.operationsEnabled);
    this.heroMotions=new Map();this.projectileElapsed=null;
    this.core={hp:CFG.core.hp,max:CFG.core.hp,x:0,z:0,radius:CFG.core.radius,flash:0};
    this.heroes=[this.mkHero(0),this.mkHero(1)];
    this.projectiles=[];this.enemies=[];this.spawnQueue=[];this.walls=[];
    this.barrel=null;this.emitter=null;this.waveIndex=0;this.waveT=1.2;
    this.events=[];this.failT=[0,0];this.endDelay=0;
    this.loadRoom(0,true);
  }
  // Read-only totals for run statistics. Damage and repairs always use a seat.
  get team(){
    const [a,b]=this.heroes;
    return {hp:a.hp+b.hp,max:a.maxHp+b.maxHp};
  }
  mkHero(id){const h={id,x:0,z:0,px:0,pz:0,dx:id?0:1,dz:0,pdx:1,pdz:0,vx:0,vz:0,
    hp:CFG.hero.hp,maxHp:CFG.hero.hp,downed:false,repairT:0,repairShieldT:0,
    slot:null,releaseT:0,chargeReadyT:0,pendingRelease:false,chargeWarned:false,actionHeld:false,controlBlocked:false,
    stun:0,immunity:0,manualAim:false,drive:createDrive(),releaseKick:0,
    squash:0,catchFlash:0,aggroT:0,moveMag:0,stepPhase:0,failFlash:0};resetPortal(h);resetHeroAbility(this,h);return h;}
  getLevel(){
    if(this.run?.act===1)return actLevel(this.run,getActNode(this.run.battleId??'crash'));
    return getLevelDef(this.levelId)??LEVELS[this.room];
  }
  getControlPolicy(){return getOperationControlPolicy(this);}
  getOperationAction(seat,edgeAccepted=false){return getOperationAction(this,seat,edgeAccepted);}
  getEncounter(){
    if(this.run?.act===1){
      const current=getActNode(this.run.battleId??'crash');
      const encounter=actEncounter(this.run,current),level=this.getLevel(),cached=this.actBattle;
      if(cached?.node===current&&cached.encounter===encounter&&cached.level===level)return cached.data;
      this.actBattle={node:current,encounter,level,data:resolveEncounter(encounter,level,current)};
      return this.actBattle.data;
    }
    const level=this.getLevel(),node=getRunNode(this.run?.currentNodeId);
    const authored=getEncounterDef(node?.encounterId);
    const encounter=authored?.levelId===level.id?authored:getEncounterForLevel(level.id);
    return resolveEncounter(encounter,level,node);
  }
  loadNode(nodeId){
    const node=getRunNode(nodeId,this.run);
    if(!node)throw new RangeError('Unknown expedition node: '+nodeId);
    if(this.run.act===1){
      if(!node.b)return arriveActStop(this,node);
      return this.loadRoom(LEVELS.findIndex(l=>l.id===node.levelId),false,node.id);
    }
    const levelId=getEncounterDef(node.encounterId)?.levelId;
    this.loadRoom(LEVELS.findIndex(level=>level.id===levelId),false,node.id);
  }
  // The legacy second argument remains accepted by isolated combat fixtures.
  // Loading only creates an encounter; rewards and repairs are never applied here.
  loadRoom(i,first=false,nodeId=null){
    let def=LEVELS[i];if(!def)throw new RangeError('Unknown arena: '+i);
    const act=this.run.act===1,travelling=this.phase==='travel',current=getRunNode(this.run.currentNodeId,this.run);
    const matches=n=>act?n?.levelId===def.id:getEncounterDef(n?.encounterId)?.levelId===def.id;
    const node=nodeId?getRunNode(nodeId,this.run):matches(current)?current:(act?ACT_NODES:RUN_NODES).find(matches);
    if(!node||!matches(node))throw new RangeError('Arena does not match expedition node');
    if(act){
      const {flags}=this.run;
      this.run.station=null;this.run.proposals=[null,null];this.run.battleId=node.id;
      flags.fastRepair=!!(flags.kit||(flags.mail&&node.id==='nav'));flags.kit=false;
      def=actLevel(this.run,node);
    }
    this.run.currentNodeId=node.id;this.run.selectedNodeId=null;this.run.ready=[false,false];this.run.result=null;this.run.travelT=0;
    this.room=i;this.levelId=def.id;this.roomVersion++;
    this.walls=def.walls.map((w,k)=>({...w,id:k,broken:false}));
    this.core.x=this.core.px=def.core.x;this.core.z=this.core.pz=def.core.z;
    this.core.dx=this.core.pdx=def.operation.dock.dx;this.core.dz=this.core.pdz=def.operation.dock.dz;
    this.core.flash=0;this.failT=[0,0];
    this.projectiles.length=0;this.enemies.length=0;this.spawnQueue.length=0;
    this.waveIndex=0;this.waveT=1.2;this.phase='combat';this.nextAttackAt=this.time;
    this.emitter=createHazard(def);
    this.barrel=def.barrel?{x:def.barrel.x,z:def.barrel.z,vx:0,vz:0,radius:CFG.barrel.radius,inSlot:false,spin:0,px:def.barrel.x,pz:def.barrel.z}:null;
    for(const h of this.heroes){
      const s=def.heroSpawns[h.id];
      h.downed=h.hp<=0;h.repairT=h.repairShieldT=0;
      if(act){h.repairTime=this.run.flags.fastRepair?ACT_REPAIR_KIT_TIME:CFG.repair.duration;h.chassisYaw=h.prevChassisYaw=Math.PI;h.fieldAge=0;}
      h.x=h.px=s.x;h.z=h.pz=s.z;h.dx=h.pdx=0;h.dz=h.pdz=-1;
      h.vx=h.vz=0;resetDrive(h.drive);h.releaseKick=0;h.slot=null;h.releaseT=0;h.chargeReadyT=0;h.pendingRelease=false;h.chargeWarned=false;h.actionHeld=false;h.controlBlocked=false;h.stun=0;h.immunity=0;h.manualAim=false;h.squash=h.catchFlash=h.aggroT=h.moveMag=h.stepPhase=h.failFlash=0;resetPortal(h);
      resetHeroAbility(this,h);
      if(travelling){h.needsRelease=true;h.portalState='release';}
    }
    const encounter=this.getEncounter();
    this.tutorial=this.tutorialEnabled?createTutorial(encounter):null;
    this.operation=this.operationsEnabled?createOperation(this):null;
    if(this.operation){this.operation.task=createObjectiveState(this);this.operation.director=createEncounterDirector(this);
      this.operation.armor={available:getEffectiveUpgrades(this).armorPlate,uses:0};}
    this.heroMotions.clear();
    this.events.push({t:'roomStart',room:i,nodeId:node.id,name:encounter.name,sub:encounter.sub});
  }
  clearEncounter(){
    this.projectiles.length=0;this.enemies.length=0;this.spawnQueue.length=0;
    for(const h of this.heroes){
      h.px=h.x;h.pz=h.z;h.pdx=h.dx;h.pdz=h.dz;h.vx=h.vz=0;resetDrive(h.drive);
      h.slot=null;h.releaseT=0;h.chargeReadyT=0;h.pendingRelease=false;h.chargeWarned=false;
      h.stun=h.immunity=h.moveMag=h.releaseKick=h.catchFlash=h.squash=0;closePortal(h,true);
      interruptHeroAbility(this,h,'encounter');h.portalSuppressed=false;
    }
    if(this.emitter){this.emitter.active=false;this.emitter.aim=null;}
    if(this.barrel){this.barrel.vx=this.barrel.vz=0;this.barrel.px=this.barrel.x;this.barrel.pz=this.barrel.z;}
  }
  runCommand(seat,command){return applyRunCommand(this,seat,command);}
  cancelDeparture(){return cancelOperationBoarding(this)||cancelRunDeparture(this);}
  ev(e){
    if(e.t==='portalOverheat')this.stats.overheats++;
    if(e.t==='projectileClash')this.stats.projectileClashes++;
    this.events.push(e);recordTutorialEvent(this,e);
  }
  addProjectile(o){
    if(this.projectiles.length>=CFG.proj.maxProj)return null;
    const p={id:this.nextId++,kind:o.kind,faction:o.faction,x:o.x,z:o.z,px:o.x,pz:o.z,
      vx:o.vx,vz:o.vz,radius:o.kind==='bomb'?CFG.proj.bombR:o.kind==='barrel'?CFG.barrel.radius:CFG.proj.orbR,
      baseDamage:o.baseDamage,baseSpeed:len(o.vx,o.vz),combo:o.combo||0,age:0,
      // Faction describes provenance/colour/combo. Returned shots are NOT safe.
      teamDamage:o.teamDamage??(o.kind==='bomb'?CFG.team.bombDamage:o.kind==='barrel'?CFG.team.barrelDamage:o.faction==='neutral'?CFG.proj.neutralTeamDmg:CFG.team.orbDamage),
      coreDamage:o.coreDamage??(o.kind==='bomb'?CFG.proj.bombCoreDmg:o.kind==='barrel'?CFG.proj.barrelCoreDmg:o.faction==='neutral'?CFG.proj.neutralCoreDmg:CFG.proj.orbCoreDmg),
      life:o.life??(o.faction==='neutral'?CFG.proj.neutralLife:0),fuse:o.kind==='bomb'?(o.fuse??CFG.proj.bombFuse):0,
      lastOwner:o.lastOwner??-1,lockUntil:o.lockUntil||0,ownerCleared:o.ownerCleared??true,dead:false,hitIds:new Set(),spin:0,
      pierceRemaining:o.pierceRemaining??0,splitBranch:!!o.splitBranch,splitDamageScale:o.splitDamageScale??1,
      volleyId:o.volleyId??null,siblingCleared:o.volleyId==null,
      brakeUsed:false,brakeT:0,brakeDuration:0,brakeScale:1};
    p.intrinsicPayload={...(o.intrinsicPayload??{baseDamage:p.baseDamage,baseSpeed:p.baseSpeed,teamDamage:p.teamDamage,coreDamage:p.coreDamage})};
    this.projectiles.push(p);return p;
  }
  addEnemy(type,x,z){
    const c=CFG.enemy[type];
    const e={id:this.nextId++,type,x,z,px:x,pz:z,dx:0,dz:1,pdx:0,pdz:1,hp:c.hp,maxHp:c.hp,radius:c.radius,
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
    if(h.downed||!h.active||h.stun>0||h.slot||h.portalSuppressed)return 'inactive';
    if(p.lastOwner===h.id&&(p.ownerCleared===false||this.time<p.lockUntil))return 'lock';
    if(h.charge<=0||h.cooldown>0)return 'charge';
    return null;
  }
  doCatch(h,p){
    if(h.downed)return false;
    const partner=this.heroes[1-h.id];
    // Sample before spending the last energy. A valid interception may
    // overheat the field and still earn a timed transfer.
    const relay=h.active&&rigPortal(this,h)==='relay'&&(p.faction==='hostile'||p.faction==='neutral')&&h.fieldAge<=RIG_TUNING.relayWindow+1e-8;
    spendPortal(h,p.kind,e=>this.ev(e));
    h.catchFlash=1;h.aggroT=3;h.squash=1;
    // A valid interception never overwrites a partner's loaded shot. Excess
    // energy is dissipated; a physical container is placed back in the world.
    if(partner.slot||partner.downed){
      p.dead=true;if(p.kind==='barrel')this.settleBarrel(p,p.x,p.z);
      this.stats.absorbed++;
      this.ev({t:'catchAbsorbed',hero:h.id,catcher:h.id,receiver:partner.id,kind:p.kind,x:p.x,z:p.z,offline:partner.downed});
      return false;
    }
    const combo=p.faction==='friendly'?Math.min(p.combo+1,CFG.combo.max):relay?1:0;
    const intrinsic=p.intrinsicPayload??{baseDamage:p.baseDamage,baseSpeed:p.baseSpeed,teamDamage:p.teamDamage,coreDamage:p.coreDamage};
    partner.slot={kind:p.kind,...intrinsic,intrinsicPayload:{...intrinsic},splitBranch:!!p.splitBranch,
      splitDamageScale:p.splitDamageScale??1,combo,fuse:p.fuse};
    partner.releaseT=rigPortal(this,partner)==='capacitor'?RIG_TUNING.capacitorTime:CFG.hero.releaseDelay;
    if(this.run.act===1){partner.slot.holdTime=partner.releaseT;partner.slot.relay=relay;}
    partner.chargeReadyT=CFG.hero.receiveTime;
    partner.pendingRelease=false;partner.chargeWarned=false;partner.squash=.7;
    closePortal(partner,partner.actionHeld);
    if(p.kind==='barrel'&&this.barrel)this.barrel.inSlot=true;
    p.dead=true;
    this.stats.catches++;if(p.faction==='neutral')this.stats.neutralCatches++;
    if(combo>0){this.stats.maxCombo=Math.max(this.stats.maxCombo,combo);
      this.ev({t:'comboUp',x:partner.x,z:partner.z,level:combo,mult:1+CFG.combo.per*combo})}
    this.ev({t:'catch',x:p.x,z:p.z,catcher:h.id,receiver:partner.id,kind:p.kind,
      hx:h.x,hz:h.z,hdx:h.dx,hdz:h.dz,tx:partner.x,tz:partner.z,tdx:partner.dx,tdz:partner.dz});
    this.ev({t:'receive',x:partner.x,z:partner.z,hero:partner.id,kind:p.kind});
    return true;
  }
  failCatch(h,reason){
    if(this.time<this.failT[h.id])return;this.failT[h.id]=this.time+.9;
    h.failFlash=1;this.ev({t:'failCatch',hero:h.id,reason,x:h.x,z:h.z});
  }
  releaseDirection(h){return resolvedAimDirection(this,h);}
  releaseTrace(h,maxDistance=CFG.hero.aimPreview){
    const branches=returnedShotSpecs(this,h).map(spec=>this.releaseBranchTrace(h,spec,maxDistance));
    return {...branches[0],branches};
  }
  releaseBranchTrace(h,spec,maxDistance=CFG.hero.aimPreview){
    // Informational only: this query never modifies aim, damage or trajectory.
    const dir={dx:spec.dx,dz:spec.dz,assisted:spec.assisted,angle:spec.angle},kind=spec.kind,speed=spec.speed;
    const fuseDistance=kind==='bomb'?speed*Math.max(1.25,h.slot?.fuse??CFG.proj.bombFuse):Infinity;
    const expires=fuseDistance<=maxDistance;maxDistance=Math.min(maxDistance,fuseDistance);
    const horizon=maxDistance/speed,traceEpsilon=1e-9, fractionEpsilon=horizon>0?traceEpsilon/horizon:0;
    const r=kind==='bomb'?CFG.proj.bombR:kind==='barrel'?CFG.barrel.radius:CFG.proj.orbR;
    const dx=dir.dx*maxDistance,dz=dir.dz*maxDistance;
    const launch={ownerCleared:false,vx:dir.dx,vz:dir.dz};
    const circleHit=(x,z,radius)=>this.outboundContact(launch,segCircle(h.x,h.z,dx,dz,r,x,z,radius),h.x-x,h.z-z);
    let t=1,hit=null;
    const consider=(v,k,ref)=>{if(v!==null&&(v<t-fractionEpsilon||!hit&&v<=t)){t=v;hit={kind:k,ref};}};
    consider(operationShieldContact(this,{x:h.x,z:h.z,vx:dir.dx*speed,vz:dir.dz*speed,radius:r},horizon),'supportShield',this.operation?.shield);
    for(const w of this.walls)if(!w.broken&&!(kind==='barrel'&&w.breakable))consider(this.outboundContact(launch,segAABB(h.x,h.z,dx,dz,r,w),h.x-clamp(h.x,w.x-w.hw,w.x+w.hw),h.z-clamp(h.z,w.z-w.hd,w.z+w.hd)),'wall',w);
    for(const other of this.heroes)if(other.id!==h.id&&!other.downed)consider(circleHit(other.x,other.z,CFG.hero.radius),'hero',other);
    consider(circleHit(this.core.x,this.core.z,this.core.radius),'core',this.core);
    let pierce=spec.pierceRemaining??0;const hits=[];
    const enemyContacts=this.enemies.filter(e=>!e.dead).map(e=>({e,t:circleHit(e.x,e.z,e.radius)}))
      .filter(contact=>contact.t!==null).sort((a,b)=>a.t-b.t||a.e.id-b.e.id);
    for(const {e,t:contactT} of enemyContacts){
      if(kind==='barrel'&&!this.shieldBlocks(e,h.x,h.z))continue;
      if(kind==='orb'&&pierce>0&&!this.shieldBlocks(e,h.x,h.z)&&contactT<t-fractionEpsilon){
        pierce--;hits.push({x:h.x+dx*contactT,z:h.z+dz*contactT,enemy:e.id,fraction:contactT});continue;
      }
      consider(contactT,'enemy',e);
    }
    for(const contact of objectiveContacts(this,{x:h.x,z:h.z,vx:dir.dx*speed,vz:dir.dz*speed,radius:r,dead:false},horizon))consider(contact.fraction,'objective',contact.ref);
    if(kind!=='barrel'&&this.barrel&&!this.barrel.inSlot)consider(segCircle(h.x,h.z,dx,dz,r,this.barrel.x,this.barrel.z,this.barrel.radius),'barrel',this.barrel);
    if(!hit&&expires)hit={kind:'fuse'};
    if(horizon>0)for(const p of this.projectiles){
      if(p.dead)continue;
      const time=traceProjectilePairContact({x:h.x,z:h.z,vx:dir.dx*speed,vz:dir.dz*speed,radius:r,age:0},p,horizon);
      if(time===null)continue;
      const v=time/horizon;
      // Physical contacts win equal-time ties; a clash beats fuse expiry.
      if(hit&&v>=t-fractionEpsilon&&!(hit.kind==='fuse'&&Math.abs(v-t)<=fractionEpsilon))continue;
      const stop=traceProjectileContact(this,p,Math.max(time,traceEpsilon));
      if(stop&&(stop.time<time-traceEpsilon||
        stop.time<=time+traceEpsilon&&stop.kind!=='fuse'&&stop.kind!=='expired'))continue;
      t=v;hit={kind:'clash',ref:p};
    }
    const x=h.x+dx*t,z=h.z+dz*t;
    let risk=hit?.kind==='hero'?'hero':hit?.kind==='core'?'core':null;
    if(kind==='bomb'&&hit&&hit.kind!=='clash'&&hit.kind!=='supportShield'&&!risk){
      if(this.heroes.some(p=>!p.downed&&len(p.x-x,p.z-z)<CFG.proj.bombAoE+CFG.hero.radius&&this.blastClear(x,z,p.x,p.z)))risk='blast';
      else if(len(this.core.x-x,this.core.z-z)<CFG.proj.bombAoE+this.core.radius&&this.blastClear(x,z,this.core.x,this.core.z))risk='core';
    }
    return {...dir,length:maxDistance*t,x,z,kind:hit?.kind??null,risk,hits:hits.filter(contact=>contact.fraction<=t)};
  }
  release(h,reason='manual'){
    const s=h.slot;if(!s||h.stun>0||h.downed)return false;
    const direction=this.releaseDirection(h),{dx,dz}=direction,specs=returnedShotSpecs(this,h,direction);
    // A divided release is atomic: a full pool cannot lose half the payload.
    if(this.projectiles.length+specs.length>CFG.proj.maxProj){h.releaseT=0;return false;}
    const volleyId=specs.length>1?this.nextId:null;
    for(const spec of specs)this.addProjectile({...spec,faction:'friendly',x:h.x,z:h.z,vx:spec.dx*spec.speed,vz:spec.dz*spec.speed,
      fuse:s.kind==='bomb'?Math.max(1.25,s.fuse??CFG.proj.bombFuse):undefined,lastOwner:h.id,ownerCleared:false,
      lockUntil:this.time+CFG.proj.selfLock,volleyId});
    h.slot=null;h.releaseT=0;h.chargeReadyT=0;h.pendingRelease=false;h.chargeWarned=false;
    closePortal(h,h.actionHeld);h.squash=1;h.releaseKick=1;this.stats.redirects++;
    if(reason==='overload')this.stats.autoReleases++;else this.stats.manualReleases++;
    this.ev({t:'release',x:h.x,z:h.z,hero:h.id,kind:s.kind,dx,dz,combo:s.combo,reason,automatic:reason==='overload',
      branches:specs.map(spec=>({dx:spec.dx,dz:spec.dz}))});
    return true;
  }
  heroPositionAt(h,time){const motion=this.heroMotions?.get(h.id);return motion&&Number.isFinite(time)?bodyMotionPosition(motion,time):{x:h.x,z:h.z};}
  stunHero(h,fromX,fromZ,power=1,damage=CFG.team.orbDamage,source=null,impactTime=this.projectileElapsed){
    if(h.downed||h.immunity>0||!this.isLive()||this.tutorial?.safeRules&&source==='friendly')return false;
    const motion=this.heroMotions?.get(h.id);
    if(motion&&Number.isFinite(impactTime)){
      const pose=bodyMotionPosition(motion,impactTime);h.x=pose.x;h.z=pose.z;
      motion.until=Math.min(motion.until,Math.max(0,impactTime));
    }
    interruptHeroAbility(this,h,'stun');
    const d=norm(h.x-fromX,h.z-fromZ);
    h.stun=CFG.hero.stunTime;h.immunity=CFG.hero.stunImmunity;resetDrive(h.drive);
    h.vx=d.x*CFG.hero.knockback*power;h.vz=d.z*CFG.hero.knockback*power;
    closePortal(h,true);h.squash=1;h.moveMag=0;this.stats.heroHits++;
    this.ev({t:'heroStun',x:h.x,z:h.z,hero:h.id,dx:d.x,dz:d.z,power,faction:source});
    if(damage>0)this.damageHero(h,damage,source);
    return true;
  }
  isLive(){return this.phase==='combat'&&(!this.operation||this.operation.phase==='working'||this.operation.phase==='boarding')}
  defeat(reason,x,z){if(!this.isLive())return;this.phase='defeat';this.defeatReason=reason;this.endDelay=1.2;if(this.emitter){this.emitter.active=false;this.emitter.aim=null;}this.projectiles.length=0;for(const h of this.heroes){closePortal(h,true);h.slot=null;h.releaseT=0;interruptHeroAbility(this,h,'defeat');}this.ev({t:'defeat',reason,x,z});}
  damageHero(h,amount,source=null){
    if(!this.isLive()||h.downed||h.repairShieldT>0||!(amount>0)||this.tutorial?.safeRules&&source==='friendly')return;
    const dealt=Math.min(h.hp,amount);h.hp-=dealt;this.stats.teamDamage+=dealt;
    if(source==='friendly')this.stats.returnedTeamDamage+=dealt;
    this.ev({t:'teamHit',hero:h.id,amount:dealt,hp:h.hp,x:h.x,z:h.z,faction:source});
    if(h.hp>0)return;
    h.downed=true;h.repairT=0;
    interruptHeroAbility(this,h,'downed');closePortal(h,true);resetDrive(h.drive);
    h.stun=h.immunity=h.vx=h.vz=h.moveMag=h.releaseKick=h.aggroT=h.catchFlash=0;
    h.manualAim=h.pendingRelease=h.chargeWarned=h.portalSuppressed=false;
    if(h.slot?.kind==='barrel')this.settleBarrel({vx:0,vz:0,spin:0},h.x,h.z);
    h.slot=null;h.releaseT=h.chargeReadyT=0;
    if(this.operation?.boarded)this.operation.boarded[h.id]=false;
    this.ev({t:'heroDown',hero:h.id,x:h.x,z:h.z});
    if(this.heroes.every(hero=>hero.downed))this.defeat('team',h.x,h.z);
  }
  // Use the same proximity and sight test for authoritative ticks and HUD hints.
  repairStatus(h){
    const partner=this.heroes[1-h.id],dx=partner.x-h.x,dz=partner.z-h.z;
    if(!h.downed||partner.downed||len(dx,dz)>CFG.repair.radius)return 'away';
    if(!this.losClear(h.x,h.z,partner.x,partner.z,.04)||
      segCircle(h.x,h.z,dx,dz,.04,this.core.x,this.core.z,this.core.radius)!==null)return 'blocked';
    return partner.stun>0||partner.controlBlocked?'paused':'repairing';
  }
  stepRepair(dt){
    const h=this.heroes.find(hero=>hero.downed);if(!h)return;
    const status=this.repairStatus(h);
    if(status==='paused')return;
    if(status!=='repairing'){h.repairT=0;return;}
    const partner=this.heroes[1-h.id],tuning=CFG.repair;
    h.repairT+=dt;
    if(h.repairT+1e-8<(h.repairTime??tuning.duration))return;
    if(this.run?.flags?.fastRepair){
      this.run.flags.fastRepair=false;
      for(const pilot of this.heroes)pilot.repairTime=tuning.duration;
    }
    h.hp=Math.min(h.maxHp,tuning.hp);h.downed=false;h.repairT=0;
    h.immunity=h.repairShieldT=tuning.shieldTime;
    h.controlBlocked=false;h.squash=.65;
    closePortal(h,h.actionHeld);
    this.stats.repairs++;
    this.ev({t:'heroRepaired',hero:h.id,by:partner.id,x:h.x,z:h.z,hp:h.hp});
  }
  damageCore(amount,x,z,source=null){
    if(!this.isLive()||this.tutorial?.safeRules&&source==='friendly')return;
    if(amount>0&&this.operation?.armor?.available){
      this.operation.armor.available=false;this.operation.armor.uses++;
      this.ev({t:'coreArmorHit',x:this.core.x,z:this.core.z,amount,faction:source});return;
    }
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
    this.ev({t:'hitEnemy',x:e.x,z:e.z,enemy:e.id,amount,kind:opts.kind||'orb',faction:opts.faction||'friendly',hero:opts.hero});
    if(e.hp<=0){e.dead=true;this.stats.kills++;this.ev({t:'enemyDie',x:e.x,z:e.z,type:e.type,enemy:e.id})}
    return amount;
  }
  blastClear(x,z,tx,tz){
    const dx=tx-x,dz=tz-z;for(const w of this.walls){if(w.broken)continue;const t=segAABB(x,z,dx,dz,0,w);if(t!==null&&t<.999)return false;}return true;
  }
  explodeProjectile(p,x=p.x,z=p.z){
    const mult=1+CFG.combo.per*p.combo;
    this.explode(x,z,p.faction,p.baseDamage*mult,{teamDamage:p.teamDamage*mult,coreDamage:p.coreDamage*mult,hero:p.lastOwner});
  }
  explode(x,z,faction,baseDamage,damage={}){
    const R=CFG.proj.bombAoE;
    this.ev({t:'explosion',x,z,faction,radius:R});
    if(faction!=='hostile'){
      for(const e of this.enemies){
        if(e.dead)continue;
        const d=len(e.x-x,e.z-z);
        if(d<R+e.radius&&this.blastClear(x,z,e.x,e.z))this.damageEnemy(e,baseDamage*(1-.4*clamp(d/R,0,1)),x,z,{kind:'bomb',faction,hero:damage.hero});
      }
    }
    {
      for(const h of this.heroes){
        const pose=this.heroPositionAt(h,this.projectileElapsed),d=len(pose.x-x,pose.z-z);
        if(d<R+CFG.hero.radius&&this.blastClear(x,z,pose.x,pose.z))this.stunHero(h,x,z,1.3,damage.teamDamage??CFG.team.bombDamage,faction);
      }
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
    cmd=cmd||{};
    const held=!!cmd.catch,pressed=cmd.catchPressed??(held&&!h.actionHeld);
    h.actionHeld=held;h.controlBlocked=h.stun>0;
    h.px=h.x;h.pz=h.z;h.pdx=h.dx;h.pdz=h.dz;
    if(this.run.act===1)h.prevChassisYaw=h.chassisYaw;
    if(h.downed){
      h.controlBlocked=true;h.ability.pressed=!!cmd.abilityPressed;
      updatePortal(h,held,dt,e=>this.ev(e),{blocked:true});
      return;
    }
    h.repairShieldT=h.repairShieldT<=dt+1e-8?0:h.repairShieldT-dt;
    h.squash=Math.max(0,h.squash-dt*4);h.catchFlash=Math.max(0,h.catchFlash-dt*3);h.releaseKick=Math.max(0,h.releaseKick-dt*8);
    h.failFlash=Math.max(0,h.failFlash-dt*2);h.aggroT=Math.max(0,h.aggroT-dt);
    h.immunity=h.immunity<=dt+1e-8?0:h.immunity-dt;
    const chassis=rigDrive(this,h);
    if(h.stun<=0){
      if(chassis==='tracks')cmd=steerRig(h,cmd,dt);
      updateAim(this,h,cmd,dt,chassis);
    }
    const boosting=updateHeroAbility(this,h,cmd,dt);h.portalSuppressed=boosting;
    // Loaded receivers have no catch field. Their next distinct press is the
    // release command; a hold that began before reception is never that press.
    if(h.slot)closePortal(h,held);
    updatePortal(h,held,dt,e=>this.ev(e),{blocked:boosting||!!h.slot,regenMultiplier:getEffectiveUpgrades(this,h).chargeRegenMultiplier});
    if(h.stun>0){
      h.pendingRelease=false;
      h.stun=Math.max(0,h.stun-dt);h.moveMag=0;
      const decay=Math.exp(-CFG.hero.knockbackDrag*dt), travel=(1-decay)/CFG.hero.knockbackDrag;
      h.x+=h.vx*travel;h.z+=h.vz*travel;h.vx*=decay;h.vz*=decay;
      this.collideHero(h);return;
    }
    h.vx=h.vz=0;
    let mx=cmd.mx||0,mz=cmd.mz||0;const ml=len(mx,mz);
    if(ml>1){mx/=ml;mz/=ml}
    const driveProfile=RIG_TUNING[chassis]??CFG.hero;
    const sp=driveProfile.speed*(h.active?driveProfile.catchSpeed:1);
    const before={x:h.x,z:h.z};
    if(boosting){
      const a=h.ability,active=Math.min(dt,a.activeT),vx=a.dx*a.speed,vz=a.dz*a.speed;
      const bodies=[this.core,...this.heroes.filter(other=>other!==h).map(other=>({...other,radius:CFG.hero.radius})),...this.enemies.filter(e=>!e.dead)];
      if(this.barrel&&!this.barrel.inSlot)bodies.push(this.barrel);
      const travel=sweepHeroBoost(before,vx*active,vz*active,CFG.hero.radius,this.walls,bodies,this.getLevel());
      h.x+=travel.x;h.z+=travel.z;resetDrive(h.drive);
      this.heroMotions.set(h.id,{...before,vx,vz,until:active*travel.fraction,duration:dt});
      if(travel.hit)interruptHeroAbility(this,h,'blocked');else finishHeroAbilityStep(this,h,dt);
    }else{
      const travel=stepDrive(h.drive,mx*sp,mz*sp,driveProfile,dt);
      h.x+=travel.x;h.z+=travel.z;this.collideHero(h);
      clipDrive(h.drive,travel,{x:h.x-before.x,z:h.z-before.z},dt);
    }
    h.moveMag=Math.min(1,len(h.x-before.x,h.z-before.z)/(sp*dt));
    h.stepPhase+=len(h.x-before.x,h.z-before.z)*2.4;
    if(h.slot&&pressed)h.pendingRelease=true;
  }
  updateStoredShot(h,dt){
    if(!h.slot||h.controlBlocked||h.stun>0)return;
    h.chargeReadyT=Math.max(0,(h.chargeReadyT||0)-dt);
    h.releaseT=Math.max(0,h.releaseT-dt);
    if(h.pendingRelease&&h.chargeReadyT<=1e-8){this.release(h,'manual');return;}
    if(h.releaseT<=1e-8){this.release(h,'overload');return;}
    if(!h.chargeWarned&&h.releaseT<=CFG.hero.releaseWarning){
      h.chargeWarned=true;this.ev({t:'chargeWarning',hero:h.id,x:h.x,z:h.z});
    }
  }
  collideHero(h){
    const r=CFG.hero.radius,def=this.getLevel();
    h.x=clamp(h.x,-def.hx+r,def.hx-r);h.z=clamp(h.z,-def.hz+r,def.hz-r);
    for(const w of this.walls){if(!w.broken)circleAABBPush(h,r,w)}
    pushCircles(h,r,this.core,this.core.radius,1);
    const other=this.heroes[1-h.id];pushCircles(h,r,other,CFG.hero.radius,other.downed?1:.5);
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
    if(current&&!ref.downed&&(this.time<e.decisionAt||this.time<e.targetUntil))return current;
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
    if(this.time<this.nextAttackAt||!canBeginEnemyAttack(this,e)||len(e.drive.vx,e.drive.vz)>.25||!this.losClear(e.x,e.z,target.x,target.z,r))return false;
    // The chassis must finish its actual turn before committing to a shot.
    // Starting the telegraph never changes the facing or cuts the last 15 degrees.
    const d=norm(target.x-e.x,target.z-e.z);if(len(d.x,d.z)<.5||d.x*e.dx+d.z*e.dz<1-1e-8)return false;
    e.aimLen=aimLength(this,e,e.dx,e.dz);e.state='aim';e.t=0;e.targetKey=target.key;e.navSpeed=0;stopDrive(e.drive);
    this.nextAttackAt=this.time+(this.getEncounter()?.pressure?.spacing??CFG.attackSpacing);return true;
  }
  moveEnemy(e,vx,vz,dt){
    const before={x:e.x,z:e.z},coreStep=constrainCoreStep(this,e,before,vx*dt,vz*dt,dt);
    const step=sweepBodyStep(before,coreStep.x,coreStep.z,e.radius,this.walls);
    e.x+=step.x;e.z+=step.z;
    const def=this.getLevel();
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
    // The renderer samples this fixed-step arc; network snapshots already carry
    // the same pair through applyState. No independent visual aiming offset.
    e.pdx=e.dx;e.pdz=e.dz;
    if(updateTutorialEnemy(this,e,dt))return;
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
              const d=this.operation?.director;
              if(d?.openingId===e.id&&d.openingBomb==='waiting')d.openingBomb='flying';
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
      this.faceToward(e,tg.x,tg.z,C.turnRate,dt);
      const d=len(tg.x-e.x,tg.z-e.z);
      if(e.cd<=0&&d<=range*1.35&&!e.relocating&&(e.type!=='shield'||e.open))this.beginAim(e,tg);
    }else{
      e.t+=dt;
      if(e.state==='idle'){
        const tg=e.firstRam?{x:e.x+6,z:e.z,key:null}:this.pickTarget(e);e.targetKey=tg.key;
        if(!e.firstRam)this.navigate(e,tg,4.6,C.strafe,dt);
        this.faceToward(e,tg.x,tg.z,C.turnRate,dt);e.cd-=dt;
        const dh=len(tg.x-e.x,tg.z-e.z),dd=norm(tg.x-e.x,tg.z-e.z);
        if(e.cd<=0&&len(e.drive.vx,e.drive.vz)<.35&&dh<7.5&&dh>1.3&&dd.x*e.dx+dd.z*e.dz>1-1e-8&&this.time>=this.nextAttackAt&&canBeginEnemyAttack(this,e)&&this.losClear(e.x,e.z,tg.x,tg.z,e.radius)){
          e.state='telegraph';e.t=0;e.navSpeed=0;stopDrive(e.drive);e.chargeDir={x:e.dx,z:e.dz};
          e.rayLen=attackRange(this,e,e.dx,e.dz,C.chargeSpeed*C.chargeTime,e.radius);
          if(e.firstRam)e.firstRam=false;
          this.nextAttackAt=this.time+(this.getEncounter()?.pressure?.spacing??CFG.attackSpacing);
          this.finishEnemyAttack(e);
          this.ev({t:'rammerTelegraph',x:e.x,z:e.z});
        }
      }else if(e.state==='telegraph'){
        if(e.t>=C.telegraph){e.state='charge';e.t=0;this.ev({t:'rammerCharge',x:e.x,z:e.z})}
      }else if(e.state==='charge'){
        const step=C.chargeSpeed*dt,dx=e.chargeDir.x*step,dz=e.chargeDir.z*step;
        let bestT=1,hitKind=null,hitRef=null;
        for(const w of this.walls){if(w.broken)continue;const t=segAABB(e.x,e.z,dx,dz,e.radius,w);if(t!==null&&t<bestT){bestT=t;hitKind='wall';hitRef=w}}
        for(const h of this.heroes){if(h.downed)continue;const motion=this.heroMotions.get(h.id),t=motion?
          movingBodyContact(e.x,e.z,dx/dt,dz/dt,e.radius,motion,CFG.hero.radius,dt):segCircle(e.x,e.z,dx,dz,e.radius,h.x,h.z,CFG.hero.radius);
          if(t!==null&&t<bestT){bestT=t;hitKind='hero';hitRef=h}}
        {const t=segCircle(e.x,e.z,dx,dz,e.radius,this.core.x,this.core.z,this.core.radius);if(t!==null&&t<bestT){bestT=t;hitKind='core'}}
        if(this.barrel&&!this.barrel.inSlot){const t=segCircle(e.x,e.z,dx,dz,e.radius,this.barrel.x,this.barrel.z,this.barrel.radius);
          if(t!==null&&t<bestT){bestT=t;hitKind='barrel'}}
        e.x+=dx*bestT;e.z+=dz*bestT;
        if(hitKind){
          if(hitKind==='hero')this.stunHero(hitRef,e.x-e.chargeDir.x*.1,e.z-e.chargeDir.z*.1,1.4,CFG.team.ramDamage,null,dt*bestT);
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
    stepProjectiles(this,dt,[p]);
  }
  updateProjectiles(dt){stepProjectiles(this,dt,this.projectiles,{heroMotions:this.heroMotions});}
  updateOwnerClearance(p){
    if(p.ownerCleared)return;
    const owner=this.heroes[p.lastOwner];
    // One-way geometric exception, only while leaving the issuing collider.
    // The short launch grace is checked separately. Neither exception suppresses
    // a blast or a teammate hit; a later return can still hit the owner.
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
    stepProjectiles(this,dt,[p],{timers:false,remember:false});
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
    if(kind==='catch'){fake.x=b.x;fake.z=b.z;fake.spin=b.spin;if(this.doCatch(ref,fake))b.inSlot=true;return;}
    if(kind==='wall'&&ref.breakable){ref.broken=true;b.vx*=.6;b.vz*=.6;this.ev({t:'wallBreak',x:ref.x,z:ref.z});return;}
    if(normal){const dot=b.vx*normal.x+b.vz*normal.z;if(dot<0){b.vx-=1.4*dot*normal.x;b.vz-=1.4*dot*normal.z;}
      b.vx*=.75;b.vz*=.75;b.x+=normal.x*.004;b.z+=normal.z*.004;}
  }
  updateEmitter(dt){updateHazard(this,dt);}
  updateWaves(dt){
    const def=this.getEncounter();
    if(this.phase!=='combat')return;
    if(this.waveIndex<def.waves.length){
      const alive=this.enemies.some(e=>!e.dead);
      if(!alive&&this.spawnQueue.length===0){
        this.waveT-=dt;
        if(this.waveT<=0){
          const wave=def.waves[this.waveIndex];
          for(const s of wave)this.spawnQueue.push({...s,t:CFG.spawnTelegraph+s.delay});
          this.waveIndex++;this.waveT=def.wavePause??2.2;
          this.ev({t:'waveStart',wave:this.waveIndex,total:def.waves.length});
        }
      }
    }
    this.updateSpawnQueue(dt);
    if(this.waveIndex>=def.waves.length&&this.enemies.length===0&&this.spawnQueue.length===0){
      if(this.operation)cargoReady(this);else completeRunEncounter(this);
    }
    if(this.operation?.phase==='working'&&def.objective.kind==='lesson'){
      this.operation.nextSquad=this.waveIndex;
      this.operation.announcedCount=def.waves.slice(0,this.waveIndex).flat().length;
      const killed=this.stats.kills-this.operation.startKills,total=def.waves.flat().length;
      this.operation.progress=Math.min(.99,killed/Math.max(1,total));
    }
  }
  updateSpawnQueue(dt){
    for(let i=0;i<this.spawnQueue.length;i++){
      const s=this.spawnQueue[i];
      if(s.followPrevious){
        // Anchor this delay to the preceding enemy's actual appearance.
        // The queued entry also prevents an early sector completion.
        if(s.previousEnemyId===undefined)continue;
        if(!this.enemies.some(e=>e.id===s.previousEnemyId&&!e.dead))s.dueAt=Math.min(s.dueAt,this.time+CFG.spawnTelegraph);
        s.t=Math.max(0,s.dueAt-this.time);
      }else s.t-=dt;
      if(s.t<=1e-8&&!s.done){
        if(holdActSpawn(this,s,dt))continue;
        s.done=true;const e=this.addEnemy(s.type,s.x,s.z);
        if(s.firstRam)e.firstRam=true;
        if(this.operation?.director?.actBattle===4&&s.required)this.operation.director.openingId=e.id;
        this.ev({t:'enemySpawn',x:s.x,z:s.z,type:s.type,enemy:e.id});
        const next=this.spawnQueue[i+1];
        if(next?.followPrevious&&next.previousEnemyId===undefined){
          next.previousEnemyId=e.id;next.dueAt=this.time+next.delay;next.t=next.delay;
        }
      }
    }
    this.spawnQueue=this.spawnQueue.filter(s=>!s.done);
  }
  step(dt,cmds){
    if(!(dt>0))return;
    // Route decisions and travel use no combat time and accept no combat input.
    // Return after arrival so a queued action cannot execute in the new arena.
    if(this.phase==='route')return;
    if(this.phase==='travel'){
      this.run.travelT=Math.max(0,this.run.travelT-dt);
      if(this.run.travelT<=1e-8)this.loadNode(this.run.selectedNodeId);
      return;
    }
    if(this.phase==='defeat'||this.phase==='victory'){
      this.endDelay=Math.max(0,this.endDelay-dt);
      for(const h of this.heroes){h.px=h.x;h.pz=h.z;h.releaseKick=Math.max(0,h.releaseKick-dt*8);h.squash=Math.max(0,h.squash-dt*4);h.stun=Math.max(0,h.stun-dt);h.immunity=Math.max(0,h.immunity-dt);h.catchFlash=Math.max(0,h.catchFlash-dt*3)}
      return;
    }
    if(this.phase!=='combat')return;
    if(stepOperationCinematic(this,dt)){
      for(const h of this.heroes){interruptHeroAbility(this,h,'transport');h.portalSuppressed=false;}
      this.heroMotions.clear();return;
    }
    const stage=this.operation?.phase,policy=this.getControlPolicy();
    if(!policy.move&&!policy.combat)return;
    // Setup blocks combat, but its transition still needs to distinguish a
    // button already held from the first fresh press after work has started.
    const setupPortalHeld=stage==='setup'?this.heroes.map(h=>!!cmds?.[h.id]?.catch):[];
    cmds=this.heroes.map(h=>{const command=cmds?.[h.id]??{};return filterControlCommand({...command,catchPressed:command.catchPressed??(!!command.catch&&!h.actionHeld)},policy);});
    const edges=collectOperationEdges(this,cmds);
    if(stage==='setup'){
      for(const h of this.heroes)this.updateHero(h,{...(cmds?.[h.id]??{}),catch:false,catchPressed:false},dt);
      applyOperationInteractions(this,edges,stage,setupPortalHeld);stepOperationClock(this,dt,stage);return;
    }
    this.time+=dt;this.stats.time=this.time;
    this.heroMotions.clear();
    updateTutorial(this,dt);
    for(const h of this.heroes)this.updateHero(h,cmds?.[h.id],dt);
    applyOperationSupport(this,edges,stage);
    stepSentry(this,edges,dt);
    for(const h of this.heroes)if(this.isLive())this.updateStoredShot(h,dt);
    for(const e of this.enemies){if(!this.isLive())break;if(!e.dead)this.updateEnemy(e,dt);}
    this.enemies=this.enemies.filter(e=>!e.dead);
    this.updateEmitter(dt);
    this.updateProjectiles(dt);
    this.heroMotions.clear();
    this.projectiles=this.projectiles.filter(p=>!p.dead);
    if(this.isLive())this.updateBarrel(dt);
    this.core.flash=Math.max(0,this.core.flash-dt*3);
    if(this.isLive()){
      this.stepRepair(dt);
      if(!this.operation||this.getEncounter().objective.kind==='lesson'&&stage==='working')this.updateWaves(dt);
      else{stepOperationWork(this,dt);this.updateSpawnQueue(dt);}
      applyOperationInteractions(this,edges,stage);
      stepOperationClock(this,dt,stage);
    }
  }
}
