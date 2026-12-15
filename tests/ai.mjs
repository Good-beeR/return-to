// Behavior probes isolate the AI update: fixed target positions are deliberate.
// Projectiles are observed at launch then removed, so these checks measure
// decisions and locomotion without conflating them with player survival.
import assert from 'node:assert/strict';
import { Simulation } from './support/combat-simulation.mjs';
import { CFG } from '../src/config.js';
import { routeTo } from '../src/tactics.js';
import { len, segCircle } from '../src/math.js';

let pass=0,total=0;
function test(name,fn){total++;try{fn();pass++;console.log(`PASS AI${total} ${name}`);}catch(e){console.error(`FAIL AI${total} ${name}: ${e.message}`);}}
function fixture(type='shooter',seed=7,room=0){
  const s=new Simulation(seed);s.loadRoom(room,true);s.enemies=[];s.spawnQueue=[];
  const e=s.addEnemy(type,-5,-3);s.events=[];return {s,e};
}
function advance(s,e,seconds,onTick=()=>{}){
  const shots=[];
  for(let i=0;i<Math.round(seconds/CFG.dt);i++){
    s.time+=CFG.dt;s.events=[];
    const before={x:e.x,z:e.z,dx:e.dx,dz:e.dz,state:e.state,t:e.t,open:e.open};
    s.updateEnemy(e,CFG.dt);
    for(const ev of s.events)if(ev.t==='enemyFire')shots.push({...ev,time:s.time});
    onTick(before);s.projectiles=[];
  }
  return shots;
}

