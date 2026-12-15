import { GAMEPLAY_REVISION } from '../src/network-protocol.js';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from '../vendor/ws/wrapper.mjs';
import { createServer, PROTOCOL_VERSION } from '../server/index.mjs';
import { getRunChoices, RUN_TRAVEL_TIME, RUN_REPAIR } from '../src/run.js';
import { CFG } from '../src/config.js';
import { getPendingUpgradeOffers } from '../src/upgrades.js';

const cases=[];
const test=(name,fn)=>cases.push({name,fn});
const neutral=()=>({mx:0,mz:0,turn:0,aim:null,catch:false,catchPressed:false,abilityPressed:false,interactPressed:false,supportPressed:false});

class ExpeditionPeer{
  constructor(url,origin){
    this.ws=new WebSocket(url,{origin});this.messages=[];this.waiters=[];
    this.controlEpoch=null;this.stageRevision=0;this.state=null;this.packet=null;this.seq=0;this.ping=0;
    this.ws.on('error',()=>{});
    this.ws.on('message',data=>{
      const message=JSON.parse(data.toString());
      if(Number.isSafeInteger(message.controlEpoch))this.controlEpoch=message.controlEpoch;
      if(message.type==='state'){this.stageRevision=message.state.operation?.revision??0;this.state=message.state;this.packet=message;}
      this.messages.push(message);
      for(const waiter of [...this.waiters])if(waiter.predicate(message)){
        this.waiters.splice(this.waiters.indexOf(waiter),1);clearTimeout(waiter.timer);waiter.resolve(message);
      }
    });
  }
  async open(){await once(this.ws,'open');return this;}
  send(message){
    const packet=['input','expedition'].includes(message.type)?{controlEpoch:this.controlEpoch,...(message.type==='input'?{stageRevision:this.stageRevision}:{}),...message}:message;
    this.ws.send(JSON.stringify(packet));
  }
  wait(predicate){return new Promise((resolve,reject)=>{
    const waiter={predicate,resolve,timer:null};
    waiter.timer=setTimeout(()=>{this.waiters.splice(this.waiters.indexOf(waiter),1);reject(new Error('Expedition WebSocket response timed out'));},3000);
    this.waiters.push(waiter);
  });}
  async request(message,predicate){const pending=this.wait(predicate);this.send(message);return pending;}
  async barrier(){const id=++this.ping;return this.request({type:'ping',sentAt:id},message=>message.type==='pong'&&message.sentAt===id);}
  command(action,extra={}){return {action,version:this.state.roomVersion,choiceVersion:this.state.run.choiceVersion,...extra};}
  async expedition(action,extra={}){
    await this.barrier();
    return this.request({type:'expedition',command:this.command(action,extra)},message=>message.type==='state');
  }
  async input(command=neutral()){this.send({type:'input',seq:++this.seq,command});await this.barrier();}
  async close(){if(this.ws.readyState===WebSocket.CLOSED)return;const closed=once(this.ws,'close');this.ws.close();await closed;}
  destroy(){for(const waiter of this.waiters)clearTimeout(waiter.timer);this.waiters=[];this.ws.terminate();}
}

async function fixture(fn){
  let clock=1000;
  const server=createServer({autoTick:false,now:()=>clock,operations:false}),peers=[];
  const address=await server.listen(0,'127.0.0.1');
  const origin=`http://127.0.0.1:${address.port}`,url=`ws://127.0.0.1:${address.port}/ws`;
  const peer=async()=>{const p=new ExpeditionPeer(url,origin);peers.push(p);return p.open();};
  const pair=async()=>{
    const host=await peer(),welcome=await host.request({type:'create',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION},m=>m.type==='welcome');
    const guest=await peer(),guestWelcome=await guest.request({type:'join',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION,room:welcome.room},m=>m.type==='welcome');
    await host.request({type:'ready'},m=>m.type==='room'&&m.players[0].ready);
    await guest.request({type:'ready'},m=>m.type==='room'&&m.phase==='playing');
    server.step();
    await Promise.all([host.barrier(),guest.barrier()]);
    return {host,guest,welcome,guestWelcome,room:server.rooms.get(welcome.room)};
  };
  try{await fn({server,peer,pair,advance:ms=>{clock+=ms;}});}
  finally{for(const p of peers)p.destroy();await server.close();}
}

