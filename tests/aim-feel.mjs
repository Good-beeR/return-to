import assert from 'node:assert/strict';
import { Input } from '../src/input.js';
import { Simulation } from './support/combat-simulation.mjs';
import { CFG } from '../src/config.js';
import { shotAssist } from '../src/aim.js';

let passed=0,total=0;
function test(name,run){
  total++;try{run();passed++;console.log('PASS AIM FEEL '+total+' '+name);}
  catch(error){console.error('FAIL AIM FEEL '+total+' '+name+': '+error.stack);}
}
const radians=degrees=>degrees*Math.PI/180;
const degrees=angle=>angle*180/Math.PI;
const angle=h=>Math.atan2(h.dz,h.dx);
const delta=(before,after)=>Math.atan2(Math.sin(after-before),Math.cos(after-before));
const near=(a,b,tolerance=1e-8)=>assert(Math.abs(a-b)<tolerance,`${a} differs from ${b}`);

class Events{
  constructor(){this.listeners=new Map();this.hidden=false;}
  addEventListener(type,callback){
    if(!this.listeners.has(type))this.listeners.set(type,[]);
    this.listeners.get(type).push(callback);
  }
  emit(type,code){for(const callback of this.listeners.get(type)??[])callback({code,repeat:false,preventDefault(){}});}
}
function withKeyboard(run){
  const saved=['window','document','navigator'].map(name=>[name,Object.getOwnPropertyDescriptor(globalThis,name)]);
  const window=new Events(),document=new Events();
  Object.defineProperties(globalThis,{
    window:{value:window,configurable:true},document:{value:document,configurable:true},
    navigator:{value:{getGamepads:()=>[]},configurable:true}
  });
  try{
    const input=new Input();input.active=true;
    return run({input,down:code=>window.emit('keydown',code),up:code=>window.emit('keyup',code)});
  }finally{
    for(const [name,descriptor] of saved){if(descriptor)Object.defineProperty(globalThis,name,descriptor);else delete globalThis[name];}
  }
}
const controls=[
  {action:'KeyF',positiveMove:'KeyS',negativeMove:'KeyW',positiveTurn:'KeyE',negativeTurn:'KeyQ'},
  {action:'ShiftRight',positiveMove:'ArrowDown',negativeMove:'ArrowUp',positiveTurn:'Period',negativeTurn:'Comma'}
];
function world(){
  const s=new Simulation(71);s.enemies=[];s.projectiles=[];s.walls=[];s.spawnQueue=[];s.waveT=999;
  Object.assign(s.core,{x:0,z:7});
  for(const h of s.heroes)Object.assign(h,{x:h.id?4:-4,z:0,dx:1,dz:0});
  return s;
}
function receive(s,id){
  const partner=s.heroes[1-id],p=s.addProjectile({kind:'orb',faction:'hostile',x:partner.x,z:partner.z,vx:0,vz:6,baseDamage:25});
  s.doCatch(partner,p);return s.heroes[id];
}
function prepare(s,keyboard,id,state,dt){
  if(state==='active'||state==='loaded')keyboard.down(controls[id].action);
  s.step(dt,keyboard.input.commands([]));
  if(state==='loaded')receive(s,id);
  if(state==='stunned')s.heroes[id].stun=.5;
}
function ticks(s,input,n,dt){for(let i=0;i<n;i++)s.step(dt,input.commands([]));}

