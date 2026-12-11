import { CFG } from './config.js';
import { LEVELS } from './levels.js';
export const $=id=>document.getElementById(id);
const SLOT_ICONS={
  orb:`<svg viewBox="0 0 24 24" fill="none"><path d="m12 4 7 8-7 8-7-8Z" stroke="currentColor" stroke-width="1.3"/><path d="m12 8 3.5 4-3.5 4-3.5-4Z" fill="currentColor"/></svg>`,
  bomb:`<svg viewBox="0 0 24 24" fill="none"><path d="M8 5h8l3 4v9l-3 2H8l-3-2V9Z" stroke="currentColor" stroke-width="1.4"/><path d="M5 11h14M5 15h14M10 5V2h4v3" stroke="currentColor" stroke-width="1.3"/></svg>`,
  barrel:`<svg viewBox="0 0 24 24" fill="none"><path d="M6 4h12v16H6Z" stroke="currentColor" stroke-width="1.4"/><path d="M6 8h12M6 16h12M9 4v16m6-16v16" stroke="currentColor" stroke-width="1.1"/></svg>`,
  empty:`<svg viewBox="0 0 24 24" fill="none"><path d="M8 3H4v18h4m8-18h4v18h-4M8 7h8v10H8Z" stroke="currentColor" stroke-width="1.3"/><path d="M11 10h2v4h-2Z" fill="currentColor"/></svg>`
};
const PAYLOAD_NAMES={orb:'СФЕРА',bomb:'БОМБА',barrel:'КОНТЕЙНЕР'};
const GUIDES=[
  ['ПОЗИЦИЯ / 01','Займите позиции у реактора','<span class="k1">W A S D</span> — Атлас <span aria-hidden="true">·</span> <span class="k2">↑ ← ↓ →</span> — Вектор'],
  ['ПЕРЕХВАТ / 02','Откройте поле перед попаданием','<kbd class="k1">F</kbd> / <kbd class="k2">R Shift</kbd> — удерживать. Отпустите после перехвата.'],
  ['ПЕРЕХВАТ / 02','Разверните поле навстречу огню','Встречный снаряд перейдёт в модуль напарника.'],
  ['ОТВЕТНЫЙ ОГОНЬ / 03','Освободите линию выпуска','Напарник выпускает заряд через <b>0,42 с</b>. На пути не должно быть команды и реактора.'],
  ['НАВОДКА / 04','Управляйте направлением корпуса','<kbd class="k1">Q / E</kbd> и <kbd class="k2">, / .</kbd> — поворот на месте. Повторный перехват усиливает снаряд.']
];
const setText=(el,value)=>{const text=String(value);if(el.textContent!==text)el.textContent=text;};
const fraction=(value)=>Math.max(0,Math.min(1,value));
export class UI{
  constructor(sim,renderer,THREE){
    this.sim=sim;this.renderer=renderer;this.THREE=THREE;this.labelPool=[];
    this.projection=THREE?new THREE.Vector3():null;
    this.operators=sim.heroes.map(h=>{const i=h.id+1;return {
      card:$('card'+i),batteryLabel:$('batteryLabel'+i),battery:$('battery'+i),status:$('status'+i),
      payload:$('payloadLabel'+i),slot:$('slot'+i),time:$('releaseTime'+i),bar:$('releaseBar'+i),fill:$('releaseFill'+i)
    };});
    for(let i=0;i<10;i++){const el=document.createElement('div');el.className='wlabel';el.style.display='none';$('labels').appendChild(el);this.labelPool.push({el,t:0,x:0,z:0,value:null});}
    for(const o of this.operators)o.slot.innerHTML=SLOT_ICONS.empty;
    $('btnHints').addEventListener('click',()=>this.toggleHelp());
    $('btnHintsClose').addEventListener('click',()=>this.toggleHelp(false));
    this.reset();
  }
  reset(){
    this.toastT=this.comboT=this.bannerT=this.friendlyHintT=0;this.toastPriority=0;this.lastToast='';
    this.tutStep=0;this.tutDone=false;this.guideStep=-1;this.guideAge=0;this.lastSlot=['',''];
    this.operatorNotices=[null,null];
    for(const id of ['toast','banner','combo','restartHold','contextGuide'])$(id).classList.remove('show');
    this.toggleHelp(false);
    for(const l of this.labelPool){l.t=0;l.value=null;l.el.style.display='none';}
  }
  toggleHelp(show=!this.helpOpen){
    const changed=this.helpOpen!==show;
    this.helpOpen=show;$('controlsHelp').hidden=!show;$('btnHints').setAttribute('aria-expanded',String(show));
    if(show)$('contextGuide').classList.remove('show');
    if(changed)this.onHelp?.(show);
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
    this.toast(target==='core'?'Ответный огонь повредил <b>реактор</b>. Измените направление выпуска.':'Ответный огонь повредил <b>команду</b>. Освободите линию или перехватите снаряд.',true,3.2,{title:'ОПАСНАЯ ЛИНИЯ ОГНЯ',priority:4});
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
    const hpF=sim.core.hp/sim.core.max,teamF=sim.team.hp/sim.team.max;
    $('coreFill').style.width=(hpF*100)+'%';$('coreWrap').classList.toggle('low',hpF<=.3);setText($('coreNum'),Math.ceil(sim.core.hp));
    $('teamFill').style.width=(teamF*100)+'%';$('teamWrap').classList.toggle('low',teamF<=.3);setText($('teamNum'),Math.ceil(sim.team.hp));
    setText($('coreDetail'),hpF<=.3?'Критическая целостность':'Целостность узла');setText($('teamDetail'),teamF<=.3?'Критический запас':'Общий запас прочности');
    const hazard=$('hazardStatus');hazard.hidden=!sim.emitter?.active;
    setText(hazard,sim.emitter?.aim?'Излучатель готовит выстрел':'Аварийный излучатель активен');
    const def=LEVELS[sim.room];
    setText($('roomNum'),`СЕКТОР ${String(sim.room+1).padStart(2,'0')} / ${String(LEVELS.length).padStart(2,'0')}`);setText($('roomName'),def.name);
    setText($('waveMeta'),sim.phase==='intermission'?'Сектор защищён':`Волна ${Math.max(1,sim.waveIndex)} / ${def.waves.length}`);
    setText($('threatCount'),String(sim.enemies.filter(e=>!e.dead).length+sim.spawnQueue.filter(s=>!s.done&&s.t<=CFG.spawnTelegraph).length).padStart(2,'0'));
    const pips=$('wavePips');
    if(pips.childElementCount!==def.waves.length){pips.innerHTML='';for(let i=0;i<def.waves.length;i++){const p=document.createElement('div');p.className='pip';pips.appendChild(p);}}
    [...pips.children].forEach((p,i)=>{p.className='pip'+(i<sim.waveIndex-1||(sim.phase!=='combat'&&i<sim.waveIndex)?' done':i===sim.waveIndex-1&&(sim.enemies.length>0||sim.spawnQueue.length>0)?' now':i<sim.waveIndex?' done':'');});
    for(const h of sim.heroes)this.updateOperator(h,rdt);
    $('restartHold').classList.toggle('show',restartT>0);$('rhRing').style.setProperty('--rp',fraction(restartT/CFG.restartHold).toFixed(3));
    if(playing){this.guideAge+=rdt;this.tutorial();}
    else if(sim.room!==0||this.helpOpen)$('contextGuide').classList.remove('show');
  }
  updateOperator(h,rdt){
    const o=this.operators[h.id],key=h.id?'R Shift':'F',risk=h.slot?this.sim.releaseTrace(h).risk:null;
    o.card.classList.toggle('overheated',h.cooldown>0);o.card.classList.toggle('portal-active',h.active);o.card.classList.toggle('receiving',!!h.slot);o.card.classList.toggle('stunned',h.stun>0);o.card.classList.toggle('risk',!!risk);
    o.card.style.setProperty('--ch',fraction(h.charge).toFixed(3));
    setText(o.batteryLabel,h.cooldown>0?'Охлаждение':'Заряд');setText(o.battery,h.cooldown>0?`${h.cooldown.toFixed(1).replace('.',',')} с`:Math.round(h.charge*100)+'%');
    let status='Готов к перехвату',state='ready',payload='ПОЛЕ ПЕРЕХВАТА';
    if(h.slot){
      payload=PAYLOAD_NAMES[h.slot.kind]+' / ВЫПУСК'+(h.slot.combo?' ×'+Math.round((1+CFG.combo.per*h.slot.combo)*100)/100:'');
      status=risk==='hero'?'Линию перекрывает напарник':risk==='core'?'На линии огня — реактор':risk==='blast'?'Опасная зона взрыва':h.stun>0?'Оглушение — выпуск продолжается':'По направлению корпуса';state=risk||h.stun>0?'warn':'incoming';
    }else if(h.stun>0){status='Стабилизация корпуса';state='warn';payload='ОГЛУШЕНИЕ';}
    else if(h.cooldown>0){status='Поле временно недоступно';state='warn';payload='ПЕРЕГРЕВ МОДУЛЯ';}
    else if(h.portalState==='release'){status='Отпустите '+key;state='warn';}
    else if(h.active){payload='ПОЛЕ АКТИВНО';status=h.charge<.25?'Низкий заряд — закройте поле':'Приём встречных снарядов';state=h.charge<.25?'warn':'ready';}
    else if(h.charge<.999){status='Восстановление заряда';state='';}
    const notice=this.operatorNotices[h.id];
    if(notice){notice.t-=rdt;if(notice.t<=0)this.operatorNotices[h.id]=null;else if(!h.slot&&h.stun<=0&&h.cooldown<=0){status=notice.text;state='warn';}}
    setText(o.status,status);o.status.className='pstatus '+state;setText(o.payload,payload);
    o.time.hidden=!h.slot;
    if(h.slot){setText(o.time,Math.max(0,h.releaseT).toFixed(2).replace('.',',')+' с');o.fill.style.width=(fraction(1-h.releaseT/CFG.hero.releaseDelay)*100)+'%';}else o.fill.style.width='0%';
    const kind=h.slot?.kind??'empty';if(this.lastSlot[h.id]!==kind){o.slot.innerHTML=SLOT_ICONS[kind]??SLOT_ICONS.empty;this.lastSlot[h.id]=kind;}
  }
  tutorial(){
    const sim=this.sim,guide=$('contextGuide');
    if(this.tutDone||sim.room!==0||this.helpOpen){guide.classList.remove('show');return;}
    if(this.tutStep===0&&sim.time>3)this.tutStep=1;
    if(this.tutStep===1&&sim.heroes.some(h=>h.active))this.tutStep=2;
    if(this.tutStep===2&&sim.stats.catches>0)this.tutStep=3;
    if(this.tutStep===3&&sim.stats.kills>0)this.tutStep=4;
    if(this.guideStep!==this.tutStep){
      const content=GUIDES[this.tutStep];if(!content)return;
      setText($('guideKicker'),content[0]);setText($('guideTitle'),content[1]);$('guideText').innerHTML=content[2];this.guideStep=this.tutStep;this.guideAge=0;
    }
    if(this.tutStep===4&&this.guideAge>7){this.tutDone=true;guide.classList.remove('show');return;}
    guide.classList.add('show');
  }
  showCombo(mult){setText($('comboVal'),'×'+Math.round(mult*100)/100);$('combo').classList.add('show');this.comboT=1.6;}
  failFeedback(hero,reason){
    const card=this.operators[hero].card;card.classList.remove('flash-fail');void card.offsetWidth;card.classList.add('flash-fail');
    if(reason==='slot')this.operatorNotices[hero]={text:'Дождитесь выпуска у напарника',t:1.7};
    else if(reason==='charge')this.operatorNotices[hero]={text:'Отпустите кнопку для подзарядки',t:1.7};
  }
}
