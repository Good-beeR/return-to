import { NETWORK_PROTOCOL, GAMEPLAY_REVISION } from '../src/network-protocol.js';
import assert from 'node:assert/strict';
import { onlineCommand, OnlineGame } from '../src/online-game.js';
import { Game } from '../src/game.js';
import { Simulation } from '../src/simulation.js';
import { captureState } from '../src/net-state.js';
import { Input } from '../src/input.js';
import { NetworkClient } from '../src/network-client.js';

let passed=0,total=0;
function test(name,fn){
  total++;try{fn();passed++;console.log('PASS ONLINE INPUT '+total+' '+name);}
  catch(error){console.error('FAIL ONLINE INPUT '+total+' '+name+': '+error.stack);}
}
const empty=()=>({mx:0,mz:0,turn:0,aim:null,catch:false,catchPressed:false,abilityPressed:false,interactPressed:false,supportPressed:false});

test('Оба локальных набора клавиш дают одинаковую одиночную сетевую команду',()=>{
  const command={mx:1,mz:-1,turn:1,aim:null,catch:true,catchPressed:true,abilityPressed:false,interactPressed:false,supportPressed:false};
  assert.deepEqual(onlineCommand([command,empty()]),command);
  assert.deepEqual(onlineCommand([empty(),command]),command);
  assert(!Array.isArray(onlineCommand([command,empty()])));
  assert.deepEqual(command,{mx:1,mz:-1,turn:1,aim:null,catch:true,catchPressed:true,abilityPressed:false,interactPressed:false,supportPressed:false});
});
test('Смешанные клавиши ограничивают силу ввода, а противоположные направления отменяются',()=>{
  const a={...empty(),mx:1,mz:1,turn:-1,catch:true};
  const b={...empty(),mx:1,mz:-1,turn:-1,catchPressed:true,abilityPressed:false,interactPressed:false,supportPressed:false};
  assert.deepEqual(onlineCommand([a,b]),{mx:1,mz:0,turn:-1,aim:null,catch:true,catchPressed:true,abilityPressed:false,interactPressed:false,supportPressed:false});
  assert.equal(onlineCommand([{...empty(),turn:-1},{...empty(),turn:1}]).turn,0);
  assert.deepEqual(onlineCommand([]),empty());
});
test('Прямой прицел геймпада передаётся от любого локального слота и не теряет движение клавиатуры',()=>{
  const keyboard={...empty(),mx:-1,turn:1},stick={...empty(),aim:{x:.8,z:.6}};
  const command=onlineCommand([keyboard,stick]);
  assert.deepEqual(command.aim,{x:.8,z:.6});assert.equal(command.mx,-1);assert.equal(command.turn,1);
  assert.deepEqual(onlineCommand([stick,empty()]).aim,{x:.8,z:.6});
});

function frameFixture(){
  const sent=[],queue=[],presence=[],pauses=[];let reads=0,clears=0,worldClears=0,polls=0;
  const controller=Object.create(OnlineGame.prototype);
  Object.assign(controller,{
    active:true,started:true,foreground:true,localTest:false,inputTimer:null,
    sendT:0,pendingPress:false,pendingActions:[],pendingInteract:false,pendingSupport:false,pendingPause:false,roomState:{phase:'playing',players:[{connected:true,foreground:true},{connected:true,foreground:true}]},
    client:{connected:true,seat:0,sendInput(command){sent.push(structuredClone(command));return true;},
      setPresence(value){presence.push(value);return true;},setPaused(value){pauses.push(value);return true;}},
    panel:{setStatus(){},open(){},renderRoom(){}},
    game:{phase:'playing',acc:0,restartT:0,
      input:{active:true,commands(){reads++;return queue.shift()??[empty(),empty()];},clear(){clears++;queue.length=0;},clearWorldActions(){worldClears++;},pollGamepads(){polls++;return[];}},
      audio:{suspend(){},resume(){}},sim:{phase:'combat',step(){throw new Error('Client advanced Simulation');}}}
  });
  return {controller,sent,queue,presence,pauses,reads:()=>reads,clears:()=>clears,worldClears:()=>worldClears,polls:()=>polls};
}

