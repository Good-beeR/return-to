import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ExpeditionUI } from '../src/expedition-ui.js';
import { UI } from '../src/ui.js';
import { createRunState, completeRunEncounter, applyRunCommand, getRunNode } from '../src/run.js';
import { getEncounterDef } from '../src/encounters.js';
import { getUpgradeDef, getPendingUpgradeOffers } from '../src/upgrades.js';
import { FixtureDocument } from './support/dom.mjs';

const html=readFileSync(new URL('../index.html',import.meta.url),'utf8'),cases=[];
const test=(name,fn)=>cases.push({name,fn});
function makeWorld(){return {
  run:createRunState(773),roomVersion:1,room:0,phase:'combat',time:0,events:[],core:{hp:82,max:100},team:{hp:93,max:100},
  heroes:[{id:0,hp:43,maxHp:50,characterId:'atlas',stun:0,ability:{charges:1,maxCharges:1,cooldown:0,cooldownDuration:10,activeT:0}},{id:1,hp:50,maxHp:50,characterId:'vector',stun:0,ability:{charges:1,maxCharges:1,cooldown:0,cooldownDuration:8,activeT:0}}],
  operation:{phase:'complete',revision:2},getLevel(){return{id:getEncounterDef(getRunNode(this.run.currentNodeId).encounterId).levelId};},
  getControlPolicy(){return{combat:this.phase==='combat'&&['working','boarding'].includes(this.operation.phase)};},
  clearEncounter(){},ev(event){this.events.push(event);},runCommand(seat,command){return applyRunCommand(this,seat,command);}
};}
function finish(sim,nodeId='crash'){sim.phase='combat';sim.operation.phase='complete';sim.run.currentNodeId=nodeId;assert(completeRunEncounter(sim));}
function issue(sim,seat,command){const result=applyRunCommand(sim,seat,{version:sim.roomVersion,choiceVersion:sim.run.choiceVersion,...command});assert(result.ok,result.message);}
function claim(sim){for(const offer of getPendingUpgradeOffers(sim.run))issue(sim,offer.seat??0,{action:'equip',offerId:offer.id,upgradeId:offer.choices[0]});}
function withDocument(fn){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'document'),document=new FixtureDocument(html);document.createElementNS=(_ns,tag)=>document.createElement(tag);
  Object.defineProperty(globalThis,'document',{value:document,configurable:true});
  try{return fn(document);}finally{if(descriptor)Object.defineProperty(globalThis,'document',descriptor);else delete globalThis.document;}
}
function fixture(fn,{seat=null,apply=true,sim=makeWorld()}={}){return withDocument(document=>{
  const sent=[],ui=new ExpeditionUI({sim,onCommand(owner,command){sent.push({seat:owner,command:structuredClone(command)});if(apply)issue(sim,owner,command);}});
  const el=id=>document.getElementById(id),render=(extra={})=>ui.update({visible:true,onlineSeat:seat,...extra});
  const click=button=>{assert(button.getClientRects().length,'Control must be visible');button.click();};
  return fn({ui,sim,document,sent,el,render,click});
});}

