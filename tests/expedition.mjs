import assert from 'node:assert/strict';
import { Simulation } from './support/combat-simulation.mjs';
import { CFG } from '../src/config.js';
import { LEVELS, getLevelDef } from '../src/levels.js';
import { getEncounterDef } from '../src/encounters.js';
import { RUN_NODES, PARTS, RUN_REPAIR, RUN_TRAVEL_TIME, getRunNode, getRunChoices, getRunProgress } from '../src/run.js';
import { routeTo, tacticalGoal } from '../src/tactics.js';
import { claimPendingUpgrades } from './support/loadout-fixture.mjs';

const expeditionIdle=[{mx:0,mz:0,catch:false},{mx:0,mz:0,catch:false}];
let expeditionPassed=0,expeditionTotal=0;
function expeditionTest(name,fn){
  expeditionTotal++;
  try{fn();expeditionPassed++;console.log(`PASS RUN${expeditionTotal} ${name}`);}
  catch(error){console.error(`FAIL RUN${expeditionTotal} ${name}: ${error.stack}`);}
}
function runDecision(sim,seat,action,extra={}){
  return sim.runCommand(seat,{action,version:sim.roomVersion,choiceVersion:sim.run.choiceVersion,...extra});
}
// These fixtures intentionally skip combat, whose rules have their own tests.
// They exercise the real completion, command and loading paths of an expedition.
function finishEncounter(sim){
  sim.enemies=[];sim.spawnQueue=[];sim.waveIndex=sim.getEncounter().waves.length;
  sim.updateWaves(CFG.dt);
}
function routeFixture(){const sim=new Simulation(71);finishEncounter(sim);assert.equal(sim.phase,'route');claimPendingUpgrades(sim);return sim;}
function chooseAndDepart(sim,nodeId){
  claimPendingUpgrades(sim);
  assert(runDecision(sim,0,'select',{nodeId}).ok);
  assert(runDecision(sim,0,'ready',{ready:true}).ok);
  assert.equal(sim.phase,'route');
  assert(runDecision(sim,1,'ready',{ready:true}).ok);
  assert.equal(sim.phase,'travel');
  sim.step(RUN_TRAVEL_TIME+.01,expeditionIdle);
  assert.equal(sim.phase,'combat');assert.equal(sim.run.currentNodeId,nodeId);
}

expeditionTest('Все четыре маршрута ведут через пять встреч к запуску с двумя деталями',()=>{
  for(const power of ['power_yard','power_foundry'])for(const service of ['service_depot','scrap_exchange']){
    const sim=new Simulation(71),path=['crash',power,service,'nav_wreck','launch'];
    for(let i=0;i<path.length;i++){
      assert.equal(sim.run.currentNodeId,path[i]);
      finishEncounter(sim);
      if(i<path.length-1){assert.equal(sim.phase,'route');chooseAndDepart(sim,path[i+1]);}
      else assert.equal(sim.phase,'victory');
    }
    assert.deepEqual(sim.run.completed,path);
    assert.deepEqual(sim.run.parts,['power','navigation']);
    assert.equal(sim.run.scrap,path.reduce((sum,id)=>sum+getRunNode(id).reward.scrap,0));
    assert.deepEqual(getRunProgress(sim.run),{completed:5,total:5,parts:2,partsTotal:2});
    assert.equal(sim.events.filter(event=>event.t==='victory').length,1);
  }
});

expeditionTest('Загрузка и повторная зачистка не дублируют награду или ремонт',()=>{
  const sim=new Simulation(71);sim.heroes.forEach(h=>h.hp=25);sim.core.hp=40;
  finishEncounter(sim);
  assert.deepEqual(sim.heroes.map(h=>h.hp),[29,29]);assert.equal(sim.core.hp,48);assert.equal(sim.run.scrap,5);
  assert.deepEqual(sim.run.result,{nodeId:'crash',name:getRunNode('crash').name,scrap:5,part:null,teamRepair:8,heroRepair:[4,4],coreRepair:8,final:false});
  const result=JSON.stringify(sim.run.result);
  for(let i=0;i<100;i++){sim.updateWaves(CFG.dt);sim.step(CFG.dt,expeditionIdle);}
  assert.equal(JSON.stringify(sim.run.result),result);assert.equal(sim.run.scrap,5);
  assert.equal(sim.events.filter(event=>event.t==='encounterComplete').length,1);
  sim.loadRoom(0);assert.deepEqual(sim.heroes.map(h=>h.hp),[29,29]);assert.equal(sim.core.hp,48);
  finishEncounter(sim);assert.equal(sim.run.scrap,5);assert.deepEqual(sim.heroes.map(h=>h.hp),[29,29]);assert.equal(sim.core.hp,48);
  assert.deepEqual(sim.run.completed,['crash']);assert.equal(sim.run.result.scrap,0);
});

