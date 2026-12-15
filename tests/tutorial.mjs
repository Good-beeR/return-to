import { claimPendingUpgrades } from './support/loadout-fixture.mjs';
import assert from 'node:assert/strict';
import { Simulation } from './support/combat-simulation.mjs';
import { LEVELS } from '../src/levels.js';
import { getEncounterForLevel, resolveEncounter } from '../src/encounters.js';
const tutorialEncounterAt=i=>resolveEncounter(getEncounterForLevel(LEVELS[i].id),LEVELS[i]);
import { RUN_TRAVEL_TIME } from '../src/run.js';
import { CFG } from '../src/config.js';
import { segCircle, circleAABBPush } from '../src/math.js';
import { createTutorial, updateTutorial, recordTutorialEvent, updateTutorialEnemy, TUTORIAL_TUNING } from '../src/tutorial.js';

let passed=0,total=0;
function test(name,fn){total++;try{fn();passed++;console.log('PASS TUT'+total+' '+name);}catch(e){console.error('FAIL TUT'+total+' '+name+': '+e.stack);}}
const tutorialIdle={mx:0,mz:0,turn:0,catch:false,aim:null};

function fixture(){
  const s=new Simulation(71,{tutorial:true});
  s.projectiles=[];s.enemies=[];s.spawnQueue=[];
  s.tutorial=createTutorial(0);s.waveIndex=1;
  // Isolate the director while exercising real enemy creation, aim, firing,
  // damage and event payloads. Normal Simulation.step is checked by integration.
  s.ev=event=>{s.events.push(event);recordTutorialEvent(s,event);};
  const spawn=tutorialEncounterAt(0).waves[0][0];
  const enemy=s.addEnemy(spawn.type,spawn.x,spawn.z);
  s.ev({t:'enemySpawn',type:enemy.type,enemy:enemy.id,x:enemy.x,z:enemy.z});
  const advance=seconds=>{
    for(let i=0;i<Math.ceil(seconds/CFG.dt);i++){
      s.time+=CFG.dt;updateTutorial(s,CFG.dt);
      for(const e of s.enemies)updateTutorialEnemy(s,e,CFG.dt);
    }
  };
  return {s,enemy,advance};
}

test('Первый сектор вводит учебного стрелка, затем два обычных подкрепления с интервалом 10 секунд',()=>{
  const def=tutorialEncounterAt(0),enemies=def.waves.flat();
  assert.equal(def.waves.length,2);assert.equal(def.waves[0].length,1);assert.equal(def.waves[1].length,2);
  assert(enemies.every(e=>e.type==='shooter'));assert.equal(def.wavePause,1.1);
  assert.equal(def.waves[1][1].delay,10);assert(def.waves[1][1].followPrevious);
  const {s}=fixture();
  for(const e of enemies)for(const h of s.heroes){
    assert(s.losClear(h.x,h.z,e.x,e.z,CFG.proj.orbR));
    assert.equal(segCircle(h.x,h.z,e.x-h.x,e.z-h.z,CFG.proj.orbR,s.core.x,s.core.z,s.core.radius),null);
  }
});

test('Урок начинает подготовку атаки без подтверждения кнопками портала; учитель сохраняет позицию',()=>{
  const {s,enemy,advance}=fixture(),x=enemy.x,z=enemy.z;
  assert.equal(s.tutorial.stage,'catch');assert.equal(s.tutorial.ready,undefined);
  advance(2);
  assert.equal(s.tutorial.shotsFired,1);assert.equal(s.projectiles.length,1);
  assert.equal(enemy.targetKey,0);assert.equal(enemy.x,x);assert.equal(enemy.z,z);
  assert(s.heroes.every(h=>!h.active),'для начала атаки не требуется открыть портал');
});

test('Следующий выстрел ждёт завершения предыдущего полёта',()=>{
  const {s,advance}=fixture();advance(2);
  assert.equal(s.tutorial.shotsFired,1);assert.equal(s.projectiles.length,1);
  advance(12);assert.equal(s.tutorial.shotsFired,1);
  s.projectiles[0].dead=true;
  advance(2.1);assert.equal(s.tutorial.shotsFired,2);
});

