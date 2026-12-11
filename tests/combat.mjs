import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { Simulation } from '../src/simulation.js';
import { len, norm } from '../src/math.js';

// Integration tests of release/catch/collision behaviour. Enemies and heroes
// stay still here so an unrelated AI decision cannot hide a collision error.
const dt=CFG.dt;
const cases=[];
const test=(name,fn)=>cases.push({name,fn});
const near=(a,b,message)=>assert.ok(Math.abs(a-b)<1e-8,message??`${a} != ${b}`);
function place(h,x,z,dx=1,dz=0){Object.assign(h,{x,z,px:x,pz:z,dx,dz,pdx:dx,pdz:dz});}
function fixture(){
  const s=new Simulation(191);
  s.walls=[];s.enemies=[];s.projectiles=[];s.spawnQueue=[];s.barrel=null;s.emitter=null;s.events=[];
  s.core.x=9;s.core.z=6;
  place(s.heroes[0],-8,6);place(s.heroes[1],-6,6);
  return s;
}
function projectile(s,kind='orb',extra={}){
  return s.addProjectile({kind,faction:'friendly',x:-3,z:0,vx:360,vz:0,
    baseDamage:kind==='bomb'?CFG.proj.bombDmg:kind==='barrel'?CFG.proj.barrelDmg:CFG.proj.orbDmg,...extra});
}
function advance(s,p,n=1){for(let i=0;i<n&&!p.dead;i++){s.time+=dt;s.updateProjectile(p,dt);}}
function launch(s,h,kind='orb',extra={}){
  h.slot={kind,baseDamage:kind==='bomb'?CFG.proj.bombDmg:kind==='barrel'?CFG.proj.barrelDmg:CFG.proj.orbDmg,
    baseSpeed:8,combo:0,...extra};
  if(kind==='barrel')s.barrel={x:h.x,z:h.z,px:h.x,pz:h.z,vx:0,vz:0,radius:CFG.barrel.radius,inSlot:true,spin:0};
  s.release(h);return s.projectiles.at(-1);
}

test('Возвращённая сфера бьёт напарника и останавливается перед реактором и врагом',()=>{
  const s=fixture();place(s.heroes[0],0,0);s.core.x=2;s.core.z=0;const e=s.addEnemy('shooter',4,0);
  const p=projectile(s);advance(s,p);
  assert.ok(p.dead&&s.heroes[0].stun>0);near(s.team.hp,s.team.max-CFG.team.orbDamage);
  near(s.core.hp,s.core.max);near(e.hp,e.maxHp);
});
test('Возвращённая сфера наносит урон реактору и не пробивает его',()=>{
  const s=fixture();s.core.x=0;s.core.z=0;const e=s.addEnemy('shooter',2,0);
  const p=projectile(s);advance(s,p);
  assert.ok(p.dead);near(s.core.hp,s.core.max-CFG.proj.orbCoreDmg);near(e.hp,e.maxHp);
});
test('Непроходимая стена раньше союзника защищает всех за ней',()=>{
  const s=fixture();s.walls=[{x:-1,z:0,hw:.1,hd:1,id:50,broken:false}];place(s.heroes[0],0,0);s.core.x=2;s.core.z=0;
  const p=projectile(s);advance(s,p);
  assert.ok(p.dead&&p.x< -1);near(s.team.hp,s.team.max);near(s.core.hp,s.core.max);
});
test('Враг раньше союзника принимает удар, союзник за ним не повреждается',()=>{
  const s=fixture();const e=s.addEnemy('shooter',0,0);place(s.heroes[0],2,0);
  const p=projectile(s);advance(s,p);
  assert.ok(p.dead);near(e.hp,e.maxHp-CFG.proj.orbDmg);near(s.team.hp,s.team.max);
});
test('Краткая неуязвимость союзника не превращает его в прозрачную цель',()=>{
  const s=fixture();place(s.heroes[0],0,0);s.heroes[0].immunity=1;s.core.x=2;s.core.z=0;
  const p=projectile(s);advance(s,p);
  assert.ok(p.dead);near(s.team.hp,s.team.max);near(s.core.hp,s.core.max);
});
test('Возвращённый снаряд можно поймать до удара по союзнику и увеличить комбо',()=>{
  const s=fixture();place(s.heroes[0],0,0,-1,0);s.heroes[0].active=true;
  const p=projectile(s,'orb',{x:-2,vx:8,combo:1});advance(s,p,30);
  assert.ok(p.dead&&s.heroes[1].slot);near(s.heroes[1].slot.combo,2);near(s.team.hp,s.team.max);
});
test('Портал не ловит дружественный выстрел в спину',()=>{
  const s=fixture();place(s.heroes[0],0,0,1,0);s.heroes[0].active=true;
  const p=projectile(s,'orb',{x:-2,vx:8});advance(s,p,30);
  assert.ok(p.dead&&!s.heroes[1].slot&&s.heroes[0].stun>0);near(s.team.hp,s.team.max-CFG.team.orbDamage);
});

