import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { ACT_NODES, getActNode } from '../src/act.js';
import { actGallery, actEncounter, actLevel, actLayoutIssue } from '../src/act-encounters.js';
import { resolveEncounter } from '../src/encounters.js';
import { closeEncounterDirector, stepEncounterDirector } from '../src/encounter-director.js';
import { stepOperationWork } from '../src/operation.js';
import { operationTestIdle, advanceOperation, workingOperation, hitClampFixture } from './support/operation-fixture.mjs';

const dt=CFG.dt;
const fights=ACT_NODES.filter(node=>node.b);
const count={crash:3,crossing:3,sort:3,power:5,kiln:5,kilnB:5,press:5,drain:6,quarry:7,nav:7,launch:8};
const checked=new Set();
for(let seed=1;seed<=1000;seed++){
  const run={seed,flags:{crane:!!(seed&1),night:!!(seed&2)}};
  for(const node of fights){
    const level=actLevel(run,node),def=actEncounter(run,node);
    assert.equal(level.id,node.levelId);
    assert.equal(def.id,node.encounterId);
    assert.equal(def.actBattle,node.b);
    assert.equal(def.waves.flat().length,count[node.id]);
    assert.equal(def.pressure.maxDangerous,node.b<=3?0:1);
    assert.equal(def.pressure.maxWindups,node.b<=2?1:2);
    assert.equal(level.rejected.length,0);
    assert.equal(level,actLevel(run,node));
    if(node.id==='power')assert.equal(level.walls.some(w=>w.craneLoad),!run.flags.crane);
    if(node.id==='kiln')assert.deepEqual(def,actEncounter(run,getActNode('kilnB')));
    if(node.id==='quarry')assert.equal(def.objective.duration*def.objective.triggers[1],run.flags.night?21:15);
    for(const entry of resolveEncounter(def,level,node).waves.flat())assert.ok(Number.isFinite(entry.x+entry.z));
    if(checked.has(level))continue;
    checked.add(level);
    assert.equal(actLayoutIssue(level,node.b,10),null,node.id+' '+level.variant);
  }
}
assert.equal(checked.size,20);
const gallery=actGallery();
assert.equal(gallery.length,20);
assert.equal(new Set(gallery.map(({id,seed,crane})=>{
  const level=actLevel({seed,flags:{crane}},getActNode(id));
  assert.equal(level.actBattle,getActNode(id).b);
  return id+level.variant+crane;
})).size,20);
const broken=structuredClone(actLevel({seed:7},getActNode('power')));
broken.walls.push({...broken.operation.console,hw:1,hd:1});
assert.ok(actLayoutIssue(broken,3),'reject a blocked vehicle path');

