// End-to-end control and preview checks: commands change orientation, then the
// real projectile sweep must agree with the static risk shown by the preview.
import assert from 'node:assert/strict';
import { Simulation } from './support/combat-simulation.mjs';
import { Input } from '../src/input.js';
import { CFG } from '../src/config.js';
import { shotAssist, resolvedAimDirection } from '../src/aim.js';

let pass=0,total=0;
function test(name,fn){total++;try{fn();pass++;console.log(`PASS AIM${total} ${name}`);}catch(e){console.error(`FAIL AIM${total} ${name}: ${e.message}`);}}
const idle={mx:0,mz:0,turn:0,catch:false,aim:null};
function fixture(kind='orb'){
  const s=new Simulation(71);s.enemies=[];s.spawnQueue=[];s.walls=[];s.projectiles=[];s.barrel=null;s.core.x=10;s.core.z=7;
  const [h,ally]=s.heroes;Object.assign(h,{x:0,z:0,px:0,pz:0,dx:1,dz:0,vx:0,vz:0});
  Object.assign(ally,{x:10,z:-7,px:10,pz:-7});
  h.slot={kind,baseDamage:kind==='bomb'?30:kind==='barrel'?40:25,baseSpeed:7,combo:0,fuse:5};
  return {s,h,ally};
}
function flight(s,h,seconds=3){s.release(h);const p=s.projectiles.at(-1);assert(p);for(let i=0;i<seconds/CFG.dt&&!p.dead;i++){s.time+=CFG.dt;s.updateProjectile(p,CFG.dt);}return p;}

