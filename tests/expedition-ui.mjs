import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ExpeditionUI, ExpeditionMap, getExpeditionMapLayout, getExpeditionNodeState } from '../src/expedition-ui.js';
import { OnlineUI } from '../src/online-ui.js';
import { Simulation } from './support/combat-simulation.mjs';
import { CFG } from '../src/config.js';
import { RUN_NODES, RUN_REPAIR, RUN_TRAVEL_TIME, getRunNode } from '../src/run.js';
import { captureState, applyState } from '../src/net-state.js';
import { FixtureDocument } from './support/dom.mjs';
import { claimPendingUpgrades } from './support/loadout-fixture.mjs';

const expeditionHTML=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const cases=[];
const test=(name,fn)=>cases.push({name,fn});

function finishEncounter(sim){
  // Already-won combat fixture. Production completion still grants the result;
  // this DOM suite makes no claim to test combat, CSS or WebGL.
  assert.equal(sim.phase,'combat');sim.enemies.length=0;sim.spawnQueue.length=0;
  sim.waveIndex=sim.getEncounter().waves.length;sim.updateWaves(CFG.dt);
  assert(['route','victory'].includes(sim.phase));
  // This suite keeps its route/lobby focus. Dedicated upgrade-ui tests exercise
  // the new unclaimed reward state and deliberate installation controls.
  claimPendingUpgrades(sim);
}
function runCommand(sim,seat,command){
  const result=sim.runCommand(seat,{version:sim.roomVersion,choiceVersion:sim.run.choiceVersion,...command});
  assert(result.ok,result.message);return result;
}
function travelTo(sim,nodeId){
  runCommand(sim,0,{action:'select',nodeId});runCommand(sim,0,{action:'ready',ready:true});runCommand(sim,1,{action:'ready',ready:true});
  assert.equal(sim.phase,'travel');sim.step(RUN_TRAVEL_TIME+CFG.dt);
  assert.equal(sim.phase,'combat');assert.equal(sim.run.currentNodeId,nodeId);
}
function withDocument(fn){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'document'),document=new FixtureDocument(expeditionHTML);
  // Namespace identity and geometry are verified in Chromium. This fixture
  // covers node identity, attributes and command semantics for the SVG paths.
  document.createElementNS=(_namespace,tag)=>document.createElement(tag);
  Object.defineProperty(globalThis,'document',{value:document,configurable:true});
  try{return fn(document);}finally{if(descriptor)Object.defineProperty(globalThis,'document',descriptor);else delete globalThis.document;}
}
function withUI(fn,{sim=new Simulation(6619),onlineSeat=null,autoApply=true}={}){
  return withDocument(document=>{
    const sent=[],actions={start:0,back:0,pause:0};
    document.getElementById('hud').style.display='block';
    const ui=new ExpeditionUI({sim,onStart:()=>actions.start++,onBack:()=>actions.back++,onPause:()=>actions.pause++,onCommand(seat,command){
      const packet={seat,command:structuredClone(command)};sent.push(packet);
      if(autoApply)packet.result=sim.runCommand(seat,command);
    }});
    const element=id=>{const el=document.getElementById(id);assert(el,'Missing shipped HTML element: '+id);return el;};
    const render=(options={})=>{if(Object.hasOwn(options,'onlineSeat'))onlineSeat=options.onlineSeat;ui.update({visible:true,onlineSeat,...options});};
    const node=id=>{const view=ui.map.views.get(id);assert(view,'Missing map node: '+id);return view.button;};
    const click=el=>{assert(el.getClientRects().length,'A user cannot click a hidden/detached control');el.focus();el.click();};
    const select=id=>{click(node(id));click(element('expeditionSelect'));};
    return fn({ui,sim,document,sent,actions,element,render,node,click,select});
  });
}

test('The navigator draws all seven authored nodes and exactly nine real connections',()=>withUI(({ui,render,element})=>{
  render({intro:true});assert.equal(ui.map.views.size,7);assert.equal(ui.map.edgeViews.length,9);
  assert.deepEqual(ui.map.edgeViews.map(edge=>edge.from+'>'+edge.to),RUN_NODES.flatMap(node=>(node.next??[]).map(id=>node.id+'>'+id)));
  for(const power of ['power_yard','power_foundry'])for(const service of ['service_depot','scrap_exchange']){
    assert(ui.map.edgeViews.some(edge=>edge.from===power&&edge.to===service),'Both service choices remain connected to each power choice');
  }
  assert.equal(getExpeditionMapLayout().groups.length,5);assert.equal(element('expeditionProgress').textContent,'0 / 5');
}));

