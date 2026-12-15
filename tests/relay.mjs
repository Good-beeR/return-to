import assert from 'node:assert/strict';
import { Simulation } from './support/combat-simulation.mjs';
import { CFG } from '../src/config.js';
import { LEVELS } from '../src/levels.js';

let pass=0,total=0;
function test(name,fn){total++;try{fn();pass++;console.log(`PASS RELAY${total} ${name}`);}catch(e){console.error(`FAIL RELAY${total} ${name}: ${e.stack}`);}}
const idle=()=>({mx:0,mz:0,catch:false,catchPressed:false});
function fixture(){
  const s=new Simulation(103);s.walls=[];s.enemies=[];s.projectiles=[];
  s.waveIndex=s.getEncounter().waves.length;s.spawnQueue=[{type:'shooter',x:10,z:-7,t:1e6}];
  Object.assign(s.core,{x:0,z:7});
  Object.assign(s.heroes[0],{x:-4,z:0,px:-4,pz:0,dx:1,dz:0});
  Object.assign(s.heroes[1],{x:4,z:0,px:4,pz:0,dx:-1,dz:0});
  s.events=[];return s;
}
function receive(s,receiver=1,kind='orb'){
  const h=s.heroes[1-receiver];
  const p=s.addProjectile({kind,faction:'hostile',x:h.x+h.dx,z:h.z+h.dz,vx:-h.dx*7,vz:-h.dz*7,baseDamage:kind==='bomb'?30:25,fuse:2});
  s.doCatch(h,p);s.projectiles=s.projectiles.filter(p=>!p.dead);return s.heroes[receiver];
}
function tick(s,commands=[idle(),idle()],count=1){for(let i=0;i<count;i++)s.step(CFG.dt,commands);}

