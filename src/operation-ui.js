import { getOperationPresentation, getOperationKey, operationHudInsets, placeOperationPrompt, projectOperationObstacles } from './operation-presentation.js';

const OPERATION_NAMES=['Атлас','Вектор'];
const OPERATION_KICKERS={arriving:'ПРИБЫТИЕ',setup:'ПОДГОТОВКА',working:'ОПЕРАЦИЯ',boarding:'ОТПРАВЛЕНИЕ',departing:'В ПУТИ',complete:'СТОЯНКА ПРОЙДЕНА'};

function operationHint(sim,art,actions,onlineSeat,blocked){
  const op=sim.operation,t=sim.tutorial;
  switch(op.phase){
    case 'arriving':return 'Дождитесь остановки и высадки.';
    case 'setup':{
      if(actions.some((action,i)=>action.canInteract&&(onlineSeat===null||i===onlineSeat)))return 'Пульт готов. Нажмите кнопку у панели.';
      if(actions.some(action=>action.canInteract))return 'Напарник у пульта.';
      return 'Подойдите к подсвеченной панели сборщика.';
    }
    case 'working':{
      if(op.task?.relays?.some(r=>!r.active))return art.hint;
      if(op.task?.kind==='relays')return 'Реле включены. Прикрывайте сборщик.';
      if(op.task?.kind==='launch')return op.task.complete?'Прикрывайте запуск.':op.task.clamps[0].locked?'Дождитесь открытия стопора.':'Верните снаряд в стопор.';
      if(blocked)return 'Нужен возвращённый снаряд.';
      if(art.kind!=='lesson'||!t?.active)return art.hint;
      if(t.stage!=='practice')return `${OPERATION_NAMES[t.catcherId]} ловит → ${OPERATION_NAMES[t.receiverId]} отвечает`;
      // The second arrival can move forward after a kill. Read the actual queue.
      const next=sim.spawnQueue.find(s=>s.followPrevious&&s.previousEnemyId!==undefined&&!s.done);
      if(next)return `Второй стрелок через ${Math.max(1,Math.ceil(next.t))} с`;
      return `Подвижные цели · устранено ${t.practiceKills} из ${t.practiceTotal}`;
    }
    case 'boarding':return 'Каждый подтверждает посадку на своей метке.';
    case 'departing':return op.transportStage==='board'?'Занимаем места на сборщике.':art.kind==='install'?'Сборщик доставляет команду к кораблю.':'Команда на борту. Покидаем стоянку.';
    default:return '';
  }
}

