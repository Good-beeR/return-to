import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { Simulation } from '../src/simulation.js';
import { getAttackPressure, canBeginEnemyAttack, closeEncounterDirector } from '../src/encounter-director.js';
import { workingOperation } from './support/operation-fixture.mjs';
let pass=0,total=0;
function test(name,fn){total++;try{fn();pass++;console.log(`PASS PRESSURE${total} ${name}`);}catch(e){console.error(`FAIL PRESSURE${total} ${name}: ${e.stack}`);}}
function fixture(){const s=workingOperation('power_foundry');s.enemies=[];s.projectiles=[];s.spawnQueue=[];closeEncounterDirector(s);s.walls=[];return s;}
test('Two announced windups block a third admission without cancelling either warning',()=>{
  const s=fixture(),a=s.addEnemy('shooter',-6,-3),b=s.addEnemy('bomber',0,-3),c=s.addEnemy('shooter',6,-3);
  a.state='aim';b.state='aim';assert.deepEqual(getAttackPressure(s),{windups:2,dangerous:1});assert(!canBeginEnemyAttack(s,c));
  a.state='recover';assert(canBeginEnemyAttack(s,c));assert.equal(b.state,'aim');
});
test('Airborne hostile bombs consume danger capacity while ordinary orb fire remains available',()=>{
  const s=fixture(),bomber=s.addEnemy('bomber',0,-4),shooter=s.addEnemy('shooter',3,-4),rammer=s.addEnemy('rammer',-3,-4);
  for(const x of [-4,4])s.addProjectile({kind:'bomb',faction:'hostile',x,z:-2,vx:0,vz:3,baseDamage:30});
  assert(!canBeginEnemyAttack(s,bomber));assert(!canBeginEnemyAttack(s,rammer));assert(canBeginEnemyAttack(s,shooter));
  s.projectiles[0].dead=true;assert(canBeginEnemyAttack(s,bomber));
});
test('Rammer warning and physical charge occupy one danger slot; recovery releases it',()=>{
  const s=fixture(),ram=s.addEnemy('rammer',0,-4);for(const phase of ['telegraph','charge']){ram.state=phase;assert.equal(getAttackPressure(s).dangerous,1);}
  ram.state='recover';assert.equal(getAttackPressure(s).dangerous,0);
});
test('The ordinary beginAim path enforces the budget in addition to attackSpacing',()=>{
  const s=fixture(),a=s.addEnemy('shooter',-5,-4),b=s.addEnemy('shooter',5,-4),candidate=s.addEnemy('shooter',0,-4);
  a.state=b.state='aim';candidate.dx=0;candidate.dz=1;s.nextAttackAt=0;
  const target={x:0,z:0,key:0,kind:'hero',ref:s.heroes[0]};assert.equal(s.beginAim(candidate,target),false);assert.equal(candidate.state,'idle');
  a.state='recover';assert.equal(s.beginAim(candidate,target),true);assert.equal(candidate.state,'aim');assert(s.nextAttackAt>s.time);
});
test('A committed attack still fires even if a different danger enters during its warning',()=>{
  const s=fixture(),bomber=s.addEnemy('bomber',0,-4);bomber.state='aim';bomber.dx=0;bomber.dz=1;bomber.t=CFG.enemy.bomber.telegraph-CFG.dt/2;
  for(const x of [-4,4])s.addProjectile({kind:'bomb',faction:'hostile',x,z:0,vx:0,vz:1,baseDamage:30});
  s.updateEnemy(bomber,CFG.dt);assert.equal(bomber.state,'recover');assert(s.events.some(e=>e.t==='enemyFire'&&e.enemy===bomber.id));
});
test('Diagnostic combat and the introductory lesson retain their existing attack admission',()=>{
  const s=new Simulation(71,{operations:false}),a=s.addEnemy('shooter',0,-4);for(let i=0;i<3;i++){const e=s.addEnemy('bomber',i,-5);e.state='aim';}assert(canBeginEnemyAttack(s,a));
});
console.log(`\n${pass}/${total} attack budget checks passed`);if(pass!==total)process.exitCode=1;
