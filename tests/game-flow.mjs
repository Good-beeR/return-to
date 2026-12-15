import assert from 'node:assert/strict';
import { Game } from '../src/game.js';
import { Input } from '../src/input.js';
import { Simulation } from './support/combat-simulation.mjs';
import { Simulation as FullSimulation } from '../src/simulation.js';
import { CFG } from '../src/config.js';
import { RUN_TRAVEL_TIME } from '../src/run.js';
import { claimPendingUpgrades } from './support/loadout-fixture.mjs';

let flowPassed=0,flowTotal=0;
function flowTest(name,fn){
  flowTotal++;
  try{withFlowDOM(fn);flowPassed++;console.log(`PASS FLOW${flowTotal} ${name}`);}
  catch(error){console.error(`FAIL FLOW${flowTotal} ${name}: ${error.stack}`);}
}
function withFlowDOM(fn){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'document'),elements=new Map();
  const document={getElementById(id){
    if(!elements.has(id)){
      const classes=new Set();
      elements.set(id,{style:{},classList:{add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name)}});
    }
    return elements.get(id);
  }};
  Object.defineProperty(globalThis,'document',{value:document,configurable:true});
  try{return fn(document);}
  finally{if(descriptor)Object.defineProperty(globalThis,'document',descriptor);else delete globalThis.document;}
}
function flowDecision(sim,seat,action,extra={}){
  return sim.runCommand(seat,{action,version:sim.roomVersion,choiceVersion:sim.run.choiceVersion,...extra});
}
function createFlowGame(phase='combat'){
  const sim=new Simulation(41),counts={effects:0,suspend:0,resume:0},sounds=[];
  if(phase!=='combat'){
    sim.waveIndex=sim.getEncounter().waves.length;sim.enemies=[];sim.spawnQueue=[];sim.updateWaves(CFG.dt);
    claimPendingUpgrades(sim);
    assert(flowDecision(sim,0,'select',{nodeId:'power_yard'}).ok);
    assert(flowDecision(sim,0,'ready').ok);
    if(phase==='travel'){assert(flowDecision(sim,1,'ready').ok);sim.step(.4,[]);}
  }
  sim.events=[];
  const input=Object.assign(Object.create(Input.prototype),{
    active:true,keys:new Set(['KeyW','KeyF']),pressed:new Set(['KeyF']),pendingActions:[true,true],
    blockedPads:[false,false],gpPrev:[{},{}],padAssignments:new Map()
  });
  const game=Object.assign(Object.create(Game.prototype),{
    sim,input,online:null,phase:'playing',acc:.05,lastT:0,restartT:.3,
    audio:{suspend(){counts.suspend++;},resume(){counts.resume++;},play(name){sounds.push(name);}},
    renderer:{resetEffects(){counts.effects++;}},
    ui:{bannerT:2,toastT:2,toast(){}}
  });
  return {game,sim,input,counts,sounds};
}
function assertFlowInputCleared(input){
  assert.equal(input.keys.size,0);assert.equal(input.pressed.size,0);
  assert.deepEqual(input.pendingActions,[false,false]);assert.deepEqual(input.blockedPads,[true,true]);
}
function persistentFlowState(sim){
  return JSON.stringify({room:sim.room,roomVersion:sim.roomVersion,time:sim.time,team:sim.team,core:sim.core,
    stats:sim.stats,completed:sim.run.completed,parts:sim.run.parts,scrap:sim.run.scrap,result:sim.run.result,selectedNodeId:sim.run.selectedNodeId});
}

