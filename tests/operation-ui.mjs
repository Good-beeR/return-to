import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { OperationUI } from '../src/operation-ui.js';
import { getOperationPresentation, operationHudInsets, placeOperationPrompt, projectOperationObstacles } from '../src/operation-presentation.js';
import { Matrix4, OrthographicCamera, Vector3 } from '../vendor/three.module.min.js';
import { Simulation } from '../src/simulation.js';
import { Input } from '../src/input.js';
import { Game } from '../src/game.js';
import { CFG } from '../src/config.js';
import { captureState } from '../src/net-state.js';
import { FixtureDocument } from './support/dom.mjs';
import { UI } from '../src/ui.js';
import { stepSupportShield } from '../src/support-shield.js';

const operationHTML=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const cases=[];const test=(name,fn)=>cases.push({name,fn});
function dock(sim){
  for(let n=0;n<600&&sim.operation.phase==='arriving';n++)sim.step(CFG.dt,[]);
  assert.equal(sim.operation.phase,'setup');
  sim.step(CFG.dt,[]); // Fresh stage accepts a new press after neutral input.
}
function place(sim,seat,point){
  // DOM tests supply position fixtures; physical routes are exercised in the
  // operation suite and the expedition bot, not by this non-layout DOM.
  const hero=sim.heroes[seat];hero.x=hero.px=point.x;hero.z=hero.pz=point.z;
  hero.vx=hero.vz=hero.drive.vx=hero.drive.vz=0;
}
function withUI(fn,{onlineSeat=null}={}){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'document');
  const document=new FixtureDocument(operationHTML);Object.defineProperty(globalThis,'document',{value:document,configurable:true});
  document.getElementById('hud').style.display='block';
  try{
    const sim=new Simulation(5921),sent=[];
    const input=Object.assign(Object.create(Input.prototype),{keys:new Set(),pressed:new Set(),pendingActions:[false,false],active:true,gpPrev:[{},{}],blockedPads:[true,true],padAssignments:new Map()});
    input.clearWorldActions();
    const game=Object.assign(Object.create(Game.prototype),{sim,input,phase:'playing',online:onlineSeat===null?null:{active:true,client:{seat:onlineSeat}}});
    const ui=new OperationUI({sim,onAction(seat,kind,stamp){sent.push({seat,kind,stamp});game.operationAction(seat,kind,stamp);}});
    const element=id=>{const el=document.getElementById(id);assert(el,`Missing shipped element ${id}`);return el;};
    const render=options=>ui.update({visible:true,onlineSeat,...options});
    return fn({sim,input,game,ui,sent,element,render,document});
  }finally{if(descriptor)Object.defineProperty(globalThis,'document',descriptor);else delete globalThis.document;}
}
function operatorHUD(sim,element){
  const operators=sim.heroes.map(h=>{
    const i=h.id+1,card=element('card'+i);card.style.setProperty=(name,value)=>{card.style[name]=value;};
    return {card,fireKey:element('fireKey'+i),batteryLabel:element('batteryLabel'+i),battery:element('battery'+i),status:element('status'+i),payload:element('payloadLabel'+i),slot:element('slot'+i),time:element('releaseTime'+i),bar:element('releaseBar'+i),fill:element('releaseFill'+i),aim:element('aimState'+i)};
  });
  return Object.assign(Object.create(UI.prototype),{sim,operators,onlineSeat:null,operatorNotices:[null,null],lastSlot:['','']});
}