test('Сохранённый заряд даёт получателю время и блокирует новые учебные атаки',()=>{
  const {s,advance}=fixture();
  s.heroes[1].slot={kind:'orb'};
  s.ev({t:'catch',catcher:0,receiver:1});
  advance(10);assert.equal(s.tutorial.shotsFired,0);assert.equal(s.tutorial.stage,'release');
  assert.equal(s.tutorial.loadedHeroId,1);
  s.heroes[1].slot=null;s.ev({t:'release',hero:1,reason:'manual'});
  advance(2.1);assert.equal(s.tutorial.shotsFired,1);
});

test('Направление учебного выстрела фиксируется на предупреждении',()=>{
  const {s,enemy,advance}=fixture();
  for(let i=0;i<180&&enemy.state!=='aim';i++)advance(CFG.dt);
  assert.equal(enemy.state,'aim','готовый стрелок должен начать предупреждение');
  const dx=enemy.dx,dz=enemy.dz;
  s.heroes[0].x+=5;
  Object.assign(s.heroes[0],{charge:0,cooldown:2.5,stun:.4,needsRelease:true});
  advance(TUTORIAL_TUNING.telegraph+.05);
  const p=s.projectiles[0];assert(p);
  assert(Math.abs(p.vx/TUTORIAL_TUNING.orbSpeed-dx)<1e-8);
  assert(Math.abs(p.vz/TUTORIAL_TUNING.orbSpeed-dz)<1e-8);
  assert.equal(enemy.telegraphDuration,TUTORIAL_TUNING.telegraph);
  assert.equal(s.tutorial.waitReason,null,'уже объявленная атака не отменяется из-за состояния батареи');
});

test('Смена ролей не отменяет уже объявленную атаку',()=>{
  const {s,enemy,advance}=fixture();
  for(let i=0;i<180&&enemy.state!=='aim';i++)advance(CFG.dt);
  assert.equal(enemy.state,'aim');const direction={dx:enemy.dx,dz:enemy.dz};
  s.damageEnemy(enemy,1,s.heroes[1].x,s.heroes[1].z,{hero:1});
  assert.equal(s.tutorial.stage,'swap');assert.equal(s.tutorial.catcherId,1);
  advance(TUTORIAL_TUNING.telegraph+.05);
  assert.equal(s.tutorial.shotsFired,1);const p=s.projectiles[0];
  assert(Math.abs(p.vx/TUTORIAL_TUNING.orbSpeed-direction.dx)<1e-8);
  assert(Math.abs(p.vz/TUTORIAL_TUNING.orbSpeed-direction.dz)<1e-8);
});

test('Первый реальный возврат меняет роли, второй честно убивает стрелка',()=>{
  const {s,enemy,advance}=fixture();
  s.ev({t:'catch',catcher:0,receiver:1});
  s.ev({t:'release',hero:1,reason:'manual'});
  s.damageEnemy(enemy,25,s.heroes[1].x,s.heroes[1].z,{hero:1});
  assert.equal(enemy.hp,15);assert.equal(s.tutorial.stage,'swap');
  assert.equal(s.tutorial.catcherId,1);assert.equal(s.tutorial.receiverId,0);
  advance(1.3);assert.equal(enemy.targetKey,1);
  s.projectiles=[];s.ev({t:'catch',catcher:1,receiver:0});
  s.ev({t:'release',hero:0,reason:'manual'});
  s.damageEnemy(enemy,25,s.heroes[0].x,s.heroes[0].z,{hero:0});
  assert(enemy.dead);assert.equal(s.tutorial.stage,'practice');assert(s.tutorial.lessonComplete);assert(!s.tutorial.completed);
  assert.deepEqual(s.tutorial.captures,[1,1]);assert.deepEqual(s.tutorial.manualReleases,[1,1]);
  assert.deepEqual(s.tutorial.hits,[1,1]);
});

test('Повторение прежних ролей не создаёт скрытого бессмертия врага',()=>{
  const {s,enemy}=fixture();
  for(let i=0;i<2;i++){
    s.ev({t:'catch',catcher:0,receiver:1});s.ev({t:'release',hero:1,reason:'manual'});
    s.damageEnemy(enemy,25,s.heroes[1].x,s.heroes[1].z,{hero:1});
  }
  assert(enemy.dead);assert(s.tutorial.lessonComplete);assert(!s.tutorial.completed);
  assert.deepEqual(s.tutorial.captures,[2,0]);assert.deepEqual(s.tutorial.manualReleases,[0,2]);
});