// These are lifecycle/transport scenarios, not simulated human victories.
// Only encounter completion is arranged directly; all route decisions,
// repairs, readiness, reconnects and restarts travel over actual WebSockets.
function finishEncounter(server,room){
  const sim=room.sim;assert.equal(sim.phase,'combat');
  sim.tutorial=null;sim.enemies.length=0;sim.projectiles.length=0;sim.spawnQueue.length=0;
  sim.waveIndex=sim.getEncounter().waves.length;
  server.step();
  assert.ok(['route','victory'].includes(sim.phase));
}
async function agree(host,guest,room){
  await Promise.all([host.barrier(),guest.barrier()]);
  assert.deepEqual(host.state,guest.state);
  assert.deepEqual(host.state.run,room.sim.run);
}
async function chooseAndDepart(host,guest,nodeId){
  await host.expedition('select',{nodeId});
  await guest.expedition('ready',{ready:true});
  await host.expedition('ready',{ready:true});
}
async function claimEquipment(host,guest,room){
  await Promise.all([host.barrier(),guest.barrier()]);
  for(const offer of getPendingUpgradeOffers(room.sim.run)){
    const peer=offer.seat===1?guest:host;
    await peer.expedition('equip',{offerId:offer.id,upgradeId:offer.choices[0]});
    await Promise.all([host.barrier(),guest.barrier()]);
    assert.equal(offer.selectedId,offer.choices[0]);
  }
}
function arrive(server,room){
  const previous=room.sim.roomVersion;
  for(let n=0;n<Math.ceil(RUN_TRAVEL_TIME/CFG.dt)+2&&room.sim.phase==='travel';n++)server.step();
  assert.equal(room.sim.phase,'combat');assert.equal(room.sim.roomVersion,previous+1);
}

test('Old clients and malformed expedition commands cannot enter or alter progression',()=>fixture(async({server,peer,pair})=>{
  const old=await peer();
  const mismatch=await old.request({type:'create',protocol:4},m=>m.type==='error');
  assert.equal(mismatch.code,'protocol_mismatch');assert.equal(server.rooms.size,0);
  const {host,room}=await pair(),before=structuredClone(room.sim.run);
  const valid=host.command('select',{nodeId:'power_yard'});
  for(const command of [null,[],{...valid,action:'loadNode'},{...valid,version:1.5},{...valid,choiceVersion:-1},
    {...valid,nodeId:{}},{...valid,action:'ready',ready:'yes'},{...valid,action:'repair',target:'enemies'}]){
    const error=await host.request({type:'expedition',command},m=>m.type==='error');
    assert.equal(error.code,'bad_message');assert.deepEqual(room.sim.run,before);
  }
  const premature=await host.request({type:'expedition',command:valid},m=>m.type==='error');
  assert.equal(premature.code,'phase');assert.deepEqual(room.sim.run,before);
}));

test('Two clients share rewards, host spending and seat-owned readiness; stale repairs do not spend twice',()=>fixture(async({server,pair})=>{
  const {host,guest,room}=await pair();
  const [atlas,vector]=room.sim.heroes;
  atlas.hp=17;vector.hp=33;
  finishEncounter(server,room);await claimEquipment(host,guest,room);await agree(host,guest,room);
  assert.equal(host.state.phase,'route');assert.deepEqual(host.state.run.completed,['crash']);
  const reward=structuredClone(host.state.run.result),nodeId=getRunChoices(host.state.run)[0].id;
  const forged=await guest.request({type:'expedition',seat:0,command:guest.command('select',{nodeId,seat:0})},m=>m.type==='error');
  assert.equal(forged.code,'host');assert.equal(room.sim.run.selectedNodeId,null);
  const selected=await host.expedition('select',{nodeId});
  assert.equal(selected.tick,host.messages.findLast(m=>m.type==='state'&&m.state.phase==='route'&&m.state.run.selectedNodeId===null).tick);
  await guest.barrier();
  await guest.request({type:'expedition',seat:0,command:guest.command('ready',{ready:true,seat:0})},m=>m.type==='state');
  assert.deepEqual(room.sim.run.ready,[false,true]);
  const oldReady=guest.command('ready',{ready:true}),repair=host.command('repair',{target:'atlas'});
  const oldHp=atlas.hp,untouched=vector.hp,oldScrap=room.sim.run.scrap;
  const repaired=await host.request({type:'expedition',command:repair},m=>m.type==='state');
  assert.equal(atlas.hp,oldHp+RUN_REPAIR.amount);assert.equal(vector.hp,untouched);
  assert.deepEqual(repaired.state.heroes.map(h=>h.hp),[atlas.hp,untouched]);
  assert.equal(room.sim.run.scrap,oldScrap-RUN_REPAIR.cost);assert.deepEqual(room.sim.run.ready,[false,false]);
  assert.ok(repaired.stateSeq>selected.stateSeq,'decisions on one tick have distinct snapshot sequences');
  const hp=atlas.hp,scrap=room.sim.run.scrap;
  assert.equal((await host.request({type:'expedition',command:repair},m=>m.type==='error')).code,'choice');
  assert.equal((await guest.request({type:'expedition',command:oldReady},m=>m.type==='error')).code,'choice');
  assert.equal(atlas.hp,hp);assert.equal(vector.hp,untouched);assert.equal(room.sim.run.scrap,scrap);assert.deepEqual(room.sim.run.ready,[false,false]);
  await agree(host,guest,room);assert.deepEqual(host.state.run.result,reward);
}));

