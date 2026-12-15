import { operationHudInsets, placeOperationPrompt, projectOperationObstacles } from './operation-presentation.js';
import { CFG } from './config.js';
import { LEVELS } from './levels.js';
import { getRunNode } from './run.js';
import { getPersonalUpgrade, getUpgradeDef, hasSharedUpgrade } from './upgrades.js';
import { rigDrive } from './rig.js';
export const $=id=>document.getElementById(id);
const SLOT_ICONS={
  orb:`<svg viewBox="0 0 24 24" fill="none"><g transform="rotate(40 12 12)"><path d="M8 16V9c0-3 4-6 4-6s4 3 4 6v7H8Z" fill="currentColor" fill-opacity=".2" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M8 12h8M7 17h10v3H7Z" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></g></svg>`,
  bomb:`<svg viewBox="0 0 24 24" fill="none"><path d="M8 5h8l3 4v9l-3 2H8l-3-2V9Z" stroke="currentColor" stroke-width="1.4"/><path d="M5 11h14M5 15h14M10 5V2h4v3" stroke="currentColor" stroke-width="1.3"/></svg>`,
  barrel:`<svg viewBox="0 0 24 24" fill="none"><path d="M6 4h12v16H6Z" stroke="currentColor" stroke-width="1.4"/><path d="M6 8h12M6 16h12M9 4v16m6-16v16" stroke="currentColor" stroke-width="1.1"/></svg>`,
  empty:`<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.5"/><path d="M12 2v3m10 7h-3M12 22v-3M2 12h3M9 10c1-3 6-1 5 2s-4 3-5 1" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`
};
const PAYLOAD_NAMES={orb:'СНАРЯД',bomb:'БОМБА',barrel:'КОНТЕЙНЕР'};
const HERO_NAMES=['Атлас','Вектор'];
let uiOnlineSeat=null;
const actionKey=id=>uiOnlineSeat===null&&id?'R Shift':'F';
const abilityKey=id=>uiOnlineSeat===null&&id?'R Ctrl':'Space';
const guideKey=id=>`<kbd class="k${id+1}">${actionKey(id)}</kbd>`;
const guideTurnKey=id=>`<kbd class="k${id+1}">${uiOnlineSeat===null&&id?', / .':'Q / E'}</kbd>`;
const guideName=id=>`<span class="k${id+1}">${HERO_NAMES[id]}</span>`;
const seconds=value=>(Math.ceil(Math.max(0,value)*10)/10).toFixed(1).replace('.',',')+' с';
const setText=(el,value)=>{const text=String(value);if(el.textContent!==text)el.textContent=text;};
const fraction=(value)=>Math.max(0,Math.min(1,value));
function releaseGuide(sim,receiver,onlineSeat){
  const h=sim.heroes[receiver],step='ПРИЦЕЛ И ВЫПУСК · 02 / 04';
  if(!h?.slot)return [step,'Ответный снаряд в полёте','После попадания поменяйтесь ролями.'];
  if(onlineSeat!==null&&receiver!==onlineSeat)return [step,'Ждём ответного выстрела','Освободите напарнику линию огня.'];
  if(h.stun>0)return [step,'Стабилизация корпуса','Таймер выпуска на паузе.'];
  if(h.pendingRelease)return [step,'Выпуск принят',''];
  const who=onlineSeat===null?HERO_NAMES[receiver]+', ':'';
  if(h.actionHeld)return [step,'Отпустите кнопку портала',`Нажмите ${guideKey(receiver)} ещё раз.`];
  // Only the stationary teacher is predictable from the current trace.
  const trace=sim.releaseTrace(h);
  if(trace.kind==='enemy'&&!trace.risk)return [step,who?who+'выпускайте снаряд':'Выпускайте снаряд',`Нажмите ${guideKey(receiver)}.`];
  return [step,who?who+'наведите линию':'Наведите линию на врага',`${guideTurnKey(receiver)} поворот к стрелку`];
}
export class UI{
  constructor(sim,renderer,THREE){
    this.sim=sim;this.renderer=renderer;this.THREE=THREE;this.labelPool=[];
    this.onlineSeat=null;
    this.localControls=[...document.querySelectorAll('.pcard .pkeys,.help-controls,.pause-keys')].map(el=>({el,html:el.innerHTML}));
    this.projection=THREE?new THREE.Vector3():null;
    this.operators=sim.heroes.map(h=>{const i=h.id+1;return {
      card:$('card'+i),batteryLabel:$('batteryLabel'+i),battery:$('battery'+i),status:$('status'+i),
      fireKey:$('fireKey'+i),payload:$('payloadLabel'+i),slot:$('slot'+i),time:$('releaseTime'+i),bar:$('releaseBar'+i),fill:$('releaseFill'+i),aim:$('aimState'+i),
      ability:$('ability'+i),abilityState:$('abilityState'+i),abilityKey:$('abilityKey'+i)
    };});
    this.operators.forEach((operator,seat)=>operator.ability?.addEventListener('click',event=>{this.requestAbility(seat);if(event.detail>0)operator.ability.blur();}));
    this.chargeTags=sim.heroes.map(h=>this.createChargeTag(h));
    for(let i=0;i<10;i++){const el=document.createElement('div');el.className='wlabel';el.style.display='none';$('labels').appendChild(el);this.labelPool.push({el,t:0,x:0,z:0,value:null});}
    for(const o of this.operators)o.slot.innerHTML=SLOT_ICONS.empty;
    $('btnHints').addEventListener('click',()=>this.toggleHelp());
    $('btnHintsClose').addEventListener('click',()=>this.toggleHelp(false));
    $('controlsHelp').addEventListener('keydown',event=>{
      if(!this.helpOpen)return;
      // The manual uses native disclosures. Keep their keys out of combat input.
      if(['Enter','Space','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(event.code))event.stopPropagation();
      if(event.key!=='Tab')return;
      const controls=event.currentTarget.querySelectorAll('button,summary');
      const first=controls[0],last=controls[controls.length-1];
      if(event.shiftKey?event.target===first:event.target===last){
        event.preventDefault();(event.shiftKey?last:first).focus();
      }
    });
    this.reset();
  }
  setOnlineSeat(seat){
    this.onlineSeat=uiOnlineSeat=seat===0||seat===1?seat:null;
    const online=this.onlineSeat!==null;
    if(this.renderer&&!!this.renderer.operationOnline!==online){
      this.renderer.operationOnline=online;this.renderer.resize?.();
    }
    this.guideContent='';
    this.rigHintKey=null;
    this.updateRigControls();
  }
  updateRigControls(){
    if(!this.localControls)return;
    const sim=this.sim,drives=sim.heroes.map(h=>rigDrive(sim,h)),sentry=sim.run?.act===1&&hasSharedUpgrade(sim,'sentry');
    const signature=drives.join('/')+'/'+sentry;
    if(this.rigHintKey===signature)return;
    this.rigHintKey=signature;
    for(const entry of this.localControls)entry.el.innerHTML=entry.html;
    for(let i=0;i<2;i++){
      const card=this.operators[i].card,remote=this.onlineSeat!==null&&i!==this.onlineSeat;
      card.classList.toggle('online-self',this.onlineSeat===i);card.classList.toggle('online-remote',remote);
      if(this.onlineSeat!==null){
        card.querySelector('.pkeys').innerHTML=remote?'<span class="remote-control-note">Управляет напарник</span>':'<span><kbd>W A S D</kbd> ход</span><span><kbd>Q E</kbd> поворот</span><span><kbd>F</kbd> портал</span>';
      }
    }
    if(this.onlineSeat!==null){
      const own=this.onlineSeat,partner=1-own;
      document.querySelector('.help-controls').innerHTML=`<div><strong class="k${own+1}">${HERO_NAMES[own]} · вы</strong><span><kbd>W A S D</kbd> движение</span><span><kbd>Q / E</kbd> ручной поворот</span><span><kbd>F</kbd> портал / выпуск</span><span><kbd>1</kbd> пульт / своя посадка</span><span><kbd>G</kbd> аварийный щит</span><span><kbd>Space</kbd> ${own===0?'фазовый тормоз':'форсаж'}</span></div><div><strong class="k${partner+1}">${HERO_NAMES[partner]}</strong><span>Напарник играет в своём окне.</span><span>Здесь оба набора клавиш управляют вашим роботом.</span></div>`;
      document.querySelector('.pause-keys').innerHTML=`<kbd>W A S D</kbd> — движение и направление · <kbd>Q / E</kbd> — точный поворот<br><kbd>F</kbd> — портал / выпуск · <kbd>Space</kbd> — личная способность<br><kbd>Esc</kbd> / <kbd>P</kbd> — общая пауза<br>Перезапуск доступен создателю комнаты. Выход в меню покидает комнату.`;
    }
    if(sim.run?.act!==1)return;
    const pause=document.querySelector('.pause-keys'),online=this.onlineSeat!==null;
    const help=document.querySelectorAll('.help-controls>div');
    for(const seat of online?[this.onlineSeat]:[0,1]){
      const drive=drives[seat],second=seat===1&&!online,turn=second?', .':'Q E';
      const movement=drive==='tracks'
        ?`<kbd>${second?'↑ ↓':'W S'}</kbd> ход · <kbd>${second?'← →':'A D'}</kbd> шасси`
        :`<kbd>${second?'↑ ← ↓ →':'W A S D'}</kbd> ${drive==='hover'?'скольжение':'ход'}`;
      const aim=`<kbd>${turn}</kbd> прицел`,hint=movement+' · '+aim;
      const rows=help[online?0:seat]?.querySelectorAll('span');
      if(rows?.length>=4){
        if(drive!=='standard'){
          if(drive==='tracks'){
            rows[0].innerHTML=`<kbd>${second?'↑ ↓':'W S'}</kbd> вперёд / назад`;
            const steering=document.createElement('span');
            steering.innerHTML=`<kbd>${second?'← →':'A D'}</kbd> поворот шасси`;
            rows[0].after(steering);
          }else rows[0].innerHTML=movement;
          rows[1].innerHTML=aim;
        }
        if(sentry)rows[3].innerHTML=`<kbd>${second?'2':'1'}</kbd> пульт / турель / посадка`;
      }
      if(drive!=='standard'){
        const brief=this.operators[seat].card.querySelector('.pkeys span');
        if(brief)brief.innerHTML=hint;
      }
      if(online){
        pause.innerHTML=hint+`<br><kbd>F</kbd> портал / выпуск · <kbd>Space</kbd> способность<br><kbd>1</kbd> пульт${sentry?' / турель':''} / посадка · <kbd>G</kbd> общий щит<br><kbd>Esc</kbd> / <kbd>P</kbd> общая пауза<br>Перезапуск доступен создателю комнаты. Выход в меню покидает комнату.`;
      }else if(drive!=='standard'){
        pause.children[seat].innerHTML=`<b>${HERO_NAMES[seat]}</b> ${hint} · <kbd>${actionKey(seat)}</kbd> портал · <kbd>${abilityKey(seat)}</kbd> ${seat?'рывок':'тормоз'}`;
      }
    }
    if(!online&&sentry)pause.children[2].innerHTML='<kbd>1</kbd> / <kbd>2</kbd> пульт, турель, посадка · <kbd>G</kbd> / <kbd>Enter</kbd> общий щит';
  }
  reset(){
    this.toastT=this.comboT=this.bannerT=this.friendlyHintT=0;this.toastPriority=0;this.lastToast='';
    this.guideStep='';this.guideContent='';this.guideAge=0;this.lastSlot=['',''];
    this.operatorNotices=[null,null];
    this.presentedAbilities=null;this.playing=false;this.abilityGuideStart=null;
    $('hud').classList.remove('teaching');
    for(const id of ['toast','banner','combo','restartHold','contextGuide'])$(id).classList.remove('show');
    this.toggleHelp(false);
    for(const l of this.labelPool){l.t=0;l.value=null;l.el.style.display='none';}
    for(const tag of this.chargeTags){tag.el.hidden=true;tag.kind='';}
  }
  createChargeTag(h){
    const el=document.createElement('div');el.className='charge-tag';el.hidden=true;el.style.setProperty('--pc',`var(--p${h.id+1})`);
    el.setAttribute('role','group');el.setAttribute('aria-label',`${HERO_NAMES[h.id]}: снаряд готов к выпуску`);
    el.innerHTML='<i class="charge-leader" aria-hidden="true"></i><span class="charge-icon" aria-hidden="true"></span><span class="charge-mode"></span><strong class="charge-count"></strong>';
    $('chargeLabels').appendChild(el);
    return {el,icon:el.querySelector('.charge-icon'),mode:el.querySelector('.charge-mode'),count:el.querySelector('.charge-count'),leader:el.querySelector('.charge-leader'),kind:''};
  }
  toggleHelp(show=!this.helpOpen){
    const changed=this.helpOpen!==show;
    if(changed&&show)this.helpPreviousFocus=document.activeElement;
    this.helpOpen=show;$('controlsHelp').hidden=!show;$('btnHints').setAttribute('aria-expanded',String(show));
    $('banner').classList.toggle('help-covered',show);
    if(show)$('contextGuide').classList.remove('show');
    if(changed)this.onHelp?.(show);
    if(changed&&show){$('controlsHelp').scrollTop=0;$('btnHintsClose').focus({preventScroll:true});}
    else if(changed&&this.helpPreviousFocus?.isConnected&&this.helpPreviousFocus.offsetParent!==null)this.helpPreviousFocus.focus({preventScroll:true});
  }
  // Safety events cannot be overwritten by a lower-priority system event.
  // Tutorial guidance uses its own anchored area and never competes here.
  toast(html,error=false,duration=2.6,options={}){
    const priority=options.priority??(error?3:1);
    if(this.toastT>0&&priority<this.toastPriority)return false;
    const title=options.title??(error?'ТРЕБУЕТСЯ ДЕЙСТВИЕ':'СОБЫТИЕ');
    if(html!==this.lastToast){$('toastText').innerHTML=html;this.lastToast=html;}
    setText($('toastTitle'),title);$('toast').className='show'+(error?' err':'');
    this.toastT=duration;this.toastPriority=priority;return true;
  }
  friendlyFire(target){
    if(this.friendlyHintT>0)return;
    this.friendlyHintT=5;
    const hit=target==='core'?'Сборщик':HERO_NAMES[target];
    this.toast('<b>'+hit+'</b> под ответным огнём',true,2.4,{priority:4});
  }
  label(x,z,text,color){
    if(!this.renderer||!this.projection||text==='Перегрев')return;
    const numeric=/^[−-]\d+(?:\.\d+)?$/.test(text),value=numeric?Number(text.slice(1)):null;
    const nearby=numeric?this.labelPool.find(l=>l.t>.32&&l.value!==null&&Math.hypot(l.x-x,l.z-z)<.7):null;
    const label=nearby??this.labelPool.reduce((a,b)=>a.t<b.t?a:b),previous=nearby?.value??0;
    label.value=numeric?previous+value:null;label.x=x;label.z=z;label.t=numeric?.72:.62;
    label.el.className='wlabel'+(numeric?'':' word');label.el.style.color=color;
    label.el.textContent=numeric?'−'+(Math.round(label.value*10)/10):text==='Блок'?'БРОНЯ':text;
    label.el.style.display='block';label.el.style.opacity='1';
  }
  banner(kicker,title,subtitle,duration=2.6){
    setText($('bannerKicker'),kicker);setText($('bannerTitle'),title);setText($('bannerSub'),subtitle||'');
    $('banner').classList.add('show');this.bannerT=duration;
  }
  update(rdt,restartT=0,playing=true){
    const sim=this.sim;
    this.playing=!!playing;
    this.presentedAbilities={roomVersion:sim.roomVersion,revision:sim.operation?.revision??0};
    this.toastT=Math.max(0,this.toastT-rdt);this.friendlyHintT=Math.max(0,this.friendlyHintT-rdt);
    if(this.toastT===0){$('toast').classList.remove('show');this.toastPriority=0;}
    this.comboT=Math.max(0,this.comboT-rdt);if(this.comboT===0)$('combo').classList.remove('show');
    this.bannerT=Math.max(0,this.bannerT-rdt);if(this.bannerT===0)$('banner').classList.remove('show');
    for(const label of this.labelPool){
      if(label.t<=0)continue;label.t=Math.max(0,label.t-rdt);
      if(!label.t){label.el.style.display='none';continue;}
      const v=this.projection.set(label.x,1.48,label.z).project(this.renderer.camera);
      label.el.style.display=v.z>=-1&&v.z<=1?'block':'none';
      label.el.style.left=((v.x*.5+.5)*this.renderer.w)+'px';label.el.style.top=((-v.y*.5+.5)*this.renderer.h)+'px';
      label.el.style.opacity=String(Math.min(1,label.t/.22));
    }
    const hpF=sim.core.hp/sim.core.max;
    $('coreFill').style.width=(hpF*100)+'%';$('coreWrap').classList.toggle('low',hpF<=.3);setText($('coreNum'),Math.ceil(sim.core.hp));
    const armor=hasSharedUpgrade(sim,'armor_plate')&&sim.operation?.armor?.available;
    this.updateRigControls();
    const sentry=sim.run?.act===1&&hasSharedUpgrade(sim,'sentry'),loaded=!!sim.operation?.sentry?.slot;
    const marker=$('rigSentry');
    if(marker){
      marker.setAttribute('display',sentry?'inline':'none');
      if(sentry)$('rigSentryCell').setAttribute('fill',loaded?'#58eff5':'#58445c');
    }
    const detail=(hpF<=.3?'Критическая прочность':armor?'Бронеплита готова':'Прочность сборщика')+
      (sentry?loaded?' · Турель заряжена':' · Турель пуста. У сборщика нажмите клавишу пульта с обычным зарядом.':'');
    setText($('coreDetail'),detail);$('coreWrap').title=detail;
    $('coreWrap').classList.toggle('armored',!!armor);
    const hazard=$('hazardStatus');hazard.hidden=!sim.emitter?.aim;setText(hazard,'Разряд излучателя');
    const room=$('roomName');room.hidden=sim.operation?.phase!=='arriving';
    if(!room.hidden)setText(room,getRunNode(sim.run?.currentNodeId,sim.run)?.name??LEVELS[sim.room].name);
    const down=sim.heroes.find(h=>h.downed);
    $('hud').classList.toggle('rescue',!!down&&playing);
    for(const h of sim.heroes)this.updateOperator(h,rdt);
    $('hud').classList.toggle('teaching',!!sim.tutorial?.active&&sim.operation?.phase==='working');
    this.updateChargeTags(playing);
    $('restartHold').classList.toggle('show',restartT>0);$('rhRing').style.setProperty('--rp',fraction(restartT/CFG.restartHold).toFixed(3));
    if(playing&&sim.phase==='combat'&&down){
      const rescuer=sim.heroes[1-down.id],guide=$('contextGuide'),local=this.onlineSeat===null;
      const title=down.repairT>0?'Ремонт · '+seconds((down.repairTime??CFG.repair.duration)-down.repairT):HERO_NAMES[down.id]+' отключён';
      const state=sim.repairStatus(down),waiting=this.onlineSeat===down.id;
      const text=state==='paused'?'Ремонт приостановлен':
        state==='repairing'?(waiting?'Напарник чинит ваш корпус':'Оставайтесь в круге'):
        waiting?'Дождитесь напарника':state==='blocked'?'Обойдите препятствие':
        (local?HERO_NAMES[rescuer.id]+', войдите':'Войдите')+' в круг на '+(down.repairTime??CFG.repair.duration)+' с';
      setText($('guideKicker'),'');setText($('guideTitle'),title);setText($('guideText'),text);
      this.guideContent='';guide.classList.add('show');
    }else if(playing&&sim.phase==='combat'&&(!sim.operation||sim.operation.phase==='working')){this.guideAge+=rdt;this.tutorial();}
    else $('contextGuide').classList.remove('show');
  }
  updateOperator(h,rdt){
    const combat=this.sim.getControlPolicy?.().combat??this.sim.phase==='combat';
    const o=this.operators[h.id],key=actionKey(h.id),trace=combat&&h.slot?this.sim.releaseTrace(h):null,risk=trace?.risk,remote=this.onlineSeat!==null&&h.id!==this.onlineSeat;
    const health=$('health'+(h.id+1)),hull=$('hull'+(h.id+1));
    if(health&&hull){
      const value=h.downed?0:Math.ceil(h.hp);
      setText(health,value);hull.setAttribute('aria-valuenow',String(value));hull.setAttribute('aria-valuemax',String(h.maxHp));
      o.card.style.setProperty('--hp',fraction(h.hp/h.maxHp).toFixed(4));
      o.card.classList.toggle('low',h.hp<=h.maxHp*.3);
      o.card.classList.toggle('downed',!!h.downed);
      o.card.classList.toggle('reboot',h.repairShieldT>0);
      o.card.classList.toggle('moving-in',this.sim.operation?.phase==='setup');
    }
    const warning=!!h.slot&&h.releaseT<=(CFG.hero.releaseWarning??1),aim=this.aimInfo(trace);
    o.card.classList.toggle('combat-disabled',!combat);o.card.classList.toggle('overheated',combat&&h.cooldown>0);o.card.classList.toggle('portal-active',combat&&h.active);o.card.classList.toggle('receiving',combat&&!!h.slot);o.card.classList.toggle('stunned',combat&&h.stun>0);o.card.classList.toggle('risk',!!risk);
    o.card.classList.toggle('charge-warning',combat&&warning);
    o.card.style.setProperty('--ch',fraction(h.charge).toFixed(3));
    setText(o.batteryLabel,h.cooldown>0?'Перезарядка':'Энергия');setText(o.battery,h.cooldown>0?seconds(h.cooldown):Math.round(h.charge*100)+'%');
    let status='Готов к перехвату',state='ready',payload='ПОЛЕ ПЕРЕХВАТА';
    if(h.slot){
      payload=(PAYLOAD_NAMES[h.slot.kind]??'СНАРЯД')+(h.slot.combo?' ×'+Math.round((1+CFG.combo.per*h.slot.combo)*100)/100:'');
      status=h.stun>0?'Оглушён · пауза':risk==='hero'?'Напарник на линии огня':risk==='core'?'На линии — сборщик':risk==='blast'?'Опасная зона взрыва':remote?(warning?'Скоро автовыпуск':'Напарник целится'):h.actionHeld?'Отпустите кнопку':warning?'Скоро автовыпуск':trace?.kind==='objective'?'снять крепление':'выпустить';
      state=risk||h.stun>0||warning?'warn':'incoming';
    }else if(h.stun>0){status='Стабилизация корпуса';state='warn';payload='ОГЛУШЕНИЕ';}
    else if(h.ability?.id==='boost'&&h.ability.activeT>0){status='Форсаж · поле закрыто';state='';payload='МАНЁВР';}
    else if(h.cooldown>0){status='Батарея восстанавливается';state='warn';payload='ПОРТАЛ РАЗРЯЖЕН';}
    else if(h.portalState==='release'){status=remote?'Напарник закрывает поле':'Отпустите кнопку';state='warn';}
    else if(h.active){payload='ПОЛЕ АКТИВНО';status=h.charge<.25?'Энергия заканчивается':'Перехват активен';state=h.charge<.25?'warn':'ready';}
    else if(h.charge<.999){status=h.charge<CFG.hero.minActivation?'Недостаточно энергии для открытия':'Энергия восстанавливается';state='';}
    const notice=this.operatorNotices[h.id];
    if(notice){notice.t-=rdt;if(notice.t<=0)this.operatorNotices[h.id]=null;else if(!h.slot&&h.stun<=0&&h.cooldown<=0){status=notice.text;state='warn';}}
    if(!combat){
      const phase=this.sim.operation?.phase;
      status=phase==='arriving'?'На борту · ждём высадки':phase==='setup'?'Системы готовы · ожидаем запуска':phase==='departing'?(this.sim.operation?.transportStage==='board'?'Занимаем места на сборщике':'На борту · покидаем стоянку'):this.sim.phase==='route'?'Выберите путь экспедиции':this.sim.phase==='travel'?'В пути к новой стоянке':this.sim.phase==='victory'?'Команда у корабля':this.sim.phase==='defeat'?'Экспедиция остановлена':'Ожидаем команду';
      payload='ОПЕРАЦИЯ';state='';
    }
    if(h.downed){status='Отключён';state='warn';}
    else if(combat&&this.sim.heroes[1-h.id].downed&&!h.slot&&h.stun<=0&&h.cooldown<=0){status='Поглощение';state='ready';}
    o.card.classList.toggle('alert',state==='warn'&&combat&&!h.downed);
    if(o.fireKey){
      o.fireKey.hidden=!combat||h.downed||remote||h.stun>0||(!h.slot&&(h.cooldown>0||h.ability?.activeT>0&&h.ability.id==='boost'));
      setText(o.fireKey,key);
    }
    setText(o.status,status);o.status.className='pstatus '+state;setText(o.payload,payload);
    setText(o.aim,aim.text);o.aim.className=aim.mode;
    o.time.hidden=!h.slot||!combat;
    if(h.slot){setText(o.time,seconds(h.releaseT));o.fill.style.width=(fraction(h.releaseT/(h.slot.holdTime??CFG.hero.releaseDelay))*100)+'%';}else o.fill.style.width='0%';
    const kind=combat?h.slot?.kind??'empty':'empty';if(this.lastSlot[h.id]!==kind){o.slot.innerHTML=SLOT_ICONS[kind]??SLOT_ICONS.empty;this.lastSlot[h.id]=kind;}
    this.updateAbility(h,combat&&!h.downed,remote);
  }
  updateAbility(h,combat,remote){
    const o=this.operators[h.id],ability=h.ability;if(!o.ability)return;
    const charges=ability?.charges??0,max=ability?.maxCharges??1,active=(ability?.activeT??0)>0,cooldown=ability?.cooldown??0;
    const ready=combat&&h.stun<=0&&charges>0&&!active;
    o.ability.disabled=!ready||remote||!this.playing;
    o.ability.classList?.toggle('multi',max>1);
    o.ability.classList?.toggle('kit-cooling',charges===0||active||h.stun>0);
    if(max>1){
      o.ability.dataset.charges=String(charges);
      o.ability.dataset.remaining=seconds(cooldown);
    }
    o.ability.dataset.state=!combat?'unavailable':h.stun>0?'stunned':active?'active':charges>0?'ready':'cooldown';
    const name=(h.characterId??(h.id===1?'vector':'atlas'))==='vector'?'Форсаж':'Фазовый тормоз';
    const state=!combat?'После запуска':h.stun>0?'Оглушение':active?(name==='Форсаж'?'Манёвр':'Импульс'):max>1?charges+' / '+max+(cooldown>0?' · '+Math.ceil(cooldown)+' с':''):charges>0?'Готов':seconds(cooldown);
    setText(o.abilityState,state);setText(o.abilityKey,abilityKey(h.id));o.abilityKey.hidden=remote;
    const progress=charges>=max?1:1-fraction(cooldown/(ability?.cooldownDuration||1));
    o.ability.style.setProperty('--ability-ready',progress.toFixed(3));
    const mod=getUpgradeDef(getPersonalUpgrade(this.sim,h));
    const explanation=name==='Форсаж'?'Во время движения поле закрыто. Ручной поворот и выпуск сохраняются.':'Импульс замедляет встречные снаряды. Затем их можно поймать или обойти.';
    o.ability.title=name+'. '+(remote?'Управляет напарник. ':abilityKey(h.id)+' / Y. ')+explanation+(mod?' Мод: '+mod.name+'.':'');
    o.ability.setAttribute('aria-label',HERO_NAMES[h.id]+': '+name+'. '+state+(mod?'. '+mod.name:'')+'.');
  }
  requestAbility(seat){
    const sim=this.sim,shown=this.presentedAbilities,h=sim.heroes[seat],ability=h?.ability;
    if(!this.playing||this.helpOpen||!shown||shown.roomVersion!==sim.roomVersion||shown.revision!==(sim.operation?.revision??0))return false;
    if(this.onlineSeat!==null&&this.onlineSeat!==seat)return false;
    if(!(sim.getControlPolicy?.().combat??sim.phase==='combat')||h.downed||!ability||ability.charges<=0||ability.activeT>0||h.stun>0)return false;
    this.onAbility?.(seat,{roomVersion:shown.roomVersion,revision:shown.revision});return true;
  }
  aimInfo(trace){
    return trace?.kind==='objective'?{text:'Крепление',mode:'manual'}:trace?.assisted?{text:'Доводка',mode:'assisted'}:{text:'Ручной',mode:'manual'};
  }
  updateChargeTags(playing){
    if(!this.renderer||!this.projection)return;
    const combat=!this.sim.operation||this.sim.getControlPolicy().combat;
    for(const h of this.sim.heroes)this.chargeTags[h.id].el.hidden=!h.slot||!combat;
    if(!combat||!this.sim.heroes.some(h=>h.slot))return;
    const {w,h:height}=this.renderer;
    const viewport={width:w,height,...operationHudInsets(w,height,this.onlineSeat!==null)};
    const {occupied,lines,heroes}=projectOperationObstacles(this.renderer,this.projection,this.sim);
    for(const h of this.sim.heroes){
      if(!h.slot)continue;
      const tag=this.chargeTags[h.id],body=heroes[h.id];
      const warning=h.releaseT<=(CFG.hero.releaseWarning??1),paused=!playing||h.stun>0;
      tag.el.classList.toggle('warning',warning&&!paused);tag.el.classList.toggle('paused',paused);
      const kind=h.slot.kind;
      if(tag.kind!==kind){
        tag.icon.innerHTML=SLOT_ICONS[kind]??SLOT_ICONS.orb;
        tag.el.setAttribute('aria-label',HERO_NAMES[h.id]+' · '+(PAYLOAD_NAMES[kind]??'СНАРЯД'));
        tag.kind=kind;
      }
      setText(tag.mode,paused?'Пауза':warning?'Авто':h.slot.relay?'×1,25':'');
      setText(tag.count,seconds(h.releaseT));
      // The tag has a fixed CSS footprint, so its placement needs no layout read.
      const centre={...body,x:body.x+body.width/2,y:body.y+body.height/2};
      const rect=placeOperationPrompt(centre,96,36,viewport,occupied,lines,h.id?1:-1);
      occupied.push(rect);
      tag.el.style.left=rect.x.toFixed(1)+'px';tag.el.style.top=rect.y.toFixed(1)+'px';
      // A short tether between the facing edges keeps ownership legible.
      const dx=centre.x-rect.x-rect.width/2,dy=centre.y-rect.y-rect.height/2;
      const scale=1/Math.max(1,Math.abs(2*dx/rect.width),Math.abs(2*dy/rect.height));
      const length=Math.max(0,Math.hypot(dx,dy)*(1-scale)-body.width*.38);
      tag.leader.style.left=(rect.width/2+dx*scale-2)+'px';
      tag.leader.style.top=(rect.height/2+dy*scale-2)+'px';
      tag.leader.style.width=length.toFixed(1)+'px';
      tag.leader.style.transform='rotate('+Math.atan2(dy,dx)+'rad)';
    }
  }
  tutorial(){
    const sim=this.sim,guide=$('contextGuide'),t=sim.tutorial;
    if(!t?.active||sim.phase!=='combat'||this.helpOpen){guide.classList.remove('show');return;}
    const practiceSpawned=t.practiceEnemyIds?.length??0;
    const guideStep=t.stage==='practice'?`practice:${practiceSpawned}:${t.practiceKills}`:t.stage;
    if(this.guideStep!==guideStep){this.guideStep=guideStep;this.guideAge=0;}
    const catcher=t.catcherId??0,receiver=t.loadedHeroId??t.receiverId??1;
    let content;
    switch(t.stage){
      case 'catch':content=['ПЕРЕХВАТ · 01 / 04',`${HERO_NAMES[catcher]}, поймайте снаряд`,`${guideTurnKey(catcher)} поворот · держите ${guideKey(catcher)}`];break;
      case 'release':content=releaseGuide(sim,receiver,this.onlineSeat);break;
      case 'swap':content=['СМЕНА РОЛЕЙ · 03 / 04','Теперь поменяйтесь ролями',`${guideName(catcher)} ловит на ${guideKey(catcher)}, ${guideName(receiver)} отвечает.`];break;
      case 'practice':{
        if(this.abilityGuideStart===null)this.abilityGuideStart=sim.time;
        const cleared=t.practiceKills>=(t.practiceTotal??2);
        const title=cleared?'Подкрепление остановлено':practiceSpawned===0?'Подкрепление на подходе':practiceSpawned===1?(t.practiceKills?'Первый повержен — идёт второй':'Теперь противник движется'):t.practiceKills?'Остался ещё один стрелок':'Два подвижных стрелка';
        const instruction=cleared?'':practiceSpawned===0?'Следующий стрелок будет двигаться.':practiceSpawned===1?(t.practiceKills?'Приготовьтесь к перехвату в отмеченной зоне.':'Цельтесь чуть впереди стрелка.'):t.practiceKills?'Поймайте и верните его выстрел.':'Один ловит, другой отвечает в выбранную цель.';
        content=['ЗАКРЕПЛЕНИЕ · 04 / 04',title,instruction];break;
      }
      case 'done':content=['ПЕРЕХВАТ ОСВОЕН','Вы готовы двигаться дальше','Ловите, наводите и выпускайте.'];break;
      default:guide.classList.remove('show');return;
    }
    if(this.onlineSeat!==null){
      const own=this.onlineSeat;
      if(t.stage==='catch')content=catcher===own?['ПЕРЕХВАТ · 01 / 04','Поймайте снаряд',`${guideTurnKey(own)} поворот · держите ${guideKey(own)}`]:['ПЕРЕХВАТ · 01 / 04','Ждём перехвата напарника','Вы получите снаряд и ответите врагу.'];
      else if(t.stage==='swap')content=['СМЕНА РОЛЕЙ · 03 / 04',catcher===own?'Теперь ловите вы':'Теперь выпускаете вы',catcher===own?`Развернитесь к врагу. Откройте ${guideKey(own)} перед попаданием.`:`Дождитесь снаряда, наведитесь и нажмите ${guideKey(own)}.`];
    }
    if(t.waitReason&&['catch','swap'].includes(t.stage)){
      const h=sim.heroes[catcher],own=this.onlineSeat===null||this.onlineSeat===catcher;
      const waiting={
        cooldown:['Батарея восстанавливается',`Отпустите ${guideKey(catcher)}. До готовности ${seconds(h.cooldown)}.`],
        release:['Отпустите кнопку портала',`Следующее нажатие ${guideKey(catcher)} откроет поле перед попаданием.`],
        energy:['Восстановите энергию',h.active?`Закройте ${guideKey(catcher)} — энергия восстановится.`:'Поле закрыто, батарея восстанавливается.'],
        stun:[HERO_NAMES[catcher]+' оглушён',''],
        line:['Выйдите на свободную линию',`${guideName(catcher)}, обойдите препятствие и развернитесь к стрелку.`]
      }[t.waitReason];
      if(waiting)content=own?[content[0],...waiting]:[content[0],t.waitReason==='line'?'Напарник занимает позицию':'Ждём готовности напарника','Подготовьте направление ответного выстрела.'];
    }
    // Inform during ordinary practice, with no new lesson gate or ready step.
    // Simulation time freezes this hint during pause and survives UI re-paints.
    const abilityAge=this.abilityGuideStart===null?Infinity:sim.time-this.abilityGuideStart;
    if(t.stage==='practice'&&abilityAge<12){
      const own=this.onlineSeat,atlas=own===null?abilityAge<6:own===0;
      content=atlas?['ЛИЧНОЕ ДЕЙСТВИЕ / АТЛАС','Атлас · фазовый тормоз',`<kbd class="k1">${abilityKey(0)}</kbd> замедлит встречные снаряды`]
        :['ЛИЧНОЕ ДЕЙСТВИЕ / ВЕКТОР','Вектор · форсаж',`<kbd class="k2">${abilityKey(1)}</kbd> рывок. Поле на время закрыто.`];
    }
    if(t.stage==='done'&&this.guideAge>6){guide.classList.remove('show');return;}
    if(t.stage==='practice'&&this.guideAge>10&&abilityAge>=12){guide.classList.remove('show');return;}
    const signature=content.join('|');
    if(signature!==this.guideContent){setText($('guideKicker'),content[0]);setText($('guideTitle'),content[1]);$('guideText').innerHTML=content[2];this.guideContent=signature;}
    guide.classList.add('show');
  }
  showCombo(mult){setText($('comboVal'),'×'+Math.round(mult*100)/100);$('combo').classList.add('show');this.comboT=1.6;}
  failFeedback(hero,reason){
    const card=this.operators[hero].card;card.classList.remove('flash-fail');void card.offsetWidth;card.classList.add('flash-fail');
    if(reason==='slot')this.operatorNotices[hero]={text:'Дождитесь выпуска у напарника',t:1.7};
    else if(reason==='charge')this.operatorNotices[hero]={text:'Отпустите кнопку для подзарядки',t:1.7};
  }
  absorbedFeedback(hero){this.operatorNotices[hero]={text:'Погашен: напарник уже заряжен',t:1.8};}
}