// Read-only presentation. Every click becomes an ordinary fixed-step input;
// neither the DOM nor a render timer can start, finish or reward an operation.
export class OperationUI{
  constructor({sim,onAction,renderer=null,THREE=null}){
    this.sim=sim;this.onAction=onAction;this.visible=false;this.onlineSeat=null;this.presented=null;
    this.renderer=renderer;this.projection=THREE?new THREE.Vector3():null;
    const el=id=>document.getElementById(id);
    this.root=el('operationStatus');this.kicker=el('operationKicker');this.title=el('operationTitle');
    this.hint=el('operationHint');this.progress=el('operationProgress');this.fill=el('operationProgressFill');
    this.value=el('operationProgressValue');this.meters=el('operationMeters');this.task=el('operationTask');
    this.shield=el('operationShield');this.banner=el('banner');
    this.clampsRoot=el('operationClamps');this.clampIndicators=['A','B'].map(label=>({label,el:el('operationClamp'+label)}));
    this.crew=[0,1].map(seat=>({
      root:el('operationActions'+seat),interact:el('operationInteract'+seat),support:el('operationSupport'+seat),
      key:el('operationInteractKey'+seat),label:el('operationInteractLabel'+seat),supportKey:el('operationSupportKey'+seat),
      supportLabel:el('operationSupportLabel'+seat),note:el('operationCrewNote'+seat)
    }));
    this.crew.forEach((crew,seat)=>{
      crew.interact.dataset.seat=String(seat);
      crew.interact.addEventListener('click',event=>{this.command(seat,'interact');if(event.detail>0)crew.interact.blur();});
      crew.support.addEventListener('click',event=>{this.command(seat,'support');if(event.detail>0)crew.support.blur();});
    });
    // The existing command buttons have one identity and one event handler.
    // Move them into world-anchored groups instead of duplicating actions in HUD.
    this.contextLayer=document.createElement('div');this.contextLayer.className='operation-context-layer';
    this.contextLayer.setAttribute('id','operationContexts');el('hud').appendChild(this.contextLayer);
    const makeContext=seats=>{
      const root=document.createElement('div');root.className='operation-context';root.hidden=true;
      root.setAttribute('role','group');
      const line=document.createElement('i');line.className='operation-context-leader';line.setAttribute('aria-hidden','true');
      const label=document.createElement('span');label.className='operation-context-label';
      const buttons=document.createElement('div');buttons.className='operation-context-keys';
      root.append(line,label,buttons);this.contextLayer.appendChild(root);
      return {root,line,label,buttons,seats};
    };
    this.contexts=[makeContext([0,1]),makeContext([0]),makeContext([1])];
    this.reset();
  }
  reset(){
    this.visible=false;this.presented=null;this.root.hidden=true;
    this.banner?.classList.remove('operation-covered');this.shield.hidden=true;
    for(const crew of this.crew)crew.root.hidden=crew.support.hidden=true;
    for(const context of this.contexts??[])context.root.hidden=true;
  }
  command(seat,kind){
    const sim=this.sim,shown=this.presented,op=sim.operation;
    if(!this.visible||!shown||sim.phase!=='combat'||!op||shown.roomVersion!==sim.roomVersion||shown.revision!==op.revision||shown.phase!==op.phase)return false;
    if((seat!==0&&seat!==1)||(this.onlineSeat!==null&&seat!==this.onlineSeat))return false;
    const action=sim.getOperationAction(seat);
    if(kind==='interact'){
      if(!action.canInteract||action.interaction!==shown.interactions[seat])return false;
    }else if(kind==='support'){
      if(!action.canSupport)return false;
    }else return false;
    this.onAction(seat,kind,{roomVersion:shown.roomVersion,revision:shown.revision});
    return true;
  }
  update({visible,onlineSeat=null}={}){
    const sim=this.sim,op=sim.operation;
    this.visible=!!(visible&&sim.phase==='combat'&&op&&sim.operationsEnabled!==false);
    this.onlineSeat=onlineSeat;
    if(!this.visible){this.reset();return;}
    this.root.hidden=false;this.banner?.classList.add('operation-covered');
    this.root.classList.toggle('is-working',op.phase==='working');
    this.root.classList.toggle('is-boarding',op.phase==='boarding');
    this.root.classList.toggle('is-online',onlineSeat!==null);
    const art=getOperationPresentation(sim),lesson=art.kind==='lesson';
    const clamps=op.task?.clamps?.filter(c=>!c.locked)??[],removed=clamps.filter(clamp=>clamp.remainingHits<=0).length;
    const pendingRelays=op.task?.relays?.filter(r=>!r.active)??[];
    const pendingClamps=clamps.length>0&&removed<clamps.length;
    this.root.classList.toggle('has-task',clamps.length>0);this.root.classList.toggle('task-complete',clamps.length>0&&!pendingClamps);
    const amount=Math.max(0,Math.min(100,Math.floor((op.progress??0)*100)));
    const remaining=clamps.map((clamp,index)=>clamp.remainingHits>0?String.fromCharCode(65+index):null).filter(Boolean);
    const overdue=sim.run?.act===1&&op.phase==='working'&&!lesson&&op.workElapsed>=sim.getEncounter().objective.duration;
    const blocked=sim.run?.act===1?overdue:(pendingClamps||pendingRelays.length>0)&&amount>=85;
    const taskHint=overdue&&op.task?.complete?'Освободите точку входа':
      pendingRelays.length===2?'Включите оба реле':
      pendingRelays.length?`${OPERATION_NAMES[pendingRelays[0].seat]} · включите реле`:
      op.task?.clamps?.[0]?.locked?`Стопор откроется через ${Math.ceil(21-op.workElapsed)} с`:
      !pendingClamps?art.title:op.task.kind==='launch'?'Сбейте стопор ответом':
      clamps.length===1?'Сбейте крепление ответом':remaining.length===1?`Снимите крепление ${remaining[0]}`:'Снимите крепления A и B';
    this.root.dataset.kind=art.kind;
    this.root.dataset.phase=op.phase;
    this.root.classList.toggle('incoming',lesson&&sim.tutorial?.stage==='practice'&&sim.spawnQueue.some(s=>s.followPrevious&&s.previousEnemyId!==undefined&&s.t<=4));
    this.kicker.textContent=OPERATION_KICKERS[op.phase]??'ОПЕРАЦИЯ';
    this.title.textContent=op.phase==='arriving'?(op.transportStage==='unload'?'Высадка команды':'Сборщик занимает позицию'):op.phase==='setup'?art.setup:op.phase==='working'?taskHint:op.phase==='boarding'?art.ready:op.phase==='departing'?(op.transportStage==='board'?'Команда садится':art.depart):'Стоянка пройдена';
    const actions=this.crew.map((_,seat)=>sim.getOperationAction(seat));
    this.root.classList.toggle('at-console',op.phase==='setup'&&actions.some((a,i)=>a.canInteract&&(onlineSeat===null||i===onlineSeat)));
    const hint=operationHint(sim,art,actions,onlineSeat,blocked);
    if(this.hint.textContent!==hint)this.hint.textContent=hint;
    this.root.classList.toggle('task-blocked',blocked);
    this.progress.hidden=lesson||!['working','boarding','departing'].includes(op.phase)||!!(blocked&&sim.run?.act===1);
    this.progress.setAttribute('aria-valuenow',String(amount));this.fill.style.width=amount+'%';
    this.progress.setAttribute('aria-label',art.title);
    this.progress.setAttribute('aria-valuetext',blocked?`${amount} процентов. ${taskHint}.`:`${amount} процентов`);
    this.value.textContent=op.phase==='working'?amount+'%':'100%';
    this.task.hidden=!clamps.length||!['setup','working','boarding'].includes(op.phase);
    this.task.textContent=`Крепления ${removed}/${clamps.length}${pendingClamps?'':' · сняты'}`;
    this.task.setAttribute('aria-label',`Снято креплений: ${removed} из ${clamps.length}`);
    if(this.clampsRoot){
      this.clampsRoot.hidden=this.task.hidden;
      for(const [index,indicator] of this.clampIndicators.entries()){
        if(!indicator.el)continue;
        const target=clamps[index],released=!!target&&target.remainingHits<=0;
        indicator.el.hidden=!target;indicator.el.dataset.state=released?'released':'intact';
        const description=`Крепление ${indicator.label}: ${released?'снято':'держит деталь'}`;
        indicator.el.setAttribute('aria-label',description);indicator.el.title=description;
      }
    }
    this.meters.hidden=this.progress.hidden&&this.task.hidden;
    const shield=op.shield??{t:0,cooldown:0,duration:8,cooldownDuration:24};
    const active=shield.t>0,cooling=shield.cooldown>0;
    this.shield.hidden=!['working','boarding'].includes(op.phase);
    this.shield.dataset.state=active?'active':cooling?'cooldown':'ready';
    this.shield.dataset.time=active?Math.ceil(shield.t)+' с':cooling?Math.ceil(shield.cooldown)+' с':'';
    const owner=OPERATION_NAMES[shield.activatedBy];
    this.shield.textContent=active?`Общий щит · ${Math.ceil(shield.t)} с${owner?' · '+owner:''}`:cooling?`Щит через ${Math.ceil(shield.cooldown)} с`:'Общий щит готов';
    this.shield.title=`Один щит на двоих. Стартует по прицелу активировавшего, затем вращается. Поглощает входящие снаряды. Восстановление ${shield.cooldownDuration??24} с после окончания. Таран и возникший взрыв не блокирует.`;
    const interactions=[];
    this.crew.forEach((crew,seat)=>{
      const action=actions[seat],own=onlineSeat===null||onlineSeat===seat;
      const interactive=['setup','working','boarding'].includes(op.phase);
      interactions[seat]=action.interaction;
      crew.root.hidden=!interactive||op.phase==='setup'||sim.heroes[seat].downed;
      crew.interact.hidden=!own||!action.canInteract||!interactive;
      crew.support.hidden=!own||crew.root.hidden;
      crew.interact.disabled=!action.canInteract;crew.support.disabled=!action.canSupport;
      crew.key.textContent=getOperationKey(seat,onlineSeat);
      crew.supportKey.textContent=onlineSeat===null&&seat===1?'Enter':'G';
      crew.supportLabel.textContent=active?`${Math.ceil(shield.t)} с защиты`:cooling?`Через ${Math.ceil(shield.cooldown)} с`:'Общий щит';
      crew.label.textContent=action.interaction==='relay'?'Включить реле':action.interaction==='sentry'?'Зарядить турель':
        op.phase==='setup'?art.action:op.boarded?.[seat]?'Отменить готовность':'На борт';
      crew.interact.setAttribute('aria-pressed',String(!!op.boarded?.[seat]));
      crew.interact.setAttribute('aria-label',`${OPERATION_NAMES[seat]}: ${crew.label.textContent} (${crew.key.textContent})`);
      crew.interact.title=`${OPERATION_NAMES[seat]} — ${crew.label.textContent}`;
      crew.support.setAttribute('aria-label',`${OPERATION_NAMES[seat]}: ${active?'общий щит активен':cooling?'общий щит восстанавливается':'включить общий щит по направлению своего прицела'}`);
      crew.support.title=active?'Щит уже защищает команду':cooling?`Общий щит будет готов через ${Math.ceil(shield.cooldown)} с`:action.supportReason||action.reason||'Из любой точки арены. Начальная сторона — ваш прицел, затем дуга вращается.';
      crew.note.hidden=op.phase!=='boarding';
      if(op.phase==='setup')crew.note.textContent='';
      else if(op.phase==='boarding'){
        crew.note.textContent=op.boarded?.[seat]?(own?'Готов · ждите':'Готов'):!own?(action.canInteract?'У метки':'Ждём посадки'):action.canInteract?'На борт':!op.inputArmed[seat]?'Отпустите кнопку':'К своей метке';
        crew.note.title=op.boarded?.[seat]?'Оставайтесь у метки до посадки напарника.':action.reason||'Подтвердите посадку у своей метки.';
      }
      else crew.note.textContent=active?'Поглощает снаряды, но не таран и взрывы':cooling?'Порталы работают во время восстановления':action.canSupport?'Сначала по вашему прицелу, затем ↻':action.supportReason||action.reason||'Общий щит временно недоступен';
    });
    this.presented={roomVersion:sim.roomVersion,revision:op.revision,phase:op.phase,interactions};
    this.updateContexts(art);
  }

