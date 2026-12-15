import assert from 'node:assert/strict';
import { Simulation } from '../src/simulation.js';
import { CFG } from '../src/config.js';
import { operationShieldContact } from '../src/operation.js';
import { stepSupportShield, supportShieldReady, SHIELD_TUNING } from '../src/support-shield.js';
import { traceProjectileContact } from '../src/projectiles.js';

let pass=0,total=0;const dt=CFG.dt,idle=[{},{}];
function test(name,fn){total++;try{fn();pass++;console.log(`PASS SHIELD${total} ${name}`);}catch(e){console.error(`FAIL SHIELD${total} ${name}: ${e.stack}`);}}
function fixture(){
  const s=new Simulation(71);s.loadNode('power_foundry');
  for(let i=0;i<300&&s.operation.phase!=='setup';i++)s.step(dt,idle);
  assert.equal(s.operation.phase,'setup');const c=s.getLevel().operation.console;
  Object.assign(s.heroes[0],{x:c.x,z:c.z});s.step(dt,idle);s.step(dt,[{interactPressed:true},{}]);s.step(dt,idle);
  assert.equal(s.operation.phase,'working');Object.assign(s.core,{x:0,z:0,px:0,pz:0});
  s.walls=[];s.enemies=[];s.spawnQueue=[];s.barrel=null;s.projectiles=[];
  // Isolate shield geometry from the authored extraction targets.
  s.operation.task={kind:'timed',clamps:[],complete:true};
  Object.assign(s.heroes[0],{x:0,z:1.6,dx:0,dz:-1});s.step(dt,[{supportPressed:true},{}]);
  assert(s.operation.shield.t>0);Object.assign(s.operation.shield,{angularSpeed:0,dx:0,dz:-1,pdx:0,pdz:-1});s.enemies=[];s.spawnQueue=[];s.projectiles=[];s.events=[];
  Object.assign(s.heroes[0],{x:8,z:6,dx:0,dz:-1,active:false});Object.assign(s.heroes[1],{x:8,z:-6,active:false});
  return s;
}
function shot(s,{kind='orb',faction='hostile',x=0,z=-4,vx=0,vz=480,...rest}={}){
  return s.addProjectile({kind,faction,x,z,vx,vz,baseDamage:kind==='bomb'?30:25,...rest});
}
function hits(s){return s.events.filter(e=>e.t==='shieldHit');}

