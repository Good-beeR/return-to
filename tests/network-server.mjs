import { NETWORK_PROTOCOL, GAMEPLAY_REVISION } from '../src/network-protocol.js';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { WebSocket } from '../vendor/ws/wrapper.mjs';
import { createServer } from '../server/index.mjs';
import { Simulation } from '../src/simulation.js';
import { captureState,applyState } from '../src/net-state.js';
import { CFG } from '../src/config.js';

const cases=[];
const test=(name,fn)=>cases.push({name,fn});

class Client{
  constructor(url,options={}){
    this.ws=new WebSocket(url,options);this.messages=[];this.waiters=[];this.controlEpoch=0;this.stageRevision=0;
    this.ws.on('error',()=>{});
    this.ws.on('message',data=>{
      const message=JSON.parse(data.toString());
      if(Number.isSafeInteger(message.controlEpoch))this.controlEpoch=message.controlEpoch;
      if(message.type==='state')this.stageRevision=message.state.operation?.revision??0;
      this.messages.push(message);
      for(const waiter of [...this.waiters])if(waiter.predicate(message)){
        this.waiters.splice(this.waiters.indexOf(waiter),1);clearTimeout(waiter.timer);waiter.resolve(message);
      }
    });
  }
  async open(){await once(this.ws,'open');return this;}
  send(message){this.ws.send(JSON.stringify(message.type==='input'?{controlEpoch:this.controlEpoch,stageRevision:this.stageRevision,...message}:message));}
  wait(predicate){
    return new Promise((resolve,reject)=>{
      const waiter={predicate,resolve,timer:null};
      waiter.timer=setTimeout(()=>{this.waiters.splice(this.waiters.indexOf(waiter),1);reject(new Error('Timed out waiting for a WebSocket message'));},3000);
      this.waiters.push(waiter);
    });
  }
  async request(message,predicate){const wait=this.wait(predicate);this.send(message);return wait;}
  async barrier(){const id=Math.random();return this.request({type:'ping',sentAt:id},m=>m.type==='pong'&&m.sentAt===id);}
  async command(seq,command){this.send({type:'input',seq,command});await this.barrier();}
  async close(){
    if(this.ws.readyState===WebSocket.CLOSED)return;
    const closed=once(this.ws,'close');this.ws.close();await closed;
  }
}

async function fixture(fn,options={}){
  let clock=1000;
  const server=createServer({autoTick:false,now:()=>clock,operations:false,...options});
  const address=await server.listen(0,'127.0.0.1');
  const http=`http://127.0.0.1:${address.port}`,url=`ws://127.0.0.1:${address.port}/ws`;
  const clients=[];
  const client=async()=>{const c=new Client(url,{origin:http});clients.push(c);return c.open();};
  const loseWelcome=async message=>{
    let dropped=false,timer;
    const closed=new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(new Error('Lost-welcome socket did not detach')),3000);
      server.wss.once('connection',socket=>socket.once('close',()=>{clearTimeout(timer);resolve();}));
    });
    const ws=new WebSocket(url,{origin:http});clients.push({ws});ws.on('error',()=>{});
    ws.on('message',data=>{
      // Transport sees the frame, but the application never accepts or saves
      // its room/seat/token. Only the pre-saved request can be used to retry.
      if(JSON.parse(data.toString()).type==='welcome'){dropped=true;ws.terminate();}
    });
    await once(ws,'open');ws.send(JSON.stringify(message));await closed;
    assert.equal(dropped,true);
  };
  const create=async(localTest=false)=>{
    const host=await client();
    const welcome=await host.request({type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,localTest},m=>m.type==='welcome');
    return {host,welcome,room:server.rooms.get(welcome.room)};
  };
  const pair=async(start=true,localTest=false)=>{
    const a=await create(localTest),guest=await client();
    const guestWelcome=await guest.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:a.welcome.room},m=>m.type==='welcome');
    if(start){
      await a.host.request({type:'ready'},m=>m.type==='room'&&m.players[0].ready);
      await guest.request({type:'ready'},m=>m.type==='room'&&m.phase==='playing');
      server.step(); // mandatory neutral resume frame
    }
    return {...a,guest,guestWelcome};
  };
  try{await fn({server,http,url,clients,client,create,pair,loseWelcome,advance:ms=>{clock+=ms;}});}
  finally{for(const c of clients)c.ws.terminate();await server.close();}
}

