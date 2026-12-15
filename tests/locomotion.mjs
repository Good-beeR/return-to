import assert from 'node:assert/strict';
import { createDrive, resetDrive, stepDrive, clipDrive, sweepBodyStep } from '../src/locomotion.js';
import { Simulation } from './support/combat-simulation.mjs';
import { CFG } from '../src/config.js';
const dt=CFG.dt,near=(a,b,tol=1e-8)=>assert(Math.abs(a-b)<tol,`${a} != ${b}`);
let count=0;
function test(name,fn){fn();console.log(`PASS L${++count} ${name}`);}
const command=(mx=0,mz=0,extra={})=>({mx,mz,catch:false,turn:0,aim:null,...extra});
function fixture(){const s=new Simulation(7);s.walls=[];s.spawnQueue=[];s.enemies=[];s.barrel=null;s.core.x=8;s.core.z=6;const h=s.heroes[0];h.x=h.px=-5;h.z=h.pz=0;s.heroes[1].x=7;s.heroes[1].z=-6;return {s,h};}
function advance(s,h,cmd,n){for(let i=0;i<n;i++){s.time+=dt;s.updateHero(h,cmd,dt);}}

test('Разгон начинается сразу и достигает скорости за 0.12–0.14 с',()=>{
  const {s,h}=fixture();const x=h.x;advance(s,h,command(1,0),1);
  assert(h.x>x&&h.x-x<CFG.hero.speed*dt*.2);assert(h.drive.vx>0&&h.drive.vx<CFG.hero.speed);
  advance(s,h,command(1,0),7);near(h.drive.vx,CFG.hero.speed);
});
test('Отпускание останавливает за 0.22 единицы без остаточного дрейфа',()=>{
  const {s,h}=fixture();advance(s,h,command(1,0),30);const x=h.x;
  advance(s,h,command(),7);near(h.drive.vx,0);assert(h.x-x>.20&&h.x-x<.25);
  const stop=h.x;advance(s,h,command(),90);near(h.x,stop);near(h.drive.vz,0);
});
test('Точный интеграл движения не зависит от шага для разгона и торможения',()=>{
  const run=step=>{const d=createDrive();let x=0;for(let i=0;i<Math.round(.5/step);i++)x+=stepDrive(d,4.6,0,CFG.hero,step).x;for(let i=0;i<Math.round(.5/step);i++)x+=stepDrive(d,0,0,CFG.hero,step).x;return {x,d};};
  const a=run(1/30),b=run(1/120);near(a.x,b.x);near(a.d.vx,b.d.vx);
});
test('Разворот проходит через торможение, скорость не меняет знак мгновенно',()=>{
  const d=createDrive();d.vx=4.6;const first=stepDrive(d,-4.6,0,CFG.hero,dt);
  assert(d.vx>0&&d.vx<4.6&&first.x>0);
  for(let i=0;i<13;i++)stepDrive(d,-4.6,0,CFG.hero,dt);
  near(d.vx,-4.6);near(d.vz,0);
});
test('Поворот на 90 градусов ограничен векторным ускорением',()=>{
  const d=createDrive();d.vz=4.6;stepDrive(d,4.6,0,CFG.hero,dt);
  assert(d.vx>0&&d.vx<1&&d.vz>3.5);assert(Math.hypot(d.ax,d.az)<=CFG.hero.turnAcceleration+1e-8);
});
test('Диагональ не быстрее прямого направления',()=>{
  const {s,h}=fixture();advance(s,h,command(1,1),30);near(Math.hypot(h.drive.vx,h.drive.vz),CFG.hero.speed);
});
test('Аналоговая малая тяга сохраняет заданную скорость',()=>{
  const {s,h}=fixture();advance(s,h,command(.35,0),20);near(h.drive.vx,CFG.hero.speed*.35);
});
test('Портал снижает целевую скорость через торможение',()=>{
  const {s,h}=fixture();advance(s,h,command(1,0),20);advance(s,h,command(1,0,{catch:true}),1);
  assert(h.drive.vx<CFG.hero.speed&&h.drive.vx>CFG.hero.speed*CFG.hero.catchSpeed);
  advance(s,h,command(1,0,{catch:true}),4);near(h.drive.vx,CFG.hero.speed*CFG.hero.catchSpeed);
});
test('Контакт со стеной гасит входящую скорость, отпускание не сдвигает робота',()=>{
  const {s,h}=fixture();h.x=h.px=-1;s.walls=[{x:0,z:0,hw:.2,hd:3,h:1}];advance(s,h,command(1,0),50);
  near(h.x,-.62);near(h.drive.vx,0);const x=h.x;advance(s,h,command(),20);near(h.x,x);
});
test('Стена убирает нормальную скорость, сохраняя ход вдоль неё',()=>{
  const d=createDrive();d.vx=3;d.vz=2;clipDrive(d,{x:.1,z:.07},{x:0,z:.07},dt);near(d.vx,0);near(d.vz,2);
});
test('Оглушение сбрасывает ход и сохраняет ограниченный импульс',()=>{
  const {s,h}=fixture();advance(s,h,command(1,0),25);s.stunHero(h,h.x-1,h.z,1,0);
  near(h.drive.vx,0);const x=h.x;advance(s,h,command(),30);assert(h.x-x>0&&h.x-x<.3);near(h.drive.vx,0);
});
test('Смена сектора полностью сбрасывает инерцию и отдачу',()=>{
  const {s,h}=fixture();advance(s,h,command(1,0),10);h.releaseKick=1;s.loadRoom(1,true);assert.deepEqual(h.drive,createDrive());near(h.releaseKick,0);
});
test('Ручное направление не зависит от задержки разгона',()=>{
  const {s,h}=fixture();advance(s,h,command(1,0,{aim:{x:0,z:-1}}),12);near(h.dx,0);near(h.dz,-1);assert(h.drive.vx>0);
  const before=Math.atan2(h.dz,h.dx);advance(s,h,command(1,0,{turn:1}),1);near(Math.atan2(h.dz,h.dx)-before,CFG.hero.turnRate*dt);
});
test('Тяжёлый щитоносец набирает долю своей скорости медленнее стрелка',()=>{
  const a=createDrive(),b=createDrive();stepDrive(a,CFG.enemy.shooter.strafe,0,CFG.enemy.shooter,dt);stepDrive(b,CFG.enemy.shield.speed,0,CFG.enemy.shield,dt);
  assert(a.vx/CFG.enemy.shooter.strafe>b.vx/CFG.enemy.shield.speed);assert(b.ax<a.ax);
});
test('Конечная точка маршрута достигается без перелёта и возвратного мельтешения',()=>{
  const {s}=fixture(),e=s.addEnemy('shooter',-6,-3),goal={x:-3,z:-3};e.navT=999;e.path=[goal];e.navGoal=goal;let maxX=e.x,previous=e.x;
  for(let i=0;i<150;i++){s.navigate(e,{x:0,z:0},5.9,2,dt);maxX=Math.max(maxX,e.x);assert(e.x>=previous-1e-6);previous=e.x;}
  assert(maxX<=goal.x+.001&&goal.x-e.x<.08);near(e.drive.vx,0);
});
test('Зафиксированная подготовка и открытое окно щита не сохраняют дрейф',()=>{
  const {s}=fixture(),e=s.addEnemy('shooter',-4,-3);e.dx=0;e.dz=1;assert(s.beginAim(e,{x:-4,z:3,key:0}));const x=e.x,z=e.z;
  for(let i=0;i<20;i++)s.updateEnemy(e,dt);near(e.x,x);near(e.z,z);near(e.drive.vx,0);
  const b=s.addEnemy('shield',-1,-3);b.open=true;b.openT=2;b.drive.vx=1;b.cd=99;const bx=b.x;for(let i=0;i<20;i++)s.updateEnemy(b,dt);near(b.x,bx);near(b.drive.vx,0);
});
test('Отдача появляется только при состоявшемся выпуске и быстро затухает',()=>{
  const {s,h}=fixture();h.slot={kind:'orb',baseDamage:25,baseSpeed:8,combo:0};s.release(h);near(h.releaseKick,1);advance(s,h,command(),9);near(h.releaseKick,0);
});
test('Нулевой шаг не меняет состояние привода',()=>{
  const d=createDrive();d.vx=2;const before={...d};assert.deepEqual(stepDrive(d,5,0,CFG.hero,0),{x:0,z:0});assert.deepEqual(d,before);resetDrive(d);assert.deepEqual(d,createDrive());
});
test('Быстрый корпус не пролетает тонкое укрытие за один шаг',()=>{
  const {s}=fixture();s.walls=[{x:1.2,z:0,hw:.1,hd:2}];const e=s.addEnemy('shooter',0,0);s.moveEnemy(e,200,0,dt);
  assert(e.x<=.650001&&e.x>.64);
});
test('Скольжение вдоль стены и отход от касания остаются свободными',()=>{
  const walls=[{x:1.2,z:0,hw:.1,hd:3}];
  const slide=sweepBodyStep({x:.65,z:0},1,1,.45,walls);near(slide.x,0);near(slide.z,1);
  const exit=sweepBodyStep({x:.65,z:0},-1,0,.45,walls);near(exit.x,-1);near(exit.z,0);
});
test('Диагональное движение останавливается в углу за несколько контактов',()=>{
  const walls=[{x:1.2,z:0,hw:.1,hd:2},{x:0,z:1.2,hw:2,hd:.1}];
  const step=sweepBodyStep({x:0,z:0},4,4,.45,walls);assert(step.x<=.650001&&step.z<=.650001);assert(step.x>.64&&step.z>.64);
});
test('Раздвигание соприкасающихся корпусов тоже проходит проверку укрытия',()=>{
  const {s}=fixture();s.walls=[{x:1.2,z:0,hw:.1,hd:2}];s.heroes[0].x=-.1;s.heroes[0].z=0;
  const e=s.addEnemy('shooter',0,0);s.moveEnemy(e,0,0,dt);assert(e.x<=.650001&&e.x>.6);
});
console.log(`\n${count}/${count} locomotion tests passed`);