test('Неподвижные игроки: стрелок меняет цель и огневую позицию на пяти seed',()=>{
  for(const seed of [7,17,42,123,20260]){
    const {s,e}=fixture('shooter',seed);let travel=0;
    const shots=advance(s,e,26,b=>{travel+=len(e.x-b.x,e.z-b.z);});
    assert.deepEqual([...new Set(shots.map(q=>q.targetKey))].sort(),[0,1,2]);
    assert(shots.length>=5&&shots.length<=9,`cadence ${shots.length}`);
    assert(travel>7,`stationary ${travel}`);
    assert(shots.slice(1).every((q,i)=>len(q.x-shots[i].x,q.z-shots[i].z)>.8),'repeated firing origin');
  }
});
test('Бомбардир держит дистанцию и распределяет угрозу между реактором и роботами',()=>{
  const {s,e}=fixture('bomber');const shots=advance(s,e,32);
  assert.deepEqual([...new Set(shots.map(q=>q.targetKey))].sort(),[0,1,2]);
  for(const q of shots){const t=q.targetKey===2?s.core:s.heroes[q.targetKey];assert(len(q.x-t.x,q.z-t.z)>3);}
  assert(shots.slice(1).every((q,i)=>q.time-shots[i].time>CFG.enemy.bomber.fireCd*.94));
});
test('Щитоносец стоит в открытом окне и перемещается при закрытой броне',()=>{
  const {s,e}=fixture('shield');let closedTravel=0,openTravel=0;
  const shots=advance(s,e,32,b=>{
    if(b.open&&e.open)openTravel+=len(e.x-b.x,e.z-b.z);
    if(!b.open&&!e.open)closedTravel+=len(e.x-b.x,e.z-b.z);
  });
  assert(shots.length>=3);assert(closedTravel>3);assert(openTravel<1e-8);
  assert(new Set(shots.map(q=>q.targetKey)).size===3);
});
test('Смена положения цели не поворачивает зафиксированный выстрел',()=>{
  const {s,e}=fixture();e.x=0;e.z=-3;e.dx=0;e.dz=1;s.core.x=9;s.core.z=7;
  assert(s.beginAim(e,{x:0,z:3,key:0}));const x=e.x,z=e.z;
  s.heroes[0].x=8;s.heroes[0].z=-2;
  const shots=advance(s,e,CFG.enemy.shooter.telegraph+.02,b=>{
    if(b.state==='aim'){assert.equal(e.x,x);assert.equal(e.z,z);assert.equal(e.dx,0);assert.equal(e.dz,1);}
  });
  assert.equal(shots.length,1);assert.equal(shots[0].dx,0);assert.equal(shots[0].dz,1);
});
test('Назначенная цель не дрожит каждый кадр при равных условиях',()=>{
  const {s,e}=fixture();s.heroes[0].x=-1;s.heroes[0].z=2;s.heroes[1].x=1;s.heroes[1].z=2;s.core.x=10;s.core.z=7;e.x=0;e.z=-3;
  const key=s.pickTarget(e).key;
  for(let i=0;i<70;i++){s.time+=CFG.dt;s.heroes[0].x=-1+Math.sin(i)*.08;s.heroes[1].x=1+Math.cos(i)*.08;assert.equal(s.pickTarget(e).key,key);}
});
test('Закрытая линия огня приводит к обходу, а не бесконечному ожиданию',()=>{
  const {s,e}=fixture('shooter',42,1);e.x=0;e.z=-4;s.heroes[0].x=-1;s.heroes[0].z=5;s.heroes[1].x=1;s.heroes[1].z=5;s.core.x=0;s.core.z=4.5;
  const shots=advance(s,e,24);
  assert(shots.length>0);assert(shots.some(q=>Math.abs(q.x)>3.5));
  for(const q of shots){const t=q.targetKey===2?s.core:s.heroes[q.targetKey];assert(s.losClear(q.x,q.z,t.x,t.z,CFG.proj.orbR));}
});
test('Маршрут учитывает физический корпус реактора',()=>{
  const {s,e}=fixture();s.walls=[];s.core.x=0;s.core.z=0;e.x=-3;e.z=0;const goal={x:3,z:0};
  const path=routeTo(s,e,goal);assert(path.length>=3);
  let p=e;for(const q of path){assert.equal(segCircle(p.x,p.z,q.x-p.x,q.z-p.z,e.radius,s.core.x,s.core.z,s.core.radius),null);p=q;}
  assert(len(p.x-goal.x,p.z-goal.z)<1e-8);
});
test('Враг может отойти от касания реактора',()=>{
  const {s,e}=fixture();s.walls=[];s.core.x=0;s.core.z=0;e.x=-(e.radius+s.core.radius);e.z=0;
  const path=routeTo(s,e,{x:-4,z:0});assert.equal(path.length,1);assert(path[0].x<e.x);
});
test('Во время обязательного манёвра новая подготовка атаки не начинается',()=>{
  const {s,e}=fixture();e.cd=999;const target=s.pickTarget(e);s.finishEnemyAttack(e);e.cd=0;
  let relocated=false,maxTravel=0;
  advance(s,e,4,b=>{
    maxTravel=Math.max(maxTravel,e.relocateTravel);
    if(e.relocating){assert.notEqual(e.state,'aim');relocated ||= e.relocateTravel>.5;}
  });
  assert(relocated);assert(maxTravel>1);
});
test('Недоступный манёвр ограничен таймером и не запрещает атаки навсегда',()=>{
  const {s,e}=fixture();e.x=0;e.z=-4;s.heroes[0].x=0;s.heroes[0].z=1;s.core.x=10;s.core.z=7;
  s.pickTarget(e);s.finishEnemyAttack(e);e.cd=0;
  // A deliberately sealed firing cell: projectile lane remains free, chassis
  // cannot leave through either side. The timeout must release movement duty.
  s.walls=[{x:-.65,z:-4,hw:.1,hd:1.6},{x:.65,z:-4,hw:.1,hd:1.6},{x:0,z:-5,hw:.6,hd:.1}];
  let ended=false;advance(s,e,5,()=>{if(!e.relocating)ended=true;});assert(ended);
});
test('Идентичный seed воспроизводит направления, цели и позиции атак',()=>{
  function record(){const {s,e}=fixture('shooter',123);return advance(s,e,30).map(q=>[q.time,q.x,q.z,q.dx,q.dz,q.targetKey]);}
  assert.deepEqual(record(),record());
});
test('Несколько стрелков сохраняют общий интервал начала атак',()=>{
  const {s,e}=fixture();const b=s.addEnemy('shooter',5,-3);e.cd=b.cd=0;const starts=[];
  for(let i=0;i<60*20;i++){
    s.time+=CFG.dt;s.events=[];
    for(const unit of [e,b]){const was=unit.state;s.updateEnemy(unit,CFG.dt);if(was!=='aim'&&unit.state==='aim')starts.push(s.time);}
    s.projectiles=[];
  }
  assert(starts.length>=6);
  for(let i=1;i<starts.length;i++)assert(starts[i]-starts[i-1]>=CFG.attackSpacing-1e-8);
});
test('Стрелок и бомбардир дают неподвижное окно для кооперативного ответа',()=>{
  for(const type of ['shooter','bomber']){
    const {s,e}=fixture(type);let shot=null;
    for(let i=0;i<60*8&&!shot;i++){
      s.time+=CFG.dt;s.events=[];s.updateEnemy(e,CFG.dt);shot=s.events.find(q=>q.t==='enemyFire');s.projectiles=[];
    }
    assert(shot);const x=e.x,z=e.z;
    advance(s,e,CFG.ai.responseHold-CFG.dt,()=>{assert.equal(e.x,x);assert.equal(e.z,z);assert.equal(e.state,'recover');});
    advance(s,e,2);assert(len(e.x-x,e.z-z)>.8);
  }
});
console.log(`\n${pass}/${total} AI behavior checks passed`);if(pass!==total)process.exitCode=1;