test('Автоматический выпуск не засчитывается как освоенная ручная команда',()=>{
  const {s}=fixture();
  s.ev({t:'catch',catcher:0,receiver:1});s.ev({t:'release',hero:1,reason:'overload',automatic:true});
  assert.deepEqual(s.tutorial.releases,[0,1]);assert.deepEqual(s.tutorial.manualReleases,[0,0]);
  assert.deepEqual(s.tutorial.overloads,[0,1]);
});

test('Учебный стрелок не стреляет в реактор вместо закрытого им игрока',()=>{
  const {s,advance}=fixture();
  s.heroes[0].x=0;s.heroes[0].z=6.8;advance(3);
  assert.equal(s.tutorial.shotsFired,0);assert.equal(s.tutorial.waitReason,'line');
  s.heroes[0].x=-2.4;s.heroes[0].z=.8;advance(2);
  assert.equal(s.tutorial.shotsFired,1);assert.equal(s.tutorial.waitReason,null);
});

for(const [reason,blocked] of [['energy',{charge:.5}],['cooldown',{cooldown:1}],['release',{needsRelease:true}],['stun',{stun:.2}]]){
  test(`Новая учебная атака ждёт реальной готовности ловящего: ${reason}`,()=>{
    const {s,enemy,advance}=fixture(),h=s.heroes[0];Object.assign(h,blocked);
    advance(4);assert.equal(s.tutorial.shotsFired,0);assert.notEqual(enemy.state,'aim');
    assert.equal(s.tutorial.waitReason,reason);
    Object.assign(h,{charge:1,cooldown:0,needsRelease:false,stun:0});
    advance(2);assert.equal(s.tutorial.shotsFired,1);assert.equal(s.tutorial.waitReason,null);
  });
}

test('Обучение не перехватывает обычный AI следующих секторов',()=>{
  const {s,enemy}=fixture();s.tutorial=createTutorial(1);
  assert(!s.tutorial.active);assert(!s.tutorial.safeRules);
  assert.equal(updateTutorialEnemy(s,enemy,CFG.dt),false);
  const next=tutorialEncounterAt(1).waves;
  assert.equal(next[0].length,1);assert.equal(next[0][0].type,'shooter');
  for(const wall of LEVELS[1].walls){
    assert(!circleAABBPush({...next[0][0]},CFG.enemy.shooter.radius,wall),'первый подвижный стрелок появляется вне укрытий');
  }
  assert(next[1].every(e=>e.type==='shooter'));
  assert(next[2].some(e=>e.type==='shield'));
});

test('Повторный запуск очищает ожидание и вклад обоих людей',()=>{
  const a=createTutorial(0),b=createTutorial(0);a.waitReason='energy';a.captures[0]=2;a.practiceEnemyIds.push(99);a.practiceKills=1;
  assert.equal(b.waitReason,null);assert.deepEqual(b.captures,[0,0]);
  assert.equal(b.stage,'catch');assert(b.safeRules);assert.equal(b.practiceKills,0);assert.deepEqual(b.practiceEnemyIds,[]);
});

// Isolate scheduling from combat damage while using the real queue, spawn
// events and deaths. Its clock is Simulation.time, never wall-clock timers.
function practiceFixture(dt=CFG.dt){
  const s=new Simulation(71,{tutorial:true});
  const tick=()=>{s.time+=dt;s.enemies=s.enemies.filter(e=>!e.dead);s.updateWaves(dt);};
  const until=predicate=>{for(let i=0;i<30/dt&&!predicate();i++)tick();assert(predicate());};
  until(()=>s.enemies.length===1);
  const teacher=s.enemies[0];assert.equal(s.tutorial.enemyId,teacher.id);
  s.damageEnemy(teacher,teacher.hp,0,0,{hero:0});
  until(()=>s.tutorial.practiceEnemyIds.length===1);
  const first=s.enemies.find(e=>e.id===s.tutorial.practiceEnemyIds[0]);
  return {s,first,tick,until,firstSpawnAt:s.time};
}

