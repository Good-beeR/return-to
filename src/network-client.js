import { NETWORK_PROTOCOL, GAMEPLAY_REVISION } from './network-protocol.js';
const NETWORK_RETRY_WINDOW=60_000;
const NETWORK_TOKEN_PREFIX='rts-room-session:';
const NETWORK_ATTEMPT_PREFIX='rts-room-attempt:';
const NETWORK_ATTEMPT_PATTERN=/^[a-f0-9]{64}$/;
const NETWORK_TERMINAL_ERRORS=new Set(['protocol_mismatch','content_mismatch','room_not_found','room_full','invalid_token','seat_occupied','already_joined','server_full','room_closed','room_expired','local_test_only','attempt_confirmed']);
const NETWORK_ERROR_TEXT={
  protocol_mismatch:'Версии игры различаются. Обновите страницу.',
  content_mismatch:'Игровые данные клиента и сервера различаются. Обновите страницу.',
  room_not_found:'Комната не найдена или уже закрыта. Попросите новую ссылку.',
  room_full:'В комнате уже два игрока.',
  invalid_token:'Не удалось вернуть ваше место. Откройте новую комнату.',
  seat_occupied:'Ваше место уже открыто в другой вкладке.',
  attempt_confirmed:'Это подключение уже подтверждено. Вернитесь в открытую вкладку или подключитесь с сохранённым местом.',
  already_joined:'Вы уже подключены к комнате.',
  not_joined:'Сначала подключитесь к комнате.',
  not_ready:'Для продолжения нужны оба подключённых игрока.',
  not_host:'Это действие доступно создателю комнаты.',
  expedition_stale:'Состояние экспедиции изменилось. Повторите выбор.',
  server_full:'Все комнаты заняты. Попробуйте позже.',
  room_closed:'Комната закрыта. Создайте новую экспедицию.',
  room_expired:'Время ожидания истекло. Создайте новую комнату.',
  local_test_only:'Проверка двух окон доступна только через localhost на этом компьютере.',
  rate_limit:'Слишком много запросов. Подключитесь снова через несколько секунд.',
  bad_message:'Не удалось обработать команду. Обновите страницу.'
};

