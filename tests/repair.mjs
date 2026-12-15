import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { Simulation } from '../src/simulation.js';
import { captureState, applyState } from '../src/net-state.js';
import { cargoReady } from '../src/operation.js';
import { activateSupportShield } from '../src/support-shield.js';

let pass=0,total=0;
function test(name,fn){
  total++;
  try{fn();pass++;console.log(`PASS REPAIR${total} ${name}`);}
  catch(e){console.error(`FAIL REPAIR${total} ${name}: ${e.stack}`);}
}
function tick(s,n=1,commands=[]){for(let i=0;i<n;i++)s.step(CFG.dt,commands);}
function near(value,expected){assert(Math.abs(value-expected)<1e-8,`${value} != ${expected}`);}
function place(h,x,z=0){Object.assign(h,{x,px:x,z,pz:z});}
function field(distance=1.2){
  const s=new Simulation(71,{operations:false});
  // Keep the arena live without unrelated waves or neutral projectiles.
  s.waveT=1000;s.walls=[];s.emitter=s.barrel=null;s.events=[];
  place(s.heroes[0],0);place(s.heroes[1],distance);
  return s;
}
function incoming(s,h,kind='orb'){
  return s.addProjectile({kind,faction:'hostile',x:h.x,z:h.z-1,vx:0,vz:6,baseDamage:25});
}
function boarding(){
  const s=new Simulation(71);
  for(let i=0;i<300&&s.operation.phase!=='setup';i++)tick(s);
  assert.equal(s.operation.phase,'setup');
  const panel=s.getLevel().operation.console;
  place(s.heroes[0],panel.x,panel.z);tick(s);tick(s,1,[{interactPressed:true}]);
  assert(cargoReady(s));
  for(const h of s.heroes){
    const pad=s.getLevel().operation.boarding[h.id];place(h,pad.x,pad.z);
  }
  tick(s);
  return s;
}

test('Damage belongs to one seat and overkill only spends its remaining HP',()=>{
  const s=field(4),[a,b]=s.heroes;
  assert.deepEqual(s.heroes.map(h=>[h.hp,h.maxHp]),[[50,50],[50,50]]);
  s.damageHero(b,43,'hostile');s.damageHero(b,20,'friendly');s.damageHero(b,8,'hostile');
  assert.deepEqual([a.hp,b.hp,a.downed,b.downed],[50,0,false,true]);
  assert.deepEqual(s.team,{hp:50,max:100});
  assert.equal(s.stats.teamDamage,50);assert.equal(s.stats.returnedTeamDamage,7);
  assert.deepEqual(s.events.filter(e=>e.t==='teamHit').map(e=>[e.hero,e.amount,e.hp]),[[1,43,7],[1,7,0]]);
  assert.deepEqual(s.events.filter(e=>e.t==='heroDown').map(e=>e.hero),[1]);
  assert.equal(s.phase,'combat');assert.equal(s.defeatReason,null);
});

test('A single blast can disable both robots and end the fight exactly once',()=>{
  const s=field();
  for(const h of s.heroes)s.damageHero(h,45);
  s.explode(.6,0,'hostile',30);
  tick(s,180);
  assert.equal(s.phase,'defeat');assert.equal(s.defeatReason,'team');
  assert(s.heroes.every(h=>h.downed&&h.hp===0&&h.repairT===0));
  assert.equal(s.core.hp,s.core.max);assert.equal(s.stats.repairs,0);
  assert.equal(s.events.filter(e=>e.t==='defeat').length,1);
});

test('Shutdown stops motion, aim, portal and ability input until a fresh press',()=>{
  const s=field(),[a]=s.heroes;
  tick(s,1,[{catch:true,mz:-1}]);assert(a.active&&a.drive.vz<0);
  s.damageHero(a,50);
  const pose=[a.x,a.z,a.dx,a.dz],held=[{mx:1,aim:{x:1,z:0},catch:true,abilityPressed:true}];
  assert(!a.active);assert.equal(a.drive.vz,0);
  tick(s,119,held);
  assert.deepEqual([a.x,a.z,a.dx,a.dz],pose);
  assert(a.controlBlocked&&!a.active);assert.equal(a.ability.activation,0);
  tick(s,2,held);
  assert(!a.downed&&!a.active);assert.equal(a.ability.activation,0);
  tick(s);tick(s,1,held);assert(a.active);assert.equal(a.ability.activation,1);
});