test('Fast incoming orb is absorbed at the front arc before crossing the collector',()=>{
  const s=fixture(),p=shot(s);s.updateProjectile(p,dt);
  assert(p.dead);assert.equal(s.core.hp,100);assert(s.heroes.every(hero=>hero.hp===hero.maxHp));assert.equal(hits(s).length,1);
  assert(Math.abs(p.z+2.36)<1e-8);assert.equal(s.stats.catches,0);assert.equal(s.stats.kills,0);assert.equal(s.stats.absorbed,0);
});
test('All factions obey the same shield and absorption grants no reflected shot or loot',()=>{
  for(const faction of ['hostile','friendly','neutral']){
    const s=fixture(),p=shot(s,{faction});s.updateProjectile(p,dt);
    assert(p.dead,faction);assert.equal(s.core.hp,100);assert.equal(hits(s).length,1);assert.equal(s.projectiles.filter(p=>!p.dead).length,0);
    assert.equal(s.run.scrap,0);assert(s.heroes.every(h=>!h.slot));assert.equal(s.stats.catches,0);
  }
});
test('Bombs are absorbed without explosion, splash, or chain detonation',()=>{
  const s=fixture(),p=shot(s,{kind:'bomb'}),other=shot(s,{kind:'bomb',x:3,z:-2.5,vx:0,vz:0,fuse:4});
  s.updateProjectile(p,dt);assert(p.dead);assert(!other.dead);assert.equal(other.fuse,4);
  assert.equal(hits(s).length,1);assert(!s.events.some(e=>e.t==='explosion'));assert.equal(s.core.hp,100);
});
test('Physical containers settle at the shield rather than disappear or pierce it',()=>{
  const s=fixture(),p=shot(s,{kind:'barrel',faction:'friendly'});s.barrel={x:0,z:-4,inSlot:true,radius:.5};
  s.updateProjectile(p,dt);assert(p.dead);assert(s.barrel&&!s.barrel.inSlot);assert(s.barrel.z< -2.6);
  assert.equal(s.barrel.vx,0);assert.equal(s.barrel.vz,0);assert.equal(s.core.hp,100);assert.equal(hits(s).length,1);
});
test('Uncovered back side remains dangerous to the collector',()=>{
  const s=fixture(),p=shot(s,{z:4,vz:-480});s.updateProjectile(p,dt);
  assert(p.dead);assert(s.core.hp<100);assert.equal(hits(s).length,0);
});
test('Outgoing shots and shots born inside the shell are not swallowed',()=>{
  const s=fixture(),out=shot(s,{z:-1.3,vz:-40,faction:'friendly'});s.updateProjectile(out,dt);
  assert(!out.dead);assert.equal(hits(s).length,0);
  const inward=shot(s,{z:-1.8,vz:80});s.updateProjectile(inward,dt);
  assert(inward.dead);assert(s.core.hp<100);assert.equal(hits(s).length,0);
});
test('Round edge caps catch a grazing projectile; a trajectory outside the cap misses',()=>{
  const a=fixture(),edge=shot(a,{x:3,z:-.95,vx:-120,vz:0});a.updateProjectile(edge,dt);
  assert(edge.dead);assert.equal(hits(a).length,1);
  const b=fixture(),miss=shot(b,{x:3,z:-.939,vx:-120,vz:0});b.updateProjectile(miss,dt);
  assert(!miss.dead);assert.equal(hits(b).length,0);
});
test('Initial shell overlap absorbs inward motion, but not outward or tangent motion',()=>{
  for(const [vx,vz,expected] of [[0,10,true],[0,-10,false],[10,0,false]]){
    const s=fixture(),p=shot(s,{z:-2.2,vx,vz});s.updateProjectile(p,dt);
    assert.equal(p.dead,expected);assert.equal(hits(s).length,expected?1:0);
  }
});
test('Aim direction is world-space and sets the protected 120-degree sector',()=>{
  const s=fixture();s.operation.shield.dx=1;s.operation.shield.dz=0;
  const front=shot(s,{x:4,z:0,vx:-480,vz:0});s.updateProjectile(front,dt);assert.equal(hits(s).length,1);assert.equal(s.core.hp,100);
  const back=shot(s,{x:-4,z:0,vx:480,vz:0});s.updateProjectile(back,dt);assert.equal(hits(s).length,1);assert(s.core.hp<100);
});
test('Shield expiration is checked at continuous contact time, including overshoot',()=>{
  const a=fixture();a.operation.shield.t=.001;const late=shot(a);a.updateProjectile(late,dt);assert(a.core.hp<100);assert.equal(hits(a).length,0);
  const b=fixture();b.operation.shield.t=.004;const early=shot(b);b.updateProjectile(early,dt);assert.equal(b.core.hp,100);assert.equal(hits(b).length,1);
});
test('Multiple projectile events do not restart the shield expiration clock',()=>{
  const s=fixture();s.operation.shield.t=.007;
  const early=shot(s,{x:.3,z:-2.6,vz:200}),late=shot(s,{z:-4,vz:200});
  s.updateProjectiles(dt);assert(early.dead);assert(late.dead);assert.equal(hits(s).length,1);assert(s.core.hp<100);
});
test('Earlier wall, fuse and projectile collisions keep their chronological precedence',()=>{
  const wall=fixture();wall.walls=[{x:0,z:-3.2,hw:2,hd:.1}];const p=shot(wall);wall.updateProjectile(p,dt);assert.equal(hits(wall).length,0);assert(p.dead);
  const fuse=fixture();const bomb=shot(fuse,{kind:'bomb',fuse:.001});fuse.updateProjectile(bomb,dt);assert.equal(hits(fuse).length,0);assert(fuse.events.some(e=>e.t==='explosion'));
  const clash=fixture();shot(clash,{x:0,z:-4,vz:240});shot(clash,{x:0,z:-2.7,vz:-40,faction:'friendly'});clash.updateProjectiles(dt);
  assert.equal(hits(clash).length,0);assert.equal(clash.stats.projectileClashes,1);
});
test('A portal outside the shield can intercept first; an inner portal does not steal shield hits',()=>{
  const outer=fixture();Object.assign(outer.heroes[0],{x:0,z:-3.2,dx:0,dz:-1,active:true,charge:1});
  const p=shot(outer,{z:-5.5,vz:180});outer.updateProjectile(p,dt);assert.equal(outer.stats.catches,1);assert.equal(hits(outer).length,0);
  const inner=fixture();Object.assign(inner.heroes[0],{x:0,z:.6,dx:0,dz:-1,active:true,charge:1});
  const q=shot(inner);inner.updateProjectile(q,dt);assert.equal(inner.stats.catches,0);assert.equal(hits(inner).length,1);
});
test('Previews see the same shield impact and do not mutate charge, pose or ownership',()=>{
  const s=fixture(),p=shot(s),before=JSON.stringify(s.operation.shield),owner=p.ownerCleared;
  const hit=traceProjectileContact(s,p,dt);assert.equal(hit.kind,'supportShield');assert(hit.time>0&&hit.time<dt);
  assert.equal(JSON.stringify(s.operation.shield),before);assert.equal(p.ownerCleared,owner);assert(!p.dead);assert.equal(hits(s).length,0);
  Object.assign(s.heroes[0],{x:0,z:-4,dx:0,dz:1,slot:{kind:'bomb',baseDamage:30,baseSpeed:3.7,fuse:5,combo:0}});
  s.projectiles=[];const preview=s.releaseTrace(s.heroes[0],12);assert.equal(preview.kind,'supportShield');assert.equal(preview.risk,null);
});
test('Inactive and cinematic phases cannot protect the collector',()=>{
  const s=fixture(),p=shot(s);s.operation.shield.t=0;assert.equal(operationShieldContact(s,p,dt),null);
  s.operation.shield.t=3;for(const phase of ['arriving','setup','departing','complete']){s.operation.phase=phase;assert.equal(operationShieldContact(s,p,dt),null);}
});
test('Rotating end cap intercepts an inward projectile that a fixed arc misses',()=>{
  const angle=-Math.PI/6+2*Math.asin(.16/(2*2.2))+.001;
  const make=s=>shot(s,{x:2.2*Math.cos(angle),z:2.2*Math.sin(angle),vx:-.2*Math.cos(angle),vz:-.2*Math.sin(angle)});
  const fixed=fixture(),p=make(fixed);fixed.updateProjectile(p,dt);assert(!p.dead);assert.equal(hits(fixed).length,0);
  const moving=fixture();moving.operation.shield.angularSpeed=SHIELD_TUNING.angularSpeed;
  const q=make(moving),contact=operationShieldContact(moving,q,dt);
  assert(contact>0&&contact<1,'moving cap contact must occur between fixed ticks');
  moving.updateProjectile(q,dt);assert(q.dead);assert.equal(hits(moving).length,1);
});
test('The rotating shield never catches outgoing ammunition swept by its edge',()=>{
  const s=fixture();s.operation.shield.angularSpeed=SHIELD_TUNING.angularSpeed;
  const angle=-Math.PI/6+.05,p=shot(s,{x:2.2*Math.cos(angle),z:2.2*Math.sin(angle),vx:20*Math.cos(angle),vz:20*Math.sin(angle),faction:'friendly'});
  s.updateProjectile(p,dt);assert(!p.dead);assert.equal(hits(s).length,0);
});
test('Rotation is authoritative, advances once, and cooldown starts after active time',()=>{
  const s=fixture(),shield=s.operation.shield;shield.angularSpeed=SHIELD_TUNING.angularSpeed;shield.t=.25;
  stepSupportShield(s,.5);
  assert.equal(shield.t,0);assert(Math.abs(shield.cooldown-(24-.25))<1e-9);
  assert(Math.abs(shield.dx-Math.sin(SHIELD_TUNING.angularSpeed*.25))<1e-9);
  assert.equal(shield.pdx,0);assert.equal(shield.pdz,-1);assert(!supportShieldReady(shield));
  stepSupportShield(s,23.75);assert(supportShieldReady(shield));assert.equal(s.events.filter(e=>e.t==='shieldOff').length,1);assert.equal(s.events.filter(e=>e.t==='shieldReady').length,1);
});
test('All later contacts use the angular clock already consumed in the projectile step',()=>{
  const s=fixture(),shield=s.operation.shield;shield.angularSpeed=SHIELD_TUNING.angularSpeed;
  const angle=-Math.PI/6+2*Math.asin(.16/(2*2.2))+.001;
  const p=shot(s,{x:2.2*Math.cos(angle),z:2.2*Math.sin(angle),vx:-.2*Math.cos(angle),vz:-.2*Math.sin(angle)});
  assert(operationShieldContact(s,p,.004,0)>0);
  assert.equal(operationShieldContact(s,p,.004,.008),0,'later solver contact must see the already advanced arc');
});
test('A grazing moving-cap contact at production speed cannot time out as a miss',()=>{
  const s=fixture();s.operation.shield.angularSpeed=SHIELD_TUNING.angularSpeed;
  const p=shot(s,{x:2.03624862427951,z:-.9867967229907703,vx:-7.110336216260845,vz:4.0844973854477375});
  const fraction=operationShieldContact(s,p,dt);
  assert(fraction!==null);assert(Math.abs(fraction*dt-.006160584089647627)<1e-7);
  s.updateProjectile(p,dt);assert(p.dead);assert.equal(hits(s).length,1);
});
test('All simultaneous hits at exact expiry receive the same inclusive protection',()=>{
  const s=fixture();s.operation.shield.angularSpeed=SHIELD_TUNING.angularSpeed;
  s.operation.shield.t=.008333333333333321;
  const a=shot(s,{x:-.5,z:-2.374759139640573,vx:0,vz:8.2});
  const b=shot(s,{x:.5,z:-2.374759139640573,vx:0,vz:8.2});
  s.updateProjectiles(dt);assert(a.dead&&b.dead);assert.equal(hits(s).length,2);assert.equal(s.core.hp,100);
});
console.log(`\n${pass}/${total} operation shield checks passed`);if(pass!==total)process.exitCode=1;