test('Intro has no reward UI and rendering never grants a free module',()=>fixture(({sim,ui,el,render})=>{
  const before=JSON.stringify(sim.run);for(let n=0;n<10;n++)render({intro:true});
  assert.equal(el('expeditionEquipment').hidden,true);assert.equal(ui.map.views.size,7);assert.equal(JSON.stringify(sim.run),before);
}));
test('First find presents two candidates and four slots; inspection never sends equip',()=>fixture(({sim,ui,sent,el,render,click})=>{
  finish(sim);const before=JSON.stringify(sim.run);render();
  assert.equal(ui.loadoutViews.length,4);assert.equal(ui.offerCardViews.size,2);assert.equal(el('expeditionOffers').hidden,false);
  const offer=sim.run.upgradeOffers[0],id=offer.choices[1];click(ui.offerCardViews.get(id).button);
  assert.equal(el('expeditionDiagram').dataset.upgradeId,id);
  assert.equal(el('expeditionDetailTitle').textContent,getUpgradeDef(id).name);assert.equal(el('expeditionInstall').hidden,false);
  assert.equal(el('expeditionSelect').hidden,true);assert.equal(sent.length,0);assert.equal(JSON.stringify(sim.run),before);
}));
test('Switching tabs preserves the inspected arena without picking a route or equipping a module',()=>fixture(({sim,ui,sent,el,render,click})=>{
  finish(sim);render();const before=JSON.stringify(sim.run);
  click(ui.map.views.get('power_foundry').button);click(el('expeditionKitTab'));
  assert.equal(el('expeditionDetail').dataset.page,'equipment');
  click(el('expeditionMapTab'));render();
  assert.equal(el('expeditionDetail').dataset.page,'map');
  assert.equal(el('expeditionPlan').dataset.nodeId,'power_foundry');
  assert.deepEqual(sent,[]);assert.equal(JSON.stringify(sim.run),before);
}));
test('Local installs move to the other pilot and then restore the selected route without auto-ready',()=>fixture(({sim,ui,sent,el,render,click})=>{
  finish(sim);claim(sim);finish(sim,'power_yard');render();
  const [first,second]=getPendingUpgradeOffers(sim.run);
  click(ui.map.views.get('scrap_exchange').button);click(el('expeditionSelect'));render();
  click(el('expeditionKitTab'));assert.equal(ui.inspectedUpgrade.offerId,first.id);
  click(el('expeditionInstall'));render();
  assert.equal(ui.inspectedUpgrade.offerId,second.id);assert.equal(el('expeditionDetail').dataset.page,'equipment');
  click(el('expeditionInstall'));render();
  assert.equal(el('expeditionDetail').dataset.page,'map');assert.equal(el('expeditionPlan').dataset.nodeId,'scrap_exchange');
  assert.deepEqual(sent.map(s=>[s.seat,s.command.action]),[[0,'select'],[first.seat,'equip'],[second.seat,'equip']]);
  assert.deepEqual(sim.run.ready,[false,false]);
}));
test('Selecting a route leaves the pending find visible and keeps both ready buttons blocked',()=>fixture(({sim,ui,el,render,click})=>{
  finish(sim);render();click(ui.map.views.get('power_yard').button);click(el('expeditionSelect'));render();
  assert.equal(sim.run.selectedNodeId,'power_yard');assert.equal(el('expeditionOffers').hidden,false);
  assert.equal(el('expeditionReady0').disabled,true);assert.equal(el('expeditionReady1').disabled,true);
  assert.match(el('expeditionReadyNote').textContent,/оснащение/);assert.equal(ui.handleReady(0),false);
}));
test('One explicit install sends the shown IDs and versions, then collapses completed offers',()=>fixture(({sim,ui,sent,el,render,click})=>{
  finish(sim);render();const offer=sim.run.upgradeOffers[0],id=offer.choices[1],version=sim.roomVersion,choiceVersion=sim.run.choiceVersion;
  click(ui.offerCardViews.get(id).button);click(el('expeditionInstall'));
  assert.deepEqual(sent,[{seat:0,command:{action:'equip',offerId:offer.id,upgradeId:id,version,choiceVersion}}]);
  render();assert.equal(el('expeditionOffers').hidden,true);assert.equal(el('expeditionInstall').disabled,true);
  assert.match(ui.loadoutViews[0].button.textContent,new RegExp(getUpgradeDef(id).name));assert.equal(ui.loadoutViews[0].button.dataset.state,'installed');
  click(ui.map.views.get('power_foundry').button);click(el('expeditionSelect'));render();assert.equal(el('expeditionReady0').disabled,false);
}));
test('The online guest can inspect common candidates but cannot install either or masquerade as host',()=>fixture(({sim,ui,sent,el,render,click})=>{
  finish(sim);render();const offer=sim.run.upgradeOffers[0];click(ui.offerCardViews.get(offer.choices[1]).button);
  assert.match(el('expeditionChoiceHint').textContent,/Атлас выбирает оснащение/);
  assert.equal(el('expeditionInstall').disabled,true);assert.match(el('expeditionInstall').textContent,/Атлас/);
  assert.equal(ui.installInspected(),false);assert.equal(ui.command(1,{action:'equip',offerId:offer.id,upgradeId:offer.choices[0]}),false);assert.equal(sent.length,0);
},{seat:1}));
test('Each online player initially sees their own personal reward and may inspect both heroes',()=>{
  for(const seat of [0,1])fixture(({sim,ui,sent,el,render,click})=>{
    finish(sim);claim(sim);finish(sim,'power_foundry');render();
    const own=getPendingUpgradeOffers(sim.run).find(offer=>offer.seat===seat),other=getPendingUpgradeOffers(sim.run).find(offer=>offer.seat!==seat);
    assert.equal(ui.activeOfferId,own.id);assert.equal(ui.offerTabViews.size,2);assert.equal(el('expeditionInstall').disabled,false);
    click(ui.offerTabViews.get(other.id));assert.equal(el('expeditionInstall').disabled,true);assert.equal(sent.length,0);
    click(ui.offerTabViews.get(own.id));click(el('expeditionInstall'));render();assert.equal(sent.length,1);assert.equal(sent[0].seat,seat);
    assert.equal(sim.run.loadout.personal[1-seat],null);assert.equal(el('expeditionOffers').hidden,false);
    assert.equal(el('expeditionReady'+seat).disabled,true);
  },{seat});
});
test('Local players make both personal choices without an additional confirmation or duplicate handlers',()=>fixture(({sim,ui,sent,el,render,click})=>{
  finish(sim);claim(sim);finish(sim,'power_yard');for(let n=0;n<30;n++)render();
  click(el('expeditionInstall'));render();assert.equal(sent.length,1);
  const vector=sim.run.upgradeOffers.find(offer=>offer.seat===1);click(ui.offerTabViews.get(vector.id));click(ui.offerCardViews.get('vector_long').button);click(el('expeditionInstall'));render();
  assert.equal(sent.length,2);assert.equal(sent[1].seat,1);assert.deepEqual(sim.run.loadout.personal,['atlas_wide','vector_long']);
  assert.equal(el('expeditionOffers').hidden,true);assert.equal(ui.loadoutViews[3].button.dataset.state,'installed');
}));
test('Snapshot or route changes before repaint reject an installation the player has not seen',()=>fixture(({sim,ui,sent,el,render,click})=>{
  finish(sim);render();issue(sim,0,{action:'select',nodeId:'power_yard'});
  click(el('expeditionInstall'));assert.equal(sent.length,0);assert.equal(ui.installInspected(),false);
  render();click(el('expeditionInstall'));assert.equal(sent.length,1);assert.equal(sent[0].command.choiceVersion,sim.run.choiceVersion);
},{apply:false}));
test('Read-only client rendering and inspection keep authoritative offers stable through hide/reset',()=>fixture(({sim,ui,sent,render,click})=>{
  finish(sim);render();const before=JSON.stringify(sim.run),offer=sim.run.upgradeOffers[0];
  click(ui.offerCardViews.get(offer.choices[1]).button);for(let n=0;n<50;n++)render();
  assert.equal(ui.inspectedUpgrade.upgradeId,offer.choices[1]);render({visible:false});ui.reset();render();
  assert.equal(JSON.stringify(sim.run),before);assert.equal(sent.length,0);assert.deepEqual(sim.run.upgradeOffers[0].choices,offer.choices);
},{apply:false}));
test('A later find exposes a second slot and preserves previously installed module inspection',()=>fixture(({sim,ui,el,render,click})=>{
  finish(sim);claim(sim);finish(sim,'power_yard');claim(sim);finish(sim,'scrap_exchange');render();
  assert.equal(ui.loadoutViews[0].button.dataset.state,'installed');assert.equal(ui.loadoutViews[1].button.dataset.state,'pending');
  const id=sim.run.loadout.shared[0];click(ui.loadoutViews[0].button);assert.equal(el('expeditionDetailTitle').textContent,getUpgradeDef(id).name);assert.equal(el('expeditionInstall').disabled,true);
  click(ui.loadoutViews[1].button);assert.equal(el('expeditionInstall').disabled,false);assert.equal(ui.inspectedUpgrade.offerId,getPendingUpgradeOffers(sim.run)[0].id);
}));
test('Ability HUD shows authoritative charges/cooldown and never advances clocks',()=>withDocument(document=>{
  const sim=makeWorld();sim.phase='combat';sim.operation.phase='working';const h=sim.heroes[1];
  h.ability={charges:1,maxCharges:2,cooldown:5.5,cooldownDuration:8,activeT:0};sim.run.loadout.personal[1]='vector_double';
  const button=document.getElementById('ability2');button.style.setProperty=(key,value)=>{button.style[key]=value;};
  const view={ability:button,abilityState:document.getElementById('abilityState2'),abilityKey:document.getElementById('abilityKey2')};
  const ui={sim,operators:[null,view],playing:true};const before=JSON.stringify(h.ability);
  for(let n=0;n<10;n++)UI.prototype.updateAbility.call(ui,h,true,false);
  assert.equal(view.abilityState.textContent,'1 / 2 · 6 с');assert.equal(button.disabled,false);assert.equal(button.dataset.state,'ready');
  assert.match(button.title,/Двойной манёвр/);assert.equal(JSON.stringify(h.ability),before);
  h.ability.charges=0;UI.prototype.updateAbility.call(ui,h,true,false);assert.equal(button.disabled,true);
  h.ability.charges=1;UI.prototype.updateAbility.call(ui,h,true,true);assert.equal(button.disabled,true);assert.equal(view.abilityKey.hidden,true);
}));
test('Ability requests require own hero, current room/revision, combat, and actual readiness',()=>{
  const sim=makeWorld();sim.phase='combat';sim.operation.phase='working';const sent=[];
  const ui={sim,playing:true,helpOpen:false,onlineSeat:1,presentedAbilities:{roomVersion:sim.roomVersion,revision:sim.operation.revision},onAbility:(seat,stamp)=>sent.push({seat,stamp})};
  assert.equal(UI.prototype.requestAbility.call(ui,0),false);assert.equal(UI.prototype.requestAbility.call(ui,1),true);
  assert.deepEqual(sent,[{seat:1,stamp:{roomVersion:1,revision:2}}]);
  sim.heroes[1].stun=1;assert.equal(UI.prototype.requestAbility.call(ui,1),false);sim.heroes[1].stun=0;
  sim.heroes[1].ability.activeT=.1;assert.equal(UI.prototype.requestAbility.call(ui,1),false);sim.heroes[1].ability.activeT=0;
  sim.heroes[1].ability.charges=0;assert.equal(UI.prototype.requestAbility.call(ui,1),false);sim.heroes[1].ability.charges=1;
  sim.operation.revision++;assert.equal(UI.prototype.requestAbility.call(ui,1),false);sim.operation.revision--;
  sim.roomVersion++;assert.equal(UI.prototype.requestAbility.call(ui,1),false);sim.roomVersion--;
  sim.operation.phase='setup';assert.equal(UI.prototype.requestAbility.call(ui,1),false);sim.operation.phase='working';
  ui.playing=false;assert.equal(UI.prototype.requestAbility.call(ui,1),false);assert.equal(sent.length,1);
});
test('Practice introduces both abilities on simulation time without changing lesson progress or gating play',()=>withDocument(document=>{
  const sim=makeWorld();sim.phase='combat';sim.operation.phase='working';sim.time=40;
  sim.tutorial={active:true,stage:'practice',practiceEnemyIds:[],practiceKills:0,practiceTotal:2};
  const ui={sim,helpOpen:false,onlineSeat:null,guideStep:'',guideAge:0,guideContent:'',abilityGuideStart:null};
  const before=JSON.stringify(sim);UI.prototype.tutorial.call(ui);
  assert.match(document.getElementById('guideKicker').textContent,/АТЛАС/);assert.match(document.getElementById('guideText').innerHTML,/Space/);
  for(let n=0;n<20;n++)UI.prototype.tutorial.call(ui);
  assert.equal(JSON.stringify(sim),before);assert.match(document.getElementById('guideKicker').textContent,/АТЛАС/);
  sim.time=46;UI.prototype.tutorial.call(ui);assert.match(document.getElementById('guideKicker').textContent,/ВЕКТОР/);
  assert.match(document.getElementById('guideText').innerHTML,/Поле на время закрыто/);assert.equal(sim.tutorial.stage,'practice');
  sim.time=52;UI.prototype.tutorial.call(ui);assert.match(document.getElementById('guideKicker').textContent,/ЗАКРЕПЛЕНИЕ/);
  assert.equal(sim.tutorial.stage,'practice');assert.equal(sim.phase,'combat');
}));

let passed=0;
for(const [index,{name,fn}] of cases.entries()){try{fn();passed++;console.log('PASS UPGRADE UI '+(index+1)+' '+name);}catch(error){console.error('FAIL '+name+'\n'+error.stack);process.exitCode=1;}}
console.log(`${passed}/${cases.length} upgrade UI checks passed (DOM behavior, no browser layout claims)`);
