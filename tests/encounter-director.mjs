import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { createEncounterDirector, stepEncounterDirector, closeEncounterDirector, encounterReserveEmpty } from '../src/encounter-director.js';
import { stepOperationWork } from '../src/operation.js';
import { workingOperation } from './support/operation-fixture.mjs';
let pass=0,total=0;const dt=CFG.dt;
function test(name,fn){total++;try{fn();pass++;console.log(`PASS DIRECTOR${total} ${name}`);}catch(e){console.error(`FAIL DIRECTOR${total} ${name}: ${e.stack}`);}}
function fixture(node='nav_wreck'){const s=workingOperation(node);s.enemies=[];s.spawnQueue=[];s.operation.director=createEncounterDirector(s);s.operation.nextSquad=0;s.operation.announcedCount=0;s.events=[];return s;}
test('One surviving enemy leaves three places for a group of four instead of blocking it',()=>{
  const s=fixture(),d=s.operation.director;
  d.reserve=d.reserve.filter(e=>e.squadIndex===1);d.elapsed=s.getEncounter().objective.duration;
  const survivor=s.addEnemy('shooter',0,-6.6);stepEncounterDirector(s,dt);
  assert.equal(s.spawnQueue.length,3);assert.equal(d.reserve.length,1);assert.equal(s.operation.announcedCount,3);assert.equal(s.operation.nextSquad,1);
  stepEncounterDirector(s,dt);assert.equal(s.spawnQueue.length,3);assert.equal(d.reserve.length,1);
  survivor.dead=true;stepEncounterDirector(s,dt);assert.equal(s.spawnQueue.length,4);assert(encounterReserveEmpty(s));
});
test('Authored delays belong to dueAt and are not added a second time to warnings',()=>{
  const s=fixture('power_foundry'),d=s.operation.director;d.reserve=d.reserve.filter(e=>e.squadIndex===1);
  const due=d.reserve.map(e=>e.dueAt);assert(Math.abs(due[1]-due[0]-1.8)<1e-8);
  d.elapsed=due[0]-dt;stepEncounterDirector(s,dt);assert.equal(s.spawnQueue.length,1);assert.equal(s.spawnQueue[0].t,CFG.spawnTelegraph);
  d.elapsed=due[1]-dt;stepEncounterDirector(s,dt);assert.equal(s.spawnQueue.length,2);assert.equal(s.spawnQueue[1].t,CFG.spawnTelegraph);
});
test('A hidden reserve does not stop advancing while the objective display is capped at 85%',()=>{
  const s=fixture('power_foundry');s.operation.workElapsed=s.getEncounter().objective.duration;s.operation.progress=.85;
  const d=s.operation.director;d.elapsed=0;
  for(let i=0;i<60*52;i++){s.enemies=[];s.spawnQueue=[];stepOperationWork(s,dt);}
  assert.equal(s.operation.phase,'working');assert.equal(s.operation.progress,.85);assert(encounterReserveEmpty(s));assert.equal(d.announcedCount,5);assert(d.elapsed>50);
});
test('Cargo closure preserves announced telegraphs but clears all hidden reserve',()=>{
  const s=fixture('power_foundry');stepEncounterDirector(s,dt);assert.equal(s.spawnQueue.length,1);
  const queued=s.spawnQueue[0];assert(s.operation.director.reserve.length);closeEncounterDirector(s);
  assert.equal(s.spawnQueue[0],queued);assert(encounterReserveEmpty(s));assert(s.operation.director.closed);
  stepEncounterDirector(s,100);assert.equal(s.spawnQueue.length,1);s.updateSpawnQueue(CFG.spawnTelegraph+.01);assert.equal(s.enemies.length,1);
});
test('The finite reserve cannot refill after every announced enemy is removed',()=>{
  const s=fixture('power_foundry');
  for(let i=0;i<60*90;i++){s.enemies=[];s.spawnQueue=[];stepEncounterDirector(s,dt);}
  assert.equal(s.operation.director.announcedCount,5);assert.equal(s.operation.nextSquad,3);assert(encounterReserveEmpty(s));
  assert.equal(s.events.filter(e=>e.t==='squadAnnounced').length,3);
});
test('Director serialization preserves pending due times and announcement history',()=>{
  const s=fixture('power_foundry');stepEncounterDirector(s,dt);const d=s.operation.director;
  assert.deepEqual(JSON.parse(JSON.stringify(d)),d);assert(d.reserve.every(e=>Number.isFinite(e.dueAt)));
});
test('The introductory lesson keeps its dedicated followPrevious scheduler',()=>{
  const s=fixture('crash');assert.equal(s.operation.director,null);assert(s.getEncounter().waves[1][1].followPrevious);
});
console.log(`\n${pass}/${total} director checks passed`);if(pass!==total)process.exitCode=1;
