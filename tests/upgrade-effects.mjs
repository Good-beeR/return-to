import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { Simulation } from './support/combat-simulation.mjs';
import { Simulation as RuntimeSimulation } from '../src/simulation.js';
import { resetHeroAbility } from '../src/hero-abilities.js';
import { RETURN_UPGRADE_TUNING, UPGRADE_TUNING } from '../src/upgrades.js';
import { captureState, applyState } from '../src/net-state.js';
import { createSupportShield } from '../src/support-shield.js';

const upgradeEffectCases=[];
const test=(name,fn)=>upgradeEffectCases.push({name,fn});
const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,`${actual} != ${expected}`);
function place(h,x,z,dx=1,dz=0){Object.assign(h,{x,z,px:x,pz:z,dx,dz,pdx:dx,pdz:dz});}
function world(shared=[]){
  const s=new Simulation(2502);s.run.loadout={shared:[...shared],personal:[null,null]};
  s.walls=[];s.enemies=[];s.projectiles=[];s.spawnQueue=[];s.barrel=null;s.emitter=null;s.events=[];s.waveT=999;
  s.core.x=9;s.core.z=7;place(s.heroes[0],0,0);place(s.heroes[1],-6,5);return s;
}
function load(h,kind='orb'){h.slot={kind,baseDamage:kind==='bomb'?30:kind==='barrel'?40:25,combo:0,fuse:3};h.releaseT=3;h.chargeReadyT=0;}
function shot(s,extra={}){return s.addProjectile({kind:'orb',faction:'hostile',x:3,z:0,vx:-8,vz:0,baseDamage:25,...extra});}