test('Both confirmations cause one departure, and old combat input cannot cross either boundary',()=>fixture(async({server,pair})=>{
  const {host,guest,room,welcome}=await pair();
  const combatControls=room.controlEpoch;
  await guest.input({...neutral(),mx:1,catch:true,catchPressed:true});
  finishEncounter(server,room);await claimEquipment(host,guest,room);await agree(host,guest,room);
  assert.ok(room.controlEpoch>combatControls);assert.equal(room.players[1].actions.length,0);
  const nodeId=getRunChoices(host.state.run)[0].id;
  await host.expedition('select',{nodeId});await guest.expedition('ready',{ready:true});
  assert.equal(room.sim.phase,'route');server.step(120);assert.equal(room.sim.phase,'route');
  const routeControls=room.controlEpoch,oldChoice=host.command('ready',{ready:true});
  await host.expedition('ready',{ready:true});await agree(host,guest,room);
  assert.equal(room.sim.phase,'travel');assert.ok(room.controlEpoch>routeControls);
  const travelT=room.sim.run.travelT,departureCount=host.messages.flatMap(m=>m.events??[]).filter(e=>e.t==='departure').length;
  await guest.expedition('ready',{ready:true});
  assert.equal(room.sim.run.travelT,travelT);assert.equal(host.messages.flatMap(m=>m.events??[]).filter(e=>e.t==='departure').length,departureCount);
  await guest.input({...neutral(),mx:1,catch:true,catchPressed:true});
  assert.equal(room.players[1].command.mx,0);assert.equal(room.players[1].actions.length,0);
  const travelControls=room.controlEpoch;
  arrive(server,room);await agree(host,guest,room);
  assert.equal(room.id,welcome.room);assert.equal(room.sim.run.currentNodeId,nodeId);assert.ok(room.controlEpoch>travelControls);
  const spawns=room.sim.heroes.map(h=>({x:h.x,z:h.z})),releases=room.sim.stats.manualReleases;
  guest.send({type:'input',seq:999,controlEpoch:routeControls,command:{...neutral(),mx:1,catch:true,catchPressed:true}});
  await guest.barrier();server.step(2);
  assert.deepEqual(room.sim.heroes.map(h=>({x:h.x,z:h.z})),spawns);assert.equal(room.sim.stats.manualReleases,releases);
  const stale=await host.request({type:'expedition',controlEpoch:routeControls,command:oldChoice},m=>m.type==='error');
  assert.equal(stale.code,'expedition_stale');assert.equal(room.sim.run.currentNodeId,nodeId);
}));

test('Route liveness is neutral; a truly stalled peer pauses and clears departure readiness',()=>fixture(async({server,pair,advance})=>{
  const {host,guest,room}=await pair();finishEncounter(server,room);await claimEquipment(host,guest,room);await agree(host,guest,room);
  const positions=room.sim.heroes.map(h=>({x:h.x,z:h.z})),combatTime=room.sim.time;
  for(let n=0;n<10;n++){
    advance(500);await Promise.all([host.input({...neutral(),mx:1,catch:true,catchPressed:true}),guest.input()]);
    server.step(30);assert.equal(room.phase,'playing');assert.equal(room.sim.phase,'route');
  }
  assert.equal(room.sim.time,combatTime);assert.deepEqual(room.sim.heroes.map(h=>({x:h.x,z:h.z})),positions);
  assert.equal(room.players[0].actions.length,0);assert.equal(room.sim.stats.manualReleases,0);
  await host.expedition('select',{nodeId:getRunChoices(room.sim.run)[0].id});await host.expedition('ready',{ready:true});
  advance(1501);await host.input();server.step();
  assert.equal(room.phase,'paused');assert.equal(room.pauseReason,'connection_stalled');assert.deepEqual(room.sim.run.ready,[false,false]);
}));

