import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { Simulation } from './support/combat-simulation.mjs';
import { resetHeroAbility } from '../src/hero-abilities.js';
import { traceProjectileContact } from '../src/projectiles.js';

const abilityCases=[];
const test=(name,fn)=>abilityCases.push({name,fn});
const near=(actual,expected,epsilon=1e-8)=>assert.ok(Math.abs(actual-expected)<epsilon,`${actual} != ${expected}`);
function place(h,x,z,dx=1,dz=0){Object.assign(h,{x,z,px:x,pz:z,dx,dz,pdx:dx,pdz:dz});}
function world(){
  const s=new Simulation(2501);
  s.walls=[];s.enemies=[];s.projectiles=[];s.spawnQueue=[];s.barrel=null;s.emitter=null;s.events=[];
  s.core.x=9;s.core.z=7;s.waveT=999;
  place(s.heroes[0],0,0);place(s.heroes[1],-6,5);
  return s;
}
function shot(s,kind='orb',extra={}){return s.addProjectile({kind,faction:'hostile',x:3,z:0,vx:-2,vz:0,
  baseDamage:kind==='bomb'?30:kind==='barrel'?40:25,...extra});}
function command(s,seat,cmd={},dt=CFG.dt){s.updateHero(s.heroes[seat],cmd,dt);}

test('Distinct character actions retain identical portal batteries and fresh edges',()=>{
  const s=world();assert.deepEqual(s.heroes.map(h=>h.characterId),['atlas','vector']);
  near(s.heroes[0].charge,s.heroes[1].charge);
  command(s,0,{abilityPressed:true});assert.equal(s.heroes[0].ability.activation,1);
  for(let i=0;i<500;i++)command(s,0,{abilityPressed:true});
  assert.equal(s.heroes[0].ability.activation,1);assert.equal(s.heroes[0].ability.charges,1);
  command(s,0,{});command(s,0,{abilityPressed:true});assert.equal(s.heroes[0].ability.activation,2);
});

