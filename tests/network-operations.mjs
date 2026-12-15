import { GAMEPLAY_REVISION } from '../src/network-protocol.js';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from '../vendor/ws/wrapper.mjs';
import { createServer, PROTOCOL_VERSION } from '../server/index.mjs';
import { CFG } from '../src/config.js';
import { resetDrive } from '../src/locomotion.js';
import { getRunChoices } from '../src/run.js';
import { Simulation } from '../src/simulation.js';
import { captureState, applyState } from '../src/net-state.js';

const cases=[];
const test=(name,fn)=>cases.push({name,fn});
const neutral=()=>({mx:0,mz:0,turn:0,aim:null,catch:false,catchPressed:false,abilityPressed:false,interactPressed:false,supportPressed:false});

class OperationPeer{
  constructor(url,origin){
    this.ws=new WebSocket(url,{origin});this.messages=[];this.waiters=[];
    this.controlEpoch=null;this.stageRevision=null;this.seq=0;this.ping=0;this.state=null;this.packet=null;
    this.ws.on('error',()=>{});
    this.ws.on('message',raw=>{
      const message=JSON.parse(raw.toString());
      if(Number.isSafeInteger(message.controlEpoch))this.controlEpoch=message.controlEpoch;
      if(message.type==='welcome'){this.seat=message.seat;this.token=message.token;}
      if(message.type==='state'){
        this.packet=message;this.state=message.state;this.stageRevision=message.state.operation?.revision??0;
      }
      this.messages.push(message);
      for(const waiter of [...this.waiters])if(waiter.predicate(message)){
        this.waiters.splice(this.waiters.indexOf(waiter),1);clearTimeout(waiter.timer);waiter.resolve(message);
      }
    });
  }
  async open(){await once(this.ws,'open');return this;}
  send(message){
    const header=message.type==='input'?{controlEpoch:this.controlEpoch,stageRevision:this.stageRevision}:message.type==='expedition'?{controlEpoch:this.controlEpoch}:{};
    this.ws.send(JSON.stringify({...header,...message}));
  }
  wait(predicate){return new Promise((resolve,reject)=>{
    const waiter={predicate,resolve,timer:null};
    waiter.timer=setTimeout(()=>{this.waiters.splice(this.waiters.indexOf(waiter),1);reject(new Error('Operation WebSocket response timed out'));},3000);
    this.waiters.push(waiter);
  });}
  async request(message,predicate){const pending=this.wait(predicate);this.send(message);return pending;}
  async barrier(){const sentAt=++this.ping;return this.request({type:'ping',sentAt},message=>message.type==='pong'&&message.sentAt===sentAt);}
  async input(command=neutral(),extra={}){this.send({type:'input',seq:++this.seq,command,...extra});await this.barrier();}
  async expedition(action,extra={}){
    await this.barrier();
    const command={action,version:this.state.roomVersion,choiceVersion:this.state.run.choiceVersion,...extra};
    return this.request({type:'expedition',command},message=>message.type==='state');
  }
  async close(){if(this.ws.readyState===WebSocket.CLOSED)return;const done=once(this.ws,'close');this.ws.close();await done;}
  destroy(){for(const waiter of this.waiters)clearTimeout(waiter.timer);this.waiters=[];this.ws.terminate();}
}

async function fixture(fn){
  let clock=1000;
  // Production operations are deliberately not overridden. Only the wall clock
  // and stepping are controlled; both seats still use actual WebSocket messages.
  const server=createServer({autoTick:false,now:()=>clock}),peers=[];
  const address=await server.listen(0,'127.0.0.1');
  const origin=`http://127.0.0.1:${address.port}`,url=`ws://127.0.0.1:${address.port}/ws`;
  const peer=async()=>{const p=new OperationPeer(url,origin);peers.push(p);return p.open();};
  const connected=()=>peers.filter(p=>p.ws.readyState===WebSocket.OPEN);
  const sync=async()=>Promise.all(connected().map(p=>p.barrier()));
  const step=async(count=1)=>{server.step(count);clock+=count*CFG.dt*1000;await sync();};
  const neutralStep=async(count=1)=>{await Promise.all(connected().map(p=>p.input()));await step(count);};
  const until=async(predicate,maxTicks=600)=>{
    for(let i=0;i<maxTicks&&!predicate();i+=3){
      await Promise.all(connected().map(p=>p.input()));
      for(let n=0;n<3&&!predicate();n++){server.step();clock+=CFG.dt*1000;}
      await sync();
    }
    assert.ok(predicate(),'operation boundary must be reached within its finite tick budget');
  };
  const pair=async(nodeId='crash')=>{
    const host=await peer(),welcome=await host.request({type:'create',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION},m=>m.type==='welcome');
    const room=server.rooms.get(welcome.room);
    // Nonintro cases begin at a chosen authored stop before lobby readiness.
    // This is a fixture, not evidence that bots earned the earlier component.
    if(nodeId!=='crash')room.sim.loadNode(nodeId);
    const guest=await peer();await guest.request({type:'join',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION,room:room.id},m=>m.type==='welcome');
    await host.request({type:'ready'},m=>m.type==='room'&&m.players[0].ready);
    await guest.request({type:'ready'},m=>m.type==='room'&&m.phase==='playing');
    await step();return {host,guest,room};
  };
  try{await fn({server,peer,pair,step,neutralStep,until,sync});}
  finally{for(const p of peers)p.destroy();await server.close();}
}