test('Initial map can inspect every future stop without skipping crash, granting loot or sending a route command',()=>withUI(({ui,sim,sent,actions,render,click,node,element})=>{
  const before=captureState(sim);render({intro:true});
  assert.equal(node('crash').dataset.state,'start');assert.equal(element('expeditionDecision').hidden,true);
  for(const id of RUN_NODES.map(n=>n.id)){click(node(id));assert.equal(ui.inspectedNodeId,id);}
  assert.equal(ui.command(0,{action:'select',nodeId:'launch'}),false);assert.equal(ui.handleReady(0),false);
  assert.equal(element('expeditionSelect').hidden,true);assert.match(element('expeditionChoiceHint').textContent,/место крушения/);
  click(element('expeditionStart'));assert.equal(actions.start,1);
  assert.deepEqual(captureState(sim),before);assert.equal(sent.length,0);
}));

test('Intro back and keyboard focus are UI-only; Escape requests return to the menu',()=>withUI(({ui,sim,render,actions,element,document,click})=>{
  const before=captureState(sim);render({intro:true});assert.equal(document.activeElement,element('expeditionTitle'));
  let prevented=false;ui.handleNavigationKey({key:'Tab',shiftKey:true,preventDefault(){prevented=true;}});
  assert(prevented);assert.equal(document.activeElement,element('expeditionStart'));
  ui.handleNavigationKey({key:'Tab',shiftKey:false,preventDefault(){}});
  assert.equal(document.activeElement,element('expeditionBack'));
  ui.handleNavigationKey({key:'Escape',preventDefault(){}});assert.equal(actions.back,1);
  click(element('expeditionBack'));assert.equal(actions.back,2);assert.deepEqual(captureState(sim),before);
}));

test('Combat exposes cargo; menu, pause and reset hide the map without touching the world',()=>withUI(({ui,sim,element,render,sent})=>{
  const before=captureState(sim);render();
  assert.equal(element('expeditionCargo').hidden,false);assert.equal(element('expeditionParts').textContent,'0 / 2');
  assert.equal(element('expeditionPanel').hidden,true);assert.equal(element('expeditionRoute').hidden,true);assert.equal(element('expeditionTravel').hidden,true);
  render({visible:false});assert.equal(element('expeditionCargo').hidden,true);assert.equal(ui.handleReady(0),false);
  ui.reset();assert.equal(element('hud').classList.contains('in-expedition'),false);
  assert.deepEqual(captureState(sim),before);assert.equal(sent.length,0);
}));

test('The result screen presents earned rewards once and requires an explicit destination',()=>withUI(({sim,element,render,sent,ui})=>{
  sim.core.hp=81;sim.heroes[0].hp=47;sim.heroes[1].hp=49;finishEncounter(sim);
  const before=captureState(sim);for(let frame=0;frame<20;frame++)render();
  assert.equal(element('expeditionRoute').hidden,false);assert.equal(element('expeditionTravel').hidden,true);
  assert.equal(element('expeditionProgress').textContent,'1 / 5');assert.equal(ui.map.views.size,7);
  assert.match(element('expeditionReward').textContent,/\+5 лома/);assert.match(element('expeditionReward').textContent,/сборщик \+8/);
  assert.match(element('expeditionReward').textContent,/Атлас \+3 · Вектор \+1/);
  assert.equal(element('expeditionReady0').disabled,true);assert.equal(element('expeditionReady1').disabled,true);
  assert.equal(sim.run.selectedNodeId,null);assert.deepEqual(captureState(sim),before);assert.equal(sent.length,0);
}));