test('Reconnect on the route restores the selected destination and rewards without events or automatic departure',()=>fixture(async({server,pair,peer})=>{
  const {host,guest,guestWelcome,room}=await pair();finishEncounter(server,room);await claimEquipment(host,guest,room);await agree(host,guest,room);
  const nodeId=getRunChoices(room.sim.run)[0].id;
  await host.expedition('select',{nodeId});await guest.expedition('ready',{ready:true});await agree(host,guest,room);
  const before=structuredClone(room.sim.run),oldControls=room.controlEpoch,oldReady=guest.command('ready',{ready:true});
  const paused=host.wait(m=>m.type==='room'&&m.phase==='paused');await guest.close();await paused;
  server.step(500);assert.equal(room.sim.phase,'route');assert.deepEqual(room.sim.run.ready,[false,false]);
  const recovered=await peer();
  await recovered.request({type:'join',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:guestWelcome.token},m=>m.type==='welcome');
  await recovered.barrier();assert.equal(recovered.state.run.selectedNodeId,nodeId);assert.deepEqual(recovered.state.run.result,before.result);
  assert.deepEqual(recovered.state.run.completed,before.completed);assert.deepEqual(recovered.state.run.parts,before.parts);assert.equal(recovered.state.run.scrap,before.scrap);
  assert.deepEqual(recovered.packet.events,[]);assert.equal(room.phase,'paused');
  await host.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');server.step(120);
  assert.equal(room.sim.phase,'route');assert.deepEqual(room.sim.run.ready,[false,false]);
  const stale=await recovered.request({type:'expedition',controlEpoch:oldControls,command:oldReady},m=>m.type==='error');
  assert.equal(stale.code,'expedition_stale');assert.deepEqual(room.sim.run.ready,[false,false]);
  await agree(host,recovered,room);
}));

test('Disconnect during travel cancels departure; both must confirm again after recovery',()=>fixture(async({server,pair,peer})=>{
  const {host,guest,guestWelcome,room}=await pair();finishEncounter(server,room);await claimEquipment(host,guest,room);await agree(host,guest,room);
  const nodeId=getRunChoices(room.sim.run)[0].id;await chooseAndDepart(host,guest,nodeId);server.step(30);
  assert.equal(room.sim.phase,'travel');assert.ok(room.sim.run.travelT<RUN_TRAVEL_TIME);
  const result=structuredClone(room.sim.run.result),completed=[...room.sim.run.completed],version=room.sim.roomVersion;
  const paused=host.wait(m=>m.type==='room'&&m.phase==='paused');await guest.close();await paused;
  assert.equal(room.sim.phase,'route');assert.equal(room.sim.run.travelT,0);assert.deepEqual(room.sim.run.ready,[false,false]);
  server.step(300);assert.equal(room.sim.roomVersion,version);
  const recovered=await peer();await recovered.request({type:'join',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:guestWelcome.token},m=>m.type==='welcome');
  await recovered.barrier();assert.equal(room.phase,'paused');assert.deepEqual(recovered.state.run.result,result);
  await host.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');
  await host.expedition('ready',{ready:true});server.step(150);assert.equal(room.sim.phase,'route');
  await recovered.expedition('ready',{ready:true});arrive(server,room);await agree(host,recovered,room);
  assert.equal(room.sim.run.currentNodeId,nodeId);assert.deepEqual(room.sim.run.completed,completed);assert.equal(room.sim.run.result,null);
}));