flowTest('Локальная пауза снимает готовность на маршруте без потери решения и добычи',document=>{
  const {game,sim,input,counts}=createFlowGame('route'),before=persistentFlowState(sim);
  assert.deepEqual(sim.run.ready,[true,false]);game.pause();
  assert.equal(game.phase,'paused');assert.equal(sim.phase,'route');assert.deepEqual(sim.run.ready,[false,false]);
  assert.equal(persistentFlowState(sim),before);assertFlowInputCleared(input);assert.equal(input.active,false);
  assert(document.getElementById('pause').classList.contains('show'));assert.equal(counts.suspend,1);
  game.resume();
  assert.equal(game.phase,'playing');assert.equal(sim.phase,'route');assert.deepEqual(sim.run.ready,[false,false]);
  assert.equal(persistentFlowState(sim),before);assertFlowInputCleared(input);assert.equal(game.acc,0);
  assert(!document.getElementById('pause').classList.contains('show'));assert.equal(counts.resume,1);
});

flowTest('Пауза во время отъезда возвращает маршрут и не продолжает таймер после resume',()=>{
  const {game,sim,input}=createFlowGame('travel'),before=persistentFlowState(sim);
  assert(sim.run.travelT<RUN_TRAVEL_TIME&&sim.run.travelT>0);game.pause();
  assert.equal(game.phase,'paused');assert.equal(sim.phase,'route');assert.equal(sim.run.travelT,0);
  assert.deepEqual(sim.run.ready,[false,false]);assert.equal(persistentFlowState(sim),before);assertFlowInputCleared(input);
  game.resume();sim.step(RUN_TRAVEL_TIME+1,[]);
  assert.equal(sim.phase,'route');assert.equal(persistentFlowState(sim),before);assert.deepEqual(sim.run.ready,[false,false]);
});

flowTest('Справка отменяет готовность и отъезд так же, как общая пауза',()=>{
  for(const phase of ['route','travel']){
    const {game,sim,input,counts}=createFlowGame(phase),before=persistentFlowState(sim);
    game.setHelp(true);
    assert.equal(game.phase,'help');assert.equal(sim.phase,'route');assert.equal(sim.run.travelT,0);
    assert.deepEqual(sim.run.ready,[false,false]);assert.equal(persistentFlowState(sim),before);
    assertFlowInputCleared(input);assert.equal(input.active,false);assert.equal(counts.suspend,1);
    game.setHelp(false);
    assert.equal(game.phase,'playing');assert.equal(sim.phase,'route');assert.equal(game.acc,0);assert.equal(counts.resume,1);
    assert.deepEqual(sim.run.ready,[false,false]);assert.equal(persistentFlowState(sim),before);
  }
});

flowTest('Пауза и справка во время боя сохраняют здоровье, время и состояние движения',()=>{
  for(const mode of ['pause','help']){
    const {game,sim,input}=createFlowGame();sim.heroes[0].hp=13;sim.core.hp=48;sim.time=123;sim.stats.time=123;
    sim.heroes[0].drive.vx=2.5;sim.heroes[1].releaseT=1.5;
    sim.heroes[1].slot={kind:'orb',baseDamage:25,combo:0};
    const before=JSON.stringify(sim);
    if(mode==='pause')game.pause();else game.setHelp(true);
    assert.equal(sim.phase,'combat');assert.equal(JSON.stringify(sim),before);assertFlowInputCleared(input);
    if(mode==='pause')game.resume();else game.setHelp(false);
    assert.equal(game.phase,'playing');assert.equal(sim.phase,'combat');assert.equal(JSON.stringify(sim),before);
  }
});

flowTest('Game очищает удержание и нажатие при переходе из маршрута в отъезд и новый бой',()=>{
  const {game,sim,input,counts}=createFlowGame('route');
  const command={action:'ready',ready:true,version:sim.roomVersion,choiceVersion:sim.run.choiceVersion};
  game.expeditionCommand(1,command);
  assert.equal(sim.phase,'travel');assertFlowInputCleared(input);assert.equal(game.hitstop,undefined);assert.equal(game.restartT,0);
  assert.equal(counts.effects,1);
  input.keys.add('KeyF');input.pressed.add('KeyF');input.pendingActions[0]=true;
  const previousPhase=sim.phase,previousVersion=sim.roomVersion;
  sim.step(RUN_TRAVEL_TIME+.01,[]);
  assert(game.syncSimulationPhase(previousPhase,previousVersion));
  assert.equal(sim.phase,'combat');assertFlowInputCleared(input);assert.equal(counts.effects,2);
  assert(sim.heroes.every(hero=>!hero.active&&!hero.slot&&hero.drive.vx===0&&hero.drive.vz===0));
});