test('Piercer passes one damaged enemy and stops at the second, matching its preview',()=>{
  const s=world(['piercer']),h=s.heroes[0],a=s.addEnemy('shooter',2,0),b=s.addEnemy('shooter',4,0),c=s.addEnemy('shooter',6,0);
  load(h);const trace=s.releaseTrace(h);assert.equal(trace.kind,'enemy');assert.equal(trace.hits.length,1);
  s.release(h);const p=s.projectiles[0];s.updateProjectile(p,.7);
  near(a.hp,a.maxHp-25);near(b.hp,b.maxHp-25);near(c.hp,c.maxHp);assert.equal(p.dead,true);near(p.x,trace.x);
  assert.equal(s.events.filter(e=>e.t==='hitEnemy'&&e.enemy===a.id).length,1);
});
test('A closed frontal shield blocks pierce without spending a fake damage hit',()=>{
  const s=world(['piercer']),a=s.addEnemy('shield',2,0),b=s.addEnemy('shooter',4,0);a.open=false;a.dx=-1;a.dz=0;
  load(s.heroes[0]);s.release(s.heroes[0]);const p=s.projectiles[0];s.updateProjectile(p,.7);
  assert.equal(p.dead,true);near(a.hp,a.maxHp);near(b.hp,b.maxHp);assert.equal(s.events.filter(e=>e.t==='orbPierce').length,0);
});
test('A readonly incoming trace continues through its allowed pierced enemy',()=>{
  const s=world(['piercer']),h=s.heroes[0];place(h,0,0);load(h);
  const source=s.heroes[1];place(source,6,0,-1,0);load(source);s.release(source);const incoming=s.projectiles[0];
  const enemy=s.addEnemy('shooter',5,0),hp=enemy.hp;place(source,-6,5);
  const trace=s.releaseTrace(h);assert.equal(trace.kind,'clash');near(enemy.hp,hp);assert.equal(incoming.hitIds.size,0);
  s.release(h);const outgoing=s.projectiles.at(-1);s.updateProjectiles(.6);
  assert.ok(incoming.dead&&outgoing.dead);near(outgoing.x,trace.x);near(enemy.hp,hp-25);
});
for(const obstacle of ['wall','hero','core','objective'])test(`A pierced shot still stops at ${obstacle}`,()=>{
  const s=world(['piercer']);s.addEnemy('shooter',1.4,0);const behind=s.addEnemy('shooter',5,0);
  if(obstacle==='wall')s.walls=[{x:3,z:0,hw:.05,hd:1,broken:false}];
  if(obstacle==='hero')place(s.heroes[1],3,0);
  if(obstacle==='core'){s.core.x=3;s.core.z=0;}
  if(obstacle==='objective')s.operation={phase:'working',task:{kind:'clamps',complete:false,clamps:[{id:'A',x:3,z:0,radius:.2,remainingHits:1}]}};
  load(s.heroes[0]);s.release(s.heroes[0]);const p=s.projectiles[0];s.updateProjectile(p,.8);
  assert.equal(p.dead,true);near(behind.hp,behind.maxHp);assert.ok(p.x<3.1);
  if(obstacle==='objective')assert.equal(s.operation.task.clamps[0].remainingHits,0);
  if(obstacle==='hero'){near(s.heroes[1].hp,s.heroes[1].maxHp-CFG.team.orbDamage);near(s.heroes[0].hp,s.heroes[0].maxHp);}
  if(obstacle==='core')near(s.core.hp,s.core.max-CFG.proj.orbCoreDmg);
});
test('The shared shield removes a pierced bullet before it reaches the core',()=>{
  const s=world(['piercer']);s.core.x=4;s.core.z=0;s.addEnemy('shooter',.9,0);
  s.operation={phase:'working',shield:createSupportShield({dx:-1,dz:0})};s.operation.shield.t=8;
  load(s.heroes[0]);s.release(s.heroes[0]);const p=s.projectiles[0];s.updateProjectiles(.6);
  assert.equal(p.dead,true);assert.equal(s.operation.shield.hits,1);near(s.core.hp,s.core.max);
});
test('A real catch followed by a divided release creates two weakened branches',()=>{
  const s=world(['splitter']),incoming=shot(s);s.doCatch(s.heroes[0],incoming);s.projectiles=[];
  const h=s.heroes[1];place(h,0,0);place(s.heroes[0],-6,5);const trace=s.releaseTrace(h);s.release(h);
  assert.equal(s.projectiles.length,2);assert.equal(trace.branches.length,2);
  for(let i=0;i<2;i++){
    const p=s.projectiles[i];near(p.baseDamage,25*RETURN_UPGRADE_TUNING.splitDamageScale);
    near(p.teamDamage,CFG.team.orbDamage*RETURN_UPGRADE_TUNING.splitDamageScale);near(p.coreDamage,CFG.proj.orbCoreDmg*RETURN_UPGRADE_TUNING.splitDamageScale);
    near(p.vx/CFG.proj.returnSpeed,trace.branches[i].dx);near(p.vz/CFG.proj.returnSpeed,trace.branches[i].dz);
    assert.equal(p.splitBranch,true);near(p.intrinsicPayload.baseDamage,25);
  }
  s.updateProjectiles(.2);assert.equal(s.projectiles.filter(p=>!p.dead).length,2,'Sibling branches must leave the emitter without canceling each other');
});
test('Repeated branch relays never divide again or multiply the damage modifier',()=>{
  const s=world(['splitter','piercer']),incoming=shot(s);s.doCatch(s.heroes[0],incoming);s.projectiles=[];
  s.release(s.heroes[1]);let branch=s.projectiles[0];
  for(let iteration=0;iteration<6;iteration++){
    const catcher=s.heroes[iteration%2],receiver=s.heroes[1-iteration%2];catcher.charge=1;catcher.cooldown=0;
    assert.equal(s.doCatch(catcher,branch),true);s.projectiles=[];s.release(receiver);assert.equal(s.projectiles.length,1);
    branch=s.projectiles[0];near(branch.baseDamage,25*RETURN_UPGRADE_TUNING.splitDamageScale);
    near(branch.intrinsicPayload.baseDamage,25);assert.equal(branch.pierceRemaining,1);
    assert.equal(branch.combo,Math.min(iteration+1,CFG.combo.max));
  }
});
test('Split and pierce compose: each branch keeps its own one-enemy allowance',()=>{
  const s=world(['splitter','piercer']);load(s.heroes[0]);s.release(s.heroes[0]);
  assert.equal(s.projectiles.length,2);assert.ok(s.projectiles.every(p=>p.pierceRemaining===1));
  const enemies=[];
  for(const p of s.projectiles){const d={x:p.vx/CFG.proj.returnSpeed,z:p.vz/CFG.proj.returnSpeed};
    enemies.push(s.addEnemy('shooter',d.x*4,d.z*4),s.addEnemy('shooter',d.x*8,d.z*8));}
  s.updateProjectiles(1);assert.ok(s.projectiles.every(p=>p.dead));
  for(const e of enemies)near(e.hp,e.maxHp-25*RETURN_UPGRADE_TUNING.splitDamageScale);
});
for(const kind of ['bomb','barrel'])test(`Return upgrades preserve ordinary ${kind} physics and damage`,()=>{
  const s=world(['splitter','piercer']),h=s.heroes[0];load(h,kind);s.release(h);
  assert.equal(s.projectiles.length,1);const p=s.projectiles[0];assert.equal(p.kind,kind);assert.equal(p.pierceRemaining,0);assert.equal(p.splitBranch,false);
  near(p.baseDamage,kind==='bomb'?30:40);near(Math.hypot(p.vx,p.vz),kind==='bomb'?CFG.proj.bombSpeed*1.2:CFG.barrel.releaseSpeed);
});
test('A divided release remains atomic when the projectile pool has only one free slot',()=>{
  const s=world(['splitter']),h=s.heroes[0];load(h);
  for(let i=0;i<CFG.proj.maxProj-1;i++)shot(s,{x:20,z:i});
  assert.equal(s.release(h),false);assert.ok(h.slot);assert.equal(s.projectiles.length,CFG.proj.maxProj-1);
  s.projectiles.pop();assert.equal(s.release(h),true);assert.equal(h.slot,null);assert.equal(s.projectiles.length,CFG.proj.maxProj);
});
test('A divided branch retains friendly fire and cannot pass through a teammate',()=>{
  const s=world(['splitter']);load(s.heroes[0]);s.release(s.heroes[0]);const p=s.projectiles[0];
  place(s.heroes[1],p.vx/CFG.proj.returnSpeed*3,p.vz/CFG.proj.returnSpeed*3);s.updateProjectiles(.4);
  assert.equal(p.dead,true);near(s.heroes[1].hp,s.heroes[1].maxHp-CFG.team.orbDamage*RETURN_UPGRADE_TUNING.splitDamageScale);near(s.heroes[0].hp,s.heroes[0].maxHp);
});
test('Radiator improves only closed recovery after the existing delay',()=>{
  const a=world(),b=world(['radiator']),ha=a.heroes[0],hb=b.heroes[0];
  for(const h of [ha,hb])Object.assign(h,{charge:.2,rechargeDelay:.45});
  a.updateHero(ha,{},.2);b.updateHero(hb,{},.2);near(ha.charge,.2);near(hb.charge,.2);
  a.updateHero(ha,{},.3);b.updateHero(hb,{},.3);near(hb.charge-.2,(ha.charge-.2)*UPGRADE_TUNING.chargeRegenMultiplier);
  for(const h of [ha,hb])Object.assign(h,{charge:1,active:false,rechargeDelay:0});
  a.updateHero(ha,{catch:true},.2);b.updateHero(hb,{catch:true},.2);near(ha.charge,hb.charge);
});
test('Radiator cannot shorten mandatory overheat or waive the release latch',()=>{
  const a=world(),b=world(['radiator']),ha=a.heroes[0],hb=b.heroes[0];
  for(const h of [ha,hb])Object.assign(h,{charge:0,cooldown:CFG.hero.overheatTime,needsRelease:true});
  a.updateHero(ha,{catch:true},1);b.updateHero(hb,{catch:true},1);near(ha.charge,hb.charge);near(ha.cooldown,hb.cooldown);
  a.updateHero(ha,{catch:true},2);b.updateHero(hb,{catch:true},2);assert.equal(hb.active,false);assert.equal(hb.needsRelease,true);
});
test('Armor absorbs one real core damage event, survives snapshot, and renews only in a new operation',()=>{
  const s=new RuntimeSimulation(2503);s.run.loadout.shared=['armor_plate'];s.loadRoom(0);s.operation.phase='working';
  const hp=s.core.hp;s.damageCore(12,0,0,'hostile');near(s.core.hp,hp);assert.equal(s.operation.armor.available,false);assert.equal(s.operation.armor.uses,1);
  const replica=new RuntimeSimulation(1);applyState(replica,captureState(s),{interpolate:false});assert.equal(replica.operation.armor.available,false);
  replica.damageCore(8,0,0,'friendly');near(replica.core.hp,hp-8);assert.equal(replica.operation.armor.uses,1);
  replica.loadRoom(0);replica.operation.phase='working';assert.equal(replica.operation.armor.available,true);replica.damageCore(6,0,0);near(replica.core.hp,hp-8);
});
test('Armor does not absorb hero damage or consume itself on blocked tutorial damage',()=>{
  const s=new RuntimeSimulation(2503);s.run.loadout.shared=['armor_plate'];s.loadRoom(0);s.operation.phase='working';
  s.tutorial={safeRules:true};s.damageCore(8,0,0,'friendly');assert.equal(s.operation.armor.available,true);
  s.damageCore(0,0,0,'hostile');assert.equal(s.operation.armor.available,true);s.damageHero(s.heroes[0],8,'hostile');near(s.heroes[0].hp,s.heroes[0].maxHp-8);near(s.heroes[1].hp,s.heroes[1].maxHp);assert.equal(s.operation.armor.available,true);
  s.tutorial=null;s.damageCore(8,0,0,'friendly');assert.equal(s.operation.armor.available,false);near(s.core.hp,s.core.max);
});
test('Wide focus reaches a lateral inbound projectile without changing the base config',()=>{
  const make=mod=>{const s=world();s.run.loadout.personal[0]=mod;resetHeroAbility(s,s.heroes[0]);const angle=Math.PI/3;
    const p=shot(s,{x:CFG.hero.deviceOff+3*Math.cos(angle),z:3*Math.sin(angle),vx:-Math.cos(angle),vz:-Math.sin(angle)});
    s.updateHero(s.heroes[0],{abilityPressed:true},CFG.dt);return p;};
  assert.equal(make(null).brakeUsed,false);assert.equal(make('atlas_wide').brakeUsed,true);
});
test('Long stride extends one physical move while the double variant keeps two shorter moves',()=>{
  const travel=mod=>{const s=world();s.run.loadout.personal[1]=mod;place(s.heroes[0],-6,5);const h=s.heroes[1];place(h,-3,0);resetHeroAbility(s,h);
    s.updateHero(h,{mx:1,abilityPressed:true},.5);return {distance:h.x+3,charges:h.ability.charges};};
  const normal=travel(null),long=travel('vector_long'),double=travel('vector_double');
  near(long.distance,normal.distance*1.4);near(double.distance,normal.distance*.65);assert.equal(long.charges,0);assert.equal(double.charges,1);
});
test('All eight upgrade effects leave shared base tuning unchanged',()=>{
  const baseline=JSON.stringify(CFG),s=world(['piercer','splitter','radiator','armor_plate']);
  for(const pair of [['atlas_wide','vector_double'],['atlas_long','vector_long']]){
    s.run.loadout.personal=pair;for(const h of s.heroes){resetHeroAbility(s,h);s.updateHero(h,{abilityPressed:true,mx:1},CFG.dt);}
    load(s.heroes[0]);s.release(s.heroes[0]);s.updateProjectiles(CFG.dt);
  }
  assert.equal(JSON.stringify(CFG),baseline);
});

let failures=0;
for(const {name,fn} of upgradeEffectCases){try{fn();console.log('PASS '+name);}catch(error){failures++;console.error('FAIL '+name+'\n'+error.stack);}}
console.log(`\nUpgrade effects: ${upgradeEffectCases.length-failures}/${upgradeEffectCases.length} passed`);if(failures)process.exitCode=1;