test('Inspecting an available node has no side effects; the deliberate select button sends one versioned command',()=>withUI(({sim,sent,render,node,click,element})=>{
  finishEncounter(sim);render();const version=sim.roomVersion,choiceVersion=sim.run.choiceVersion,before=captureState(sim);
  click(node('power_foundry'));assert.equal(sent.length,0);assert.deepEqual(captureState(sim),before);
  assert.equal(element('expeditionDetailTitle').textContent,getRunNode('power_foundry').name);
  click(element('expeditionSelect'));
  assert.deepEqual(sent.map(({seat,command})=>({seat,command})),[{seat:0,command:{action:'select',nodeId:'power_foundry',version,choiceVersion}}]);
  assert.equal(sent[0].result.ok,true);assert.equal(sim.run.selectedNodeId,'power_foundry');assert.equal(sim.run.choiceVersion,choiceVersion+1);
  render();assert.equal(node('power_foundry').dataset.state,'selected');assert.equal(node('power_yard').dataset.state,'available');
  assert.equal(element('expeditionReady0').disabled,false);assert.equal(element('expeditionReady1').disabled,false);
}));

test('Future-node inspection preserves selected route and both confirmations; inaccessible selection is rejected',()=>withUI(({ui,sim,sent,render,node,click,element,select})=>{
  finishEncounter(sim);render();select('power_yard');render();click(element('expeditionReady0'));render();
  const before=captureState(sim),count=sent.length;click(node('launch'));render();
  assert.equal(node('power_yard').dataset.state,'selected');assert.equal(node('launch').getAttribute('aria-pressed'),'true');
  assert.equal(element('expeditionSelect').disabled,true);assert.match(element('expeditionChoiceHint').textContent,/СКЛАД БАТАРЕЙ/);
  assert.equal(ui.command(0,{action:'select',nodeId:'launch'}),false);assert.equal(sent.length,count);assert.deepEqual(captureState(sim),before);
}));

test('Local readiness is reversible; departure requires both robots and then accepts no route clicks',()=>withUI(({ui,sim,sent,render,select,click,element})=>{
  finishEncounter(sim);render();select('power_yard');render();
  assert.equal(element('expeditionReady0').querySelector('kbd').textContent,'1');assert.equal(element('expeditionReady1').querySelector('kbd').textContent,'2');
  click(element('expeditionReady0'));render();assert.deepEqual(sim.run.ready,[true,false]);assert.equal(sim.phase,'route');
  assert.equal(element('expeditionReady0').getAttribute('aria-pressed'),'true');assert.match(element('expeditionReady0').textContent,/Подождать/);
  click(element('expeditionReady0'));render();assert.deepEqual(sim.run.ready,[false,false]);assert.equal(sent.at(-1).command.ready,false);
  click(element('expeditionReady0'));render();click(element('expeditionReady1'));render();
  assert.equal(sim.phase,'travel');assert.equal(element('expeditionRoute').hidden,false);assert.equal(element('expeditionTravel').hidden,false);assert.equal(element('expeditionDecision').hidden,true);
  const commands=sent.length;assert.equal(ui.handleReady(0),false);assert.equal(ui.command(0,{action:'repair',target:'core'}),false);assert.equal(sent.length,commands);
}));

test('Repair spends scrap, uses current versions and clears readiness without rewriting earned loot',()=>withUI(({sim,sent,render,select,click,element})=>{
  sim.core.hp=70;sim.heroes[0].hp=15;finishEncounter(sim);render();select('power_yard');render();
  click(element('expeditionReady1'));render();assert.deepEqual(sim.run.ready,[false,true]);
  const previousHP=sim.core.hp,previousVersion=sim.run.choiceVersion,result=structuredClone(sim.run.result);
  click(element('expeditionRepairCore'));render();
  assert.equal(sim.core.hp,previousHP+RUN_REPAIR.amount);assert.equal(sim.run.scrap,0);assert.deepEqual(sim.run.ready,[false,false]);
  assert.equal(sent.at(-1).command.action,'repair');assert.equal(sent.at(-1).command.target,'core');assert.equal(sent.at(-1).command.choiceVersion,previousVersion);
  assert.equal(sim.run.choiceVersion,previousVersion+1);assert.deepEqual(sim.run.result,result);
  assert.equal(element('expeditionScrap').textContent,'0');assert.match(element('expeditionReward').textContent,/\+5 лома/);
  assert.equal(element('expeditionRepairCore').disabled,true);assert.equal(element('expeditionRepairAtlas').disabled,true);
}));