expeditionTest('Ремонтный двор даёт фактический ремонт, а альтернативный двор — лом',()=>{
  const workshop=new Simulation(3);workshop.loadNode('service_depot');workshop.heroes[0].hp=41;workshop.core.hp=73;
  finishEncounter(workshop);
  assert.deepEqual(workshop.heroes.map(h=>h.hp),[50,50]);assert.equal(workshop.core.hp,93);
  assert.deepEqual(workshop.run.result.heroRepair,[9,0]);
  assert.equal(workshop.run.result.teamRepair,9);assert.equal(workshop.run.result.coreRepair,20);
  const salvage=new Simulation(3);salvage.loadNode('scrap_exchange');salvage.heroes[0].hp=41;salvage.core.hp=73;
  finishEncounter(salvage);
  assert.deepEqual(salvage.heroes.map(h=>h.hp),[41,50]);assert.equal(salvage.core.hp,73);
  assert.equal(salvage.run.scrap,13);assert.equal(salvage.run.result.teamRepair,0);
  assert.equal(salvage.room,workshop.room);
});

expeditionTest('Станция сначала чинит наиболее повреждённого робота, затем делит остаток',()=>{
  for(const [hp,expected] of [
    [[42,10],[0,8]],[[10,42],[8,0]],[[12,16],[6,2]],[[16,13],[2,6]],
    [[12.5,16],[5.75,2.25]],[[48,49],[2,1]],[[50,50],[0,0]]
  ]){
    const sim=new Simulation(71);sim.heroes.forEach((h,i)=>h.hp=hp[i]);
    finishEncounter(sim);
    assert.deepEqual(sim.run.result.heroRepair,expected);
    assert.deepEqual(sim.heroes.map(h=>h.hp),hp.map((value,i)=>value+expected[i]));
    assert.equal(sim.run.result.teamRepair,expected[0]+expected[1]);
  }
});

expeditionTest('При переходе без посадки робот остаётся отключённым до первого фактического ремонта',()=>{
  for(const node of ['crash','power_yard']){
    const sim=new Simulation(71);sim.loadNode(node);
    const robot=sim.heroes[0];sim.damageHero(robot,robot.hp);assert.equal(robot.downed,true);
    finishEncounter(sim);
    if(node==='power_yard'){
      assert.equal(robot.downed,true);assert.equal(robot.hp,0);
      assert(runDecision(sim,0,'repair',{target:'atlas'}).ok);
    }
    assert.equal(robot.downed,false);assert.equal(robot.hp,node==='crash'?8:RUN_REPAIR.amount);
  }
});

expeditionTest('Ожидающие подкрепления не дают завершить встречу и получить награду',()=>{
  const sim=new Simulation(3);sim.waveIndex=sim.getEncounter().waves.length;
  sim.spawnQueue=[{type:'shooter',x:0,z:-5,t:10}];
  sim.updateWaves(CFG.dt);
  assert.equal(sim.phase,'combat');assert.deepEqual(sim.run.completed,[]);assert.equal(sim.run.scrap,0);
});

