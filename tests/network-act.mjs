import assert from 'node:assert/strict';
import {once} from 'node:events';
import {WebSocket} from '../vendor/ws/wrapper.mjs';
import {createServer,PROTOCOL_VERSION} from '../server/index.mjs';
import {GAMEPLAY_REVISION} from '../src/network-protocol.js';
import {getActActions,RUN_REPAIR} from '../src/run.js';
import {getPendingUpgradeOffers} from '../src/upgrades.js';
import {getActNode} from '../src/act.js';

// Two independent clients. A ping acknowledges all preceding state messages
// on that connection, including snapshots sent to the other player's socket.
const version={protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION};
const server=createServer({autoTick:false,seed:17,now:()=>1000});
const {port}=await server.listen(0,'127.0.0.1');
const connections=[];
async function connect(handshake){
  const ws=new WebSocket('ws://127.0.0.1:'+port+'/ws',{origin:'http://127.0.0.1:'+port});
  connections.push(ws);
  const peer={ws};
  let ping=0;
  ws.on('message',data=>{
    const message=JSON.parse(data.toString());
    if(message.type==='state')peer.state=message.state;
    if(Number.isSafeInteger(message.controlEpoch))peer.epoch=message.controlEpoch;
  });
  peer.ask=(packet,match)=>new Promise((resolve,reject)=>{
    const clear=()=>{clearTimeout(timer);ws.off('message',listen);};
    const timer=setTimeout(()=>{clear();reject(new Error('No response to '+JSON.stringify(packet)));},3000);
    function listen(data){
      const message=JSON.parse(data.toString());
      if(match(message)){clear();resolve(message);}
      else if(message.type==='error'){clear();reject(new Error(JSON.stringify(message)));}
    }
    ws.on('message',listen);
    if(packet)ws.send(JSON.stringify(packet));
  });
  peer.flush=()=>peer.ask({type:'ping',sentAt:++ping},m=>m.type==='pong'&&m.sentAt===ping);
  peer.packet=command=>({type:'expedition',controlEpoch:peer.epoch,command:{
    version:peer.state.roomVersion,choiceVersion:peer.state.run.choiceVersion,...command
  }});
  await once(ws,'open');
  peer.welcome=await peer.ask({...handshake,...version},m=>m.type==='welcome');
  return peer;
}

