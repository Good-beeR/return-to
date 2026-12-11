// Regressions for the visible target-change snaps: run the real authoritative
// enemy update, then inspect the same facing consumed by shooting and rendering.
import assert from 'node:assert/strict';
import { Simulation } from '../src/simulation.js';
import { CFG } from '../src/config.js';
import { createTutorial, recordTutorialEvent, updateTutorial, TUTORIAL_TUNING } from '../src/tutorial.js';
import { captureState, applyState } from '../src/net-state.js';
import { sampleEntityPose } from '../src/presentation.js';

const cases=[];
const test=(name,run)=>cases.push({name,run});
const heading=entity=>Math.atan2(entity.dz,entity.dx);
const delta=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
const near=(a,b,epsilon=1e-8)=>assert.ok(Math.abs(a-b)<epsilon,`${a} != ${b}`);
const point=(entity,angle)=>{entity.dx=Math.cos(angle);entity.dz=Math.sin(angle);};
const rangeFor={shooter:5.2,shield:4,bomber:5.8,rammer:4.4};

function fixture(type='shooter',{tutorial=false,seed=91}={}){
  const sim=new Simulation(seed,{tutorial});
  sim.walls=[];sim.enemies=[];sim.projectiles=[];sim.spawnQueue=[];
  sim.waveT=999;sim.nextAttackAt=0;
  Object.assign(sim.core,{x:10,z:7});
  Object.assign(sim.heroes[0],{x:rangeFor[type],z:0});
  Object.assign(sim.heroes[1],{x:-10,z:-7});
  const enemy=sim.addEnemy(type,0,0);
  enemy.cd=0;enemy.targetKey=0;enemy.targetUntil=Infinity;enemy.decisionAt=Infinity;
  if(type==='shield'){enemy.open=true;enemy.openT=100;}
  if(tutorial){
    sim.tutorial=createTutorial(0);
    Object.assign(sim.tutorial,{enemyId:enemy.id,stage:'catch',ready:[true,true],nextShotAt:0});
  }
  sim.events=[];
  return {sim,enemy};
}

function tick(sim,enemy,{tutorial=false,dt=CFG.dt}={}){
  sim.time+=dt;
  if(tutorial)updateTutorial(sim,[],dt);
  const before={x:enemy.x,z:enemy.z,dx:enemy.dx,dz:enemy.dz};
  sim.updateEnemy(enemy,dt);
  const step=Math.abs(delta(heading(before),heading(enemy)));
  assert.ok(step<=CFG.enemy[enemy.type].turnRate*dt+1e-8,`${enemy.type} snapped by ${step} radians`);
  near(enemy.pdx,before.dx);near(enemy.pdz,before.dz);
  return before;
}

test('The stationary teacher visibly turns before starting the first warning',()=>{
  const {sim,enemy}=fixture('shooter',{tutorial:true});
  const original=heading(enemy),target=heading({dx:sim.heroes[0].x,dz:sim.heroes[0].z});
  tick(sim,enemy,{tutorial:true});
  assert.ok(Math.abs(delta(original,heading(enemy)))<.1,'First frame must not complete the quarter turn');
  assert.notEqual(enemy.state,'aim');assert.equal(sim.projectiles.length,0);
  for(let i=0;i<120&&enemy.state!=='aim';i++){
    tick(sim,enemy,{tutorial:true});near(enemy.x,0);near(enemy.z,0);
  }
  assert.equal(enemy.state,'aim');
  near(delta(target,heading(enemy)),0);
  assert.ok(sim.time>=Math.PI/(2*CFG.enemy.shooter.turnRate)-CFG.dt);
  assert.equal(sim.projectiles.length,0,'Turning is followed by the full telegraph, not by an immediate shot');
});

