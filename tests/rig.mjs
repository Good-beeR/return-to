import assert from 'node:assert/strict';
import { Simulation } from '../src/simulation.js';
import { CFG } from '../src/config.js';
import { Input } from '../src/input.js';
import { captureState, applyState } from '../src/net-state.js';
import { canLoadSentry, stepSentry, RIG_TUNING } from '../src/rig.js';
import { resetPortal } from '../src/portal.js';

const dt=CFG.dt,near=(v,w)=>assert.ok(Math.abs(v-w)<1e-7,v+' != '+w);
const tests=[],test=(name,fn)=>tests.push({name,fn});
function place(h,x,z){Object.assign(h,{x,px:x,z,pz:z,dx:0,pdx:0,dz:-1,pdz:-1});}
function room(shared=[],actOne=true){
  const sim=new Simulation(710,{actOne});
  sim.walls=[];sim.waveT=999;sim.barrel=null;sim.emitter=null;sim.events=[];
  sim.run.loadout.shared=[...shared];
  sim.operation.phase='working';sim.operation.inputArmed=[true,true];
  place(sim.core,0,0);place(sim.heroes[0],-1.8,0);place(sim.heroes[1],1.8,0);
  return sim;
}
function move(sim,seat,cmd,n=1){
  const h=sim.heroes[seat];
  for(let i=0;i<n;i++)sim.updateHero(h,cmd,dt);
  return h;
}
function receive(sim,receiver=0,extra={}){
  const p=sim.addProjectile({kind:'orb',faction:'hostile',x:0,z:-2,vx:0,vz:6,baseDamage:25,...extra});
  assert.ok(sim.doCatch(sim.heroes[1-receiver],p));sim.projectiles=[];
  return sim.heroes[receiver];
}
function tap(sim,seat=0){
  const cmds=[{},{}];cmds[seat].interactPressed=true;sim.step(dt,cmds);
}
function tickGun(sim,n=60){for(let i=0;i<n;i++)stepSentry(sim,[],dt);}