test('Snapshots are JSON-safe, preserve methods and Sets, and interpolate from the previous network pose',()=>{
  const source=new Simulation(4,{tutorial:true,operations:false}),target=new Simulation(5,{operations:false});
  const orb=source.addProjectile({kind:'orb',faction:'friendly',x:1,z:2,vx:0,vz:3,baseDamage:25});
  orb.hitIds.add(13);source.secret='must not cross';source.heroes[0].x=7;source.heroes[0].dx=1;
  const oldX=target.heroes[0].x,oldDx=target.heroes[0].dx,snapshot=captureState(source),rng=target.rng;
  assert.equal(snapshot.rng,undefined);assert.equal(snapshot.secret,undefined);assert.equal(snapshot.events,undefined);
  assert.deepEqual(snapshot.projectiles[0].hitIds,[13]);
  applyState(target,JSON.parse(JSON.stringify(snapshot)));
  assert.equal(target.heroes[0].px,oldX);assert.equal(target.heroes[0].pdx,oldDx);
  assert.equal(target.heroes[0].x,7);assert.equal(target.rng,rng);assert.equal(typeof target.releaseTrace,'function');
  assert.ok(target.projectiles[0].hitIds.has(13));
  source.heroes[0].x=8;assert.equal(snapshot.heroes[0].x,7);
  applyState(target,captureState(source),{interpolate:false});assert.equal(target.heroes[0].px,8);
});
test('Moving collector pose blends from its displayed position and operation state is authoritative',()=>{
  const source=new Simulation(4,{operations:false}),target=new Simulation(5,{operations:false});
  Object.assign(target.core,{x:4,z:2,px:0,pz:2,dx:1,dz:0,pdx:1,pdz:0});
  Object.assign(source.core,{x:8,z:2,px:7,pz:2,dx:1,dz:0,pdx:1,pdz:0});
  source.operationsEnabled=true;source.levelId='crash_site';
  target.operation={phase:'arriving',revision:1,rideMix:.8,pRideMix:.4,vehicleDistance:4,pVehicleDistance:0};
  source.operation={phase:'arriving',revision:1,elapsed:.4,progress:0,boarded:[false,false],
    rideMix:.2,pRideMix:.3,vehicleDistance:8,pVehicleDistance:7,shield:{t:0,cooldown:0,dx:0,dz:-1,pdx:0,pdz:-1}};
  const state=captureState(source);applyState(target,state,{fromAlpha:.25});
  assert.equal(target.core.px,1);assert.equal(target.core.x,8);
  assert.equal(target.operationsEnabled,true);assert.equal(target.levelId,'crash_site');
  assert.deepEqual(target.operation,{...source.operation,pRideMix:.5,pVehicleDistance:1});
  assert.notEqual(target.operation,source.operation);
  assert.equal(state.operation.pRideMix,.3);assert.equal(state.operation.pVehicleDistance,7,'display history must not mutate the source snapshot');
  state.roomVersion++;state.core.x=-7;
  applyState(target,state,{fromAlpha:.5});
  assert.equal(target.core.px,-7,'a new scene cannot blend a collector from the prior route stop');
  assert.deepEqual(target.operation,{...source.operation,pRideMix:.2,pVehicleDistance:8},'a new scene starts height and wheels at their authoritative endpoints');
  const legacy=captureState(new Simulation(7,{operations:false}));
  applyState(target,legacy);assert.equal(target.operationsEnabled,false);assert.equal(target.operation,null);
});
test('Snapshots carry clamp tasks, director reserve and rotating shield state without aliasing or a client timer',()=>{
  const source=new Simulation(4,{operations:false}),target=new Simulation(5,{operations:false});
  source.operationsEnabled=true;
  source.operation={phase:'working',revision:3,elapsed:12,progress:.4,boarded:[false,false],
    task:{kind:'clamps',complete:false,clamps:[{id:'clamp-a',x:2,z:3,radius:.4,remainingHits:1,maxHits:2,hitBy:1}]},
    director:{elapsed:12,reserve:[{type:'shooter',x:5,z:-5,sector:'east',point:0,squadId:'test:1',squadIndex:1,dueAt:14}],announcedSquads:[0],announcedCount:1,closed:false},
    shield:{t:5,duration:8,cooldown:0,cooldownDuration:24,angularSpeed:Math.PI/12,halfAngle:Math.PI/3,radius:2.2,dx:0,dz:-1,pdx:.1,pdz:-Math.sqrt(.99),activatedBy:1,activation:2,uses:2,hits:2}};
  target.operation={shield:{t:6,dx:1,dz:0,pdx:0,pdz:1,activation:2}};
  const packet=captureState(source);source.operation.task.clamps[0].remainingHits=0;
  applyState(target,packet,{fromAlpha:.5});
  assert.deepEqual(target.operation.task,packet.operation.task);assert.equal(target.operation.task.clamps[0].remainingHits,1);
  assert.deepEqual(target.operation.director,packet.operation.director);
  for(const field of ['t','duration','cooldown','cooldownDuration','angularSpeed','halfAngle','radius','dx','dz','activatedBy','activation','uses','hits'])
    assert.equal(target.operation.shield[field],packet.operation.shield[field]);
  assert.ok(Math.abs(target.operation.shield.pdx-Math.SQRT1_2)<1e-8);
  assert.ok(Math.abs(target.operation.shield.pdz-Math.SQRT1_2)<1e-8);
  packet.operation.task.clamps[0].remainingHits=0;packet.operation.director.reserve.length=0;
  assert.equal(target.operation.task.clamps[0].remainingHits,1);assert.equal(target.operation.director.reserve.length,1);
  const next=captureState(target);next.operation.shield.t=0;next.operation.shield.cooldown=20;next.operation.shield.dx=-1;next.operation.shield.dz=0;
  applyState(target,next);assert.equal(target.operation.shield.cooldown,20);
  next.operation.shield.t=8;next.operation.shield.cooldown=0;next.operation.shield.activation++;next.operation.shield.dx=0;next.operation.shield.dz=-1;
  applyState(target,next,{fromAlpha:.3});
  assert.equal(target.operation.shield.pdx,0);assert.equal(target.operation.shield.pdz,-1,'fresh activation starts at its new exact heading');
  next.operation.shield.activation++;next.operation.shield.dx=1;next.operation.shield.dz=0;
  applyState(target,next,{fromAlpha:.3});
  assert.equal(target.operation.shield.pdx,1);assert.equal(target.operation.shield.pdz,0,'a skipped inactive snapshot must not blend two separate activations');
});