flowTest('Смена экземпляра той же арены очищает ввод, обычный кадр не съедает новые клавиши',()=>{
  const {game,sim,input,counts}=createFlowGame();const previousVersion=sim.roomVersion;
  sim.loadRoom(0,true);
  assert(game.syncSimulationPhase('combat',previousVersion));assertFlowInputCleared(input);assert.equal(counts.effects,1);
  input.keys.add('KeyD');input.pressed.add('KeyD');
  assert.equal(game.syncSimulationPhase('combat',sim.roomVersion),false);
  assert(input.keys.has('KeyD'));assert(input.pressed.has('KeyD'));assert.equal(counts.effects,1);
});

flowTest('Сетевые pause и help делегируются серверному контроллеру без локальной мутации',()=>{
  const {game,sim}=createFlowGame('travel'),calls=[];const before=JSON.stringify(sim);
  game.online={active:true,pause(){calls.push('pause');},help(show){calls.push('help:'+show);}};
  game.pause();game.setHelp(true);
  assert.deepEqual(calls,['pause','help:true']);assert.equal(JSON.stringify(sim),before);
});

flowTest('Работа → посадка сохраняет непрерывный ввод и эффекты, очищая только новые действия',()=>{
  const {game,sim,input,counts}=createFlowGame();
  sim.operation={phase:'boarding',revision:4};input.pendingInteractions=[true,true];input.pendingSupports=[true,true];
  input.pressed.add('Digit1');input.pressed.add('KeyG');
  assert(game.syncSimulationPhase('combat',sim.roomVersion,{phase:'working',revision:3}));
  assert(input.keys.has('KeyW'));assert(input.keys.has('KeyF'));assert.equal(input.pendingActions[0],true);
  assert.deepEqual(input.pendingInteractions,[false,false]);assert.deepEqual(input.pendingSupports,[false,false]);
  assert(!input.pressed.has('Digit1'));assert(!input.pressed.has('KeyG'));assert.equal(counts.effects,0);
  assert.equal(game.syncSimulationPhase('combat',sim.roomVersion,{phase:'boarding',revision:4}),false);
});

flowTest('Принятая посадка очищает весь ввод перед движением сборщика',()=>{
  const {game,sim,input,counts}=createFlowGame();sim.operation={phase:'departing',revision:5};
  assert(game.syncSimulationPhase('combat',sim.roomVersion,{phase:'boarding',revision:4}));
  assertFlowInputCleared(input);assert.equal(counts.effects,1);
});

flowTest('Попадания, взрывы и recoil feedback не изменяют локальные часы и физическое состояние',()=>{
  const raf=Object.getOwnPropertyDescriptor(globalThis,'requestAnimationFrame');
  Object.defineProperty(globalThis,'requestAnimationFrame',{value:()=>1,configurable:true});
  try{
    const baseline=createFlowGame(),feedback=createFlowGame(),effects=[];
    for(const {game,input} of [baseline,feedback]){
      input.clear();input.pollGamepads=()=>[];game.acc=0;game.lastT=0;game.restartT=0;
      game.audio.update=()=>{};game.ui.update=()=>{};game.renderer.sync=()=>{};
      for(const name of ['impact','burst','poof','scrap','ring','flash','addShake'])game.renderer[name]=(...args)=>effects.push({name,args});
    }
    const events=[{t:'hitEnemy',x:0,z:0,faction:'friendly'},{t:'explosion',x:0,z:0,radius:2,faction:'friendly'},
      {t:'enemyDie',x:0,z:0},{t:'heroStun',x:0,z:0},{t:'objectiveHit',x:1,z:2,remainingHits:0},
      {t:'objectiveBlocked',x:1,z:2},{t:'objectiveComplete',kind:'clamps'},{t:'shieldReady',x:0,z:0}];
    for(let i=1;i<=20;i++){
      feedback.game.dispatch(events);
      baseline.game.loop(i*1000/60);feedback.game.loop(i*1000/60);
    }
    assert.ok(baseline.sim.time>.3);assert.equal(feedback.sim.time,baseline.sim.time);
    assert.equal(JSON.stringify(feedback.sim),JSON.stringify(baseline.sim));
    assert.equal(feedback.game.hitstop,undefined);
    assert.equal(effects.filter(effect=>effect.name==='addShake').length,60);
    assert.ok(effects.some(effect=>effect.name==='burst'));assert.ok(feedback.sounds.includes('explosion'));
  }finally{if(raf)Object.defineProperty(globalThis,'requestAnimationFrame',raf);else delete globalThis.requestAnimationFrame;}
});