test('Personal gauges, repair guidance and available actions follow the disabled seat',()=>withUI(({sim,element,render})=>{
  dock(sim);place(sim,0,sim.getLevel().operation.console);
  sim.step(CFG.dt,[{interactPressed:true},{}]);sim.step(CFG.dt,[]);
  const hud=Object.assign(operatorHUD(sim,element),{labelPool:[],updateChargeTags(){},tutorial(){},toastT:0,comboT:0,bannerT:0});
  element('rhRing').style.setProperty=()=>{};
  const refresh=()=>{hud.update(0);render();};
  sim.damageHero(sim.heroes[0],8);refresh();
  assert.equal(element('health1').textContent,'42');
  assert.equal(element('hull1').getAttribute('aria-valuenow'),'42');
  assert.equal(element('health2').textContent,'50');
  assert(!element('card1').classList.contains('downed'));
  sim.damageHero(sim.heroes[0],42);refresh();
  assert(element('card1').classList.contains('downed'));
  assert(element('fireKey1').hidden&&element('operationSupport0').hidden);
  assert(!element('operationSupport1').hidden);
  assert.match(element('guideTitle').textContent,/Атлас отключён/);
  assert.match(element('guideText').textContent,/Вектор/);
  hud.onlineSeat=0;refresh();
  assert.match(element('guideText').textContent,/Дождитесь напарника/);
  place(sim,0,{x:0,z:0});place(sim,1,{x:1,z:0});
  for(let n=0;n<60;n++)sim.step(CFG.dt,[]);
  const before=captureState(sim);refresh();
  assert.deepEqual(captureState(sim),before);
  assert.match(element('guideTitle').textContent,/Ремонт.*1,0 с/);
  for(let n=0;n<60;n++)sim.step(CFG.dt,[]);
  refresh();
  assert(!element('hud').classList.contains('rescue'));
  assert(element('card1').classList.contains('reboot'));
  assert.equal(element('health1').textContent,'20');
  assert.equal(element('health2').textContent,'50');
  assert(!element('operationSupport0').hidden);
}));

test('Arrival has no action controls, and rendering cannot move the collector',()=>withUI(({sim,ui,sent,element,render})=>{
  const before=captureState(sim);for(let i=0;i<80;i++)render();
  assert.equal(element('operationStatus').hidden,false);assert.equal(element('operationActions0').hidden,true);
  assert.equal(element('operationProgress').hidden,true);assert.match(element('operationTitle').textContent,/занимает позицию/);
  assert.equal(ui.command(0,'interact'),false);assert.equal(sent.length,0);assert.deepEqual(captureState(sim),before);
}));

test('A console click queues one ordinary input; work starts only at a simulation step',()=>withUI(({sim,input,sent,element,render})=>{
  dock(sim);place(sim,0,sim.getLevel().operation.console);render();
  assert.equal(element('operationInteract0').disabled,false);assert.equal(element('operationSupport0').hidden,true);
  const before=captureState(sim);element('operationInteract0').click();
  assert.deepEqual(captureState(sim),before);assert.equal(sent.length,1);assert.equal(sent[0].kind,'interact');
  const commands=input.commands([]);assert.equal(commands[0].interactPressed,true);assert.equal(commands[1].interactPressed,false);
  sim.step(CFG.dt,commands);assert.equal(sim.operation.phase,'working');
  assert.equal(input.commands([])[0].interactPressed,false);render();
  assert.equal(element('operationInteract0').hidden,true);assert.equal(element('operationSupport0').hidden,false);
}));

test('A stale console prompt cannot start after moving outside its range',()=>withUI(({sim,ui,sent,element,render})=>{
  dock(sim);place(sim,0,sim.getLevel().operation.console);render();
  place(sim,0,{x:10,z:-6});assert.equal(ui.command(0,'interact'),false);assert.equal(sent.length,0);
  render();assert.equal(element('operationInteract0').disabled,true);
}));

test('A new phase or arena invalidates the previously displayed button',()=>withUI(({sim,ui,sent,render})=>{
  dock(sim);place(sim,0,sim.getLevel().operation.console);render();
  sim.step(CFG.dt,[{interactPressed:true},{}]);
  assert.equal(ui.command(0,'interact'),false);assert.equal(sent.length,0);
  render();sim.loadNode('power_yard');assert.equal(ui.command(0,'support'),false);assert.equal(sent.length,0);
}));