function place(hero,point){
  Object.assign(hero,{x:point.x,z:point.z,px:point.x,pz:point.z,vx:0,vz:0});resetDrive(hero.drive);
}
function pads(room){return room.sim.getLevel().operation.boarding;}
async function startWork(context,players){
  const {room,host}=players;
  await context.until(()=>room.sim.operation.phase==='setup');
  await context.neutralStep();
  place(room.sim.heroes[0],room.sim.getLevel().operation.console);
  await host.input({...neutral(),interactPressed:true});await context.step();
  assert.equal(room.sim.operation.phase,'working');
  await context.neutralStep();
}
async function makeCargoReady(context,room){
  const sim=room.sim,encounter=sim.getEncounter();
  // Arrange objective completion, never write its phase or call its transition.
  // The actual next authoritative step performs the boarding transition.
  if(encounter.objective.kind==='lesson'){
    sim.tutorial=null;sim.enemies.length=0;sim.projectiles.length=0;sim.spawnQueue.length=0;sim.waveIndex=encounter.waves.length;
  }else{
    // Transport scenarios arrange legitimate returned-shot contacts with the
    // remaining clamps, then shorten the work timer. They do not bypass the
    // objective predicate or claim a human combat completion.
    for(const clamp of sim.operation.task?.clamps??[]){
      const required=clamp.remainingHits;
      for(let hit=0;hit<required;hit++){
        const before=clamp.remainingHits;
        const projectile=sim.addProjectile({kind:'orb',faction:'friendly',x:clamp.x,z:clamp.z,vx:0,vz:60,baseDamage:25,lastOwner:0});
        assert.ok(projectile);sim.updateProjectile(projectile,CFG.dt);
        assert.ok(clamp.remainingHits<before,'arranged returned shot must reach the clamp');
      }
    }
    sim.operation.workElapsed=Math.max(0,encounter.objective.duration-CFG.dt/2);
  }
  await context.step();assert.equal(sim.phase,'combat');assert.equal(sim.operation.phase,'boarding');
}
async function boardBoth(context,players){
  const {room,host,guest}=players;
  for(const hero of room.sim.heroes)place(hero,pads(room)[hero.id]);
  await context.neutralStep();
  await Promise.all([host.input({...neutral(),interactPressed:true}),guest.input({...neutral(),interactPressed:true})]);
  await context.step();assert.equal(room.sim.operation.phase,'departing');
}
function assertShared(host,guest,room){
  assert.deepEqual(host.state,guest.state);
  assert.equal(host.state.operation.phase,room.sim.operation.phase);
  assert.equal(host.state.operation.revision,room.sim.operation.revision);
  assert.deepEqual(host.state.operation.boarded,room.sim.operation.boarded);
  assert.equal(host.state.operation.shield.activatedBy,room.sim.operation.shield.activatedBy);
  assert.deepEqual(host.state.run,room.sim.run);
  assert.equal(host.state.operationsEnabled,true);assert.equal(host.state.levelId,room.sim.getLevel().id);
}

