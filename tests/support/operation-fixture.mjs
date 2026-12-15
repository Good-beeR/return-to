import assert from 'node:assert/strict';
import { Simulation } from '../../src/simulation.js';
import { CFG } from '../../src/config.js';
export const operationTestIdle=[{},{}];
export function advanceOperation(sim,frames=1,commands=operationTestIdle){for(let i=0;i<frames;i++)sim.step(CFG.dt,commands);}
export function workingOperation(node='power_foundry',options={}){
  const sim=new Simulation(71,options);sim.loadNode(node);
  for(let i=0;i<600&&sim.operation.phase!=='setup';i++)sim.step(CFG.dt,operationTestIdle);
  assert.equal(sim.operation.phase,'setup');
  const c=sim.getLevel().operation.console;Object.assign(sim.heroes[0],{x:c.x,z:c.z});
  sim.step(CFG.dt,operationTestIdle);sim.step(CFG.dt,[{interactPressed:true},{}]);sim.step(CFG.dt,operationTestIdle);
  assert.equal(sim.operation.phase,'working');return sim;
}
// Deliberate lifecycle fixture: collision and objective accounting are real,
// but supplying a friendly projectile does not claim human input or a catch.
export function hitClampFixture(sim,clamp,options={}){
  const projectile=sim.addProjectile({kind:'orb',faction:'friendly',x:clamp.x,z:clamp.z,vx:0,vz:60,baseDamage:25,lastOwner:0,...options});
  sim.updateProjectile(projectile,CFG.dt);return projectile;
}