for(const kind of ['orb','bomb','barrel'])for(const faction of ['hostile','friendly','neutral']){
  test(`Brake preserves ${faction} ${kind} provenance, damage, heading and fuse`,()=>{
    const s=world(),p=shot(s,kind,{faction,fuse:2,combo:2});
    const old={damage:p.baseDamage,team:p.teamDamage,core:p.coreDamage,fuse:p.fuse};
    command(s,0,{abilityPressed:true});
    near(p.vx,-2*CFG.abilities.phase_brake.speedScale);near(p.vz,0);
    assert.equal(p.faction,faction);assert.equal(p.combo,2);assert.equal(p.kind,kind);
    near(p.baseDamage,old.damage);near(p.teamDamage,old.team);near(p.coreDamage,old.core);near(p.fuse,old.fuse);
    assert.equal(p.brakeUsed,true);near(p.brakeT,CFG.abilities.phase_brake.duration);
    near(s.heroes[0].charge,1);assert.equal(s.heroes[1].slot,null);
  });
}
test('Only already flying inbound shots in the aimed, visible sector are affected',()=>{
  const s=world();
  const outgoing=shot(s,'orb',{vx:2}),rear=shot(s,'orb',{x:-3,vx:2}),side=shot(s,'orb',{x:1,z:3,vx:0,vz:-2});
  s.barrel={x:2,z:0,vx:0,vz:0,radius:.5,inSlot:false};
  command(s,0,{abilityPressed:true});
  for(const p of [outgoing,rear,side])assert.equal(p.brakeUsed,false);
  near(s.barrel.vx,0);assert.equal(shot(s).brakeUsed,false);
  assert.equal(s.heroes[0].ability.charges,0,'A miss spends readiness');
});
for(const obstacle of ['wall','core'])test(`The ${obstacle} blocks a brake impulse`,()=>{
  const s=world(),p=shot(s);
  if(obstacle==='wall')s.walls=[{x:1.6,z:0,hw:.05,hd:1,broken:false}];else{s.core.x=1.6;s.core.z=0;}
  command(s,0,{abilityPressed:true});assert.equal(p.brakeUsed,false);
});
test('A later brake cannot refresh or stack a projectile even after speed restoration',()=>{
  const s=world(),p=shot(s,'orb',{x:4,vx:-.5});
  command(s,0,{abilityPressed:true});s.updateProjectiles(.2);const remaining=p.brakeT;
  command(s,0,{},8);command(s,0,{abilityPressed:true});near(p.brakeT,remaining);near(p.vx,-.5*CFG.abilities.phase_brake.speedScale);
  s.updateProjectiles(remaining+.1);near(p.vx,-.5);assert.equal(p.brakeUsed,true);
  command(s,0,{},8);command(s,0,{abilityPressed:true});near(p.vx,-.5);near(p.brakeT,0);
});
test('Speed restoration shares the exact projectile timeline and is partition invariant',()=>{
  const setup=()=>{const s=world(),p=shot(s,'orb',{x:4,vx:-.5});command(s,0,{abilityPressed:true});return {s,p};};
  const full=setup(),parts=setup(),duration=CFG.abilities.phase_brake.duration,total=duration+.4;
  full.s.updateProjectiles(total);parts.s.updateProjectiles(.4);parts.s.updateProjectiles(total-.4);
  near(full.p.x,4-.5*(duration*CFG.abilities.phase_brake.speedScale+.4));near(full.p.x,parts.p.x);near(full.p.age,total);
  near(full.p.vx,-.5);assert.equal(full.s.events.filter(e=>e.t==='projectileBrakeEnd').length,1);
});
test('Bomb fuse expires while braked, at the slowed position without a delayed explosion',()=>{
  const s=world(),p=shot(s,'bomb',{x:4,vx:-1,fuse:.2});command(s,0,{abilityPressed:true});s.updateProjectiles(.5);
  assert.equal(p.dead,true);near(p.age,.2);near(p.x,4-.2*CFG.abilities.phase_brake.speedScale);
  assert.equal(s.events.filter(e=>e.t==='explosion').length,1);assert.equal(s.events.filter(e=>e.t==='projectileBrakeEnd').length,0);
});
test('Neutral lifetime is not extended by braking',()=>{
  const s=world(),p=shot(s,'orb',{faction:'neutral',x:4,vx:-1,life:.2});command(s,0,{abilityPressed:true});s.updateProjectiles(.5);
  assert.equal(p.dead,true);near(p.age,.2);near(p.x,4-.2*CFG.abilities.phase_brake.speedScale);
});
test('Readonly flight trace crosses speed restoration without returning a fake obstacle',()=>{
  const s=world(),p=shot(s,'orb',{x:4,vx:-1});command(s,0,{abilityPressed:true});
  s.walls=[{x:1,z:0,hw:.05,hd:1,broken:false}];const before=JSON.stringify(p),trace=traceProjectileContact(s,p,5);
  assert.equal(trace.kind,'wall');assert.ok(trace.time>CFG.abilities.phase_brake.duration);assert.equal(JSON.stringify(p),before);
  s.updateProjectiles(5);near(p.x,1+.05+p.radius);near(p.age,trace.time);
});
test('Re-capture ends a brake and a manual return uses its ordinary payload speed',()=>{
  const s=world(),p=shot(s);command(s,0,{abilityPressed:true});
  s.doCatch(s.heroes[0],p);const receiver=s.heroes[1];s.projectiles=[];s.release(receiver);
  const returned=s.projectiles[0];near(Math.hypot(returned.vx,returned.vz),CFG.proj.returnSpeed);assert.equal(returned.brakeUsed,false);
});