test('Full or unaffordable repairs are inert; a partial repair advertises only missing health',()=>withUI(({sim,sent,render,click,element})=>{
  sim.core.hp=85;finishEncounter(sim);render();
  assert.match(element('expeditionRepairCore').textContent,/Сборщик \+7/);assert.equal(element('expeditionRepairVector').disabled,true);
  const count=sent.length;click(element('expeditionRepairVector'));assert.equal(sent.length,count);
  click(element('expeditionRepairCore'));render();assert.equal(sim.core.hp,sim.core.max);assert.equal(sim.run.scrap,0);
  assert.match(element('expeditionRepairCore').textContent,/100 \/ 100/);assert.equal(element('expeditionRepairCore').disabled,true);
  sim.heroes[1].hp=20;render();const afterRepair=sent.length;click(element('expeditionRepairVector'));assert.equal(sent.length,afterRepair);assert.equal(sim.heroes[1].hp,20);
}));

test('Each service button displays its own hull and spends one repair only on the chosen robot',()=>withUI(({sim,element,render,click,sent,ui})=>{
  sim.heroes[0].hp=30;sim.heroes[1].hp=12;finishEncounter(sim);render();
  const atlas=element('expeditionRepairAtlas'),vector=element('expeditionRepairVector');
  assert.match(element('expeditionReward').textContent,/Вектор \+8/);
  assert.match(atlas.textContent,/Атлас \+20/);assert.match(atlas.textContent,/30 \/ 50/);
  assert.match(vector.textContent,/Вектор \+20/);assert.match(vector.textContent,/20 \/ 50/);
  assert.match(element('expeditionRepairCost').textContent,/5 лома/);
  assert.equal(ui.command(0,{action:'repair',target:'team'}),false);
  click(vector);render();
  assert.equal(sent.at(-1).command.target,'vector');assert.deepEqual(sim.heroes.map(h=>h.hp),[30,40]);
  assert.match(vector.textContent,/Вектор \+10/);assert.equal(vector.disabled,true);assert.equal(atlas.disabled,true);
  sim.run.scrap=RUN_REPAIR.cost;render();click(atlas);render();
  assert.equal(sent.at(-1).command.target,'atlas');assert.deepEqual(sim.heroes.map(h=>h.hp),[50,40]);
  assert.match(atlas.textContent,/50 \/ 50/);
}));

test('The online host can choose and repair, but cannot confirm the guest',()=>withUI(({ui,sim,sent,render,select,click,element})=>{
  sim.core.hp=70;finishEncounter(sim);render();assert.equal(element('expeditionRepairCore').disabled,false);
  assert.equal(element('expeditionReady0').hidden,false);assert.equal(element('expeditionReady1').hidden,true);
  select('power_yard');render();const count=sent.length;
  assert.equal(ui.handleReady(1),false);assert.equal(sent.length,count);
  click(element('expeditionReady0'));render();assert.deepEqual(sim.run.ready,[true,false]);assert.equal(sim.phase,'route');
},{onlineSeat:0}));

test('The guest inspects all nodes but can only send their own readiness for the authoritative host selection',()=>withUI(({ui,sim,sent,render,node,click,element})=>{
  sim.core.hp=70;sim.heroes.forEach(h=>h.hp=20);finishEncounter(sim);runCommand(sim,0,{action:'select',nodeId:'power_yard'});render();
  assert.equal(node('power_yard').disabled,false);assert.equal(node('power_foundry').disabled,false);
  assert.equal(element('expeditionRepairCore').disabled,true);assert.equal(element('expeditionReady0').hidden,true);assert.equal(element('expeditionReady1').hidden,false);
  assert.equal(element('expeditionRepairAtlas').disabled,true);assert.equal(element('expeditionRepairVector').disabled,true);
  assert.equal(element('expeditionReady1').querySelector('kbd').textContent,'1');assert.match(element('expeditionChoiceHint').textContent,/Атлас выбрал/);
  click(node('power_foundry'));click(element('expeditionSelect'));click(element('expeditionRepairCore'));
  assert.equal(element('expeditionDetailTitle').textContent,getRunNode('power_foundry').name);
  assert.equal(ui.command(0,{action:'select',nodeId:'power_foundry'}),false);assert.equal(ui.command(1,{action:'select',nodeId:'power_foundry'}),false);
  assert.equal(ui.command(1,{action:'repair',target:'core'}),false);assert.equal(ui.handleReady(0),false);assert.equal(sent.length,0);
  const before=captureState(sim);click(element('expeditionReady1'));
  assert.equal(sent.length,1);assert.equal(sent[0].seat,1);assert.equal(sent[0].command.ready,true);assert.deepEqual(captureState(sim),before);
},{onlineSeat:1,autoApply:false}));

