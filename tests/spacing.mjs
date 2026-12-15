import assert from 'node:assert/strict';
import { Simulation } from './support/combat-simulation.mjs';
import { CFG } from '../src/config.js';
import { LEVELS } from '../src/levels.js';
import { coreObstacleRadius, constrainCoreStep, routeTo, tacticalGoal } from '../src/tactics.js';
import { len, segCircle } from '../src/math.js';
const types=['shooter','shield','bomber'];let pass=0,total=0;
function test(name,fn){total++;try{fn();pass++;console.log(`PASS SPACE${total} ${name}`);}catch(e){console.error(`FAIL SPACE${total} ${name}: ${e.message}`);}}
function fixture(type='shooter',room=0){const s=new Simulation(17);s.loadRoom(room,true);s.enemies=[];s.spawnQueue=[];const e=s.addEnemy(type,-7,-5.4);return {s,e};}
function exclusion(s,e){return coreObstacleRadius(s,e)+e.radius;}
function checkPath(s,e,path){assert(path.length>0,`${s.room}/${e.type}: no route`);let p=e;
  for(const q of path){assert(Number.isFinite(q.x)&&Number.isFinite(q.z));assert.equal(segCircle(p.x,p.z,q.x-p.x,q.z-p.z,0,s.core.x,s.core.z,exclusion(s,e)-1e-6),null,'route cuts reactor standoff');assert(s.losClear(p.x,p.z,q.x,q.z,e.radius),'route cuts cover');p=q;}
}
test('Все дальнобойные корпуса держат заданный зазор, игроки и таранщик сохраняют физический радиус',()=>{
  const {s}=fixture();for(const type of types){const e={type,radius:CFG.enemy[type].radius};assert.equal(coreObstacleRadius(s,e)-s.core.radius,CFG.ai.coreClearance);}
  for(const type of ['rammer','receiver',undefined])assert.equal(coreObstacleRadius(s,{type,radius:.42}),s.core.radius);
});
test('Позиции для огня по любому игроку или реактору остаются вне зоны во всех комнатах',()=>{
  for(let room=0;room<LEVELS.length;room++)for(const type of types){const {s,e}=fixture(type,room);const C=CFG.enemy[type],range=C.range??C.keepDist??C.holdDist;
    for(const target of [s.core,{x:s.core.x+.6,z:s.core.z},{x:s.core.x-.6,z:s.core.z+.2}]){
      const p=tacticalGoal(s,e,target,range);assert(len(p.x-s.core.x,p.z-s.core.z)>=exclusion(s,e)-1e-8);checkPath(s,e,routeTo(s,e,p));
    }
  }
});
test('Приказ преследовать цель внутри зоны преобразуется в доступную точку на границе',()=>{
  for(let room=0;room<LEVELS.length;room++)for(const type of types){const {s,e}=fixture(type,room);const path=routeTo(s,e,s.core);checkPath(s,e,path);const p=path.at(-1);assert(len(p.x-s.core.x,p.z-s.core.z)>exclusion(s,e));}
});
test('Кратчайший найденный путь между сторонами реактора не срезает зону',()=>{
  for(const type of types){const {s,e}=fixture(type);s.walls=[];s.core.x=s.core.z=0;const r=exclusion(s,e)+1;
    for(let i=0;i<16;i++){const a=i*Math.PI/8;e.x=Math.cos(a)*r;e.z=Math.sin(a)*r;const goal={x:-e.x,z:-e.z};checkPath(s,e,routeTo(s,e,goal));}
  }
});
test('Ограничитель скользит по касательной и не пропускает даже длинный шаг сквозь реактор',()=>{
  for(const type of types){const {s,e}=fixture(type);s.core.x=s.core.z=0;const R=exclusion(s,e),start={x:R+.08,z:0};
    for(const [dx,dz] of [[-.5,.3],[-10,1],[-.2,0],[.2,.3]]){
      const step=constrainCoreStep(s,e,start,dx,dz,CFG.dt);assert(Number.isFinite(step.x)&&Number.isFinite(step.z));assert(len(step.x,step.z)<=len(dx,dz)+1e-5);
      assert.equal(segCircle(start.x,start.z,step.x,step.z,0,0,0,R-1e-6),null);if(dz>0)assert(step.z>0);
    }
  }
});
test('Внутреннее проникновение восстанавливается постепенно без телепорта и NaN',()=>{
  for(const type of types){const {s,e}=fixture(type);s.core.x=s.core.z=0;const speed=CFG.enemy[type].strafe??CFG.enemy[type].speed;
    const start={x:s.core.radius+e.radius+.2,z:0},step=constrainCoreStep(s,e,start,0,0,CFG.dt);
    assert(step.x>0);assert(len(step.x,step.z)<=speed*CFG.dt+1e-9);assert(len(start.x+step.x,start.z+step.z)<exclusion(s,e));
    const exact=constrainCoreStep(s,e,{x:0,z:0},0,0,CFG.dt);assert(Number.isFinite(exact.x)&&Number.isFinite(exact.z));assert(len(exact.x,exact.z)<=speed*CFG.dt+1e-9);
  }
});
test('Восстановительный маршрут выходит вдоль укрытия, а не требует прыжка через него',()=>{
  for(const type of types){const {s,e}=fixture(type,1);e.x=0;e.z=.95+e.radius;e.dx=1;e.dz=0;
    const path=routeTo(s,e,{x:0,z:s.core.z});assert(path.length>0,`${type}: trapped at cover`);let p=e,last=len(p.x-s.core.x,p.z-s.core.z);
    for(const q of path){const d=len(q.x-s.core.x,q.z-s.core.z);assert(d>=Math.min(last,exclusion(s,e))-1e-6);assert(s.losClear(p.x,p.z,q.x,q.z,e.radius-.001));p=q;last=d;}
    assert(last>exclusion(s,e));
  }
});
test('Таранщик и игрок могут использовать прежнее пространство у реактора',()=>{
  const {s}=fixture();s.walls=[];s.core.x=s.core.z=0;
  for(const type of ['rammer','receiver']){const e={type,radius:.5,x:4,z:0};const path=routeTo(s,e,{x:2,z:0});assert.equal(path.length,1);assert.equal(path[0].x,2);assert.deepEqual(constrainCoreStep(s,e,e,-1,.3,CFG.dt),{x:-1,z:.3});}
});
test('Неподвижные игроки около реактора не втягивают дальнобойных врагов внутрь зоны',()=>{
  for(let room=0;room<LEVELS.length;room++)for(const type of types){const {s,e}=fixture(type,room);
    Object.assign(s.heroes[0],{x:s.core.x-1.5,z:s.core.z+.3});Object.assign(s.heroes[1],{x:s.core.x+1.5,z:s.core.z+.3});
    let shots=0,travel=0;
    for(let i=0;i<60*35;i++){s.time+=CFG.dt;s.events=[];const x=e.x,z=e.z;s.updateEnemy(e,CFG.dt);travel+=len(e.x-x,e.z-z);
      assert(len(e.x-s.core.x,e.z-s.core.z)>=exclusion(s,e)-1e-5,`${room}/${type}: entered zone`);
      assert(Number.isFinite(e.x)&&Number.isFinite(e.z));shots+=s.events.filter(q=>q.t==='enemyFire').length;s.projectiles=[];
    }
    assert(shots>=2,`${room}/${type}: no attacks`);assert(travel>1,`${room}/${type}: immobile`);
  }
});
test('Реальный выход из зоны вдоль укрытия ограничен обычной скоростью за весь кадр',()=>{
  for(const type of types){const {s,e}=fixture(type,1);e.x=0;e.z=.95+e.radius;e.dx=1;e.dz=0;
    const speed=CFG.enemy[type].strafe??CFG.enemy[type].speed;let previous=len(e.x-s.core.x,e.z-s.core.z);
    for(let i=0;i<60*10;i++){s.time+=CFG.dt;s.events=[];const x=e.x,z=e.z;s.updateEnemy(e,CFG.dt);s.projectiles=[];
      assert(len(e.x-x,e.z-z)<=speed*CFG.dt+1e-8,`${type}: double recovery step`);
      const current=len(e.x-s.core.x,e.z-s.core.z);assert(current>=Math.min(previous,exclusion(s,e))-1e-5);previous=current;
      for(const w of s.walls){if(w.broken)continue;const nx=e.x-Math.max(w.x-w.hw,Math.min(w.x+w.hw,e.x)),nz=e.z-Math.max(w.z-w.hd,Math.min(w.z+w.hd,e.z));assert(len(nx,nz)>=e.radius-1e-6,`${type}: crossed cover`);}
    }
    assert(previous>=exclusion(s,e));
  }
});
test('Скольжение у стыка ящика и зоны реактора не нарушает минимальный зазор',()=>{
  const {s,e}=fixture('shooter',2);e.x=-1.7369054205242584;e.z=2.0093547816220307;
  const start={x:e.x,z:e.z};s.moveEnemy(e,-Math.SQRT2,Math.SQRT2,CFG.dt);
  assert(len(e.x-s.core.x,e.z-s.core.z)>=exclusion(s,e)-1e-6);
  assert(len(e.x-start.x,e.z-start.z)<=2*CFG.dt+1e-6);
});
console.log(`\n${pass}/${total} core standoff checks passed`);if(pass!==total)process.exitCode=1;