for(const kind of ['orb','bomb','barrel']){
  test(`Выпуск ${kind}: собственный корпус можно покинуть без самопопадания`,()=>{
    const s=fixture(),h=s.heroes[0];place(h,0,0);
    const p=launch(s,h,kind);advance(s,p,12);
    assert.ok(!p.dead&&p.x>CFG.hero.radius+p.radius);near(s.team.hp,s.team.max);assert.equal(h.stun,0);
  });
  test(`Выпуск ${kind}: союзник вплотную спереди не пропускается`,()=>{
    const s=fixture();place(s.heroes[0],0,0);place(s.heroes[1],CFG.hero.radius*2+.02,0,-1,0);
    const p=launch(s,s.heroes[0],kind);advance(s,p,20);
    assert.ok(p.dead&&s.team.hp<s.team.max&&s.heroes[1].stun>0);
    if(kind==='barrel')assert.ok(s.barrel&&!s.barrel.inSlot,'Контейнер должен остаться физическим объектом');
  });
}

test('После выхода из корпуса и окончания selfLock снаряд способен ударить выпустившего',()=>{
  const s=fixture(),h=s.heroes[0];place(h,0,0);const p=launch(s,h);advance(s,p,6);
  assert.ok(!p.dead&&p.x>CFG.hero.radius+p.radius&&s.time<p.lockUntil);
  s.time=p.lockUntil+.01;
  place(h,p.x+.7,0);advance(s,p,3);
  assert.ok(p.dead&&h.stun>0);near(s.team.hp,s.team.max-CFG.team.orbDamage);
});
test('Стена вплотную к порталу останавливает снаряд внутри коридора выпуска',()=>{
  const s=fixture(),h=s.heroes[0];place(h,0,0);
  s.walls=[{x:.56,z:0,hw:.1,hd:1,id:51,broken:false}];
  const p=launch(s,h);advance(s,p,8);
  assert.ok(p.dead&&p.x<=.56-.1-CFG.proj.orbR+1e-8);near(s.team.hp,s.team.max);
});
test('Бомба, выпущенная в соседнюю стену, взрывается и повреждает своего отправителя',()=>{
  const s=fixture(),h=s.heroes[0];place(h,0,0);s.walls=[{x:.56,z:0,hw:.1,hd:1,id:52,broken:false}];
  const p=launch(s,h,'bomb');advance(s,p,12);
  assert.ok(p.dead&&h.stun>0&&s.events.some(e=>e.t==='explosion'));near(s.team.hp,s.team.max-CFG.team.bombDamage);
});
test('Дружественный взрыв повреждает врага, реактор и обоих роботов; общие HP списываются один раз',()=>{
  const s=fixture();place(s.heroes[0],-.7,0);place(s.heroes[1],.7,0);s.core.x=0;s.core.z=1.5;
  const e=s.addEnemy('shooter',0,-1);s.explode(0,0,'friendly',CFG.proj.bombDmg);
  assert.ok(e.hp<e.maxHp&&s.heroes.every(h=>h.stun>0));near(s.team.hp,s.team.max-CFG.team.bombDamage);
  near(s.core.hp,s.core.max-CFG.proj.bombCoreDmg);
});
test('Стена закрывает союзника и реактор от дружественного взрыва',()=>{
  const s=fixture();s.walls=[{x:0,z:0,hw:.1,hd:3,id:53,broken:false}];place(s.heroes[0],-1,0);place(s.heroes[1],1,0);
  s.core.x=1.2;s.core.z=1;s.explode(-.7,0,'friendly',CFG.proj.bombDmg);
  assert.ok(s.heroes[0].stun>0);assert.equal(s.heroes[1].stun,0);near(s.core.hp,s.core.max);
});
test('Контейнер повреждает союзника, останавливается и остаётся перед его корпусом',()=>{
  const s=fixture();place(s.heroes[0],0,0);const e=s.addEnemy('shooter',2,0);s.barrel={inSlot:true};
  const p=projectile(s,'barrel');advance(s,p);
  assert.ok(p.dead&&s.team.hp<s.team.max&&s.barrel&&!s.barrel.inSlot);near(e.hp,e.maxHp);
  assert.ok(s.barrel.x<=-CFG.hero.radius-CFG.barrel.radius+1e-8);near(len(s.barrel.vx,s.barrel.vz),0);
});
test('Контейнер повреждает реактор, останавливается и остаётся в мире',()=>{
  const s=fixture();s.core.x=0;s.core.z=0;s.barrel={inSlot:true};const p=projectile(s,'barrel');advance(s,p);
  assert.ok(p.dead&&s.core.hp<s.core.max&&s.barrel&&!s.barrel.inSlot);
  assert.ok(s.barrel.x<=-s.core.radius-CFG.barrel.radius+1e-8);
});
test('Пробивной контейнер бьёт врага до союзника, но не врага за союзником',()=>{
  const s=fixture();const a=s.addEnemy('shooter',-1,0),b=s.addEnemy('shooter',3,0);place(s.heroes[0],1,0);s.barrel={inSlot:true};
  const p=projectile(s,'barrel',{x:-4,vx:480});advance(s,p);
  assert.ok(a.hp<a.maxHp&&s.team.hp<s.team.max&&p.dead);near(b.hp,b.maxHp);
});
test('Закрытый щит останавливает контейнер и защищает союзника за щитом',()=>{
  const s=fixture();const e=s.addEnemy('shield',0,0);e.dx=-1;e.dz=0;e.open=false;
  place(s.heroes[0],2,0);s.barrel={inSlot:true};const p=projectile(s,'barrel');advance(s,p);
  assert.ok(p.dead&&!s.barrel.inSlot);near(e.hp,e.maxHp);near(s.team.hp,s.team.max);
});
test('После пролома разрушаемой стены контейнер проверяет следующую стену в том же шаге',()=>{
  const s=fixture();s.walls=[{x:0,z:0,hw:.1,hd:1,id:54,breakable:true,broken:false},{x:1.7,z:0,hw:.1,hd:1,id:55,broken:false}];
  s.barrel={inSlot:true};const p=projectile(s,'barrel',{x:-2,vx:300});advance(s,p);
  assert.ok(s.walls[0].broken&&p.dead&&!s.barrel.inSlot);assert.ok(s.barrel.x<=1.7-.1-CFG.barrel.radius+1e-8);
});
test('После пролома разрушаемой стены контейнер не перепрыгивает союзника в том же шаге',()=>{
  const s=fixture();s.walls=[{x:0,z:0,hw:.1,hd:1,id:56,breakable:true,broken:false}];place(s.heroes[0],1.7,0);
  s.barrel={inSlot:true};const p=projectile(s,'barrel',{x:-2,vx:300});advance(s,p);
  assert.ok(s.walls[0].broken&&p.dead&&s.team.hp<s.team.max&&!s.barrel.inSlot);
});
test('Автоприцел отсутствует: враг внутри прежнего конуса не меняет направление выпуска',()=>{
  const s=fixture(),h=s.heroes[0];place(h,0,0);s.addEnemy('shooter',5,.5);
  const p=launch(s,h);near(p.vz,0);assert.ok(p.vx>0);advance(s,p,10);near(p.z,0);
});
test('Ручное направление нормализуется, скорость не зависит от длины вектора',()=>{
  const s=fixture(),h=s.heroes[0];place(h,0,0,3,4);const p=launch(s,h);
  near(len(p.vx,p.vz),CFG.proj.returnSpeed);const d=norm(p.vx,p.vz);near(d.x,.6);near(d.z,.8);
});
test('Получатель может сменить направление за время передачи; используется финальный взгляд',()=>{
  const s=fixture(),catcher=s.heroes[0],receiver=s.heroes[1];place(catcher,-4,0);place(receiver,0,0);
  const original=projectile(s,'orb',{faction:'hostile',x:-3,vx:-8});s.doCatch(catcher,original);
  place(receiver,0,0,0,-1);s.release(receiver);const p=s.projectiles.at(-1);near(p.vx,0);assert.ok(p.vz<0);
});
test('Два повторных перехвата сохраняют заряд и урон, комбо растёт по передачам',()=>{
  const s=fixture();place(s.heroes[0],-3,0,1,0);place(s.heroes[1],3,0,-1,0);
  s.heroes[0].active=true;s.heroes[1].active=true;
  const p=projectile(s,'orb',{x:-1.6,vx:-8,baseDamage:27});advance(s,p,12);
  assert.ok(s.heroes[1].slot);near(s.heroes[1].slot.combo,1);s.release(s.heroes[1]);
  const q=s.projectiles.at(-1);advance(s,q,40);
  assert.ok(q.dead&&s.heroes[1].slot);near(s.heroes[1].slot.combo,2);near(s.heroes[1].slot.baseDamage,27);
  near(s.team.hp,s.team.max);near(s.stats.catches,2);
});
for(const target of ['hero','core'])test(`Урон аварийной сферы сохраняется после передачи: ${target}`,()=>{
  const s=fixture(),catcher=s.heroes[0],receiver=s.heroes[1];place(receiver,0,0);
  const source=projectile(s,'orb',{faction:'neutral',x:-3,vx:5,baseDamage:CFG.proj.neutralDmg});s.doCatch(catcher,source);
  if(target==='hero')place(catcher,2,0);else{s.core.x=2;s.core.z=0;}
  s.release(receiver);const p=s.projectiles.at(-1);advance(s,p,20);
  assert.ok(p.dead);
  if(target==='hero')near(s.team.hp,s.team.max-CFG.proj.neutralTeamDmg);
  else near(s.core.hp,s.core.max-CFG.proj.neutralCoreDmg);
});
test('Комбо повышает и риск: усиленный возвращённый снаряд сильнее ранит союзника',()=>{
  const s=fixture();place(s.heroes[0],0,0);const p=projectile(s,'orb',{combo:2});advance(s,p);
  near(s.team.hp,s.team.max-CFG.team.orbDamage*(1+CFG.combo.per*2));
});