test('Repeated renders do not multiply click handlers or commit a client-side selection',()=>withUI(({sim,sent,render,select})=>{
  finishEncounter(sim);for(let frame=0;frame<60;frame++)render();
  const before=captureState(sim);select('power_yard');assert.equal(sent.length,1);assert.deepEqual(captureState(sim),before);
},{autoApply:false}));

test('A destination snapshot arriving before repaint cannot confirm a route the guest has not seen',()=>{
  const server=new Simulation(19),replica=new Simulation(1);finishEncounter(server);runCommand(server,0,{action:'select',nodeId:'power_yard'});applyState(replica,captureState(server),{interpolate:false});
  withUI(({ui,sim,sent,render,element,click})=>{
    render();runCommand(server,0,{action:'select',nodeId:'power_foundry'});applyState(sim,captureState(server),{interpolate:false});
    assert.equal(ui.handleReady(1),false);assert.equal(sent.length,0);
    render();click(element('expeditionReady1'));assert.equal(sent.length,1);
    assert.equal(sent[0].command.choiceVersion,server.run.choiceVersion);assert.equal(sent[0].command.version,server.roomVersion);
    assert.equal(server.runCommand(sent[0].seat,sent[0].command).ok,true);assert.deepEqual(server.run.ready,[false,true]);
  },{sim:replica,onlineSeat:1,autoApply:false});
});

test('An acknowledged ready click repeated before repaint stays ready; cancellation requires the shown state',()=>{
  const server=new Simulation(29),replica=new Simulation(1);finishEncounter(server);runCommand(server,0,{action:'select',nodeId:'power_yard'});applyState(replica,captureState(server),{interpolate:false});
  withUI(({sim,sent,render,element,click})=>{
    render();click(element('expeditionReady1'));assert.equal(server.runCommand(sent[0].seat,sent[0].command).ok,true);
    applyState(sim,captureState(server),{interpolate:false});
    click(element('expeditionReady1'));assert.equal(sent[1].command.ready,true);assert.deepEqual(sent[1].command,sent[0].command);
    assert.equal(server.runCommand(sent[1].seat,sent[1].command).ok,true);assert.deepEqual(server.run.ready,[false,true]);
    render();click(element('expeditionReady1'));assert.equal(sent[2].command.ready,false);
    assert.equal(server.runCommand(sent[2].seat,sent[2].command).ok,true);assert.deepEqual(server.run.ready,[false,false]);
  },{sim:replica,onlineSeat:1,autoApply:false});
});

test('A new arena invalidates old on-screen actions while node identity stays stable for keyboard navigation',()=>withUI(({sim,sent,render,node,click,select,element})=>{
  finishEncounter(sim);render();click(node('power_yard'));const oldNode=node('power_yard'),oldVersion=sim.roomVersion;
  travelTo(sim,'power_yard');finishEncounter(sim);
  assert(sim.roomVersion>oldVersion);click(element('expeditionSelect'));assert.equal(sent.length,0);
  render();assert.equal(oldNode,node('power_yard'));assert.equal(oldNode.dataset.state,'current');
  assert.equal(node('power_foundry').dataset.state,'bypassed');assert.equal(node('crash').dataset.state,'visited');
  assert.equal(element('expeditionParts').textContent,'1 / 2');assert.match(element('expeditionManifest').textContent,/✓ Силовой модуль/);
  const version=sim.roomVersion,choiceVersion=sim.run.choiceVersion;select('service_depot');
  assert.deepEqual(sent[0].command,{action:'select',nodeId:'service_depot',version,choiceVersion});assert.equal(sent[0].result.ok,true);
}));