test('Both campaign branches reach launch with shared parts; host restart clears the entire expedition',async()=>{
  for(const path of [
    ['crash','power_yard','service_depot','nav_wreck','launch'],
    ['crash','power_foundry','scrap_exchange','nav_wreck','launch']
  ])await fixture(async({server,pair})=>{
    const {host,guest,room}=await pair();
    for(let i=0;i<path.length;i++){
      assert.equal(room.sim.run.currentNodeId,path[i]);finishEncounter(server,room);await claimEquipment(host,guest,room);await agree(host,guest,room);
      assert.deepEqual(room.sim.run.completed,path.slice(0,i+1));
      if(i<path.length-1){await chooseAndDepart(host,guest,path[i+1]);arrive(server,room);await agree(host,guest,room);}
    }
    assert.equal(room.sim.phase,'victory');assert.deepEqual(room.sim.run.parts,['power','navigation']);
    server.step(Math.ceil(1.4/CFG.dt)+2);await agree(host,guest,room);assert.equal(host.state.endDelay,0);
    const oldEpoch=host.packet.epoch,oldControls=room.controlEpoch,oldCommand=host.command('select',{nodeId:'power_yard'});
    await host.request({type:'restart'},m=>m.type==='state'&&m.epoch===oldEpoch+1);await agree(host,guest,room);
    assert.equal(room.sim.phase,'combat');assert.equal(room.sim.run.currentNodeId,'crash');assert.equal(room.sim.run.scrap,0);
    assert.deepEqual(room.sim.run.parts,[]);assert.deepEqual(room.sim.run.completed,[]);assert.equal(room.sim.run.result,null);
    const stale=await host.request({type:'expedition',controlEpoch:oldControls,command:oldCommand},m=>m.type==='error');
    assert.equal(stale.code,'expedition_stale');assert.equal(room.sim.run.currentNodeId,'crash');
  });
});

test('Equipment choices enforce ownership, block premature departure and commit once over WebSockets',()=>fixture(async({server,pair})=>{
  const {host,guest,room}=await pair();finishEncounter(server,room);await agree(host,guest,room);
  const offer=getPendingUpgradeOffers(room.sim.run)[0];assert.equal(offer.kind,'shared');
  await host.expedition('select',{nodeId:'power_yard'});
  const early=await host.request({type:'expedition',command:host.command('ready',{ready:true})},message=>message.type==='error');
  assert.ok(early.code);assert.deepEqual(room.sim.run.ready,[false,false]);
  const before=JSON.stringify(room.sim.run);
  const forged=await guest.request({type:'expedition',seat:0,command:guest.command('equip',{offerId:offer.id,upgradeId:offer.choices[0],seat:0})},message=>message.type==='error');
  assert.ok(forged.code);assert.equal(JSON.stringify(room.sim.run),before);
  const packet=host.command('equip',{offerId:offer.id,upgradeId:offer.choices[0]});
  await host.request({type:'expedition',command:packet},message=>message.type==='state');await agree(host,guest,room);
  assert.deepEqual(room.sim.run.loadout.shared,[offer.choices[0]]);
  const installed=JSON.stringify(room.sim.run.loadout),version=room.sim.run.choiceVersion;
  assert.equal((await host.request({type:'expedition',command:packet},message=>message.type==='error')).code,'choice');
  await host.expedition('equip',{offerId:offer.id,upgradeId:offer.choices[0]});
  assert.equal(room.sim.run.choiceVersion,version);assert.equal(JSON.stringify(room.sim.run.loadout),installed);
  await chooseAndDepart(host,guest,'power_yard');arrive(server,room);await agree(host,guest,room);
  finishEncounter(server,room);await agree(host,guest,room);
  const personal=getPendingUpgradeOffers(room.sim.run);assert.equal(personal.length,2);
  const atlas=personal.find(item=>item.seat===0),vector=personal.find(item=>item.seat===1);
  const wrong=await guest.request({type:'expedition',command:guest.command('equip',{offerId:atlas.id,upgradeId:atlas.choices[0]})},message=>message.type==='error');
  assert.ok(wrong.code);assert.equal(room.sim.run.loadout.personal[0],null);
  await host.expedition('equip',{offerId:atlas.id,upgradeId:atlas.choices[0]});await agree(host,guest,room);
  await guest.expedition('equip',{offerId:vector.id,upgradeId:vector.choices[1]});await agree(host,guest,room);
  assert.deepEqual(room.sim.run.loadout.personal,[atlas.choices[0],vector.choices[1]]);
  assert.equal(getPendingUpgradeOffers(room.sim.run).length,0);
}));

let passed=0;
for(const {name,fn} of cases){
  try{await fn();passed++;console.log('PASS EXPEDITION NETWORK '+name);}
  catch(error){console.error('FAIL EXPEDITION NETWORK '+name+'\n'+error.stack);}
}
console.log(`Expedition network: ${passed}/${cases.length} passed`);
if(passed!==cases.length)process.exitCode=1;
