import { GAMEPLAY_REVISION } from '../src/network-protocol.js';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { performance } from 'node:perf_hooks';
import { mkdir,readFile,writeFile } from 'node:fs/promises';
import { createServer,PROTOCOL_VERSION } from '../server/index.mjs';
import { WebSocket } from '../vendor/ws/wrapper.mjs';
import { getLevelDef } from '../src/levels.js';
import { CFG } from '../src/config.js';
import { segCircle } from '../src/math.js';

const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const neutral=()=>({mx:0,mz:0,turn:0,aim:null,catch:false,catchPressed:false,interactPressed:false,supportPressed:false});

class RealtimePeer{
  constructor(url,origin){
    this.ws=new WebSocket(url,{origin});this.messages=[];this.waiters=[];this.controlEpoch=null;this.stageRevision=null;
    this.roomState=null;this.state=null;this.seat=null;this.seq=0;this.bot=false;this.chargePhase='empty';
    this.errors=[];this.rtts=[];this.timer=null;this.pingTimer=null;
    this.setupLeg=0;this.returnLeg=0;this.startSent=false;
    this.ws.on('error',error=>this.errors.push(error.message));
    this.ws.on('message',raw=>{
      const message=JSON.parse(raw.toString());this.messages.push(message);
      if(Number.isSafeInteger(message.controlEpoch))this.controlEpoch=message.controlEpoch;
      if(message.type==='welcome'){this.seat=message.seat;this.token=message.token;}
      if(message.type==='room')this.roomState=message;
      if(message.type==='state'){this.state=message.state;this.stageRevision=message.state.operation?.revision??0;}
      if(message.type==='pong')this.rtts.push(performance.now()-message.sentAt);
      for(const waiter of [...this.waiters])if(waiter.predicate(message)){
        this.waiters.splice(this.waiters.indexOf(waiter),1);clearTimeout(waiter.timer);waiter.resolve(message);
      }
    });
  }
  wait(predicate,timeout=4000){return new Promise((resolve,reject)=>{
    const waiter={predicate,resolve,timer:null};
    waiter.timer=setTimeout(()=>{this.waiters.splice(this.waiters.indexOf(waiter),1);reject(new Error('WebSocket response timed out'));},timeout);
    this.waiters.push(waiter);
  });}
  send(message){if(this.ws.readyState===WebSocket.OPEN)this.ws.send(JSON.stringify(message));}
  async request(message,predicate){const awaited=this.wait(predicate);this.send(message);return awaited;}
  input(command,controlEpoch=this.controlEpoch){
    if(Number.isSafeInteger(controlEpoch)&&Number.isSafeInteger(this.stageRevision))this.send({type:'input',seq:this.seq++,controlEpoch,stageRevision:this.stageRevision,command});
  }
  // The diagnostic player uses only snapshots received over its own
  // socket. It never reads or mutates authoritative positions to choose input.
  command(){
    const command=neutral();
    if(!this.bot||!this.state)return command;
    const hero=this.state.heroes[this.seat],level=getLevelDef(this.state.levelId),phase=this.state.operation?.phase;
    if(this.state.phase!=='combat'||phase==='arriving'||phase==='departing'||phase==='complete')return command;
    const moveTo=point=>{
      const x=point.x-hero.x,z=point.z-hero.z,distance=Math.hypot(x,z);
      if(distance<.18)return false;
      const power=Math.min(1,distance/.6);command.mx=x/distance*power;command.mz=z/distance*power;return true;
    };
    if(phase==='setup'){
      if(this.seat!==0)return command;
      // Walk around the authored dock, then use its console. The route comes
      // from public level data; every position still comes from this socket.
      const route=[{x:level.heroSpawns[0].x,z:level.operation.console.z},level.operation.console];
      if(this.setupLeg<route.length){if(moveTo(route[this.setupLeg]))return command;this.setupLeg++;return command;}
      if(!this.startSent){command.interactPressed=true;this.startSent=true;}
      return command;
    }
    if(this.seat===0&&this.returnLeg<2){
      const route=[{x:level.heroSpawns[0].x,z:level.operation.console.z},level.heroSpawns[0]];
      if(moveTo(route[this.returnLeg]))return command;this.returnLeg++;return command;
    }
    const enemy=this.state.enemies.find(e=>e.id===this.state.tutorial?.enemyId);
    if(enemy){const x=enemy.x-hero.x,z=enemy.z-hero.z,l=Math.hypot(x,z)||1;command.aim={x:x/l,z:z/l};}
    if(hero.slot){
      if(this.chargePhase==='empty'){this.chargePhase='released-button';return command;}
      const aligned=command.aim&&hero.dx*command.aim.x+hero.dz*command.aim.z>.995;
      if(this.chargePhase==='released-button'&&aligned&&hero.stun<=0&&hero.chargeReadyT<=1e-8){
        this.chargePhase='fired';command.catch=true;command.catchPressed=true;
      }
    }else{
      this.chargePhase='empty';
      if(hero.stun>0||hero.cooldown>0||hero.needsRelease||!hero.active&&hero.charge<CFG.hero.minActivation)return command;
      // Observe a near incoming shot, rather than spending the battery while
      // waiting for an attack. This is only bot input; the server still owns
      // all capture geometry, costs, cooldowns and elapsed time.
      const ox=hero.x+hero.dx*CFG.hero.deviceOff,oz=hero.z+hero.dz*CFG.hero.deviceOff;
      const incoming=this.state.projectiles.some(p=>{
        if(p.dead||p.faction!=='hostile')return false;
        const speed=Math.hypot(p.vx,p.vz),x=p.x-ox,z=p.z-oz,distance=Math.hypot(x,z);
        if(speed<.4||p.vx*hero.dx+p.vz*hero.dz>-.2*speed)return false;
        if(distance>1e-8&&(x*hero.dx+z*hero.dz)/distance<Math.cos(CFG.hero.catchHalf))return false;
        return segCircle(p.x,p.z,p.vx*.65,p.vz*.65,p.radius,ox,oz,CFG.hero.catchRange)!==null;
      });
      // The visible warning can justify opening shortly before a close shot.
      // A distant warning merely sets aim; no portal is held through its wait.
      let imminent=false;
      if(enemy?.state==='aim'&&enemy.targetKey===this.seat){
        const aligned=command.aim&&hero.dx*command.aim.x+hero.dz*command.aim.z>.995;
        const travel=Math.max(0,Math.hypot(enemy.x-hero.x,enemy.z-hero.z)-enemy.radius-.2-CFG.hero.deviceOff-CFG.hero.catchRange-CFG.proj.orbR)/CFG.tutorial.orbSpeed;
        imminent=!!aligned&&Math.max(0,(enemy.telegraphDuration??CFG.tutorial.telegraph)-enemy.t)+travel<=.65;
      }
      command.catch=incoming||imminent;
    }
    return command;
  }
  start(){
    this.bot=true;
    const pump=()=>{if(this.roomState?.phase==='playing')this.input(this.command());};
    pump();this.timer=setInterval(pump,1000/60);
    const ping=()=>this.send({type:'ping',sentAt:performance.now()});
    ping();this.pingTimer=setInterval(ping,400);
  }
  stop(){clearInterval(this.timer);clearInterval(this.pingTimer);this.timer=this.pingTimer=null;}
  destroy(){this.stop();for(const waiter of this.waiters)clearTimeout(waiter.timer);this.waiters=[];this.ws.terminate();}
}