test('One player cannot start or advance the room; both ready are required',()=>fixture(async({server,create,client})=>{
  const {host,room,welcome}=await create();
  await host.request({type:'ready'},m=>m.type==='room'&&m.players[0].ready);
  server.step(120);assert.equal(room.sim.time,0);assert.equal(room.phase,'waiting');
  const guest=await client();await guest.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:welcome.room},m=>m.type==='welcome');
  const denied=await host.request({type:'restart'},m=>m.type==='error');assert.equal(denied.code,'not_ready');
  server.step(120);assert.equal(room.sim.time,0);
  await guest.request({type:'ready'},m=>m.type==='room'&&m.phase==='playing');
  server.step(3);assert.ok(room.sim.time>0);assert.equal(room.players.length,2);
}));
test('Gameplay revision mismatch cannot allocate or reclaim a seat; matching reconnect remains available',()=>fixture(async({server,create,client})=>{
  const mismatched=await client();
  for(const gameplayRevision of ['older-gameplay',undefined]){
    const refusal=await mismatched.request({type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision},m=>m.type==='error');
    assert.equal(refusal.code,'content_mismatch');assert.equal(server.rooms.size,0);
  }
  const {host,room,welcome}=await create();assert.equal(welcome.gameplayRevision,GAMEPLAY_REVISION);
  await host.close();
  const refusal=await mismatched.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:'older-gameplay',room:room.id,token:welcome.token},m=>m.type==='error');
  assert.equal(refusal.code,'content_mismatch');assert.equal(room.players[0].socket,null);
  const recovered=await client();
  const resumed=await recovered.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:welcome.token},m=>m.type==='welcome');
  assert.equal(resumed.seat,0);assert.equal(resumed.token,welcome.token);assert.equal(resumed.gameplayRevision,GAMEPLAY_REVISION);
}));

test('Seat assignment is server-owned; stale sequences and forged seat fields cannot move the partner',()=>fixture(async({server,pair})=>{
  const {host,room}=await pair();const before=room.sim.heroes.map(h=>({x:h.x,z:h.z}));
  host.send({type:'input',seq:8,seat:1,command:{mx:1,mz:0,turn:0,catch:false}});
  host.send({type:'input',seq:7,command:{mx:0,mz:1}});await host.barrier();server.step(12);
  assert.ok(room.sim.heroes[0].x>before[0].x);assert.equal(room.sim.heroes[0].z,before[0].z);
  assert.equal(room.sim.heroes[1].x,before[1].x);assert.equal(room.sim.heroes[1].z,before[1].z);
}));

test('A quick portal tap survives later input packets and fires a stored charge exactly once',()=>fixture(async({server,pair})=>{
  const {host,room}=await pair(),h=room.sim.heroes[0];
  h.slot={kind:'orb',baseDamage:25,combo:0};h.releaseT=3;h.chargeReadyT=0;
  host.send({type:'input',seq:1,command:{catch:true,catchPressed:true}});
  host.send({type:'input',seq:2,command:{catch:false,catchPressed:false}});
  await host.barrier();server.step(2);
  assert.equal(room.sim.stats.manualReleases,1);assert.equal(h.slot,null);
  h.slot={kind:'orb',baseDamage:25,combo:0};h.releaseT=3;h.chargeReadyT=0;
  await host.command(1,{catch:true,catchPressed:true});server.step(2);
  assert.equal(room.sim.stats.manualReleases,1);assert.ok(h.slot);
}));

test('Input timeout releases a held portal instead of leaving a stuck key',()=>fixture(async({server,pair,advance})=>{
  const {host,room}=await pair();await host.command(0,{catch:true,catchPressed:true,mx:1});server.step(2);
  assert.equal(room.sim.heroes[0].actionHeld,true);
  advance(351);server.step();assert.equal(room.sim.heroes[0].actionHeld,false);assert.equal(room.sim.heroes[0].active,false);
  assert.equal(room.players[0].command.mx,0);
}));

test('Pause freezes the shared timer and discards old actions before resuming',()=>fixture(async({server,pair})=>{
  const {host,guest,room}=await pair(),h=room.sim.heroes[1];h.slot={kind:'orb',baseDamage:25,combo:0};h.releaseT=3;h.chargeReadyT=0;
  await guest.command(0,{catch:true,catchPressed:true});
  await host.request({type:'pause',paused:true},m=>m.type==='room'&&m.phase==='paused');
  const time=room.sim.time;server.step(180);assert.equal(room.sim.time,time);assert.equal(h.releaseT,3);
  await guest.command(1,{catch:true,catchPressed:true});
  await guest.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');
  server.step(2);assert.equal(room.sim.stats.manualReleases,0);assert.ok(h.slot);assert.equal(h.actionHeld,false);
}));

test('Disconnect pauses both, reserves the slot and allows token recovery without auto-resume',()=>fixture(async({server,pair,client})=>{
  const {host,guest,guestWelcome,room}=await pair();await guest.command(42,{mx:1});server.step(3);
  const paused=host.wait(m=>m.type==='room'&&m.phase==='paused');await guest.close();await paused;
  const time=room.sim.time;server.step(120);assert.equal(room.sim.time,time);
  const rejected=await host.request({type:'pause',paused:false},m=>m.type==='error');assert.equal(rejected.code,'not_ready');
  const third=await client();const full=await third.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id},m=>m.type==='error');assert.equal(full.code,'room_full');
  const recovered=await client();
  const welcome=await recovered.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:guestWelcome.token},m=>m.type==='welcome');
  assert.equal(welcome.seat,1);assert.equal(room.phase,'paused');assert.equal(room.players[1].inputSeq,-1);
  await recovered.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');server.step();
  const x=room.sim.heroes[1].x;await recovered.command(0,{mx:1});server.step(6);assert.ok(room.sim.heroes[1].x>x);
}));