  updateContexts(art){
    const op=this.sim.operation,anchors=this.sim.getLevel().operation;
    for(const context of this.contexts)context.root.hidden=true;
    if(!['setup','working','boarding'].includes(op.phase))return;
    if(!this.crew.some(crew=>!crew.interact.hidden))return;
    const {occupied,lines}=this.renderer&&this.projection
      ?projectOperationObstacles(this.renderer,this.projection,this.sim):{occupied:[],lines:[]};
    const remember=element=>{
      if(!element||element.hidden||!element.getBoundingClientRect)return;
      if(['toast','combo','restartHold'].includes(element.id)&&!element.classList.contains('show'))return;
      const rect=element.getBoundingClientRect();if(rect.width&&rect.height)occupied.push({x:rect.x,y:rect.y,width:rect.width,height:rect.height});
    };
    for(const id of ['operationStatus','card1','card2','toast','combo','restartHold'])remember(document.getElementById(id));
    const guide=document.getElementById('contextGuide');if(guide?.classList.contains('show'))remember(guide);
    for(const tag of document.getElementById('chargeLabels')?.children??[])remember(tag);
    for(const [seat,crew] of this.crew.entries()){
      const context=op.phase==='setup'?this.contexts[0]:this.contexts[seat+1];
      if(crew.interact.parentNode!==context.buttons)context.buttons.appendChild(crew.interact);
    }
    for(const [index,context] of this.contexts.entries()){
      const relevant=op.phase==='setup'?index===0:index>0;
      if(!relevant||!context.seats.some(seat=>!this.crew[seat].interact.hidden))continue;
      const seat=index-1,anchor=index===0?anchors.console:op.phase==='boarding'?anchors.boarding[seat]:
        this.presented.interactions[seat]==='relay'?anchors.relays[seat]:anchors.dock;
      context.label.textContent=index===0?art.action:op.boarded?.[seat]?'Готов · отменить':this.crew[seat].label.textContent;
      context.root.dataset.seat=index===0?'shared':String(seat);
      context.root.dataset.ready=String(index>0&&!!op.boarded?.[seat]);
      context.root.setAttribute('aria-label',context.label.textContent);
      context.root.hidden=false;
      if(!this.renderer||!this.projection)continue;
      const vector=this.projection.set(anchor.x,index===0?.65:.12,anchor.z).project(this.renderer.camera);
      if(vector.z<-1||vector.z>1){context.root.hidden=true;continue;}
      const point={x:(vector.x*.5+.5)*this.renderer.w,y:(-vector.y*.5+.5)*this.renderer.h};
      const box=context.root.getBoundingClientRect(),width=box.width||240,height=box.height||38;
      const bounds=operationHudInsets(this.renderer.w,this.renderer.h,this.onlineSeat!==null);
      const placement=placeOperationPrompt(point,width,height,{width:this.renderer.w,height:this.renderer.h,...bounds},occupied,lines);
      context.root.style.left=placement.x.toFixed(1)+'px';context.root.style.top=placement.y.toFixed(1)+'px';
      const start={x:placement.x+width/2,y:placement.y+height/2},dx=point.x-start.x,dy=point.y-start.y;
      context.line.style.width=Math.hypot(dx,dy).toFixed(1)+'px';context.line.style.transform=`rotate(${Math.atan2(dy,dx)}rad)`;
      occupied.push(placement);
    }
  }
}