test('Default production room moves the collector, rejects arrival controls and snapshots the docking barrier immediately',()=>fixture(async context=>{
  const {host,guest,room}=await context.pair(),sim=room.sim;
  assert.equal(sim.operationsEnabled,true);assert.equal(sim.operation.phase,'arriving');
  assert.deepEqual(sim.getControlPolicy(),{move:false,aim:false,combat:false,interact:false,support:false});
  const start={x:sim.core.x,z:sim.core.z},epoch=room.controlEpoch,revision=sim.operation.revision;
  await host.input({...neutral(),mx:1,catch:true,catchPressed:true,interactPressed:true,supportPressed:true});
  assert.equal(room.players[0].actions.length,0);assert.deepEqual(room.players[0].command,neutral());
  await context.neutralStep(6);assert.notDeepEqual({x:sim.core.x,z:sim.core.z},start);
  assert.equal(sim.enemies.length,0);assert.equal(sim.heroes[0].active,false);
  await context.until(()=>sim.operation.phase==='setup');
  assert.ok(room.controlEpoch>epoch);assert.equal(sim.operation.revision,revision+1);
  const boundary=host.messages.find(m=>m.type==='state'&&m.state.operation?.phase==='setup');
  assert.equal(boundary.controlReset,'all');assert.equal(boundary.state.phase,'combat');
  assert.equal(boundary.state.core.x,sim.getLevel().operation.dock.x);assert.equal(boundary.state.core.z,sim.getLevel().operation.dock.z);
  assertShared(host,guest,room);assert.equal(room.phase,'playing');
}));

test('Setup interactions are seat owned; a same-frame second press cannot become combat or support in the new stage',()=>fixture(async context=>{
  const players=await context.pair('power_yard'),{room,host,guest}=players,sim=room.sim;
  await context.until(()=>sim.operation.phase==='setup');await context.neutralStep();
  const console=sim.getLevel().operation.console;
  place(sim.heroes[0],{x:console.x-.45,z:console.z});place(sim.heroes[1],{x:console.x+.45,z:console.z});
  const stage=sim.operation.revision,version=sim.roomVersion,controls=room.controlEpoch;
  const command={...neutral(),interactPressed:true,supportPressed:true,catch:true,catchPressed:true};
  await Promise.all([host.input({...command,seat:1}),guest.input({...command,seat:0})]);
  await context.step();
  assert.equal(sim.operation.phase,'working');assert.equal(sim.operation.revision,stage+1);assert.equal(sim.roomVersion,version);
  assert.equal(sim.operation.shield.cooldown,0);assert.equal(sim.operation.shield.t,0);
  assert.ok(sim.heroes.every(hero=>!hero.active));assert.ok(room.controlEpoch>controls);
  assert.equal(host.packet.tick,room.tick,'new stage is delivered at the boundary, not the next periodic snapshot');
  assertShared(host,guest,room);
  const seq=room.players[0].inputSeq;
  await host.input({...neutral(),interactPressed:true,supportPressed:true,catch:true,catchPressed:true},{seq:999,stageRevision:stage});
  assert.equal(room.players[0].inputSeq,seq);assert.equal(room.players[0].actions.length,0);
  const malformed=await host.request({type:'input',seq:1000,command:{...neutral(),interactPressed:'true'}},m=>m.type==='error');
  assert.equal(malformed.code,'bad_message');
  await context.step(2);assert.ok(sim.heroes.every(hero=>!hero.active),'old stage commands cannot open a portal');
  await host.input({...neutral(),catch:true,catchPressed:true});await context.step();
  assert.ok(sim.heroes[0].active&&sim.heroes[0].charge<1,'a current-generation fresh press works after the mandatory server boundary step');
  assert.equal(sim.heroes[1].active,false);
}));

test('Setup turning and direct aim have identical local and authoritative behavior while combat stays blocked',()=>fixture(async context=>{
  const {room,host}=await context.pair('power_yard'),sim=room.sim;
  await context.until(()=>sim.operation.phase==='setup');await context.neutralStep();
  for(const command of [{...neutral(),turn:1,catch:true,supportPressed:true},
    {...neutral(),aim:{x:.6,z:-.8},catchPressed:true}]){
    const local=new Simulation(sim.seed);applyState(local,captureState(sim),{interpolate:false});
    local.step(CFG.dt,[command,neutral()]);
    await host.input(command);await context.step();
    assert.equal(sim.heroes[0].dx,local.heroes[0].dx);assert.equal(sim.heroes[0].dz,local.heroes[0].dz);
    assert.equal(sim.heroes[0].active,false);assert.equal(sim.operation.shield.t,0);assert.equal(sim.operation.phase,'setup');
  }
  assert.ok(Math.abs(sim.heroes[0].dx-.6)<1e-10);assert.ok(Math.abs(sim.heroes[0].dz+.8)<1e-10);
}));