expeditionTest('Один игрок не отправляет команду, повтор готовности не меняет решение',()=>{
  const sim=routeFixture();assert(runDecision(sim,0,'select',{nodeId:'power_yard'}).ok);
  const revision=sim.run.choiceVersion;
  assert(runDecision(sim,0,'ready').ok);assert(runDecision(sim,0,'ready').ok);
  assert.deepEqual(sim.run.ready,[true,false]);assert.equal(sim.run.choiceVersion,revision);assert.equal(sim.phase,'route');
  assert(runDecision(sim,0,'ready',{ready:false}).ok);assert.deepEqual(sim.run.ready,[false,false]);
  assert(runDecision(sim,0,'ready').ok);assert(runDecision(sim,1,'ready').ok);
  assert.equal(sim.phase,'travel');assert(runDecision(sim,1,'ready').ok);
  assert.equal(sim.events.filter(event=>event.t==='departure').length,1);
  assert.equal(sim.run.choiceVersion,revision);
});

expeditionTest('Смена маршрута сбрасывает согласие и отклоняет старое подтверждение',()=>{
  const sim=routeFixture();assert(runDecision(sim,0,'select',{nodeId:'power_yard'}).ok);
  const oldChoice=sim.run.choiceVersion;
  assert(runDecision(sim,1,'ready').ok);
  assert(runDecision(sim,0,'select',{nodeId:'power_foundry'}).ok);
  assert.deepEqual(sim.run.ready,[false,false]);assert.equal(sim.run.choiceVersion,oldChoice+1);
  const result=runDecision(sim,0,'ready',{choiceVersion:oldChoice});
  assert.equal(result.ok,false);assert.equal(result.code,'choice');assert.equal(sim.phase,'route');
  assert.deepEqual(sim.run.ready,[false,false]);
});

expeditionTest('Только первый игрок выбирает маршрут и тратит общий лом',()=>{
  const sim=routeFixture();sim.heroes.forEach(h=>h.hp=25);const before=JSON.stringify([sim.run,sim.heroes]);
  assert.equal(runDecision(sim,1,'select',{nodeId:'power_yard'}).code,'host');
  for(const target of ['atlas','vector','core','team'])assert.equal(runDecision(sim,1,'repair',{target}).code,'host');
  assert.equal(runDecision(sim,2,'ready').code,'seat');
  assert.equal(JSON.stringify([sim.run,sim.heroes]),before);
});

expeditionTest('Нельзя выбрать чужую ветку, выехать без выбора или чиниться во время боя',()=>{
  const sim=routeFixture();
  assert.equal(runDecision(sim,0,'select',{nodeId:'launch'}).code,'destination');
  assert.equal(runDecision(sim,0,'ready').code,'destination');
  assert.equal(runDecision(sim,0,'ready',{ready:null}).code,'ready');
  assert.equal(runDecision(sim,0,'unknown').code,'action');
  chooseAndDepart(sim,'power_yard');sim.heroes.forEach(h=>h.hp=25);
  assert.equal(runDecision(sim,0,'repair',{target:'atlas'}).code,'phase');
  assert.deepEqual(sim.heroes.map(h=>h.hp),[25,25]);
});

expeditionTest('Ремонт ограничен HP и ломом, сбрасывает готовность и не повторяется старой командой',()=>{
  const sim=routeFixture();sim.heroes[1].hp=42;sim.core.hp=53;
  assert(runDecision(sim,0,'select',{nodeId:'power_yard'}).ok);assert(runDecision(sim,1,'ready').ok);
  const oldChoice=sim.run.choiceVersion,result=JSON.stringify(sim.run.result);
  assert(runDecision(sim,0,'repair',{target:'vector'}).ok);
  assert.deepEqual(sim.heroes.map(h=>h.hp),[50,50]);assert.equal(sim.core.hp,53);assert.equal(sim.run.scrap,5-RUN_REPAIR.cost);
  assert.deepEqual(sim.run.ready,[false,false]);assert.equal(sim.run.choiceVersion,oldChoice+1);
  assert.equal(JSON.stringify(sim.run.result),result);
  assert.equal(runDecision(sim,0,'repair',{target:'vector',choiceVersion:oldChoice}).code,'choice');
  assert.equal(runDecision(sim,0,'repair',{target:'vector'}).code,'full');
  assert.equal(runDecision(sim,0,'repair',{target:'core'}).code,'scrap');
  sim.run.scrap=RUN_REPAIR.cost;assert(runDecision(sim,0,'repair',{target:'core'}).ok);
  assert.equal(sim.core.hp,53+RUN_REPAIR.amount);assert.equal(sim.run.scrap,0);
});