test('Shared shield is available across the arena and shows the same active and cooldown state to both players',()=>withUI(({sim,input,element,render})=>{
  dock(sim);place(sim,0,sim.getLevel().operation.console);sim.step(CFG.dt,[{interactPressed:true},{}]);sim.step(CFG.dt,[]);render();
  place(sim,0,{x:10,z:-6});place(sim,1,{x:-10,z:-6});render();
  assert.equal(element('operationSupport0').disabled,false);assert.equal(element('operationSupport1').disabled,false);
  assert.equal(element('operationShield').hidden,false);assert.match(element('operationShield').textContent,/Общий щит готов/);
  const before=captureState(sim);element('operationSupport0').click();assert.deepEqual(captureState(sim),before);
  sim.step(CFG.dt,input.commands([]));render();assert.equal(sim.operation.shield.activatedBy,0);
  assert(sim.operation.shield.t>0);assert.equal(element('operationShield').dataset.state,'active');assert.match(element('operationShield').textContent,/Атлас/);
  assert.equal(element('operationSupport0').disabled,true);assert.equal(element('operationSupport1').disabled,true);
  stepSupportShield(sim,sim.operation.shield.t);render();
  assert.equal(element('operationShield').dataset.state,'cooldown');assert.match(element('operationShield').textContent,/24 с/);
  assert.equal(element('operationSupportLabel0').textContent,element('operationSupportLabel1').textContent);
  assert.equal(element('operationSupport0').disabled,true);assert.equal(element('operationSupport1').disabled,true);
  stepSupportShield(sim,sim.operation.shield.cooldown);sim.step(CFG.dt,[]);render();
  assert.equal(element('operationShield').dataset.state,'ready');assert.equal(element('operationSupport0').disabled,false);assert.equal(element('operationSupport1').disabled,false);
}));

test('Boarding snapshot shows both confirmations without advancing progress or granting a reward',()=>withUI(({sim,ui,sent,element,render})=>{
  dock(sim);
  // A known boarding snapshot isolates presentation. This is intentionally not
  // a replacement for the real extraction-to-departure integration tests.
  Object.assign(sim.operation,{phase:'boarding',revision:sim.operation.revision+1,progress:1,cargoSecured:true,boarded:[false,false]});
  place(sim,0,sim.getLevel().operation.boarding[0]);render();
  assert.equal(element('operationProgressValue').textContent,'100%');assert.equal(element('operationInteract0').disabled,false);
  const before=captureState(sim);for(let i=0;i<60;i++)render();assert.deepEqual(captureState(sim),before);
  sim.operation.boarded[0]=true;
  assert.equal(ui.command(0,'interact'),false,'A board click cannot silently become an unboard click before repaint');
  render();assert.equal(element('operationInteractLabel0').textContent,'Отменить готовность');assert.equal(element('operationInteract0').getAttribute('aria-pressed'),'true');
  assert.equal(ui.command(0,'interact'),true);assert.equal(sent.length,1);assert.equal(sim.run.completed.length,0);
}));

test('Online controls expose only the authenticated robot and map clicks to the primary local input',()=>withUI(({sim,input,ui,sent,element,render})=>{
  dock(sim);place(sim,1,sim.getLevel().operation.console);render();
  assert.equal(element('operationInteract0').hidden,true);assert.equal(element('operationInteract1').hidden,false);
  assert.equal(element('operationInteractKey1').textContent,'1');assert.equal(element('operationSupportKey1').textContent,'G');
  assert.equal(ui.command(0,'interact'),false);assert.equal(sent.length,0);element('operationInteract1').click();
  assert.equal(sent[0].seat,1);const commands=input.commands([]);
  assert.equal(commands[0].interactPressed,true);assert.equal(commands[1].interactPressed,false);
},{onlineSeat:1}));

test('Pause and reset hide all operation controls and release the old room banner',()=>withUI(({sim,ui,sent,element,render})=>{
  dock(sim);place(sim,0,sim.getLevel().operation.console);render();
  assert(element('banner').classList.contains('operation-covered'));
  render({visible:false});assert.equal(element('operationStatus').hidden,true);assert.equal(element('operationActions0').hidden,true);
  assert.equal(ui.command(0,'interact'),false);assert.equal(sent.length,0);assert(!element('banner').classList.contains('operation-covered'));
  render();ui.reset();assert.equal(ui.presented,null);assert.equal(element('operationStatus').hidden,true);
}));

