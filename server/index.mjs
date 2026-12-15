import { createServer as createHttpServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { WebSocketServer, WebSocket } from '../vendor/ws/wrapper.mjs';
import { CFG } from '../src/config.js';
import { Simulation } from '../src/simulation.js';
import { closePortal } from '../src/portal.js';
import { captureState } from '../src/net-state.js';
import { createNeutralControlCommand, normalizeControlCommand, filterControlCommand } from '../src/control-policy.js';
import { NETWORK_PROTOCOL, GAMEPLAY_REVISION } from '../src/network-protocol.js';
import { newRunSeed } from '../src/upgrades.js';

export const PROTOCOL_VERSION=NETWORK_PROTOCOL;
export const NETWORK_DEFAULTS=Object.freeze({
  port:3000,host:'0.0.0.0',snapshotTicks:3,inputTimeoutMs:350,stallPauseMs:1500,
  roomIdleMs:10*60_000,reconnectMs:60_000,handshakeMs:10_000,
  heartbeatMs:15_000,maxRooms:64,maxConnections:160,maxRoomsPerAddress:8,
  maxPayload:4096,maxBufferedAmount:256*1024,maxMessagesPerSecond:180,maxQueuedActions:8
});

const ROOT=fileURLToPath(new URL('../',import.meta.url));
const EMPTY=createNeutralControlCommand;
const clearEdges=command=>({...command,catchPressed:false,abilityPressed:false,interactPressed:false,supportPressed:false});
const stageRevision=sim=>sim.operation?.revision??0;
const operationStamp=sim=>sim.operation?{phase:sim.operation.phase,revision:sim.operation.revision}:null;
const token=bytes=>randomBytes(bytes).toString('base64url');
const idPattern=/^[A-Za-z0-9_-]{16,64}$/;
const attemptPattern=/^[a-f0-9]{64}$/;
const MIME={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.woff2':'font/woff2'};

const loopbackHost=value=>{
  try{
    const name=new URL(value.includes('://')?value:`http://${value}`).hostname.replace(/^\[|\]$/g,'').toLowerCase();
    return name==='localhost'||name==='::1'||/^127(?:\.\d{1,3}){3}$/.test(name);
  }catch{return false;}
};
const loopbackAddress=value=>value==='::1'||/^127(?:\.\d{1,3}){3}$/.test(value)||/^::ffff:127(?:\.\d{1,3}){3}$/i.test(value);
function expeditionCommand(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  if(!['select','ready','repair','equip','station','accept','clear','drive'].includes(value.action))return null;
  if(!Number.isSafeInteger(value.version)||value.version<1||!Number.isSafeInteger(value.choiceVersion)||value.choiceVersion<0)return null;
  const command={action:value.action,version:value.version,choiceVersion:value.choiceVersion};
  if(value.action==='select'){
    if(typeof value.nodeId!=='string'||value.nodeId.length<1||value.nodeId.length>80)return null;
    command.nodeId=value.nodeId;
  }else if(value.action==='ready'){
    if(value.ready!==undefined&&typeof value.ready!=='boolean')return null;
    command.ready=value.ready??true;
  }else if(value.action==='station'||value.action==='drive'){
    const key=value.action==='station'?'optionId':'upgradeId';
    if(typeof value[key]!=='string'||value[key].length<1||value[key].length>100)return null;
    command[key]=value[key];
  }else if(value.action==='equip'){
    if(typeof value.offerId!=='string'||value.offerId.length<1||value.offerId.length>100||typeof value.upgradeId!=='string'||value.upgradeId.length<1||value.upgradeId.length>80)return null;
    command.offerId=value.offerId;command.upgradeId=value.upgradeId;
  }else if(value.action==='repair'){
    if(!['team','core','atlas','vector'].includes(value.target))return null;
    command.target=value.target;
  }
  return command;
}

function publicPath(raw){
  const pathname=decodeURIComponent(raw.split('?')[0]);
  if(pathname.includes('\\')||pathname.includes('\0')||pathname.split('/').some(part=>part==='.'||part==='..'))return null;
  if(pathname==='/'||pathname==='/index.html')return 'index.html';
  if(['/styles.css','/src/navigator.css','/src/shell.css','/src/journey.css','/preview.html'].includes(pathname))return pathname.slice(1);
  if(/^\/src\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.js$/.test(pathname))return pathname.slice(1);
  if(pathname==='/vendor/three.module.min.js')return pathname.slice(1);
  if(/^\/vendor\/fonts\/[A-Za-z0-9_-]+\.woff2$/.test(pathname))return pathname.slice(1);
  return null;
}

export function createServer(options={}){
  const config={...NETWORK_DEFAULTS,...options};
  const now=options.now??(()=>performance.now());
  const root=path.resolve(options.root??ROOT);
  const rooms=new Map(),connections=new Set();
  let interval=null,heartbeat=null,lastNow=now(),accumulator=0,closing=false;
  const publicOrigin=options.publicOrigin??process.env.PUBLIC_ORIGIN??null;

  function send(socket,message){
    if(!socket||socket.pendingClose||socket.readyState!==WebSocket.OPEN)return false;
    const body=JSON.stringify(message);
    if(socket.bufferedAmount+Buffer.byteLength(body)>config.maxBufferedAmount){closeSocket(socket,4003,'Slow connection');return false;}
    socket.send(body);return true;
  }
  function closeSocket(socket,code,reason){
    if(socket.pendingClose)return;
    socket.pendingClose=true;
    // WebSocket preserves message order, including a queued terminal message
    // followed by its close frame. No application transport queue is needed.
    if(socket.readyState===WebSocket.OPEN)socket.close(code,reason);
  }
  const error=(socket,code,message)=>send(socket,{type:'error',code,message});
  function broadcast(room,message){for(const player of room.players)if(player?.socket)send(player.socket,message);}
  function roomMessage(room){
    return {type:'room',room:room.id,phase:room.phase,hostSeat:0,pauseReason:room.pauseReason,epoch:room.epoch,controlEpoch:room.controlEpoch,controlReset:room.controlReset,localTest:room.localTest,
      players:room.players.map(player=>({connected:!!player?.socket,ready:!!player?.ready,occupied:!!player,foreground:!!player?.foreground}))};
  }
  function announce(room){broadcast(room,roomMessage(room));}
  function snapshot(room,socket=null){
    room.events.push(...room.sim.events.splice(0));
    const events=socket?[]:room.events.splice(0);
    const message={type:'state',tick:room.tick,stateSeq:++room.stateSeq,epoch:room.epoch,controlEpoch:room.controlEpoch,controlReset:room.controlReset,phase:room.phase,localTest:room.localTest,state:captureState(room.sim),events};
    if(socket)send(socket,message);else{room.lastSnapshotTick=room.tick;broadcast(room,message);}
  }
  function clearControls(room,preserveContinuous=false){
    room.controlEpoch++;room.controlReset=preserveContinuous?'world':'all';
    for(let i=0;i<2;i++){
      const player=room.players[i];
      if(player){
        player.command=preserveContinuous?clearEdges(player.command):EMPTY();
        player.actions=[];player.worldPressed=false;player.inputSeq=-1;player.lastInputAt=now();player.neutralTicks=preserveContinuous?0:1;
      }
      if(preserveContinuous)continue;
      const hero=room.sim.heroes[i];
      hero.actionHeld=false;hero.pendingRelease=false;
      if(hero.ability)hero.ability.pressed=false;
      closePortal(hero,true);
    }
    room.neutralTicks=preserveContinuous?0:1;
  }
  function simulationBoundary(room,previousPhase,previousVersion,previousOperation){
    const sameWorld=room.sim.phase===previousPhase&&room.sim.roomVersion===previousVersion;
    if(sameWorld&&stageRevision(room.sim)===(previousOperation?.revision??0))return false;
    // Cargo becoming ready does not interrupt the live fight. Keep movement
    // and a held portal, while rejecting old world actions from the old stage.
    const liveBoundary=sameWorld&&previousPhase==='combat'&&previousOperation?.phase==='working'&&room.sim.operation?.phase==='boarding';
    clearControls(room,liveBoundary);
    return true;
  }
  function bothConnected(room){return room.players.every(player=>!!player?.socket);}
  function setPaused(room,reason){
    room.phase=room.started?'paused':'waiting';room.pauseReason=reason;
    // Pending boarding/route consent is cancelled. An already accepted physical
    // departure remains frozen at its authoritative pose until explicit resume.
    room.sim.cancelDeparture();
    clearControls(room);announce(room);snapshot(room);
  }
  function removeRoom(room,code='room_closed',message='Комната закрыта.'){
    if(!rooms.delete(room.id))return;
    for(const player of room.players){
      if(player?.socket){
        const socket=player.socket;socket.session=null;player.socket=null;
        error(socket,code,message);closeSocket(socket,4000,code);
      }
    }
  }
  function detach(socket,explicit=false){
    const session=socket.session;if(!session)return;
    socket.session=null;
    const room=rooms.get(session.room),player=room?.players[session.seat];
    if(!room||player?.socket!==socket)return;
    player.socket=null;player.ready=false;player.command=EMPTY();player.actions=[];player.worldPressed=false;
    room.lastActiveAt=now();
    if(explicit&&session.seat===0){removeRoom(room);return;}
    if(explicit){room.players[session.seat]=null;room.disconnectedAt=null;setPaused(room,'guest_left');}
    else{room.disconnectedAt??=now();setPaused(room,'disconnected');}
  }
  function attach(socket,room,seat,player){
    player.socket=socket;player.command=EMPTY();player.actions=[];player.worldPressed=false;player.inputSeq=-1;player.lastInputAt=now();player.foreground=true;player.neutralTicks=0;
    socket.session={room:room.id,seat};room.lastActiveAt=now();
    if(room.players.every(p=>!p||p.socket))room.disconnectedAt=null;
    send(socket,{type:'welcome',protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION,room:room.id,seat,token:player.token,epoch:room.epoch,controlEpoch:room.controlEpoch,controlReset:room.controlReset,localTest:room.localTest});
    announce(room);snapshot(room,socket);
  }
  function newPlayer(attempt=null){return {token:token(32),attempt,confirmed:!attempt,socket:null,ready:false,foreground:true,command:EMPTY(),actions:[],worldPressed:false,inputSeq:-1,lastInputAt:0,neutralTicks:0};}
  function recoverAttempt(socket,room,seat){
    const player=room.players[seat];
    // Keep the key after confirmation to reject a duplicate create instead of
    // allocating a second room. It can never reclaim a confirmed or live seat.
    if(player.confirmed){error(socket,'attempt_confirmed','Первое подключение уже подтверждено. Используйте сохранённое место.');return;}
    if(player.socket){error(socket,'handshake_pending','Ожидаем закрытия предыдущего подключения.');return;}
    room.phase=room.started?'paused':'waiting';room.pauseReason=room.started?'disconnected':'waiting';player.ready=false;
    room.sim.cancelDeparture();
    clearControls(room);attach(socket,room,seat,player);
  }
  function handle(socket,message){
    if(!message||typeof message!=='object'||Array.isArray(message)||typeof message.type!=='string'){
      error(socket,'bad_message','Неверный формат сообщения.');return;
    }
    if(message.type==='ping'){
      if(typeof message.sentAt==='number'&&Number.isFinite(message.sentAt)){
        const session=socket.session,player=session&&rooms.get(session.room)?.players[session.seat];
        // The client sends its first application heartbeat only after storing
        // welcome's resume token. Confirmation never changes expedition readiness.
        if(player?.socket===socket)player.confirmed=true;
        send(socket,{type:'pong',sentAt:message.sentAt});
      }
      return;
    }
    if(message.type==='create'||message.type==='join'){
      if(socket.session){error(socket,'already_joined','Вы уже подключены к комнате.');return;}
      if(message.protocol!==PROTOCOL_VERSION){error(socket,'protocol_mismatch','Версии игры не совпадают. Обновите страницу.');return;}
      if(message.gameplayRevision!==GAMEPLAY_REVISION){error(socket,'content_mismatch','Игровые данные клиента и сервера различаются. Обновите страницу.');return;}
      if(message.attempt!==undefined&&(typeof message.attempt!=='string'||!attemptPattern.test(message.attempt))){error(socket,'bad_message','Неверный ключ попытки подключения.');return;}
      if(message.type==='create'){
        if(message.localTest!==undefined&&typeof message.localTest!=='boolean'){error(socket,'bad_message','Неверный режим комнаты.');return;}
        if(message.localTest&&!socket.localEligible){error(socket,'local_test_only','Проверка двух окон доступна только через localhost на этом компьютере.');return;}
        if(message.attempt){
          const previous=[...rooms.values()].find(room=>room.players[0]?.attempt===message.attempt);
          if(previous){
            if(previous.localTest!==(message.localTest===true)){error(socket,'bad_message','Режим повторной попытки не совпадает.');return;}
            recoverAttempt(socket,previous,0);return;
          }
        }
        const own=[...rooms.values()].filter(room=>room.address===socket.address).length;
        if(rooms.size>=config.maxRooms||own>=config.maxRoomsPerAddress){error(socket,'server_full','На сервере нет свободных комнат. Попробуйте позже.');return;}
        let id;do{id=token(12);}while(rooms.has(id));
        const sim=new Simulation(options.seed??newRunSeed(),{tutorial:true,operations:options.operations??true,actOne:message.actOne===true});
        const room={id,address:socket.address,sim,players:[newPlayer(message.attempt),null],phase:'waiting',pauseReason:'waiting',localTest:message.localTest===true,
          started:false,tick:0,stateSeq:0,epoch:1,controlEpoch:0,controlReset:'all',lastSnapshotTick:-1,events:sim.events.splice(0),createdAt:now(),lastActiveAt:now(),disconnectedAt:null,neutralTicks:1};
        rooms.set(id,room);attach(socket,room,0,room.players[0]);return;
      }
      if(typeof message.room!=='string'||!idPattern.test(message.room)){error(socket,'room_not_found','Комната не найдена. Проверьте ссылку.');return;}
      const room=rooms.get(message.room);
      if(!room){error(socket,'room_not_found','Комната закрыта или ссылка устарела.');return;}
      if(room.localTest&&!socket.localEligible){error(socket,'local_test_only','Эта комната предназначена для проверки двух окон через localhost.');return;}
      if(message.token!==undefined&&message.token!==null){
        if(typeof message.token!=='string'||!idPattern.test(message.token)){error(socket,'invalid_token','Не удалось восстановить место в комнате.');return;}
        const seat=room.players.findIndex(player=>player?.token===message.token);
        if(seat<0){error(socket,'invalid_token','Не удалось восстановить место в комнате.');return;}
        if(room.players[seat].socket){error(socket,'seat_occupied','Это место уже открыто в другой вкладке.');return;}
        // A recovered connection never silently resumes a running encounter.
        room.phase=room.started?'paused':'waiting';room.pauseReason=room.started?'disconnected':'waiting';
        room.players[seat].confirmed=true;room.players[seat].ready=room.started;
        room.sim.cancelDeparture();
        clearControls(room);attach(socket,room,seat,room.players[seat]);return;
      }
      if(message.attempt&&room.players[1]?.attempt===message.attempt){recoverAttempt(socket,room,1);return;}
      if(room.players[1]){error(socket,'room_full','В комнате уже два игрока.');return;}
      room.players[1]=newPlayer(message.attempt);attach(socket,room,1,room.players[1]);return;
    }
    const session=socket.session,room=session&&rooms.get(session.room),player=room?.players[session.seat];
    if(!room||player?.socket!==socket){error(socket,'not_joined','Сначала создайте комнату или подключитесь по ссылке.');return;}
    room.lastActiveAt=now();
    switch(message.type){
      case 'ready':{
        if(room.started){error(socket,'bad_message','Для продолжения используйте снятие паузы.');return;}
        player.confirmed=true;player.ready=true;
        if(bothConnected(room)&&room.players.every(p=>p.ready)){
          room.started=true;room.phase='playing';room.pauseReason=null;clearControls(room);
          if(!room.localTest&&room.players.some(p=>!p.foreground)){room.phase='paused';room.pauseReason='focus_lost';}
        }
        announce(room);snapshot(room);break;
      }
      case 'input':{
        // Packets may arrive after a pause/restart. A connection sequence alone
        // cannot distinguish an old press from a command for the new operation.
        if(message.controlEpoch!==room.controlEpoch||message.stageRevision!==stageRevision(room.sim))return;
        if(!Number.isSafeInteger(message.seq)||message.seq<0){error(socket,'bad_message','Неверный номер команды.');return;}
        const normalized=normalizeControlCommand(message.command);
        if(!normalized){error(socket,'bad_message','Неверная команда управления.');return;}
        player.confirmed=true;
        if(message.seq<=player.inputSeq)return;
        player.inputSeq=message.seq;
        if(room.phase!=='playing'||!player.foreground)return;
        player.lastInputAt=now();
        const command=filterControlCommand(normalized,room.sim.getControlPolicy());
        const worldPressed=command.interactPressed||command.supportPressed||command.abilityPressed;
        // Retain a release between queued world actions. Otherwise two taps
        // arriving in one transport batch would become adjacent pressed ticks
        // and the simulation's neutral rearm latch would discard the second.
        if(command.catchPressed||worldPressed||player.worldPressed&&!worldPressed){
          if(player.actions.length>=config.maxQueuedActions){error(socket,'rate_limit','Слишком много необработанных нажатий.');closeSocket(socket,4002,'Action queue full');return;}
          player.actions.push({...command,aim:command.aim?{...command.aim}:null});
        }
        player.worldPressed=worldPressed;
        player.command=clearEdges(command);break;
      }
      case 'expedition':{
        if(message.controlEpoch!==room.controlEpoch){
          error(socket,'expedition_stale','Состояние экспедиции изменилось. Повторите выбор.');snapshot(room,socket);return;
        }
        const command=expeditionCommand(message.command);
        if(!command){error(socket,'bad_message','Неверная команда экспедиции.');return;}
        if(!room.started||room.phase!=='playing'||!bothConnected(room)||!room.localTest&&room.players.some(p=>!p.foreground)){
          error(socket,'not_ready','Для продолжения нужны оба подключённых игрока без общей паузы.');return;
        }
        player.confirmed=true;player.lastInputAt=now();
        const previousPhase=room.sim.phase,previousVersion=room.sim.roomVersion,previousOperation=operationStamp(room.sim);
        // Ownership comes from the authenticated socket, never from a command.
        const result=room.sim.runCommand(session.seat,command);
        if(!result.ok){error(socket,result.code||'bad_message',result.message||'Не удалось выполнить команду экспедиции.');snapshot(room,socket);return;}
        if(simulationBoundary(room,previousPhase,previousVersion,previousOperation))announce(room);
        room.events.push(...room.sim.events.splice(0));
        snapshot(room);break;
      }
      case 'presence':{
        if(typeof message.foreground!=='boolean'){error(socket,'bad_message','Неверное состояние окна.');return;}
        player.confirmed=true;
        if(player.foreground===message.foreground)break;
        player.foreground=message.foreground;player.command=EMPTY();player.actions=[];player.worldPressed=false;player.lastInputAt=now();player.neutralTicks=1;
        const hero=room.sim.heroes[session.seat];hero.actionHeld=false;hero.pendingRelease=false;closePortal(hero,true);
        if(hero.ability)hero.ability.pressed=false;
        // Per-seat neutralization preserves the other player's uninterrupted
        // controls. Ordered input/presence messages do not need a global epoch.
        if(!message.foreground&&!room.localTest&&room.started)setPaused(room,'focus_lost');
        else{announce(room);snapshot(room);}
        break;
      }
      case 'pause':{
        if(typeof message.paused!=='boolean'){error(socket,'bad_message','Неверная команда паузы.');return;}
        player.confirmed=true;
        if(!room.started){error(socket,'not_ready','Дождитесь готовности обоих игроков.');return;}
        if(message.paused){setPaused(room,'manual');break;}
        if(!bothConnected(room)){error(socket,'not_ready','Дождитесь подключения напарника.');break;}
        if(!room.localTest&&room.players.some(p=>!p.foreground)){error(socket,'not_ready','Оба игрока должны вернуться в окно игры.');break;}
        clearControls(room);room.phase='playing';room.pauseReason=null;
        for(const p of room.players)p.ready=true;
        announce(room);snapshot(room);break;
      }
      case 'restart':{
        if(session.seat!==0){error(socket,'not_host','Перезапустить экспедицию может создатель комнаты.');return;}
        if(!room.started){error(socket,'not_ready','Сначала подтвердите готовность обоих игроков.');return;}
        if(!bothConnected(room)){error(socket,'not_ready','Для перезапуска нужны два подключённых игрока.');return;}
        if(!room.localTest&&room.players.some(p=>!p.foreground)){error(socket,'not_ready','Оба игрока должны вернуться в окно игры.');return;}
        room.sim.seed=options.seed??newRunSeed();room.sim.reset();room.tick=0;room.stateSeq=0;room.epoch++;room.events=room.sim.events.splice(0);
        room.started=true;room.phase='playing';room.pauseReason=null;
        for(const p of room.players)p.ready=true;
        clearControls(room);announce(room);snapshot(room);break;
      }
      case 'leave':detach(socket,true);send(socket,{type:'left'});break;
      default:error(socket,'bad_message','Неизвестная команда.');
    }
  }

  const httpServer=createHttpServer({requestTimeout:15_000,headersTimeout:10_000,maxHeaderSize:8192},async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');
    if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD'});res.end();return;}
    try{
      if(req.url?.split('?')[0]==='/health'){
        const body=JSON.stringify({ok:true,protocol:PROTOCOL_VERSION,gameplayRevision:GAMEPLAY_REVISION,rooms:rooms.size});
        res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(req.method==='HEAD'?undefined:body);return;
      }
      const relative=publicPath(req.url||'/');
      if(!relative){res.writeHead(404);res.end('Not found');return;}
      const target=await realpath(path.join(root,relative)),rel=path.relative(root,target);
      if(rel.startsWith('..')||path.isAbsolute(rel))throw new Error('Outside public root');
      const body=await readFile(target);
      res.writeHead(200,{'Content-Type':MIME[path.extname(target)]||'application/octet-stream','Cache-Control':'no-store','Content-Length':body.byteLength});
      res.end(req.method==='HEAD'?undefined:body);
    }catch{res.writeHead(404);res.end('Not found');}
  });
  httpServer.maxHeadersCount=40;
  const wss=new WebSocketServer({noServer:true,maxPayload:config.maxPayload,perMessageDeflate:false});
  httpServer.on('upgrade',(req,socket,head)=>{
    const reject=(status,reason)=>{socket.end(`HTTP/1.1 ${status} ${reason}\r\nConnection: close\r\n\r\n`);};
    if(closing||connections.size>=config.maxConnections){reject(503,'Service Unavailable');return;}
    if(req.url!=='/ws'){reject(404,'Not Found');return;}
    const origin=req.headers.origin;
    if(origin){
      try{
        const parsed=new URL(origin);
        if(!['http:','https:'].includes(parsed.protocol)||
          (publicOrigin?parsed.origin!==new URL(publicOrigin).origin:parsed.host!==req.headers.host)){
          reject(403,'Forbidden');return;
        }
      }catch{reject(403,'Forbidden');return;}
    }
    socket.on('error',()=>{});
    wss.handleUpgrade(req,socket,head,ws=>wss.emit('connection',ws,req));
  });
  wss.on('connection',(socket,req)=>{
    socket.address=req.socket.remoteAddress||'unknown';socket.session=null;socket.isAlive=true;
    socket.localEligible=loopbackAddress(socket.address)&&loopbackHost(req.headers.host||'')&&(!publicOrigin||loopbackHost(publicOrigin));
    socket.connectedAt=now();socket.rateStart=now();socket.rateCount=0;socket.badFrames=0;
    connections.add(socket);
    socket.on('error',()=>{});
    socket.on('pong',()=>{socket.isAlive=true;});
    socket.on('close',()=>{connections.delete(socket);detach(socket);});
    socket.on('message',(data,isBinary)=>{
      if(socket.pendingClose)return;
      if(now()-socket.rateStart>=1000){socket.rateStart=now();socket.rateCount=0;}
      if(++socket.rateCount>config.maxMessagesPerSecond){error(socket,'rate_limit','Слишком много сообщений.');closeSocket(socket,4002,'Rate limit');return;}
      if(isBinary){error(socket,'bad_message','Ожидается JSON.');closeSocket(socket,1003,'JSON only');return;}
      let message;
      try{message=JSON.parse(data.toString());}
      catch{error(socket,'bad_message','Неверный JSON.');if(++socket.badFrames>=3)closeSocket(socket,1007,'Invalid JSON');return;}
      handle(socket,message);
    });
  });

  function step(count=1){
    for(let n=0;n<count;n++)for(const room of rooms.values()){
      if(room.phase!=='playing'||!bothConnected(room))continue;
      const current=now(),neutral=room.neutralTicks>0,policy=room.sim.getControlPolicy();
      if(room.players.some(player=>!(room.localTest&&!player.foreground)&&current-player.lastInputAt>config.stallPauseMs)){
        setPaused(room,'connection_stalled');continue;
      }
      const commands=room.players.map(player=>{
        if(neutral){player.neutralTicks=0;return EMPTY();}
        if(!player.foreground)return EMPTY();
        if(player.neutralTicks>0){player.neutralTicks--;return EMPTY();}
        if(current-player.lastInputAt>config.inputTimeoutMs){player.command=EMPTY();player.actions=[];player.worldPressed=false;}
        // An edge and its aim/movement are one atomic command. Later packets
        // may replace the held state, never the meaning of an earlier press.
        return filterControlCommand(player.actions.shift()??clearEdges(player.command),policy);
      });
      if(neutral)room.neutralTicks--;
      const finished=['victory','defeat'].includes(room.sim.phase)&&room.sim.endDelay<=0;
      const previousPhase=room.sim.phase,previousVersion=room.sim.roomVersion,previousOperation=operationStamp(room.sim);
      if(!finished){room.sim.step(CFG.dt,commands);room.tick++;room.events.push(...room.sim.events.splice(0));}
      const boundary=simulationBoundary(room,previousPhase,previousVersion,previousOperation);
      if(boundary)announce(room);
      if(boundary||room.tick!==room.lastSnapshotTick&&(room.tick%config.snapshotTicks===0||finished))snapshot(room);
    }
  }
  function sweep(){
    const current=now();
    for(const room of rooms.values()){
      if(room.disconnectedAt!==null&&current-room.disconnectedAt>=config.reconnectMs)
        removeRoom(room,'room_expired','Напарник не вернулся. Создайте новую комнату.');
      else if(current-room.lastActiveAt>=config.roomIdleMs)
        removeRoom(room,'room_expired','Время ожидания комнаты истекло.');
    }
    for(const socket of connections)if(!socket.session&&current-socket.connectedAt>config.handshakeMs)socket.close(4001,'Join timeout');
  }
  function tick(){
    const current=now(),elapsed=Math.max(0,Math.min(CFG.maxFrameDt,(current-lastNow)/1000));lastNow=current;
    accumulator+=elapsed;let count=0;
    while(accumulator>=CFG.dt&&count<CFG.maxCatchup){step();accumulator-=CFG.dt;count++;}
    if(count===CFG.maxCatchup)accumulator=0;
    sweep();
  }
  function startTimers(){
    if(options.autoTick===false)return;
    lastNow=now();interval=setInterval(tick,1000/60);interval.unref?.();
    heartbeat=setInterval(()=>{
      for(const socket of connections){
        if(!socket.isAlive){socket.terminate();continue;}
        socket.isAlive=false;socket.ping();
      }
    },config.heartbeatMs);heartbeat.unref?.();
  }
  async function listen(port=options.port??process.env.PORT??NETWORK_DEFAULTS.port,host=options.host??process.env.HOST??NETWORK_DEFAULTS.host){
    await new Promise((resolve,reject)=>{
      httpServer.once('error',reject);httpServer.listen(Number(port),host,()=>{httpServer.off('error',reject);resolve();});
    });
    startTimers();return httpServer.address();
  }
  async function close(){
    closing=true;clearInterval(interval);clearInterval(heartbeat);
    for(const socket of connections)socket.terminate();
    rooms.clear();
    await Promise.all([
      new Promise(resolve=>wss.close(()=>resolve())),
      new Promise(resolve=>httpServer.close(()=>resolve()))
    ]);
  }
  return {httpServer,wss,rooms,connections,listen,close,step,sweep,config};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const server=createServer();
  server.listen().then(async address=>{
    const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
    console.log(`RETURN TO SENDER ${version} — http://localhost:${address.port}`);
    console.log(`Онлайн: два игрока, комнаты по ссылке. Слушаю ${address.address}:${address.port}.`);
    if(['0.0.0.0','::'].includes(address.address)){
      for(const entries of Object.values(networkInterfaces()))for(const network of entries||[])
        if(network.family==='IPv4'&&!network.internal)console.log(`Локальная сеть: http://${network.address}:${address.port}`);
    }
    console.log('Для подключения через интернет используйте публичный HTTPS-домен с WebSocket-прокси.');
    if(process.argv.includes('--open')){
      try{const {openLocalBrowser}=await import('./open-browser.mjs');await openLocalBrowser(address.port);}
      catch{console.log(`Браузер не открылся автоматически. Откройте http://localhost:${address.port}`);}
    }
  }).catch(err=>{console.error(err.message);process.exitCode=1;});
  for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close().finally(()=>process.exit(0)));
}