test('Подкрепление использует тот же обычный AI, движение и боеприпасы даже при занятом слоте',()=>{
  const a=practiceFixture(),b=practiceFixture();b.s.tutorial=null;
  for(const s of [a.s,b.s])s.heroes[0].slot={kind:'orb'};
  assert.equal(updateTutorialEnemy(a.s,a.first,CFG.dt),false);
  let distance=0;
  for(let i=0;i<60*12;i++){
    a.s.time+=CFG.dt;b.s.time+=CFG.dt;
    a.s.updateEnemy(a.first,CFG.dt);b.s.updateEnemy(b.first,CFG.dt);
    assert.deepEqual(a.first,b.first,'учебный сектор не должен менять обычный AI подкрепления');
    distance=Math.max(distance,Math.hypot(a.first.x-a.first.anchor.x,a.first.z-a.first.anchor.z));
  }
  assert(distance>.3,'обычный стрелок меняет позицию');
  assert(a.s.tutorial.practiceShotsFired>=2);
  assert.equal(a.first.telegraphDuration,undefined);
  for(const p of a.s.projectiles){
    assert(Math.abs(Math.hypot(p.vx,p.vz)-CFG.proj.orbSpeed)<1e-8);
    assert.equal(p.tutorialEnemyId,undefined);
  }
  assert(a.s.tutorial.safeRules);assert.equal(a.s.tutorial.stage,'practice');
});

test('Второе подкрепление появляется через 10 секунд от первого с последней секундой предупреждения',()=>{
  for(const dt of [1/30,1/60,1/120]){
    const {s,first,tick,firstSpawnAt}=practiceFixture(dt);
    const queued=s.spawnQueue[0];assert.equal(queued.previousEnemyId,first.id);assert.equal(queued.dueAt,firstSpawnAt+10);
    assert.equal(s.tutorial.practiceEnemyIds.length,1);assert.equal(queued.t,10);
    while(s.time<firstSpawnAt+9-dt/2){tick();assert.equal(s.tutorial.practiceEnemyIds.length,1);}
    assert(s.spawnQueue[0].t<=CFG.spawnTelegraph+1e-8,'перед появлением виден штатный телеграф');
    while(s.tutorial.practiceEnemyIds.length<2){tick();assert.equal(s.phase,'combat');}
    assert(s.time-firstSpawnAt>=10-1e-8);assert(s.time-firstSpawnAt<10+dt+1e-8);
    assert.equal(s.enemies.length,2);assert.equal(s.spawnQueue.length,0);
    for(let i=0;i<30;i++)tick();assert.equal(s.tutorial.practiceEnemyIds.length,2);
    assert.equal(s.events.filter(e=>e.t==='enemySpawn').length,3);
  }
});

test('Ранняя смерть первого сразу запускает предупреждение второго без ранней зачистки и повторного появления',()=>{
  const {s,first,tick}=practiceFixture();
  for(let i=0;i<12;i++)tick();s.damageEnemy(first,first.hp,0,0,{hero:1});tick();
  const warningAt=s.time,queued=s.spawnQueue[0];
  assert.equal(queued.t,CFG.spawnTelegraph);assert.equal(s.phase,'combat');assert(!s.tutorial.completed);
  assert.equal(s.enemies.length,0);assert.equal(s.tutorial.practiceKills,1);
  for(let i=0;i<50;i++){tick();assert.equal(s.tutorial.practiceEnemyIds.length,1);assert.equal(s.phase,'combat');}
  while(s.tutorial.practiceEnemyIds.length<2)tick();
  assert(Math.abs(s.time-warningAt-CFG.spawnTelegraph)<CFG.dt+1e-8);
  const second=s.enemies[0];assert.equal(s.tutorial.practiceEnemyIds[1],second.id);
  for(let i=0;i<700;i++)tick();assert.equal(s.enemies.length,1);assert.equal(s.tutorial.practiceEnemyIds.length,2);
  s.damageEnemy(second,second.hp,0,0,{hero:0});tick();
  assert.equal(s.phase,'route');assert.equal(s.tutorial.stage,'done');assert(s.tutorial.completed);
  assert.equal(s.tutorial.practiceKills,2);assert.equal(s.events.filter(e=>e.t==='encounterComplete').length,1);
});

