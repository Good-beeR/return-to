import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {FixtureDocument} from './support/dom.mjs';
import {Simulation} from '../src/simulation.js';
import {captureState,applyState} from '../src/net-state.js';
import {JourneyUI} from '../src/journey-ui.js';
import {ACT_NODES} from '../src/act.js';
import {RUN_REPAIR, RUN_TRAVEL_TIME,completeRunEncounter} from '../src/run.js';

// Extend the shared test document locally for the chart's HTML fragments,
// data-* selectors and delegated button clicks. No browser geometry implied.
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const FixtureElement=new FixtureDocument('<body></body>').body.constructor;
class JourneyDocument extends FixtureDocument{
  createElement(tag){return new JourneyElement(tag,this);}
}
class JourneyElement extends FixtureElement{
  set innerHTML(markup){
    const fragment=new JourneyDocument('<body>'+markup.replaceAll('< ','&lt; ')+'</body>');
    const adopt=node=>{node.ownerDocument=this.ownerDocument;node.childNodes?.forEach(adopt);};
    fragment.body.childNodes.forEach(adopt);
    this.replaceChildren(...fragment.body.childNodes);
  }
  matches(selector){
    const base=selector.split('[')[0];
    if(base&&!super.matches(base))return false;
    for(const [,key,value] of selector.matchAll(/\[(data-[\w-]+)(?:="([^"]*)")?\]/g)){
      const actual=this.getAttribute(key);
      if(actual===null||value!==undefined&&value!==actual)return false;
    }
    return true;
  }
  closest(selector){
    for(let n=this;n;n=n.parentNode)if(n.matches(selector))return n;
    return null;
  }
  click(){
    assert.ok(this.getClientRects().length,'Target must be visible and attached');
    if(this.disabled)return;
    this.focus();
    const e={type:'click',target:this,preventDefault(){}};
    for(let n=this;n;n=n.parentNode){
      n.onclick?.(e);
      for(const listener of n.listeners.get('click')??[])listener(e);
    }
  }
}

const start=()=>new Simulation(17,{actOne:true});
function won(id='crash'){
  const sim=start();if(id!=='crash')sim.loadNode(id);
  sim.operation.phase='complete';assert(completeRunEncounter(sim));
  return sim;
}
function issue(sim,seat,command){
  const result=sim.runCommand(seat,{version:sim.roomVersion,choiceVersion:sim.run.choiceVersion,...command});
  assert(result.ok,JSON.stringify({result,seat,command}));
}
function view(server,onlineSeat=null){
  const sim=onlineSeat==null?server:start(),sent=[],events=[];
  if(onlineSeat!=null)applyState(sim,captureState(server));
  const ctx={visible:true,onlineSeat,intro:false};
  const ui=new JourneyUI({sim,onStart:()=>events.push('start'),onBack:()=>events.push('back'),onPause:()=>events.push('pause'),
    onCommand(seat,command){
      sent.push({seat,command});
      if(sim===server)issue(server,seat,command);
    }
  });
  const render=(options={})=>ui.update(Object.assign(ctx,options));
  const sync=()=>{applyState(sim,captureState(server));render();};
  const receive=()=>{const {seat,command}=sent.at(-1);issue(server,seat,command);sync();};
  const button=(j,v)=>{
    const b=ui.root.querySelector('[data-j="'+j+'"]'+(v==null?'':'[data-v="'+v+'"]'));
    assert.ok(b,'Missing '+j+' '+(v??'')+' in '+ui.mode);return b;
  };
  const click=(j,v)=>button(j,v).click();
  const choose=id=>{
    const i=ui.list.findIndex(x=>Object.values(x.command).includes(id));
    assert(i>=0,'Missing option '+id);click('choose',i);
  };
  const pin=id=>ui.root.querySelector('[data-stop="'+id+'"]');
  return {ui,sim,events,sent,render,sync,receive,button,click,choose,pin};
}

let count=0;
function test(name,fn){
  const descriptor=Object.getOwnPropertyDescriptor(globalThis,'document');
  Object.defineProperty(globalThis,'document',{value:new JourneyDocument(html),configurable:true});
  try{fn();console.log('PASS JOURNEY '+(++count)+' '+name);}
  finally{if(descriptor)Object.defineProperty(globalThis,'document',descriptor);else delete globalThis.document;}
}

test('Intro previews every authored stop without granting progress or choosing a destination',()=>{
  const sim=start(),before=captureState(sim);
  const {ui,render,pin,click,events,sent}=view(sim);
  render({intro:true});assert.equal(ui.mode,'intro');
  assert.equal(ui.chart.buttons.length,ACT_NODES.length);
  assert.equal(ui.chart.roads.length,ACT_NODES.flatMap(n=>n.next).length);
  for(const node of ACT_NODES){
    pin(node.id).click();assert.ok(ui.panel.textContent.includes(node.name));
    assert.equal(pin(node.id).getAttribute('aria-pressed'),'true');
    ui.handleReady(0);
  }
  click('return');click('back');click('start');
  assert.deepEqual(events,['back','start']);assert.equal(sent.length,0);
  assert.deepEqual(captureState(sim),before);
  render({intro:false});assert(ui.root.hidden);
  assert(!document.getElementById('hud').classList.contains('in-expedition'));
});

test('Shared equipment, conflicting local votes, optional preview and locked travel',()=>{
  const sim=won(),{ui,render,click,choose,pin,sent,events,button}=view(sim);
  render();assert.equal(ui.mode,'equip');assert(ui.mapEl.hidden);
  choose('sentry');click('ready',1);
  assert.equal(button('ready',1).getAttribute('aria-pressed'),'true');
  assert.deepEqual(sim.run.loadout.shared,[]);
  ui.handleReady(1);assert.equal(sent.at(-1).command.action,'clear');
  ui.handleReady(1);ui.handleReady(0);
  assert.deepEqual(sim.run.loadout.shared,['sentry']);assert.equal(ui.mode,'route');
  assert.equal(pin('sort').dataset.state,'next');
  pin('launch').click();const before=sent.length;
  ui.handleReady(0);assert.equal(sent.length,before);
  click('return');click('back');assert.deepEqual(events,['pause']);
  pin('sort').click();click('ready',1);pin('crossing').click();click('ready',0);
  assert.equal(sim.phase,'route');assert.deepEqual(sim.run.proposals.map(p=>p.nodeId),['crossing','sort']);
  click('accept',0);assert.equal(sim.run.selectedNodeId,'sort');assert.equal(ui.mode,'travel');
  assert(ui.chart.buttons.every(b=>b.disabled));
  const departed=sent.length,x=ui.chart.truck.style.left;
  ui.handleReady(1);pin('launch').click();assert.equal(sent.length,departed);
  sim.step(RUN_TRAVEL_TIME/2,[]);render();assert.notEqual(ui.chart.truck.style.left,x);
  sim.step(RUN_TRAVEL_TIME,[]);render();assert(ui.root.hidden);assert.equal(sim.run.currentNodeId,'sort');
});

test('Personal owner switching, seat restrictions and changing back to standard chassis',()=>{
  const sim=won('crossing'),{ui,render,choose,click,button,sent}=view(sim);
  render();assert.equal(ui.list[0].owner,0);
  choose('tracks');click('owner',1);assert.equal(ui.list[0].owner,1);
  choose('hover');ui.handleReady(0);assert.equal(sent.length,0);
  click('ready',1);assert.equal(ui.list[0].owner,0);
  choose('tracks');click('ready',0);assert.equal(ui.mode,'route');
  assert.deepEqual(sim.run.loadout.drive,['tracks','hover']);
  click('garage');assert.equal(ui.mode,'garage');
  click('drive','1standard');assert.deepEqual(sim.run.loadout.drive,['tracks','standard']);
  assert.equal(button('drive','1standard').getAttribute('aria-pressed'),'true');
  click('drive','1hover');click('garage');assert.equal(ui.mode,'route');
  assert.deepEqual(sim.run.loadout.drive,['tracks','hover']);
});

test('Network selection follows the authenticated seat and waits for snapshots',()=>{
  for(const [id,kind] of [['sort','drive'],['power','personal'],['press','portal']]){
    const server=won(id),{ui,render,click,button,sent,receive,sim,sync}=view(server,1);
    render();assert.equal(ui.list[0].owner,1);
    assert(button('owner',0).disabled);
    click('owner',0);ui.handleReady(0);assert.equal(sent.length,0);
    click('choose',1);const choice=ui.list[1].command.upgradeId;
    click('ready',1);assert.equal(sent.at(-1).seat,1);
    assert.deepEqual(sim.run.loadout,server.run.loadout);assert.equal(ui.list[0].owner,1);
    receive();assert.equal(sim.run.loadout[kind][1],choice);
    assert.equal(ui.list[0].owner,0);assert(button('ready',0).disabled);
    click('ready',0);ui.handleReady(1);assert.equal(sent.length,1);
    render({onlineSeat:0});assert(!button('ready',0).disabled);
    click('ready',0);assert.equal(sent.at(-1).seat,0);
    receive();assert.equal(ui.mode,'route');assert.deepEqual(sim.run.loadout,server.run.loadout);
    render({visible:false});assert(ui.root.hidden);ui.handleReady(0);assert.equal(sent.length,2);
    render({visible:true,onlineSeat:1});sync();assert.equal(ui.mode,'route');
  }
});

test('Either online seat may counter a route proposal, then accept the partner route',()=>{
  for(const seat of [0,1]){
    const server=won(),{ui,render,pin,sent,sync,receive,choose,click,button}=view(server,seat);
    render();choose('sentry');ui.handleReady(seat);receive();
    issue(server,1-seat,{action:'accept'});sync();assert.equal(ui.mode,'route');
    pin('nav').click();assert.equal(ui.peek,'nav');
    issue(server,1-seat,{action:'select',nodeId:'sort'});sync();
    assert.equal(ui.peek,null);assert.equal(ui.list[ui.index].command.nodeId,'sort');
    assert(button('ready',1-seat).disabled);
    pin('crossing').click();ui.handleReady(seat);receive();
    assert.equal(server.phase,'route');assert.equal(server.run.proposals[seat].nodeId,'crossing');
    assert.equal(server.run.proposals[1-seat].nodeId,'sort');
    pin('sort').click();click('ready',seat);receive();
    assert.equal(server.phase,'travel');assert.equal(server.run.selectedNodeId,'sort');
    assert(sent.every(packet=>packet.seat===seat));
  }
});

test('Old room and decision versions cannot turn a stale key press into a new vote',()=>{
  const sim=won(),{ui,render,choose,sent}=view(sim);
  render();choose('sentry');
  const command=ui.list[ui.index].command;
  issue(sim,1,command);
  ui.handleReady(0);assert.equal(sent.length,0);assert.equal(ui.stamp.choiceVersion,sim.run.choiceVersion);
  sim.roomVersion++;
  ui.handleReady(0);assert.equal(sent.length,0);assert.equal(ui.stamp.version,sim.roomVersion);
  ui.handleReady(0);assert.equal(sent.length,1);assert.equal(sent[0].command.version,sim.roomVersion);
  assert.deepEqual(sim.run.loadout.shared,['sentry']);
});

test('Remote repair opens the right hull, requires one partner and spends only after acknowledgement',()=>{
  const server=won();server.heroes[1].hp=11;
  const {ui,render,click,button,sim,sent,sync,receive}=view(server,0);
  render();assert.equal(ui.mode,'equip');
  issue(server,1,{action:'repair',target:'vector'});sync();
  assert.equal(ui.mode,'garage');assert.equal(ui.list[ui.index].command.target,'vector');
  assert(button('ready',1).disabled);assert(button('choose',0).disabled);
  click('ready',1);ui.handleReady(1);assert.equal(sent.length,0);
  click('ready',0);assert.equal(sent.at(-1).command.target,'vector');
  assert.equal(sim.run.scrap,5);assert.equal(sim.heroes[1].hp,11);
  receive();assert.equal(sim.heroes[1].hp,11+RUN_REPAIR.amount);
  assert.equal(sim.run.scrap,5-RUN_REPAIR.cost);assert(ui.list.every(x=>x.disabled));
  ui.handleReady(0);assert.equal(sent.length,1);
  click('garage');assert.equal(ui.mode,'equip');
});

test('Event disagreement, shared outcome, low budget and free market exit',()=>{
  const sim=start();sim.loadNode('crane');
  const {ui,render,choose,click}=view(sim);
  render();assert.equal(ui.mode,'stop');
  choose('sell');click('ready',0);choose('keep');click('ready',1);
  assert.equal(sim.run.station.resolved,false);assert.equal(sim.run.scrap,0);
  click('accept',1);assert.equal(ui.mode,'route');assert.equal(sim.run.scrap,2);
  assert.equal(sim.run.flags.crane,false);
  sim.loadNode('marketA');render();assert.equal(ui.mode,'stop');
  assert(ui.list.some(x=>x.disabled));assert.equal(ui.list[ui.index].command.optionId,'pass');
  click('ready',1);click('ready',0);assert.equal(sim.run.scrap,2);assert.equal(ui.mode,'route');
});
test('Market keyboard navigation reaches all affordable offers across gaps in both directions',()=>{
  const sim=won(),{ui,render,choose,click,button}=view(sim);
  render();choose('sentry');click('ready',1);click('ready',0);
  sim.loadNode('marketA');render();assert.equal(sim.run.scrap,5);
  assert.equal(ui.mode,'stop');
  const options=ui.list.filter(x=>!x.disabled).map(x=>x.command.optionId);
  assert.equal(options.filter(id=>id.startsWith('swap:')).length,2);
  for(const [i,x] of ui.list.entries())if(x.disabled)assert(button('choose',i).disabled);
  for(const [key,order] of [['ArrowRight',options],['ArrowLeft',[options[0],...options.slice(1).reverse()]]]){
    for(const id of order){
      assert.equal(ui.list[ui.index].command.optionId,id);
      ui.poll({consume:code=>code===key},[]);
    }
    assert.equal(ui.list[ui.index].command.optionId,options[0]);
  }
  click('ready',1);assert.deepEqual(sim.run.loadout.shared,['sentry']);
  click('ready',0);
  assert.deepEqual(sim.run.loadout.shared,[options[0].split(':')[2]]);
  assert.equal(sim.run.scrap,1);assert.equal(ui.mode,'route');
});

test('Keyboard and assigned gamepad navigation fire on edges and ignore a held button on open',()=>{
  const sim=won(),{ui,render,sent}=view(sim);
  render();
  const pad={index:5,buttons:[{pressed:true}],axes:[0,0]};
  const poll=key=>ui.poll({consume:id=>id===key,padAssignments:new Map([[5,1]])},[null,pad]);
  poll();poll();assert.equal(sent.length,0);
  pad.buttons[0].pressed=false;poll('ArrowRight');assert.equal(ui.index,1);
  pad.axes[0]=1;poll();poll();assert.equal(ui.index,2);
  pad.buttons[0].pressed=true;poll();poll();assert.equal(sent.length,1);assert.equal(sent[0].seat,1);
  poll('KeyG');assert.equal(ui.mode,'garage');poll('KeyG');assert.equal(ui.mode,'equip');
});
test('Hull status before spending scrap reflects only damage and disappears after a purchase',()=>{
  const sim=won();
  sim.heroes[0].hp=30;
  sim.core.hp=25;
  const {ui,render,click}=view(sim);
  render();
  assert.equal(ui.root.querySelectorAll('[data-hull]').length,2);
  assert.equal(ui.root.querySelector('[data-hull="2"]').getAttribute('data-critical'),'true');
  click('garage');click('ready',0);click('ready',1);click('garage');
  assert.equal(sim.heroes[0].hp,50);
  assert.equal(ui.root.querySelectorAll('[data-hull]').length,1);
});
console.log('Journey controls: '+count+' checks passed.');
