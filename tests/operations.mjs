import assert from 'node:assert/strict';
import { Simulation } from '../src/simulation.js';
import { CFG } from '../src/config.js';
import { LEVELS, getLevelDef } from '../src/levels.js';
import { ENCOUNTERS, getEncounterDef } from '../src/encounters.js';
import { RUN_NODES, completeRunEncounter, getRunRouteLength } from '../src/run.js';
import { OPERATION_TUNING, createOperation, cargoReady } from '../src/operation.js';
import { captureState, applyState } from '../src/net-state.js';
import { sampleEntityPose, sampleOperationTransport } from '../src/presentation.js';
import { routeTo, tacticalGoal, coreObstacleRadius } from '../src/tactics.js';
import { segAABB, len } from '../src/math.js';

let pass=0,total=0;
const idle=[{},{}],dt=CFG.dt;
function test(name,fn){total++;try{fn();pass++;console.log(`PASS OP${total} ${name}`);}catch(e){console.error(`FAIL OP${total} ${name}: ${e.stack}`);}}
function tick(s,n=1,cmds=idle){for(let i=0;i<n;i++)s.step(dt,cmds);}
function until(s,predicate,max=600){let i=0;while(!predicate()&&i++<max)s.step(dt,idle);assert(predicate(),'stage timed out: '+s.operation.phase);}
function put(s,seat,p){Object.assign(s.heroes[seat],{x:p.x,z:p.z,px:p.x,pz:p.z,vx:0,vz:0});s.heroes[seat].drive.vx=0;s.heroes[seat].drive.vz=0;}
function setup(node='crash',options={}){const s=new Simulation(71,options);if(node!=='crash')s.loadNode(node);until(s,()=>s.operation.phase==='setup');tick(s);return s;}
function start(s){put(s,0,s.getLevel().operation.console);tick(s);assert(s.getOperationAction(0).canInteract);s.step(dt,[{interactPressed:true},{}]);assert.equal(s.operation.phase,'working');tick(s);return s;}
function working(node='power_foundry'){return start(setup(node));}
// Pressure tests leave the crew idle to observe the entire scripted sequence.
function raiseFixtureHealth(s){
  for(const hero of s.heroes)hero.maxHp=hero.hp=1e6;
  s.core.max=s.core.hp=1e6;
}
// Lifecycle fixtures explicitly finish clamps; combat playtests hit them through normal shots.
function completeTaskFixture(s){if(s.operation.task){for(const c of s.operation.task.clamps)c.remainingHits=0;s.operation.task.complete=true;}}
function finishWork(s){
  completeTaskFixture(s);
  if(s.getEncounter().objective.kind==='lesson'){s.waveIndex=s.getEncounter().waves.length;s.enemies=[];s.spawnQueue=[];}
  else s.operation.workElapsed=s.getEncounter().objective.duration-dt;
  tick(s);assert.equal(s.operation.phase,'boarding');tick(s);
}
function board(s){for(let i=0;i<2;i++)put(s,i,s.getLevel().operation.boarding[i]);tick(s);s.step(dt,[{interactPressed:true},{interactPressed:true}]);assert.equal(s.operation.phase,'departing');}