async function eventually(predicate,timeout=22_000){
  const start=performance.now();
  while(!predicate()&&performance.now()-start<timeout)await sleep(12);
  assert.ok(predicate(),'Real-time cooperative exchange must finish within its time budget');
}
const quantile=(values,q)=>{
  const sorted=[...values].sort((a,b)=>a-b);return sorted.length?sorted[Math.min(sorted.length-1,Math.floor(sorted.length*q))]:null;
};

async function runRealtime(){
  const server=createServer(),peers=[];
  const result={checks:{},errors:[]};
  const check=(name,value)=>{result.checks[name]=!!value;assert.ok(value,name);};
  let watchdog;
  try{
    watchdog=setTimeout(()=>{console.error('Real-time server check exceeded 26 seconds');process.exit(2);},26_000);
    const address=await server.listen(0,'127.0.0.1'),origin=`http://127.0.0.1:${address.port}`,url=`ws://127.0.0.1:${address.port}/ws`;
    for(let i=0;i<2;i++){const peer=new RealtimePeer(url,origin);peers.push(peer);await once(peer.ws,'open');}
    const [host,guest]=peers;
    const welcome=await host.request({type:'create',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION},m=>m.type==='welcome');
    await guest.request({type:'join',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION,room:welcome.room},m=>m.type==='welcome');
    await host.request({type:'ready'},m=>m.type==='room'&&m.players[0].ready);
    await guest.request({type:'ready'},m=>m.type==='room'&&m.phase==='playing');
    const room=server.rooms.get(welcome.room),wallStart=performance.now(),simStart=room.sim.time,tickStart=room.tick;
    host.start();guest.start();
    await eventually(()=>peers.every(peer=>peer.state?.stats.kills===1));
    for(const peer of peers)peer.bot=false;
    check('productionOperationsEnabled',room.sim.operationsEnabled===true);
    check('bothSeatsObservedArrivalAndSetup',peers.every(peer=>['arriving','setup','working'].every(phase=>peer.messages.some(m=>m.type==='state'&&m.state.operation?.phase===phase))));
    check('consoleStartedThroughOneRealInteraction',host.startSent&&host.messages.flatMap(m=>m.events??[]).filter(event=>event.t==='operationStart').length===1);
    check('bothRolesCaptured',room.sim.tutorial.captures.every(count=>count===1));
    check('bothRolesHit',room.sim.tutorial.hits.every(count=>count===1));
    check('exactlyTwoManualReleases',room.sim.stats.manualReleases===2);
    check('noUnintendedOverload',room.sim.stats.autoReleases===0);
    check('bothSeatsObservedRealBatteryDrain',peers.every(peer=>peer.messages.some(message=>message.type==='state'&&message.state.heroes[peer.seat].active&&message.state.heroes[peer.seat].charge<.95)));
    check('sameFirstSectorProgression',room.sim.room===0&&room.sim.tutorial.stage==='practice'&&room.sim.stats.kills===1);
    check('noDamageDuringLesson',room.sim.heroes.every(h=>h.hp===h.maxHp&&h.hp>0)&&room.sim.core.hp===100);
    check('noSpuriousStallPause',room.phase==='playing'&&peers.every(peer=>!peer.messages.some(m=>m.type==='room'&&m.pauseReason==='connection_stalled')));
    const elapsed=(performance.now()-wallStart)/1000,simulationElapsed=room.sim.time-simStart,serverElapsed=(room.tick-tickStart)/60;
    check('authoritativeClockTracksRealTime',Math.abs(serverElapsed-elapsed)<.15);
    check('combatClockExcludesArrivalAndSetup',simulationElapsed<serverElapsed-1);
    result.cooperativeRun={wallSeconds:elapsed,serverSeconds:serverElapsed,combatSeconds:simulationElapsed,tick:room.tick,
      captures:[...room.sim.tutorial.captures],hits:[...room.sim.tutorial.hits],manualReleases:room.sim.stats.manualReleases,overloads:room.sim.stats.autoReleases};
    await host.request({type:'pause',paused:true},m=>m.type==='room'&&m.phase==='paused');
    await eventually(()=>peers.every(peer=>peer.roomState?.phase==='paused'),2000);
    const pausedAt=room.sim.time,oldEpoch=room.controlEpoch;
    await sleep(100);
    check('pauseFreezesSharedClock',room.sim.time===pausedAt);
    const finalStates=peers.map(peer=>peer.messages.filter(m=>m.type==='state'&&m.phase==='paused').at(-1));
    check('identicalFinalSnapshots',JSON.stringify(finalStates[0]?.state)===JSON.stringify(finalStates[1]?.state));
    for(const peer of peers){
      const states=peer.messages.filter(m=>m.type==='state'),events=states.flatMap(m=>m.events);
      check(`seat${peer.seat}OrderedSnapshots`,states.every((state,i)=>i===0||state.epoch>states[i-1].epoch||state.tick>=states[i-1].tick));
      check(`seat${peer.seat}ExactlyOnceEvents`,events.filter(e=>e.t==='catch').length===2&&events.filter(e=>e.t==='release').length===2);
    }
    await host.request({type:'pause',paused:false},m=>m.type==='room'&&m.phase==='playing');
    await eventually(()=>guest.roomState?.phase==='playing',2000);
    const originalX=room.sim.heroes[1].x;
    guest.input({...neutral(),mx:1,catch:true,catchPressed:true},oldEpoch);
    await sleep(100);
    check('delayedOldEpochIgnored',room.sim.heroes[1].x===originalX&&room.sim.heroes[1].active===false);
    result.rtt=peers.map(peer=>({seat:peer.seat,samples:peer.rtts.length,medianMs:quantile(peer.rtts,.5),p95Ms:quantile(peer.rtts,.95),minimumMs:Math.min(...peer.rtts),maximumMs:Math.max(...peer.rtts)}));
    check('rttMeasured',result.rtt.every(r=>r.samples>=5&&Number.isFinite(r.medianMs)&&r.medianMs>=0));
    check('noSocketOrProtocolErrors',peers.every(peer=>peer.errors.length===0&&!peer.messages.some(m=>m.type==='error')));
    guest.stop();
    const disconnectNotice=host.wait(m=>m.type==='room'&&m.pauseReason==='disconnected');
    const guestClosed=once(guest.ws,'close');guest.ws.close();await guestClosed;await disconnectNotice;
    const disconnectTime=room.sim.time;await sleep(100);
    check('realDisconnectFreezesSimulation',room.sim.time===disconnectTime&&room.phase==='paused');
    const recovered=new RealtimePeer(url,origin);peers.push(recovered);await once(recovered.ws,'open');
    const rejoined=await recovered.request({type:'join',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION,room:room.id,token:guest.token},m=>m.type==='welcome');
    await eventually(()=>recovered.roomState?.phase==='paused',2000);
    check('reservedSeatRecoversWithoutAutoResume',rejoined.seat===1&&room.phase==='paused'&&room.sim.time===disconnectTime);
    const closedRoom=recovered.wait(m=>m.type==='error'&&m.code==='room_closed');
    const recoveredClosed=once(recovered.ws,'close');
    await host.request({type:'leave'},m=>m.type==='left');await closedRoom;await recoveredClosed;
    check('terminalMessageBeforeSocketClose',recovered.messages.some(m=>m.type==='error'&&m.code==='room_closed'));
    check('hostExitCleansRoom',server.rooms.size===0);
    result.passed=true;
  }catch(error){result.passed=false;result.errors.push(error.stack||String(error));}
  finally{for(const peer of peers)peer.destroy();await server.close();clearTimeout(watchdog);}
  return result;
}

const result=await runRealtime();
console.log(`${result.passed?'PASS':'FAIL'} real-time server: ${Object.values(result.checks).filter(Boolean).length}/${Object.keys(result.checks).length}`);
if(result.errors.length)console.error(result.errors.join('\n'));
const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
const report={version,date:new Date().toISOString().slice(0,10),runtime:process.version,
  method:'One ordinary Node.js server with default operations and production autoTick, plus two active WebSocket clients. Bots observe arrival, walk around the dock to its console, start the operation and open portals for observed incoming shots or imminent warnings, releasing between attacks. They exchange two real captured shots with normal energy costs. Direct transport; positions come only from received snapshots and waypoints from public authored level data. No authoritative state mutations.',
  limitations:'Precise bot aim does not establish human comfort or real internet conditions. No artificial transport delays, packet loss model or client prediction/rewind.',
  ...result};
await mkdir(new URL('./results/',import.meta.url),{recursive:true});
await writeFile(new URL('./results/realtime-server.json',import.meta.url),JSON.stringify(report,null,2)+'\n');
if(!report.passed)process.exitCode=1;