test('Q/E и запятая/точка независимо поворачивают обоих роботов непрерывно',()=>{
  const input=Object.create(Input.prototype);input.keys=new Set();input.gpPrev=[{},{}];
  input.pendingActions=[false,false];
  for(const [code,id,sign] of [['KeyQ',0,-1],['KeyE',0,1],['Comma',1,-1],['Period',1,1]]){
    const {s}=fixture(),h=s.heroes[id];Object.assign(h,{x:0,z:0,dx:1,dz:0});
    Object.assign(s.heroes[1-id],{x:8,z:-6});input.keys=new Set([code]);
    for(let i=0;i<15;i++){
      const cmds=input.commands([]);assert.equal(cmds[id].turn,sign);assert.equal(cmds[1-id].turn,0);
      s.updateHero(h,cmds[id],CFG.dt);
    }
    assert.equal(h.x,0);assert.equal(h.z,0);assert.equal(Math.sign(h.dz),sign);assert(h.manualAim);
    input.keys.clear();assert.equal(input.commands([])[id].turn,0);
  }
});
test('Отпускание клавиши и нулевой стик сохраняют выставленное направление',()=>{
  const {s,h}=fixture();for(let i=0;i<13;i++)s.updateHero(h,{...idle,turn:-1},CFG.dt);
  const dx=h.dx,dz=h.dz;
  for(let i=0;i<40;i++)s.updateHero(h,i%2?{...idle,aim:{x:0,z:0}}:idle,CFG.dt);
  assert.equal(h.dx,dx);assert.equal(h.dz,dz);assert.equal(h.x,0);assert.equal(h.z,0);assert(!h.manualAim);
});
test('Ручной доворот совмещается с движением без подмены направлением шага',()=>{
  const {s,h}=fixture();h.slot=null;
  for(let i=0;i<18;i++)s.updateHero(h,{...idle,mz:1,turn:-1},CFG.dt);
  assert(h.z>1&&h.x===0);assert(h.dx>.5&&h.dz<-.5);
  // Direct right-stick aiming takes precedence if both input forms are present.
  s.updateHero(h,{...idle,mz:1,turn:1,aim:{x:-2,z:0}},CFG.dt);assert.equal(h.dx,-1);assert.equal(h.dz,0);
});
test('Оглушение блокирует и ручной поворот, и прицел стиком',()=>{
  const {s,h}=fixture();h.stun=.4;h.vx=h.vz=0;
  for(let i=0;i<12;i++)s.updateHero(h,{...idle,mx:1,turn:1,aim:{x:0,z:-1}},CFG.dt);
  assert.equal(h.dx,1);assert.equal(h.dz,0);assert.equal(h.x,0);assert.equal(h.z,0);assert(h.stun>0);
});
test('Первый реальный объект закрывает союзника или реактор в подсказке и полёте',()=>{
  for(const target of ['hero','core']){
    const {s,h,ally}=fixture();const body=target==='hero'?ally:s.core;body.x=4;body.z=0;
    s.walls=[{x:2,z:0,hw:.15,hd:1}];const trace=s.releaseTrace(h);
    assert.equal(trace.kind,'wall');assert.equal(trace.risk,null);flight(s,h);assert(s.heroes.every(hero=>hero.hp===hero.maxHp));assert.equal(s.core.hp,100);
  }
  const {s,h}=fixture();s.core.x=5;s.core.z=0;const e=s.addEnemy('shooter',2,0);
  const trace=s.releaseTrace(h);assert.equal(trace.kind,'enemy');assert.equal(trace.risk,null);
  flight(s,h);assert(e.hp<e.maxHp);assert.equal(s.core.hp,100);
});
test('Бомба в близкую стену предупреждает о взрыве и действительно ранит выпускающего',()=>{
  const {s,h}=fixture('bomb');s.walls=[{x:1.2,z:0,hw:.1,hd:2}];
  const trace=s.releaseTrace(h);assert.equal(trace.kind,'wall');assert.equal(trace.risk,'blast');
  flight(s,h);assert.equal(h.hp,h.maxHp-CFG.team.bombDamage);assert.equal(s.heroes[1].hp,s.heroes[1].maxHp);assert(h.stun>0);
});
test('Подсказка контейнера видит реактор за разрушаемой перегородкой и обычным врагом',()=>{
  const {s,h}=fixture('barrel');s.core.x=5;s.core.z=0;s.walls=[{x:2,z:0,hw:.1,hd:1,breakable:true}];
  const e=s.addEnemy('shooter',3.3,0);const trace=s.releaseTrace(h);
  assert.equal(trace.kind,'core');assert.equal(trace.risk,'core');
  flight(s,h);assert(s.walls[0].broken);assert(e.hp<e.maxHp);assert.equal(s.core.hp,100-CFG.proj.barrelCoreDmg);
});
test('Подсказка бомбы учитывает оставшийся запал и союзника сбоку от точки взрыва',()=>{
  const {s,h,ally}=fixture('bomb');h.slot.fuse=.1;ally.x=5.5;ally.z=2;
  const trace=s.releaseTrace(h);assert.equal(trace.risk,'blast');assert(trace.length<6);
  flight(s,h);assert.equal(ally.hp,ally.maxHp-CFG.team.bombDamage);assert.equal(h.hp,h.maxHp);assert(ally.stun>0);
});
test('Start геймпада опрашивается в паузе, не повторяется при удержании и не меняет фазу внутри commands',()=>{
  const oldNav=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const pad=()=>({connected:true,axes:[0,0,0,0],buttons:Array.from({length:10},()=>({pressed:false,value:0}))});
  const pads=[pad(),pad()];
  Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>pads},configurable:true});
  try{
    const input=Object.create(Input.prototype);input.keys=new Set();input.pressed=new Set();input.gpPrev=[{},{}];
    let phase='playing',transitions=0;input.onPadStart=()=>{phase=phase==='playing'?'paused':'playing';transitions++;input.clear();};
    pads[0].buttons[9].pressed=true;input.commands();assert.equal(transitions,0);
    input.pollGamepads();assert.equal(phase,'paused');assert.equal(transitions,1);
    input.pollGamepads();assert.equal(transitions,1);
    pads[0].buttons[9].pressed=false;input.pollGamepads();
    pads[0].buttons[9].pressed=pads[1].buttons[9].pressed=true;input.pollGamepads();
    assert.equal(phase,'playing');assert.equal(transitions,2);
  }finally{if(oldNav)Object.defineProperty(globalThis,'navigator',oldNav);else delete globalThis.navigator;}
});