test('Room broadcasts never contain resume tokens and a third client cannot steal a live seat',()=>fixture(async({pair,client})=>{
  const {host,guest,room,welcome,guestWelcome}=await pair();
  const third=await client();
  assert.equal((await third.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id},m=>m.type==='error')).code,'room_full');
  assert.equal((await third.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:'a'.repeat(43)},m=>m.type==='error')).code,'invalid_token');
  assert.equal((await third.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:welcome.token},m=>m.type==='error')).code,'seat_occupied');
  for(const client of [host,guest]){
    const publicMessages=JSON.stringify(client.messages.filter(m=>m.type!=='welcome'));
    assert.ok(!publicMessages.includes(welcome.token));assert.ok(!publicMessages.includes(guestWelcome.token));
  }
}));

test('A lost initial create welcome recovers the same room and host before the room limit, with no orphan timer',()=>fixture(async({server,client,loseWelcome,advance})=>{
  const attempt='a'.repeat(64),request={type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,attempt};
  await loseWelcome(request);
  assert.equal(server.rooms.size,1);
  const room=[...server.rooms.values()][0],originalToken=room.players[0].token;
  assert.equal(room.players[0].socket,null);assert.equal(room.players[0].confirmed,false);
  const recovered=await client(),welcome=await recovered.request(request,m=>m.type==='welcome');
  assert.equal(server.rooms.size,1);assert.equal(welcome.room,room.id);assert.equal(welcome.seat,0);assert.equal(welcome.token,originalToken);
  assert.equal(room.phase,'waiting');assert.equal(room.started,false);assert.equal(room.disconnectedAt,null);
  advance(60_001);server.sweep();assert.equal(server.rooms.get(room.id),room);
  await recovered.barrier();assert.equal(room.players[0].confirmed,true);
},{maxRooms:1,maxRoomsPerAddress:1}));

test('A lost initial join welcome recovers only its reserved guest seat and can start with the host',()=>fixture(async({server,create,client,loseWelcome})=>{
  const {host,room}=await create(),attempt='b'.repeat(64),request={type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id,attempt};
  await loseWelcome(request);
  const originalToken=room.players[1].token;
  assert.equal(room.players[1].socket,null);assert.equal(room.players[1].confirmed,false);
  const outsider=await client();
  assert.equal((await outsider.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id},m=>m.type==='error')).code,'room_full');
  assert.equal((await outsider.request({...request,attempt:'c'.repeat(64)},m=>m.type==='error')).code,'room_full');
  const recovered=await client(),welcome=await recovered.request(request,m=>m.type==='welcome');
  assert.equal(welcome.room,room.id);assert.equal(welcome.seat,1);assert.equal(welcome.token,originalToken);assert.equal(server.rooms.size,1);
  await host.request({type:'ready'},m=>m.type==='room'&&m.players[0].ready);
  await recovered.request({type:'ready'},m=>m.type==='room'&&m.phase==='playing');server.step(2);
  assert.equal(room.phase,'playing');assert.ok(room.sim.time>0);assert.equal(room.players[1].confirmed,true);
}));

test('An initial attempt never replaces a still-live socket, even before confirmation',()=>fixture(async({server,client})=>{
  const host=await client(),hostRequest={type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,attempt:'a'.repeat(64)};
  const welcome=await host.request(hostRequest,m=>m.type==='welcome'),room=server.rooms.get(welcome.room),hostSocket=room.players[0].socket;
  const duplicate=await client();
  assert.equal((await duplicate.request(hostRequest,m=>m.type==='error')).code,'handshake_pending');
  assert.equal(room.players[0].socket,hostSocket);assert.equal(host.ws.readyState,WebSocket.OPEN);assert.equal(server.rooms.size,1);
  const guest=await client(),guestRequest={type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id,attempt:'b'.repeat(64)};
  await guest.request(guestRequest,m=>m.type==='welcome');const guestSocket=room.players[1].socket;
  assert.equal((await duplicate.request(guestRequest,m=>m.type==='error')).code,'handshake_pending');
  assert.equal(room.players[1].socket,guestSocket);assert.equal(guest.ws.readyState,WebSocket.OPEN);
  assert.equal(room.players[0].confirmed,false);assert.equal(room.players[1].confirmed,false);
}));