test('Queued support keeps its original aim and duplicate packets cannot spend or restart the shared shield',()=>fixture(async context=>{
  const players=await context.pair('power_yard'),{room,host,guest}=players,sim=room.sim;
  await startWork(context,players);
  const stage=sim.operation.revision;
  host.send({type:'input',seq:++host.seq,command:{...neutral(),supportPressed:true,aim:{x:1,z:0}}});
  const firedSeq=host.seq;
  host.send({type:'input',seq:++host.seq,command:{...neutral(),aim:{x:0,z:-1}}});
  await host.barrier();await context.step();
  assert.equal(sim.operation.shield.cooldown,0);assert.ok(sim.operation.shield.t>0);
  assert.equal(sim.operation.shield.activation,1);assert.equal(sim.operation.shield.uses,1);
  assert.ok(sim.operation.shield.dx>.99);assert.ok(Math.abs(sim.operation.shield.dz)<.01);
  const remaining=sim.operation.shield.t;
  await host.input({...neutral(),supportPressed:true,aim:{x:-1,z:0}},{seq:firedSeq});
  await guest.input({...neutral(),supportPressed:true,aim:{x:0,z:1}});
  await context.step(3);
  assert.equal(sim.operation.revision,stage);assert.equal(sim.operation.shield.cooldown,0);
  assert.ok(sim.operation.shield.t<remaining);
  assert.equal(sim.operation.shield.activation,1);assert.equal(sim.operation.shield.uses,1);
  assert.equal(sim.operation.shield.activatedBy,0);
  assert.ok(sim.operation.shield.dx>.99,'the shield rotates continuously instead of adopting the duplicated or second player aim');
  assertShared(host,guest,room);
}));

test('Both sockets see personal damage, the guest approaching to repair, and a single protected restart',()=>fixture(async context=>{
  const players=await context.pair(),{room,host,guest}=players,sim=room.sim;
  await startWork(context,players);await makeCargoReady(context,room);
  // Align with the server's three-tick snapshot cadence. Only arrange the
  // starting positions and the incoming shot. The guest drives in over WS.
  await context.neutralStep(3-room.tick%3);
  place(sim.heroes[0],{x:0,z:0});place(sim.heroes[1],{x:2.1,z:0});
  sim.addProjectile({kind:'orb',faction:'hostile',x:0,z:-1,vx:0,vz:60,baseDamage:25,teamDamage:50});
  await context.step(3);assertShared(host,guest,room);
  assert.deepEqual(host.state.heroes.map(h=>[h.hp,h.downed,h.repairT]),[[0,true,0],[50,false,0]]);
  assert.equal(host.state.phase,'combat');

  await Promise.all([host.input({...neutral(),mx:1,catch:true,supportPressed:true}),guest.input({...neutral(),mx:-1})]);
  await context.step(12);await context.neutralStep(54);
  assertShared(host,guest,room);
  const [down,rescuer]=guest.state.heroes;
  assert.equal(down.x,0);assert.ok(!down.active&&down.downed);assert.equal(guest.state.operation.shield.uses,0);
  assert.ok(rescuer.x<=CFG.repair.radius);assert.equal(rescuer.hp,50);
  assert.ok(down.repairT>.8&&down.repairT<1.1);assert.equal(down.repairT,sim.heroes[0].repairT);
  assert.equal(guest.state.stats.repairs,0);

  await context.neutralStep(66);assertShared(host,guest,room);
  assert.deepEqual(host.state.heroes.map(h=>[h.hp,h.downed,h.repairT]),[[20,false,0],[50,false,0]]);
  assert.equal(host.state.stats.repairs,1);
  assert.ok(host.state.heroes[0].repairShieldT>0);assert.equal(host.state.heroes[1].repairShieldT,0);
  for(const peer of [host,guest]){
    const events=peer.messages.flatMap(m=>m.events??[]);
    assert.deepEqual(events.filter(e=>e.t==='teamHit').map(e=>[e.hero,e.amount]),[[0,50]]);
    assert.deepEqual(events.filter(e=>e.t==='heroDown').map(e=>e.hero),[0]);
    assert.deepEqual(events.filter(e=>e.t==='heroRepaired').map(e=>[e.hero,e.by,e.hp]),[[0,1,20]]);
  }
  await host.input({...neutral(),mx:-1,catch:true,catchPressed:true});await context.step(3);
  assertShared(host,guest,room);assert.ok(guest.state.heroes[0].x<0&&guest.state.heroes[0].active);
}));

