import { CFG } from '../../src/config.js';
import { norm,len,clamp,segCircle,segAABB } from '../../src/math.js';
import { routeTo, tacticalGoal } from '../../src/tactics.js';

export const delayedBotObjectives=new WeakSet();
const botDefersObjectives=s=>delayedBotObjectives.has(s)&&(s.enemies.some(e=>!e.dead)||s.spawnQueue.length>0||(s.operation?.director?.reserve.length??0)>0);
const radiusFor=kind=>kind==='bomb'?CFG.proj.bombR:kind==='barrel'?CFG.barrel.radius:CFG.proj.orbR;
const returnSpeed=slot=>(slot?.kind==='bomb'?CFG.proj.bombSpeed*1.2:slot?.kind==='barrel'?CFG.barrel.releaseSpeed:CFG.proj.returnSpeed)*(1+CFG.combo.speedPer*(slot?.combo??0));
// Linear lead uses the visible displacement from the preceding fixed step.
// It does not read a navigation destination, next target or future RNG state.
function aimPoint(h,e){
  const speed=returnSpeed(h.slot),vx=(e.x-e.px)/CFG.dt,vz=(e.z-e.pz)/CFG.dt;
  const rx=e.x-h.x,rz=e.z-h.z,a=vx*vx+vz*vz-speed*speed,b=2*(rx*vx+rz*vz),c=rx*rx+rz*rz;
  const disc=b*b-4*a*c;let time=len(rx,rz)/speed;
  if(disc>=0&&Math.abs(a)>1e-8){const roots=[(-b-Math.sqrt(disc))/(2*a),(-b+Math.sqrt(disc))/(2*a)].filter(t=>t>0);if(roots.length)time=Math.min(...roots);}
  time=Math.min(1.3,time);
  return {x:e.x+vx*time,z:e.z+vz*time};
}
function clearReturn(s,h,point,kind=h.slot?.kind??'orb',ignorePartner=false){
  const r=radiusFor(kind),dx=point.x-h.x,dz=point.z-h.z,other=s.heroes[1-h.id];
  if(!s.losClear(h.x,h.z,point.x,point.z,r))return false;
  if(botDefersObjectives(s)&&(s.operation?.task?.clamps??[]).some(c=>c.remainingHits>0&&segCircle(h.x,h.z,dx,dz,r,c.x,c.z,c.radius)!==null))return false;
  if(segCircle(h.x,h.z,dx,dz,r+.08,s.core.x,s.core.z,s.core.radius)!==null)return false;
  if(!ignorePartner&&segCircle(h.x,h.z,dx,dz,r+.16,other.x,other.z,CFG.hero.radius)!==null)return false;
  if(kind==='bomb'){
    let impact=1;
    for(const e of s.enemies){if(e.dead)continue;const t=segCircle(h.x,h.z,dx,dz,r,e.x,e.z,e.radius);if(t!==null)impact=Math.min(impact,t);}
    const distance=len(dx,dz),fuse=Math.max(1.25,h.slot?.fuse??CFG.proj.bombFuse);
    impact=Math.min(impact,fuse*returnSpeed(h.slot)/Math.max(distance,.001));
    const blast={x:h.x+dx*impact,z:h.z+dz*impact};
    for(const o of ignorePartner?[h,s.core]:[h,other,s.core])if(len(blast.x-o.x,blast.z-o.z)<CFG.proj.bombAoE+(o.radius??CFG.hero.radius)+.65&&s.blastClear(blast.x,blast.z,o.x,o.z))return false;
  }
  return true;
}
function remainingObjectiveTargets(s){
  if(botDefersObjectives(s))return [];
  return (s.operation?.task?.clamps??[]).filter(c=>!c.locked&&c.remainingHits>0).map(c=>({...c,
    id:'objective:'+c.id,type:'objective',objective:true,hp:1,px:c.x,pz:c.z,dx:0,dz:1}));
}
const focusedTargets=new WeakMap();
function targetEnemy(s,h,kind=h.slot?.kind??'orb',ignorePartner=false){
  const objective=remainingObjectiveTargets(s).filter(c=>clearReturn(s,h,c,kind,ignorePartner)).sort((a,b)=>len(a.x-h.x,a.z-h.z)-len(b.x-h.x,b.z-h.z))[0];
  if(objective)return objective;
  const expected=(h.slot?.baseDamage??CFG.proj.orbDmg)*(1+CFG.combo.per*(h.slot?.combo??0))*(kind==='bomb'?.65:1);
  const focused=focusedTargets.get(h);
  const score=e=>e.hp*.05+len(e.x-h.x,e.z-h.z)*.2-(e.hp<=expected?8:0)-(e.id===focused?3:0)
    +(e.type==='rammer'?(e.state==='recover'?-2:e.state==='charge'?6:0):e.type==='bomber'?-1:0);
  const target=s.enemies.filter(e=>!e.dead&&!s.shieldBlocks(e,h.x,h.z)&&clearReturn(s,h,aimPoint(h,e),kind,ignorePartner))
    .sort((a,b)=>score(a)-score(b))[0];
  if(h.slot&&target&&!ignorePartner)focusedTargets.set(h,target.id);
  return target;
}
function harmlessAim(s,h){
  // If no enemy can be hit safely, send the forced release into a clear lane.
  // A solid wall terminates it; bomb impact must be outside friendly blast range.
  const def=s.getLevel(),kind=h.slot?.kind??'orb',r=radiusFor(kind),candidates=[];
  for(let i=0;i<32;i++){
    const a=i*Math.PI/16,n={x:Math.cos(a),z:Math.sin(a)};
    let distance=0;
    for(let d=.12;d<26;d+=.12){const x=h.x+n.x*d,z=h.z+n.z*d;
      if(Math.abs(x)>def.hx-r||Math.abs(z)>def.hz-r||!s.losClear(h.x,h.z,x,z,r))break;
      distance=d;
    }
    if(distance<.9)continue;
    const p={x:h.x+n.x*distance,z:h.z+n.z*distance};
    if(!clearReturn(s,h,p,kind))continue;
    // Avoid accidental impacts on a moving enemy close to our own bomb carrier.
    if(kind==='bomb'&&s.enemies.some(e=>!e.dead&&len(e.x-h.x,e.z-h.z)<CFG.proj.bombAoE+CFG.hero.radius+.5&&segCircle(h.x,h.z,n.x*distance,n.z*distance,r,e.x,e.z,e.radius)!==null))continue;
    candidates.push({n,score:distance+(h.dx*n.x+h.dz*n.z)*.1});
  }
  candidates.sort((a,b)=>b.score-a.score);return candidates[0]?.n??{x:h.dx,z:h.dz};
}
const positionGoals=new WeakMap();
const botButtons=new WeakMap();
function firingPosition(s,h,e){
  const cached=positionGoals.get(h);
  if(cached?.enemy===e.id&&s.time<cached.until)return cached.goal;
  const def=s.getLevel(),current=Math.atan2(h.z-e.z,h.x-e.x),candidates=[];
  for(const delta of [0,.45,-.45,.9,-.9,1.5,-1.5,Math.PI])for(const range of [5.0,6.1]){
    const a=current+delta,p={x:clamp(e.x+Math.cos(a)*range,-def.hx+.7,def.hx-.7),z:clamp(e.z+Math.sin(a)*range,-def.hz+.7,def.hz-.7)};
    const shadow={...h,...p};
    if(!s.losClear(p.x,p.z,p.x,p.z,CFG.hero.radius+.1)||!clearReturn(s,shadow,e)||s.shieldBlocks(e,p.x,p.z))continue;
    const path=routeTo(s,{...h,radius:CFG.hero.radius},p);if(!path.length)continue;
    candidates.push({p,cost:len(p.x-h.x,p.z-h.z)+Math.max(0,3.8-len(p.x-s.core.x,p.z-s.core.z))*3});
  }
  candidates.sort((a,b)=>a.cost-b.cost);
  const goal=candidates[0]?.p??tacticalGoal(s,{...h,radius:CFG.hero.radius,type:'receiver'},e,3.8);
  positionGoals.set(h,{enemy:e.id,until:s.time+.3,goal});return goal;
}
function dangerTo(s,p,body,seconds=1.6){
  if(p.lastOwner===body.id&&!p.ownerCleared)return false;
  const dx=p.vx*seconds,dz=p.vz*seconds;
  const t=segCircle(p.x,p.z,dx,dz,p.radius+.08,body.x,body.z,body.radius??CFG.hero.radius);
  if(t===null)return false;
  for(const w of s.walls){if(w.broken)continue;const hit=segAABB(p.x,p.z,dx,dz,p.radius,w);if(hit!==null&&hit<t)return false;}
  if(p.faction==='friendly'&&p.kind!=='barrel')for(const e of s.enemies){
    if(e.dead)continue;const hit=segCircle(p.x,p.z,dx,dz,p.radius,e.x,e.z,e.radius);
    if(hit!==null&&hit<t&&p.kind!=='bomb')return false;
  }
  return true;
}
function bombImpact(s,p,seconds=.8){
  const duration=Math.min(seconds,p.fuse),dx=p.vx*duration,dz=p.vz*duration;let hit=p.fuse<=seconds?1:null;
  const include=t=>{if(t!==null&&(hit===null||t<hit))hit=t;};
  for(const w of s.walls)if(!w.broken)include(segAABB(p.x,p.z,dx,dz,p.radius,w));
  if(p.faction!=='hostile')for(const e of s.enemies)if(!e.dead)include(segCircle(p.x,p.z,dx,dz,p.radius,e.x,e.z,e.radius));
  include(segCircle(p.x,p.z,dx,dz,p.radius,s.core.x,s.core.z,s.core.radius));
  for(const h of s.heroes){if(p.lastOwner===h.id&&!p.ownerCleared)continue;include(segCircle(p.x,p.z,dx,dz,p.radius,h.x,h.z,CFG.hero.radius));}
  return hit===null?null:{x:p.x+dx*hit,z:p.z+dz*hit};
}
function moveTo(s,h,x,z){
  const def=s.getLevel(),goal={x:clamp(x,-def.hx+.7,def.hx-.7),z:clamp(z,-def.hz+.7,def.hz-.7)};
  const path=routeTo(s,{x:h.x,z:h.z,radius:CFG.hero.radius},goal);const p=path[0];if(!p)return {mx:0,mz:0};
  const d=len(p.x-h.x,p.z-h.z),v=norm(p.x-h.x,p.z-h.z);return {mx:v.x*Math.min(1,d*4),mz:v.z*Math.min(1,d*4)};
}
function commands(s){
  const result=s.heroes.map(()=>({mx:0,mz:0,catch:false,aim:null}));const claimed=new Set(),jobs=[],releaseTargets=[null,null];
  // Use only visible attacks: anticipate the telegraph, then activate the portal
  // on the actual projectile. No position writes, cooldown bypass or damage calls.
  const shots=s.projectiles.filter(p=>!p.dead&&(p.faction!=='friendly'||[s.core,...s.heroes].some(body=>dangerTo(s,p,body)))).map(p=>({...p,delay:0,actual:p}));
  for(const e of s.enemies){if(e.dead||e.state!=='aim')continue;
    const C=CFG.enemy[e.type],bomb=e.type==='bomber',off=e.radius+(bomb?.3:.2),speed=bomb?CFG.proj.bombSpeed:CFG.proj.orbSpeed*(e.type==='shield'?.86:1);
    shots.push({id:`aim:${e.id}`,kind:bomb?'bomb':'orb',x:e.x+e.dx*off,z:e.z+e.dz*off,vx:e.dx*speed,vz:e.dz*speed,radius:bomb?CFG.proj.bombR:CFG.proj.orbR,faction:'hostile',delay:Math.max(0,C.telegraph-e.t),actual:null});
  }
  if(s.emitter?.aim){const em=s.emitter,off=CFG.proj.emitterMuzzle;shots.push({id:'hazardAim',x:em.x+em.dx*off,z:em.z+em.dz*off,vx:em.dx*CFG.proj.neutralSpeed,vz:em.dz*CFG.proj.neutralSpeed,radius:CFG.proj.orbR,faction:'neutral',delay:em.t,actual:null});}
  for(const h of s.heroes){if(h.stun>0||h.slot||h.cooldown>0||h.needsRelease||h.charge<.21||s.heroes[1-h.id].slot)continue;
    const partner=s.heroes[1-h.id];
    const nearCore=len(h.x-s.core.x,h.z-s.core.z);
    for(const p of shots){
      if(p.actual&&p.lastOwner===h.id&&(p.ownerCleared===false||s.time<p.lockUntil))continue;
      const receiverReady=!!targetEnemy(s,partner,p.kind);
      const v=norm(p.vx,p.vz),ax=-v.x,az=-v.z;
      const coreRisk=segCircle(p.x,p.z,p.vx*2,p.vz*2,p.radius,s.core.x,s.core.z,s.core.radius)!==null;
      for(let flight=0;flight<=1.35;flight+=.075){const px=p.x+p.vx*flight,pz=p.z+p.vz*flight,t=flight+p.delay;
        if(!s.losClear(p.x,p.z,px,pz,p.radius)||segCircle(p.x,p.z,px-p.x,pz-p.z,p.radius,s.core.x,s.core.z,s.core.radius)!==null)break;
        // A catching position must be on the near side of the reactor and walls.
        const x=px+v.x*1.12,z=pz+v.z*1.12;
        if(len(x-s.core.x,z-s.core.z)<CFG.hero.radius+s.core.radius+.06||!s.losClear(h.x,h.z,x,z,CFG.hero.radius))continue;
        const d=len(x-h.x,z-h.z);if(d>t*CFG.hero.speed+1.02)continue;
        if(h.id===0&&!coreRisk&&len(x-s.core.x,z-s.core.z)>4.4&&nearCore<5)continue;
        const roleCost=h.id===1&&s.heroes[0].stun<=0&&s.heroes[0].cooldown<=0&&!s.heroes[0].needsRelease ? .55 : 0;
        jobs.push({h,p,ax,az,x,z,t,cost:t+d*.07-(coreRisk?1.5:0)-(receiverReady?.22:0)+(p.actual?0:.20)+roleCost});break;
      }
    }
  }
  jobs.sort((a,b)=>a.cost-b.cost||a.h.id-b.h.id);const used=new Set();
  for(const j of jobs){const {h,p}=j;if(used.has(h.id)||claimed.has(p.id))continue;used.add(h.id);claimed.add(p.id);
    const facing={x:j.ax,z:j.az},shadow={...h,dx:facing.x,dz:facing.z};
    const active=!!p.actual&&s.sectorT(p.actual,shadow)!==null;
    result[h.id]={...moveTo(s,h,j.x,j.z),catch:active,aim:facing};
  }
  for(const h of s.heroes){if(h.stun>0||used.has(h.id))continue;
    const partner=s.heroes[1-h.id];
    // The catcher deliberately yields the receiver's firing lane during the
    // visible transfer delay. Merely having good aim cannot solve an ally who
    // remains directly between the receiver and the enemy.
    if(!h.slot&&partner.slot){
      const intended=targetEnemy(s,partner,partner.slot.kind,true);
      if(intended){const point=aimPoint(partner,intended),n=norm(point.x-partner.x,point.z-partner.z);
        const lane=segCircle(partner.x,partner.z,point.x-partner.x,point.z-partner.z,radiusFor(partner.slot.kind)+.3,h.x,h.z,CFG.hero.radius)!==null;
        const blast=partner.slot.kind==='bomb'&&len(point.x-h.x,point.z-h.z)<CFG.proj.bombAoE+CFG.hero.radius+1;
        if(lane||blast){
          const sign=(h.x-partner.x)*n.z-(h.z-partner.z)*n.x>=0?1:-1;
          const directions=blast?[norm(h.x-point.x,h.z-point.z),{x:n.z*sign,z:-n.x*sign},{x:-n.z*sign,z:n.x*sign}]:[{x:n.z*sign,z:-n.x*sign},{x:-n.z*sign,z:n.x*sign}];
          let yielded=false;
          for(const d of directions){const x=h.x+d.x*1.6,z=h.z+d.z*1.6,def=s.getLevel();
            if(Math.abs(x)>def.hx-.55||Math.abs(z)>def.hz-.55||!s.losClear(h.x,h.z,x,z,CFG.hero.radius)||len(x-s.core.x,z-s.core.z)<1.4)continue;
            result[h.id]={...moveTo(s,h,x,z),catch:false,aim:norm(intended.x-h.x,intended.z-h.z)};yielded=true;break;
          }
          if(yielded)continue;
        }
      }
    }
    const target=targetEnemy(s,h),e=target??[...remainingObjectiveTargets(s),...s.enemies.filter(e=>!e.dead)].sort((a,b)=>len(a.x-h.x,a.z-h.z)-len(b.x-h.x,b.z-h.z))[0];if(!e)continue;
    if(h.slot){const point=target?aimPoint(h,target):null;releaseTargets[h.id]=point;result[h.id].aim=point?norm(point.x-h.x,point.z-h.z):harmlessAim(s,h);continue;}
    if(!s.enemies.some(enemy=>!enemy.dead)&&remainingObjectiveTargets(s).length&&s.emitter){
      if(h.id===0){const em=s.emitter,n=norm(s.core.x-em.x,s.core.z-em.z),point={x:em.x+n.x*2.6,z:em.z+n.z*2.6};
        result[h.id]={...moveTo(s,h,point.x,point.z),catch:false,aim:norm(em.x-h.x,em.z-h.z)};
      }else{const goal=firingPosition(s,h,e);result[h.id]={...moveTo(s,h,goal.x,goal.z),catch:false,aim:norm(e.x-h.x,e.z-h.z)};}
      continue;
    }
    const visible=s.losClear(h.x,h.z,e.x,e.z,.18);
    let x=h.x,z=h.z;
    if(!visible||!target){const goal=firingPosition(s,h,e);x=goal.x;z=goal.z;}
    else if(e.type==='shield'&&!e.open&&h.id===1){const rear={x:e.x-e.dx*2.7,z:e.z-e.dz*2.7};if(s.losClear(rear.x,rear.z,rear.x,rear.z,CFG.hero.radius)){x=rear.x;z=rear.z;}}
    else if(!used.size&&!h.slot){const toward=norm(e.x-s.core.x,e.z-s.core.z),side=h.id?1:-1;const a={x:s.core.x+toward.x*2.4+toward.z*side*1.1,z:s.core.z+toward.z*2.4-toward.x*side*1.1};if(s.losClear(a.x,a.z,e.x,e.z,.18)&&s.losClear(a.x,a.z,a.x,a.z,CFG.hero.radius)){x=a.x;z=a.z;}}
    if(h.id===1&&!h.slot){
      const source=s.enemies.find(o=>!o.dead&&o.id===focusedTargets.get(h))??s.enemies.filter(o=>!o.dead&&CFG.enemy[o.type].providesAmmo)
        .sort((a,b)=>(a.type==='bomber'?-2:0)+len(a.x-h.x,a.z-h.z)*.2-(b.type==='bomber'?-2:0)-len(b.x-h.x,b.z-h.z)*.2)[0];
      if(source){const goal=firingPosition(s,h,source);x=goal.x;z=goal.z;}
    }
    if(h.id===0&&!h.slot){const threats=s.enemies.filter(e=>!e.dead&&s.losClear(e.x,e.z,s.core.x,s.core.z,.16)).sort((a,b)=>(b.targetKey===2?3:0)+(b.type==='bomber'?2:0)-(a.targetKey===2?3:0)-(a.type==='bomber'?2:0));const guard=threats[0]??e;const dir=norm(guard.x-s.core.x,guard.z-s.core.z);const a={x:s.core.x+dir.x*2.0,z:s.core.z+dir.z*2.0};if(s.losClear(a.x,a.z,a.x,a.z,CFG.hero.radius)){x=a.x;z=a.z;}}
    result[h.id]={...moveTo(s,h,x,z),catch:false,aim:norm(e.x-h.x,e.z-h.z)};
  }
  // Visible rammer warnings describe a physical corridor. Step sideways,
  // even when an intercept would otherwise be available.
  for(const h of s.heroes){if(h.stun>0)continue;
    for(const e of s.enemies){if(e.type!=='rammer'||e.dead||!['telegraph','charge'].includes(e.state))continue;
      const L=e.state==='telegraph'?e.rayLen:Math.max(0,(CFG.enemy.rammer.chargeTime-e.t)*CFG.enemy.rammer.chargeSpeed);
      if(L<=0)continue;
      const n=e.chargeDir??{x:e.dx,z:e.dz};
      const coreThreat=segCircle(e.x,e.z,n.x*L,n.z*L,e.radius,s.core.x,s.core.z,s.core.radius)!==null;
      // The guard can deliberately body-block a reactor-bound charge. Dodging
      // every attack protects the bots while giving away the objective.
      if(h.id===0&&coreThreat&&!h.slot&&h.hp>CFG.team.ramDamage&&s.core.hp/s.core.max<h.hp/h.maxHp*.7){
        const distance=s.core.radius+CFG.hero.radius+e.radius+.25;
        const x=s.core.x-n.x*distance,z=s.core.z-n.z*distance;
        if(s.losClear(h.x,h.z,x,z,CFG.hero.radius)){
          result[h.id]={...moveTo(s,h,x,z),catch:false,aim:result[h.id].aim};break;
        }
      }
      const projected={x:h.x+result[h.id].mx*CFG.hero.speed*.2,z:h.z+result[h.id].mz*CFG.hero.speed*.2};
      const threat=p=>segCircle(e.x,e.z,n.x*L,n.z*L,e.radius+.14,p.x,p.z,CFG.hero.radius)!==null;
      if(!threat(h)&&!threat(projected))continue;
      const side=(h.x-e.x)*n.z-(h.z-e.z)*n.x;
      const signs=side>=0?[1,-1]:[-1,1];
      for(const sign of signs){const x=h.x+n.z*sign*1.7,z=h.z-n.x*sign*1.7,def=s.getLevel();
        if(Math.abs(x)>def.hx-.55||Math.abs(z)>def.hz-.55||!s.losClear(h.x,h.z,x,z,CFG.hero.radius)||len(x-s.core.x,z-s.core.z)<1.4)continue;
        result[h.id]={...moveTo(s,h,x,z),catch:false,aim:result[h.id].aim};break;
      }
      break;
    }
  }
  // React to a visible projectile that this robot cannot intercept. Returning
  // fire is included: the same body collision applies to every colour.
  for(const h of s.heroes){if(h.stun>0)continue;
    for(const p of s.projectiles){if(p.dead||p.lastOwner===h.id&&!p.ownerCleared)continue;
      const shadow={...h,...(result[h.id].aim?{dx:result[h.id].aim.x,dz:result[h.id].aim.z}:{})};
      if(result[h.id].catch&&s.sectorT(p,shadow)!==null&&!s.catchEligible({...shadow,active:true},p))continue;
      const imminent= dangerTo(s,p,h,.35);
      const impact=p.kind==='bomb'?bombImpact(s,p):null;
      const blast=impact&&len(impact.x-h.x,impact.z-h.z)<CFG.proj.bombAoE+CFG.hero.radius+.35&&s.blastClear(impact.x,impact.z,h.x,h.z);
      if(!imminent&&!blast)continue;
      const n=norm(p.vx,p.vz),side=(h.x-p.x)*n.z-(h.z-p.z)*n.x;
      const candidates=blast?[norm(h.x-impact.x,h.z-impact.z),{x:n.z,z:-n.x},{x:-n.z,z:n.x}]:[side>=0?{x:n.z,z:-n.x}:{x:-n.z,z:n.x},side>=0?{x:-n.z,z:n.x}:{x:n.z,z:-n.x}];
      for(const d of candidates){const x=h.x+d.x*1.35,z=h.z+d.z*1.35,def=s.getLevel();
        if(Math.abs(x)>def.hx-.55||Math.abs(z)>def.hz-.55||!s.losClear(h.x,h.z,x,z,CFG.hero.radius)||len(x-s.core.x,z-s.core.z)<1.4)continue;
        result[h.id]={...moveTo(s,h,x,z),catch:false,aim:result[h.id].aim};break;
      }
      break;
    }
  }
  for(const h of s.heroes){
    const button=botButtons.get(h)??{held:false,slot:null};
    if(h.slot){
      // The same key has a new meaning after delivery. Release it for at least
      // one command frame, then press afresh once transfer and a clear shot are
      // ready. With no safe target, keep aiming safely until the real overload.
      const received=button.slot!==h.slot,point=releaseTargets[h.id];
      result[h.id].catch=!received&&!button.held&&h.stun<=0&&h.chargeReadyT<=1e-8
        &&!!point&&clearReturn(s,h,point);
    }
    result[h.id].catchPressed=!!result[h.id].catch&&!button.held;
    button.held=!!result[h.id].catch;button.slot=h.slot;botButtons.set(h,button);
  }
  return result;
}
// A damaged chassis can be beside a wall or the collector. Approach a clear
// point in the repair ring, rather than trying to navigate into its centre.
function repairMovement(s,h,partner){
  const clear=p=>s.losClear(partner.x,partner.z,p.x,p.z,.04)&&
    segCircle(partner.x,partner.z,p.x-partner.x,p.z-partner.z,.04,s.core.x,s.core.z,s.core.radius)===null;
  const dx=h.x-partner.x,dz=h.z-partner.z;
  if(len(dx,dz)<=CFG.repair.radius-.12&&clear(h))return {mx:0,mz:0};
  const a=Math.atan2(dz,dx),r=CFG.repair.radius*.75;
  for(const i of [0,1,-1,2,-2,3,-3,4]){
    const angle=a+i*Math.PI/4,p={x:partner.x+r*Math.cos(angle),z:partner.z+r*Math.sin(angle)};
    if(!clear(p))continue;
    const movement=moveTo(s,h,p.x,p.z);
    if(movement.mx||movement.mz)return movement;
  }
  return moveTo(s,h,partner.x,partner.z);
}
function rescueCommands(s,down){
  const h=s.heroes[1-down.id],result=[{},{}];
  botButtons.delete(down);
  if(h.downed||h.stun>0){botButtons.delete(h);return result;}
  const cmd=repairMovement(s,h,down),button=botButtons.get(h)??{held:false,slot:null};
  if(h.slot){
    const enemy=targetEnemy(s,h),point=enemy?aimPoint(h,enemy):null;
    cmd.aim=point?norm(point.x-h.x,point.z-h.z):harmlessAim(s,h);
    cmd.catch=!!point&&button.slot===h.slot&&!button.held&&h.chargeReadyT<=1e-8;
  }else{
    // The remaining robot can still absorb an imminent projectile while repairing.
    const incoming=s.projectiles.find(p=>!p.dead&&dangerTo(s,p,h,.35));
    if(incoming){
      cmd.aim=norm(incoming.x-h.x,incoming.z-h.z);
      const facing={...h,dx:cmd.aim.x,dz:cmd.aim.z};
      cmd.catch=!h.needsRelease&&!h.cooldown&&h.charge>=CFG.hero.minActivation&&s.sectorT(incoming,facing)!==null;
    }else if(s.operation&&s.getOperationAction(h.id).canSupport){
      const threat=s.projectiles.find(p=>!p.dead&&dangerTo(s,p,s.core,1.3));
      if(threat){cmd.supportPressed=true;cmd.aim=norm(threat.x-s.core.x,threat.z-s.core.z);}
    }
  }
  cmd.catchPressed=!!cmd.catch&&!button.held;
  botButtons.set(h,{held:!!cmd.catch,slot:h.slot});result[h.id]=cmd;
  return result;
}
export function operationCommands(s){
  const op=s.operation,policy=s.getControlPolicy();
  if(!policy.move)return [];
  const down=s.heroes.find(h=>h.downed);
  if(down)return rescueCommands(s,down);
  if(!op)return commands(s);
  const anchors=s.getLevel().operation;
  if(op.phase==='setup'){
    const hero=s.heroes[0],console=anchors.console,action=s.getOperationAction(0);
    const near=len(hero.x-console.x,hero.z-console.z)<Math.min(.45,console.radius*.45);
    return [{...(near?{mx:0,mz:0}:moveTo(s,hero,console.x,console.z)),interactPressed:near&&action.canInteract},{}];
  }
  const result=commands(s);
  for(const hero of s.heroes){
    const action=s.getOperationAction(hero.id),command=result[hero.id];
    const relay=op.phase==='working'&&op.task?.relays?.[hero.id];
    if(relay&&!relay.active&&!hero.slot){
      const onPad=action.interaction==='relay'&&action.canInteract;
      Object.assign(command,onPad?{mx:0,mz:0}:moveTo(s,hero,relay.x,relay.z));
      command.interactPressed=onPad;
    }
    if(op.phase==='boarding'){
      const pad=anchors.boarding[hero.id],near=len(hero.x-pad.x,hero.z-pad.z)<Math.min(.42,pad.radius*.45);
      Object.assign(command,near||op.boarded[hero.id]?{mx:0,mz:0}:moveTo(s,hero,pad.x,pad.z));
      command.interactPressed=near&&len(hero.drive.vx,hero.drive.vz)<.5&&!op.boarded[hero.id]&&action.canInteract;
    }
    if(action.canSupport){
      const threat=s.projectiles.find(p=>!p.dead&&dangerTo(s,p,s.core,1.3));
      if(threat){command.supportPressed=true;command.aim=norm(threat.x-s.core.x,threat.z-s.core.z);}
    }
  }
  return result;
}