test('An active boost is interrupted and the disabled body stays put',()=>{
  const s=field(3),[,b]=s.heroes;
  tick(s,1,[{},{abilityPressed:true,mx:1}]);assert(b.ability.activeT>0);
  s.damageHero(b,50);const x=b.x;
  assert.equal(b.ability.activeT,0);assert(!b.portalSuppressed);
  assert(s.events.some(e=>e.t==='abilityEnd'&&e.hero===1&&e.reason==='downed'));
  tick(s,180,[{},{mx:1,abilityPressed:true}]);assert.equal(b.x,x);assert.equal(b.hp,0);
});

test('A stored container drops once on shutdown without an automatic release',()=>{
  const s=field(4),[a,b]=s.heroes;
  incoming(s,a,'barrel');tick(s,1,[{catch:true}]);assert.equal(b.slot?.kind,'barrel');
  s.damageHero(b,50);assert.equal(b.slot,null);assert.equal(b.releaseT,0);
  assert(s.barrel&&!s.barrel.inSlot);near(s.barrel.x,b.x);near(s.barrel.z,b.z);
  tick(s,200);assert.equal(s.stats.redirects,0);
  assert.equal(s.events.filter(e=>e.t==='barrelStop').length,1);
});

test('Either robot can repair its partner on tick 120, including at the radius limit',()=>{
  for(const seat of [0,1]){
    const s=field(1.65),h=s.heroes[seat],other=s.heroes[1-seat];
    s.damageHero(other,17);s.damageHero(h,50);tick(s,119);
    assert(h.downed);assert.equal(h.hp,0);near(h.repairT,119/60);
    assert.equal(other.repairT,0);assert.equal(s.stats.repairs,0);
    tick(s);assert(!h.downed);assert.equal(h.hp,20);assert.equal(h.repairT,0);
    assert.equal(h.repairShieldT,2);assert.equal(other.hp,33);assert.equal(other.repairShieldT,0);
    tick(s,600);
    assert.deepEqual([h.hp,other.hp,s.stats.repairs],[20,33,1]);
    assert.deepEqual(s.events.filter(e=>e.t==='heroRepaired').map(e=>[e.hero,e.by,e.hp]),[[seat,1-seat,20]]);
  }
});

test('Leaving the radius resets progress and waiting at range never regenerates HP',()=>{
  const s=field(),[a,b]=s.heroes;
  s.damageHero(a,50);s.damageHero(b,10);tick(s,119);
  place(b,1.651);tick(s);assert.equal(a.repairT,0);
  tick(s,600);assert.deepEqual([a.hp,b.hp],[0,40]);
  place(b,1.3);tick(s,119);assert(a.downed);tick(s);assert.equal(a.hp,20);
});

test('A wall resets repair and a broken wall restores a clear lane',()=>{
  const s=field(1.5),[a]=s.heroes;
  s.damageHero(a,50);tick(s,60);near(a.repairT,1);
  const wall={x:.75,z:0,hw:.1,hd:1,broken:false};s.walls.push(wall);
  assert.equal(s.repairStatus(a),'blocked');
  tick(s,120);assert(a.downed);assert.equal(a.repairT,0);
  wall.broken=true;tick(s,120);assert.equal(a.hp,20);
});

test('Stun pauses repair in place and the first controllable tick resumes it',()=>{
  const s=field(),[a,b]=s.heroes;
  s.damageHero(a,50);tick(s,60);
  assert(s.stunHero(b,b.x,b.z-1,0,8,'hostile'));
  tick(s,Math.ceil(CFG.hero.stunTime/CFG.dt));
  assert.equal(b.stun,0);near(a.repairT,1);assert.equal(b.hp,42);
  tick(s,59);assert(a.downed);tick(s);assert.equal(a.hp,20);
});

test('A fatal hit on the rescuer on tick 120 ends combat before a repair can finish',()=>{
  const s=field(),[a,b]=s.heroes;
  s.damageHero(a,50);s.damageHero(b,49);tick(s,119);near(a.repairT,119/60);
  s.addProjectile({kind:'orb',faction:'hostile',x:b.x,z:b.z-1,vx:0,vz:60,baseDamage:25});
  tick(s);
  assert.equal(s.phase,'defeat');assert.equal(s.defeatReason,'team');
  assert(a.downed&&b.downed);assert.equal(s.stats.repairs,0);
  assert(!s.events.some(e=>e.t==='heroRepaired'));
});

test('Repair immunity blocks direct damage and stun for exactly two seconds',()=>{
  const s=field(),[a,b]=s.heroes;
  s.damageHero(a,50);tick(s,120);tick(s,119);
  near(a.repairShieldT,1/60);
  s.damageHero(a,7,'hostile');assert(!s.stunHero(a,-1,0));assert.equal(a.hp,20);
  s.damageHero(b,5);assert.equal(b.hp,45);
  tick(s);assert.equal(a.repairShieldT,0);assert.equal(a.immunity,0);
  s.damageHero(a,7,'hostile');assert.equal(a.hp,13);
  assert(s.stunHero(a,-1,0,1,13));assert(a.downed);
  tick(s,120);assert.equal(a.hp,20);assert.equal(s.stats.repairs,2);
});