expeditionTest('Платный ремонт восстанавливает только выбранный корпус, старый пакет имеет единый лимит',()=>{
  for(const [target,expected] of [['atlas',[50,20]],['vector',[42,40]],['team',[42,40]]]){
    const sim=routeFixture();sim.heroes[0].hp=42;sim.heroes[1].hp=20;
    assert.equal(runDecision(sim,0,'repair',{target:'other'}).code,'target');
    assert(runDecision(sim,0,'repair',{target}).ok);
    assert.deepEqual(sim.heroes.map(h=>h.hp),expected);
    assert.equal(sim.run.scrap,0);
    const event=sim.events.at(-1);assert.equal(event.target,target);assert.equal(event.amount,expected[0]+expected[1]-62);
  }
});

expeditionTest('Экран маршрута замораживает бой, время и остаточную инерцию',()=>{
  const sim=new Simulation(71);sim.time=42;sim.stats.time=42;
  const hero=sim.heroes[0];hero.drive.vx=4;hero.vx=2;hero.active=true;hero.stun=.3;
  hero.slot={kind:'orb',baseDamage:25};hero.releaseT=3;hero.pendingRelease=true;
  sim.addProjectile({kind:'orb',faction:'hostile',x:0,z:0,vx:0,vz:3,baseDamage:25});
  finishEncounter(sim);
  assert.equal(hero.drive.vx,0);assert.equal(hero.vx,0);assert.equal(hero.stun,0);
  assert.equal(hero.slot,null);assert.equal(hero.active,false);assert.equal(hero.pendingRelease,false);
  assert.equal(sim.projectiles.length,0);const snapshot=JSON.stringify([sim.heroes,sim.core,sim.team,sim.stats,sim.run]);
  for(let i=0;i<180;i++)sim.step(CFG.dt,[{mx:1,mz:1,catch:true,turn:1},{mx:-1,mz:0,catch:true}]);
  assert.equal(sim.time,42);assert.equal(JSON.stringify([sim.heroes,sim.core,sim.team,sim.stats,sim.run]),snapshot);
  sim.damageCore(99,0,0);sim.damageHero(sim.heroes[0],99);
  assert.equal(JSON.stringify([sim.heroes,sim.core,sim.team,sim.stats,sim.run]),snapshot);
});

expeditionTest('Переезд переносит прогресс и HP, а старый ввод не выполняется на новой арене',()=>{
  const sim=routeFixture();sim.time=77;sim.stats.time=77;sim.heroes[1].hp=24;sim.core.hp=63;
  sim.run.scrap=9;sim.run.parts=['power'];sim.stats.catches=6;sim.nextId=35;
  assert(runDecision(sim,0,'select',{nodeId:'power_yard'}).ok);
  const oldRoom=sim.roomVersion,oldChoice=sim.run.choiceVersion;
  assert(runDecision(sim,0,'ready').ok);assert(runDecision(sim,1,'ready').ok);
  const commands=[{mx:1,mz:1,catch:true,turn:1},{mx:1,mz:1,catch:true,turn:1}];
  sim.step(RUN_TRAVEL_TIME+.01,commands);
  assert.equal(sim.roomVersion,oldRoom+1);assert.equal(sim.time,77);assert.equal(sim.stats.time,77);
  assert.deepEqual(sim.heroes.map(h=>h.hp),[50,24]);assert.equal(sim.core.hp,63);assert.equal(sim.run.scrap,9);
  assert.deepEqual(sim.run.parts,['power']);assert.deepEqual(sim.run.completed,['crash']);assert.equal(sim.stats.catches,6);assert.equal(sim.nextId,35);
  assert.equal(sim.run.result,null);assert.deepEqual(sim.run.ready,[false,false]);assert.equal(sim.run.selectedNodeId,null);
  for(const hero of sim.heroes){
    const start=sim.getLevel().heroSpawns[hero.id];
    assert.equal(hero.x,start.x);assert.equal(hero.z,start.z);assert.equal(hero.dx,0);assert.equal(hero.dz,-1);
    assert.equal(hero.active,false);assert.equal(hero.drive.vx,0);assert.equal(hero.drive.vz,0);assert.equal(hero.charge,1);
  }
  sim.step(CFG.dt,commands);assert(sim.heroes.every(hero=>!hero.active),'a held key must first be released');
  sim.step(CFG.dt,expeditionIdle);sim.step(CFG.dt,commands);assert(sim.heroes.every(hero=>hero.active));
  assert.equal(sim.runCommand(1,{action:'ready',version:oldRoom,choiceVersion:oldChoice}).code,'version');
});