flowTest('Луч перехвата использует направления момента события после поворота обоих роботов',()=>{
  const {game,sim}=createFlowGame(),beams=[];
  sim.heroes[0].dx=0;sim.heroes[0].dz=-1;sim.heroes[1].dx=0;sim.heroes[1].dz=1;
  Object.assign(game.renderer,{beam:(...args)=>beams.push(args),impact(){},burst(){}});
  const event={t:'catch',x:2,z:3,catcher:0,receiver:1,hx:1,hz:2,tx:4,tz:5,hdx:1,hdz:0,tdx:-1,tdz:0};
  game.dispatch([event]);
  assert.deepEqual(beams[0].slice(0,4),[1+CFG.hero.deviceOff,2,4-CFG.hero.deviceOff,5]);
});

flowTest('Передача, поглощение и автосброс получают разные визуальные сигналы',()=>{
  const {game}=createFlowGame(),marks=[],absorbed=[],beams=[];
  Object.assign(game.renderer,{beam:(...args)=>beams.push(args),impact:(x,z,c,m,y,mark)=>marks.push(mark?.t??null),burst(){}});
  game.ui.absorbedFeedback=hero=>absorbed.push(hero);
  const origin={x:1,z:2,dx:1,dz:0,hero:0};
  game.dispatch([{...origin,t:'catchAbsorbed'},
    {...origin,t:'catch',catcher:0,receiver:1,hx:1,hz:2,tx:4,tz:5,hdx:1,hdz:0,tdx:-1,tdz:0},
    {...origin,t:'release',automatic:true},{...origin,t:'release',automatic:false}]);
  assert.deepEqual(absorbed,[0]);assert.equal(beams.length,1);
  assert.deepEqual(marks,[null,'catch',null,'release']);
});


flowTest('Начальная карта принадлежит меню и не шагает симуляцию, пока игроки осматривают маршрут',document=>{
  const raf=Object.getOwnPropertyDescriptor(globalThis,'requestAnimationFrame');
  Object.defineProperty(globalThis,'requestAnimationFrame',{value:()=>1,configurable:true});
  try{
    const {game,sim,input}=createFlowGame(),updates=[];
    game.phase='menu';game.startMapOpen=false;input.active=false;
    game.expeditionUI={update:options=>updates.push(options),reset(){}};
    input.pollGamepads=()=>[];game.audio.update=()=>{};game.renderer.sync=()=>{};
    const before=JSON.stringify(sim);
    assert.equal(game.openStartMap(),true);assert.equal(game.phase,'menu');assert.equal(game.startMapOpen,true);
    for(let i=1;i<=20;i++)game.loop(i*1000/60);
    assert.equal(JSON.stringify(sim),before);assert.equal(input.active,false);
    assert(updates.every(update=>update.intro&&update.visible&&update.onlineSeat===null));
    assert(!document.getElementById('menu').classList.contains('show'));
  }finally{if(raf)Object.defineProperty(globalThis,'requestAnimationFrame',raf);else delete globalThis.requestAnimationFrame;}
});