test('A successful return turns the teacher during the role-swap pause without firing',()=>{
  const {sim,enemy}=fixture('shooter',{tutorial:true});
  Object.assign(sim.heroes[1],{x:0,z:-5.2});
  point(enemy,0);
  recordTutorialEvent(sim,{t:'hitEnemy',enemy:enemy.id,hero:1,amount:25,kind:'orb'});
  assert.equal(sim.tutorial.stage,'swap');assert.equal(sim.tutorial.catcherId,1);
  tick(sim,enemy,{tutorial:true});
  assert.ok(Math.abs(heading(enemy))<.1);assert.equal(enemy.state,'idle');
  while(sim.time<TUTORIAL_TUNING.swapPause-CFG.dt){
    tick(sim,enemy,{tutorial:true});near(enemy.x,0);near(enemy.z,0);
    assert.equal(sim.projectiles.length,0);
  }
  near(delta(-Math.PI/2,heading(enemy)),0);
  for(let i=0;i<120&&enemy.state!=='aim';i++)tick(sim,enemy,{tutorial:true});
  assert.equal(enemy.state,'aim');assert.equal(sim.tutorial.stage,'catch');
});

test('Starting a ranged warning cannot cut the last twelve degrees of a turn',()=>{
  for(const type of ['shooter','shield','bomber']){
    const {sim,enemy}=fixture(type);
    point(enemy,12*Math.PI/180);
    const before={dx:enemy.dx,dz:enemy.dz,state:enemy.state,nextAttackAt:sim.nextAttackAt};
    assert.equal(sim.beginAim(enemy,{...sim.heroes[0],key:0}),false,type);
    assert.deepEqual({dx:enemy.dx,dz:enemy.dz,state:enemy.state,nextAttackAt:sim.nextAttackAt},before);
  }
});

test('Every ranged type completes a bounded turn and fires along its locked warning',()=>{
  for(const type of ['shooter','shield','bomber']){
    const {sim,enemy}=fixture(type);
    for(let i=0;i<300&&enemy.state!=='aim';i++)tick(sim,enemy);
    assert.equal(enemy.state,'aim',type+' must reach its target without alignment deadlock');
    const locked={dx:enemy.dx,dz:enemy.dz},start=sim.time;
    near(delta(0,heading(enemy)),0);
    Object.assign(sim.heroes[0],{x:-5,z:-5});
    for(let i=0;i<120&&!sim.projectiles.length;i++){
      tick(sim,enemy);
      near(enemy.dx,locked.dx);near(enemy.dz,locked.dz);
    }
    const shot=sim.projectiles[0];assert.ok(shot,type+' fires');
    assert.ok(sim.time-start>=CFG.enemy[type].telegraph-1e-8);
    const speed=Math.hypot(shot.vx,shot.vz);
    near(shot.vx/speed,locked.dx);near(shot.vz/speed,locked.dz);
  }
});

test('Rammer waits for alignment, then keeps its lane through warning and charge',()=>{
  const {sim,enemy}=fixture('rammer');
  point(enemy,12*Math.PI/180);
  tick(sim,enemy);
  assert.equal(enemy.state,'idle','The former 15-degree snap must not begin telegraph immediately');
  for(let i=0;i<60&&enemy.state!=='telegraph';i++)tick(sim,enemy);
  assert.equal(enemy.state,'telegraph');near(heading(enemy),0);
  near(enemy.chargeDir.x,enemy.dx);near(enemy.chargeDir.z,enemy.dz);
  const lane={...enemy.chargeDir},position={x:enemy.x,z:enemy.z};
  Object.assign(sim.heroes[0],{x:-6,z:5});
  for(let i=0;i<120&&enemy.state!=='charge';i++){
    tick(sim,enemy);near(enemy.x,position.x);near(enemy.z,position.z);
    near(enemy.dx,lane.x);near(enemy.dz,lane.z);
  }
  assert.equal(enemy.state,'charge');
  tick(sim,enemy);
  near(enemy.x-position.x,lane.x*CFG.enemy.rammer.chargeSpeed*CFG.dt);
  near(enemy.z-position.z,lane.z*CFG.enemy.rammer.chargeSpeed*CFG.dt);
});