test('Production defaults to physical arrival; isolated combat is explicit',()=>{
  const s=new Simulation(71),fixture=new Simulation(71,{operations:false});
  assert.equal(s.operation.phase,'arriving');assert.equal(s.phase,'combat');assert.equal(s.isLive(),false);
  assert.equal(fixture.operation,null);assert(fixture.isLive());assert(fixture.getControlPolicy().combat);
  assert.deepEqual(s.getControlPolicy(),{move:false,aim:false,combat:false,interact:false,support:false});
});
test('Stable route → encounter → geometry IDs contain no scenario data in LEVELS',()=>{
  assert.equal(LEVELS.length,6);assert.equal(RUN_NODES.length,7);assert.equal(ENCOUNTERS.length,7);
  for(const n of RUN_NODES){assert(!('levelIndex' in n));assert(!('waves' in n));const e=getEncounterDef(n.encounterId);assert(e);assert(getLevelDef(e.levelId));assert(e.objective.title);assert(e.objective.actionName);}
  for(const l of LEVELS){assert(!('waves' in l));assert(!('tutorial' in l));assert([0,1,2].includes(l.theme));}
  const a=getEncounterDef(getRunNodeById('power_yard').encounterId),b=getEncounterDef(getRunNodeById('power_foundry').encounterId);
  assert.deepEqual(a.waves.map(w=>w.map(e=>e.type)),b.waves.map(w=>w.map(e=>e.type)));
  assert.deepEqual(getRunNodeById('power_yard').reward,getRunNodeById('power_foundry').reward);
});
function getRunNodeById(id){return RUN_NODES.find(n=>n.id===id);}
test('Route progress follows the longest authored path and rejects broken graphs',()=>{
  assert.equal(getRunRouteLength(),5);
  assert.equal(getRunRouteLength([{id:'crash',next:['short','long']},{id:'short',next:[]},{id:'long',next:['finish']},{id:'finish',next:[]}]),3);
  assert.throws(()=>getRunRouteLength([{id:'crash',next:['missing']}]),/Unknown expedition node/);
  assert.throws(()=>getRunRouteLength([{id:'crash',next:['loop']},{id:'loop',next:['crash']}]),/Cycle/);
  assert.throws(()=>getRunRouteLength([{id:'crash',next:[]},{id:'crash',next:[]}]),/Duplicate/);
});
test('Vehicle corridors, pads and console are authored in clear accessible space on every arena',()=>{
  for(const l of LEVELS){
    const s=new Simulation(71,{operations:false});s.loadRoom(LEVELS.indexOf(l));
    for(const path of [l.operation.entryPath,l.operation.exitPath])for(let i=1;i<path.length;i++)for(const wall of l.walls){
      assert.equal(segAABB(path[i-1].x,path[i-1].z,path[i].x-path[i-1].x,path[i].z-path[i-1].z,CFG.core.radius,wall),null,l.id+' vehicle corridor');
    }
    for(const p of [l.operation.console,...l.operation.boarding]){
      assert(s.losClear(p.x,p.z,p.x,p.z,CFG.hero.radius),l.id+' blocked marker');
      const hero={...s.heroes[0],type:'receiver',radius:CFG.hero.radius};
      assert(routeTo(s,hero,p).length,l.id+' unreachable marker');
    }
    assert(len(l.operation.objective.x-l.core.x,l.operation.objective.z-l.core.z)>CFG.core.radius);
  }
});
test('Arrival carries both heroes, ignores all input, emits no enemies and parks at dock',()=>{
  const s=new Simulation(71),hp=s.core.hp,charge=s.operation.shield.cooldown;
  const active=[{mx:1,mz:-1,catch:true,catchPressed:true,interactPressed:true,supportPressed:true},{mx:-1,mz:1,catch:true,interactPressed:true}];
  for(let i=0;i<25;i++){s.step(dt,active);assert.equal(s.enemies.length,0);assert.equal(s.spawnQueue.length,0);assert.equal(s.projectiles.length,0);assert(!s.heroes.some(h=>h.active));}
  assert(s.core.z<6.8);assert(s.heroes.every(h=>len(h.x-s.core.x,h.z-s.core.z)<.7));
  until(s,()=>s.operation.phase==='setup');assert.equal(s.core.hp,hp);assert.equal(s.operation.shield.cooldown,charge);
  assert.equal(s.core.z,s.getLevel().operation.dock.z);assert.equal(s.operation.rideMix,0);assert.equal(s.time,0);
  for(const h of s.heroes){const p=s.getLevel().operation.boarding[h.id];assert(len(h.x-p.x,h.z-p.z)<1e-8);}
});
test('Horizontal arrival keeps a unit heading and rigid passenger offsets',()=>{
  const s=new Simulation(71),level=structuredClone(s.getLevel());
  level.operation.entryPath=[{x:0,z:0},{x:1,z:0}];
  level.operation.dock={x:1,z:0,dx:0,dz:-1};s.getLevel=()=>level;
  s.operation=createOperation(s);
  assert.equal(s.core.dx,1);assert.equal(s.core.dz,0);
  assert.equal(s.core.pdx,1);assert.equal(s.core.pdz,0);
  for(let i=0;i<4;i++){
    assert.equal(len(s.core.dx,s.core.dz),1);
    for(const h of s.heroes){
      assert(Math.abs(h.x-s.core.x-.10)<1e-8);
      assert(Math.abs(h.z-s.core.z-(h.id===0?-.55:.55))<1e-8);
      assert.equal(h.dx,1);assert.equal(h.dz,0);
    }
    tick(s);
  }
  level.operation.entryPath[1]={x:0,z:0};s.operation=createOperation(s);
  assert.equal(s.core.dx,0);assert.equal(s.core.dz,-1);
});
test('Setup can move but cannot catch, damage core or start away from the console',()=>{
  const s=setup(),h=s.heroes[0],x=h.x;s.step(dt,[{mx:1,catch:true,interactPressed:true,supportPressed:true},{}]);
  assert(h.x>x);assert(!h.active);assert.equal(s.operation.phase,'setup');assert.equal(s.operation.shield.cooldown,0);assert.equal(s.operation.shield.t,0);
  s.damageCore(20,0,0);assert.equal(s.core.hp,100);assert.equal(s.enemies.length,0);assert.equal(s.time,0);
});
test('Setup double press starts once and cannot spend support in the new stage',()=>{
  const s=setup();put(s,0,s.getLevel().operation.console);put(s,1,{x:.9,z:s.getLevel().operation.console.z});tick(s);
  s.step(dt,[{interactPressed:true,supportPressed:true},{interactPressed:true,supportPressed:true}]);
  assert.equal(s.operation.phase,'working');assert.equal(s.operation.revision,2);assert.equal(s.operation.shield.cooldown,0);assert.equal(s.operation.shield.t,0);
  assert.equal(s.events.filter(e=>e.t==='operationStart').length,1);assert(!s.getOperationAction(0).canSupport);
  tick(s,4,[{interactPressed:true,supportPressed:true},{}]);assert.equal(s.operation.shield.cooldown,0);assert.equal(s.operation.shield.t,0);
  tick(s);assert(s.getOperationAction(0).canSupport);
});
test('A fresh portal press opens on the first working step without an artificial neutral frame',()=>{
  for(const seat of [0,1]){
    const s=setup('crash',{tutorial:true});put(s,0,s.getLevel().operation.console);tick(s);
    s.step(dt,[{interactPressed:true},{}]);assert.equal(s.operation.phase,'working');
    assert(s.heroes.every(h=>!h.active&&!h.needsRelease));
    s.step(dt,s.heroes.map(h=>h.id===seat?{catch:true,catchPressed:true}:{}));
    const h=s.heroes[seat];assert(h.active);assert.equal(h.portalState,'active');
    assert(Math.abs(h.charge-(1-CFG.hero.portalDrain*dt))<1e-8);
    assert.equal(s.heroes[1-seat].charge,1);assert(!s.heroes[1-seat].active);
  }
});
test('A portal held through setup remains closed until release, even though setup filters actionHeld',()=>{
  for(const seat of [0,1]){
    const s=setup('crash',{tutorial:true});put(s,0,s.getLevel().operation.console);
    const held=s.heroes.map(h=>h.id===seat?{catch:true,catchPressed:false}:{});
    tick(s,2,held);assert.equal(s.heroes[seat].actionHeld,false,'setup filters combat state');
    s.step(dt,held.map((cmd,id)=>id===0?{...cmd,interactPressed:true}:cmd));
    assert.equal(s.operation.phase,'working');assert(s.heroes[seat].needsRelease);
    assert(!s.heroes[1-seat].needsRelease,'the idle partner is not locked');
    tick(s,12,held);assert(!s.heroes[seat].active);assert.equal(s.heroes[seat].charge,1);
    tick(s);s.step(dt,held.map((cmd,id)=>id===seat?{...cmd,catchPressed:true}:cmd));
    assert(s.heroes[seat].active);assert(s.heroes[seat].charge<1);
  }
});
test('Finite pressure respects the active cap and ends work without a kill-last condition',()=>{
  for(const node of ['power_yard','power_foundry','service_depot','scrap_exchange','nav_wreck','launch']){
    const s=working(node);completeTaskFixture(s);raiseFixtureHealth(s);
    const def=s.getEncounter();let peak=0;
    for(let i=0;i<Math.ceil((def.objective.duration+1)/dt)&&s.operation.phase==='working';i++){
      tick(s);peak=Math.max(peak,s.enemies.length+s.spawnQueue.length);
    }
    assert.equal(s.operation.phase,'boarding',node);assert(peak<=def.objective.maxAlive,node+' cap '+peak);
    assert(s.operation.spawnsClosed);assert(s.enemies.length+s.spawnQueue.length>0,node+' should board under live pressure');
    const count=s.operation.announcedCount,progress=s.operation.progress;
    tick(s,300);assert.equal(s.operation.announcedCount,count,node+' hidden groups after cargo');assert.equal(s.operation.progress,progress);
    assert.equal(s.run.scrap,0);assert.deepEqual(s.run.completed,[]);
  }
});
test('All finite groups must be announced and cleared before expedited work',()=>{
  const s=working('power_foundry'),def=s.getEncounter();completeTaskFixture(s);raiseFixtureHealth(s);
  for(let i=0;i<Math.ceil(def.objective.duration/dt)&&s.operation.phase==='working';i++){
    s.enemies=[];s.spawnQueue=[];
    const before=s.operation.nextSquad;tick(s);
    if(s.operation.director.reserve.length)assert(!s.operation.expedited);
  }
  assert.equal(s.operation.phase,'boarding');assert.equal(s.operation.nextSquad,def.waves.length);assert(s.operation.expedited);
  assert(s.time<def.objective.duration-5,'fast clear should materially shorten the operation');
});
test('Cargo boundary preserves velocity, loaded shot, portal and live projectiles',()=>{
  const s=working('power_foundry');s.enemies=[];s.spawnQueue=[];s.operation.nextSquad=0;
  const h=s.heroes[0],p=s.addProjectile({kind:'orb',faction:'hostile',x:10,z:0,vx:0,vz:.1,baseDamage:25});
  h.slot={kind:'orb',baseDamage:25,baseSpeed:8.2,combo:0};h.releaseT=2;h.chargeReadyT=0;
  s.heroes[1].needsRelease=false;tick(s,8,[{mx:1},{catch:true}]);const before={releaseT:h.releaseT,charge:s.heroes[1].charge};
  completeTaskFixture(s);s.operation.workElapsed=s.getEncounter().objective.duration-dt;s.step(dt,[{mx:1},{catch:true}]);
  assert.equal(s.operation.phase,'boarding');assert(h.slot);assert(h.releaseT<before.releaseT&&h.releaseT>1.5);
  assert(h.drive.vx>0);assert(s.heroes[1].active);assert(s.heroes[1].charge<before.charge);assert(s.projectiles.includes(p));
  assert.equal(s.run.scrap,0);assert(!completeRunEncounter(s));
});
test('Boarding is own-pad interaction; moving out and pause cancel only pending readiness',()=>{
  const s=working();finishWork(s);const pads=s.getLevel().operation.boarding;
  put(s,0,pads[1]);tick(s);assert(!s.getOperationAction(0).canInteract);
  put(s,0,pads[0]);tick(s);s.step(dt,[{interactPressed:true},{}]);assert.deepEqual(s.operation.boarded,[true,false]);
  tick(s);assert.equal(s.getOperationAction(0).interaction,'unboard');
  put(s,0,{x:pads[0].x-1.1,z:pads[0].z});tick(s);assert.deepEqual(s.operation.boarded,[false,false]);
  put(s,0,pads[0]);tick(s);s.step(dt,[{interactPressed:true},{}]);const time=s.time,revision=s.operation.revision;
  assert(s.cancelDeparture());assert.deepEqual(s.operation.boarded,[false,false]);assert.equal(s.operation.phase,'boarding');
  assert.equal(s.operation.revision,revision);assert.equal(s.time,time);assert.equal(s.operation.shield.cooldown,0);assert.equal(s.operation.shield.t,0);
});
test('Both current pad confirmations accept departure; reward commits once at actual exit',()=>{
  const s=working('power_foundry');finishWork(s);board(s);
  assert.equal(s.phase,'combat');assert.equal(s.run.scrap,0);assert.deepEqual(s.run.parts,[]);assert(!completeRunEncounter(s));
  const hp=s.core.hp,time=s.time,positions=s.enemies.map(e=>[e.x,e.z]);assert.equal(s.cancelDeparture(),false);
  tick(s,10);assert.equal(s.operation.phase,'departing');assert.equal(s.core.hp,hp);assert.equal(s.time,time);assert.deepEqual(s.enemies.map(e=>[e.x,e.z]),positions);
  until(s,()=>s.phase==='route');assert.equal(s.operation.phase,'complete');assert.equal(s.run.scrap,7);assert.deepEqual(s.run.parts,['power']);
  const result=structuredClone(s.run.result);tick(s,200);assert.deepEqual(s.run.result,result);assert.equal(s.run.scrap,7);
  assert.equal(s.events.filter(e=>e.t==='encounterComplete').length,1);assert.equal(s.projectiles.length,0);assert.equal(s.enemies.length,0);
});
test('Idle setup, route and cancelled boarding cannot farm charge, loot or repairs',()=>{
  const s=setup();s.heroes[0].hp=21;s.heroes[1].hp=34;s.core.hp=48;tick(s,1500);
  assert.equal(s.operation.phase,'setup');assert.equal(s.enemies.length,0);assert.equal(s.run.scrap,0);assert.deepEqual(s.heroes.map(h=>h.hp),[21,34]);assert.equal(s.core.hp,48);
  start(s);finishWork(s);s.operation.shield.cooldown=24;s.cancelDeparture();tick(s,180);
  assert(Math.abs(s.operation.shield.cooldown-21)<1e-6);assert.equal(s.run.scrap,0);board(s);until(s,()=>s.phase==='route');
  const hp=s.heroes.map(h=>h.hp),scrap=s.run.scrap;tick(s,1500);assert.deepEqual(s.heroes.map(h=>h.hp),hp);assert.equal(s.run.scrap,scrap);
});
test('Shared shield can be triggered anywhere and both buttons share one cooldown',()=>{
  const s=working();raiseFixtureHealth(s);
  put(s,0,{x:10,z:6});tick(s);assert(s.getOperationAction(0).canSupport);
  s.heroes[0].dx=1;s.heroes[0].dz=0;s.step(dt,[{supportPressed:true},{supportPressed:true}]);
  const shield=s.operation.shield;
  assert(shield.t>7.9);assert.equal(shield.activatedBy,0);assert.equal(shield.uses,1);
  assert(shield.dx<1&&shield.dz>0,'active sector must rotate in the simulation');
  assert.equal(s.events.filter(e=>e.t==='shieldOn').length,1);
  tick(s,Math.ceil(8/dt));assert.equal(shield.t,0);assert(shield.cooldown>23.9);assert(!s.getOperationAction(1).canSupport);
  tick(s,Math.ceil(24/dt));assert.equal(shield.cooldown,0);assert(s.getOperationAction(1).canSupport);
  s.step(dt,[{},{supportPressed:true}]);assert.equal(shield.uses,2);assert.equal(shield.activatedBy,1);assert(shield.t>7.9);
});
test('Departure turns the collector and seated crew continuously without swapping sides',()=>{
  const s=working('power_foundry');finishWork(s);board(s);
  let old=s.heroes.map(h=>({x:h.x,z:h.z})),previous={dx:s.core.dx,dz:s.core.dz};
  for(let i=0;i<600&&s.phase==='combat';i++){
    tick(s);
    if(s.operation.boardingElapsed>=s.operation.boardingDuration+1e-9)throw new Error('boarding overrun');
    const angle=Math.acos(Math.max(-1,Math.min(1,previous.dx*s.core.dx+previous.dz*s.core.dz)));
    assert(angle<=OPERATION_TUNING.vehicleTurnRate*dt+1e-6,'instant vehicle rotation');
    for(let n=0;n<2;n++)assert(len(s.heroes[n].x-old[n].x,s.heroes[n].z-old[n].z)<.12,'passenger discontinuity');
    old=s.heroes.map(h=>({x:h.x,z:h.z}));previous={dx:s.core.dx,dz:s.core.dz};
  }
  assert.equal(s.phase,'route');
});
test('Starting the operation begins the lesson without an extra portal-ready gate',()=>{
  const s=working('crash');s.tutorialEnabled=true;s.loadNode('crash');until(s,()=>s.operation.phase==='setup');tick(s);start(s);
  tick(s,240);assert.equal(s.tutorial.stage,'catch');assert(s.tutorial.shotsFired>0);assert.equal(s.operation.phase,'working');
  assert.equal(s.enemies.length,1);assert(s.tutorial.safeRules);assert.equal(s.run.scrap,0);
  s.waveIndex=s.getEncounter().waves.length;s.enemies=[];s.spawnQueue=[];tick(s);
  assert.equal(s.operation.phase,'boarding');assert.equal(s.tutorial.stage,'done');assert(!s.tutorial.safeRules);
});
test('Operation snapshots are plain JSON and preserve authoritative pose and available actions',()=>{
  const s=working();finishWork(s);const keys=['operation','core','run','levelId','room','roomVersion','phase'];
  const copy=JSON.parse(JSON.stringify(Object.fromEntries(keys.map(k=>[k,s[k]]))));
  assert.deepEqual(copy.operation,s.operation);assert.deepEqual(copy.core,s.core);assert.equal(copy.levelId,s.getLevel().id);
  const replica=Object.create(Simulation.prototype);Object.assign(replica,s,copy);
  assert.deepEqual(replica.getControlPolicy(),s.getControlPolicy());assert.deepEqual(replica.getOperationAction(0),s.getOperationAction(0));
});
test('Every authored ranged spawn can find a firing route outside the collector standoff',()=>{
  for(const node of RUN_NODES){
    const s=setup(node.id);start(s);
    for(const spawn of s.getEncounter().waves.flat())if(CFG.enemy[spawn.type].providesAmmo){
      s.enemies=[];const e=s.addEnemy(spawn.type,spawn.x,spawn.z),c=CFG.enemy[e.type];
      const goal=tacticalGoal(s,e,s.core,c.range??c.keepDist??c.holdDist),path=routeTo(s,e,goal);
      assert(path.length,node.id+'/'+e.type+' no route');assert(len(goal.x-s.core.x,goal.z-s.core.z)>=coreObstacleRadius(s,e)+e.radius-1e-6);
    }
  }
});
test('Every arrival brakes, settles and lowers onto a clear own pad without changing control epochs',()=>{
  for(let room=0;room<LEVELS.length;room++){
    const s=new Simulation(71);s.loadRoom(room);const level=s.getLevel(),op=s.operation;
    let frames=0,settled=0,peak=0,lastMovingSpeed=0,sawSlowdown=false;
    while(op.phase==='arriving'&&frames++<600){
      const before=s.heroes.map(h=>({x:h.x,z:h.z})),core={x:s.core.x,z:s.core.z},previousSpeed=op.vehicleSpeed;
      tick(s);const speed=len(s.core.x-core.x,s.core.z-core.z)/dt;
      assert(speed<=OPERATION_TUNING.vehicleSpeed+1e-8,level.id+' vehicle cap');
      if(previousSpeed>op.vehicleSpeed&&op.transportStage==='approach')sawSlowdown=true;
      if(speed>1e-8)lastMovingSpeed=speed;
      if(op.transportStage==='settle'){
        settled++;assert.equal(speed,0);assert.equal(op.rideMix,1);assert.equal(op.vehicleSpeed,0);
      }
      if(op.phase==='arriving')assert.equal(op.revision,0,'internal stages must not reset world input');
      for(const h of s.heroes){
        const from=before[h.id],step=len(h.x-from.x,h.z-from.z);peak=Math.max(peak,step/dt);
        assert(step/dt<=CFG.hero.speed+1e-8,level.id+' transfer cap');
        assert(Math.abs(h.x)+CFG.hero.radius<=level.hx&&Math.abs(h.z)+CFG.hero.radius<=level.hz,level.id+' transfer outside bounds');
        for(const wall of s.walls)assert.equal(segAABB(from.x,from.z,h.x-from.x,h.z-from.z,CFG.hero.radius,wall),null,level.id+' transfer crosses wall');
        if(op.rideMix<1-1e-8)assert(len(h.x-s.core.x,h.z-s.core.z)>=CFG.core.radius+CFG.hero.radius+.02,level.id+' lowered inside hull');
      }
    }
    assert.equal(op.phase,'setup');assert(sawSlowdown);assert(lastMovingSpeed<.1,level.id+' abrupt final stop');
    assert(settled*dt>=OPERATION_TUNING.settleTime-1e-8);assert(peak>1&&peak<CFG.hero.speed);
    assert.equal(op.revision,1);assert.equal(op.rideMix,0);assert.equal(op.transportStage,'idle');
    assert(Math.abs(op.vehicleDistance-len(level.operation.dock.x-level.operation.entryPath[0].x,level.operation.dock.z-level.operation.entryPath[0].z))<1e-8);
    for(const h of s.heroes){
      const pad=level.operation.boarding[h.id];assert(len(h.x-pad.x,h.z-pad.z)<1e-8);
      if(s.barrel)assert(len(h.x-s.barrel.x,h.z-s.barrel.z)>CFG.hero.radius+s.barrel.radius,'landing on barrel');
    }
    assert(len(s.heroes[0].x-s.heroes[1].x,s.heroes[0].z-s.heroes[1].z)>CFG.hero.radius*2,'overlapping exit pads');
    const distance=op.vehicleDistance;tick(s,8);assert.equal(op.vehicleDistance,distance);assert.equal(sampleOperationTransport(op,.2).height,0);
  }
});
test('One boarding confirmation keeps both robots under live combat control',()=>{
  const s=working('power_foundry');finishWork(s);for(let i=0;i<2;i++)put(s,i,s.getLevel().operation.boarding[i]);
  tick(s);s.step(dt,[{interactPressed:true},{}]);assert.deepEqual(s.operation.boarded,[true,false]);
  const before=s.heroes.map(h=>({x:h.x,z:h.z}));
  tick(s,8,[{mx:-1},{mx:1,catch:true}]);
  assert.equal(s.operation.phase,'boarding');assert.deepEqual(s.operation.boarded,[true,false]);
  assert(s.heroes[0].x<before[0].x&&s.heroes[1].x>before[1].x);assert(s.heroes[1].active);
  assert.deepEqual(s.getControlPolicy(),{move:true,aim:true,combat:true,interact:true,support:true});assert.equal(s.operation.rideMix,0);
  tick(s,20,[{mx:-1},{}]);assert.equal(s.operation.boarded[0],false);assert.equal(s.operation.phase,'boarding');
});
test('Boarding from pad edges is bounded, reaches deck height before the hull and preserves actual yaw',()=>{
  let longest=0;
  for(let room=0;room<LEVELS.length;room++)for(let sample=0;sample<16;sample++){
    const s=new Simulation(71);s.loadRoom(room);until(s,()=>s.operation.phase==='setup');tick(s);start(s);cargoReady(s);
    const pads=s.getLevel().operation.boarding,angle=sample*Math.PI/8;
    for(let i=0;i<2;i++){
      put(s,i,{x:pads[i].x+Math.cos(angle)*pads[i].radius*.999,z:pads[i].z+Math.sin(angle)*pads[i].radius*.999});
      s.heroes[i].dx=s.heroes[i].pdx=0;s.heroes[i].dz=s.heroes[i].pdz=1;
    }
    tick(s);assert(s.getOperationAction(0).canInteract&&s.getOperationAction(1).canInteract,'valid edge is still boardable');
    s.step(dt,[{interactPressed:true},{interactPressed:true}]);assert.equal(s.operation.phase,'departing');
    assert(s.operation.boardingDuration>=OPERATION_TUNING.boardTime);longest=Math.max(longest,s.operation.boardingDuration);
    const revision=s.operation.revision;
    let count=0;
    while(s.operation.boardingElapsed<s.operation.boardingDuration&&count++<120){
      const old=s.heroes.map(h=>({x:h.x,z:h.z,dx:h.dx,dz:h.dz}));tick(s);
      assert.equal(s.operation.revision,revision);assert.equal(s.operation.transportStage,'board');
      for(const h of s.heroes){
        const p=old[h.id],speed=len(h.x-p.x,h.z-p.z)/dt;
        const turn=Math.acos(Math.max(-1,Math.min(1,h.dx*p.dx+h.dz*p.dz)));
        assert(speed<=CFG.hero.speed+1e-7,'boarding pull exceeds walking speed');
        assert(turn<=OPERATION_TUNING.boardTurnRate*dt+1e-7,'boarding yaw jumps');
        for(const wall of s.walls)assert.equal(segAABB(p.x,p.z,h.x-p.x,h.z-p.z,CFG.hero.radius,wall),null,'edge transfer crosses wall');
        if(s.operation.rideMix<1-1e-8){
          assert(len(h.x-s.core.x,h.z-s.core.z)>=CFG.hero.radius+CFG.core.radius-1e-7,'grounded inside collector');
        }
      }
    }
    assert.equal(s.operation.rideMix,1);assert.equal(s.operation.boardingElapsed,s.operation.boardingDuration);
    for(const h of s.heroes){assert(Math.abs(h.dx-s.core.dx)<1e-8);assert(Math.abs(h.dz-s.core.dz)<1e-8);}
  }
  assert(longest>.9&&longest<1.01,'distant starts need a little more time, not more speed');
});
test('Boarding from ordinary pad centres combines the approach and rise instead of levitating in place',()=>{
  const s=working('power_foundry');finishWork(s);board(s);
  const from=s.heroes.map(h=>({x:h.x,z:h.z}));assert.deepEqual(s.operation.boardingSlideDelays,[0,0]);
  tick(s,6);assert(s.operation.rideMix>0&&s.operation.rideMix<1);
  for(const h of s.heroes){
    assert(len(h.x-from[h.id].x,h.z-from[h.id].z)>.02,'no approach during the rise');
    assert(len(h.x-s.core.x,h.z-s.core.z)>CFG.hero.radius+CFG.core.radius+.02,'low approach entered the hull');
  }
});
test('Transport height and odometer interpolate from the displayed snapshot and reset at a new scene',()=>{
  const server=new Simulation(71),client=new Simulation(71);
  until(server,()=>server.operation.transportStage==='unload'&&server.operation.rideMix<.9);
  applyState(client,captureState(server),{interpolate:false});
  for(let packet=0;packet<4;packet++){
    const before=sampleOperationTransport(client.operation,.37),hero=sampleEntityPose(client.heroes[0],.37);
    tick(server,3);applyState(client,captureState(server),{fromAlpha:.37});
    const first=sampleOperationTransport(client.operation,0),last=sampleOperationTransport(client.operation,1),middle=sampleOperationTransport(client.operation,.5);
    assert(Math.abs(first.height-before.height)<1e-12);assert(Math.abs(first.distance-before.distance)<1e-12);
    assert.deepEqual(sampleEntityPose(client.heroes[0],0),hero);
    assert(Math.abs(last.height-server.operation.rideMix*.54)<1e-12);
    assert(Math.abs(middle.height-(first.height+last.height)/2)<1e-12);
  }
  server.loadRoom(1);applyState(client,captureState(server),{fromAlpha:.4});
  assert.equal(sampleOperationTransport(client.operation,0).height,.54);assert.equal(sampleOperationTransport(client.operation,0).distance,0);
  tick(server,9);applyState(client,captureState(server),{interpolate:false});
  assert.equal(sampleOperationTransport(client.operation,0).distance,server.operation.vehicleDistance);
});
test('A snapshot resumes the same authoritative drive, stop, lowering and boarding progress',()=>{
  const check=server=>{
    const replica=new Simulation(71);applyState(replica,captureState(server),{interpolate:false});
    for(let i=0;i<7;i++){
      tick(server);tick(replica);
      assert.deepEqual(replica.operation,server.operation);assert.deepEqual(replica.core,server.core);
      assert.deepEqual(replica.heroes.map(h=>[h.x,h.z,h.dx,h.dz]),server.heroes.map(h=>[h.x,h.z,h.dx,h.dz]));
    }
  };
  const s=new Simulation(71);tick(s,12);check(s);
  until(s,()=>s.operation.transportStage==='settle');check(s);
  until(s,()=>s.operation.transportStage==='unload'&&s.operation.rideMix<.9);check(s);
  until(s,()=>s.operation.phase==='setup');tick(s);start(s);cargoReady(s);board(s);tick(s,20);check(s);
});
console.log(`\n${pass}/${total} operation checks passed`);if(pass!==total)process.exitCode=1;
