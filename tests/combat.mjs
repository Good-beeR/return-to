import assert from 'node:assert/strict';
import { CFG } from '../src/config.js';
import { Simulation } from './support/combat-simulation.mjs';
import { len, norm } from '../src/math.js';

// Integration tests of release/catch/collision behaviour. Enemies and heroes
// stay still here so an unrelated AI decision cannot hide a collision error.
const dt=CFG.dt;
function checkDamage(s,atlas=0,vector=0){
  const [a,b]=s.heroes;
  near(a.hp,a.maxHp-atlas,'Atlas HP');near(b.hp,b.maxHp-vector,'Vector HP');
}
const cases=[];
const test=(name,fn)=>cases.push({name,fn});
const near=(a,b,message)=>assert.ok(Math.abs(a-b)<1e-8,message??`${a} != ${b}`);
function place(h,x,z,dx=1,dz=0){Object.assign(h,{x,z,px:x,pz:z,dx,dz,pdx:dx,pdz:dz});}
function fixture(options={}){
  const s=new Simulation(191,options);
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
  assert.ok(p.dead&&s.heroes[0].stun>0);checkDamage(s,CFG.team.orbDamage);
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
  assert.ok(p.dead&&p.x< -1);checkDamage(s);near(s.core.hp,s.core.max);
});
test('Враг раньше союзника принимает удар, союзник за ним не повреждается',()=>{
  const s=fixture();const e=s.addEnemy('shooter',0,0);place(s.heroes[0],2,0);
  const p=projectile(s);advance(s,p);
  assert.ok(p.dead);near(e.hp,e.maxHp-CFG.proj.orbDmg);checkDamage(s);
});
test('Краткая неуязвимость союзника не превращает его в прозрачную цель',()=>{
  const s=fixture();place(s.heroes[0],0,0);s.heroes[0].immunity=1;s.core.x=2;s.core.z=0;
  const p=projectile(s);advance(s,p);
  assert.ok(p.dead);checkDamage(s);near(s.core.hp,s.core.max);
});
test('Возвращённый снаряд можно поймать до удара по союзнику и увеличить комбо',()=>{
  const s=fixture();place(s.heroes[0],0,0,-1,0);s.heroes[0].active=true;
  const p=projectile(s,'orb',{x:-2,vx:8,combo:1});advance(s,p,30);
  assert.ok(p.dead&&s.heroes[1].slot);near(s.heroes[1].slot.combo,2);checkDamage(s);
});
test('Портал не ловит дружественный выстрел в спину',()=>{
  const s=fixture();place(s.heroes[0],0,0,1,0);s.heroes[0].active=true;
  const p=projectile(s,'orb',{x:-2,vx:8});advance(s,p,30);
  assert.ok(p.dead&&!s.heroes[1].slot&&s.heroes[0].stun>0);checkDamage(s,CFG.team.orbDamage);
});

for(const kind of ['orb','bomb','barrel']){
  test(`Выпуск ${kind}: собственный корпус можно покинуть без самопопадания`,()=>{
    const s=fixture(),h=s.heroes[0];place(h,0,0);
    const p=launch(s,h,kind);advance(s,p,12);
    assert.ok(!p.dead&&p.x>CFG.hero.radius+p.radius);checkDamage(s);assert.equal(h.stun,0);
  });
  test(`Выпуск ${kind}: союзник вплотную спереди не пропускается`,()=>{
    const s=fixture();place(s.heroes[0],0,0);place(s.heroes[1],CFG.hero.radius*2+.02,0,-1,0);
    const p=launch(s,s.heroes[0],kind);advance(s,p,20);
    assert.ok(p.dead&&s.heroes[1].hp<s.heroes[1].maxHp&&s.heroes[1].stun>0);
    if(kind==='barrel')assert.ok(s.barrel&&!s.barrel.inSlot,'Контейнер должен остаться физическим объектом');
  });
}