function active(node,quiet=true){
  const s=workingOperation(node,{actOne:true,tutorial:true});
  if(quiet){closeEncounterDirector(s);s.spawnQueue=[];}
  return s;
}
const press={interactPressed:true};
function position(s,seat,p){Object.assign(s.heroes[seat],{x:p.x,z:p.z});}
for(const node of ['drain','quarry','launch']){
  const s=active(node),op=s.operation,[a,b]=op.task.relays;
  assert.ok(!op.task.complete);
  position(s,0,b);position(s,1,a);
  s.step(dt,[press,press]);assert.ok(!a.active&&!b.active,'wrong relay');
  position(s,0,a);position(s,1,b);
  s.step(dt,[press,press]);assert.ok(!a.active&&!b.active,'held input');
  s.step(dt,operationTestIdle);s.step(dt,[{},press]);
  assert.ok(b.active&&!a.active);
  stepOperationWork(s,80);assert.equal(op.phase,'working');
  assert.equal(op.workElapsed,s.getEncounter().objective.duration);
  assert.ok(!op.task.complete&&b.active);
  s.step(dt,[press,{}]);assert.ok(a.active&&b.active);
  if(node==='launch'){
    const [stop]=op.task.clamps;assert.equal(stop.locked,false);
    assert.equal(op.task.complete,false);
    hitClampFixture(s,stop,{faction:'hostile'});assert.equal(stop.remainingHits,1);
    for(let i=0;i<600&&!s.events.some(ev=>ev.t==='emitterFire');i++)advanceOperation(s);
    assert.ok(s.events.some(ev=>ev.t==='emitterFire'),'the empty arena must supply a return');
    hitClampFixture(s,stop);assert.ok(op.task.complete);
  }
  advanceOperation(s);assert.equal(op.phase,'boarding');
  assert.equal(s.events.filter(ev=>ev.t==='relayOn').length,2);
  assert.equal(s.events.filter(ev=>ev.t==='objectiveComplete').length,1);
}
{
  const s=active('drain'),[a,b]=s.operation.task.relays;
  position(s,0,a);s.step(dt,[press,{}]);assert.ok(a.active);
  s.damageHero(s.heroes[0],100,'hostile');assert.ok(s.heroes[0].downed);
  position(s,1,{x:a.x+1,z:a.z});advanceOperation(s,125);
  assert.ok(!s.heroes[0].downed&&a.active&&!b.active,'a repair must not reset either relay');
  position(s,1,b);s.step(dt,[{},press]);assert.ok(s.operation.task.complete);
}
{
  const s=active('launch'),op=s.operation,[stop]=op.task.clamps;
  op.task.relays.forEach((p,i)=>position(s,i,p));
  s.step(dt,[press,press]);assert.ok(op.task.relays.every(r=>r.active));
  stepOperationWork(s,20-op.workElapsed);
  assert.ok(stop.locked);hitClampFixture(s,stop);assert.equal(stop.remainingHits,1);
  stepOperationWork(s,1);assert.equal(stop.locked,false);hitClampFixture(s,stop);
  stepOperationWork(s,43.95);assert.equal(op.phase,'working','no expedited launch');
  stepOperationWork(s,.1);assert.equal(op.phase,'boarding');
}
{
  const s=active('press',false),d=s.operation.director;
  for(let i=0;i<600&&!s.enemies.some(e=>e.type==='rammer'&&e.state==='telegraph');i++)advanceOperation(s);
  const ram=s.enemies.find(e=>e.type==='rammer');
  assert.ok(ram?.chargeDir.x>.999&&Math.abs(ram.chargeDir.z)<.001);
  assert.ok(ram.z<0&&d.elapsed>4);
}
{
  // Both allowed entry points are blocked before an announcement. Even
  // after the deadline the mandatory teaching enemy must wait in reserve.
  const s=active('kiln',false),d=s.operation.director;
  d.reserve.unshift(s.spawnQueue.shift());
  s.getLevel().operation.spawnSectors.north.forEach((p,seat)=>position(s,seat,p));
  stepOperationWork(s,45);
  assert.equal(s.operation.phase,'working');assert.equal(s.spawnQueue.length,0);
  assert.equal(d.skips.length,0);
  position(s,0,s.getLevel().operation.boarding[0]);
  stepOperationWork(s,dt);assert.equal(s.spawnQueue[0].t,CFG.spawnTelegraph);
}
{
  // Hold a warning at its original position. A required introduction gets
  // another warning after cancellation, never an immediate replacement.
  const s=active('kiln',false),d=s.operation.director,[warning]=s.spawnQueue;
  position(s,0,warning);
  advanceOperation(s,100);
  assert.equal(s.spawnQueue[0],warning);assert.equal(s.enemies.length,0);
  advanceOperation(s,202);assert.equal(d.skips.length,1);
  assert.equal(s.enemies.length,0);assert.equal(d.reserve[0].required,true);
  position(s,0,s.getLevel().operation.boarding[0]);
  advanceOperation(s,10);assert.ok(s.spawnQueue[0].t>.8);
  advanceOperation(s,60);assert.equal(s.enemies[0].type,'bomber');
  d.openingBomb='flying';s.heroes[1].slot={kind:'bomb'};
  stepEncounterDirector(s,11);assert.equal(s.spawnQueue.length,0);
  s.heroes[1].slot=null;stepEncounterDirector(s,dt);
  stepEncounterDirector(s,.95);assert.equal(s.spawnQueue.length,0);
  stepEncounterDirector(s,.1);assert.equal(s.spawnQueue.length,1);
  stepEncounterDirector(s,1.3);assert.equal(s.spawnQueue.length,1);
  stepEncounterDirector(s,.1);assert.equal(s.spawnQueue.length,2);
}
console.log('Act encounters passed. 1000 seeds, 20 distinct layouts, relay ownership, late stop, finite waves and spawn pressure.');