expeditionTest('Отмена отъезда сохраняет решение и требует нового согласия обоих',()=>{
  const sim=routeFixture();assert(runDecision(sim,0,'select',{nodeId:'power_foundry'}).ok);
  assert(runDecision(sim,0,'ready').ok);assert(runDecision(sim,1,'ready').ok);sim.step(.4,expeditionIdle);
  const oldVersion=sim.roomVersion,oldChoice=sim.run.choiceVersion,result=JSON.stringify(sim.run.result);
  assert(sim.cancelDeparture());assert.equal(sim.phase,'route');assert.equal(sim.run.travelT,0);
  assert.deepEqual(sim.run.ready,[false,false]);assert.equal(sim.run.selectedNodeId,'power_foundry');
  assert.equal(sim.roomVersion,oldVersion);assert.equal(sim.run.choiceVersion,oldChoice);assert.equal(JSON.stringify(sim.run.result),result);
  assert.equal(sim.cancelDeparture(),false);sim.step(100,expeditionIdle);assert.equal(sim.roomVersion,oldVersion);
  assert(runDecision(sim,0,'ready').ok);assert.equal(sim.phase,'route');
  assert(runDecision(sim,1,'ready').ok);assert.equal(sim.phase,'travel');assert.equal(sim.run.travelT,RUN_TRAVEL_TIME);
});

expeditionTest('Обе детали необходимы для входа в финал и финальной победы',()=>{
  const sim=new Simulation(71);sim.loadNode('nav_wreck');finishEncounter(sim);
  assert.deepEqual(sim.run.parts,['navigation']);assert.equal(sim.phase,'route');
  assert.equal(runDecision(sim,0,'select',{nodeId:'launch'}).code,'parts');
  sim.run.parts.push('power');chooseAndDepart(sim,'launch');
  sim.run.parts=['power'];finishEncounter(sim);
  assert.notEqual(sim.phase,'victory');assert(!sim.run.completed.includes('launch'));
  sim.run.parts.push('navigation');finishEncounter(sim);
  assert.equal(sim.phase,'victory');assert(sim.run.completed.includes('launch'));
});

expeditionTest('Повторное использование шаблона получает новую версию, стены и сценарий',()=>{
  const sim=new Simulation(71);sim.loadNode('service_depot');
  const version=sim.roomVersion,firstWaves=sim.getEncounter().waves;sim.walls[4].broken=true;
  sim.heroes[0].hp=15;sim.run.scrap=8;
  sim.loadNode('scrap_exchange');
  assert.equal(sim.room,4);assert.equal(sim.roomVersion,version+1);assert.equal(sim.walls[4].broken,false);
  assert.notDeepEqual(sim.getEncounter().waves,firstWaves);assert.equal(sim.getEncounter().name,getRunNode('scrap_exchange').name);
  assert.deepEqual(sim.heroes.map(h=>h.hp),[15,50]);assert.equal(sim.run.scrap,8);
});

expeditionTest('Перезапуск очищает маршрут, груз, лом, решения и боевое состояние',()=>{
  const sim=routeFixture();sim.run.parts=['power'];sim.run.scrap=44;sim.time=300;
  sim.heroes[0].hp=15;sim.heroes[1].hp=20;assert(runDecision(sim,0,'select',{nodeId:'power_yard'}).ok);assert(runDecision(sim,1,'ready').ok);
  sim.reset();
  assert.equal(sim.phase,'combat');assert.equal(sim.run.currentNodeId,'crash');assert.equal(sim.room,0);
  assert.deepEqual(sim.run.completed,[]);assert.deepEqual(sim.run.parts,[]);assert.equal(sim.run.scrap,0);
  assert.deepEqual(sim.run.ready,[false,false]);assert.equal(sim.run.selectedNodeId,null);assert.equal(sim.run.result,null);
  assert.deepEqual(sim.heroes.map(h=>h.hp),[50,50]);assert.equal(sim.core.hp,100);assert.equal(sim.time,0);
});