test('Confirmed attempt keys cannot reclaim seats or allocate duplicate rooms; normal resume tokens still work',()=>fixture(async({server,client})=>{
  const host=await client(),hostRequest={type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,attempt:'a'.repeat(64)};
  const hostWelcome=await host.request(hostRequest,m=>m.type==='welcome'),room=server.rooms.get(hostWelcome.room);
  const guest=await client(),guestRequest={type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id,attempt:'b'.repeat(64)};
  const guestWelcome=await guest.request(guestRequest,m=>m.type==='welcome');
  await host.request({type:'ready'},m=>m.type==='room'&&m.players[0].ready);
  await guest.request({type:'ready'},m=>m.type==='room'&&m.phase==='playing');server.step(2);
  const duplicate=await client();
  assert.equal((await duplicate.request(hostRequest,m=>m.type==='error')).code,'attempt_confirmed');
  assert.equal((await duplicate.request(guestRequest,m=>m.type==='error')).code,'attempt_confirmed');
  assert.equal(host.ws.readyState,WebSocket.OPEN);assert.equal(guest.ws.readyState,WebSocket.OPEN);assert.equal(server.rooms.size,1);
  const paused=host.wait(m=>m.type==='room'&&m.phase==='paused');await guest.close();await paused;
  assert.equal((await duplicate.request(guestRequest,m=>m.type==='error')).code,'attempt_confirmed');
  const recoveredGuest=await client(),resumedGuest=await recoveredGuest.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:guestWelcome.token},m=>m.type==='welcome');
  assert.equal(resumedGuest.seat,1);assert.equal(room.phase,'paused');assert.equal(room.players[1].token,guestWelcome.token);
  const hostDisconnected=recoveredGuest.wait(m=>m.type==='room'&&!m.players[0].connected);await host.close();await hostDisconnected;
  assert.equal((await duplicate.request(hostRequest,m=>m.type==='error')).code,'attempt_confirmed');assert.equal(server.rooms.size,1);
  const recoveredHost=await client(),resumedHost=await recoveredHost.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:hostWelcome.token},m=>m.type==='welcome');
  assert.equal(resumedHost.seat,0);assert.equal(room.phase,'paused');assert.equal(room.players[0].token,hostWelcome.token);
}));

test('A replacement guest with a lost welcome recovers a started room in paused state and explicitly resumes',()=>fixture(async({server,pair,client,loseWelcome})=>{
  const {host,guest,room}=await pair();server.step(12);const time=room.sim.time,epoch=room.epoch;
  await guest.request({type:'leave'},m=>m.type==='left');assert.equal(room.players[1],null);
  const request={type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id,attempt:'c'.repeat(64)};await loseWelcome(request);
  const token=room.players[1].token,recovered=await client(),welcome=await recovered.request(request,m=>m.type==='welcome');
  assert.equal(welcome.seat,1);assert.equal(welcome.token,token);assert.equal(room.started,true);assert.equal(room.phase,'paused');
  assert.equal(room.pauseReason,'disconnected');assert.equal(room.epoch,epoch);assert.equal(room.sim.time,time);assert.equal(room.players[1].ready,false);
  server.step(120);assert.equal(room.sim.time,time);
  await host.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');server.step(2);
  assert.equal(room.phase,'playing');assert.ok(room.sim.time>time);assert.equal(room.epoch,epoch);
}));

test('Attempt keys are validated and never leak in welcome, room, state or another client message',()=>fixture(async({server,client})=>{
  const host=await client();
  for(const attempt of [null,12,'','a'.repeat(63),'g'.repeat(64),'a'.repeat(65)]){
    assert.equal((await host.request({type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,attempt},m=>m.type==='error')).code,'bad_message');
    assert.equal(server.rooms.size,0);
  }
  const hostAttempt='a'.repeat(64),guestAttempt='b'.repeat(64),welcome=await host.request({type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,attempt:hostAttempt},m=>m.type==='welcome');
  const guest=await client(),guestWelcome=await guest.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:welcome.room,attempt:guestAttempt},m=>m.type==='welcome');
  await guest.barrier();await host.barrier();
  for(const client of [host,guest]){
    const messages=JSON.stringify(client.messages),publicMessages=JSON.stringify(client.messages.filter(m=>m.type!=='welcome'));
    assert.ok(!messages.includes(hostAttempt));assert.ok(!messages.includes(guestAttempt));
    assert.ok(!publicMessages.includes(welcome.token));assert.ok(!publicMessages.includes(guestWelcome.token));
  }
}));

test('Only the host can restart; restart resets both clients with a new epoch',()=>fixture(async({server,pair})=>{
  const {host,guest,room}=await pair();server.step(12);const epoch=room.epoch;
  assert.equal((await guest.request({type:'restart'},m=>m.type==='error')).code,'not_host');
  const remote=guest.wait(m=>m.type==='state'&&m.epoch===epoch+1);
  const local=await host.request({type:'restart'},m=>m.type==='state'&&m.epoch===epoch+1),other=await remote;
  assert.equal(room.tick,0);assert.equal(local.state.time,0);assert.deepEqual(local.state,other.state);
  assert.equal(local.epoch,epoch+1);assert.equal(room.phase,'playing');
}));

test('Explicit guest exit frees the second seat; host exit closes the room',()=>fixture(async({pair,client,server})=>{
  const {host,guest,room}=await pair();await guest.request({type:'leave'},m=>m.type==='left');assert.equal(room.players[1],null);
  const replacement=await client();const joined=await replacement.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id},m=>m.type==='welcome');assert.equal(joined.seat,1);
  const closed=replacement.wait(m=>m.type==='error'&&m.code==='room_closed');host.send({type:'leave'});await closed;assert.equal(server.rooms.size,0);
}));

test('Disconnected rooms expire and their old links cannot be joined',()=>fixture(async({pair,server,advance,client})=>{
  const {host,guest,room}=await pair();const paused=host.wait(m=>m.type==='room'&&m.pauseReason==='disconnected');await guest.close();await paused;
  const expired=host.wait(m=>m.type==='error'&&m.code==='room_expired');advance(60_001);server.sweep();await expired;
  assert.equal(server.rooms.size,0);
  const visitor=await client();assert.equal((await visitor.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id},m=>m.type==='error')).code,'room_not_found');
}));