test('После выхода из корпуса и окончания selfLock снаряд способен ударить выпустившего',()=>{
  const s=fixture(),h=s.heroes[0];place(h,0,0);const p=launch(s,h);advance(s,p,6);
  assert.ok(!p.dead&&p.x>CFG.hero.radius+p.radius&&s.time<p.lockUntil);
  s.time=p.lockUntil+.01;
  place(h,p.x+.7,0);advance(s,p,3);
  assert.ok(p.dead&&h.stun>0);checkDamage(s,CFG.team.orbDamage);
});
test('Стена вплотную к порталу останавливает снаряд внутри коридора выпуска',()=>{
  const s=fixture(),h=s.heroes[0];place(h,0,0);
  s.walls=[{x:.56,z:0,hw:.1,hd:1,id:51,broken:false}];
  const p=launch(s,h);advance(s,p,8);
  assert.ok(p.dead&&p.x<=.56-.1-CFG.proj.orbR+1e-8);checkDamage(s);
});
test('Бомба, выпущенная в соседнюю стену, взрывается и повреждает своего отправителя',()=>{
  const s=fixture(),h=s.heroes[0];place(h,0,0);s.walls=[{x:.56,z:0,hw:.1,hd:1,id:52,broken:false}];
  const p=launch(s,h,'bomb');advance(s,p,12);
  assert.ok(p.dead&&h.stun>0&&s.events.some(e=>e.t==='explosion'));checkDamage(s,CFG.team.bombDamage);
});
test('Дружественный взрыв повреждает врага, реактор и обоих роботов по отдельности',()=>{
  const s=fixture();place(s.heroes[0],-.7,0);place(s.heroes[1],.7,0);s.core.x=0;s.core.z=1.5;
  const e=s.addEnemy('shooter',0,-1);s.explode(0,0,'friendly',CFG.proj.bombDmg);
  assert.ok(e.hp<e.maxHp&&s.heroes.every(h=>h.stun>0));checkDamage(s,CFG.team.bombDamage,CFG.team.bombDamage);
  near(s.stats.teamDamage,2*CFG.team.bombDamage);near(s.stats.returnedTeamDamage,2*CFG.team.bombDamage);
  near(s.core.hp,s.core.max-CFG.proj.bombCoreDmg);
});
test('Стена закрывает союзника и реактор от дружественного взрыва',()=>{
  const s=fixture();s.walls=[{x:0,z:0,hw:.1,hd:3,id:53,broken:false}];place(s.heroes[0],-1,0);place(s.heroes[1],1,0);
  s.core.x=1.2;s.core.z=1;s.explode(-.7,0,'friendly',CFG.proj.bombDmg);
  assert.ok(s.heroes[0].stun>0);assert.equal(s.heroes[1].stun,0);checkDamage(s,CFG.team.bombDamage);near(s.core.hp,s.core.max);
});
test('Контейнер повреждает союзника, останавливается и остаётся перед его корпусом',()=>{
  const s=fixture();place(s.heroes[0],0,0);const e=s.addEnemy('shooter',2,0);s.barrel={inSlot:true};
  const p=projectile(s,'barrel');advance(s,p);
  assert.ok(p.dead&&s.heroes[0].hp<s.heroes[0].maxHp&&s.barrel&&!s.barrel.inSlot);near(e.hp,e.maxHp);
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
  assert.ok(a.hp<a.maxHp&&s.heroes[0].hp<s.heroes[0].maxHp&&p.dead);near(b.hp,b.maxHp);
});
test('Закрытый щит останавливает контейнер и защищает союзника за щитом',()=>{
  const s=fixture();const e=s.addEnemy('shield',0,0);e.dx=-1;e.dz=0;e.open=false;
  place(s.heroes[0],2,0);s.barrel={inSlot:true};const p=projectile(s,'barrel');advance(s,p);
  assert.ok(p.dead&&!s.barrel.inSlot);near(e.hp,e.maxHp);checkDamage(s);
});
test('После пролома разрушаемой стены контейнер проверяет следующую стену в том же шаге',()=>{
  const s=fixture();s.walls=[{x:0,z:0,hw:.1,hd:1,id:54,breakable:true,broken:false},{x:1.7,z:0,hw:.1,hd:1,id:55,broken:false}];
  s.barrel={inSlot:true};const p=projectile(s,'barrel',{x:-2,vx:300});advance(s,p);
  assert.ok(s.walls[0].broken&&p.dead&&!s.barrel.inSlot);assert.ok(s.barrel.x<=1.7-.1-CFG.barrel.radius+1e-8);
});
test('После пролома разрушаемой стены контейнер не перепрыгивает союзника в том же шаге',()=>{
  const s=fixture();s.walls=[{x:0,z:0,hw:.1,hd:1,id:56,breakable:true,broken:false}];place(s.heroes[0],1.7,0);
  s.barrel={inSlot:true};const p=projectile(s,'barrel',{x:-2,vx:300});advance(s,p);
  assert.ok(s.walls[0].broken&&p.dead&&s.heroes[0].hp<s.heroes[0].maxHp&&!s.barrel.inSlot);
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
  checkDamage(s);near(s.stats.catches,2);
});
for(const target of ['hero','core'])test(`Урон аварийной сферы сохраняется после передачи: ${target}`,()=>{
  const s=fixture(),catcher=s.heroes[0],receiver=s.heroes[1];place(receiver,0,0);
  const source=projectile(s,'orb',{faction:'neutral',x:-3,vx:5,baseDamage:CFG.proj.neutralDmg});s.doCatch(catcher,source);
  if(target==='hero')place(catcher,2,0);else{s.core.x=2;s.core.z=0;}
  s.release(receiver);const p=s.projectiles.at(-1);advance(s,p,20);
  assert.ok(p.dead);
  if(target==='hero')checkDamage(s,CFG.proj.neutralTeamDmg);
  else near(s.core.hp,s.core.max-CFG.proj.neutralCoreDmg);
});
test('Комбо повышает и риск: усиленный возвращённый снаряд сильнее ранит союзника',()=>{
  const s=fixture();place(s.heroes[0],0,0);const p=projectile(s,'orb',{combo:2});advance(s,p);
  checkDamage(s,CFG.team.orbDamage*(1+CFG.combo.per*2));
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
  assert.ok(!p.dead&&p.x>1);checkDamage(s);near(s.core.hp,s.core.max);if(e)near(e.hp,e.maxHp);
});