test('A batched press-release-press preserves two real boarding intents without replaying either tap',()=>fixture(async context=>{
  const players=await context.pair('power_yard'),{room,host,guest}=players,sim=room.sim;
  await startWork(context,players);await makeCargoReady(context,room);await context.neutralStep();
  place(sim.heroes[0],pads(room)[0]);
  for(const pressed of [true,false,true])host.send({type:'input',seq:++host.seq,command:{...neutral(),interactPressed:pressed}});
  await host.barrier();await context.step(3);
  assert.deepEqual(sim.operation.boarded,[false,false]);assert.equal(sim.operation.phase,'boarding');
  await context.neutralStep(3);
  const changes=host.messages.flatMap(m=>m.events??[]).filter(event=>event.t==='boardingChanged'&&event.seat===0&&event.reason==='interaction');
  assert.deepEqual(changes.map(event=>event.ready),[true,false]);
  assertShared(host,guest,room);
}));

test('Cargo-ready boundary keeps enemies, inertial motion and held portal alive while dropping old world edges',()=>fixture(async context=>{
  const players=await context.pair('power_yard'),{room,host}=players,sim=room.sim;
  await startWork(context,players);
  await context.until(()=>sim.enemies.some(enemy=>!enemy.dead));
  place(sim.heroes[0],sim.getLevel().heroSpawns[0]);
  await host.input({...neutral(),mx:1,catch:true});await context.step(3);
  assert.ok(sim.heroes[0].active);assert.ok(sim.heroes[0].drive.vx>0);
  const epoch=room.controlEpoch,stage=sim.operation.revision,x=sim.heroes[0].x;
  await makeCargoReady(context,room);
  assert.ok(sim.enemies.some(enemy=>!enemy.dead),'objective completion does not require wiping the remaining attackers');
  assert.ok(room.controlEpoch>epoch);assert.equal(room.controlReset,'world');assert.equal(room.neutralTicks,0);
  assert.equal(room.players[0].command.mx,1);assert.equal(room.players[0].command.catch,true);
  assert.equal(room.players[0].command.catchPressed,false);assert.equal(room.players[0].actions.length,0);
  assert.ok(sim.heroes[0].active);assert.ok(sim.heroes[0].x>x);assert.ok(sim.heroes[0].drive.vx>0);
  const before=sim.heroes[0].x;await context.step();assert.ok(sim.heroes[0].x>before);
  await host.input({...neutral(),interactPressed:true,supportPressed:true},{stageRevision:stage,seq:999});
  assert.equal(room.players[0].actions.length,0);assert.deepEqual(sim.operation.boarded,[false,false]);
}));

test('Both sockets must board their own pads; departure commits one reward before a new authored scene',()=>fixture(async context=>{
  const players=await context.pair('power_yard'),{room,host,guest}=players,sim=room.sim;
  await startWork(context,players);await makeCargoReady(context,room);await context.neutralStep();
  place(sim.heroes[0],pads(room)[1]);
  await host.input({...neutral(),interactPressed:true,seat:1});await context.step();
  assert.deepEqual(sim.operation.boarded,[false,false]);
  place(sim.heroes[0],pads(room)[0]);place(sim.heroes[1],pads(room)[1]);await context.neutralStep();
  const oldStage=sim.operation.revision,oldControls=room.controlEpoch,oldVersion=sim.roomVersion;
  await host.input({...neutral(),interactPressed:true,seat:1});await context.step();
  assert.deepEqual(sim.operation.boarded,[true,false]);assert.equal(sim.operation.phase,'boarding');
  await host.input({...neutral(),interactPressed:true},{seq:host.seq});await context.step();
  assert.deepEqual(sim.operation.boarded,[true,false]);
  await guest.input({...neutral(),interactPressed:true});await context.step();
  assert.equal(sim.operation.phase,'departing');assert.equal(sim.run.parts.includes('power'),false);
  await context.until(()=>sim.phase==='route');
  assert.deepEqual(sim.run.parts,['power']);assert.equal(sim.run.completed.filter(id=>id==='power_yard').length,1);
  const reward=sim.run.scrap;await context.neutralStep(6);assert.equal(sim.run.scrap,reward);assertShared(host,guest,room);
  for(const offer of sim.run.upgradeOffers.filter(offer=>!offer.selectedId)){
    await (offer.seat===1?guest:host).expedition('equip',{offerId:offer.id,upgradeId:offer.choices[0]});
    await Promise.all([host.barrier(),guest.barrier()]);
  }
  const next=getRunChoices(sim.run)[0];await host.expedition('select',{nodeId:next.id});
  await guest.expedition('ready',{ready:true});await host.expedition('ready',{ready:true});
  await context.until(()=>sim.phase==='combat');
  assert.equal(sim.roomVersion,oldVersion+1);assert.equal(sim.operation.phase,'arriving');
  assert.equal(sim.run.currentNodeId,next.id);assert.equal(host.state.levelId,sim.getLevel().id);
  await guest.input({...neutral(),interactPressed:true,supportPressed:true},{seq:999,controlEpoch:oldControls,stageRevision:oldStage});
  assert.equal(room.players[1].actions.length,0);assert.equal(sim.operation.phase,'arriving');
}));

