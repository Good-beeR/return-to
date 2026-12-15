import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { Simulation } from '../src/simulation.js';
import { objectiveComplete, hitObjective } from '../src/objectives.js';
import { closeEncounterDirector } from '../src/encounter-director.js';
import { stepOperationWork } from '../src/operation.js';
import { AMMO_FALLBACK_DELAY, hasAvailableAmmunition } from '../src/hazard.js';
import { workingOperation, advanceOperation, hitClampFixture } from './support/operation-fixture.mjs';
const dt=CFG.dt;let pass=0,total=0;
function test(name,fn){total++;try{fn();pass++;console.log(`PASS OBJECTIVE${total} ${name}`);}catch(e){console.error(`FAIL OBJECTIVE${total} ${name}: ${e.stack}`);}}
function fixture(node='power_foundry'){
  const s=workingOperation(node);closeEncounterDirector(s);s.enemies=[];s.spawnQueue=[];s.projectiles=[];
  Object.assign(s.heroes[0],{x:7,z:6,active:false});Object.assign(s.heroes[1],{x:9,z:6,active:false});return s;
}
test('Only the three recovery encounters require separate, per-operation clamp state',()=>{
  for(const node of ['power_yard','power_foundry','nav_wreck']){
    const a=fixture(node),b=fixture(node);assert.equal(a.operation.task.kind,'clamps');assert.equal(a.operation.task.clamps.length,2);assert(!objectiveComplete(a));
    hitClampFixture(a,a.operation.task.clamps[0]);assert.equal(a.operation.task.clamps[0].remainingHits,0);assert.equal(b.operation.task.clamps[0].remainingHits,1);
  }
  for(const node of ['service_depot','scrap_exchange','launch']){const s=fixture(node);assert.equal(s.operation.task.kind,'timed');assert(objectiveComplete(s));}
});
test('Hostile and neutral impacts stop physically but cannot remove a clamp',()=>{
  const s=fixture(),c=s.operation.task.clamps[0];
  for(const faction of ['hostile','neutral']){const p=hitClampFixture(s,c,{faction});assert(p.dead);assert.equal(c.remainingHits,1);}
  assert.equal(s.events.filter(e=>e.t==='objectiveBlocked').length,2);assert(!objectiveComplete(s));assert.equal(s.run.scrap,0);
});
test('A fast returned shot crosses the target continuously and counts only once',()=>{
  const s=fixture(),c=s.operation.task.clamps[0],p=s.addProjectile({kind:'orb',faction:'friendly',x:c.x,z:c.z-2,vx:0,vz:300,baseDamage:25,lastOwner:1});
  s.updateProjectile(p,dt);assert(p.dead);assert.equal(c.remainingHits,0);assert.equal(c.hitBy,1);assert.equal(s.events.filter(e=>e.t==='objectiveHit').length,1);
  assert.equal(hitObjective(s,p,c),false);s.updateProjectile(p,dt);assert.equal(s.events.filter(e=>e.t==='objectiveHit').length,1);
});
test('A preceding wall blocks a target hit and its preview',()=>{
  const s=fixture(),c=s.operation.task.clamps[0];s.walls.push({x:c.x,z:c.z-1,hw:1,hd:.1});
  const p=s.addProjectile({kind:'orb',faction:'friendly',x:c.x,z:c.z-2,vx:0,vz:300,baseDamage:25});s.updateProjectile(p,dt);assert(p.dead);assert.equal(c.remainingHits,1);
  const h=s.heroes[0];Object.assign(h,{x:c.x,z:c.z-2,dx:0,dz:1,slot:{kind:'orb',baseSpeed:8.2,baseDamage:25,combo:0}});
  assert.equal(s.releaseTrace(h).kind,'wall');
});
test('A bomb completes a direct target hit and still explodes; a barrel remains physical',()=>{
  const s=fixture(),[a,b]=s.operation.task.clamps;Object.assign(s.heroes[0],{x:a.x+1.5,z:a.z});const bomb=hitClampFixture(s,a,{kind:'bomb'});
  assert(bomb.dead);assert.equal(a.remainingHits,0);assert(s.events.some(e=>e.t==='explosion'));assert(s.heroes[0].hp<s.heroes[0].maxHp,'nearby teammate still takes the ordinary blast');assert.equal(b.remainingHits,1);
  const barrel=hitClampFixture(s,b,{kind:'barrel'});assert(barrel.dead);assert(s.barrel&&!s.barrel.inSlot);assert.equal(b.remainingHits,0);assert(objectiveComplete(s));
});
test('The work clock reaches its deadline but cargo remains at 85% until both clamps are removed',()=>{
  const s=fixture();for(let i=0;i<Math.ceil((s.getEncounter().objective.duration+2)/dt);i++)stepOperationWork(s,dt);
  assert.equal(s.operation.phase,'working');assert.equal(s.operation.progress,.85);assert.equal(s.operation.workElapsed,s.getEncounter().objective.duration);
  hitClampFixture(s,s.operation.task.clamps[0]);s.step(dt,[{},{}]);assert.equal(s.operation.phase,'working');assert.equal(s.operation.progress,.85);
  hitClampFixture(s,s.operation.task.clamps[1]);s.step(dt,[{},{}]);assert.equal(s.operation.phase,'boarding');assert.equal(s.operation.progress,1);
  assert.equal(s.events.filter(e=>e.t==='objectiveComplete').length,1);assert.equal(s.run.scrap,0);assert.deepEqual(s.run.parts,[]);
});
test('Real catch → partner manual release removes both targets through ordinary projectile flight',()=>{
  const s=fixture();
  for(let index=0;index<2;index++){
    const c=s.operation.task.clamps[index],catcher=s.heroes[index],receiver=s.heroes[1-index];
    Object.assign(catcher,{x:c.x,z:c.z-2.6,dx:0,dz:-1,active:false,needsRelease:false});
    Object.assign(receiver,{x:c.x,z:c.z+2.5,dx:0,dz:-1,active:false,needsRelease:false});
    s.addProjectile({kind:'orb',faction:'hostile',x:c.x,z:c.z-4,vx:0,vz:7,baseDamage:25});
    const cmds=[{aim:{x:0,z:-1}},{aim:{x:0,z:-1}}];cmds[index].catch=true;cmds[index].catchPressed=true;
    s.step(dt,cmds);assert(receiver.slot,'partner must receive the intercepted charge');
    advanceOperation(s,9,[{aim:{x:0,z:-1}},{aim:{x:0,z:-1}}]);
    const release=[{aim:{x:0,z:-1}},{aim:{x:0,z:-1}}];release[1-index].catch=true;release[1-index].catchPressed=true;s.step(dt,release);
    advanceOperation(s,25);assert.equal(c.remainingHits,0);assert.equal(c.hitBy,1-index);
  }
  assert(objectiveComplete(s));assert.equal(s.stats.catches,2);assert.equal(s.stats.manualReleases,2);
  const captures=s.events.filter(e=>e.t==='catch');assert(captures.every(e=>Number.isFinite(e.hdx)&&Number.isFinite(e.hdz)&&Number.isFinite(e.tdx)&&Number.isFinite(e.tdz)));
});
test('An unresolved objective gets fallback ammunition even when no enemies remain',()=>{
  const s=fixture();for(let i=0;i<Math.ceil((AMMO_FALLBACK_DELAY+CFG.proj.emitterInitial+1)/dt);i++)s.updateEmitter(dt);
  assert.equal(s.projectiles.filter(p=>p.faction==='neutral'&&!p.dead).length,1);assert(s.events.some(e=>e.t==='emitterFire'));
  for(let i=0;i<900;i++)s.updateEmitter(dt);assert.equal(s.projectiles.filter(p=>p.faction==='neutral'&&!p.dead).length,1);
});
test('Stored ammunition resets drought; an inaccessible ranged enemy does not suppress fallback forever',()=>{
  const s=fixture();s.addEnemy('shooter',0,-7);s.emitter.drought=4;
  s.heroes[0].slot={kind:'orb'};assert(hasAvailableAmmunition(s));s.updateEmitter(dt);assert.equal(s.emitter.drought,0);s.heroes[0].slot=null;
  for(let i=0;i<Math.ceil((AMMO_FALLBACK_DELAY+CFG.proj.emitterInitial+1)/dt);i++)s.updateEmitter(dt);
  assert(s.events.some(e=>e.t==='emitterFire'));
});
test('Completed timed tasks with no enemies cannot farm fallback shots in idle time',()=>{
  const s=fixture('service_depot');for(let i=0;i<1200;i++)s.updateEmitter(dt);assert.equal(s.projectiles.length,0);assert(!s.emitter.active);
});
test('The automatic lesson uses its teacher and never creates fallback ammunition',()=>{
  const s=workingOperation('crash',{tutorial:true});advanceOperation(s,900);
  assert.equal(s.tutorial.stage,'catch');assert(s.tutorial.shotsFired>0);assert(!s.events.some(e=>e.t==='emitterFire'));assert(!s.emitter.active);
});
test('Diagnostic combat has no task colliders or progress requirement',()=>{
  const s=new Simulation(71,{operations:false});s.loadNode('power_yard');assert.equal(s.operation,null);assert(objectiveComplete(s));
});
console.log(`\n${pass}/${total} objective checks passed`);if(pass!==total)process.exitCode=1;