test('Game rejects stale, remote-seat and out-of-range clicks before buffering input',()=>withUI(({sim,input,game})=>{
  dock(sim);place(sim,0,sim.getLevel().operation.console);
  const stamp={roomVersion:sim.roomVersion,revision:sim.operation.revision};
  assert.equal(game.operationAction(0,'interact',{...stamp,revision:stamp.revision-1}),false);
  game.phase='paused';assert.equal(game.operationAction(0,'interact',stamp),false);game.phase='playing';
  game.online={active:true,client:{seat:1}};assert.equal(game.operationAction(0,'interact',stamp),false);game.online=null;
  assert(input.commands([]).every(c=>!c.interactPressed));assert.equal(game.operationAction(0,'interact',stamp),true);
}));

test('Clamp objective shows its returned-shot task, remaining targets and the real 85-percent hold',()=>withUI(({sim,element,render})=>{
  sim.loadNode('power_yard');dock(sim);place(sim,0,sim.getLevel().operation.console);sim.step(CFG.dt,[{interactPressed:true},{}]);sim.step(CFG.dt,[]);
  render();assert.match(element('operationTitle').textContent,/Снимите крепления A и B/);
  assert(!element('operationStatus').classList.contains('task-blocked'));
  sim.operation.progress=.85;render();
  assert.match(element('operationTitle').textContent,/Снимите крепления A и B/);assert.match(element('operationTask').textContent,/0\/2/);
  assert.equal(element('operationTask').hidden,false);assert(element('operationStatus').classList.contains('task-blocked'));
  assert.match(element('operationProgress').getAttribute('aria-valuetext'),/Снимите крепления A и B/);
  sim.operation.task.clamps[0].remainingHits=0;render();assert.match(element('operationTask').textContent,/1\/2/);assert.equal(element('operationTitle').textContent,'Снимите крепление B');
  sim.operation.task.clamps[1].remainingHits=0;sim.operation.task.complete=true;
  const before=captureState(sim);render();assert.deepEqual(captureState(sim),before);
  assert.match(element('operationTask').textContent,/2\/2.*сняты/);assert(!element('operationStatus').classList.contains('task-blocked'));
  assert.equal(sim.operation.phase,'working','UI must not finish extraction after displaying both broken clamps');
}));

test('Hero cards report actual phase availability and never offer firing during arrival, setup or departure',()=>withUI(({sim,element})=>{
  const hud=operatorHUD(sim,element),hero=sim.heroes[0];hud.updateOperator(hero,0);
  assert.match(element('status1').textContent,/На борту/);assert(element('card1').classList.contains('combat-disabled'));
  dock(sim);hud.updateOperator(hero,0);assert.match(element('status1').textContent,/ожидаем запуска/);assert(!element('status1').textContent.includes('перехват'));
  place(sim,0,sim.getLevel().operation.console);sim.step(CFG.dt,[{interactPressed:true},{}]);sim.step(CFG.dt,[]);hud.updateOperator(hero,0);
  assert(!element('card1').classList.contains('combat-disabled'));assert.match(element('status1').textContent,/перехват/);
  sim.operation.phase='departing';hero.slot={kind:'orb',baseDamage:25};hero.releaseT=2;
  const before=captureState(sim);hud.updateOperator(hero,0);assert.deepEqual(captureState(sim),before);
  assert.match(element('status1').textContent,/На борту/);assert.equal(element('releaseTime1').hidden,true);assert(!element('card1').classList.contains('receiving'));
}));

test('A real trajectory toward an intact clamp gives a useful firing prompt without changing aim',()=>withUI(({sim,element})=>{
  sim.loadNode('power_yard');dock(sim);place(sim,0,sim.getLevel().operation.console);sim.step(CFG.dt,[{interactPressed:true},{}]);sim.step(CFG.dt,[]);
  const clamp=sim.operation.task.clamps[0],hero=sim.heroes[0];place(sim,0,{x:clamp.x,z:clamp.z+2});
  Object.assign(hero,{dx:0,dz:-1,pdx:0,pdz:-1,slot:{kind:'orb',baseDamage:25,baseSpeed:8.2,combo:0},releaseT:3,actionHeld:false});
  assert.equal(sim.releaseTrace(hero).kind,'objective');const before=captureState(sim);
  operatorHUD(sim,element).updateOperator(hero,0);assert.deepEqual(captureState(sim),before);
  assert.match(element('status1').textContent,/снять крепление/);assert.equal(element('aimState1').textContent,'Крепление');
}));


