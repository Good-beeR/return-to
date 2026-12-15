import { CFG } from './config.js';

// A finite schedule becomes visible one entry at a time as capacity opens.
// dueAt includes the authored delay; queued warnings always last a full second.
export function createEncounterDirector(sim){
  const def=sim.getEncounter();if(def.objective.kind==='lesson')return null;
  const reserve=def.waves.flatMap((wave,squadIndex)=>wave.map((entry,entryIndex)=>({
    ...entry,squadIndex,entryIndex,dueAt:def.objective.duration*def.objective.triggers[squadIndex]+(entry.delay??0)
  }))).sort((a,b)=>a.dueAt-b.dueAt||a.squadIndex-b.squadIndex||a.entryIndex-b.entryIndex);
  return {elapsed:0,reserve,announcedSquads:[],announcedCount:0,closed:false,
    ...(def.actBattle?{actBattle:def.actBattle,nextAt:0,skips:[],openingBomb:def.actBattle===4?'waiting':null}:{})};
}

// Static clearance is checked with the layout. Recheck moving bodies twice:
// first before placing a warning, then in-place at its actual expiration.
function actSpawnClear(sim,point,type,warning=false){
  const radius=CFG.enemy[type].radius;
  const clear=(other,distance)=>Math.hypot(other.x-point.x,other.z-point.z)>=distance;
  return clear(sim.core,radius+CFG.core.radius+.3)&&
    sim.heroes.every(h=>clear(h,warning?2.4:radius+CFG.hero.radius+.35))&&
    sim.enemies.every(e=>e.dead||clear(e,radius+e.radius+.3))&&
    sim.spawnQueue.every(s=>s===point||s.done||clear(s,radius+CFG.enemy[s.type].radius+.4))&&
    (!sim.barrel||sim.barrel.inSlot||clear(sim.barrel,radius+CFG.barrel.radius+.25));
}
function actSpawnPoint(sim,entry){
  const sectors=sim.getLevel().operation.spawnSectors;
  const options=entry.required?[entry.sector]:[entry.sector,...Object.keys(sectors).filter(k=>k!==entry.sector)];
  for(const sector of options){
    const points=sectors[sector];
    for(let i=0;i<points.length;i++){
      const point=(entry.point+i)%points.length,p=points[point];
      if(entry.firstRam&&p.z!==entry.z)continue;
      if(actSpawnClear(sim,p,entry.type,true))return {...p,sector,point};
    }
  }
  return null;
}
function actSpawnCancel(sim,entry,reason){
  const d=sim.operation.director;
  const info={type:entry.type,sector:entry.sector,at:d.elapsed,reason};
  d.skips.push(info);
  sim.ev({t:'spawnCancelled',...info,x:entry.x,z:entry.z});
}
export function holdActSpawn(sim,entry,dt){
  const d=sim.operation?.director;
  if(sim.run?.act!==1||actSpawnClear(sim,entry,entry.type))return false;
  entry.t=0;entry.held=(entry.held??0)+dt;
  // The lesson has no director. Preserve its order and wait at the marker.
  if(!d)return true;
  if(entry.held>=4){
    entry.done=true;actSpawnCancel(sim,entry,'occupied');
    if(entry.required&&!d.closed){
      d.reserve.unshift({...entry,t:0,held:0,done:false,wait:0});
      d.nextAt=Math.max(d.nextAt,d.elapsed+.1);
    }
  }
  return true;
}
function actBombLesson(sim,d){
  if(!d.openingBomb||d.openingBomb==='done')return false;
  if(d.openingBomb==='flying'){
    if(sim.projectiles.some(p=>!p.dead&&p.kind==='bomb')||sim.heroes.some(h=>h.slot?.kind==='bomb'))return true;
    d.nextAt=Math.max(d.nextAt,d.elapsed+1);
  }else if(!d.openingId||sim.enemies.some(e=>!e.dead&&e.id===d.openingId))return true;
  d.openingBomb='done';
  return false;
}
export function encounterReserveEmpty(sim){return !sim.operation?.director||sim.operation.director.reserve.length===0;}
export function closeEncounterDirector(sim){
  const d=sim.operation?.director;if(!d)return;
  d.closed=true;d.reserve=[];
}
export function stepEncounterDirector(sim,dt){
  const op=sim.operation,d=op?.director;
  if(!d||d.closed||op.phase!=='working'||sim.phase!=='combat'||!(dt>0))return;
  d.elapsed+=dt;
  const def=sim.getEncounter();
  const demonstrating=d.actBattle===4&&actBombLesson(sim,d);
  let free=def.objective.maxAlive-sim.enemies.filter(e=>!e.dead).length-sim.spawnQueue.filter(e=>!e.done).length;
  while(free>0&&d.reserve.length&&d.reserve[0].dueAt<=d.elapsed+1e-8){
    const entry=d.reserve[0];
    if(d.actBattle){
      if((entry.squadIndex&&demonstrating)||d.elapsed+1e-8<d.nextAt)return;
      const location=actSpawnPoint(sim,entry);
      if(!location){
        entry.wait=(entry.wait??0)+dt;
        if(!entry.required&&entry.wait>=4){actSpawnCancel(sim,entry,'no-sector');d.reserve.shift();}
        return;
      }
      Object.assign(entry,location);
      const longPause=d.actBattle===2&&entry.squadIndex===1||d.actBattle===5&&entry.squadIndex===0;
      d.nextAt=d.elapsed+(longPause&&!entry.entryIndex?3:1.4);
    }
    d.reserve.shift();
    sim.spawnQueue.push({...entry,t:CFG.spawnTelegraph});
    d.announcedCount++;op.announcedCount=d.announcedCount;
    if(!d.announcedSquads.includes(entry.squadIndex)){
      d.announcedSquads.push(entry.squadIndex);op.nextSquad=d.announcedSquads.length;sim.waveIndex=op.nextSquad;
      sim.ev({t:'squadAnnounced',squad:entry.squadIndex+1,total:def.waves.length,
        sectors:[...new Set(def.waves[entry.squadIndex].map(s=>s.sector))]});
      sim.ev({t:'waveStart',wave:sim.waveIndex,total:def.waves.length});
    }
    free--;
  }
}

// This budget only admits new windups. An announced attack is never cancelled
// or retargeted to enforce a later count, preserving readable response windows.
export function getAttackPressure(sim,exclude=null){
  let windups=0,dangerous=0;
  for(const enemy of sim.enemies){
    if(enemy===exclude||enemy.dead)continue;
    if(enemy.state==='aim'||enemy.state==='telegraph')windups++;
    if(enemy.type==='bomber'&&enemy.state==='aim'||enemy.type==='rammer'&&(enemy.state==='telegraph'||enemy.state==='charge'))dangerous++;
  }
  dangerous+=sim.projectiles.filter(p=>!p.dead&&p.faction==='hostile'&&p.kind==='bomb').length;
  return {windups,dangerous};
}
export function canBeginEnemyAttack(sim,enemy){
  if(!sim.operation||sim.getEncounter().objective.kind==='lesson'&&!sim.getEncounter().actBattle)return true;
  const budget=sim.getEncounter().pressure??{maxWindups:2,maxDangerous:2},active=getAttackPressure(sim,enemy);
  if(active.windups>=budget.maxWindups)return false;
  if((enemy.type==='bomber'||enemy.type==='rammer')&&active.dangerous>=budget.maxDangerous)return false;
  return true;
}