function withIntervalClock(fn){
  const descriptors=['setInterval','clearInterval'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]);
  let nextId=1;const jobs=new Map();
  Object.defineProperties(globalThis,{
    setInterval:{value:(callback,delay)=>{const id=nextId++;jobs.set(id,{callback,delay});return id;},configurable:true},
    clearInterval:{value:id=>jobs.delete(id),configurable:true}
  });
  try{return fn({jobs,tick:()=>{for(const job of [...jobs.values()])job.callback();}});}
  finally{for(const [key,descriptor] of descriptors)Object.defineProperty(globalThis,key,descriptor);}
}

class EventSurface{
  constructor(){this.listeners=new Map();this.hidden=false;this.focused=true;this.elements=new Map();}
  addEventListener(type,fn){if(!this.listeners.has(type))this.listeners.set(type,[]);this.listeners.get(type).push(fn);}
  emit(type,values={}){for(const fn of this.listeners.get(type)||[])fn({preventDefault(){},repeat:false,...values});}
  hasFocus(){return this.focused;}
  getElementById(id){
    if(!this.elements.has(id))this.elements.set(id,{hidden:true,style:{},classList:{add(){},remove(){},toggle(){}}});
    return this.elements.get(id);
  }
  querySelector(){return null;}
}
function withBrowserGlobals(fn){
  const keys=['window','document','navigator','location','requestAnimationFrame'];
  const descriptors=keys.map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]);
  const window=new EventSurface(),document=new EventSurface();
  const values={window,document,navigator:{getGamepads:()=>[]},location:{search:''},requestAnimationFrame:()=>1};
  for(const [key,value] of Object.entries(values))Object.defineProperty(globalThis,key,{value,configurable:true});
  try{return fn({window,document});}
  finally{for(const [key,descriptor] of descriptors){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
}
test('Короткое нажатие между сетевыми отправками доходит один раз даже после отпускания',()=>{
  const {controller,sent,queue}=frameFixture();
  queue.push([{...empty(),catch:true,catchPressed:true},empty()]);
  controller.frame([],1/240);assert.equal(sent.length,0);
  controller.frame([],1/240);controller.frame([],1/240);controller.frame([],1/240);
  assert.equal(sent.length,1);assert(sent[0].catchPressed);assert(!sent[0].catch);
  controller.frame([],1/60);assert.equal(sent.length,2);assert(!sent[1].catchPressed);
});
test('Оба набора клавиш передают взаимодействие и поддержку только своему сетевому месту',()=>{
  assert.equal(onlineCommand([{...empty(),interactPressed:true},empty()]).interactPressed,true);
  assert.equal(onlineCommand([empty(),{...empty(),supportPressed:true}]).supportPressed,true);
  const command=onlineCommand([{...empty(),interactPressed:true},{...empty(),supportPressed:true}]);
  assert.equal(command.interactPressed,true);assert.equal(command.supportPressed,true);assert.equal(command.seat,undefined);
});
test('Два отложенных нажатия поддержки сохраняют собственный прицел и отправляются по одному разу',()=>{
  const {controller,sent,queue}=frameFixture();
  controller.game.sim.getControlPolicy=()=>({move:true,aim:true,combat:true,interact:true,support:true});
  queue.push([{...empty(),supportPressed:true,aim:{x:1,z:0}},empty()]);controller.frame([],1/240);
  queue.push([{...empty(),interactPressed:true,aim:{x:0,z:-1}},empty()]);controller.frame([],1/240);
  queue.push([{...empty(),aim:{x:-1,z:0}},empty()]);controller.frame([],1/120);
  controller.frame([],1/60);controller.frame([],1/60);
  assert.equal(sent.length,3);assert.equal(sent[0].supportPressed,true);assert.deepEqual(sent[0].aim,{x:1,z:0});
  assert.equal(sent[1].interactPressed,true);assert.deepEqual(sent[1].aim,{x:0,z:-1});
  assert.equal(sent[2].supportPressed,false);assert.equal(sent[2].interactPressed,false);
});
test('Очередь клиента сохраняет neutral frame между двумя быстрыми world taps',()=>{
  const {controller,sent,queue}=frameFixture();
  controller.game.sim.getControlPolicy=()=>({move:true,aim:true,combat:false,interact:true,support:false});
  for(const pressed of [true,false,true,false]){
    queue.push([{...empty(),interactPressed:pressed},empty()]);controller.frame([],1/240);
  }
  controller.frame([],1/60);controller.frame([],1/60);controller.frame([],1/60);
  assert.deepEqual(sent.map(command=>command.interactPressed),[true,false,true,false]);
});
test('Политика стоянки сохраняет движение и ручной прицел, но блокирует портал и поддержку',()=>{
  const {controller,sent,queue}=frameFixture();
  controller.game.sim.getControlPolicy=()=>({move:true,aim:true,combat:false,interact:true,support:false});
  queue.push([{...empty(),mx:1,catch:true,catchPressed:true,turn:1,aim:{x:1,z:0},interactPressed:true,supportPressed:true},empty()]);
  controller.frame([],1/60);
  assert.deepEqual(sent,[{...empty(),mx:1,turn:1,aim:{x:1,z:0},interactPressed:true}]);
});
test('Автоматический въезд и выезд поддерживают живость без опроса клавиш и геймпадов',()=>withIntervalClock(({tick})=>{
  const {controller,sent,reads,polls}=frameFixture();
  controller.game.sim.getControlPolicy=()=>({move:false,aim:false,combat:false,interact:false,support:false});
  controller.pendingActions=[{...empty(),interactPressed:true,supportPressed:true}];
  controller.startInputPump();tick();controller.stopInputPump();
  assert.equal(reads(),0);assert.equal(polls(),0);assert.deepEqual(sent,[empty()]);assert.deepEqual(controller.pendingActions,[]);
}));
test('Груз готов: мягкая граница очищает world edges, сохраняя движение, портал и ожидающее боевое нажатие',()=>{
  const {controller,sent,queue,clears,worldClears}=frameFixture();controller.controlEpoch=7;
  controller.game.sim.getControlPolicy=()=>({move:true,aim:true,combat:true,interact:true,support:true});
  queue.push([{...empty(),mx:1,catch:true,catchPressed:true,interactPressed:true,supportPressed:true,aim:{x:1,z:0}},empty()]);
  controller.frame([],1/240);
  assert.equal(controller.acceptControls({controlEpoch:8,controlReset:'world'}),true);
  assert.equal(clears(),0);assert.equal(worldClears(),1);assert.equal(controller.pendingPress,true);
  queue.push([{...empty(),mx:1,catch:true},empty()]);controller.frame([],1/60);
  assert.equal(sent[0].mx,1);assert.equal(sent[0].catch,true);assert.equal(sent[0].catchPressed,true);
  assert.equal(sent[0].interactPressed,false);assert.equal(sent[0].supportPressed,false);
});
test('Ожидание, пауза и разрыв связи не опрашивают игровые команды и не отправляют управление',()=>{
  for(const mode of ['waiting','paused','disconnected','inactive','pendingPause','background']){
    const {controller,sent,reads}=frameFixture();
    if(mode==='waiting'||mode==='paused')controller.roomState.phase=mode;
    else if(mode==='disconnected')controller.client.connected=false;
    else if(mode==='pendingPause')controller.pendingPause=true;
    else if(mode==='background')controller.foreground=false;
    else controller.active=false;
    controller.frame([],1/30);assert.equal(reads(),0);assert.equal(sent.length,0);
  }
});
test('Карта маршрута и перелёт отправляют нейтральную живость без чтения боевого ввода',()=>withIntervalClock(({tick})=>{
  for(const phase of ['route','travel']){
    const {controller,sent,queue,reads,polls}=frameFixture();
    controller.game.sim.phase=phase;controller.pendingPress=true;
    queue.push([{...empty(),mx:1,catch:true,catchPressed:true},empty()]);
    controller.startInputPump();tick();controller.stopInputPump();
    assert.equal(reads(),0);assert.equal(polls(),0);assert.deepEqual(sent,[empty()]);assert.equal(controller.pendingPress,false);
  }
}));
test('Команда экспедиции передаётся серверу, не меняет реплику и блокируется общей паузой',()=>{
  const {controller}=frameFixture(),sent=[];
  controller.game.sim.phase='route';controller.game.sim.run={selectedNodeId:null};
  controller.client.expedition=command=>{sent.push(command);return true;};
  const command={action:'select',version:4,choiceVersion:2,nodeId:'salvage'};
  assert.equal(controller.expedition(command),true);assert.deepEqual(sent,[command]);
  assert.equal(controller.game.sim.run.selectedNodeId,null);
  controller.pendingPause=true;assert.equal(controller.expedition(command),false);
  controller.pendingPause=false;controller.roomState.phase='paused';assert.equal(controller.expedition(command),false);
  controller.roomState.phase='playing';controller.game.sim.phase='combat';assert.equal(controller.expedition(command),false);
  assert.equal(sent.length,1);
});
test('Общая пауза очищает неотправленное нажатие; после продолжения оно не выпускает заряд',()=>{
  const {controller,sent,queue,clears}=frameFixture();
  queue.push([{...empty(),catchPressed:true},empty()]);controller.frame([],1/240);
  assert(controller.pendingPress);controller.freeze();
  assert.equal(clears(),1);assert(!controller.pendingPress);assert.equal(controller.sendT,0);
  controller.game.phase='playing';controller.game.input.active=true;
  controller.frame([],1/60);assert.equal(sent.length,1);assert(!sent[0].catchPressed);
});
test('Новое поколение управления сбрасывает старое нажатие, а запоздалое поколение отвергается',()=>{
  const {controller,sent,queue,clears}=frameFixture();controller.controlEpoch=4;
  queue.push([{...empty(),catchPressed:true},empty()]);controller.frame([],1/240);
  assert(controller.pendingPress);
  assert(controller.acceptControls({controlEpoch:5}));
  assert.equal(controller.controlEpoch,5);assert(!controller.pendingPress);assert.equal(controller.sendT,0);assert.equal(clears(),1);
  assert(!controller.acceptControls({controlEpoch:4}));assert.equal(controller.controlEpoch,5);
  controller.frame([],1/60);assert.equal(sent.length,1);assert(!sent[0].catchPressed);
});
test('Отправленный до паузы snapshot playing не возобновляет локальное управление до подтверждения паузы',()=>{
  const {controller,clears}=frameFixture();
  Object.assign(controller,{epoch:1,lastTick:3,controlEpoch:5,pendingPause:true,snapshotStep:.05});
  controller.game.sim=new Simulation(71,{operations:false});
  controller.game.phase='paused';controller.game.input.active=false;
  controller.game.dispatch=()=>{};
  controller.receiveState({epoch:1,controlEpoch:5,tick:6,phase:'playing',state:captureState(controller.game.sim),events:[]});
  assert.equal(controller.game.phase,'paused');assert(!controller.game.input.active);assert(controller.pendingPause);
  assert.equal(clears(),0);
  controller.panel={renderRoom(){}};controller.showPause=()=>controller.freeze();
  controller.receiveRoom({epoch:1,controlEpoch:6,phase:'paused',players:[{connected:true},{connected:true}]});
  assert(!controller.pendingPause);assert.equal(controller.controlEpoch,6);assert.equal(controller.game.phase,'paused');
});
test('Последовательность снимков передаёт несколько решений на одном тике и не повторяет события',()=>{
  const {controller}=frameFixture(),events=[],boundaries=[];
  Object.assign(controller,{epoch:1,lastTick:9,lastStateSeq:10,controlEpoch:4,snapshotStep:.05});
  controller.game.sim=new Simulation(71,{operations:false});
  controller.game.dispatch=value=>events.push(...value);
  controller.game.syncSimulationPhase=(phase,version)=>boundaries.push({phase,version});
  controller.showPlaying=()=>{};
  const state=captureState(controller.game.sim),previousVersion=state.roomVersion;
  state.phase='route';state.run={selectedNodeId:'salvage',ready:[false,false],choiceVersion:1};
  const packet={epoch:1,controlEpoch:4,tick:9,stateSeq:11,phase:'playing',state,events:[{t:'routeSelected'}]};
  controller.receiveState(packet);assert.equal(controller.game.sim.phase,'route');
  assert.deepEqual(boundaries[0],{phase:'combat',version:previousVersion});
  packet.stateSeq=12;packet.state.run.ready=[true,false];packet.events=[{t:'departureReady'}];
  controller.receiveState(packet);controller.receiveState(packet);
  assert.deepEqual(controller.game.sim.run.ready,[true,false]);
  assert.deepEqual(events,[{t:'routeSelected'},{t:'departureReady'}]);
  controller.receiveState({...packet,stateSeq:11,state:{...state,run:{...state.run,ready:[false,false]}}});
  assert.deepEqual(controller.game.sim.run.ready,[true,false]);assert.equal(controller.lastStateSeq,12);
});
test('Применение сетевой стадии передаёт Game прежнюю phase/revision без локального шага симуляции',()=>{
  const {controller,clears,worldClears}=frameFixture(),boundaries=[];
  Object.assign(controller,{epoch:1,lastTick:9,lastStateSeq:10,controlEpoch:4,snapshotStep:.05});
  controller.game.sim=new Simulation(71,{operations:false});
  controller.game.sim.operation={phase:'working',revision:3};
  controller.game.sim.step=()=>assert.fail('network replica must never step');
  controller.game.syncSimulationPhase=(phase,version,operation)=>boundaries.push({phase,version,operation});
  controller.showPlaying=()=>{};controller.game.dispatch=()=>{};
  const state=captureState(controller.game.sim),version=state.roomVersion;
  state.operation={phase:'boarding',revision:4};
  controller.receiveState({epoch:1,controlEpoch:5,controlReset:'world',tick:9,stateSeq:11,phase:'playing',state,events:[]});
  assert.deepEqual(boundaries,[{phase:'combat',version,operation:{phase:'working',revision:3}}]);
  assert.equal(controller.game.sim.operation.phase,'boarding');assert.equal(clears(),0);assert.equal(worldClears(),1);
});
test('Сетевые render-кадры не запускают Simulation.step и не расходуют сетевой ввод',()=>{
  const previous=Object.getOwnPropertyDescriptor(globalThis,'requestAnimationFrame');
  Object.defineProperty(globalThis,'requestAnimationFrame',{value:()=>1,configurable:true});
  try{
    let physics=0,network=0,renders=0,reads=0,polls=0;
    const game=Object.create(Game.prototype);
    Object.assign(game,{phase:'playing',lastT:0,acc:0,restartT:0,debug:false,endShown:false,
      sim:{phase:'combat',events:[],getControlPolicy(){return {move:true,aim:true,combat:true,interact:false,support:false};},step(){physics++;}},
      input:{keys:new Set(),consume:()=>false,pollGamepads:()=>{polls++;return[];},endFrame(){},commands:()=>{reads++;return[empty(),empty()];}},
      audio:{update(){}},renderer:{sync(){renders++;}},ui:{update(){}},
      online:{active:true,foreground:true,frame(){network++;},alpha:()=>.5}});
    game.loop(100);game.loop(200);
    assert.equal(physics,0);assert.equal(network,0);assert.equal(reads,0);assert.equal(renders,2);
    const activePolls=polls;
    game.online.foreground=false;game.loop(300);assert.equal(polls,activePolls,'неактивное окно не опрашивает даже кнопку Start геймпада');
    game.online.foreground=true;game.phase='paused';game.loop(400);assert(polls>activePolls,'в активном окне паузы Start остаётся доступен');
    game.phase='playing';
    game.online.active=false;game.loop(500);assert(physics>0,'локальный режим продолжает использовать свою симуляцию');
  }finally{
    if(previous)Object.defineProperty(globalThis,'requestAnimationFrame',previous);else delete globalThis.requestAnimationFrame;
  }
});

test('Фиксированный input pump отправляет команды без единого RAF и создаёт только один таймер',()=>withIntervalClock(({jobs,tick})=>{
  const {controller,sent,queue,polls}=frameFixture();
  controller.startInputPump();controller.startInputPump();assert.equal(jobs.size,1);
  assert.equal([...jobs.values()][0].delay,1000/60);
  queue.push([{...empty(),catchPressed:true,catch:true},empty()]);
  tick();tick();tick();
  assert.equal(sent.length,3);assert.equal(polls(),3);assert.equal(sent.filter(command=>command.catchPressed).length,1);
  controller.stopInputPump();assert.equal(jobs.size,0);tick();assert.equal(sent.length,3);
}));

test('Настоящий короткий keyboard tap переживает render-only кадры и отправляется таймером ровно один раз',()=>withBrowserGlobals(({window})=>withIntervalClock(({tick})=>{
  const {controller,sent}=frameFixture(),input=new Input();input.active=true;controller.game.input=input;
  controller.startInputPump();
  window.emit('keydown',{code:'KeyF'});window.emit('keyup',{code:'KeyF'});
  for(let i=0;i<20;i++)input.endFrame();
  tick();tick();
  assert.equal(sent.length,2);assert.equal(sent[0].catchPressed,true);assert.equal(sent[0].catch,false);assert.equal(sent[1].catchPressed,false);
  controller.stopInputPump();
})));

test('LocalTest при потере фокуса очищает ввод и сообщает presence без общей паузы',()=>withIntervalClock(({tick,jobs})=>{
  const {controller,sent,queue,presence,pauses,polls}=frameFixture();controller.localTest=true;
  controller.startInputPump();queue.push([{...empty(),catchPressed:true,mx:1},empty()]);
  controller.pendingPress=true;controller.setForeground(false);
  assert.deepEqual(presence,[false]);assert.deepEqual(pauses,[]);assert.equal(controller.game.phase,'playing');
  assert.equal(controller.game.input.active,false);assert.equal(controller.pendingPress,false);
  tick();tick();assert.equal(sent.length,0);assert.equal(polls(),0);
  controller.setForeground(false);assert.deepEqual(presence,[false],'дубли blur/visibility не создают повторных сообщений');
  controller.setForeground(true);assert.deepEqual(presence,[false,true]);assert.equal(controller.game.input.active,true);assert.equal(jobs.size,1);
  tick();assert.equal(sent.length,1);assert.equal(sent[0].catchPressed,false);assert.equal(sent[0].mx,0);
  controller.stopInputPump();
}));

test('Обычная сетевая игра при blur сообщает presence и требует явного продолжения',()=>withIntervalClock(({jobs})=>{
  const {controller,presence,pauses}=frameFixture();controller.showPause=()=>controller.freeze();
  controller.startInputPump();controller.setForeground(false);
  assert.deepEqual(presence,[false]);assert.deepEqual(pauses,[true]);assert.equal(controller.pendingPause,true);
  assert.equal(controller.game.phase,'paused');assert.equal(jobs.size,0);
  controller.receiveRoom({controlEpoch:1,phase:'paused',localTest:false,players:[{connected:true,foreground:true},{connected:true,foreground:false}]});
  controller.setForeground(true);
  assert.deepEqual(presence,[false,true]);assert.deepEqual(pauses,[true]);assert.equal(controller.game.phase,'paused');assert.equal(controller.game.input.active,false);
}));

test('Возврат фокуса в LocalTest не снимает общую паузу после разрыва или ручной остановки',()=>withIntervalClock(({jobs})=>{
  const {controller,presence,pauses}=frameFixture();controller.localTest=true;
  controller.freeze();controller.roomState.phase='paused';
  controller.setForeground(false);controller.setForeground(true);
  assert.deepEqual(presence,[false,true]);assert.deepEqual(pauses,[]);assert.equal(controller.game.phase,'paused');assert.equal(jobs.size,0);
}));

test('Ручное продолжение проверяет присутствие обоих и ждёт серверного подтверждения',()=>{
  const {controller,pauses}=frameFixture();controller.game.phase='paused';controller.game.input.active=false;controller.roomState.phase='paused';
  controller.roomState.players[1].foreground=false;controller.resume();assert.deepEqual(pauses,[]);
  controller.localTest=true;controller.resume();assert.deepEqual(pauses,[false]);assert.equal(controller.game.phase,'paused');assert.equal(controller.game.input.active,false);
  controller.roomState.players[1].connected=false;controller.resume();assert.deepEqual(pauses,[false]);
});

test('Разрыв связи останавливает pump и удаляет старое нажатие до нового controlEpoch',()=>withIntervalClock(({jobs,tick})=>{
  const {controller,sent,queue}=frameFixture();controller.controlEpoch=7;
  controller.startInputPump();queue.push([{...empty(),catchPressed:true},empty()]);controller.pendingPress=true;
  controller.client.connected=false;controller.status('reconnecting','Reconnecting');
  assert.equal(jobs.size,0);assert.equal(controller.pendingPress,false);assert.equal(controller.game.input.active,false);
  controller.client.connected=true;controller.acceptControls({controlEpoch:8});
  controller.game.phase='playing';controller.game.input.active=true;controller.startInputPump();tick();
  assert.equal(sent.length,1);assert.equal(sent[0].catchPressed,false);controller.stopInputPump();
}));

test('Blur, focus и visibilitychange маршрутизируются в сетевое присутствие, локальный blur сохраняет паузу',()=>withBrowserGlobals(({window,document})=>{
  const original=Game.prototype.bindButtons;Game.prototype.bindButtons=()=>{};
  try{
    const input={},game=new Game({sim:{},input,audio:{},renderer:{resize(){}},ui:{}}),presence=[];
    game.online={active:true,setForeground:value=>presence.push(value)};game.phase='playing';
    let localPauses=0;game.pause=()=>localPauses++;
    input.onBlur();window.emit('focus');document.hidden=true;document.emit('visibilitychange');
    document.hidden=false;document.focused=false;document.emit('visibilitychange');
    document.focused=true;document.emit('visibilitychange');
    assert.deepEqual(presence,[false,true,false,false,true]);assert.equal(localPauses,0);
    game.online.active=false;input.onBlur();assert.equal(localPauses,1);
  }finally{Game.prototype.bindButtons=original;}
}));

test('Создание комнаты использует текущий protocol, а LocalTest включается только явным флагом',()=>{
  const intents=[],stored=new Map(),transport=new NetworkClient({storage:{getItem:key=>stored.get(key),setItem:(key,value)=>stored.set(key,value)}});
  transport._begin=intent=>intents.push(intent);
  transport.create();transport.create({localTest:true});transport.create({localTest:'true'});
  assert.deepEqual(intents.map(({type,protocol,gameplayRevision,localTest})=>({type,protocol,gameplayRevision,localTest})),[
    {type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,localTest:false},{type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,localTest:true},{type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,localTest:false}
  ]);
  assert.ok(intents.every(intent=>/^[a-f0-9]{64}$/.test(intent.attempt)));
});

test('Оба набора ввода отправляют способность своему месту, сохраняя фронты и нейтральное разделение',()=>{
  assert.equal(onlineCommand([empty(),{...empty(),abilityPressed:true}]).abilityPressed,true);
  const {controller,sent,queue}=frameFixture();
  controller.game.sim.getControlPolicy=()=>({move:true,aim:true,combat:true,interact:true,support:true});
  for(const [abilityPressed,mx] of [[true,1],[false,0],[true,-1],[false,0]]){
    queue.push([{...empty(),abilityPressed,mx},empty()]);controller.frame([],1/240);
  }
  controller.frame([],1/60);controller.frame([],1/60);controller.frame([],1/60);
  assert.deepEqual(sent.map(command=>command.abilityPressed),[true,false,true,false]);
  assert.equal(sent[0].mx,1);assert.equal(sent[2].mx,-1);
});

test('Переход к посадке сохраняет личную способность, полный epoch сбрасывает её',()=>{
  const {controller,sent,queue}=frameFixture();controller.controlEpoch=7;
  queue.push([{...empty(),abilityPressed:true,interactPressed:true},empty()]);controller.frame([],1/240);
  controller.acceptControls({controlEpoch:8,controlReset:'world'});
  controller.frame([],1/60);
  assert.equal(sent[0].abilityPressed,true);assert.equal(sent[0].interactPressed,false);
  queue.push([{...empty(),abilityPressed:true},empty()]);controller.frame([],1/240);
  controller.acceptControls({controlEpoch:9,controlReset:'all'});controller.frame([],1/60);
  assert.equal(sent.at(-1).abilityPressed,false);
});

test('Подготовка стоянки не пропускает способность и не задерживает её до начала боя',()=>{
  const {controller,sent,queue}=frameFixture();
  controller.game.sim.getControlPolicy=()=>({move:true,aim:true,combat:false,interact:true,support:false});
  queue.push([{...empty(),abilityPressed:true},empty()]);controller.frame([],1/60);
  controller.game.sim.getControlPolicy=()=>({move:true,aim:true,combat:true,interact:true,support:true});
  controller.frame([],1/60);assert(sent.every(command=>!command.abilityPressed));
});

test('Любая кнопка способности онлайн сохраняет направление любой клавиатурной раскладки в момент нажатия',()=>withBrowserGlobals(({window})=>{
  for(const ability of ['Space','ControlRight'])for(const move of ['KeyD','ArrowRight']){
    const input=new Input();input.active=true;input.isOnline=()=>true;
    window.emit('keydown',{code:move});window.emit('keydown',{code:ability});
    window.emit('keyup',{code:ability});window.emit('keyup',{code:move});window.emit('keydown',{code:'KeyA'});
    const action=onlineCommand(input.commands([]));assert.equal(action.abilityPressed,true);assert.equal(action.mx,1);assert.equal(action.mz,0);
    assert.equal('abilityMovement' in action,false,'Press context is local metadata, not a wire field');
    input.active=false;input.clear();
  }
}));
test('Нулевая ось онлайн не подменяется поздним движением из другой раскладки',()=>withBrowserGlobals(({window})=>{
  const input=new Input();input.active=true;input.isOnline=()=>true;
  window.emit('keydown',{code:'ControlRight'});window.emit('keyup',{code:'ControlRight'});
  window.emit('keydown',{code:'KeyD'});window.emit('keydown',{code:'ArrowDown'});
  const action=onlineCommand(input.commands([]));assert.equal(action.mx,0);assert.equal(action.mz,0);assert.equal(action.abilityPressed,true);
  const live=onlineCommand(input.commands([]));assert.equal(live.mx,1);assert.equal(live.mz,1);
}));
test('Клик HUD онлайн сохраняет реальное движение своего героя, включая вторую раскладку',()=>withBrowserGlobals(({window})=>{
  const {controller,sent}=frameFixture(),input=new Input();controller.client.seat=1;controller.game.input=input;
  controller.game.online=controller;input.active=true;input.isOnline=()=>controller.active;
  controller.game.sim={phase:'combat',roomVersion:4,operation:{revision:2},getControlPolicy:()=>({move:true,aim:true,combat:true,interact:true,support:true}),
    heroes:[0,1].map(id=>({id,stun:0,ability:{charges:1,activeT:0}}))};
  window.emit('keydown',{code:'ArrowRight'});
  assert.equal(Game.prototype.abilityAction.call(controller.game,1,{roomVersion:4,revision:2}),true);
  window.emit('keyup',{code:'ArrowRight'});window.emit('keydown',{code:'KeyA'});controller.frame([],1/60);
  assert.equal(sent[0].abilityPressed,true);assert.equal(sent[0].mx,1);assert.equal(sent[0].mz,0);
}));

console.log(`\n${passed}/${total} online input / coordinator checks passed`);
if(passed!==total)process.exitCode=1;