test('Context groups reuse authoritative buttons, combine the common panel and disappear outside the real radius',()=>withUI(({sim,ui,element,render})=>{
  dock(sim);const panel=sim.getLevel().operation.console;
  place(sim,0,panel);place(sim,1,panel);render();
  const common=ui.contexts[0];assert.equal(common.root.hidden,false);
  assert(common.buttons.contains(element('operationInteract0')));assert(common.buttons.contains(element('operationInteract1')));
  assert.equal(common.buttons.children.length,2,'One existing command button per player, no mirrored listeners');
  place(sim,0,{x:10,z:-6});render();assert(element('operationInteract0').hidden);assert(!common.root.hidden);
  place(sim,1,{x:10,z:6});render();assert(common.root.hidden);assert(ui.contexts.every(c=>c.root.hidden));
}));

test('Lesson has action progress instead of a misleading extraction percentage; repair describes repair',()=>withUI(({sim,element,render})=>{
  dock(sim);place(sim,0,sim.getLevel().operation.console);sim.step(CFG.dt,[{interactPressed:true},{}]);render();
  assert.equal(getOperationPresentation(sim).kind,'lesson');assert(element('operationProgress').hidden);
  assert.equal(element('operationTitle').textContent,'Перехват и ответ');
  sim.loadNode('service_depot');dock(sim);render();
  assert.equal(getOperationPresentation(sim).kind,'repair');assert.match(element('operationTitle').textContent,/ремонтный стенд/);
  place(sim,0,sim.getLevel().operation.console);sim.step(CFG.dt,[{interactPressed:true},{}]);render();
  assert.match(element('operationTitle').textContent,/ремонтного комплекта/);
  assert(!element('operationProgress').hidden);
}));

test('Lesson follows the console, role swap and the shortened second spawn timer',()=>withUI(({sim,element,render})=>{
  sim.tutorialEnabled=true;sim.reset();dock(sim);render();
  const hint=()=>element('operationHint').textContent;
  assert.match(hint(),/Подойдите/);
  place(sim,0,sim.getLevel().operation.console);render();
  assert.match(hint(),/Пульт готов/);render({onlineSeat:1});assert.match(hint(),/Напарник/);
  sim.step(CFG.dt,[{interactPressed:true},{}]);render();
  assert.match(hint(),/Атлас ловит.*Вектор отвечает/);
  Object.assign(sim.tutorial,{stage:'swap',catcherId:1,receiverId:0});render();
  assert.match(hint(),/Вектор ловит.*Атлас отвечает/);
  sim.tutorial.stage='practice';
  sim.spawnQueue=[{followPrevious:true,previousEnemyId:5,t:7.89}];render();assert.match(hint(),/через 8 с/);
  sim.spawnQueue[0].t=.99;render();assert.match(hint(),/через 1 с/);
}));

test('The teacher prompts a return only on a clear shot and respects a held button',()=>withUI(({sim,element})=>{
  sim.tutorialEnabled=true;sim.reset();dock(sim);
  place(sim,0,sim.getLevel().operation.console);sim.step(CFG.dt,[{interactPressed:true},{}]);
  const h=sim.heroes[1],hud=operatorHUD(sim,element);
  sim.tutorial.stage='release';sim.tutorial.loadedHeroId=1;
  h.slot={kind:'orb',baseDamage:25,combo:0};h.releaseT=2;
  sim.addEnemy('shooter',h.x,h.z-4);
  Object.assign(h,{dx:1,dz:0});hud.tutorial();
  assert.match(element('guideTitle').textContent,/наведите/);
  Object.assign(h,{dx:0,dz:-1});hud.tutorial();
  assert.match(element('guideTitle').textContent,/выпускайте/);assert.match(element('guideText').innerHTML,/R Shift/);
  h.actionHeld=true;hud.tutorial();assert.match(element('guideTitle').textContent,/Отпустите/);
  hud.onlineSeat=0;hud.tutorial();assert.match(element('guideTitle').textContent,/Ждём/);
}));