test('Closed shield protection follows the actual gradual facing, not the desired target',()=>{
  const {sim,enemy}=fixture('shield');
  enemy.open=false;enemy.openT=100;enemy.cd=100;
  assert.equal(sim.shieldBlocks(enemy,4,0),false);
  for(let i=0;i<10;i++)tick(sim,enemy);
  assert.equal(sim.shieldBlocks(enemy,4,0),false,'Shield is still mostly facing +Z');
  for(let i=0;i<30;i++)tick(sim,enemy);
  assert.equal(sim.shieldBlocks(enemy,4,0),true,'The shield arc has now actually reached this direction');
});

test('Natural target switches and all state transitions respect the angular bound',()=>{
  for(const type of ['shooter','shield','bomber','rammer']){
    const {sim,enemy}=fixture(type,{seed:127});
    enemy.targetKey=null;enemy.targetUntil=0;enemy.decisionAt=0;
    if(type==='shield'){enemy.open=false;enemy.openT=CFG.enemy.shield.openEvery;}
    let turns=0,attacks=0;
    for(let i=0;i<60*25;i++){
      const state=enemy.state,angle=heading(enemy);
      tick(sim,enemy);
      if(Math.abs(delta(angle,heading(enemy)))>.0001)turns++;
      if(state!==enemy.state&&(enemy.state==='aim'||enemy.state==='telegraph'))attacks++;
      sim.projectiles=[];
    }
    assert.ok(turns>30,type+' exercised turning');
    assert.ok(attacks>=2,type+' still attacks repeatedly');
  }
});

test('Local presentation follows the short arc across PI and keeps authoritative endpoints',()=>{
  const {sim,enemy}=fixture();
  const start=179*Math.PI/180,end=-179*Math.PI/180;
  point(enemy,start);enemy.cd=999;
  Object.assign(sim.heroes[0],{x:Math.cos(end)*5.2,z:Math.sin(end)*5.2});
  tick(sim,enemy);
  const first=sampleEntityPose(enemy,0),middle=sampleEntityPose(enemy,.5),last=sampleEntityPose(enemy,1);
  near(delta(start,heading(first)),0);near(delta(end,heading(last)),0);
  near(Math.abs(heading(middle)),Math.PI);
  near(delta(heading(first),heading(middle)),Math.PI/180);
});

test('Enemy snapshots continue from the displayed angle and reset cleanly with an epoch',()=>{
  const {sim:server,enemy}=fixture(),client=new Simulation(91);
  enemy.cd=999;applyState(client,captureState(server),{interpolate:false});
  for(let i=0;i<3;i++)tick(server,enemy);
  applyState(client,captureState(server));
  const displayed=sampleEntityPose(client.enemies[0],.4);
  for(let i=0;i<3;i++)tick(server,enemy);
  const packet=captureState(server),before=JSON.stringify(packet);
  applyState(client,packet,{interpolate:true,fromAlpha:.4});
  assert.deepEqual(sampleEntityPose(client.enemies[0],0),displayed);
  near(sampleEntityPose(client.enemies[0],1).dx,enemy.dx);
  near(sampleEntityPose(client.enemies[0],1).dz,enemy.dz);
  assert.equal(JSON.stringify(packet),before);
  applyState(client,packet,{interpolate:false,fromAlpha:.2});
  near(sampleEntityPose(client.enemies[0],0).dx,enemy.dx);
  near(sampleEntityPose(client.enemies[0],0).dz,enemy.dz);
});

let failures=0;
for(const {name,run} of cases){
  try{run();console.log('PASS ENEMY TURN '+name);}
  catch(error){failures++;console.error('FAIL ENEMY TURN '+name+'\n'+error.stack);}
}
console.log(`\nEnemy turning: ${cases.length-failures}/${cases.length} passed`);
if(failures)process.exitCode=1;