// Transport owns no Simulation and never guesses game outcomes. A private
// resume token stays in this tab's sessionStorage and never enters an invite.
export class NetworkClient{
  constructor(options={}){
    this.WebSocketClass=options.WebSocketClass??globalThis.WebSocket;
    this.location=options.location??globalThis.location;
    this.crypto=options.crypto??globalThis.crypto;
    try{this.storage=options.storage??globalThis.sessionStorage;}catch{this.storage=null;}
    this.room=null;this.seat=null;this.token=null;this.roomState=null;this.controlEpoch=null;this.stageRevision=null;
    this.status='idle';this.connected=false;this.seq=0;
    this.socket=null;this.intent=null;this.attemptStorageKey=null;this.generation=0;
    this.retryCount=0;this.retryStarted=0;this.retryTimer=null;this.heartbeat=null;this.handshakeTimer=null;
    this.lastReceivedAt=0;this.manualClose=true;
    this.onWelcome=this.onRoom=this.onState=this.onStatus=this.onError=this.onPong=null;
  }
  create(options={}){
    const localTest=options.localTest===true,key=NETWORK_ATTEMPT_PREFIX+'create:'+Number(localTest),attempt=this._initialAttempt(key);
    if(!attempt)return false;
    this._begin({type:'create',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,localTest,attempt,...(options.actOne===true?{actOne:true}:{})},key);return true;
  }
  join(room,token){
    const code=String(room??'').trim();
    if(!/^[A-Za-z0-9_-]{6,80}$/.test(code)){this._error('room_not_found');return false;}
    const saved=token??this._loadToken(code);
    const key=saved?null:NETWORK_ATTEMPT_PREFIX+'join:'+code,attempt=saved?null:this._initialAttempt(key);
    if(!saved&&!attempt)return false;
    this._begin({type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:code,...(saved?{token:saved}:{attempt})},key);
    return true;
  }
  _initialAttempt(key){
    if(this.attemptStorageKey===key&&NETWORK_ATTEMPT_PATTERN.test(this.intent?.attempt??''))return this.intent.attempt;
    try{const saved=this.storage?.getItem(key);if(NETWORK_ATTEMPT_PATTERN.test(saved??''))return saved;}catch{}
    let attempt;
    try{attempt=Array.from(this.crypto.getRandomValues(new Uint8Array(32)),byte=>byte.toString(16).padStart(2,'0')).join('');}
    catch{this._error('client_unavailable','Не удалось подготовить защищённое подключение. Обновите браузер.');return null;}
    // Persist before opening the socket: welcome may be lost after the server
    // has already reserved a seat. In-memory retries also work without storage.
    try{this.storage?.setItem(key,attempt);}catch{}
    return attempt;
  }
  _clearAttempt(){
    if(this.attemptStorageKey){try{this.storage?.removeItem(this.attemptStorageKey);}catch{}}
    this.attemptStorageKey=null;
  }
  _begin(intent,attemptStorageKey=null){
    this._stopTimers();this._dropSocket();
    this.intent=intent;this.attemptStorageKey=attemptStorageKey;this.room=intent.room??null;this.seat=null;this.token=intent.token??null;this.roomState=null;this.controlEpoch=null;this.stageRevision=null;
    this.manualClose=false;this.connected=false;this.retryCount=0;this.retryStarted=0;
    this._connect(false);
  }
  _setStatus(status,message){this.status=status;this.onStatus?.(status,message);}
  _connect(reconnecting){
    if(!/^https?:$/.test(this.location?.protocol??'')){
      this.manualClose=true;this._error('server_required','Для игры по сети откройте игру через сервер. Автономный файл работает на одном компьютере.');return;
    }
    this._stopTimers();this._dropSocket();this.connected=false;this.stageRevision=null;this.stateHeader=null;
    const generation=this.generation;
    this._setStatus(reconnecting?'reconnecting':'connecting',reconnecting?'Восстанавливаем соединение…':'Подключаемся к серверу…');
    const url=new URL('/ws',this.location.href);url.protocol=url.protocol==='https:'?'wss:':'ws:';
    let socket;
    try{socket=new this.WebSocketClass(url.href);}catch{this._scheduleRetry();return;}
    this.socket=socket;
    this.handshakeTimer=setTimeout(()=>{if(generation===this.generation){this._dropSocket();this._scheduleRetry();}},8000);
    socket.onopen=()=>{
      if(generation!==this.generation)return;
      this.lastReceivedAt=Date.now();
      this._send(this.intent,true);
    };
    socket.onmessage=event=>{
      if(generation!==this.generation)return;
      this.lastReceivedAt=Date.now();
      let packet;try{packet=JSON.parse(event.data);}catch{return;}
      if(!packet||typeof packet.type!=='string')return;
      if(packet.type==='welcome'){
        if(packet.protocol!==NETWORK_PROTOCOL||![0,1].includes(packet.seat)||typeof packet.room!=='string'||typeof packet.token!=='string'){
          this._terminal('protocol_mismatch');return;
        }
        if(packet.gameplayRevision!==GAMEPLAY_REVISION){this._terminal('content_mismatch');return;}
        clearTimeout(this.handshakeTimer);this.handshakeTimer=null;
        this.room=packet.room;this.seat=packet.seat;this.token=packet.token;
        this.connected=true;this.retryCount=0;this.retryStarted=0;
        this.intent={type:'join',protocol:NETWORK_PROTOCOL,gameplayRevision:GAMEPLAY_REVISION,room:this.room,token:this.token};
        try{this.storage?.setItem(NETWORK_TOKEN_PREFIX+this.room,this.token);}catch{}
        this._clearAttempt();
        this._setStatus('connected','Связь установлена');
        this.onWelcome?.(packet);
        this._startHeartbeat();
      }else if(packet.type==='room'){
        if(Number.isSafeInteger(packet.controlEpoch)&&packet.controlEpoch<this.controlEpoch)return;
        if(Number.isSafeInteger(packet.controlEpoch))this.controlEpoch=packet.controlEpoch;
        this.roomState=packet;this.onRoom?.(packet);
      }else if(packet.type==='state'){
        if(Number.isSafeInteger(packet.controlEpoch)&&packet.controlEpoch<this.controlEpoch)return;
        if(packet.epoch===this.stateHeader?.epoch&&(packet.tick<this.stateHeader.tick||
          Number.isSafeInteger(packet.stateSeq)&&packet.stateSeq<this.stateHeader.stateSeq))return;
        this.stateHeader={epoch:packet.epoch,tick:packet.tick,stateSeq:packet.stateSeq??-1};
        if(Number.isSafeInteger(packet.controlEpoch))this.controlEpoch=packet.controlEpoch;
        // A room announcement can precede its scene snapshot. Keep the old
        // stage until this state is received; old input must not acquire a new
        // interaction meaning while the client still displays the old stage.
        this.stageRevision=packet.state?.operation?.revision??0;
        this.onState?.(packet);
      }else if(packet.type==='pong'){
        if(Number.isFinite(packet.sentAt)){const ms=Date.now()-packet.sentAt;if(ms>=0&&ms<30_000)this.onPong?.(ms);}
      }else if(packet.type==='error'){
        if(packet.code==='handshake_pending'&&!this.connected){this._stopTimers();this._dropSocket();this._scheduleRetry();}
        else if(NETWORK_TERMINAL_ERRORS.has(packet.code)||!this.connected)this._terminal(packet.code,packet.message);
        else this._error(packet.code,packet.message,false);
      }
    };
    socket.onerror=()=>{}; // close reports one consistent user-facing error
    socket.onclose=()=>{
      if(generation!==this.generation)return;
      this.connected=false;this._stopTimers();
      if(!this.manualClose)this._scheduleRetry();
    };
  }
  _startHeartbeat(){
    clearInterval(this.heartbeat);
    this._send({type:'ping',sentAt:Date.now()});
    this.heartbeat=setInterval(()=>{
      if(Date.now()-this.lastReceivedAt>7500){this.socket?.close();return;}
      this._send({type:'ping',sentAt:Date.now()});
    },1500);
  }
  _scheduleRetry(){
    if(this.manualClose||this.retryTimer)return;
    this.connected=false;
    if(!this.retryStarted)this.retryStarted=Date.now();
    if(Date.now()-this.retryStarted>=NETWORK_RETRY_WINDOW){
      this.manualClose=true;this._stopTimers();this._dropSocket();
      this._error('connection_lost','Не удалось восстановить связь. Проверьте соединение и нажмите «Подключиться снова».');return;
    }
    this._setStatus('reconnecting','Связь потеряна. Игра приостановлена; пробуем подключиться снова…');
    const delay=Math.min(5000,600*2**Math.min(this.retryCount++,4));
    this.retryTimer=setTimeout(()=>{this.retryTimer=null;this._connect(true);},delay);
  }
  _send(packet,beforeWelcome=false){
    if(!packet||(!this.connected&&!beforeWelcome)||this.socket?.readyState!==1)return false;
    // Never queue a growing stream of obsolete controls behind a slow socket.
    if(this.socket.bufferedAmount>64*1024){this.socket.close();return false;}
    try{this.socket.send(JSON.stringify(packet));return true;}catch{this.socket.close();return false;}
  }
  ready(){return this._send({type:'ready'});}
  sendInput(command){
    if(!this.connected||!Number.isSafeInteger(this.controlEpoch)||!Number.isSafeInteger(this.stageRevision))return false;
    return this._send({type:'input',seq:++this.seq,controlEpoch:this.controlEpoch,stageRevision:this.stageRevision,command});
  }
  expedition(command){
    if(!this.connected||!Number.isSafeInteger(this.controlEpoch))return false;
    return this._send({type:'expedition',controlEpoch:this.controlEpoch,command});
  }
  setPaused(paused){return this._send({type:'pause',paused:!!paused});}
  setPresence(foreground){return this._send({type:'presence',foreground:!!foreground});}
  restart(){return this._send({type:'restart'});}
  retry(){
    if(!this.intent)return false;
    this.manualClose=false;this.retryStarted=0;this.retryCount=0;this._connect(!!this.room);return true;
  }
  leave(){
    this.manualClose=true;this._send({type:'leave'});this._stopTimers();this._dropSocket();
    this._clearAttempt();
    if(this.room){try{this.storage?.removeItem(NETWORK_TOKEN_PREFIX+this.room);}catch{}}
    this.room=null;this.seat=null;this.token=null;this.roomState=null;this.controlEpoch=null;this.stageRevision=null;this.stateHeader=null;this.intent=null;this.connected=false;
    this._setStatus('closed','Вы вышли из комнаты');
  }
  _loadToken(room){try{return this.storage?.getItem(NETWORK_TOKEN_PREFIX+room)||null;}catch{return null;}}
  _error(code,message,changeStatus=true){
    const text=NETWORK_ERROR_TEXT[code]??message??'Не удалось подключиться к серверу.';
    if(changeStatus)this._setStatus('error',text);
    this.onError?.({code,message:text});
  }
  _terminal(code,message){
    this.manualClose=true;this.connected=false;this._stopTimers();this._dropSocket();
    if(['room_not_found','room_expired','room_closed','invalid_token','attempt_confirmed'].includes(code)){
      this._clearAttempt();
      if(this.room){try{this.storage?.removeItem(NETWORK_TOKEN_PREFIX+this.room);}catch{}}
    }
    this._error(code,message);
  }
  _dropSocket(){
    this.generation++;
    const old=this.socket;this.socket=null;
    if(old){old.onopen=old.onmessage=old.onclose=old.onerror=null;try{old.close();}catch{}}
  }
  _stopTimers(){
    clearTimeout(this.retryTimer);clearTimeout(this.handshakeTimer);clearInterval(this.heartbeat);
    this.retryTimer=this.handshakeTimer=this.heartbeat=null;
  }
}