test('Held before reception never fires; releasing and pressing again does',()=>{
  const s=fixture();tick(s,[idle(),{...idle(),catch:true,catchPressed:true}]);
  const h=receive(s);tick(s,[idle(),{...idle(),catch:true}],60);
  assert(h.slot);assert(!h.active);assert.equal(s.stats.redirects,0);
  tick(s);tick(s,[idle(),{...idle(),catch:true,catchPressed:true}]);
  assert(!h.slot);assert.equal(s.stats.manualReleases,1);assert.equal(s.stats.autoReleases,0);
});
test('A quick new tap during receipt animation is retained once',()=>{
  const s=fixture(),h=receive(s);
  tick(s,[idle(),{...idle(),catchPressed:true}]);assert(h.slot);
  tick(s,undefined,6);assert(h.slot);
  tick(s);assert(!h.slot);assert.equal(s.stats.manualReleases,1);
  tick(s,undefined,10);assert.equal(s.stats.redirects,1);
});
test('Storage is three simulation seconds, with one last-second warning and one automatic shot',()=>{
  const s=fixture(),h=receive(s);
  tick(s,undefined,119);assert(h.slot);assert.equal(s.events.filter(e=>e.t==='chargeWarning').length,0);
  tick(s,undefined,2);assert.equal(s.events.filter(e=>e.t==='chargeWarning').length,1);
  tick(s,undefined,58);assert(h.slot);
  tick(s);assert(!h.slot);assert.equal(s.stats.autoReleases,1);
  assert.equal(s.events.find(e=>e.t==='release').reason,'overload');
  tick(s,undefined,3);assert.equal(s.stats.redirects,1);
});
test('Holding after a manual shot does not immediately reopen the catch field',()=>{
  const s=fixture(),h=receive(s);tick(s,undefined,8);
  tick(s,[idle(),{...idle(),catch:true,catchPressed:true}]);
  tick(s,[idle(),{...idle(),catch:true}],20);assert(!h.active);assert(h.needsRelease);
  tick(s);tick(s,[idle(),{...idle(),catch:true,catchPressed:true}]);assert(h.active);
});
test('Stun freezes storage and discards a press made while controls are blocked',()=>{
  const s=fixture(),h=receive(s);h.releaseT=.08;h.stun=.2;
  tick(s,[idle(),{...idle(),catch:true,catchPressed:true}]);
  tick(s,[idle(),{...idle(),catch:true}],12);
  assert(h.slot);assert(Math.abs(h.releaseT-.08)<1e-8);assert.equal(s.stats.redirects,0);
  tick(s,[idle(),{...idle(),catch:true}],5);assert(!h.slot);assert.equal(s.stats.autoReleases,1);
});
test('Emission works while the catch battery is overheated',()=>{
  const s=fixture(),h=receive(s);h.cooldown=2;h.charge=0;tick(s,undefined,8);
  tick(s,[idle(),{...idle(),catchPressed:true}]);assert(!h.slot);assert(h.cooldown>0);assert.equal(s.stats.manualReleases,1);
});
test('Excess orb/bomb is safely absorbed without replacing or refreshing a loaded shot',()=>{
  for(const kind of ['orb','bomb']){
    const s=fixture(),h=receive(s),payload=h.slot;h.releaseT=1.2;
    const p=s.addProjectile({kind,faction:'hostile',x:-3,z:0,vx:-8,vz:0,baseDamage:90,fuse:.01});
    s.doCatch(s.heroes[0],p);
    assert(p.dead);assert.equal(h.slot,payload);assert.equal(h.releaseT,1.2);
    assert.equal(s.stats.absorbed,1);assert(!s.events.some(e=>e.t==='explosion'));
    assert(s.heroes.every(hero=>hero.hp===hero.maxHp));assert.equal(s.core.hp,100);
  }
});
test('An excess physical container remains in the world',()=>{
  const s=fixture(),h=receive(s);s.barrel={x:-3,z:0,vx:-4,vz:0,radius:CFG.barrel.radius,inSlot:true};
  const p=s.addProjectile({kind:'barrel',faction:'friendly',x:-3,z:0,vx:-6,vz:0,baseDamage:40});
  s.doCatch(s.heroes[0],p);assert(p.dead);assert(!s.barrel.inSlot);assert.equal(s.barrel.vx,0);assert.equal(h.slot.kind,'orb');
});
test('Receipt and enemy motion preserve facing, but loaded movement deliberately turns it',()=>{
  const s=fixture(),h=s.heroes[1];const a=s.addEnemy('shooter',-2,-1);a.cd=999;
  const dx=h.dx,dz=h.dz;receive(s);const b=s.addEnemy('shooter',1,0);b.cd=999;
  s.updateHero(h,idle(),CFG.dt);assert.equal(h.dx,dx);assert.equal(h.dz,dz);
  s.updateHero(h,{...idle(),mz:1},.1);assert(h.z>0);assert(h.dz>.2&&h.dz<.3);assert(h.dx>dx);
  const turned={dx:h.dx,dz:h.dz};
  b.x=2;s.updateHero(h,idle(),CFG.dt);assert.equal(h.dx,turned.dx);assert.equal(h.dz,turned.dz);
  assert(!('aimTargetId' in h));
});
test('Enemy death and the next receipt cannot silently acquire or replace the manual direction',()=>{
  const s=fixture(),h=s.heroes[1],a=s.addEnemy('shooter',-2,-1);receive(s);s.updateHero(h,idle(),CFG.dt);
  const dx=h.dx,dz=h.dz;a.dead=true;const b=s.addEnemy('shooter',-1,0);s.updateHero(h,idle(),CFG.dt);
  assert.equal(h.dx,dx);assert.equal(h.dz,dz);
  h.slot=null;receive(s);assert.equal(h.dx,dx);assert.equal(h.dz,dz);
  assert(!('aimTargetId' in h));assert(!('freeAim' in h));
});
test('A receipt keeps a deliberate manual direction even with targets ahead, behind or behind cover',()=>{
  const s=fixture(),h=s.heroes[1];s.addEnemy('shooter',-2,0);s.addEnemy('shooter',7,0);
  h.dx=.8;h.dz=.6;s.walls=[{x:0,z:0,hw:.1,hd:2}];receive(s);
  assert.equal(h.dx,.8);assert.equal(h.dz,.6);
});
test('A charged receiver turns with movement, can override it manually and keeps facing when stopped',()=>{
  const s=fixture(),h=s.heroes[1];h.dx=0;h.dz=1;receive(s);
  s.updateHero(h,{...idle(),mx:1},.1);assert(h.x>4);assert(h.dx>.2&&h.dx<.3&&h.dz>0);
  const before=Math.atan2(h.dz,h.dx);
  s.updateHero(h,{...idle(),mx:-1,turn:-1},.1);
  assert(Math.abs(Math.atan2(h.dz,h.dx)-before+CFG.hero.turnRate*.1)<1e-10);
  const dx=h.dx,dz=h.dz;s.updateHero(h,idle(),.1);
  assert.equal(h.dx,dx);assert.equal(h.dz,dz);
});
test('An intentionally aimed pass to the partner is preserved and friendly fire remains real outside the lesson',()=>{
  const s=fixture(),h=receive(s);const d=s.releaseDirection(h);assert(d.dx<-.99);assert(!d.assisted);
  s.release(h);for(let i=0;i<60;i++)s.updateProjectiles(CFG.dt);
  const partner=s.heroes[1-h.id];assert.equal(partner.hp,partner.maxHp-CFG.team.orbDamage);assert.equal(h.hp,h.maxHp);
});
test('An approaching projectile can be destroyed by a manually aimed countershot without target selection',()=>{
  const s=fixture(),h=receive(s);h.chargeReadyT=0;
  const p=s.addProjectile({kind:'orb',faction:'hostile',x:1,z:0,vx:8,vz:0,baseDamage:25});
  assert.equal(h.dx,-1);assert.equal(h.dz,0);assert.equal(s.releaseTrace(h).kind,'clash');
  tick(s,[idle(),{...idle(),catchPressed:true}],1);tick(s,undefined,18);
  assert(p.dead);assert.equal(s.stats.projectileClashes,1);assert(s.heroes.every(hero=>hero.hp===hero.maxHp));
});
test('A moving enemy adds no automatic lead; preview direction equals the manually aimed launch',()=>{
  const s=fixture(),h=receive(s),e=s.addEnemy('shooter',-1,0);e.drive.vz=2;
  const trace=s.releaseTrace(h);assert.equal(trace.dz,0);assert(!trace.assisted);s.release(h);const p=s.projectiles.at(-1),speed=Math.hypot(p.vx,p.vz);
  assert(Math.abs(p.vx/speed-trace.dx)<1e-10);assert(Math.abs(p.vz/speed-trace.dz)<1e-10);
});
test('Enemy motion never tracks through the loaded receiver or accumulates preview correction',()=>{
  const s=fixture(),h=receive(s),e=s.addEnemy('shooter',0,-2);
  const dx=h.dx,dz=h.dz;
  for(let i=0;i<20;i++){e.z=-2+i*.2;s.releaseTrace(h);s.updateHero(h,idle(),CFG.dt);}
  assert.equal(h.dx,dx);assert.equal(h.dz,dz);assert(!h.manualAim);
});
test('Restart and a room transition clear payload and queued release without leaving target state',()=>{
  for(const reset of [s=>s.reset(),s=>s.loadRoom(1)]){
    const s=fixture(),h=receive(s);h.pendingRelease=true;reset(s);
    for(const hero of s.heroes){assert(!hero.slot);assert(!hero.pendingRelease);assert.equal(hero.releaseT,0);assert(!('aimTargetId' in hero));assert(!hero.actionHeld);}
  }
});
test('A zero-time step cannot consume a release or reduce its timer',()=>{
  const s=fixture(),h=receive(s);s.step(0,[idle(),{...idle(),catchPressed:true}]);assert(h.slot);assert.equal(h.releaseT,3);assert.equal(s.stats.redirects,0);
});
console.log(`\n${pass}/${total} contextual relay checks passed`);if(pass!==total)process.exitCode=1;