test('Overheat uses the same countdown in the guide and the operator card',()=>withUI(({sim,element})=>{
  sim.tutorialEnabled=true;sim.reset();dock(sim);
  place(sim,0,sim.getLevel().operation.console);sim.step(CFG.dt,[{interactPressed:true},{}]);
  const h=sim.heroes[0],hud=operatorHUD(sim,element);
  h.cooldown=1.81;sim.tutorial.waitReason='cooldown';hud.updateOperator(h,0);hud.tutorial();
  assert.equal(element('battery1').textContent,'1,9 с');
  assert.ok(element('guideText').innerHTML.includes(element('battery1').textContent));
}));

test('Camera, charge and interaction margins reserve a separate connection row',()=>{
  for(const [w,h] of [[1280,720],[1920,1080]]){
    assert.deepEqual(operationHudInsets(w,h),{top:58,bottom:96});
    assert.deepEqual(operationHudInsets(w,h,true),{top:76,bottom:96});
  }
  const narrow=operationHudInsets(844,390,true);
  assert(390-narrow.top-narrow.bottom>160);
});

test('Timer labels distinguish automatic release and pause while keys remain with the local operator',()=>withUI(({sim,element,document})=>{
  dock(sim);place(sim,0,sim.getLevel().operation.console);sim.step(CFG.dt,[{interactPressed:true},{}]);
  const hud=operatorHUD(sim,element),camera=new OrthographicCamera(-8,8,4.5,-4.5,.1,100);
  camera.position.set(0,20,12);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  hud.onlineSeat=0;hud.projection=new Vector3();
  hud.renderer={w:1280,h:720,camera,heroMeshes:sim.heroes.map(h=>({root:{position:new Vector3(h.id-.5,0,0)},preview:{visible:false}}))};
  hud.chargeTags=sim.heroes.map(()=>Object.fromEntries(['el','mode','icon','count','leader'].map(key=>[key,document.createElement('span')])));
  for(const hero of sim.heroes){
    Object.assign(hero,{slot:{kind:'orb',baseDamage:25,baseSpeed:8.2,combo:0},releaseT:.75});
    hud.updateOperator(hero,0);
  }
  const before=captureState(sim);hud.updateChargeTags(true);
  const [a,b]=hud.chargeTags;
  assert.equal(a.mode.textContent,'Авто');assert.equal(b.mode.textContent,'Авто');
  assert.equal(a.count.textContent,'0,8 с');assert.equal(b.count.textContent,'0,8 с');
  assert.equal(element('fireKey1').hidden,false);assert.equal(element('fireKey2').hidden,true);
  assert.notEqual(a.el.style.left,b.el.style.left);assert.equal(a.el.hidden,false);assert.equal(b.el.hidden,false);
  hud.updateChargeTags(false);assert.equal(a.mode.textContent,'Пауза');assert.equal(b.mode.textContent,'Пауза');
  assert.deepEqual(captureState(sim),before);
  sim.heroes[0].stun=.25;sim.heroes[1].slot=null;hud.updateChargeTags(true);
  assert.equal(a.mode.textContent,'Пауза');assert.equal(b.el.hidden,true);
}));

