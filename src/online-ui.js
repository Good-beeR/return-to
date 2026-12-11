const onlineEl=id=>document.getElementById(id);
const ONLINE_HERO_NAMES=['Атлас','Вектор'];
const onlineLoopbackHost=hostname=>hostname==='localhost'||hostname==='[::1]'||hostname==='::1'||/^127(?:\.\d{1,3}){3}$/.test(hostname);

export class OnlineUI{
  constructor(){
    this.seat=null;this.roomState=null;this.status='idle';this.playing=false;this.latency=null;this.invite='';
    this.onCreate=this.onJoin=this.onReady=this.onLeave=this.onRetry=null;
    this.available=/^https?:$/.test(location.protocol);
    this.loopback=this.available&&onlineLoopbackHost(location.hostname);
    this.elements={lobby:onlineEl('onlineLobby'),status:onlineEl('onlineStatus'),error:onlineEl('onlineError'),create:onlineEl('onlineCreate'),join:onlineEl('onlineJoin'),roomInput:onlineEl('onlineRoomInput'),ready:onlineEl('onlineReady'),retry:onlineEl('onlineRetry'),invite:onlineEl('onlineInvite'),copy:onlineEl('onlineCopy'),badge:onlineEl('onlineBadge')};
    onlineEl('btnOnline').onclick=()=>this.open();
    this.elements.create.onclick=()=>{this.setError('');this.onCreate?.({localTest:this.loopback&&onlineEl('onlineLocalTest').checked});};
    this.elements.join.onclick=()=>this.joinFromInput();
    this.elements.roomInput.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();this.joinFromInput();}});
    this.elements.ready.onclick=()=>this.onReady?.();
    this.elements.retry.onclick=()=>{this.setError('');this.onRetry?.();};
    onlineEl('onlineLeave').onclick=()=>{if(this.onLeave)this.onLeave();else this.close();};
    this.elements.copy.onclick=()=>this.copyInvite();
    onlineEl('onlineOpenSecond').onclick=()=>this.openSecondWindow();
    this.elements.lobby.addEventListener('keydown',e=>{
      if(e.key==='Escape'){e.preventDefault();if(this.onLeave)this.onLeave();else this.close();}
      if(e.key==='Tab'){
        const nodes=[...this.elements.lobby.querySelectorAll('button:not([disabled]),input:not([disabled])')].filter(el=>el.offsetParent!==null);
        if(!nodes.length)return;
        const first=nodes[0],last=nodes[nodes.length-1];
        if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
        else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
      }
    });
    this.render();
  }
  open(){
    if(!this.elements.lobby.classList.contains('show'))this.previousFocus=document.activeElement;
    this.elements.lobby.classList.add('show');this.elements.lobby.setAttribute('aria-hidden','false');
    this.render();
    requestAnimationFrame(()=>{const target=this.roomState?this.elements.ready:this.elements.create;if(!target.disabled)target.focus();else onlineEl('onlineLeave').focus();});
  }
  close(){
    const wasOpen=this.elements.lobby.classList.contains('show');
    this.elements.lobby.classList.remove('show');this.elements.lobby.setAttribute('aria-hidden','true');
    if(wasOpen&&this.previousFocus?.isConnected&&this.previousFocus.offsetParent!==null)this.previousFocus.focus();
  }
  joinFromInput(){
    let room=this.elements.roomInput.value.trim();
    try{if(room.includes('://')||room.startsWith('?'))room=new URL(room,location.href).searchParams.get('room')??'';}catch{room='';}
    if(!/^[A-Za-z0-9_-]{6,80}$/.test(room)){this.setError('Вставьте ссылку приглашения или код комнаты.');return;}
    this.setError('');this.onJoin?.(room);
  }
  renderRoom(packet,seat=this.seat){this.roomState=packet;this.setRole(seat);this.render();}
  setStatus(status,message=''){
    this.status=status;
    this.elements.status.textContent=message;
    this.elements.status.dataset.state=status;
    if(status==='connected')this.setError('');
    this.render();
  }
  setError(message){this.elements.error.textContent=message;this.elements.error.hidden=!message;}
  setLatency(ms){this.latency=Number.isFinite(ms)?Math.round(ms):null;this.updateBadge();}
  setRole(seat){this.seat=seat===0||seat===1?seat:null;this.updateBadge();}
  setPlaying(playing){this.playing=!!playing;if(playing)this.close();this.updateBadge();}
  setInviteLink(url){
    this.invite=url||'';this.elements.invite.value=this.invite;
    let local=false;try{local=onlineLoopbackHost(new URL(url).hostname);}catch{}
    this.localInvite=local;
    this.render();
  }
  reset(){
    this.roomState=null;this.status='idle';this.seat=null;this.playing=false;this.latency=null;this.invite='';
    this.localInvite=false;this.secondOpening=false;clearTimeout(this.secondTimer);onlineEl('onlineLocalTest').checked=false;
    this.elements.invite.value='';this.elements.status.textContent='Создайте комнату или откройте приглашение напарника.';this.setError('');this.render();this.updateBadge();
  }
  render(){
    const hasRoom=!!this.roomState,players=this.roomState?.players??[];
    const connected=this.status==='connected',busy=['connecting','reconnecting'].includes(this.status);
    const localTest=this.roomState?.localTest===true;
    onlineEl('onlineEntry').hidden=hasRoom;
    onlineEl('onlineInRoom').hidden=!hasRoom;
    onlineEl('onlineServerNote').hidden=this.available;
    onlineEl('onlineLocalTestOption').hidden=!this.loopback;
    onlineEl('onlineLocalTest').disabled=busy;
    onlineEl('onlineTestMode').hidden=!localTest;
    const second=onlineEl('onlineOpenSecond');
    second.hidden=!(connected&&localTest&&this.loopback&&this.seat===0&&this.roomState?.phase==='waiting'&&players[1]?.occupied===false&&this.invite);
    second.disabled=!!this.secondOpening;
    onlineEl('onlineAddressHint').hidden=!this.localInvite||localTest;
    this.elements.create.disabled=!this.available||busy;
    this.elements.join.disabled=!this.available||busy;
    this.elements.roomInput.disabled=!this.available||busy;
    this.elements.retry.hidden=!this.available||!['error','reconnecting'].includes(this.status);
    this.elements.retry.disabled=busy;
    this.elements.copy.disabled=!this.invite;
    onlineEl('onlineInviteArea').hidden=!this.invite;
    const own=players[this.seat],both=players.length===2&&players.every(p=>p?.connected);
    const bothFocused=localTest||players.every(p=>p?.foreground!==false);
    this.elements.ready.disabled=!connected||!hasRoom||(this.roomState.phase==='paused'?!(both&&bothFocused):!!own?.ready);
    this.elements.ready.textContent=this.roomState?.phase==='paused'?'Продолжить вдвоём':own?.ready?'Вы готовы':'Я готов';
    for(let i=0;i<2;i++){
      const el=onlineEl('onlinePlayer'+i),player=players[i];
      el.classList.toggle('connected',!!player?.connected);el.classList.toggle('ready',!!player?.ready);el.classList.toggle('self',this.seat===i);
      el.querySelector('strong').textContent=ONLINE_HERO_NAMES[i]+(this.seat===i?' — вы':'');
      el.querySelector('span').textContent=!player?.connected?'Ждём игрока':player.ready?'Готов к операции':'Подключён';
    }
    let hint='Оба игрока нажимают «Я готов». Затем операция начинается.';
    if(this.roomState?.phase==='paused')hint=!both?'Операция на паузе. Ждём возвращения напарника.':!bothFocused?'Операция на паузе. Оба игрока должны вернуться в окно игры.':'Операция на паузе. Продолжите, когда оба будете готовы.';
    onlineEl('onlineRoomHint').textContent=hint;
    onlineEl('onlineRole').textContent=this.seat===null?'Два игрока · одна операция':`Вы — ${ONLINE_HERO_NAMES[this.seat]}`;
    this.updateBadge();
  }
  updateBadge(){
    const badge=this.elements.badge;
    badge.hidden=this.seat===null;
    const connection=this.status==='connected'?(this.latency===null?'связь установлена':`связь ${this.latency} мс`):this.status==='reconnecting'?'восстановление связи':'нет связи';
    badge.textContent=this.seat===null?'':`Вы — ${ONLINE_HERO_NAMES[this.seat]} · ${connection}${this.roomState?.localTest?' · два окна':''}`;
    badge.dataset.seat=String(this.seat??'');badge.dataset.state=this.status;
  }
  async copyInvite(){
    if(!this.invite)return;
    try{
      if(!navigator.clipboard?.writeText)throw new Error('clipboard unavailable');
      await navigator.clipboard.writeText(this.invite);
      this.elements.copy.textContent='Скопировано';
      clearTimeout(this.copyTimer);this.copyTimer=setTimeout(()=>{this.elements.copy.textContent='Копировать';},2000);
    }catch{
      this.elements.invite.focus();this.elements.invite.select();
      this.elements.status.textContent='Ссылка выделена — скопируйте её сочетанием Ctrl+C.';
    }
  }
  openSecondWindow(){
    if(onlineEl('onlineOpenSecond').hidden||this.secondOpening||!this.invite)return;
    // noopener starts an independent tab session instead of cloning the host's
    // resume token. It also makes the return value null even on successful open.
    try{window.open(this.invite,'_blank','noopener,popup,width=1100,height=760');}
    catch{}
    this.elements.status.textContent='Подтвердите готовность в обоих окнах. Если второе окно не появилось, скопируйте ссылку в другой браузер.';
    this.secondOpening=true;this.render();
    clearTimeout(this.secondTimer);this.secondTimer=setTimeout(()=>{this.secondOpening=false;this.render();},2000);
  }
}