test('Смерть во время уже идущего предупреждения не задерживает второе подкрепление',()=>{
  const {s,first,tick,firstSpawnAt}=practiceFixture();
  while(s.time<firstSpawnAt+9.5-CFG.dt/2)tick();
  const dueAt=s.spawnQueue[0].dueAt;s.damageEnemy(first,first.hp,0,0,{hero:0});tick();
  assert.equal(s.spawnQueue[0].dueAt,dueAt);assert(s.spawnQueue[0].t<.51);
  while(s.tutorial.practiceEnemyIds.length<2)tick();
  assert(Math.abs(s.time-firstSpawnAt-10)<CFG.dt+1e-8);
});

test('Нулевой шаг замораживает ожидание подкрепления, а restart полностью сбрасывает очередь и IDs',()=>{
  const {s,first}=practiceFixture(),before=JSON.stringify(s);
  for(let i=0;i<180;i++)s.step(0,[tutorialIdle,tutorialIdle]);
  assert.equal(JSON.stringify(s),before);assert.equal(s.spawnQueue[0].previousEnemyId,first.id);
  s.reset();assert.equal(s.waveIndex,0);assert.deepEqual(s.spawnQueue,[]);
  assert.equal(s.tutorial.enemyId,null);assert.deepEqual(s.tutorial.practiceEnemyIds,[]);assert.equal(s.tutorial.practiceKills,0);
});

// Match keyboard input: held keys persist, but catchPressed appears only on a
// fresh press. No test below calls catch, release, damage or tutorial helpers.
function tutorialKeyboardLoop(s){
  let previousHeld=[false,false];const turnFrames=[0,0];
  const tick=(held=[false,false],turns=[0,0])=>{
    const cmds=held.map((value,i)=>({...tutorialIdle,turn:turns[i],catch:value,catchPressed:value&&!previousHeld[i]}));
    turns.forEach((value,i)=>{if(value)turnFrames[i]++;});
    s.step(CFG.dt,cmds);previousHeld=held.slice();
  };
  const advance=(seconds,held=[false,false])=>{
    for(let i=0;i<Math.ceil(seconds/CFG.dt);i++)tick(held);
  };
  const until=(predicate,held,seconds,message)=>{
    for(let i=0;i<Math.ceil(seconds/CFG.dt)&&!predicate();i++)tick(held);
    assert(predicate(),message);
  };
  const turnFor=(h,point)=>{
    const delta=Math.atan2(point.z-h.z,point.x-h.x)-Math.atan2(h.dz,h.dx);
    const shortest=Math.atan2(Math.sin(delta),Math.cos(delta));
    return Math.abs(shortest)>CFG.hero.turnRate*CFG.dt*.55?Math.sign(shortest):0;
  };
  const face=(id,point,held)=>{
    for(let i=0;i<180&&turnFor(s.heroes[id],point);i++){
      const turns=[0,0];turns[id]=turnFor(s.heroes[id],point);tick(held,turns);
    }
    assert.equal(turnFor(s.heroes[id],point),0,'ручные клавиши должны довернуть оружие к выбранной линии');
  };
  return {tick,advance,until,turnFor,face,turnFrames};
}