test('Malformed and out-of-range commands cannot inject non-finite world state',()=>fixture(async({pair,server})=>{
  const {host,room}=await pair();
  assert.equal((await host.request({type:'input',seq:1,command:{mx:'1'}},m=>m.type==='error')).code,'bad_message');
  assert.equal((await host.request({type:'input',seq:1,command:{aim:{x:null,z:0}}},m=>m.type==='error')).code,'bad_message');
  assert.equal((await host.request({type:'input',seq:-1,command:{}},m=>m.type==='error')).code,'bad_message');
  await host.command(2,{mx:1e6,mz:-1e6,turn:99});server.step(12);
  assert.equal(room.players[0].command.mx,1);assert.equal(room.players[0].command.turn,1);
  for(const h of room.sim.heroes)assert.ok([h.x,h.z,h.dx,h.dz].every(Number.isFinite));
}));

test('Static serving exposes public game files but rejects server, credentials and traversal paths',()=>fixture(async({http})=>{
  for(const resource of ['/','/styles.css','/src/main.js','/vendor/three.module.min.js','/health'])assert.equal((await fetch(http+resource)).status,200,resource);
  for(const resource of ['/server/index.mjs','/vendor/ws/wrapper.mjs','/package.json','/.env','/tests/network-server.mjs','/%2e%2e/server/index.mjs'])assert.equal((await fetch(http+resource)).status,404,resource);
  assert.equal((await fetch(http+'/health',{method:'POST'})).status,405);
}));

test('Cross-origin browser WebSocket upgrades are rejected',()=>fixture(async({url})=>{
  const socket=new WebSocket(url,{origin:'https://unrelated.example'});socket.on('error',()=>{});
  const status=await new Promise((resolve,reject)=>{
    socket.once('unexpected-response',(_req,res)=>{res.resume();resolve(res.statusCode);socket.terminate();});
    socket.once('open',()=>reject(new Error('Cross-origin upgrade was accepted')));
  });
  assert.equal(status,403);
}));

test('The final terminal snapshot is delivered even between normal snapshot ticks',()=>fixture(async({server,pair})=>{
  const {host,room}=await pair();
  room.sim.phase='victory';room.sim.endDelay=.001;
  const terminal=host.wait(m=>m.type==='state'&&m.state.phase==='victory'&&m.state.endDelay===0);
  server.step(2);const message=await terminal;assert.equal(message.state.endDelay,0);
  const time=room.sim.time;server.step(12);assert.equal(room.sim.time,time);
}));

test('Two actual clients cooperate through capture, manual release and overload with identical shared snapshots',()=>fixture(async({server,pair})=>{
  const {host,guest,room}=await pair(),players=[host,guest],sequences=[0,0];
  const command=async(seat,values)=>players[seat].command(sequences[seat]++,values);
  const until=async(predicate,budget=900)=>{
    for(let i=0;i<budget&&!predicate();i++){
      server.step();
      if(i%30===0)await new Promise(resolve=>setImmediate(resolve));
    }
    assert.ok(predicate(),'Cooperative stage must complete within the simulation budget');
  };
  const teacher=()=>room.sim.enemies.find(e=>e.id===room.sim.tutorial.enemyId);
  const aimManually=async(seat,held=false)=>{
    const hero=room.sim.heroes[seat],enemy=room.sim.enemies.find(e=>e.id===room.sim.tutorial.enemyId);
    assert.ok(hero.slot&&enemy);
    const target=Math.atan2(enemy.z-hero.z,enemy.x-hero.x),angle=Math.atan2(hero.dz,hero.dx);
    const delta=Math.atan2(Math.sin(target-angle),Math.cos(target-angle));
    await command(seat,{turn:Math.sign(delta),catch:held,catchPressed:false});
    server.step(Math.floor(Math.abs(delta)/(CFG.hero.turnRate*CFG.dt)));
    await command(seat,{turn:0,catch:held,catchPressed:false});
    assert.equal(room.sim.releaseTrace(hero).kind,'enemy');
  };
  // Starting the room already starts the lesson. Wait with closed portals for
  // the actual warning, then use the normal hold and a distinct release press.
  await until(()=>teacher()?.state==='aim');
  await command(0,{catch:true,catchPressed:true});await command(1,{catch:true,catchPressed:true});
  await until(()=>!!room.sim.heroes[1].slot);assert.equal(room.sim.stats.catches,1);
  server.step(12);assert.ok(room.sim.heroes[1].slot);assert.equal(room.sim.stats.manualReleases,0);
  await command(0,{catch:false});
  await aimManually(1);
  await command(1,{catch:true,catchPressed:true});server.step();
  assert.equal(room.sim.stats.manualReleases,1);
  await command(1,{catch:false});server.step();
  await until(()=>room.sim.tutorial.catcherId===1&&teacher()?.state==='aim'&&teacher()?.targetKey===1);
  // P0 holds before reception and keeps that same hold while aiming. No new
  // press can release this payload; its normal three-second timer must do it.
  await command(0,{catch:true,catchPressed:true});await command(1,{catch:true,catchPressed:true});
  await until(()=>!!room.sim.heroes[0].slot);assert.equal(room.sim.stats.catches,2);
  await command(1,{catch:false});
  await aimManually(0,true);
  await until(()=>room.sim.stats.autoReleases===1);
  await until(()=>room.sim.stats.kills===1);
  assert.equal(room.sim.tutorial.stage,'practice');assert.equal(room.sim.room,0);
  assert.deepEqual(room.sim.tutorial.captures,[1,1]);assert.deepEqual(room.sim.tutorial.hits,[1,1]);
  await host.request({type:'pause',paused:true},m=>m.type==='room'&&m.phase==='paused');
  await host.barrier();await guest.barrier();
  const snapshots=players.map(p=>p.messages.filter(m=>m.type==='state').at(-1));
  assert.equal(snapshots[0].tick,snapshots[1].tick);assert.deepEqual(snapshots[0].state,snapshots[1].state);
  for(const client of players){
    const events=client.messages.filter(m=>m.type==='state').flatMap(m=>m.events);
    assert.equal(events.filter(e=>e.t==='catch').length,2);
    assert.equal(events.filter(e=>e.t==='release'&&e.reason==='manual').length,1);
    assert.equal(events.filter(e=>e.t==='release'&&e.reason==='overload').length,1);
  }
}));

