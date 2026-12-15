import { NETWORK_PROTOCOL, GAMEPLAY_REVISION } from '../src/network-protocol.js';
import assert from 'node:assert/strict';
import { NetworkClient } from '../src/network-client.js';

class TestSocket{
  static sockets=[];
  constructor(url){this.url=url;this.readyState=0;this.bufferedAmount=0;this.sent=[];TestSocket.sockets.push(this);}
  open(){this.readyState=1;this.onopen?.();}
  message(packet){this.onmessage?.({data:JSON.stringify(packet)});}
  send(message){assert.equal(this.readyState,1);this.sent.push(JSON.parse(message));}
  close(){this.readyState=3;this.onclose?.();}
}
const memory=new Map(),storage={getItem:k=>memory.get(k),setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
const clients=[],checks=[];
const clientAt=(url,options={})=>{const c=new NetworkClient({WebSocketClass:TestSocket,location:new URL(url),storage,...options});clients.push(c);return c;};
const check=(name,fn)=>{fn();checks.push(name);console.log('PASS '+name);};
try{
  const c=clientAt('https://game.example/?debug=1'),events=[];
  c.onWelcome=()=>events.push('welcome');c.onRoom=()=>events.push('room');c.onState=()=>events.push('state');
  c.create();const a=TestSocket.sockets.at(-1),firstAttempt=c.intent.attempt;
  check('Private create attempt is persisted before the first send',()=>{assert.match(firstAttempt,/^[a-f0-9]{64}$/);assert.equal(memory.get('rts-room-attempt:create:0'),firstAttempt);assert.equal(a.sent.length,0);});
  a.open();
  check('Same-origin WSS and versioned create',()=>{assert.equal(a.url,'wss://game.example/ws');assert.deepEqual(a.sent[0],{type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,localTest:false,attempt:firstAttempt});});
  a.message({type:'welcome',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:'abcdefgh1234',seat:0,token:'private-token'});
  check('Input waits for room control generation',()=>assert.equal(c.sendInput({catchPressed:true}),false));
  check('Expedition also waits for the server control generation',()=>assert.equal(c.expedition({action:'ready',version:1,choiceVersion:0}),false));
  a.message({type:'room',room:'abcdefgh1234',phase:'waiting',controlEpoch:3,players:[{connected:true,ready:false},{connected:false,ready:false}]});
  check('Room announcement alone cannot assign a world action to an unseen stage',()=>assert.equal(c.sendInput({interactPressed:true}),false));
  a.message({type:'state',tick:0,epoch:1,controlEpoch:3,state:{},events:[],phase:'waiting'});
  check('Welcome, room and state order; private tab token',()=>{
    assert.deepEqual(events,['welcome','room','state']);assert.equal(memory.get('rts-room-session:abcdefgh1234'),'private-token');
    assert.equal(c.connected,true);assert.ok(!a.url.includes('private-token'));assert.ok(!a.url.includes(firstAttempt));assert.equal(memory.has('rts-room-attempt:create:0'),false);
  });
  c.ready();c.sendInput({mx:1,mz:0,turn:0,catch:true,catchPressed:true});c.sendInput({mx:0,mz:0,turn:0,catch:false,catchPressed:false});
  check('Fresh action edge and monotonic input sequence',()=>{
    const p=a.sent.filter(x=>x.type==='input');assert.equal(p.length,2);assert.equal(p[0].seq,1);assert.equal(p[1].seq,2);
    assert.equal(p[0].command.catchPressed,true);assert.equal(p[1].command.catchPressed,false);assert.equal(p[0].controlEpoch,3);assert.equal(p[0].stageRevision,0);
  });
  const routeCommand={action:'select',version:2,choiceVersion:4,nodeId:'salvage'};
  c.expedition(routeCommand);
  check('Expedition intent carries versions and control generation, never a trusted seat',()=>assert.deepEqual(a.sent.at(-1),{type:'expedition',controlEpoch:3,command:routeCommand}));
  let generationAtCallback;
  c.onState=()=>generationAtCallback=c.controlEpoch;
  a.message({type:'state',tick:0,epoch:2,controlEpoch:4,state:{},events:[],phase:'paused'});c.sendInput({catchPressed:false});
  check('Control generation changes before callback and travels with input',()=>{assert.equal(generationAtCallback,4);assert.equal(a.sent.at(-1).controlEpoch,4);});
  let stageAtCallback;
  c.onState=()=>stageAtCallback=c.stageRevision;
  a.message({type:'state',tick:1,stateSeq:3,epoch:2,controlEpoch:5,state:{operation:{phase:'working',revision:7}}});
  a.message({type:'room',phase:'playing',controlEpoch:6,controlReset:'world'});
  c.sendInput({interactPressed:true,supportPressed:true});
  check('An early barrier announcement keeps input stamped with the last displayed stage',()=>{
    assert.equal(a.sent.at(-1).controlEpoch,6);assert.equal(a.sent.at(-1).stageRevision,7);
  });
  a.message({type:'state',tick:1,stateSeq:4,epoch:2,controlEpoch:6,state:{operation:{phase:'boarding',revision:8}}});
  c.sendInput({interactPressed:true,supportPressed:true});
  check('Same-tick operation state updates the revision before input callbacks',()=>{
    assert.equal(stageAtCallback,8);assert.equal(a.sent.at(-1).stageRevision,8);
    assert.equal(a.sent.at(-1).command.interactPressed,true);assert.equal(a.sent.at(-1).command.supportPressed,true);
  });
  a.message({type:'state',tick:1,stateSeq:3,epoch:2,controlEpoch:6,state:{operation:{revision:7}}});
  check('A late snapshot cannot relabel a new interaction with an old stage',()=>assert.equal(c.stageRevision,8));
  c.retry();const b=TestSocket.sockets.at(-1);b.open();
  check('Reconnect claims only remembered seat',()=>{assert.deepEqual(b.sent[0],{type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:'abcdefgh1234',token:'private-token'});assert.equal(a.readyState,3);});
  b.message({type:'welcome',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:'abcdefgh1234',seat:0,token:'private-token'});
  check('Reconnect does not automatically ready or resume',()=>assert.ok(!b.sent.some(x=>x.type==='ready'||x.type==='pause')));
  check('Reconnect waits for the restored operation snapshot before sending edges',()=>assert.equal(c.sendInput({supportPressed:true}),false));
  c.setPaused(true);c.setPaused(false);c.restart();
  check('Room controls require explicit calls',()=>assert.deepEqual(b.sent.slice(-3),[{type:'pause',paused:true},{type:'pause',paused:false},{type:'restart'}]));
  let error;c.onError=e=>error=e;b.message({type:'error',code:'room_full'});
  check('Terminal refusal stops reconnect',()=>{assert.equal(c.connected,false);assert.equal(c.status,'error');assert.equal(c.retryTimer,null);assert.equal(error.code,'room_full');});
  c.leave();
  check('Leave removes cached token and timers',()=>{assert.equal(memory.size,0);assert.equal(c.room,null);assert.equal(c.heartbeat,null);assert.equal(c.intent,null);assert.equal(c.controlEpoch,null);});
  const offline=clientAt('file:///game/preview.html');offline.create();
  check('Standalone file does not create an online socket',()=>{assert.equal(offline.status,'error');assert.equal(offline.socket,null);});
  const slow=clientAt('http://game.example');slow.join('ABCdef123');const s=TestSocket.sockets.at(-1);s.open();
  s.message({type:'welcome',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:'ABCdef123',seat:1,token:'t2'});s.message({type:'room',controlEpoch:1,phase:'playing'});s.message({type:'state',tick:0,epoch:1,controlEpoch:1,state:{operation:null}});
  s.bufferedAmount=70*1024;const sent=slow.sendInput({mx:0,mz:0,catchPressed:true});
  check('Backpressure closes socket instead of silently losing action',()=>{assert.equal(sent,false);assert.equal(s.readyState,3);assert.equal(slow.status,'reconnecting');});
  const local=clientAt('http://localhost:3000');local.create({localTest:true});
  const testSocket=TestSocket.sockets.at(-1);testSocket.open();
  check('Local two-window mode is explicitly opted into in create',()=>assert.deepEqual(testSocket.sent[0],{type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,localTest:true,attempt:local.intent.attempt}));
  testSocket.message({type:'welcome',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:'local12345',seat:0,token:'local-token',localTest:true});
  local.setPresence(false);local.setPresence(true);
  check('Foreground changes are control messages, never simulated action edges',()=>assert.deepEqual(testSocket.sent.slice(-2),[{type:'presence',foreground:false},{type:'presence',foreground:true}]));
  testSocket.message({type:'error',code:'local_test_only'});
  check('Refused local mode is terminal and does not retry as an ordinary room',()=>{
    assert.equal(local.status,'error');assert.equal(local.retryTimer,null);assert.equal(testSocket.readyState,3);
  });
  const outdated=clientAt('http://localhost:3000');outdated.create();
  const oldSocket=TestSocket.sockets.at(-1);oldSocket.open();
  oldSocket.message({type:'welcome',protocol:4,room:'old12345',seat:0,token:'old-token'});
  check('Old protocol welcome cannot enable a mismatched client',()=>{assert.equal(outdated.connected,false);assert.equal(outdated.status,'error');assert.equal(outdated.heartbeat,null);});
  for(const revision of ['older-gameplay',undefined]){
    const wrongContent=clientAt('http://localhost:3000');wrongContent.create();
    let refusal;wrongContent.onError=error=>refusal=error;
    const contentSocket=TestSocket.sockets.at(-1);contentSocket.open();
    contentSocket.message({type:'welcome',protocol:NETWORK_PROTOCOL,gameplayRevision:revision,room:'content12345',seat:0,token:'content-token'});
    check('Mismatched or missing gameplay revision is terminal before accepting the seat: '+String(revision),()=>{
      assert.equal(wrongContent.connected,false);assert.equal(refusal.code,'content_mismatch');
      assert.equal(wrongContent.token,null);assert.equal(wrongContent.heartbeat,null);assert.equal(wrongContent.retryTimer,null);
    });
  }
  const pending=clientAt('http://game.example');pending.join('lostwelcome1234');
  const firstGuestSocket=TestSocket.sockets.at(-1),guestAttempt=pending.intent.attempt;
  check('Private join attempt is persisted before opening the connection',()=>{assert.equal(memory.get('rts-room-attempt:join:lostwelcome1234'),guestAttempt);assert.equal(firstGuestSocket.sent.length,0);});
  firstGuestSocket.open();firstGuestSocket.close();pending.retry();
  const retryGuestSocket=TestSocket.sockets.at(-1);retryGuestSocket.open();
  check('Lost initial welcome retries the same join attempt without inventing a resume token',()=>assert.deepEqual(retryGuestSocket.sent[0],{type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:'lostwelcome1234',attempt:guestAttempt}));
  retryGuestSocket.message({type:'error',code:'handshake_pending'});
  check('A still-closing initial socket causes a bounded retry, not a terminal room-full error',()=>{assert.equal(pending.status,'reconnecting');assert.ok(pending.retryTimer);assert.equal(retryGuestSocket.readyState,3);assert.equal(pending.intent.attempt,guestAttempt);});
  pending._stopTimers();pending._dropSocket();
  const reloaded=clientAt('http://game.example');reloaded.join('lostwelcome1234');
  const reloadedSocket=TestSocket.sockets.at(-1);reloadedSocket.open();
  check('A page reload preserves the pending initial attempt',()=>assert.equal(reloadedSocket.sent[0].attempt,guestAttempt));
  let tokenStoredBeforeWelcomeCallback=false;
  reloaded.onWelcome=()=>{tokenStoredBeforeWelcomeCallback=memory.get('rts-room-session:lostwelcome1234')==='independent-resume-token';};
  reloadedSocket.message({type:'welcome',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:'lostwelcome1234',seat:1,token:'independent-resume-token'});
  check('Welcome stores a separate resume token before callbacks or heartbeat and retires the attempt',()=>{assert.ok(tokenStoredBeforeWelcomeCallback);assert.equal(memory.has('rts-room-attempt:join:lostwelcome1234'),false);assert.equal(reloaded.intent.token,'independent-resume-token');assert.equal(reloaded.intent.attempt,undefined);});
  const discarded=clientAt('http://game.example');discarded.join('discarded1234');discarded.leave();
  check('Leaving before welcome removes its pending private attempt',()=>assert.equal(memory.has('rts-room-attempt:join:discarded1234'),false));
  const confirmed=clientAt('http://game.example');confirmed.join('confirmed1234');
  const confirmedSocket=TestSocket.sockets.at(-1);confirmedSocket.open();confirmedSocket.message({type:'error',code:'attempt_confirmed'});
  check('An already-confirmed initial attempt is terminal and cannot create another connection',()=>{assert.equal(confirmed.status,'error');assert.equal(confirmed.retryTimer,null);assert.equal(memory.has('rts-room-attempt:join:confirmed1234'),false);});
  const unavailableStorage={getItem(){throw Error('disabled');},setItem(){throw Error('disabled');},removeItem(){throw Error('disabled');}};
  const transient=clientAt('http://game.example',{storage:unavailableStorage});transient.create();
  const transientAttempt=transient.intent.attempt;TestSocket.sockets.at(-1).open();transient.retry();TestSocket.sockets.at(-1).open();
  check('In-memory initial retries keep the same secret when browser storage is unavailable',()=>assert.equal(TestSocket.sockets.at(-1).sent[0].attempt,transientAttempt));
  let watchdog;const originalSetTimeout=globalThis.setTimeout;
  const timed=clientAt('http://game.example');
  try{
    globalThis.setTimeout=(callback,ms,...args)=>{if(ms===8000)watchdog=callback;return originalSetTimeout(callback,ms,...args);};
    timed.join('watchdog1234');
  }finally{globalThis.setTimeout=originalSetTimeout;}
  const timedSocket=TestSocket.sockets.at(-1);timedSocket.open();const oldMessage=timedSocket.onmessage,timedAttempt=timed.intent.attempt;
  watchdog();oldMessage({data:JSON.stringify({type:'welcome',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:'watchdog1234',seat:1,token:'late-token'})});
  check('Handshake watchdog invalidates late callbacks without accepting a stale welcome',()=>{assert.equal(timed.connected,false);assert.equal(timed.token,null);assert.equal(timed.intent.attempt,timedAttempt);assert.equal(timed.status,'reconnecting');});
  console.log(`Network client: ${checks.length}/${checks.length} passed`);
}finally{for(const client of clients)client.leave();}