test('The surviving portal spends charge to absorb, then resumes relaying after repair',()=>{
  const s=field(),[a,b]=s.heroes;
  s.damageHero(b,50);const p=incoming(s,a);
  tick(s,1,[{catch:true}]);assert(p.dead);assert.equal(s.stats.absorbed,1);
  near(a.charge,1-CFG.hero.catchCosts.orb-CFG.hero.portalDrain*CFG.dt);
  assert(!a.slot&&!b.slot);assert.equal(s.stats.catches,0);
  assert(s.events.some(e=>e.t==='catchAbsorbed'&&e.offline&&e.catcher===0&&e.receiver===1));
  tick(s,119);assert(!b.downed);incoming(s,a);tick(s,1,[{catch:true}]);
  assert.equal(b.slot?.kind,'orb');assert.equal(s.stats.catches,1);
});

test('A disabled robot cannot draw target locks or block incoming fire',()=>{
  const s=field(3),[a,b]=s.heroes,e=s.addEnemy('shooter',-6,0);
  e.targetKey=0;e.targetUntil=e.decisionAt=10;
  assert.equal(s.pickTarget(e).key,0);
  s.damageHero(a,50);assert.notEqual(s.pickTarget(e).key,0);
  const p=s.addProjectile({kind:'orb',faction:'hostile',x:-2,z:0,vx:360,vz:0,baseDamage:25});
  tick(s);assert(p.dead);assert.equal(b.hp,50-CFG.team.orbDamage);assert.equal(a.hp,0);
});

test('Shutdown revokes boarding and prevents shield or departure until recovery',()=>{
  const s=boarding(),[a,b]=s.heroes,op=s.operation;
  tick(s,1,[{interactPressed:true}]);assert.deepEqual(op.boarded,[true,false]);
  tick(s);assert(s.getOperationAction(0).canSupport);
  s.damageHero(a,50);assert.deepEqual(op.boarded,[false,false]);
  const action=s.getOperationAction(0);
  assert(!action.canSupport&&!action.canInteract);assert(!activateSupportShield(s,0));
  const held={interactPressed:true,supportPressed:true};
  tick(s,1,[held,{interactPressed:true}]);
  assert.deepEqual(op.boarded,[false,true]);assert.equal(op.shield.uses,0);assert.equal(op.phase,'boarding');
  tick(s);tick(s,1,[held,{supportPressed:true}]);assert.equal(op.shield.activatedBy,1);
  place(b,a.x,a.z+1.2);tick(s,121,[held,{}]);
  assert(!a.downed);assert.deepEqual(op.boarded,[false,false]);
  const pad=s.getLevel().operation.boarding[1];place(b,pad.x,pad.z);
  tick(s);tick(s,1,[{interactPressed:true},{interactPressed:true}]);
  assert.equal(op.phase,'departing');
});

test('Snapshots preserve partial repair, recovery, defeat and restart across blended frames',()=>{
  const host=field(),client=new Simulation(75),[a,b]=host.heroes;
  host.damageHero(a,50);host.damageHero(b,12);tick(host,47);
  const snapshot=captureState(host);
  // An obsolete aggregate in a packet must never overwrite per-hero health.
  snapshot.team.hp=100;
  applyState(client,snapshot,{interpolate:false});
  assert.deepEqual(client.team,{hp:38,max:100});assert(client.heroes[0].downed);
  assert.deepEqual(client.heroes.map(h=>h.hp),[0,38]);
  near(client.heroes[0].repairT,47/60);
  tick(host,73);assert(snapshot.heroes[0].downed&&client.heroes[0].downed);
  applyState(client,captureState(host),{fromAlpha:.4});
  const repaired=client.heroes[0];
  assert(!repaired.downed);assert.equal(repaired.hp,20);assert.equal(repaired.repairShieldT,2);
  assert.equal(repaired.repairT,0);assert.equal(client.stats.repairs,1);
  tick(host,130);host.damageHero(a,50);host.damageHero(b,50);
  applyState(client,captureState(host));assert.equal(client.defeatReason,'team');assert.equal(client.team.hp,0);
  host.reset();applyState(client,captureState(host),{interpolate:false});
  assert.equal(client.defeatReason,null);assert.equal(client.stats.repairs,0);
  assert(client.heroes.every(h=>!h.downed&&h.hp===50&&!h.repairT&&!h.repairShieldT));
});

console.log(`${pass}/${total} personal health and repair tests passed`);
if(pass!==total)process.exitCode=1;