test('Disconnect during boarding clears pending consent and restores the reserved seat without an automatic departure',()=>fixture(async context=>{
  const players=await context.pair('power_yard'),{room,host,guest}=players,sim=room.sim;
  await startWork(context,players);await makeCargoReady(context,room);await context.neutralStep();
  place(sim.heroes[0],pads(room)[0]);await host.input({...neutral(),interactPressed:true});await context.step();
  assert.deepEqual(sim.operation.boarded,[true,false]);
  const paused=host.wait(m=>m.type==='room'&&m.phase==='paused');await guest.close();await paused;
  const time=sim.time,pose={x:sim.core.x,z:sim.core.z};
  assert.deepEqual(sim.operation.boarded,[false,false]);await context.step(12);assert.equal(sim.time,time);
  const recovered=await context.peer();
  const welcome=await recovered.request({type:'join',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:guest.token},m=>m.type==='welcome');
  await context.sync();assert.equal(welcome.seat,1);assert.equal(room.phase,'paused');
  assert.equal(recovered.state.operation.phase,'boarding');assert.deepEqual(recovered.state.operation.boarded,[false,false]);
  assert.deepEqual({x:sim.core.x,z:sim.core.z},pose);assert.deepEqual(recovered.packet.events,[]);
  await host.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');
  await context.neutralStep(3);assert.equal(sim.operation.phase,'boarding');assert.deepEqual(sim.operation.boarded,[false,false]);
  assertShared(host,recovered,room);
}));

test('Disconnect after accepted departure freezes its pose and resumes the same operation with one result',()=>fixture(async context=>{
  const players=await context.pair('power_yard'),{room,host,guest}=players,sim=room.sim;
  await startWork(context,players);await makeCargoReady(context,room);await boardBoth(context,players);
  await context.neutralStep(9);
  assert.equal(sim.operation.phase,'departing');
  const paused=host.wait(m=>m.type==='room'&&m.phase==='paused');await guest.close();await paused;
  const before={time:sim.time,x:sim.core.x,z:sim.core.z,elapsed:sim.operation.elapsed,revision:sim.operation.revision};
  await context.step(30);
  assert.deepEqual({time:sim.time,x:sim.core.x,z:sim.core.z,elapsed:sim.operation.elapsed,revision:sim.operation.revision},before);
  const recovered=await context.peer();await recovered.request({type:'join',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:guest.token},m=>m.type==='welcome');
  await context.sync();assert.equal(recovered.state.operation.phase,'departing');assert.equal(recovered.state.core.z,before.z);
  assert.equal(room.phase,'paused');
  await host.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');
  await context.until(()=>sim.phase==='route');
  assert.deepEqual(sim.run.parts,['power']);assert.equal(sim.run.completed.filter(id=>id==='power_yard').length,1);
  assertShared(host,recovered,room);
  const completions=host.messages.flatMap(m=>m.events??[]).filter(event=>event.t==='encounterComplete'&&event.nodeId==='power_yard');
  assert.equal(completions.length,1);
}));

let passed=0;
for(const {name,fn} of cases){
  try{await fn();passed++;console.log('PASS NETWORK OPERATIONS '+name);}
  catch(error){console.error('FAIL NETWORK OPERATIONS '+name+'\n'+error.stack);}
}
console.log(`Network operations: ${passed}/${cases.length} passed (controlled objective/position fixtures; real WebSocket transport)`);
if(passed!==cases.length)process.exitCode=1;