// Keep an encounter alive without introducing AI or collision interference.
// These run the real hero, stored-shot and projectile steps, including the
// tutorial path that formerly overwrote battery state every fixed step.
function energyFixture(tutorial=false,practice=false){
  const s=fixture({tutorial});
  s.waveIndex=s.getEncounter().waves.length;s.waveT=999;
  s.spawnQueue=[{type:'shooter',x:10,z:-7,t:1e6}];
  if(practice){s.tutorial.stage='practice';s.tutorial.lessonComplete=true;}
  return s;
}
const energyTick=(s,held=[false,false])=>s.step(dt,held.map(catchHeld=>({catch:catchHeld})));

for(const mode of ['combat','lesson','practice'])test(`Обычная батарея и отдельное отпускание после истощения: ${mode}`,()=>{
  const s=energyFixture(mode!=='combat',mode==='practice'),h=s.heroes[0];
  for(let i=0;i<60;i++)energyTick(s,[true,false]);
  near(h.charge,.68);near(s.heroes[1].charge,1);assert(h.active);
  let elapsed=1;
  while(h.active&&elapsed<4){energyTick(s,[true,false]);elapsed+=dt;}
  assert(elapsed>=3.125-1e-8&&elapsed<3.125+dt+1e-8);near(h.charge,0);
  assert(h.cooldown>0&&h.needsRelease);assert.equal(s.stats.overheats,1);
  for(let i=0;i<240;i++)energyTick(s,[true,false]);
  near(h.charge,1);assert(!h.active&&h.needsRelease);assert.equal(h.portalState,'release');
  energyTick(s);energyTick(s,[true,false]);assert(h.active);assert.equal(s.stats.overheats,1);
});

test('Добровольное закрытие ждёт 0.45с и восстанавливает только личную батарею',()=>{
  const s=energyFixture(true),h=s.heroes[0];
  for(let i=0;i<60;i++)energyTick(s,[true,false]);
  for(let i=0;i<12;i++)energyTick(s);
  near(h.charge,.68);assert(!h.active);near(h.cooldown,0);
  for(let i=0;i<60;i++)energyTick(s);
  near(h.charge,1);near(s.heroes[1].charge,1);assert.equal(s.stats.overheats,0);
});

