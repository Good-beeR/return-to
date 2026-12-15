import { NetworkClient } from './network-client.js';
import { OnlineUI } from './online-ui.js';
import { applyState } from './net-state.js';
import { $ } from './ui.js';
import { clamp } from './math.js';
import { createNeutralControlCommand, normalizeControlCommand, filterControlCommand } from './control-policy.js';

// On separate computers both keyboard layouts operate only the assigned seat.
// This does not change the local two-player Input mapping.
export function onlineCommand(commands){
  const [a={},b={}]=commands;
  const abilityContext=[a,b].find(command=>command.abilityPressed&&command.abilityMovement);
  return normalizeControlCommand({mx:abilityContext?abilityContext.abilityMovement.mx:clamp((a.mx||0)+(b.mx||0),-1,1),
    mz:abilityContext?abilityContext.abilityMovement.mz:clamp((a.mz||0)+(b.mz||0),-1,1),
    turn:clamp((a.turn||0)+(b.turn||0),-1,1),aim:a.aim||b.aim||null,
    catch:!!(a.catch||b.catch),catchPressed:!!(a.catchPressed||b.catchPressed),
    abilityPressed:!!(a.abilityPressed||b.abilityPressed),
    interactPressed:!!(a.interactPressed||b.interactPressed),supportPressed:!!(a.supportPressed||b.supportPressed)})??createNeutralControlCommand();
}

const policyFor=sim=>sim.getControlPolicy?.()??{move:sim.phase==='combat',aim:sim.phase==='combat',combat:sim.phase==='combat',interact:false,support:false};
const inputEnabled=sim=>Object.values(policyFor(sim)).some(Boolean);
const hasEdge=command=>command.catchPressed||command.abilityPressed||command.interactPressed||command.supportPressed;