test('Payload, message-rate and room-count limits bound unauthenticated resource use',async()=>{
  await fixture(async({create,client})=>{
    await create();const visitor=await client();
    assert.equal((await visitor.request({type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION},m=>m.type==='error')).code,'server_full');
  },{maxRooms:1});
  await fixture(async({client})=>{
    const visitor=await client(),closed=once(visitor.ws,'close');
    visitor.ws.send('x'.repeat(5000));const [code]=await closed;assert.equal(code,1009);
  });
  await fixture(async({client})=>{
    const visitor=await client();await visitor.barrier();
    const limited=visitor.wait(m=>m.type==='error'&&m.code==='rate_limit');
    visitor.send({type:'ping',sentAt:1});visitor.send({type:'ping',sentAt:2});await limited;
  },{maxMessagesPerSecond:2});
});

test('A half-open connection pauses the encounter before the heartbeat timeout and resumes only explicitly',()=>fixture(async({pair,server,advance})=>{
  const {host,guest,room}=await pair();await host.command(0,{});await guest.command(0,{});
  advance(1000);await host.command(1,{});server.step();assert.equal(room.phase,'playing');
  const time=room.sim.time,paused=host.wait(m=>m.type==='room'&&m.pauseReason==='connection_stalled');
  advance(501);await host.command(2,{});server.step();await paused;
  assert.equal(room.phase,'paused');assert.equal(room.sim.time,time);
  await guest.command(1,{});server.step(60);assert.equal(room.sim.time,time);
  await guest.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');
  await host.barrier();await host.command(0,{});await guest.command(0,{});server.step(2);
  assert.ok(room.sim.time>time);assert.equal(room.phase,'playing');
}));

test('Delayed input from an earlier control generation cannot act after pause, resume or restart',()=>fixture(async({pair,server})=>{
  const {host,guest,room}=await pair();const oldGeneration=room.controlEpoch;
  await host.request({type:'pause',paused:true},m=>m.type==='room'&&m.phase==='paused');
  await host.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');
  guest.send({type:'input',controlEpoch:oldGeneration,seq:999,command:{mx:1,catch:true,catchPressed:true}});await guest.barrier();
  const before=room.sim.heroes[1].x;server.step(6);assert.equal(room.sim.heroes[1].x,before);assert.equal(room.sim.heroes[1].active,false);
  const beforeRestart=room.controlEpoch;
  await host.request({type:'restart'},m=>m.type==='state'&&m.epoch===2);
  guest.send({type:'input',controlEpoch:beforeRestart,seq:1000,command:{mx:1,catch:true,catchPressed:true}});await guest.barrier();
  const restartedX=room.sim.heroes[1].x;server.step(6);assert.equal(room.sim.heroes[1].x,restartedX);assert.equal(room.sim.heroes[1].active,false);
  await guest.command(0,{mx:1});server.step(6);assert.ok(room.sim.heroes[1].x>restartedX);
}));

test('A queued action retains its own aim when later input packets arrive before the same simulation step',()=>fixture(async({pair,server})=>{
  const {host,room}=await pair(),hero=room.sim.heroes[0];
  hero.slot={kind:'orb',baseDamage:25,combo:0};hero.releaseT=3;hero.chargeReadyT=0;
  host.send({type:'input',seq:0,command:{catch:true,catchPressed:true,aim:{x:1,z:0}}});
  host.send({type:'input',seq:1,command:{catch:false,aim:{x:-1,z:0}}});await host.barrier();
  server.step();
  const released=room.sim.projectiles.find(p=>p.lastOwner===0);
  assert.ok(released);assert.ok(released.vx>0);assert.equal(released.vz,0);
  server.step();assert.equal(hero.dx,-1);assert.equal(room.sim.stats.manualReleases,1);
}));

test('Explicit localhost test mode keeps an inactive seat neutral without pausing or clearing its partner',()=>fixture(async({pair,server,advance})=>{
  const {host,guest,room,welcome}=await pair(true,true);assert.equal(welcome.localTest,true);
  await host.command(0,{mx:1});await guest.command(0,{catch:true,catchPressed:true});server.step(2);
  const generation=room.controlEpoch;
  const presence=await guest.request({type:'presence',foreground:false},m=>m.type==='room'&&!m.players[1].foreground);
  assert.equal(presence.localTest,true);assert.equal(presence.players[1].occupied,true);assert.equal(room.controlEpoch,generation);
  const before=room.sim.heroes[0].x;server.step(6);assert.ok(room.sim.heroes[0].x>before);assert.equal(room.sim.heroes[1].active,false);
  advance(2000);await host.command(1,{});server.step();assert.equal(room.phase,'playing');
  await guest.command(1,{mx:1,catch:true,catchPressed:true});const guestX=room.sim.heroes[1].x;server.step(6);assert.equal(room.sim.heroes[1].x,guestX);
  await guest.request({type:'presence',foreground:true},m=>m.type==='room'&&m.players[1].foreground);server.step();
  await guest.command(2,{mx:1});server.step(6);assert.ok(room.sim.heroes[1].x>guestX);assert.equal(room.controlEpoch,generation);
  const paused=host.wait(m=>m.type==='room'&&m.pauseReason==='disconnected');await guest.close();await paused;
  assert.equal(room.phase,'paused','Real disconnect is still a shared pause');
}));