test('Two nearby timers stay clear of both split branches and the boarding command',()=>{
  const viewport={width:1280,height:720,...operationHudInsets(1280,720,true)};
  const occupied=[{x:580,y:320,width:46,height:76},{x:628,y:320,width:46,height:76}];
  const lines=[
    {start:{x:600,y:358},end:{x:245,y:353}},
    {start:{x:600,y:358},end:{x:245,y:213}},
    {start:{x:650,y:358},end:{x:990,y:358}}
  ];
  const add=rect=>{
    assert(rect.y>=viewport.top&&rect.y+rect.height<=viewport.height-viewport.bottom);
    for(const other of occupied){
      assert(rect.x+rect.width<=other.x||rect.x>=other.x+other.width||rect.y+rect.height<=other.y||rect.y>=other.y+other.height);
    }
    for(const {start,end} of lines)for(let step=0;step<=100;step++){
      const x=start.x+(end.x-start.x)*step/100,y=start.y+(end.y-start.y)*step/100;
      assert(x<rect.x||x>rect.x+rect.width||y<rect.y||y>rect.y+rect.height);
    }
    occupied.push(rect);
  };
  for(const side of [-1,1])add(placeOperationPrompt({x:627+side*24,y:358,width:46,height:76},96,36,viewport,occupied,lines,side));
  add(placeOperationPrompt({x:627,y:360},160,40,viewport,occupied,lines));
});

test('Screen constraints follow the projected preview, and hidden branches reserve no space',()=>{
  const camera=new OrthographicCamera(-8,8,4.5,-4.5,.1,100);
  camera.position.set(0,20,12);camera.lookAt(0,0,0);camera.updateMatrixWorld();
  const primary={visible:true,matrixWorld:new Matrix4().makeScale(.4,1,6)};
  const secondary={visible:true,matrixWorld:primary.matrixWorld.clone().setPosition(2,0,0)};
  const hero={root:{position:new Vector3()},preview:{visible:true},line:primary,secondaryPreview:{visible:true},secondaryLine:secondary};
  const renderer={w:1280,h:720,camera,heroMeshes:[hero]};
  const project=()=>projectOperationObstacles(renderer,new Vector3(),{projectiles:[],enemies:[]});
  const {heroes,lines}=project();
  assert.equal(heroes.length,1);assert(heroes[0].width>0&&heroes[0].height>0);
  assert.equal(lines.length,2);assert.equal(lines[0].start.x,640);assert.equal(lines[1].start.x,800);
  assert(lines[0].start.y<lines[0].end.y);
  hero.secondaryPreview.visible=false;assert.equal(project().lines.length,1);
  hero.preview.visible=false;assert.equal(project().lines.length,0);
  renderer.enemyPools={shooter:[{root:{visible:true},aim:primary}],rammer:[{root:{visible:false},strip:secondary}]};
  renderer.emitterMesh={root:{visible:true},aim:secondary};
  assert.equal(project().lines.length,2);
  renderer.emitterMesh.root.visible=false;renderer.enemyPools.shooter[0].root.visible=false;
  assert.equal(project().lines.length,0);
});

test('Context placement stays in the playfield and avoids the held-shot and HUD rectangles',()=>{
  const occupied=[{x:440,y:320,width:180,height:56},{x:430,y:90,width:400,height:74}];
  const p=placeOperationPrompt({x:530,y:310},200,36,{width:1280,height:720,top:94,bottom:176},occupied);
  assert(p.x>=10&&p.x+p.width<=1270&&p.y>=94&&p.y+p.height<=544);
  for(const r of occupied)assert(p.x+p.width<=r.x||p.x>=r.x+r.width||p.y+p.height<=r.y||p.y>=r.y+r.height);
});

test('A crowded console prompt moves beyond the bodies when every nearby position overlaps',()=>{
  const occupied=[{x:812,y:595,width:130,height:150},{x:888,y:655,width:145,height:145}];
  const p=placeOperationPrompt({x:866,y:670},200,40,{width:1920,height:1080,top:94,bottom:176},occupied);
  assert(p.x>=10&&p.x+p.width<=1910&&p.y>=94&&p.y+p.height<=904);
  for(const r of occupied)assert(p.x+p.width<=r.x-7||p.x>=r.x+r.width+7||p.y+p.height<=r.y-7||p.y>=r.y+r.height+7);
});

let passed=0;
for(const {name,fn} of cases){try{fn();passed++;console.log('PASS OPERATION UI '+name);}catch(error){console.error('FAIL OPERATION UI '+name+'\n'+error.stack);}}
console.log(`\nOperation UI: ${passed}/${cases.length} passed (DOM behavior, no browser layout or WebGL).`);
if(passed!==cases.length)process.exitCode=1;