for(const obstacle of ['hero','core','enemy','wall'])test(`Выход контейнера не задевает объект позади портала: ${obstacle}`,()=>{
  const s=fixture(),h=s.heroes[0];place(h,0,0);
  let e=null;
  if(obstacle==='hero')place(s.heroes[1],-CFG.hero.radius*2,0);
  if(obstacle==='core'){s.core.x=-CFG.hero.radius-s.core.radius;s.core.z=0;}
  if(obstacle==='enemy')e=s.addEnemy('shooter',-CFG.hero.radius-CFG.enemy.shooter.radius,0);
  if(obstacle==='wall')s.walls=[{x:-CFG.hero.radius-.1,z:0,hw:.1,hd:2}];
  h.slot={kind:'barrel',baseDamage:40,combo:0};assert.equal(s.releaseTrace(h).risk,null);
  const p=launch(s,h,'barrel');advance(s,p,15);
  assert.ok(!p.dead&&p.x>1);near(s.team.hp,s.team.max);near(s.core.hp,s.core.max);if(e)near(e.hp,e.maxHp);
});

let failures=0;
for(const {name,fn} of cases){
  try{fn();console.log(`PASS ${name}`);}
  catch(error){failures++;console.error(`FAIL ${name}\n  ${error.message}`);}
}
console.log(`\nCombat: ${cases.length-failures}/${cases.length} passed`);
if(failures)process.exitCode=1;
