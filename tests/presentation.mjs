import assert from 'node:assert/strict';
import { sampleEntityPose } from '../src/presentation.js';
import { applyState, captureState } from '../src/net-state.js';
import { Simulation } from './support/combat-simulation.mjs';

const cases=[];
const test=(name,run)=>cases.push({name,run});
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-10,`${actual} != ${expected}`);
const radians=value=>value*Math.PI/180;
const heading=pose=>Math.atan2(pose.dz,pose.dx);
const angleDelta=(a,b)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
function pose(a,b){
  return {x:4,z:6,px:0,pz:2,pdx:Math.cos(radians(a)),pdz:Math.sin(radians(a)),dx:Math.cos(radians(b)),dz:Math.sin(radians(b))};
}

test('A visible quarter turn has a constant angular speed between snapshots',()=>{
  const entity=pose(0,90);let previous=0;
  for(let i=1;i<=8;i++){
    const visible=sampleEntityPose(entity,i/8),current=heading(visible);
    near(current-previous,Math.PI/16);near(Math.hypot(visible.dx,visible.dz),1);previous=current;
  }
});
test('Visible turning follows the short arc across the negative/positive PI boundary',()=>{
  const entity=pose(179,-179),middle=sampleEntityPose(entity,.5);
  near(Math.abs(heading(middle)),Math.PI);
  near(angleDelta(radians(179),heading(middle)),radians(1));
});
test('Clamped endpoints preserve authoritative values exactly',()=>{
  const entity=pose(12.345,89.234);
  assert.deepEqual(sampleEntityPose(entity,2),{x:entity.x,z:entity.z,dx:entity.dx,dz:entity.dz});
  assert.deepEqual(sampleEntityPose(entity,-1),{x:entity.px,z:entity.pz,dx:entity.pdx,dz:entity.pdz});
});
test('An early snapshot continues from the currently displayed position and angle',()=>{
  const sim=new Simulation(81),hero=sim.heroes[0];Object.assign(hero,pose(0,90));
  const displayed=sampleEntityPose(hero,.4),packet=captureState(sim);
  Object.assign(packet.heroes[0],{x:8,z:9,dx:-1,dz:0});
  const packetBefore=JSON.stringify(packet);
  applyState(sim,packet,{interpolate:true,fromAlpha:.4});
  assert.deepEqual(sampleEntityPose(sim.heroes[0],0),displayed);
  assert.deepEqual(sampleEntityPose(sim.heroes[0],1),{x:8,z:9,dx:-1,dz:0});
  assert.equal(JSON.stringify(packet),packetBefore,'Received packet must remain unchanged');
});
test('A full epoch reset discards the old interpolation path',()=>{
  const sim=new Simulation(82);Object.assign(sim.heroes[0],pose(0,90));
  const packet=captureState(sim);Object.assign(packet.heroes[0],{x:-7,z:-4,dx:-1,dz:0});
  applyState(sim,packet,{interpolate:false,fromAlpha:.2});
  assert.deepEqual(sampleEntityPose(sim.heroes[0],0),{x:-7,z:-4,dx:-1,dz:0});
});
test('Entering a different room never interpolates through the old arena',()=>{
  const sim=new Simulation(83),packet=captureState(sim);packet.roomVersion++;
  Object.assign(packet.heroes[0],{x:-3,z:4,dx:0,dz:1});
  applyState(sim,packet,{interpolate:true,fromAlpha:.2});
  const visible=sampleEntityPose(sim.heroes[0],.2);
  near(visible.x,-3);near(visible.z,4);near(visible.dx,0);near(visible.dz,1);
});
test('A trajectory from a rendered hero copy excludes the hero with the same ID',()=>{
  const sim=new Simulation(84),hero=sim.heroes[0];
  sim.walls=[];sim.enemies=[];sim.projectiles=[];sim.barrel=null;
  Object.assign(sim.core,{x:20,z:20});Object.assign(sim.heroes[1],{x:-5,z:5});
  Object.assign(hero,{x:0,z:0,dx:1,dz:0,slot:{kind:'orb',combo:0}});
  sim.addEnemy('shooter',6,0);
  const copy={...hero,x:-.3};
  const before=JSON.stringify(hero),trace=sim.releaseTrace(copy);
  assert.equal(trace.kind,'enemy');assert.equal(trace.risk,null);assert.ok(trace.length>5);
  assert.equal(JSON.stringify(hero),before);
});

let failures=0;
for(const {name,run} of cases){
  try{run();console.log('PASS PRESENTATION '+name);}
  catch(error){failures++;console.error('FAIL PRESENTATION '+name+'\n'+error.stack);}
}
console.log(`\nPresentation: ${cases.length-failures}/${cases.length} passed`);
if(failures)process.exitCode=1;