export class OnlineGame{
  constructor(game){
    this.game=game;this.client=new NetworkClient();this.panel=new OnlineUI({actOne:game.sim.actOne});
    this.active=false;this.started=false;this.epoch=null;this.lastTick=-1;this.lastStateSeq=-1;
    this.receivedAt=0;this.snapshotStep=.05;this.sendT=0;this.clearPending();
    this.roomState=null;this.helpPaused=false;this.pendingPause=false;this.controlEpoch=null;
    this.foreground=!document.hidden&&document.hasFocus();this.localTest=false;this.inputTimer=null;
    this.pauseCopy={title:document.querySelector('#pause h2')?.textContent,
      sub:document.querySelector('#pause .pause-sub')?.textContent};
    this.panel.onCreate=options=>this.create(options);
    this.panel.onJoin=room=>this.join(room);
    this.panel.onReady=()=>{this.unlockAudio();if(this.roomState?.phase==='paused')this.resume();else this.client.ready();};
    this.panel.onLeave=()=>this.leave();
    this.panel.onRetry=()=>this.client.retry();
    this.client.onWelcome=packet=>this.welcome(packet);
    this.client.onRoom=packet=>this.receiveRoom(packet);
    this.client.onState=packet=>this.receiveState(packet);
    this.client.onStatus=(status,message)=>this.status(status,message);
    this.client.onError=error=>this.error(error);
    this.client.onPong=ms=>this.panel.setLatency(ms);
  }
  unlockAudio(){this.game.audio.init();this.game.audio.resume();}
  clearPending(worldOnly=false){
    this.pendingActions=worldOnly?(this.pendingActions||[]).map(command=>({...command,interactPressed:false,supportPressed:false})).filter(hasEdge):[];
    this.worldPressed=false;
    this.pendingPress=this.pendingActions.some(command=>command.catchPressed);
    this.pendingAbility=this.pendingActions.some(command=>command.abilityPressed);
    this.pendingInteract=this.pendingActions.some(command=>command.interactPressed);
    this.pendingSupport=this.pendingActions.some(command=>command.supportPressed);
  }
  prepare(){
    this.stopInputPump();
    this.active=true;this.started=false;this.epoch=null;this.lastTick=-1;this.lastStateSeq=-1;this.roomState=null;
    this.sendT=0;this.clearPending();this.helpPaused=false;this.pendingPause=false;this.controlEpoch=null;
    this.panel.reset();
    this.foreground=!document.hidden&&document.hasFocus();this.localTest=false;
    const {game}=this;game.input.clear();game.input.active=false;game.hideArt();
    game.phase='menu';game.acc=0;game.endShown=false;game.restartT=0;
    for(const id of ['menu','pause','end'])$(id).classList.remove('show');
    $('hud').style.display='none';this.panel.open();
  }
  create(options={}){this.unlockAudio();this.prepare();this.localTest=options.localTest===true;this.client.create({...options,actOne:this.game.sim.actOne});}
  join(room){this.prepare();this.client.join(room);}
  welcome(packet){
    if(!this.active)return;
    this.game.input.clear();this.game.ui.setOnlineSeat(packet.seat);this.panel.setRole(packet.seat);
    this.localTest=packet.localTest===true;
    this.foreground=!document.hidden&&document.hasFocus();this.client.setPresence(this.foreground);
    const invite=new URL(location.pathname,location.origin);invite.searchParams.set('room',packet.room);
    this.panel.setInviteLink(invite.href);
    const here=new URL(location.href);here.searchParams.set('room',packet.room);here.hash='';
    history.replaceState(null,'',here.href);
    $('btnPauseRestart').disabled=packet.seat!==0;$('btnAgain').disabled=packet.seat!==0;
  }
  status(status,message){
    this.panel.setStatus(status,message);
    if(!this.active)return;
    if(status==='reconnecting'||status==='connecting'||status==='closed'||status==='error'){
      this.stopInputPump();this.freeze();this.panel.open();
    }
  }
  error(error){
    const message=error.message||'Не удалось подключиться к комнате.';
    this.panel.setError(message);
    if(this.active&&!this.started)this.panel.open();
    else if(this.active&&this.client.connected)this.game.ui?.toast?.(message,false,3,{title:'ЭКСПЕДИЦИЯ'});
  }
  acceptControls(packet){
    if(!Number.isSafeInteger(packet.controlEpoch))return true;
    if(this.controlEpoch!==null&&packet.controlEpoch<this.controlEpoch)return false;
    if(packet.controlEpoch!==this.controlEpoch){
      const liveBoundary=packet.controlReset==='world'&&this.controlEpoch!==null;
      this.controlEpoch=packet.controlEpoch;
      if(liveBoundary)this.game.input.clearWorldActions?.();else this.game.input.clear();
      this.clearPending(liveBoundary);
      if(!liveBoundary)this.sendT=0;
    }
    return true;
  }
  receiveRoom(packet){
    if(!this.active||!this.acceptControls(packet))return;
    if(packet.phase==='paused'||packet.phase==='waiting')this.pendingPause=false;
    this.roomState=packet;this.panel.renderRoom(packet,this.client.seat);
    this.localTest=packet.localTest===true;
    if(packet.phase==='waiting'){
      this.freeze();this.game.phase='menu';$('pause').classList.remove('show');
      this.panel.setPlaying(false);this.panel.open();
    }else if(packet.phase==='paused'){
      this.freeze();this.showPause();
    }else if(packet.phase==='playing'&&this.epoch!==null&&!this.pendingPause){
      this.showPlaying();
    }
  }
  receiveState(packet){
    if(!this.active||!packet.state||!this.acceptControls(packet))return;
    const newEpoch=packet.epoch!==this.epoch;
    if(!newEpoch&&packet.tick<this.lastTick)return;
    const sequenced=Number.isSafeInteger(packet.stateSeq);
    if(!newEpoch&&sequenced&&packet.stateSeq<(this.lastStateSeq??-1))return;
    // Route commands can commit several snapshots at the same simulation tick.
    // The sequence orders those state changes without introducing another clock.
    const freshEvents=newEpoch||(sequenced?packet.stateSeq>(this.lastStateSeq??-1):packet.tick>this.lastTick);
    const {game}=this,previousTick=this.lastTick,previousRoom=game.sim.room,
      previousPhase=game.sim.phase,previousVersion=game.sim.roomVersion,
      previousOperation=game.sim.operation?{phase:game.sim.operation.phase,revision:game.sim.operation.revision}:null;
    if(newEpoch){
      this.epoch=packet.epoch;this.lastTick=-1;this.lastStateSeq=-1;this.helpPaused=false;
      this.suppressHelp=true;game.ui.reset();this.suppressHelp=false;game.renderer.resetEffects();
      game.renderer.builtVersion=-1;game.endShown=false;game.restartT=0;
      game.input.clear();this.clearPending();this.sendT=0;
    }
    const canInterpolate=!newEpoch&&packet.state.room===previousRoom&&packet.tick>previousTick;
    applyState(game.sim,packet.state,{interpolate:canInterpolate,fromAlpha:canInterpolate?this.alpha(performance.now()):1});
    game.syncSimulationPhase?.(previousPhase,previousVersion,previousOperation);
    if(canInterpolate)this.snapshotStep=clamp((packet.tick-previousTick)/60,1/60,.15);
    game.sim.renderDt=this.snapshotStep;
    this.receivedAt=performance.now();this.lastTick=packet.tick;
    if(sequenced)this.lastStateSeq=packet.stateSeq;
    if(freshEvents&&packet.events?.length)game.dispatch(packet.events);
    if(packet.phase==='playing')this.showPlaying();
    else if(packet.phase==='paused')this.showPause();
    if((game.sim.phase==='victory'||game.sim.phase==='defeat')&&game.sim.endDelay<=0&&!game.endShown){
      game.showEnd(game.sim.phase==='victory');this.panel.setPlaying(true);
      if(this.client.seat!==0)$('btnAgain').title='Экспедицию перезапускает создатель комнаты';
    }
  }
  showPlaying(){
    const {game}=this;
    if(game.endShown||this.pendingPause)return;
    const changed=game.phase!=='playing';
    if(changed){game.input.clear();this.clearPending();this.sendT=0;game.acc=0;game.lastT=performance.now();}
    this.started=true;game.phase='playing';game.input.active=this.foreground&&inputEnabled(game.sim);
    this.startInputPump();
    for(const id of ['menu','pause','end'])$(id).classList.remove('show');
    // A teammate can resume while our help is open. Close it without sending a second resume.
    if(!$('controlsHelp').hidden){
      this.helpPaused=false;this.suppressHelp=true;game.ui.toggleHelp(false);this.suppressHelp=false;
    }
    $('hud').style.display='block';this.panel.setPlaying(true);
    if(changed){if(this.foreground)game.audio.resume();game.audio.room=game.sim.getLevel?.()?.theme??0;}
  }
  freeze(){
    this.stopInputPump();
    const {game}=this;game.input.clear();game.input.active=false;
    this.clearPending();this.sendT=0;game.acc=0;game.restartT=0;
    if(this.started)game.phase='paused';
    game.audio.suspend();
  }
  showPause(){
    const {game}=this;if(game.endShown)return;
    this.freeze();game.phase='paused';
    if(this.epoch===null){this.panel.open();return;}
    this.started=true;this.panel.close();$('menu').classList.remove('show');$('hud').style.display='block';
    const both=this.roomState?.players?.every(p=>p.connected)??false;
    const focused=this.localTest||this.roomState?.players?.every(p=>p.foreground!==false);
    $('btnResume').disabled=!both||!focused||!this.client.connected;
    $('btnResume').textContent=both&&focused?'Продолжить вдвоём':'Ждём напарника';
    const title=document.querySelector('#pause h2');
    if(title)title.textContent=both?'Общая пауза':'Связь с напарником прервана';
    const sub=document.querySelector('#pause .pause-sub');
    if(sub)sub.textContent=!both?'Экспедиция остановлена. Ждём возвращения второго игрока.':!focused?'Оба игрока должны вернуться в окно игры.':game.sim.phase==='route'?'Маршрут и добыча сохранены. После продолжения оба подтвердите отправление.':'Оба игрока подключены. Можно продолжать.';
    if($('controlsHelp').hidden)$('pause').classList.add('show');
  }
  pause(){
    if(!this.active)return;
    this.pendingPause=true;this.client.setPaused(true);this.freeze();
    if(this.started)this.showPause();
  }
  resume(){
    if(!this.active)return;
    if(!this.client.connected||!this.roomState?.players?.every(p=>p.connected)||!this.localTest&&this.roomState.players.some(p=>p.foreground===false))return;
    this.game.input.clear();this.clearPending();this.client.setPaused(false);
  }
  help(show){
    if(this.suppressHelp)return;
    if(show){
      this.helpPaused=this.game.phase==='playing';
      if(this.helpPaused)this.pause();
      $('pause').classList.remove('show');
    }else{
      const resume=this.helpPaused;this.helpPaused=false;
      if(resume)this.resume();else if(this.roomState?.phase==='paused')this.showPause();
    }
  }
  restart(){
    if(this.client.seat!==0){this.game.ui.toast('Экспедицию перезапускает создатель комнаты.',false,2);return;}
    this.game.input.clear();this.clearPending();this.client.restart();
  }
  expedition(command){
    if(!this.active||!this.client.connected||this.pendingPause||this.roomState?.phase!=='playing'||this.game.sim.phase!=='route')return false;
    this.game.input.clear();this.clearPending();
    return this.client.expedition(command);
  }
  frame(pads,rdt){
    // Called by a fixed input timer; rendering never consumes network input.
    if(!this.active||this.foreground===false||this.pendingPause||!this.client.connected||this.roomState?.phase!=='playing'||this.game.phase!=='playing')return;
    const policy=policyFor(this.game.sim),enabled=Object.values(policy).some(Boolean);
    // The timer remains alive during arrival, departure and route choice.
    // Those neutral packets maintain liveness without reading disabled inputs.
    const command=filterControlCommand(enabled?onlineCommand(this.game.input.commands(pads)):createNeutralControlCommand(),policy);
    if(!enabled)this.clearPending();
    this.pendingActions??=[];
    const worldPressed=command.interactPressed||command.supportPressed||command.abilityPressed;
    if(hasEdge(command)||this.worldPressed&&!worldPressed)this.pendingActions.push({...command,aim:command.aim?{...command.aim}:null});
    this.worldPressed=worldPressed;
    this.sendT+=rdt;
    if(this.sendT>=1/60){
      const action=this.pendingActions.shift();
      // Preserve each press's aim, even if a later pump observes a different
      // stick direction. A quick release still updates the held button state.
      this.client.sendInput(action?{...action,catch:command.catch}:command);
      this.sendT%=1/60;
    }
    this.pendingPress=this.pendingActions.some(action=>action.catchPressed);
    this.pendingAbility=this.pendingActions.some(action=>action.abilityPressed);
    this.pendingInteract=this.pendingActions.some(action=>action.interactPressed);
    this.pendingSupport=this.pendingActions.some(action=>action.supportPressed);
  }
  startInputPump(){
    if(this.inputTimer!==null&&this.inputTimer!==undefined)return;
    this.inputTimer=setInterval(()=>{
      if(this.foreground===false)return;
      this.frame(inputEnabled(this.game.sim)?this.game.input.pollGamepads():[],1/60);
    },1000/60);
  }
  stopInputPump(){clearInterval(this.inputTimer);this.inputTimer=null;}
  setForeground(foreground){
    if(!this.active||this.foreground===!!foreground)return;
    this.foreground=!!foreground;this.game.input.clear();this.clearPending();this.sendT=0;
    this.client.setPresence(this.foreground);
    if(!this.foreground){
      this.game.input.active=false;this.game.audio.suspend();
      if(!this.localTest&&this.game.phase==='playing')this.pause();
    }else if(this.roomState?.phase==='playing'&&this.game.phase==='playing'&&!this.pendingPause){
      this.game.input.active=inputEnabled(this.game.sim);this.game.audio.resume();this.startInputPump();
    }
  }
  alpha(now){return clamp((now-this.receivedAt)/(this.snapshotStep*1000),0,1);}
  leave(){
    this.active=false;this.started=false;this.roomState=null;this.epoch=null;this.lastStateSeq=-1;this.pendingPause=false;this.controlEpoch=null;
    this.stopInputPump();this.localTest=false;
    this.clearPending();
    this.client.leave();this.panel.close();this.panel.reset();this.game.ui.setOnlineSeat(null);
    const here=new URL(location.href);here.searchParams.delete('room');history.replaceState(null,'',here.href);
    $('btnResume').disabled=false;$('btnResume').textContent='Продолжить';
    $('btnPauseRestart').disabled=false;$('btnAgain').disabled=false;$('btnAgain').removeAttribute('title');
    const title=document.querySelector('#pause h2');if(title&&this.pauseCopy.title)title.textContent=this.pauseCopy.title;
    const sub=document.querySelector('#pause .pause-sub');if(sub&&this.pauseCopy.sub)sub.textContent=this.pauseCopy.sub;
    delete this.game.sim.renderDt;this.game.toMenu();
  }
}