flowTest('Возврат с начальной карты не сбрасывает мир и не отправляет команд экспедиции',document=>{
  const {game,sim,input}=createFlowGame();let resets=0;
  game.phase='menu';game.startMapOpen=false;game.expeditionUI={update(){},reset(){resets++;}};
  const before=JSON.stringify(sim);game.openStartMap();assert.equal(game.closeStartMap(),true);
  assert.equal(game.startMapOpen,false);assert.equal(game.phase,'menu');assert.equal(JSON.stringify(sim),before);
  assert.equal(resets,1);assert.equal(input.active,false);assert(document.getElementById('menu').classList.contains('show'));
  assert.equal(game.closeStartMap(),false);assert.equal(game.launchFromMap(),false);
});

flowTest('В путь запускает один новый crash encounter, даже если предыдущий мир находился дальше по маршруту',()=>{
  const {game,input}=createFlowGame();const sim=new FullSimulation(817,{tutorial:true,operations:true});
  sim.loadNode('nav_wreck');sim.run.parts=['power'];sim.core.hp=25;game.sim=sim;game.phase='menu';game.startMapOpen=false;
  let resets=0;const reset=sim.reset.bind(sim);sim.reset=()=>{resets++;return reset();};
  game.renderer.setArtMotion=()=>{};game.ui.reset=()=>{};game.ui.banner=()=>{};
  game.expeditionUI={update(){},reset(){}};game.operationUI={reset(){}};
  assert.equal(game.openStartMap(),true);assert.equal(resets,0);
  assert.equal(game.launchFromMap(),true);assert.equal(resets,1);
  assert.equal(game.phase,'playing');assert.equal(game.startMapOpen,false);assert.equal(input.active,true);
  assert.equal(sim.run.currentNodeId,'crash');assert.equal(sim.operation.phase,'arriving');assert.equal(sim.tutorial.active,true);
  assert.deepEqual(sim.run.completed,[]);assert.deepEqual(sim.run.parts,[]);assert.equal(sim.run.scrap,0);assert.equal(sim.core.hp,sim.core.max);
  assert.equal(game.launchFromMap(),false);assert.equal(resets,1);
});

flowTest('Локальные controls начальной карты не запускают и не перезапускают сетевую комнату',()=>{
  const {game,sim}=createFlowGame();game.phase='menu';game.startMapOpen=true;
  const calls=[];game.online={active:true,restart(){calls.push('restart');}};
  const before=JSON.stringify(sim);
  assert.equal(game.openStartMap(),false);assert.equal(game.launchFromMap(),false);assert.equal(game.closeStartMap(),false);
  assert.deepEqual(calls,[]);assert.equal(JSON.stringify(sim),before);
});

flowTest('Кнопка умения ставит обычный input edge и проверяет место, стадию и актуальность',()=>{
  const {game,sim,input}=createFlowGame();input.clear();input.active=true;
  const stamp={roomVersion:sim.roomVersion,revision:sim.operation?.revision??0};
  assert.equal(game.abilityAction(0,stamp),true);
  assert.equal(input.commands()[0].abilityPressed,true);
  assert.equal(sim.heroes[0].ability.activation,0,'UI must not run gameplay directly');
  assert.equal(game.abilityAction(0,{...stamp,roomVersion:stamp.roomVersion-1}),false);
  game.online={active:true,client:{seat:1}};
  assert.equal(game.abilityAction(0,stamp),false);assert.equal(game.abilityAction(1,stamp),true);
  input.commands();assert.equal(input.commands()[0].abilityPressed,true,'online layout sends the local seat through layout zero');
  game.phase='paused';assert.equal(game.abilityAction(1,stamp),false);
});

console.log(`\n${flowPassed}/${flowTotal} game flow checks passed`);
if(flowPassed!==flowTotal)process.exitCode=1;