test('Repair must be repainted before readiness can acknowledge the new decision budget',()=>withUI(({ui,sim,sent,render,select,click,element})=>{
  sim.core.hp=70;finishEncounter(sim);render();select('power_yard');render();click(element('expeditionRepairCore'));const count=sent.length;
  assert.equal(ui.handleReady(0),false);assert.equal(sent.length,count);
  render();assert.equal(ui.handleReady(0),true);assert.equal(sent.at(-1).command.choiceVersion,sim.run.choiceVersion);assert.deepEqual(sim.run.ready,[true,false]);
}));

test('Travel marker follows only authoritative time; rendering neither advances it nor enables route actions',()=>withUI(({ui,sim,sent,render,element,node})=>{
  finishEncounter(sim);runCommand(sim,0,{action:'select',nodeId:'power_foundry'});runCommand(sim,0,{action:'ready',ready:true});runCommand(sim,1,{action:'ready',ready:true});
  const before=captureState(sim);for(let frame=0;frame<60;frame++)render();
  assert.equal(element('expeditionTravel').hidden,false);assert.equal(element('expeditionRoute').hidden,false);assert.equal(element('expeditionTravelTitle').textContent,getRunNode('power_foundry').name);
  assert.equal(ui.map.marker.getAttribute('data-progress'),'0.0000');assert(node('launch').disabled);
  assert.deepEqual(captureState(sim),before);assert.equal(ui.handleReady(0),false);assert.equal(sent.length,0);
  sim.step(.5);render();assert.equal(element('expeditionTravelTime').textContent,Math.ceil(sim.run.travelT)+' с');assert(Number(ui.map.marker.getAttribute('data-progress'))>0);
  const paused=captureState(sim);render({visible:false});assert.equal(element('expeditionPanel').hidden,true);assert.equal(element('expeditionCargo').hidden,true);assert.deepEqual(captureState(sim),paused);
  sim.step(RUN_TRAVEL_TIME);render();assert.equal(sim.phase,'combat');assert.equal(element('expeditionPanel').hidden,true);assert.equal(element('expeditionCargo').hidden,false);
}));

test('The final destination remains a deliberate choice; cargo survives it and victory closes decisions',()=>withUI(({sim,render,node,select,click,element})=>{
  finishEncounter(sim);travelTo(sim,'power_yard');finishEncounter(sim);travelTo(sim,'service_depot');finishEncounter(sim);travelTo(sim,'nav_wreck');finishEncounter(sim);render();
  assert.equal(node('launch').dataset.state,'available');assert.equal(element('expeditionParts').textContent,'2 / 2');
  assert.equal(element('expeditionProgress').textContent,'4 / 5');assert.equal(element('expeditionReady0').disabled,true);
  select('launch');render();click(element('expeditionReady0'));render();click(element('expeditionReady1'));render();
  assert.match(element('expeditionTravelDescription').textContent,/кораблю/);
  sim.step(RUN_TRAVEL_TIME+CFG.dt);finishEncounter(sim);render();assert.equal(sim.phase,'victory');assert.equal(element('expeditionPanel').hidden,true);
  assert.deepEqual(sim.run.parts,['power','navigation']);assert.equal(sim.run.completed.length,5);
}));

test('Opening decisions focuses their title once; repaint preserves focus and hiding restores it',()=>withUI(({sim,document,render,node,element})=>{
  const previous=element('btnHints');previous.focus();finishEncounter(sim);render();assert.equal(document.activeElement,element('expeditionTitle'));
  const button=node('power_yard');button.focus();for(let frame=0;frame<10;frame++)render();assert.equal(document.activeElement,button);
  render({visible:false});assert.equal(document.activeElement,previous);assert.equal(element('hud').classList.contains('in-expedition'),false);
}));

test('Reset releases hidden focus and reopens usable controls for a new expedition',()=>withUI(({ui,sim,document,render,node,select,element,sent})=>{
  finishEncounter(sim);render();node('power_yard').focus();ui.reset();
  assert.equal(element('expeditionPanel').hidden,true);assert.equal(element('expeditionPanel').contains(document.activeElement),false);assert.equal(ui.handleReady(0),false);
  sim.reset();finishEncounter(sim);render();select('power_foundry');render();
  assert.equal(sent.length,1);assert.equal(sent[0].result.ok,true);assert.equal(element('expeditionReady0').disabled,false);
}));