const aimNear=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-8,actual+' != '+expected);
const aimRadians=degrees=>degrees*Math.PI/180;
function aimEnemy(s,degrees=6,distance=6){
  return s.addEnemy('shooter',Math.cos(aimRadians(degrees))*distance,Math.sin(aimRadians(degrees))*distance);
}

test('С зарядом обычное движение поворачивает прицел вместо неявного лока',()=>{
  const {s,h}=fixture();aimEnemy(s);
  for(let i=0;i<40;i++)s.updateHero(h,{...idle,mz:1},CFG.dt);
  assert(h.z>1);aimNear(h.dx,0);aimNear(h.dz,1);
  assert(!('aimTargetId' in h));assert(!('freeAim' in h));
});
test('Открытое пустое поле поворачивается по движению с тем же управлением, что и заряд',()=>{
  const {s,h}=fixture();h.slot=null;
  for(let i=0;i<40;i++)s.updateHero(h,{...idle,mz:1,catch:true},CFG.dt);
  assert(h.active&&h.z>.5);aimNear(h.dx,0);aimNear(h.dz,1);
});
test('Без заряда и при закрытом поле направление следует за ходьбой',()=>{
  const {s,h}=fixture();h.slot=null;
  for(let i=0;i<40;i++)s.updateHero(h,{...idle,mz:1},CFG.dt);
  assert(!h.active&&h.z>1);aimNear(h.dx,0);aimNear(h.dz,1);
});
test('Статичная цель при почти точном ручном выстреле получает не более трёх градусов помощи',()=>{
  const {s,h}=fixture();const enemy=aimEnemy(s);
  const assisted=shotAssist(s,h);
  assert(assisted.assisted);assert(assisted.angle>0&&assisted.angle<aimRadians(.2));
  assert(Math.abs(assisted.angle)<=CFG.hero.aimAssistMax);
  aimNear(h.dx,1);aimNear(h.dz,0);
  const preview=s.releaseTrace(h);assert(preview.assisted);assert.equal(preview.kind,'enemy');
  const p=flight(s,h);
  aimNear(p.vx/Math.hypot(p.vx,p.vz),assisted.dx);aimNear(p.vz/Math.hypot(p.vx,p.vz),assisted.dz);
  assert(enemy.hp<enemy.maxHp);
});
test('В последних двух градусах сектора коррекция плавно уменьшается',()=>{
  for(const [degrees,distance,expected] of [[6,9,1.5],[7,9,.75],[7.5,9,.375]]){
    const {s,h}=fixture();aimEnemy(s,degrees,distance);
    const result=shotAssist(s,h);assert(result.assisted);aimNear(result.angle,aimRadians(expected));
  }
});
test('За пределами восьми градусов или десяти метров коррекции нет',()=>{
  for(const [degrees,distance] of [[8,5],[8.2,5],[180,4],[6,10.1]]){
    const {s,h}=fixture();aimEnemy(s,degrees,distance);
    const result=shotAssist(s,h);assert(!result.assisted);aimNear(result.dx,1);aimNear(result.dz,0);
  }
});
test('Мягкая помощь применима только к заряженной сфере',()=>{
  for(const kind of ['empty','bomb','barrel']){
    const {s,h}=fixture(kind==='empty'?'orb':kind);if(kind==='empty')h.slot=null;
    aimEnemy(s);const result=shotAssist(s,h);
    assert(!result.assisted);aimNear(result.angle,0);aimNear(result.dx,1);aimNear(result.dz,0);
  }
});
test('Уже точный ручной выстрел не перенаправляется к более близкому соседу',()=>{
  const {s,h}=fixture();aimEnemy(s,6,6);const exact=s.addEnemy('shooter',9,0);
  const result=shotAssist(s,h);assert(!result.assisted);aimNear(result.dz,0);
  const p=flight(s,h);aimNear(p.vz,0);assert(exact.hp<exact.maxHp);
});
test('Ранее встреченные стена, напарник или реактор сохраняют намеренную ручную линию',()=>{
  for(const obstacle of ['wall','hero','core']){
    const {s,h,ally}=fixture();aimEnemy(s);
    if(obstacle==='wall')s.walls=[{id:901,x:3,z:-.14,hw:.1,hd:.01,broken:false}];
    if(obstacle==='hero'){ally.x=3;ally.z=-.5;}
    if(obstacle==='core'){s.core.x=3;s.core.z=-.95;}
    const result=shotAssist(s,h);assert(!result.assisted,obstacle);aimNear(result.dx,1);aimNear(result.dz,0);
    assert.equal(s.releaseTrace(h).kind,obstacle);
  }
});
test('Коррекция не уведёт от встречного снаряда, в который попадает ручная линия',()=>{
  const {s,h}=fixture();aimEnemy(s);
  const incoming=s.addProjectile({kind:'orb',faction:'hostile',x:3,z:0,vx:-8.2,vz:0,baseDamage:25});
  const result=shotAssist(s,h);assert(!result.assisted);aimNear(result.dz,0);
  assert.equal(s.releaseTrace(h).kind,'clash');
  s.release(h);for(let i=0;i<30;i++)s.updateProjectiles(CFG.dt);
  assert(incoming.dead);assert.equal(s.events.filter(e=>e.t==='projectileClash').length,1);
});
test('Скорректированная линия не может пройти через стену, напарника или реактор',()=>{
  for(const obstacle of ['wall','hero','core']){
    const {s,h,ally}=fixture();aimEnemy(s);
    if(obstacle==='wall')s.walls=[{id:902,x:3,z:.25,hw:.1,hd:.02,broken:false}];
    if(obstacle==='hero'){ally.x=3;ally.z=.65;}
    if(obstacle==='core'){s.core.x=3;s.core.z=1.15;}
    const result=shotAssist(s,h);assert(!result.assisted,obstacle);aimNear(result.dz,0);
  }
});
test('Ручное упреждение движущейся цели не притягивается обратно к её текущему центру',()=>{
  const {s,h}=fixture();const enemy=aimEnemy(s);enemy.drive.vz=-2;
  const result=shotAssist(s,h);assert(!result.assisted);aimNear(result.dx,1);aimNear(result.dz,0);
  enemy.drive.vz=0;enemy.kx=.8;assert(!shotAssist(s,h).assisted);
  enemy.kx=0;enemy.state='charge';assert(!shotAssist(s,h).assisted);
});
test('Preview и повторные запросы не накапливают доворот и не меняют состояние мира',()=>{
  const {s,h}=fixture();aimEnemy(s);
  const snapshot=()=>JSON.stringify(s,(key,value)=>value instanceof Set?[...value]:value);
  const before=snapshot(),first=resolvedAimDirection(s,h);
  for(let i=0;i<40;i++){assert.deepEqual(resolvedAimDirection(s,h),first);s.releaseTrace(h);}
  assert.equal(snapshot(),before);aimNear(h.dx,1);aimNear(h.dz,0);
  s.release(h);aimNear(h.dx,1);aimNear(h.dz,0);
});
test('После выпуска сфера летит прямо, даже если цель резко смещается',()=>{
  const {s,h}=fixture();const enemy=aimEnemy(s);const preview=s.releaseTrace(h);
  s.release(h);const p=s.projectiles.at(-1),vx=p.vx,vz=p.vz;
  enemy.x=-5;enemy.z=-5;enemy.drive.vx=2;
  for(let i=0;i<10;i++)s.updateProjectile(p,CFG.dt);
  aimNear(p.vx,vx);aimNear(p.vz,vz);aimNear(p.x,vx*10*CFG.dt);aimNear(p.z,vz*10*CFG.dt);
  aimNear(Math.atan2(vz,vx),preview.angle);aimNear(h.dx,1);aimNear(h.dz,0);
});
test('Оба набора клавиш разворачивают полученный заряд даже при ранее удержанной кнопке портала',()=>{
  for(const [id,move,action,sign] of [[0,'KeyW','KeyF',-1],[1,'ArrowDown','ShiftRight',1]]){
    const {s}=fixture();s.waveT=999;
    for(const hero of s.heroes){hero.slot=null;Object.assign(hero,{x:hero.id?4:-4,z:0,dx:1,dz:0});}
    const h=s.heroes[id],partner=s.heroes[1-id];
    const input=Object.create(Input.prototype);
    Object.assign(input,{keys:new Set([action]),pendingActions:[false,false],gpPrev:[{},{}]});
    s.step(CFG.dt,input.commands([]));assert(h.active);
    const p=s.addProjectile({kind:'orb',faction:'hostile',x:partner.x,z:partner.z,vx:0,vz:6,baseDamage:25});
    s.doCatch(partner,p);assert(h.slot);assert(!h.active);
    input.keys.add(move);
    s.step(CFG.dt,input.commands([]));
    assert(h.chargeReadyT>0,'ещё идёт приём заряда');
    assert.equal(Math.sign(h.dz),sign,'направление уже меняется в первый шаг после получения');
    for(let i=0;i<39;i++)s.step(CFG.dt,input.commands([]));
    aimNear(h.dx,0);aimNear(h.dz,sign);assert(h.slot);assert.equal(s.stats.redirects,0);
    input.keys.clear();const dx=h.dx,dz=h.dz;
    s.step(CFG.dt,input.commands([]));aimNear(h.dx,dx);aimNear(h.dz,dz);
  }
});
test('Готовый заряд поворачивается и выпускается в новом направлении в одном шаге независимо от перегрева поля',()=>{
  for(const kind of ['orb','bomb','barrel'])for(const cooldown of [0,2]){
    const {s,h}=fixture(kind);s.waveT=999;h.releaseT=3;h.chargeReadyT=0;
    h.cooldown=cooldown;h.charge=cooldown?0:1;h.active=true;
    s.step(CFG.dt,[{...idle,mz:1,catch:true,catchPressed:true},idle]);
    const release=s.events.find(e=>e.t==='release');assert(release);assert(!h.slot);
    aimNear(Math.atan2(h.dz,h.dx),CFG.hero.turnRate*CFG.dt);
    aimNear(release.dx,h.dx);aimNear(release.dz,h.dz);
    assert.equal(s.stats.manualReleases,1);
  }
});
test('Заряженный ручной поворот имеет приоритет над противоположным движением вплоть до выпуска',()=>{
  const {s,h}=fixture();s.waveT=999;h.releaseT=3;h.chargeReadyT=.08;
  s.step(CFG.dt,[{...idle,mz:-1,turn:1,catchPressed:true},idle]);
  assert(h.slot&&h.pendingRelease);assert(h.dz>0);
  for(let i=0;i<4;i++)s.step(CFG.dt,[{...idle,mz:-1,turn:1},idle]);
  const release=s.events.find(e=>e.t==='release');assert(release);assert(!h.slot);
  aimNear(Math.atan2(h.dz,h.dx),5*CFG.hero.turnRate*CFG.dt);
  aimNear(release.dx,h.dx);aimNear(release.dz,h.dz);
});
test('После оглушения движение и выпуск разблокируются вместе без дополнительного лока направления',()=>{
  const {s,h}=fixture();s.waveT=999;h.releaseT=3;h.chargeReadyT=0;h.stun=CFG.dt;
  s.step(CFG.dt,[{...idle,mz:1,catchPressed:true},idle]);
  assert(h.slot);aimNear(h.dx,1);aimNear(h.dz,0);assert.equal(s.stats.manualReleases,0);
  s.step(CFG.dt,[{...idle,mz:1,catchPressed:true},idle]);
  assert(!h.slot);assert(h.dz>0);assert.equal(s.stats.manualReleases,1);
  const release=s.events.find(e=>e.t==='release');aimNear(release.dx,h.dx);aimNear(release.dz,h.dz);
});
console.log(`\n${pass}/${total} manual aim / preview checks passed`);if(pass!==total)process.exitCode=1;