test('Normal rooms pause on loss of focus and cannot silently resume or restart with an inactive player',()=>fixture(async({pair,server})=>{
  const {host,guest,room,welcome}=await pair();assert.equal(welcome.localTest,false);
  await guest.request({type:'presence',foreground:false},m=>m.type==='room'&&m.pauseReason==='focus_lost');
  const time=room.sim.time;server.step(180);assert.equal(room.sim.time,time);
  assert.equal((await host.request({type:'pause',paused:false},m=>m.type==='error')).code,'not_ready');
  assert.equal((await host.request({type:'restart'},m=>m.type==='error')).code,'not_ready');
  await guest.request({type:'presence',foreground:true},m=>m.type==='room'&&m.players[1].foreground);
  assert.equal(room.phase,'paused');
  await host.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');
  server.step(2);assert.ok(room.sim.time>time);
}));

test('A non-loopback Host or public reverse-proxy origin cannot create or join localhost test rooms',async()=>{
  await fixture(async({create,url,clients})=>{
    const {room}=await create(true);
    const proxy=new Client(url,{origin:'https://game.example',headers:{Host:'game.example'}});clients.push(proxy);await proxy.open();
    assert.equal((await proxy.request({type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,localTest:true},m=>m.type==='error')).code,'local_test_only');
    assert.equal((await proxy.request({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:room.id},m=>m.type==='error')).code,'local_test_only');
  });
  await fixture(async({url,clients})=>{
    const proxy=new Client(url,{origin:'https://game.example'});clients.push(proxy);await proxy.open();
    assert.equal((await proxy.request({type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,localTest:true},m=>m.type==='error')).code,'local_test_only');
  },{publicOrigin:'https://game.example'});
});

test('Personal abilities execute once on the authenticated seat and their authoritative state crosses snapshots',()=>fixture(async({server,pair})=>{
  const {host,guest,room}=await pair(),sim=room.sim;
  sim.tutorial=null;sim.walls=[];sim.enemies=[];sim.spawnQueue=[];sim.waveT=99;
  sim.core.x=0;sim.core.z=7;
  Object.assign(sim.heroes[0],{x:-4,z:0,dx:0,dz:-1});
  Object.assign(sim.heroes[1],{x:4,z:2,dx:0,dz:-1});
  const shot=sim.addProjectile({kind:'orb',faction:'hostile',x:-4,z:-2.7,vx:0,vz:6,baseDamage:25});
  await host.command(1,{abilityPressed:true,seat:1});server.step();
  assert.equal(sim.heroes[0].ability.activation,1);assert.equal(sim.heroes[1].ability.activation,0);
  assert.ok(Math.hypot(shot.vx,shot.vz)<6);assert.ok(shot.brakeT>0);assert.equal(sim.heroes[0].charge,1);
  const before=sim.heroes[1].x;
  await guest.command(1,{mx:1,abilityPressed:true,seat:0});server.step();
  assert.equal(sim.heroes[1].ability.activation,1);assert.ok(sim.heroes[1].x>before);assert.equal(sim.heroes[1].active,false);
  await guest.command(2,{mx:1,abilityPressed:true});server.step();
  assert.equal(sim.heroes[1].ability.activation,1);
  server.step(3);await Promise.all([host.barrier(),guest.barrier()]);
  const state=host.messages.findLast(message=>message.type==='state').state;
  assert.deepEqual(state.heroes.map(hero=>hero.characterId),['atlas','vector']);
  assert.equal(state.heroes[0].ability.activation,1);assert.equal(state.heroes[1].ability.activation,1);
  const staleEpoch=room.controlEpoch;
  await host.request({type:'pause',paused:true},message=>message.type==='room'&&message.phase==='paused');
  const frozen=JSON.stringify(sim.heroes.map(hero=>hero.ability));server.step(120);
  assert.equal(JSON.stringify(sim.heroes.map(hero=>hero.ability)),frozen);
  const malformed=await host.request({type:'input',seq:3,command:{abilityPressed:'true'}},message=>message.type==='error');
  assert.equal(malformed.code,'bad_message');
  await host.request({type:'pause',paused:false},message=>message.type==='room'&&message.phase==='playing');
  guest.send({type:'input',controlEpoch:staleEpoch,seq:100,command:{abilityPressed:true}});await guest.barrier();server.step(2);
  assert.equal(sim.heroes[1].ability.activation,1);assert.equal(room.players[1].actions.length,0);
}));

let passed=0;
for(const {name,fn} of cases){
  try{await fn();passed++;console.log('PASS '+name);}
  catch(error){console.error('FAIL '+name+'\n'+error.stack);}
}
console.log(`Network server: ${passed}/${cases.length} passed`);
if(passed!==cases.length)process.exitCode=1;
