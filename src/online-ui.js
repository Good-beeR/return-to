import { JourneyChart, JOURNEY_KINDS } from './journey-art.js';
import { getActNode } from './act.js';
import { ExpeditionMap, EXPEDITION_START_ID, getExpeditionNodeState, paintExpeditionInspection } from './expedition-ui.js';
import { getRunNode } from './run.js';

const onlineEl=id=>document.getElementById(id);
const ONLINE_HERO_NAMES=['Атлас','Вектор'];
const onlineLoopbackHost=hostname=>hostname==='localhost'||hostname==='[::1]'||hostname==='::1'||/^127(?:\.\d{1,3}){3}$/.test(hostname);

export class OnlineUI{
  constructor({actOne=false}={}){
    this.actOne=actOne;
    this.seat=null;this.roomState=null;this.status='idle';this.playing=false;this.latency=null;this.invite='';
    this.onCreate=this.onJoin=this.onReady=this.onLeave=this.onRetry=null;
    this.mapInspected=EXPEDITION_START_ID;this.briefing=false;this.mapRefs={};
    for(const name of ['DetailKicker','DetailTitle','DetailDescription','DetailRisk','DetailReward','DetailState','DetailBadge','Plan'])this.mapRefs[name]=onlineEl('onlineMap'+name);
    if(actOne)onlineEl("onlineMapIntro").classList.add("j-lobby");
    this.map=actOne?new JourneyChart(onlineEl("onlineExpeditionMap"),id=>this.inspectMap(id)):new ExpeditionMap(onlineEl('onlineExpeditionMap'),{onInspect:id=>this.inspectMap(id)});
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
    const opening=!this.elements.lobby.classList.contains('show');
    if(opening)this.previousFocus=document.activeElement;
    this.elements.lobby.classList.add('show');this.elements.lobby.setAttribute('aria-hidden','false');
    this.render();
    if(opening)requestAnimationFrame(()=>{const target=this.roomState?onlineEl('onlineTitle'):this.elements.create;if(!target.disabled)target.focus();else onlineEl('onlineLeave').focus();});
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
    this.mapInspected=EXPEDITION_START_ID;this.briefing=false;
    this.localInvite=false;this.secondOpening=false;clearTimeout(this.secondTimer);onlineEl('onlineLocalTest').checked=false;
    this.elements.invite.value='';this.elements.status.textContent='';this.setError('');this.render();this.updateBadge();
  }
  inspectMap(nodeId){
    if(this.roomState?.phase!=='waiting'||!(this.actOne?getActNode(nodeId):getRunNode(nodeId)))return false;
    this.mapInspected=nodeId;this.renderMap();return true;
  }
  renderMap(){
    if(this.actOne){
      this.map.update(null,this.mapInspected);
      const n=getActNode(this.mapInspected),r=this.mapRefs;
      r.DetailKicker.textContent=JOURNEY_KINDS[n.kind]+' · '+n.n+'/12';
      r.DetailTitle.textContent=n.name;r.DetailDescription.textContent=n.description;
      r.DetailState.textContent=n.consequence;
      return;
    }
    this.map.update({mode:'intro',inspectedNodeId:this.mapInspected});
    const node=getRunNode(this.mapInspected);
    paintExpeditionInspection(this.mapRefs,node,{state:getExpeditionNodeState(node.id,{mode:'intro'}),intro:true});
  }
  render(){
    const hasRoom=!!this.roomState,players=this.roomState?.players??[];
    const briefing=hasRoom&&this.roomState.phase==='waiting';
    this.elements.lobby.classList.toggle('has-map',briefing);
    onlineEl('onlineMapIntro').hidden=!briefing;
    onlineEl('onlineTitle').textContent=briefing?'Путь домой':this.roomState?.phase==='paused'?'Связь с экипажем':'Игра по сети';
    if(briefing){
      this.renderMap();
      if(!this.briefing&&this.elements.lobby.classList.contains('show'))onlineEl('onlineTitle').focus({preventScroll:true});
    }
    this.briefing=briefing;
    const connected=this.status==='connected',busy=['connecting','reconnecting'].includes(this.status);
    const localTest=this.roomState?.localTest===true;
    onlineEl('onlineEntry').hidden=hasRoom||!this.available;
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
      el.querySelector('span').textContent=!player?.connected?'Ждём игрока':player.ready?'Готов к экспедиции':'Подключён';
    }
    let hint='Подтвердите готовность вдвоём — начнём у места крушения.';
    if(this.roomState?.phase==='paused')hint=!both?'Экспедиция на паузе. Ждём возвращения напарника.':!bothFocused?'Экспедиция на паузе. Оба игрока должны вернуться в окно игры.':'Экспедиция на паузе. Можно продолжать.';
    onlineEl('onlineRoomHint').textContent=hint;
    onlineEl('onlineRole').textContent=this.seat===null?'':`Вы — ${ONLINE_HERO_NAMES[this.seat]}`;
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
