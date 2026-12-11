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
const HERO_NAMES=['Атлас','Вектор'];
let uiOnlineSeat=null;
const actionKey=id=>uiOnlineSeat===null&&id?'R Shift':'F';
const guideKey=id=>`<kbd class="k${id+1}">${actionKey(id)}</kbd>`;
const guideTurnKey=id=>`<kbd class="k${id+1}">${uiOnlineSeat===null&&id?', / .':'Q / E'}</kbd>`;
const guideName=id=>`<span class="k${id+1}">${HERO_NAMES[id]}</span>`;
const seconds=value=>(Math.ceil(Math.max(0,value)*10)/10).toFixed(1).replace('.',',')+' с';
const setText=(el,value)=>{const text=String(value);if(el.textContent!==text)el.textContent=text;};
const fraction=(value)=>Math.max(0,Math.min(1,value));
export class UI{
  constructor(sim,renderer,THREE){
    this.sim=sim;this.renderer=renderer;this.THREE=THREE;this.labelPool=[];
    this.onlineSeat=null;
    this.localControls=[...document.querySelectorAll('.pcard .pkeys,.help-controls,.pause-keys')].map(el=>({el,html:el.innerHTML}));
    this.projection=THREE?new THREE.Vector3():null;
    this.operators=sim.heroes.map(h=>{const i=h.id+1;return {
      card:$('card'+i),batteryLabel:$('batteryLabel'+i),battery:$('battery'+i),status:$('status'+i),
      payload:$('payloadLabel'+i),slot:$('slot'+i),time:$('releaseTime'+i),bar:$('releaseBar'+i),fill:$('releaseFill'+i),aim:$('aimState'+i)
    };});
    this.chargeTags=sim.heroes.map(h=>this.createChargeTag(h));
    for(let i=0;i<10;i++){const el=document.createElement('div');el.className='wlabel';el.style.display='none';$('labels').appendChild(el);this.labelPool.push({el,t:0,x:0,z:0,value:null});}
    for(const o of this.operators)o.slot.innerHTML=SLOT_ICONS.empty;
    $('btnHints').addEventListener('click',()=>this.toggleHelp());
    $('btnHintsClose').addEventListener('click',()=>this.toggleHelp(false));
    $('controlsHelp').addEventListener('keydown',event=>{if(this.helpOpen&&event.key==='Tab'){event.preventDefault();$('btnHintsClose').focus();}});
    this.reset();
  }
  setOnlineSeat(seat){
    this.onlineSeat=uiOnlineSeat=seat===0||seat===1?seat:null;
    this.guideContent='';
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
      document.querySelector('.help-controls').innerHTML=`<div><strong class="k${own+1}">ВЫ / ${HERO_NAMES[own].toUpperCase()}</strong><span><kbd>W A S D</kbd> движение</span><span><kbd>Q / E</kbd> ручной поворот</span><span><kbd>F</kbd> портал / выпуск</span></div><div><strong class="k${partner+1}">НАПАРНИК / ${HERO_NAMES[partner].toUpperCase()}</strong><span>Управляет в своём окне игры.</span><span>Вместе защищайте реактор.</span></div>`;
      document.querySelector('.pause-keys').innerHTML=`<kbd>W A S D</kbd> — движение и направление · <kbd>Q / E</kbd> — точный поворот<br><kbd>F</kbd> — портал / выпуск · <kbd>Esc</kbd> / <kbd>P</kbd> — общая пауза<br>Перезапуск доступен создателю комнаты. Выход в меню покидает комнату.`;
    }
  }
  reset(){
    this.toastT=this.comboT=this.bannerT=this.friendlyHintT=0;this.toastPriority=0;this.lastToast='';
    this.guideStep='';this.guideContent='';this.guideAge=0;this.lastSlot=['',''];
    this.operatorNotices=[null,null];
    $('hud').classList.remove('has-stored-shot');
    for(const id of ['toast','banner','combo','restartHold','contextGuide'])$(id).classList.remove('show');
    this.toggleHelp(false);
    for(const l of this.labelPool){l.t=0;l.value=null;l.el.style.display='none';}
    for(const tag of this.chargeTags){tag.el.hidden=true;tag.kind='';}
  }
  createChargeTag(h){
    const el=document.createElement('div');el.className='charge-tag';el.hidden=true;el.style.setProperty('--pc',`var(--p${h.id+1})`);
    el.setAttribute('role','group');el.setAttribute('aria-label',`${HERO_NAMES[h.id]}: снаряд готов к выпуску`);
    el.innerHTML='<i class="charge-leader" aria-hidden="true"></i><div class="charge-head"><span class="charge-icon" aria-hidden="true"></span><span class="charge-name"></span><strong class="charge-count" aria-hidden="true"></strong></div><div class="charge-command"><span class="charge-action"></span><kbd></kbd></div><div class="charge-lifetime" aria-hidden="true"><i></i></div>';
    $('chargeLabels').appendChild(el);
    return {el,icon:el.querySelector('.charge-icon'),name:el.querySelector('.charge-name'),count:el.querySelector('.charge-count'),action:el.querySelector('.charge-action'),key:el.querySelector('kbd'),fill:el.querySelector('.charge-lifetime i'),leader:el.querySelector('.charge-leader'),kind:''};
  }
  toggleHelp(show=!this.helpOpen){
    const changed=this.helpOpen!==show;
    if(changed&&show)this.helpPreviousFocus=document.activeElement;
    this.helpOpen=show;$('controlsHelp').hidden=!show;$('btnHints').setAttribute('aria-expanded',String(show));
    $('banner').classList.toggle('help-covered',show);
    if(show)$('contextGuide').classList.remove('show');
    if(changed)this.onHelp?.(show);
    if(changed&&show)$('btnHintsClose').focus({preventScroll:true});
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
    $('hud').classList.toggle('has-stored-shot',sim.heroes.some(h=>!!h.slot));
    this.updateChargeTags(playing);
    $('restartHold').classList.toggle('show',restartT>0);$('rhRing').style.setProperty('--rp',fraction(restartT/CFG.restartHold).toFixed(3));
    if(playing){this.guideAge+=rdt;this.tutorial();}
    else if(sim.room!==0||this.helpOpen)$('contextGuide').classList.remove('show');
  }
  updateOperator(h,rdt){
    const o=this.operators[h.id],key=actionKey(h.id),trace=h.slot?this.sim.releaseTrace(h):null,risk=trace?.risk,remote=this.onlineSeat!==null&&h.id!==this.onlineSeat;
    const warning=!!h.slot&&h.releaseT<=(CFG.hero.releaseWarning??1),aim=this.aimInfo(trace);
    o.card.classList.toggle('overheated',h.cooldown>0);o.card.classList.toggle('portal-active',h.active);o.card.classList.toggle('receiving',!!h.slot);o.card.classList.toggle('stunned',h.stun>0);o.card.classList.toggle('risk',!!risk);
    o.card.classList.toggle('charge-warning',warning);
    o.card.style.setProperty('--ch',fraction(h.charge).toFixed(3));
    setText(o.batteryLabel,h.cooldown>0?'Остывает':'Поле');setText(o.battery,h.cooldown>0?`${h.cooldown.toFixed(1).replace('.',',')} с`:Math.round(h.charge*100)+'%');
    let status='Готов к перехвату',state='ready',payload='ПОЛЕ ПЕРЕХВАТА';
    if(h.slot){
      payload=(PAYLOAD_NAMES[h.slot.kind]??'СНАРЯД')+(h.slot.combo?' ×'+Math.round((1+CFG.combo.per*h.slot.combo)*100)/100:'');
      status=h.stun>0?'Оглушён · таймер на паузе':risk==='hero'?'Напарник на линии огня':risk==='core'?'На линии — реактор':risk==='blast'?'Опасная зона взрыва':remote?(warning?'Скоро автовыпуск':'Напарник готовит выстрел'):h.actionHeld?'Отпустите '+key:warning?'Скоро автовыпуск':key+' — выпустить';
      state=risk||h.stun>0||warning?'warn':'incoming';
    }else if(h.stun>0){status='Стабилизация корпуса';state='warn';payload='ОГЛУШЕНИЕ';}
    else if(h.cooldown>0){status='Поле временно недоступно';state='warn';payload='ПЕРЕГРЕВ МОДУЛЯ';}
    else if(h.portalState==='release'){status=remote?'Напарник закрывает поле':'Отпустите '+key;state='warn';}
    else if(h.active){payload='ПОЛЕ АКТИВНО';status=h.charge<.25?'Поле истощено — отпустите':'Перехват активен';state=h.charge<.25?'warn':'ready';}
    else if(h.charge<.999){status='Поле восстанавливается';state='';}
    const notice=this.operatorNotices[h.id];
    if(notice){notice.t-=rdt;if(notice.t<=0)this.operatorNotices[h.id]=null;else if(!h.slot&&h.stun<=0&&h.cooldown<=0){status=notice.text;state='warn';}}
    setText(o.status,status);o.status.className='pstatus '+state;setText(o.payload,payload);
    setText(o.aim,aim.text);o.aim.className=aim.mode;
    o.time.hidden=!h.slot;
    if(h.slot){setText(o.time,seconds(h.releaseT));o.fill.style.width=(fraction(h.releaseT/CFG.hero.releaseDelay)*100)+'%';}else o.fill.style.width='0%';
    const kind=h.slot?.kind??'empty';if(this.lastSlot[h.id]!==kind){o.slot.innerHTML=SLOT_ICONS[kind]??SLOT_ICONS.empty;this.lastSlot[h.id]=kind;}
  }
  aimInfo(trace){
    return trace?.assisted?{text:'Доводка',mode:'assisted'}:{text:'Ручной',mode:'manual'};
  }
  updateChargeTags(playing){
    if(!this.renderer||!this.projection)return;
    const width=this.renderer.w<=600?148:166,height=52,margin=9,positions=[];
    // Keep world labels clear of fixed HUD bands, without measuring layout on
    // every frame. These sizes match the compact operator panels in styles.css.
    const safeTop=this.onlineSeat!==null||this.renderer.w<700||this.sim.emitter?.active?100:76;
    const safeBottom=this.renderer.w<700?212:124;
    const minY=safeTop+height,maxY=Math.max(minY,this.renderer.h-safeBottom);
    for(const h of this.sim.heroes){
      const tag=this.chargeTags[h.id];tag.el.hidden=!h.slot;
      if(!h.slot)continue;
      const warning=h.releaseT<=(CFG.hero.releaseWarning??1),stunned=h.stun>0;
      tag.el.classList.toggle('warning',warning);tag.el.classList.toggle('paused',!playing||stunned);
      const kind=h.slot.kind;
      if(tag.kind!==kind){tag.icon.innerHTML=SLOT_ICONS[kind]??SLOT_ICONS.orb;tag.kind=kind;}
      setText(tag.name,warning&&!stunned?'АВТО ЧЕРЕЗ':PAYLOAD_NAMES[kind]??'СНАРЯД');
      setText(tag.count,seconds(h.releaseT));
      const remote=this.onlineSeat!==null&&h.id!==this.onlineSeat;
      setText(tag.action,stunned?'ТАЙМЕР НА ПАУЗЕ':remote?'У НАПАРНИКА':h.actionHeld?'ОТПУСТИТЕ':'ВЫПУСТИТЬ');
      setText(tag.key,actionKey(h.id));tag.key.hidden=stunned||remote;
      tag.fill.style.transform=`scaleX(${fraction(h.releaseT/CFG.hero.releaseDelay).toFixed(4)})`;
      const mesh=this.renderer.heroMeshes?.[h.id],pos=mesh?.root.position??h;
      const v=this.projection.set(pos.x,2.2,pos.z).project(this.renderer.camera);
      const visible=v.z>=-1&&v.z<=1;tag.el.hidden=!visible;if(!visible)continue;
      const anchorX=(v.x*.5+.5)*this.renderer.w,anchorY=(-v.y*.5+.5)*this.renderer.h;
      positions.push({tag,anchorX,anchorY,x:Math.max(width/2+margin,Math.min(this.renderer.w-width/2-margin,anchorX)),y:Math.max(minY,Math.min(maxY,anchorY))});
    }
    // Both players can carry a charge. Keep the two small labels readable when
    // their chassis overlap, with fine leader lines preserving ownership.
    if(positions.length===2){
      const [a,b]=positions;
      if(Math.abs(a.x-b.x)<width+8&&Math.abs(a.y-b.y)<height+7){
        const left=a.anchorX<=b.anchorX?a:b,right=left===a?b:a;
        const centre=Math.max(width+margin+4,Math.min(this.renderer.w-width-margin-4,(a.x+b.x)/2));
        left.x=centre-(width+8)/2;right.x=centre+(width+8)/2;
      }
    }
    for(const p of positions){
      p.tag.el.style.left=p.x.toFixed(1)+'px';p.tag.el.style.top=p.y.toFixed(1)+'px';
      const leaderAbove=p.anchorY+7<p.y-height;
      const dx=p.anchorX-p.x,dy=p.anchorY+7-(leaderAbove?p.y-height:p.y);
      p.tag.leader.style.top=leaderAbove?'0':'100%';
      p.tag.leader.style.width=Math.hypot(dx,dy).toFixed(1)+'px';
      p.tag.leader.style.transform=`rotate(${Math.atan2(dy,dx)}rad)`;
    }
  }
  tutorial(){
    const sim=this.sim,guide=$('contextGuide'),t=sim.tutorial;
    if(!t||sim.room!==0||this.helpOpen){guide.classList.remove('show');return;}
    const practiceSpawned=t.practiceEnemyIds?.length??0;
    const guideStep=t.stage==='practice'?`practice:${practiceSpawned}:${t.practiceKills}`:t.stage;
    if(this.guideStep!==guideStep){this.guideStep=guideStep;this.guideAge=0;}
    const catcher=t.catcherId??0,receiver=t.loadedHeroId??t.receiverId??1;
    let content;
    switch(t.stage){
      case 'ready':content=['УЧЕБНЫЙ СЕКТОР · 01 / 05','Подтвердите готовность',`${guideName(0)} ${t.ready?.[0]?'готов':guideKey(0)} <span aria-hidden="true">·</span> ${guideName(1)} ${t.ready?.[1]?'готов':guideKey(1)}`];break;
      case 'catch':content=['ПЕРЕХВАТ · 02 / 05',`${HERO_NAMES[catcher]}, поймайте выстрел`,`${guideTurnKey(catcher)} — к врагу; держите ${guideKey(catcher)}.`];break;
      case 'release':{
        const h=sim.heroes[receiver];
        content=h?.slot?['ПРИЦЕЛ И ВЫПУСК · 03 / 05',`${HERO_NAMES[receiver]}, наведите линию`,h.actionHeld?`Отпустите ${guideKey(receiver)} и нажмите снова.`:`${guideTurnKey(receiver)} — прицел; ${guideKey(receiver)} — выпуск.`]:['ВЫПУСК · 03 / 05','Ответный снаряд в полёте','После попадания поменяйтесь ролями.'];break;
      }
      case 'swap':content=['СМЕНА РОЛЕЙ · 04 / 05','Теперь поменяйтесь ролями',`${guideName(catcher)} ловит с ${guideKey(catcher)}; ${guideName(receiver)} выпускает ${guideKey(receiver)}.`];break;
      case 'practice':{
        const cleared=t.practiceKills>=(t.practiceTotal??2);
        const title=cleared?'Подкрепление остановлено':practiceSpawned===0?'Подкрепление на подходе':practiceSpawned===1?(t.practiceKills?'Первый повержен — идёт второй':'Теперь противник движется'):t.practiceKills?'Остался ещё один стрелок':'Два подвижных стрелка';
        const instruction=cleared?'Готовьтесь двигаться дальше.':practiceSpawned===0?'Следующий стрелок будет двигаться.':practiceSpawned===1?(t.practiceKills?'Приготовьтесь к перехвату в отмеченной зоне.':'Второй придёт через 10 с или после победы над первым.'):t.practiceKills?'Поймайте и верните его выстрел.':'Один ловит, другой отвечает в выбранную цель.';
        content=['ЗАКРЕПЛЕНИЕ · 05 / 05',title,instruction];break;
      }
      case 'done':content=['ПЕРЕХВАТ ОСВОЕН','Вы готовы к следующему сектору','Ловите, наводите и выпускайте.'];break;
      default:guide.classList.remove('show');return;
    }
    if(t.waitingForClearLine&&t.stage==='catch')content=['ПЕРЕХВАТ · 02 / 05','Выйдите на свободную линию',`${guideName(catcher)}, обойдите препятствие и держите ${guideKey(catcher)}.`];
    if(this.onlineSeat!==null){
      const own=this.onlineSeat,other=1-own;
      if(t.stage==='ready')content=['УЧЕБНЫЙ СЕКТОР · 01 / 05',t.ready?.[own]?'Ждём напарника':'Подтвердите готовность',t.ready?.[own]?`${guideName(other)} ${t.ready?.[other]?'готов.':'ещё готовится.'}`:`Нажмите ${guideKey(own)} — свою кнопку портала.`];
      else if(t.stage==='catch')content=catcher===own?['ПЕРЕХВАТ · 02 / 05',t.waitingForClearLine?'Выйдите на свободную линию':'Поймайте встречный выстрел',`${guideTurnKey(own)} — к врагу; держите ${guideKey(own)}.`]:['ПЕРЕХВАТ · 02 / 05','Ждём перехвата напарника','Вы получите снаряд и ответите врагу.'];
      else if(t.stage==='release'&&sim.heroes[receiver]?.slot){
        const h=sim.heroes[receiver];
        content=receiver===own?['ПРИЦЕЛ И ВЫПУСК · 03 / 05','Наведите линию на врага',h.actionHeld?`Отпустите ${guideKey(own)} и нажмите снова.`:`${guideTurnKey(own)} — прицел; ${guideKey(own)} — выпуск.`]:['ПРИЦЕЛ И ВЫПУСК · 03 / 05','Ждём ответного выстрела','Освободите напарнику линию огня.'];
      }else if(t.stage==='swap')content=['СМЕНА РОЛЕЙ · 04 / 05',catcher===own?'Теперь ловите вы':'Теперь выпускаете вы',catcher===own?`Развернитесь к врагу и держите ${guideKey(own)}.`:`Дождитесь снаряда, наведитесь и нажмите ${guideKey(own)}.`];
    }
    if(t.stage==='done'&&this.guideAge>6){guide.classList.remove('show');return;}
    if(t.stage==='practice'&&this.guideAge>10){guide.classList.remove('show');return;}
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