for(const [kind,cost] of [['orb',.16],['bomb',.28],['barrel',.40]]){
  test(`Цена ${kind}: ${Math.round(cost*100)}% во всех режимах и при любой принадлежности`,()=>{
    for(const mode of ['combat','lesson','practice'])for(const faction of ['hostile','friendly','neutral']){
      const s=energyFixture(mode!=='combat',mode==='practice'),h=s.heroes[0];place(h,0,0);
      const p=projectile(s,kind,{x:1.5,z:0,vx:-20,faction});
      energyTick(s,[true,false]);
      assert(p.dead&&s.heroes[1].slot?.kind===kind);near(h.charge,1-.32*dt-cost);near(s.heroes[1].charge,1);
    }
  });
  test(`Поглощение ${kind} не перезаписывает слот и списывает свою цену`,()=>{
    const s=energyFixture(true),h=s.heroes[0],partner=s.heroes[1];place(h,0,0);
    const stored={kind:'orb',baseDamage:27,baseSpeed:8,combo:2};partner.slot=stored;partner.releaseT=99;
    const p=projectile(s,kind,{x:1.5,z:0,vx:-20,faction:'hostile'});
    energyTick(s,[true,false]);
    assert(p.dead);assert.strictEqual(partner.slot,stored);assert.equal(s.stats.absorbed,1);
    near(h.charge,1-.32*dt-cost);near(partner.charge,1);
  });
  test(`Последний ${kind} проходит на остатке, а следующая пуля уже не перехватывается`,()=>{
    const s=energyFixture(true),h=s.heroes[0];place(h,0,0);
    Object.assign(h,{charge:.01,active:true,portalState:'active'});
    const first=projectile(s,kind,{x:1.5,z:0,vx:-20,faction:'hostile'});
    const second=projectile(s,'orb',{x:1.5,z:0,vx:-20,faction:'hostile'});
    energyTick(s,[true,false]);
    assert(first.dead&&!second.dead);assert.equal(s.heroes[1].slot?.kind,kind);assert.equal(s.stats.catches,1);
    near(h.charge,0);assert(!h.active&&h.cooldown>0&&h.needsRelease);
  });
}

test('Полученный снаряд ждёт нового нажатия и выпускается с пустой батареей во время cooldown',()=>{
  const s=energyFixture(true),h=s.heroes[1];
  Object.assign(h,{charge:0,cooldown:2.5,needsRelease:true,actionHeld:true,slot:{kind:'orb',baseDamage:25,baseSpeed:8,combo:0},releaseT:3,chargeReadyT:.12});
  for(let i=0;i<10;i++)energyTick(s,[false,true]);
  assert(h.slot);assert.equal(s.stats.manualReleases,0);assert(h.cooldown>0);
  energyTick(s);
  h.charge=0; // A ready payload is independent of even a fully empty battery.
  energyTick(s,[false,true]);
  assert.equal(h.slot,null);assert.equal(s.stats.manualReleases,1);assert(h.cooldown>0&&!h.active);
  assert(s.projectiles.some(p=>p.faction==='friendly'&&p.lastOwner===h.id));
});

test('Обычная батарея не отменяет отдельную страховку урока от дружественного урона',()=>{
  const s=energyFixture(true),h=s.heroes[0];
  assert.equal(s.stunHero(h,h.x-1,h.z,1,8,'friendly'),false);
  s.damageHero(h,8,'friendly');s.damageCore(8,s.core.x,s.core.z,'friendly');
  checkDamage(s);near(s.core.hp,s.core.max);near(h.stun,0);
  energyTick(s,[true,false]);assert(h.charge<1,'страховка от урона не пополняет батарею');
});

let failures=0;
for(const {name,fn} of cases){
  try{fn();console.log(`PASS ${name}`);}
  catch(error){failures++;console.error(`FAIL ${name}\n  ${error.message}`);}
}
console.log(`\nCombat: ${cases.length-failures}/${cases.length} passed`);
if(failures)process.exitCode=1;