test('Both independent branches expose accurate future, current and bypassed states',()=>{
  const run={currentNodeId:'power_foundry',completed:['crash','power_foundry'],selectedNodeId:null};
  assert.equal(getExpeditionNodeState('power_yard',{run}),'bypassed');
  for(const id of ['service_depot','scrap_exchange'])assert.equal(getExpeditionNodeState(id,{run}),'available');
  assert.equal(getExpeditionNodeState('nav_wreck',{run}),'future');assert.equal(getExpeditionNodeState('launch',{run}),'future');
  assert.equal(getExpeditionNodeState('crash',{run}),'visited');
});

function withOnline(fn){
  return withDocument(document=>{
    const originals=new Map(['location','requestAnimationFrame'].map(key=>[key,Object.getOwnPropertyDescriptor(globalThis,key)]));
    Object.defineProperty(globalThis,'location',{value:{protocol:'http:',hostname:'localhost',href:'http://localhost:3000/'},configurable:true});
    Object.defineProperty(globalThis,'requestAnimationFrame',{value:fn=>{fn();return 1;},configurable:true});
    try{
      const ui=new OnlineUI(),element=id=>document.getElementById(id);let ready=0;ui.onReady=()=>ready++;
      return fn({ui,document,element,ready:()=>ready});
    }finally{for(const [key,descriptor] of originals){if(descriptor)Object.defineProperty(globalThis,key,descriptor);else delete globalThis[key];}}
  });
}
const waitingRoom={phase:'waiting',players:[{connected:true,occupied:true,ready:false},{connected:true,occupied:true,ready:false}]};
test('Online waiting lobby reuses the same graph and the existing own ready control without a second gate',()=>withOnline(({ui,element,ready})=>{
  ui.setStatus('connected');ui.renderRoom(structuredClone(waitingRoom),1);ui.open();
  assert(ui.map instanceof ExpeditionMap);assert.equal(ui.map.views.size,7);assert.equal(ui.map.edgeViews.length,9);assert.equal(element('onlineMapIntro').hidden,false);
  assert(element('onlineLobby').classList.contains('has-map'));assert.equal(element('onlineReady').disabled,false);
  const before=JSON.stringify(ui.roomState);ui.map.views.get('launch').button.click();
  assert.equal(ui.mapInspected,'launch');assert.match(element('onlineMapDetailState').textContent,/начнётся у места крушения/);
  assert.equal(JSON.stringify(ui.roomState),before);assert.equal(ready(),0);
  element('onlineReady').onclick();assert.equal(ready(),1);assert.equal(element('expeditionPanel').hidden,true);
  const acknowledged=structuredClone(waitingRoom);acknowledged.players[1].ready=true;ui.renderRoom(acknowledged,1);
  assert.equal(element('onlineReady').disabled,true);assert.equal(element('onlineReady').textContent,'Вы готовы');
}));

test('Online presence snapshots preserve map inspection and focus; gameplay or pause closes the initial map',()=>withOnline(({ui,element,document})=>{
  ui.setStatus('connected');ui.renderRoom(structuredClone(waitingRoom),0);ui.open();
  const node=ui.map.views.get('nav_wreck').button;node.focus();node.click();
  ui.renderRoom(structuredClone(waitingRoom),0);ui.open();assert.equal(document.activeElement,node);assert.equal(ui.mapInspected,'nav_wreck');
  ui.renderRoom({...structuredClone(waitingRoom),phase:'paused'},0);assert.equal(element('onlineMapIntro').hidden,true);assert(!element('onlineLobby').classList.contains('has-map'));
  assert.equal(element('onlineReady').textContent,'Продолжить вдвоём');
  ui.setPlaying(true);assert(!element('onlineLobby').classList.contains('show'));
}));

let passed=0;
for(const [index,{name,fn}] of cases.entries()){
  try{fn();passed++;console.log('PASS EXPEDITION UI '+(index+1)+' '+name);}
  catch(error){console.error('FAIL EXPEDITION UI '+(index+1)+' '+name+'\n'+error.stack);}
}
console.log('\nExpedition UI: '+passed+'/'+cases.length+' passed (DOM behavior; no browser layout or WebGL).');
if(passed!==cases.length)process.exitCode=1;