test('Boost follows movement while retaining aim and accepting explicit turn',()=>{
  const s=world(),h=s.heroes[1];place(h,-3,0,0,-1);
  command(s,1,{mx:1,abilityPressed:true});assert.ok(h.x>-3);near(h.dx,0);near(h.dz,-1);
  const before=Math.atan2(h.dz,h.dx);command(s,1,{mx:1,turn:1});near(Math.atan2(h.dz,h.dx)-before,CFG.hero.turnRate*CFG.dt);
});
test('Boost closes only reception and the original hold reopens without another tap',()=>{
  const s=world(),h=s.heroes[1];place(h,-3,0,0,-1);command(s,1,{catch:true});assert.equal(h.active,true);
  command(s,1,{catch:true,mx:1,abilityPressed:true});assert.equal(h.active,false);assert.equal(h.portalSuppressed,true);assert.equal(h.needsRelease,false);
  while(h.ability.activeT>0)command(s,1,{catch:true});
  command(s,1,{catch:true});assert.equal(h.active,true);assert.equal(h.portalSuppressed,false);
});
test('Boost never clears an existing release latch or mandatory overheat',()=>{
  const s=world(),h=s.heroes[1];place(h,-3,0);h.needsRelease=true;h.cooldown=1;h.charge=.6;
  command(s,1,{catch:true,mx:1,abilityPressed:true});assert.equal(h.needsRelease,true);assert.ok(h.cooldown>0);
  for(let i=0;i<90;i++)command(s,1,{catch:true});assert.equal(h.active,false);assert.equal(h.needsRelease,true);
  command(s,1,{catch:false});command(s,1,{catch:true});assert.equal(h.active,true);
});
test('Loaded boost preserves the timer and permits a normal manual release',()=>{
  const s=world(),h=s.heroes[1];place(h,-3,0,0,-1);h.slot={kind:'orb',baseDamage:25,combo:0};h.releaseT=2;h.chargeReadyT=0;
  command(s,1,{mx:1,abilityPressed:true});s.updateStoredShot(h,CFG.dt);assert.ok(h.slot);near(h.releaseT,2-CFG.dt);
  command(s,1,{catch:true,catchPressed:true});s.updateStoredShot(h,CFG.dt);assert.equal(h.slot,null);assert.equal(s.projectiles.length,1);
  assert.ok(h.ability.activeT>0);near(s.projectiles[0].vx,0);assert.ok(s.projectiles[0].vz<0);
});
test('A loaded boost preserves an existing release latch but never blocks manual emission',()=>{
  const s=world(),h=s.heroes[1];place(h,-3,0,0,-1);h.slot={kind:'orb',baseDamage:25,combo:0};h.releaseT=2;h.chargeReadyT=0;h.needsRelease=true;
  command(s,1,{catch:true,mx:1,abilityPressed:true});assert.equal(h.needsRelease,true);assert.ok(h.slot);
  command(s,1,{catch:true,catchPressed:true});s.updateStoredShot(h,CFG.dt);assert.equal(h.slot,null);assert.equal(s.projectiles.length,1);
  assert.equal(h.needsRelease,true);
});
test('Release preview and a real counter-shot agree when the incoming brake expires before their meeting',()=>{
  const s=world(),h=s.heroes[0];place(h,2,0);const incoming=shot(s,'orb',{x:6,vx:-10});
  command(s,0,{abilityPressed:true});place(h,0,0);s.updateProjectiles(1);
  assert.ok(incoming.brakeT>0&&incoming.brakeT<.1);h.slot={kind:'orb',baseDamage:25,combo:0};h.releaseT=3;
  const trace=s.releaseTrace(h);assert.equal(trace.kind,'clash');s.release(h);const outgoing=s.projectiles.at(-1);
  s.updateProjectiles(.4);assert.ok(incoming.dead&&outgoing.dead);near(outgoing.x,trace.x);near(outgoing.z,trace.z);
});
for(const obstacle of ['thin-wall','core','partner','enemy','barrel','boundary'])test(`Continuous boost stops at ${obstacle}`,()=>{
  const s=world(),h=s.heroes[1];place(h,-1,0);
  let stop=-CFG.hero.radius;
  if(obstacle==='thin-wall'){s.walls=[{x:0,z:0,hw:.01,hd:2,broken:false}];stop-=.01;}
  if(obstacle==='core'){s.core.x=.5;s.core.z=0;stop=.5-s.core.radius-CFG.hero.radius;}
  if(obstacle==='partner'){place(s.heroes[0],0,0);stop-=CFG.hero.radius;}else place(s.heroes[0],-6,5);
  if(obstacle==='enemy'){const e=s.addEnemy('shooter',0,0);stop-=e.radius;}
  if(obstacle==='barrel'){s.barrel={x:0,z:0,vx:0,vz:0,radius:.5,inSlot:false};stop-=.5;}
  if(obstacle==='boundary'){place(h,s.getLevel().hx-.6,0);stop=s.getLevel().hx-CFG.hero.radius;}
  command(s,1,{mx:1,abilityPressed:true},.24);assert.ok(h.x<=stop+1e-8,`${h.x} passed ${stop}`);assert.equal(h.ability.activeT,0);
});
test('A perpendicular bullet hits the moving body between clear endpoints and ends boost',()=>{
  const s=world(),h=s.heroes[1];place(s.heroes[0],-6,5);place(h,-1,0);
  const p=shot(s,'orb',{x:0,z:-2,vx:0,vz:20});s.step(.2,[{}, {mx:1,abilityPressed:true}]);
  assert.equal(p.dead,true);assert.ok(h.stun>0);assert.equal(h.ability.activeT,0);assert.ok(h.x<1.1);
  near(h.hp,h.maxHp-CFG.team.orbDamage);near(s.heroes[0].hp,s.heroes[0].maxHp);assert.equal(s.events.filter(e=>e.t==='heroStun').length,1);
});
test('Paths that cross at different instants remain a boost near miss',()=>{
  const s=world(),h=s.heroes[1];place(s.heroes[0],-6,5);place(h,-1,0);
  const p=shot(s,'orb',{x:0,z:-7.2,vx:0,vz:40});s.step(.2,[{}, {mx:1,abilityPressed:true}]);
  assert.equal(p.dead,false);assert(s.heroes.every(hero=>hero.hp===hero.maxHp));near(h.x,1.1);assert.equal(h.stun,0);
});
test('Projectile CCD uses the wall-truncated path, never the unreachable planned endpoint',()=>{
  const s=world(),h=s.heroes[1];place(s.heroes[0],-6,5);place(h,-1,0);
  s.walls=[{x:0,z:0,hw:.01,hd:2,broken:false}];const p=shot(s,'orb',{x:.5,z:-2,vx:0,vz:20});
  s.step(.2,[{}, {mx:1,abilityPressed:true}]);assert.equal(p.dead,false);assert(s.heroes.every(hero=>hero.hp===hero.maxHp));assert.ok(h.x<-.43);assert.equal(h.stun,0);
});
test('A charging rammer and boosted body collide on their common trajectories',()=>{
  const s=world(),h=s.heroes[1];place(s.heroes[0],-6,5);place(h,-1,0);
  const e=s.addEnemy('rammer',0,-1);Object.assign(e,{state:'charge',t:0,chargeDir:{x:0,z:1},dx:0,dz:1});
  s.step(.2,[{}, {mx:1,abilityPressed:true}]);assert.ok(h.stun>0);assert.equal(e.state,'recover');near(h.hp,h.maxHp-CFG.team.ramDamage);near(s.heroes[0].hp,s.heroes[0].maxHp);
});
test('A zero-time simulation step cannot use an ability or advance readiness',()=>{
  const s=world(),before=JSON.stringify(s.heroes.map(h=>h.ability));s.step(0,[{abilityPressed:true},{abilityPressed:true}]);
  assert.equal(JSON.stringify(s.heroes.map(h=>h.ability)),before);
});
test('Personal variants change only their intended ability profile',()=>{
  const s=world(),baseline=JSON.stringify(CFG);s.run.loadout={shared:[],personal:['atlas_long','vector_double']};
  for(const h of s.heroes)resetHeroAbility(s,h);
  const p=shot(s);command(s,0,{abilityPressed:true});near(p.brakeT,CFG.abilities.phase_brake.duration*1.5);
  const h=s.heroes[1];place(h,-3,0);command(s,1,{mx:1,abilityPressed:true},.2);near(h.x,-3+CFG.abilities.boost.speed*CFG.abilities.boost.duration*.65);
  assert.equal(h.ability.charges,1);command(s,1,{});command(s,1,{mx:1,abilityPressed:true},.2);assert.equal(h.ability.charges,0);
  for(let i=0;i<260;i++)command(s,1,{});assert.equal(h.ability.charges,1);assert.ok(h.ability.cooldown>0);
  assert.equal(JSON.stringify(CFG),baseline);
});

let failures=0;
for(const {name,fn} of abilityCases){try{fn();console.log('PASS '+name);}catch(error){failures++;console.error('FAIL '+name+'\n'+error.stack);}}
console.log(`\nHero abilities: ${abilityCases.length-failures}/${abilityCases.length} passed`);if(failures)process.exitCode=1;
