import { CFG } from './config.js';
import { LEVELS } from './levels.js';
import { TAU, clamp, len, segAABB, segCircle } from './math.js';

// A tactical exclusion for ranged chassis only. It never changes projectile
// collisions or the movement space available to heroes and melee attackers.
export function coreObstacleRadius(sim,e){
  const ranged=CFG.enemy[e.type]?.providesAmmo===true;
  const clearance=sim.operation?sim.getEncounter().objective.rangedClearance:CFG.ai.coreClearance;
  return sim.core.radius+(ranged?Math.max(0,clearance??0):0);
}
export function constrainCoreStep(sim,e,start,dx,dz,dt){
  if(CFG.enemy[e.type]?.providesAmmo!==true)return {x:dx,z:dz};
  const core=sim.core,R=coreObstacleRadius(sim,e)+e.radius;
  const qx=start.x-core.x,qz=start.z-core.z,d=len(qx,qz);
  let nx=d>1e-8?qx/d:e.dx,nz=d>1e-8?qz/d:e.dz;
  const nl=len(nx??0,nz??0);if(nl<1e-8){nx=1;nz=0;}else{nx/=nl;nz/=nl;}
  if(d<R-1e-6){
    // Recover at ordinary chassis speed if a spawn or a physical push put the
    // unit inside the tactical zone. Never project its position to the ring.
    const C=CFG.enemy[e.type],speed=C.strafe??C.speed??1;
    const radial=dx*nx+dz*nz,tx=dx-radial*nx,tz=dz-radial*nz;
    const outward=Math.max(0,radial,Math.min(R-d+.002,speed*Math.max(0,dt)));
    let x=tx+nx*outward,z=tz+nz*outward;
    const budget=Math.max(len(dx,dz),speed*Math.max(0,dt)),travel=len(x,z);
    if(travel>budget&&travel>1e-9){x*=budget/travel;z*=budget/travel;}
    return {x,z};
  }
  const hit=segCircle(start.x,start.z,dx,dz,0,core.x,core.z,R);
  if(hit===null)return {x:dx,z:dz};
  // Contact plus the tangential remainder lies entirely in the outer tangent
  // half-plane. The resulting straight step cannot cut through the circle.
  const travel=len(dx,dz),t=Math.max(0,hit-(travel>1e-8?1e-5/travel:0));
  const hx=qx+dx*t,hz=qz+dz*t,hd=len(hx,hz);nx=hx/hd;nz=hz/hd;
  let rx=dx*(1-t),rz=dz*(1-t);const inward=rx*nx+rz*nz;
  if(inward<0){rx-=inward*nx;rz-=inward*nz;}
  return {x:dx*t+rx,z:dz*t+rz};
}