test('Standard movement survives old saves with unexpected modules',()=>{
  const s=room(['sentry'],false);
  Object.assign(s.run.loadout,{drive:['tracks','hover'],portal:['relay','capacitor']});
  assert.ok(move(s,0,{mx:-1},6).x<-1.8);
  const h=receive(s,1);near(h.releaseT,3);near(h.slot.combo,0);assert.equal(canLoadSentry(s,1),false);
});
test('Track steering pivots in place, reverses and supports independent aim',()=>{
  const s=room();s.run.loadout.drive[0]='tracks';
  const h=move(s,0,{mx:1},8);
  near(h.x,-1.8);near(h.z,0);near(h.chassisYaw,Math.PI-8*dt*RIG_TUNING.tracks.yawRate);
  near(h.dx,Math.sin(h.chassisYaw));near(h.dz,Math.cos(h.chassisYaw));
  move(s,0,{mz:-1,aim:{x:-1,z:0}},12);assert.ok(h.x>-1.8&&h.z<0);near(h.dx,-1);
  const before=h.z;move(s,0,{mz:1,turn:1},20);assert.ok(h.z>before);assert.ok(h.dx<0);
});
test('Vector boosts along the selected track direction while aiming sideways',()=>{
  const s=room();s.run.loadout.drive[1]='tracks';
  const h=move(s,1,{mz:-1,aim:{x:1,z:0},abilityPressed:true});
  near(h.ability.dx,0);near(h.ability.dz,-1);near(h.dx,1);near(h.x,1.8);assert.ok(h.z<0);
});
test('Hover glides farther, accelerates sooner and does not drag the gun along',()=>{
  const a=room(),b=room();a.run.loadout.drive[0]='hover';
  const h=move(a,0,{mx:-1},4),base=move(b,0,{mx:-1},4);
  assert.ok(h.x<base.x);near(h.dx,0);near(h.dz,-1);assert.ok(base.dx<0);
  move(a,0,{mx:-1},10);move(b,0,{mx:-1},10);
  const x=h.x,y=base.x;move(a,0,{},14);move(b,0,{},14);assert.ok(x-h.x>y-base.x);
});
test('Timed relay and receiving capacitor compose on the same real catch',()=>{
  const s=room();s.run.loadout.portal=['relay','capacitor'];
  const h=move(s,0,{catch:true},21);near(h.fieldAge,.35);
  const r=receive(s,1);assert.equal(r.slot.relay,true);near(r.slot.combo,1);
  near(r.releaseT,4.5);near(r.slot.holdTime,4.5);
  for(let i=0;i<269;i++)s.updateStoredShot(r,dt);
  assert.ok(r.slot);s.updateStoredShot(r,dt);assert.equal(r.slot,null);
  const shot=s.projectiles[0];near(shot.combo,1);near(Math.hypot(shot.vx,shot.vz),CFG.proj.returnSpeed*1.06);
  const target=s.addEnemy('shooter',r.x,-3);s.updateProjectile(shot,.35);near(target.hp,target.maxHp-31.25);
});
test('Late, freshly reopened and already friendly payloads have distinct relay rules',()=>{
  const s=room();s.run.loadout.portal[0]='relay';
  const h=move(s,0,{catch:true},22),r=receive(s,1);near(r.slot.combo,0);
  r.slot=null;move(s,0,{});move(s,0,{catch:true});receive(s,1,{faction:'neutral'});near(r.slot.combo,1);
  r.slot=null;resetPortal(h);move(s,0,{catch:true});receive(s,1,{faction:'friendly',combo:1});near(r.slot.combo,2);assert.equal(r.slot.relay,false);
});
test('Interaction uses one ordinary received orb only, within the working radius',()=>{
  const s=room(['sentry']);assert.equal(canLoadSentry(s,0),false);
  const h=receive(s);place(h,-2.401,0);assert.equal(canLoadSentry(s,0),false);
  place(h,-2.4,0);assert.ok(canLoadSentry(s,0));
  for(const kind of ['bomb','barrel']){h.slot.kind=kind;assert.equal(canLoadSentry(s,0),false);}
  h.slot.kind='orb';s.operation.phase='boarding';assert.equal(canLoadSentry(s,0),false);
  s.operation.phase='working';s.walls=[{x:-1.3,z:0,hw:.05,hd:.8}];assert.equal(canLoadSentry(s,0),false);
  s.walls=[];tap(s);assert.equal(h.slot,null);assert.ok(s.operation.sentry.slot);
  receive(s,1);tap(s,1);assert.ok(s.heroes[1].slot);assert.equal(s.operation.sentry.owner,0);
  tickGun(s,100);assert.equal(s.projectiles.length,0);assert.ok(s.operation.sentry.slot);
});
test('One press prioritises a relay over the collector, including held and duplicate edges',()=>{
  const s=room(['sentry']),h=receive(s);
  const relay={x:h.x,z:h.z,radius:.9,active:false};
  s.operation.task={kind:'relays',relays:[relay,{x:6,z:0,radius:.9,active:false}]};
  assert.equal(s.getOperationAction(0).interaction,'relay');
  tap(s);assert.ok(relay.active);assert.ok(h.slot);assert.equal(s.operation.sentry.slot,null);
  tap(s);assert.ok(h.slot);s.step(dt,[]);tap(s);assert.equal(h.slot,null);assert.ok(s.operation.sentry.slot);
});
test('Sentry waits for a clear line, including behind a pierced enemy, then fires only once',()=>{
  const s=room(['sentry','piercer']);receive(s);tap(s);
  const a=s.addEnemy('shooter',0,-3),b=s.addEnemy('shooter',0,-5);
  s.walls=[{x:0,z:-2,hd:.15,hw:1}];tickGun(s);assert.equal(s.projectiles.length,0);
  s.walls=[];place(s.heroes[1],0,-6);tickGun(s);assert.equal(s.projectiles.length,0);
  place(s.heroes[1],2,0);tickGun(s);assert.equal(s.projectiles.length,1);assert.equal(s.operation.sentry.slot,null);
  s.updateProjectile(s.projectiles[0],.55);near(a.hp,a.maxHp-25);near(b.hp,b.maxHp-25);
  tickGun(s);assert.equal(s.events.filter(e=>e.t==='sentryFire').length,1);
});
test('Sentry wind-up, splitter targeting and pool reservation agree with real projectile physics',()=>{
  const s=room(['sentry','splitter']);receive(s);tap(s);
  const e=s.addEnemy('shooter',0,-6);
  tickGun(s,34);assert.equal(s.projectiles.length,0);
  s.projectiles.length=CFG.proj.maxProj-1;tickGun(s);assert.ok(s.operation.sentry.slot);
  s.projectiles=[];tickGun(s);assert.equal(s.projectiles.length,2);
  const [a,b]=s.projectiles;assert.equal(a.volleyId,b.volleyId);assert.ok(a.volleyId);
  near(a.baseDamage,15);near(b.baseDamage,15);s.updateProjectiles(.6);near(e.hp,e.maxHp-15);
});
test('The gamepad X button loads through the same simulation edge as keyboard and HUD',()=>{
  const originals=['window','document','navigator'].map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]);
  const pad={index:0,connected:true,axes:[0,0,0,0],buttons:Array.from({length:16},()=>({pressed:false,value:0}))};
  try{
    for(const k of ['window','document'])Object.defineProperty(globalThis,k,{configurable:true,value:{addEventListener(){}}});
    Object.defineProperty(globalThis,'navigator',{configurable:true,value:{getGamepads:()=>[pad]}});
    const s=room(['sentry']),h=receive(s),input=new Input();input.active=true;input.pollGamepads();
    pad.buttons[2].pressed=true;input.pollGamepads();s.step(dt,input.commands());
    assert.equal(h.slot,null);assert.ok(s.operation.sentry.slot);
  }finally{for(const [k,value] of originals)if(value)Object.defineProperty(globalThis,k,value);else delete globalThis[k];}
});
test('Snapshot carries loaded payload and interpolates chassis independently from aim',()=>{
  const s=room(['sentry']),r=room();s.run.loadout.drive[0]='tracks';
  receive(s);tap(s);applyState(r,captureState(s),{interpolate:false});
  assert.deepEqual(r.operation.sentry,s.operation.sentry);
  const start=r.heroes[0].chassisYaw;move(s,0,{mx:1},4);applyState(r,captureState(s));
  near(r.heroes[0].prevChassisYaw,start);const middle=(start+s.heroes[0].chassisYaw)*.5;
  move(s,0,{mx:1},4);applyState(r,captureState(s),{fromAlpha:.5});
  near(r.heroes[0].prevChassisYaw,middle);near(r.heroes[0].chassisYaw,s.heroes[0].chassisYaw);
});

for(const {name,fn} of tests){fn();console.log('PASS',name);}
console.log('Rig modules:',tests.length+' tests passed');