let host,guest,room;
async function sync(){
  await Promise.all([host.flush(),guest.flush()]);
  assert.deepEqual(host.state,guest.state);
  assert.deepEqual(host.state.run,room.sim.run);
  assert.equal(guest.state.phase,room.sim.phase);
}
async function send(peer,command){
  await peer.ask(peer.packet(command),m=>m.type==='state');
  await sync();
}
async function denied(peer,packet,code){
  const before=structuredClone(room.sim.run);
  const error=await peer.ask(packet,m=>m.type==='error');
  assert.equal(error.code,code);
  await sync();
  assert.deepEqual(room.sim.run,before);
}
async function jointly(peer,command){
  await send(peer,command);
  assert.deepEqual(peer.state.run.proposals[peer===host?0:1],command);
  await send(peer===host?guest:host,{action:'accept'});
  assert.deepEqual(room.sim.run.proposals,[null,null]);
}
async function arrive(id){
  assert.equal(room.sim.phase,'travel');
  for(let n=0;n<100&&room.sim.phase==='travel';n++)server.step();
  await sync();
  assert.equal(host.state.phase,getActNode(id).b?'combat':'route');
  assert.equal(host.state.run.currentNodeId,id);
}
async function go(nodeId){
  await jointly(guest,{action:'select',nodeId});await arrive(nodeId);
}
async function finishBattle(){
  // Only the fight itself is skipped. The server ticks the final exit step,
  // commits the reward and broadcasts the actual phase and control boundary.
  const sim=room.sim,op=sim.operation;
  assert.equal(sim.phase,'combat');sim.tutorial=null;
  op.phase='departing';op.pathIndex=sim.getLevel().operation.exitPath.length;
  op.boardingElapsed=op.boardingDuration;
  server.step();await sync();
  assert.equal(host.state.phase,getActNode(sim.run.currentNodeId).final?'victory':'route');
}
const equip=(offer,upgradeId)=>({action:'equip',offerId:offer.id,upgradeId});
async function personal(kind,ids){
  const offers=getPendingUpgradeOffers(host.state.run);
  assert.equal(offers.length,2);
  const chosen=offers.map((offer,i)=>ids?.[i]??offer.choices[i]);
  const forged=guest.packet({...equip(offers[0],chosen[0]),seat:0});
  await denied(guest,{...forged,seat:0},'owner');
  for(const seat of [1,0]){
    const offer=offers[seat];assert.equal(offer.kind,kind);
    await send(seat?guest:host,equip(offer,chosen[seat]));
  }
  assert.deepEqual(host.state.run.loadout[kind],chosen);
}
async function reconnect(){
  const token=guest.welcome.token;
  const paused=host.ask(null,m=>m.type==='room'&&m.phase==='paused');
  guest.ws.close();await paused;
  server.step(120);
  guest=await connect({type:'join',room:room.id,token});
  await sync();
  assert.equal(room.phase,'paused');
  assert.deepEqual(guest.state.run.proposals,[null,null]);
  await host.ask({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');
  await sync();
}

try{
  host=await connect({type:'create',actOne:true});
  room=server.rooms.get(host.welcome.room);
  guest=await connect({type:'join',room:room.id});
  await host.ask({type:'ready'},m=>m.type==='room'&&m.players[0].ready);
  await guest.ask({type:'ready'},m=>m.type==='room'&&m.phase==='playing');
  server.step();await sync();
  assert.equal(host.state.run.act,1);
  const initialRun=structuredClone(host.state.run);
  room.sim.heroes[0].hp=13;
  await finishBattle();
  const [offer]=getPendingUpgradeOffers(guest.state.run);
  await denied(host,host.packet({action:'station',optionId:{}}),'bad_message');
  await denied(guest,guest.packet({action:'drive',upgradeId:[]}),'bad_message');
  await denied(guest,guest.packet({action:'select',nodeId:'sort'}),'upgrades');
  await send(guest,equip(offer,'sentry'));
  const oldAccept=host.packet({action:'accept'});
  await send(guest,{action:'clear'});
  await denied(host,oldAccept,'choice');
  await jointly(guest,equip(offer,'sentry'));
  assert.deepEqual(host.state.run.loadout.shared,['sentry']);
  const hp=host.state.heroes[0].hp;
  await jointly(guest,{action:'repair',target:'atlas'});
  assert.equal(host.state.heroes[0].hp,hp+RUN_REPAIR.amount);
  assert.equal(host.state.run.scrap,5-RUN_REPAIR.cost);
  await send(host,{action:'select',nodeId:'crossing'});
  await send(guest,{action:'select',nodeId:'sort'});
  assert.equal(host.state.phase,'route');
  await send(host,{action:'accept'});await arrive('sort');
  console.log('PASS ACT NETWORK Joint modules, repairs, cancellation, competing routes and stale consent');

  await finishBattle();await personal('drive',['tracks','hover']);
  await denied(guest,guest.packet({action:'drive',upgradeId:'tracks'}),'drive');
  await send(guest,{action:'drive',upgradeId:'standard'});
  await send(guest,{action:'drive',upgradeId:'hover'});
  await go('mail');
  await send(guest,{action:'station',optionId:'sell'});
  await send(host,{action:'station',optionId:'keep'});
  assert.equal(room.sim.run.station.resolved,false);
  await send(guest,{action:'accept'});
  assert.equal(guest.state.run.flags.mail,true);
  await go('power');await finishBattle();await personal('personal');
  await go('kiln');await finishBattle();
  await go('marketB');
  console.log('PASS ACT NETWORK Socket ownership, personal chassis, abilities and mutually exclusive events');

  const stock=guest.state.run.station.stock;
  const buy=getActActions(guest.state).find(a=>a.kind==='buy');
  const budget=guest.state.run.scrap;
  assert(budget>=buy.cost);
  await denied(host,host.packet({action:'station',optionId:'buy:tracks'}),'option');
  const purchase={action:'station',optionId:buy.id};
  await send(guest,{...purchase,cost:0,slot:0});
  const oldPurchase=host.packet({action:'accept'});
  await reconnect();
  assert.deepEqual(guest.state.run.station.stock,stock);
  assert.equal(guest.state.run.scrap,budget);
  await denied(host,oldPurchase,'expedition_stale');
  await denied(host,host.packet({action:'accept'}),'proposal');
  await send(guest,{...purchase,cost:0,slot:0});
  const receipt=host.packet({action:'accept'});
  await send(host,{action:'accept'});
  await denied(host,receipt,'choice');
  assert.equal(host.state.run.scrap,budget-buy.cost);
  assert.deepEqual(host.state.run.loadout.shared,['sentry',buy.upgradeId]);
  await jointly(host,{action:'select',nodeId:'press'});
  server.step(5);await reconnect();
  assert.equal(guest.state.phase,'route');
  assert.equal(guest.state.run.currentNodeId,'marketB');
  assert.equal(guest.state.run.station.resolved,true);
  await denied(guest,guest.packet(purchase),'option');
  console.log('PASS ACT NETWORK Reconnect before purchase and during travel, authoritative price, single receipt');

  await go('press');await finishBattle();await personal('portal',['relay','capacitor']);
  await go('night');await jointly(host,{action:'station',optionId:'keep'});
  await go('quarry');await finishBattle();
  await send(guest,{action:'drive',upgradeId:'tracks'});
  await go('nav');assert.equal(guest.state.run.flags.fastRepair,true);
  await finishBattle();assert.equal(host.state.run.flags.delivered,true);
  await go('marketC');
  const swap=getActActions(host.state).find(a=>a.kind==='swap'&&a.slot===1);
  await jointly(guest,{action:'station',optionId:swap.id});
  assert.deepEqual(guest.state.run.loadout.shared,['sentry',swap.upgradeId]);
  await go('launch');await finishBattle();
  assert.deepEqual(guest.state.run.parts,['power','navigation']);
  assert.equal(guest.state.run.completed.length,12);
  assert.equal(guest.state.run.scrap,33-RUN_REPAIR.cost-buy.cost-swap.cost);
  await host.ask({type:'restart'},m=>m.type==='state'&&m.state.phase==='combat');await sync();
  assert.deepEqual(host.state.run,initialRun);
  console.log('PASS ACT NETWORK Portal choice, module trade, delivery, victory and clean restart');
}finally{
  for(const ws of connections)ws.terminate();
  await server.close();
}