test('Одинаковые 100 мс движения и ручного поворота дают одинаковый угол у обоих игроков во всех состояниях',()=>{
  const measured=[];
  for(const hz of [30,60,120])for(const id of [0,1])for(const state of ['empty','active','loaded'])for(const kind of ['Move','Turn'])for(const sign of [-1,1]){
    withKeyboard(keyboard=>{
      const s=world(),h=s.heroes[id],dt=1/hz;prepare(s,keyboard,id,state,dt);
      const key=controls[id][(sign>0?'positive':'negative')+kind];keyboard.down(key);
      ticks(s,keyboard.input,hz/10,dt);
      const actual=angle(h)*sign;
      assert(degrees(actual)>13.5&&degrees(actual)<14,'100 мс должны дать примерно 13.75°, без ускорения при заряде');
      measured.push(actual);
      if(state==='loaded')assert(h.slot,'удержание до получения не выпускает снаряд');
    });
  }
  for(const value of measured)near(value,measured[0]);
});
test('Перехват при удержанных стрелке и портале не меняет скорость, а после выпуска она сохраняется',()=>{
  for(const id of [0,1])withKeyboard(keyboard=>{
    const s=world(),h=s.heroes[id],key=controls[id];prepare(s,keyboard,id,'active',CFG.dt);
    keyboard.down(key.positiveMove);ticks(s,keyboard.input,6,CFG.dt);
    const before=angle(h);receive(s,id);near(angle(h),before);
    ticks(s,keyboard.input,6,CFG.dt);const loaded=angle(h);near(delta(before,loaded),before);
    keyboard.up(key.action);ticks(s,keyboard.input,2,CFG.dt);
    keyboard.down(key.action);ticks(s,keyboard.input,1,CFG.dt);
    const shot=s.events.find(e=>e.t==='release'&&e.hero===id);assert(shot);assert(!h.slot);
    near(shot.dx,h.dx);near(shot.dz,h.dz);
    const released=angle(h);ticks(s,keyboard.input,6,CFG.dt);near(delta(released,angle(h)),before);
  });
});
test('Отпускание ручного поворота при продолжающемся противоположном движении не вызывает ускоренного рывка',()=>{
  for(const id of [0,1])for(const state of ['empty','active','loaded'])withKeyboard(keyboard=>{
    const s=world(),h=s.heroes[id],key=controls[id];prepare(s,keyboard,id,state,CFG.dt);
    keyboard.down(key.negativeMove);keyboard.down(key.positiveTurn);
    const initial=angle(h);ticks(s,keyboard.input,1,CFG.dt);const manual=angle(h);
    keyboard.up(key.positiveTurn);ticks(s,keyboard.input,1,CFG.dt);
    near(delta(initial,manual),-delta(manual,angle(h)));
    assert(Math.abs(degrees(delta(manual,angle(h))))<2.4,'нет старого скачка почти на 10° за кадр');
  });
});
test('После отпускания всех направлений прицел останавливается сразу, даже пока корпус ещё скользит',()=>{
  for(const id of [0,1])for(const state of ['empty','active','loaded'])for(const kind of ['Move','Turn'])withKeyboard(keyboard=>{
    const s=world(),h=s.heroes[id],key=controls[id]['positive'+kind];prepare(s,keyboard,id,state,CFG.dt);
    keyboard.down(key);ticks(s,keyboard.input,6,CFG.dt);const stopped=angle(h);
    keyboard.up(key);ticks(s,keyboard.input,12,CFG.dt);near(angle(h),stopped);
  });
});
test('Поворот к направлению движения доходит без перелёта и выбирает короткую дугу через ±180°',()=>{
  for(const start of [179.5,-179.5])withKeyboard(keyboard=>{
    const s=world(),h=s.heroes[0];h.dx=Math.cos(radians(start));h.dz=Math.sin(radians(start));
    keyboard.down('KeyA');ticks(s,keyboard.input,1,CFG.dt);
    near(Math.abs(degrees(delta(radians(start),angle(h)))),.5);
    const arrived=angle(h);ticks(s,keyboard.input,30,CFG.dt);near(delta(arrived,angle(h)),0);
  });
});
test('Противоположные клавиши движения отменяются, повторение keydown не усиливает поворот',()=>{
  withKeyboard(keyboard=>{
    const s=world(),h=s.heroes[1];keyboard.down('ArrowDown');keyboard.down('ArrowUp');
    ticks(s,keyboard.input,6,CFG.dt);near(angle(h),0);
    keyboard.up('ArrowUp');
    for(let i=0;i<6;i++){keyboard.down('ArrowDown');ticks(s,keyboard.input,1,CFG.dt);}
    assert(degrees(angle(h))>13.5&&degrees(angle(h))<14);
  });
});
test('Оглушение одинаково блокирует движение и ручной поворот; готовый заряд не обходит ограничение',()=>{
  for(const id of [0,1])for(const kind of ['Move','Turn'])withKeyboard(keyboard=>{
    const s=world(),h=s.heroes[id];prepare(s,keyboard,id,'loaded',CFG.dt);h.stun=.5;
    keyboard.down(controls[id]['positive'+kind]);ticks(s,keyboard.input,6,CFG.dt);
    near(angle(h),0);assert(h.slot);assert.equal(s.stats.manualReleases,0);
  });
});
test('Прямой стик задаёт одинаковое направление с пустым полем и с зарядом',()=>{
  for(const state of ['empty','active','loaded']){
    const s=world(),h=s.heroes[0];if(state==='loaded')receive(s,0);
    s.step(CFG.dt,[{mx:1,mz:0,turn:1,catch:state==='active',catchPressed:false,aim:{x:-.6,z:.8}},{}]);
    near(h.dx,-.6);near(h.dz,.8);
  }
});
function assistFixture(enemyDegrees=6,distance=6){
  const s=world(),h=s.heroes[0];Object.assign(h,{x:0,z:0,dx:1,dz:0,slot:{kind:'orb',combo:0}});
  Object.assign(s.heroes[1],{x:-8,z:-7});
  const e=s.addEnemy('shooter',Math.cos(radians(enemyDegrees))*distance,Math.sin(radians(enemyDegrees))*distance);
  return {s,h,e};
}
function lineDegrees(s,h,heading){
  h.dx=Math.cos(radians(heading));h.dz=Math.sin(radians(heading));
  const aim=shotAssist(s,h);return degrees(Math.atan2(aim.dz,aim.dx));
}
test('Линия выпуска не прыгает назад при переходе из почти попадания в точное попадание',()=>{
  const {s,h}=assistFixture(),before=lineDegrees(s,h,.1),after=lineDegrees(s,h,.2);
  assert(before>=.1&&before<.2);near(after,.2);assert(after>=before);
  assert(after-before<.1,'прежний откат линии почти на 3° устранён');
});
test('Проход через весь конус помощи непрерывен и монотонен, включая обе внешние границы',()=>{
  const {s,h}=assistFixture();let previous=lineDegrees(s,h,-3);
  for(let i=1;i<=1800;i++){
    const heading=-3+i*.01,current=lineDegrees(s,h,heading),step=current-previous;
    assert(step>=-1e-6,'линия не должна идти назад при повороте вперёд');
    assert(step<=.026,'на шаг 0.01° нет скачков включения или выключения помощи');
    assert(Math.abs(current-heading)<=3+1e-8);previous=current;
  }
});
test('Доводка плавно исчезает у предела дальности и при движении цели',()=>{
  const {s,h,e}=assistFixture();
  let previous=Infinity;
  for(const distance of [9.9,9.95,10,10.05]){
    e.x=Math.cos(radians(6))*distance;e.z=Math.sin(radians(6))*distance;
    const correction=lineDegrees(s,h,0);assert(correction<=previous+1e-8);
    if(Number.isFinite(previous))assert(previous-correction<.076);
    previous=correction;
  }
  near(previous,0);
  e.x=Math.cos(radians(7))*8;e.z=Math.sin(radians(7))*8;previous=Infinity;
  for(const speed of [.35,.375,.4,.425]){
    e.drive.vx=speed;const correction=lineDegrees(s,h,0);assert(correction<=previous+1e-8);
    if(Number.isFinite(previous))assert(previous-correction<.095);
    previous=correction;
  }
  near(previous,0);
});
test('Две равные цели по сторонам не перетягивают линию между собой',()=>{
  const {s,h}=assistFixture(6,8);s.addEnemy('shooter',Math.cos(radians(-6))*8,Math.sin(radians(-6))*8);
  near(lineDegrees(s,h,0),0);
  let previous=lineDegrees(s,h,-.1);
  for(let i=1;i<=20;i++){
    const current=lineDegrees(s,h,-.1+i*.01);
    assert(current-previous>=-1e-7);assert(current-previous<.03);
    previous=current;
  }
});
test('Нулевая сила помощи оставляет ручную линию без состояния выбранной цели',()=>{
  const {s,h}=assistFixture(),saved=CFG.hero.aimAssistMax;
  try{
    CFG.hero.aimAssistMax=0;
    for(const heading of [-1,0,.1,7,13])near(lineDegrees(s,h,heading),heading);
    assert(!('aimTargetId' in h));
  }finally{CFG.hero.aimAssistMax=saved;}
});

console.log(`\n${passed}/${total} aim feel checks passed`);
if(passed!==total)process.exitCode=1;