test('После раннего удержания урок проходится с новых посадочных мест обычной батареей и ручным вводом',()=>{
  const s=new Simulation(93,{tutorial:true}),keys=tutorialKeyboardLoop(s);
  // Isolate combat from the transport animation, using its actual authored
  // disembarkation targets instead of the legacy diagnostic combat spawns.
  for(const h of s.heroes){const pad=s.getLevel().operation.boarding[h.id];Object.assign(h,{x:pad.x,z:pad.z,px:pad.x,pz:pad.z});}
  const crewHP=s.heroes.map(hero=>hero.hp),coreHP=s.core.hp;
  assert(s.tutorial?.active,'учебный режим должен подключаться к настоящей симуляции');

  keys.advance(4,[true,false]);
  assert.equal(s.tutorial.stage,'catch');assert.equal(s.tutorial.waitReason,'cooldown');
  assert(!s.heroes[0].active&&s.heroes[0].cooldown>0,'раннее удержание честно истощает батарею');
  assert.equal(s.enemies.length,1);assert.equal(s.tutorial.shotsFired,0);
  const enemy=s.enemies[0],origin={x:enemy.x,z:enemy.z};
  keys.face(0,enemy,[false,false]);keys.face(1,enemy,[false,false]);
  keys.until(()=>enemy.state==='aim',[false,false],4,'отпускание и восстановление разрешают новую атаку без F-ready');
  const firstAimAt=s.time;
  keys.until(()=>!!s.heroes[1].slot,[true,true],3,'полной батареи хватает на удержание с начала дальнего телеграфа');
  assert(s.time-firstAimAt>2,'новая высадка действительно проверяет длинный перелёт');
  assert.deepEqual(s.tutorial.captures,[1,0]);
  assert.equal(s.tutorial.loadedHeroId,1);assert.equal(s.tutorial.shotsFired,1);

  // P2 was already holding the key at delivery. Holding must not spend the
  // charge: the player has time to read its indicator and choose the moment.
  keys.advance(CFG.hero.receiveTime+.2,[true,true]);
  assert(s.heroes[1].slot,'уже зажатая клавиша не должна выпускать полученный заряд');
  assert.deepEqual(s.tutorial.manualReleases,[0,0]);assert.equal(s.tutorial.shotsFired,1);
  keys.face(1,enemy,[true,true]);
  keys.tick([true,false]);keys.advance(.15,[true,false]);keys.tick([true,true]);
  assert.equal(s.heroes[1].slot,null,'новое нажатие той же клавиши должно выпустить заряд');
  keys.until(()=>s.tutorial.successfulReturns===1,[false,false],2,'ответ P2 должен попасть в учебного стрелка');
  assert.equal(enemy.hp,15);assert.equal(s.tutorial.stage,'swap');
  assert.equal(s.tutorial.catcherId,1);assert.equal(s.tutorial.receiverId,0);
  assert.deepEqual(s.tutorial.manualReleases,[0,1]);assert.deepEqual(s.tutorial.hits,[0,1]);

  keys.until(()=>enemy.state==='aim'&&enemy.targetKey===1,[false,false],5,'после смены ролей учитель ждёт реальную батарею P2');
  keys.until(()=>!!s.heroes[0].slot,[false,true],3,'после смены ролей P2 должен передать заряд P1');
  assert.deepEqual(s.tutorial.captures,[1,1]);assert.equal(s.tutorial.loadedHeroId,0);
  keys.advance(CFG.hero.receiveTime+.2,[false,true]);keys.face(0,enemy,[false,true]);keys.tick([true,true]);
  assert.equal(s.heroes[0].slot,null);
  keys.until(()=>s.tutorial.stage==='practice',[false,false],2,'второй ответ должен открыть закрепление в том же секторе');

  assert.equal(s.room,0);assert.equal(s.phase,'combat');assert(!s.tutorial.completed);assert(enemy.dead);
  assert.deepEqual(s.tutorial.manualReleases,[1,1]);assert.deepEqual(s.tutorial.hits,[1,1]);
  assert.deepEqual(s.tutorial.overloads,[0,0]);assert.equal(s.tutorial.shotsFired,2);
  assert.equal(s.stats.catches,2);assert.equal(s.stats.redirects,2);assert.equal(s.stats.kills,1);
  assert.deepEqual(s.heroes.map(hero=>hero.hp),crewHP);assert.equal(s.core.hp,coreHP);assert.equal(s.stats.heroHits,0);
  assert.equal(enemy.x,origin.x);assert.equal(enemy.z,origin.z);
  assert(keys.turnFrames.every(n=>n>0),'оба ответа должны использовать ручные клавиши поворота');

  const introEndedAt=s.time;
  keys.until(()=>s.enemies.some(e=>!e.dead),[false,false],4,'следующая волна должна появиться без смены арены');
  const firstSpawnAt=s.time;
  assert(firstSpawnAt-introEndedAt>=tutorialEncounterAt(0).wavePause+CFG.spawnTelegraph-CFG.dt*2);
  assert.equal(s.enemies.filter(e=>!e.dead).length,1,'сначала появляется только первое обычное подкрепление');
  assert.equal(s.room,0);assert.equal(s.phase,'combat');assert.equal(s.waveIndex,2);
  assert(!s.events.some(e=>e.t==='encounterComplete'));
  const moved=new Set();
  const payloads=[null,null],targets=[null,null];
  for(let i=0;i<60*45&&s.phase==='combat';i++){
    const alive=s.enemies.filter(e=>!e.dead),held=[false,false],turns=[0,0];
    for(const h of s.heroes){
      if(h.slot){
        const received=payloads[h.id]!==h.slot;
        if(received||!targets[h.id]||targets[h.id].dead)targets[h.id]=alive.slice().sort((a,b)=>a.hp-b.hp||a.id-b.id)[0];
        const target=targets[h.id];
        if(target){
          const travel=Math.hypot(target.x-h.x,target.z-h.z)/CFG.proj.returnSpeed;
          const point={x:target.x+(target.x-target.px)/CFG.dt*travel,z:target.z+(target.z-target.pz)/CFG.dt*travel};
          turns[h.id]=keys.turnFor(h,point);
          held[h.id]=!received&&!h.actionHeld&&h.chargeReadyT<=1e-8&&!turns[h.id];
        }
      }else{
        const threat=alive.find(e=>e.targetKey===h.id)||alive[0];
        const incoming=s.projectiles.filter(p=>!p.dead&&p.faction!=='friendly'&&
          segCircle(p.x,p.z,p.vx*.8,p.vz*.8,CFG.hero.catchRange+CFG.hero.deviceOff,h.x,h.z,CFG.hero.radius)!==null)
          .sort((a,b)=>Math.hypot(a.x-h.x,a.z-h.z)-Math.hypot(b.x-h.x,b.z-h.z))[0];
        const point=incoming??threat;
        if(point){
          turns[h.id]=keys.turnFor(h,point);
          held[h.id]=!!incoming&&!h.needsRelease&&h.cooldown===0&&h.stun<=0;
        }
      }
      payloads[h.id]=h.slot;
    }
    keys.tick(held,turns);
    for(const enemy of alive)if(Math.hypot(enemy.x-enemy.anchor.x,enemy.z-enemy.anchor.z)>.1)moved.add(enemy.id);
    if(s.tutorial.practiceKills<2){assert.equal(s.room,0);assert.equal(s.phase,'combat');}
  }
  assert.equal(s.phase,'route');assert.equal(s.room,0);assert.equal(s.tutorial.stage,'done');
  assert(s.tutorial.completed);assert.equal(s.tutorial.practiceKills,2);assert.equal(s.stats.kills,3);
  assert.deepEqual(s.tutorial.overloads,[0,0]);assert(s.tutorial.manualReleases.every(n=>n>=1));
  assert(moved.size>=1,'подкрепление действительно перемещалось во время боя');
  assert.equal(s.tutorial.practiceEnemyIds.length,2);

  const decision=(seat,action,extra={})=>s.runCommand(seat,{action,version:s.roomVersion,choiceVersion:s.run.choiceVersion,...extra});
  claimPendingUpgrades(s);
  assert(decision(0,'select',{nodeId:'power_yard'}).ok);
  assert(decision(0,'ready',{ready:true}).ok);assert.equal(s.phase,'route');
  assert(decision(1,'ready',{ready:true}).ok);
  keys.until(()=>s.room===1,[false,false],RUN_TRAVEL_TIME+.1,'переход разрешён после обеих волн и готовности двоих');
  assert(!s.tutorial.active);assert(!s.tutorial.safeRules);
  s.reset();assert.equal(s.room,0);assert.equal(s.tutorial.stage,'catch');assert.equal(s.waveIndex,0);
  assert.equal(s.tutorial.waitReason,null);assert.deepEqual(s.tutorial.captures,[0,0]);
  assert.equal(s.tutorial.practiceKills,0);assert.deepEqual(s.tutorial.practiceEnemyIds,[]);
});

test('tutorial:false и режим по умолчанию сохраняют обычный AI и расход поля',()=>{
  for(const options of [undefined,{tutorial:false}]){
    const s=new Simulation(94,options),keys=tutorialKeyboardLoop(s);
    assert(!s.tutorial?.active);assert(!s.tutorial?.safeRules);
    const charge=s.heroes[0].charge;
    keys.advance(.5,[true,false]);
    assert(s.heroes[0].charge<charge,'в обычном режиме удержание поля тратит заряд');
    keys.until(()=>s.events.some(e=>e.t==='enemyFire'),[false,false],15,
      'обычный стрелок должен атаковать без учебного подтверждения готовности');
  }
});

console.log('\n'+passed+'/'+total+' tutorial checks passed');
if(passed!==total)process.exitCode=1;