expeditionTest('Каждый узел использует известную арену и волны не превышают четыре врага',()=>{
  assert.equal(RUN_NODES.length,7);assert.equal(LEVELS.length,6);
  assert.equal(new Set(LEVELS.map(level=>level.id)).size,LEVELS.length);
  for(const node of RUN_NODES){
    const encounter=getEncounterDef(node.encounterId),level=getLevelDef(encounter.levelId);assert(level);assert([0,1,2].includes(level.theme));
    for(const next of node.next)assert(getRunNode(next));
    for(const wave of encounter.waves){
      assert(wave.length>0&&wave.length<=4);
      for(const spawn of wave){assert(CFG.enemy[spawn.type]);assert(spawn.delay>=0);}
    }
  }
  assert.equal(PARTS.length,2);
});

function assertArenaPoint(level,point,radius,label){
  assert(Math.abs(point.x)+radius<level.hx,`${label}: outside x`);
  assert(Math.abs(point.z)+radius<level.hz,`${label}: outside z`);
  for(const wall of level.walls){
    const x=Math.max(wall.x-wall.hw,Math.min(wall.x+wall.hw,point.x));
    const z=Math.max(wall.z-wall.hd,Math.min(wall.z+wall.hd,point.z));
    assert(Math.hypot(point.x-x,point.z-z)>=radius-1e-8,`${label}: inside cover`);
  }
}
expeditionTest('Точки старта и появления свободны, роботы могут обойти сборщик',()=>{
  for(const node of RUN_NODES){
    const sim=new Simulation(71);sim.loadNode(node.id);const level=sim.getLevel();
    assertArenaPoint(level,sim.core,sim.core.radius,node.id+'/collector');
    for(const hero of sim.heroes){
      assertArenaPoint(level,hero,CFG.hero.radius,node.id+'/hero'+hero.id);
      assert(Math.hypot(hero.x-sim.core.x,hero.z-sim.core.z)>CFG.hero.radius+sim.core.radius);
    }
    const heroBody={...sim.heroes[0],type:'receiver',radius:CFG.hero.radius};
    assert(routeTo(sim,heroBody,sim.heroes[1]).length>0,node.id+': isolated hero spawns');
    for(const spawn of sim.getEncounter().waves.flat()){
      const profile=CFG.enemy[spawn.type];assertArenaPoint(level,spawn,profile.radius,node.id+'/'+spawn.type);
      assert(Math.hypot(spawn.x-sim.core.x,spawn.z-sim.core.z)>profile.radius+sim.core.radius);
      if(profile.providesAmmo){
        const enemy=sim.addEnemy(spawn.type,spawn.x,spawn.z);
        const goal=tacticalGoal(sim,enemy,sim.core,profile.range??profile.keepDist??profile.holdDist);
        assert(routeTo(sim,enemy,goal).length>0,node.id+': no firing position from spawn');
        sim.enemies=[];
      }
    }
  }
});

expeditionTest('Оставшийся таранщик получает работающий источник снарядов на каждой своей арене',()=>{
  for(const node of RUN_NODES){
    const sim=new Simulation(71);sim.loadNode(node.id);
    const melee=sim.getEncounter().waves.flat().find(spawn=>!CFG.enemy[spawn.type].providesAmmo);
    if(!melee)continue;
    assert(sim.emitter,node.id+': missing emitter');sim.enemies=[];sim.spawnQueue=[];
    sim.addEnemy(melee.type,melee.x,melee.z);
    for(let i=0;i<60*4;i++)sim.updateEmitter(CFG.dt);
    assert.equal(sim.projectiles.filter(projectile=>projectile.faction==='neutral').length,1,node.id);
    assert(sim.events.some(event=>event.t==='emitterFire'),node.id);
  }
});

console.log(`\n${expeditionPassed}/${expeditionTotal} expedition checks passed`);
if(expeditionPassed!==expeditionTotal)process.exitCode=1;