// Tactical movement: a small visibility graph of expanded obstacle corners.
// Computed only when a unit chooses a new destination, never per render frame.
export function routeTo(sim, e, goal) {
  const def=sim.getLevel?.()??LEVELS[sim.room], margin=e.radius+.11,core=sim.core;
  const obstacleRadius=coreObstacleRadius(sim,e),physicalRadius=core.radius+e.radius;
  const routeRadius=obstacleRadius+e.radius+.02;
  const startDistance=len(e.x-core.x,e.z-core.z),recovering=startDistance<routeRadius-1e-6;
  const inside=p=>Math.abs(p.x)<def.hx-margin && Math.abs(p.z)<def.hz-margin;
  const staticClear=(a,b)=>sim.losClear(a.x,a.z,b.x,b.z,margin);
  const pointClear=p=>inside(p)&&staticClear(p,p)&&len(p.x-core.x,p.z-core.z)>=(recovering?Math.max(physicalRadius+.002,startDistance):routeRadius)-1e-6;
  const coreClear=(a,b)=>{
    const dx=b.x-a.x,dz=b.z-a.z,qx=a.x-core.x,qz=a.z-core.z,d=len(qx,qz);
    if(recovering&&d<routeRadius){
      // An existing intrusion may leave by a monotonic outward path, including
      // wall-corner waypoints inside the zone. It may never move deeper in.
      return d>=physicalRadius-1e-6&&qx*dx+qz*dz>=-1e-8;
    }
    return segCircle(a.x,a.z,dx,dz,0,core.x,core.z,routeRadius)===null;
  };
  const clear=(a,b)=>staticClear(a,b)&&coreClear(a,b);
  // A unit touching an obstacle may move away from it. A conservative
  // expanded box otherwise rejects every departure from its boundary.
  const startClear=(a,b)=>{
    const dx=b.x-a.x,dz=b.z-a.z;
    for(const w of sim.walls){if(w.broken)continue;
      const t=segAABB(a.x,a.z,dx,dz,e.radius+.002,w);
      if(t===null)continue;if(t>1e-8)return false;
      const nx=a.x-clamp(a.x,w.x-w.hw,w.x+w.hw),nz=a.z-clamp(a.z,w.z-w.hd,w.z+w.hd);
      if(len(nx,nz)<e.radius-1e-6||nx*dx+nz*dz< -1e-8)return false;
    }
    const qx=a.x-core.x,qz=a.z-core.z,d=len(qx,qz);
    if(recovering&&d<routeRadius)return d>=physicalRadius-1e-6&&qx*dx+qz*dz>=-1e-8;
    const t=segCircle(a.x,a.z,dx,dz,e.radius+.002,core.x,core.z,obstacleRadius);
    if(t!==null&&(t>1e-8||d<obstacleRadius+e.radius-1e-6||qx*dx+qz*dz< -1e-8))return false;
    return true;
  };
  let end={x:clamp(goal.x,-def.hx+margin+.02,def.hx-margin-.02),z:clamp(goal.z,-def.hz+margin+.02,def.hz-margin-.02)};
  if(len(end.x-core.x,end.z-core.z)<routeRadius&&obstacleRadius>core.radius){
    // A caller asking a ranged unit to pursue a hero at the reactor receives
    // a safe boundary destination. Filter cover before choosing that point.
    const ax=end.x-core.x,az=end.z-core.z,a=len(ax,az)>.01?Math.atan2(az,ax):Math.atan2(e.z-core.z,e.x-core.x);
    const choices=[];
    for(let i=0;i<32;i++){
      const angle=a+i*TAU/32,p={x:core.x+Math.cos(angle)*(routeRadius+.04),z:core.z+Math.sin(angle)*(routeRadius+.04)};
      if(pointClear(p))choices.push({p,cost:len(p.x-end.x,p.z-end.z)+len(p.x-e.x,p.z-e.z)*.04});
    }
    choices.sort((a,b)=>a.cost-b.cost);if(!choices.length)return [];end=choices[0].p;
  }
  if(!pointClear(end)||len(end.x-core.x,end.z-core.z)<routeRadius-1e-6)return [];
  if(startClear(e,end))return [end];
  const nodes=[{x:e.x,z:e.z},end];
  for(const w of sim.walls){if(w.broken)continue;
    for(const sx of [-1,1])for(const sz of [-1,1]){
      const p={x:w.x+sx*(w.hw+margin+.07),z:w.z+sz*(w.hd+margin+.07)};
      if(pointClear(p))nodes.push(p);
      if(recovering){
        // A unit pressed against cover can first leave along that cover's
        // tangent. Going straight to its padded corner could point inward.
        for(const q of [{x:p.x,z:e.z},{x:e.x,z:p.z}])if(pointClear(q))nodes.push(q);
      }
    }
  }
  // Circumscribed points keep edges outside the exclusion. Sixteen samples
  // leave useful routes between the circle and nearby industrial cover.
  const orbit=(routeRadius+.03)/Math.cos(Math.PI/16);
  for(let i=0;i<16;i++){
    const a=i*TAU/16,p={x:core.x+Math.cos(a)*orbit,z:core.z+Math.sin(a)*orbit};
    if(pointClear(p))nodes.push(p);
  }
  const n=nodes.length,dist=Array(n).fill(Infinity),prev=Array(n).fill(-1),done=new Set();dist[0]=0;
  for(let k=0;k<n;k++){
    let i=-1;for(let j=0;j<n;j++)if(!done.has(j)&&(i<0||dist[j]<dist[i]))i=j;
    if(i<0||!Number.isFinite(dist[i])||i===1)break;done.add(i);
    for(let j=1;j<n;j++){if(j===i||done.has(j)||!(i===0?startClear(nodes[i],nodes[j]):clear(nodes[i],nodes[j])))continue;
      const d=dist[i]+len(nodes[i].x-nodes[j].x,nodes[i].z-nodes[j].z);
      if(d<dist[j]){dist[j]=d;prev[j]=i;}}
  }
  if(!Number.isFinite(dist[1]))return [];
  const path=[];for(let i=1;i>0;i=prev[i])path.unshift(nodes[i]);return path;
}
export function targetFor(sim,e){
  const candidates=sim.heroes.filter(h=>!h.downed).map(h=>({x:h.x,z:h.z,kind:'hero',ref:h,key:h.id}));
  candidates.push({x:sim.core.x,z:sim.core.z,kind:'core',ref:sim.core,key:2});
  const score=t=>{
    const d=len(t.x-e.x,t.z-e.z),visible=sim.losClear(e.x,e.z,t.x,t.z,e.type==='bomber'?CFG.proj.bombR:CFG.proj.orbR);
    // Visibility and useful range lead. Role, recent pressure and formation
    // break ties; the closest body is never the entire target-selection rule.
    let v=(visible?2.45:0)+1.8/(1+d*.16);
    if(t.kind==='core')v+=e.type==='bomber'?.68:e.type==='shield'?.34:.08;
    else{v+=t.ref.aggroT>0?.72:0;v-=t.ref.immunity>0?.65:0;}
    if(t.key===e.targetKey)v+=.24;
    const pressure=e.targetLoads?.[t.key]??0;
    v-=pressure*1.15;
    if(t.key===e.targetKey){
      const focus=Math.max(0,sim.time-(e.targetSince??sim.time)-CFG.ai.targetMaxFocus);
      v-=Math.min(1.7,focus*.28);
    }
    v-=sim.enemies.filter(o=>o!==e&&!o.dead&&o.targetKey===t.key).length*.42;
    return v;
  };
  candidates.sort((a,b)=>score(b)-score(a)||a.key-b.key);return candidates[0];
}
export function attackRange(sim,e,dx,dz,max,r){
  let t=1;for(const w of sim.walls){if(w.broken)continue;const q=segAABB(e.x,e.z,dx*max,dz*max,r,w);if(q!==null)t=Math.min(t,q);}
  return max*t;
}
export function aimLength(sim,e,dx,dz){return attackRange(sim,e,dx,dz,32,e.type==='bomber'?CFG.proj.bombR:CFG.proj.orbR);}
export function tacticalGoal(sim,e,target,range,options={}){
  const def=sim.getLevel?.()??LEVELS[sim.room],d=len(e.x-target.x,e.z-target.z),a=Math.atan2(e.z-target.z,e.x-target.x);
  const margin=e.radius+.25, candidates=[],aimRadius=e.type==='rammer'?e.radius:e.type==='bomber'?CFG.proj.bombR:CFG.proj.orbR;
  // Ordinary navigation holds a valid lane. After an attack, relocation asks
  // for a different lane and commits it until reached; there is no sine orbit.
  const crowded=sim.enemies.some(o=>o!==e&&!o.dead&&o.id<e.id&&len(e.x-o.x,e.z-o.z)<1.45);
  if(!options.relocate&&!crowded&&len(e.x-sim.core.x,e.z-sim.core.z)>=coreObstacleRadius(sim,e)+e.radius+.02&&d>=range*.77&&d<=range*1.22&&sim.losClear(e.x,e.z,target.x,target.z,aimRadius))return {x:e.x,z:e.z};
  const side=options.side??1;
  const angles=options.relocate?[side*.42,side*.7,-side*.42,-side*.7,side*1.1,-side*1.1,Math.PI]:[0,.5,-.5,1,-1,1.6,-1.6,Math.PI];
  for(const da of angles)for(const r of [range,range*.82]){
    const p={x:clamp(target.x+Math.cos(a+da)*r,-def.hx+margin,def.hx-margin),z:clamp(target.z+Math.sin(a+da)*r,-def.hz+margin,def.hz-margin)};
    if(options.relocate&&len(p.x-e.x,p.z-e.z)<CFG.ai.relocateMin)continue;
    if(!sim.losClear(p.x,p.z,p.x,p.z,margin)||!sim.losClear(p.x,p.z,target.x,target.z,aimRadius))continue;
    if(len(p.x-sim.core.x,p.z-sim.core.z)<coreObstacleRadius(sim,e)+e.radius+.08)continue;
    const crowd=sim.enemies.reduce((s,o)=>s+(o!==e&&!o.dead?Math.max(0,1.8-len(p.x-o.x,p.z-o.z)):0),0);
    const travel=len(e.x-p.x,e.z-p.z),sideCost=options.relocate&&Math.sign(da)!==side?.65:0;
    const nearHero=sim.heroes.reduce((v,h)=>v+Math.max(0,1.8-len(p.x-h.x,p.z-h.z)),0);
    candidates.push({p,cost:travel+Math.abs(len(p.x-target.x,p.z-target.z)-range)*.7+crowd*2+nearHero*1.6+sideCost});
  }
  candidates.sort((a,b)=>a.cost-b.cost);
  for(const c of candidates){const route=routeTo(sim,e,c.p);if(route.length)return c.p;}
  if(len(e.x-sim.core.x,e.z-sim.core.z)<coreObstacleRadius(sim,e)+e.radius+.02){
    const exit=routeTo(sim,e,{x:e.x,z:e.z});if(exit.length)return exit.at(-1);
  }
  return {x:e.x,z:e.z};
}
