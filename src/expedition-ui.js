import { moduleDiagram } from './module-diagram.js';
import { mapLandmark } from './map-landmarks.js';
import { mapPlan } from './map-plan.js';
import { mapTerrain } from './map-terrain.js';
import { PARTS, RUN_NODES, RUN_REPAIR, RUN_TRAVEL_TIME, getRunNode, getRunChoices, getRunProgress, getRunRouteLength, getRunRepair } from './run.js';
import { getUpgradeDef, getPendingUpgradeOffers } from './upgrades.js';

const EXPEDITION_CREW=['Атлас','Вектор'];
const EXPEDITION_RISK=['','Небольшой риск','Средний риск','Высокий риск','Последний рубеж'];
export const EXPEDITION_START_ID='crash';
const expeditionText=(element,value)=>{const text=String(value);if(element&&element.textContent!==text)element.textContent=text;};
const expeditionPartName=id=>PARTS.find(part=>part.id===id)?.name??'Деталь корабля';
const expeditionHP=new Intl.NumberFormat('ru-RU',{maximumFractionDigits:2}).format;
const expeditionRewardText=reward=>{
  const items=[];
  if(reward?.part)items.push(expeditionPartName(reward.part));
  if(reward?.scrap>0)items.push('+'+reward.scrap+' лома');
  if(reward?.coreRepair>0)items.push('сборщик +'+expeditionHP(reward.coreRepair));
  if(reward?.heroRepair){
    reward.heroRepair.forEach((amount,i)=>{if(amount>0)items.push(EXPEDITION_CREW[i]+' +'+expeditionHP(amount));});
  }else if(reward?.teamRepair>0)items.push('до +'+expeditionHP(reward.teamRepair)+' на двоих');
  return items.join(' · ');
};
const mapReward=node=>{
  if(node.final)return 'Покинуть планету';
  const {scrap,part,teamRepair,coreRepair}=node.reward;
  const lines=['Лом × '+scrap];
  if(part)lines.push(expeditionPartName(part));
  if(coreRepair)lines.push('Сборщик до +'+coreRepair);
  if(teamRepair)lines.push('Роботы до +'+teamRepair+' на двоих');
  return lines.join('\n');
};
const expeditionKind=node=>node.id===EXPEDITION_START_ID?'signal':node.final?'launch':node.reward?.part??(node.reward?.coreRepair?'repair':'scrap');
const EXPEDITION_KIND_NAMES={signal:'Первый сигнал',power:'Силовой модуль',repair:'Ремонтная операция',scrap:'Запас лома',navigation:'Навигационный блок',launch:'Возвращение к кораблю'};
const EXPEDITION_MAP_STATE={
  start:['','Старт'],current:['','Вы здесь'],visited:['✓','Пройдено'],
  available:['','Доступно'],selected:['✓','Выбрано'],future:['','Впереди'],bypassed:['','Обойдён']
};
const EXPEDITION_ICON_PATHS={
  signal:['M16 12v8m-4-4h8','M9 9a10 10 0 0 0 0 14m14-14a10 10 0 0 1 0 14','M5 5a16 16 0 0 0 0 22m22-22a16 16 0 0 1 0 22'],
  power:['M11 5h10v3h4v19H7V8h4Z','m18 11-6 7h5l-3 6'],
  repair:['M20 5a7 7 0 0 0-8 9L5 21a4 4 0 0 0 6 6l7-7a7 7 0 0 0 9-8l-5 5-6-6Z'],
  scrap:['m5 12 11-6 11 6-11 6Z','M5 18l11 6 11-6M5 24l11 6 11-6'],
  navigation:['M16 4 28 16 16 28 4 16Z','m20 12-3 7-5 1 3-7Z','M16 1v3m0 24v3M1 16h3m24 0h3'],
  launch:['M12 20V12l4-8 4 8v8Z','m12 13-6 7v5l6-3m8-9 6 7v5l-6-3M13 26l3 4 3-4','M14 13h4'],
  piercer:['M4 16h24m-6-6 6 6-6 6','M10 6v7m0 6v7M17 6v7m0 6v7'],
  splitter:['M4 16h9l12-9m-12 9 12 9','M20 6h6v6M20 26h6v-6'],
  radiator:['M6 9h20v18H6ZM9 13h14M9 17h14M9 21h14','M10 4v5m6-5v5m6-5v5'],
  armor_plate:['m16 4 11 4v10L16 28 5 18V8Z','m11 16 4 4 7-8'],
  atlas_wide:['M6 16h8','M17 8a12 12 0 0 1 0 16M22 4a18 18 0 0 1 0 24','m11 12 4 4-4 4'],
  atlas_long:['M4 16h8m-4-4 4 4-4 4','M21 7a10 10 0 1 1-7 3M21 7v9l5 3'],
  vector_double:['m3 9 7 7-7 7m9-14 7 7-7 7m9-14 7 7-7 7'],
  vector_long:['M4 16h23m-8-8 8 8-8 8','M4 8h7M4 24h7']
};
const expeditionSvg=(name,attrs={})=>{
  const element=document.createElementNS('http://www.w3.org/2000/svg',name);
  for(const [key,value] of Object.entries(attrs))element.setAttribute(key,String(value));
  return element;
};
const expeditionIcon=kind=>{
  const svg=expeditionSvg('svg',{viewBox:'0 0 32 32',fill:'none','aria-hidden':'true','stroke-width':1.7,stroke:'currentColor','stroke-linecap':'round','stroke-linejoin':'round'});
  for(const d of EXPEDITION_ICON_PATHS[kind]??EXPEDITION_ICON_PATHS.signal)svg.appendChild(expeditionSvg('path',{d}));
  return svg;
};

// Baselines leave the power lines and the plateaus of the illustrated map visible.
const MAP_SHORT_NAMES={crash:'Крушение',power_yard:'Склад',power_foundry:'Плавильня',service_depot:'Мастерская',scrap_exchange:'Разборка',nav_wreck:'Навигатор',launch:'Корабль'};
const MAP_ELEVATIONS={crash:284,power_yard:162,power_foundry:366,service_depot:138,scrap_exchange:333,nav_wreck:270,launch:185};
const MAP_HEIGHT=520;

// The authored graph supplies every node and edge. Only the layered drawing is
// presentation data; the map never grants access or keeps its own progression.
export function getExpeditionMapLayout(nodes=RUN_NODES,startId=EXPEDITION_START_ID){
  getRunRouteLength(nodes,startId);
  const byId=new Map(nodes.map(node=>[node.id,node])),depths=new Map([[startId,0]]);
  const visit=(id,depth)=>{
    if(depth<(depths.get(id)??-1))return;
    depths.set(id,depth);
    for(const next of byId.get(id)?.next??[])visit(next,depth+1);
  };
  visit(startId,0);
  const last=Math.max(...depths.values()),groups=Array.from({length:last+1},()=>[]);
  for(const node of nodes)if(depths.has(node.id))groups[depths.get(node.id)].push(node);
  const positions=new Map(),edges=[];
  groups.forEach((group,depth)=>group.forEach((node,row)=>{
    const x=last?103+depth/last*794:500;
    const y=group.length===1?270:156+row/(group.length-1)*210;
    positions.set(node.id,{x,y:MAP_ELEVATIONS[node.id]??y,depth});
    for(const target of node.next??[])edges.push({from:node.id,to:target});
  }));
  return {positions,edges,groups};
}
const expeditionCurve=(from,to,t)=>{
  const mid=(from.x+to.x)/2,u=1-t;
  return {x:u*u*u*from.x+3*u*u*t*mid+3*u*t*t*mid+t*t*t*to.x,y:u*u*u*from.y+3*u*u*t*from.y+3*u*t*t*to.y+t*t*t*to.y};
};
const expeditionFuture=(run)=>{
  const future=new Set(),pending=[...(getRunNode(run?.currentNodeId)?.next??[])];
  while(pending.length){const id=pending.shift();if(future.has(id))continue;future.add(id);pending.push(...(getRunNode(id)?.next??[]));}
  return future;
};
export function getExpeditionNodeState(nodeId,{mode='route',run=null}={}){
  if(mode==='intro')return nodeId===EXPEDITION_START_ID?'start':'future';
  if(nodeId===run?.selectedNodeId)return 'selected';
  if(nodeId===run?.currentNodeId)return 'current';
  if(run?.completed?.includes(nodeId))return 'visited';
  if(getRunChoices(run).some(node=>node.id===nodeId))return 'available';
  return expeditionFuture(run).has(nodeId)?'future':'bypassed';
}

// Shared by the local briefing, between-stop navigator and online waiting
// lobby. Node buttons inspect; route selection is always a separate command.
export class ExpeditionMap{
  constructor(root,{onInspect}={}){
    this.root=root;this.onInspect=onInspect;this.views=new Map();this.edgeViews=[];this.layout=getExpeditionMapLayout();
    if(!root)return;
    root.classList.add('navigator-map');
    const stage=document.createElement('div');stage.className='navigator-map-stage';root.appendChild(stage);this.stage=stage;
    const ground=document.createElement('div');ground.className='navigator-ground';ground.innerHTML=mapTerrain();stage.appendChild(ground);
    this.svg=expeditionSvg('svg',{viewBox:'0 0 1000 '+MAP_HEIGHT,preserveAspectRatio:'none','aria-hidden':'true',class:'navigator-routes'});
    stage.appendChild(this.svg);
    for(const edge of this.layout.edges){
      const a=this.layout.positions.get(edge.from),b=this.layout.positions.get(edge.to),mid=(a.x+b.x)/2;
      const d='M '+a.x+' '+a.y+' C '+mid+' '+a.y+' '+mid+' '+b.y+' '+b.x+' '+b.y;
      const path=expeditionSvg('g',{class:'navigator-route','data-from':edge.from,'data-to':edge.to});
      for(const type of ['bed','road','paint'])path.appendChild(expeditionSvg('path',{d,class:type}));
      this.svg.appendChild(path);this.edgeViews.push({...edge,path});
    }
    this.nodes=document.createElement('div');this.nodes.className='navigator-nodes';this.nodes.setAttribute('role','group');this.nodes.setAttribute('aria-label','Узлы маршрута — выбрать для осмотра');stage.appendChild(this.nodes);
    for(const node of RUN_NODES){
      const point=this.layout.positions.get(node.id),button=document.createElement('button');
      button.type='button';button.className='navigator-node';button.dataset.nodeId=node.id;button.style.left=point.x/10+'%';button.style.top=point.y/MAP_HEIGHT*100+'%';
      const icon=document.createElement('span');icon.className='navigator-node-icon';icon.innerHTML=mapLandmark(node.id);
      const title=document.createElement('strong');title.className='navigator-node-title';title.textContent=node.name.charAt(0)+node.name.slice(1).toLowerCase();
      const state=document.createElement('span');state.className='navigator-node-state';
      const symbol=document.createElement('b');symbol.setAttribute('aria-hidden','true');const label=document.createElement('span');state.append(symbol,label);
      const caption=document.createElement('span');caption.className='navigator-node-caption';
      const short=document.createElement('strong');short.className='navigator-node-title short';short.textContent=MAP_SHORT_NAMES[node.id]??title.textContent;
      caption.append(title,short,state);button.append(icon,caption);button.addEventListener('click',()=>this.onInspect?.(node.id));this.nodes.appendChild(button);
      this.views.set(node.id,{button,symbol,label});
    }
    this.marker=expeditionSvg('g',{class:'navigator-vehicle','aria-hidden':'true'});
    const foreground=expeditionSvg('svg',{viewBox:'0 0 1000 '+MAP_HEIGHT,preserveAspectRatio:'none','aria-hidden':'true',class:'navigator-convoy'});
    this.marker.innerHTML='<ellipse rx="25" ry="13" cy="5" fill="#211627" opacity=".6"/><g stroke="#191222" stroke-width="3" stroke-linejoin="round"><path fill="#554759" d="M-18-16h36V8h-36z"/><path fill="#ffbe47" d="M-13-20h26l6 8v12h-38v-12z"/><path fill="#26243a" d="M-13-13h26v7h-26z"/><path fill="#ffedd0" d="M-7-26h14v9H-7z"/><path stroke="#fff4b1" d="M-14 3h7M7 3h7"/></g>';
    foreground.appendChild(this.marker);stage.appendChild(foreground);this.marker.style.display='none';
  }
  inspect(nodeId){
    if(this.highlit===nodeId)return;
    this.highlit=nodeId;
    for(const [id,view] of this.views){view.button.classList.toggle('is-inspected',id===nodeId);view.button.setAttribute('aria-pressed',String(id===nodeId));}
  }
  update({mode='route',run=null,inspectedNodeId=EXPEDITION_START_ID}={}){
    if(!this.root)return;
    this.inspect(inspectedNodeId);
    const completed=run?.completed??[];
    const key=[mode,run?.currentNodeId,run?.selectedNodeId,...completed].join('|');
    if(this.stateKey!==key){
      this.stateKey=key;this.root.dataset.mode=mode;
      for(const [id,view] of this.views){
        const state=getExpeditionNodeState(id,{mode,run}),copy=EXPEDITION_MAP_STATE[state];
        view.button.dataset.state=state;view.button.disabled=mode==='travel';
        expeditionText(view.symbol,copy[0]);expeditionText(view.label,copy[1]);
        view.button.setAttribute('aria-label',getRunNode(id).name+'. '+copy[1]+'. Осмотреть стоянку.');
      }
      for(const edge of this.edgeViews){
        const traversed=completed.some((id,index)=>id===edge.from&&completed[index+1]===edge.to);
        const available=mode!=='intro'&&edge.from===run?.currentNodeId;
        const chosen=available&&edge.to===run?.selectedNodeId;
        edge.path.setAttribute('data-state',chosen?'selected':traversed?'visited':available?'available':'future');
      }
    }
    const from=this.layout.positions.get(run?.currentNodeId),to=this.layout.positions.get(run?.selectedNodeId);
    const moving=mode==='travel'&&from&&to;
    this.marker.style.display=moving?'':'none';
    if(moving){
      const t=Math.max(0,Math.min(1,1-(run.travelT??RUN_TRAVEL_TIME)/RUN_TRAVEL_TIME)),point=expeditionCurve(from,to,t);
      this.marker.setAttribute('transform','translate('+point.x+' '+point.y+')');this.marker.setAttribute('data-progress',t.toFixed(4));
    }
  }
}

const MAP_NOTES={
  crash:'Запустите сборщик. Один ловит выстрел, другой возвращает его стрелку.',
  power_yard:'Разойдитесь по двум проходам. Щитоносцы прикрывают стрелков за батареями.',
  power_foundry:'Больше места для манёвра, меньше укрытий. Следите за огнём с флангов.',
  service_depot:'Защитите мастерскую. После боя здесь починят сборщик и роботов.',
  scrap_exchange:'Разборщики охраняют запасы металла. Лома хватит на две починки.',
  nav_wreck:'Сбейте крепления навигатора. Пущенный в ход контейнер можно перехватить.',
  launch:'Установите обе детали и прикройте сборщик до запуска корабля.'
};
export function paintExpeditionInspection(refs,node,{state='future',intro=false,canChoose=false,selected=false,moving=false}={}){
  if(!node)return;
  const kind=expeditionKind(node),copy=EXPEDITION_MAP_STATE[state];
  if(refs.Plan&&refs.Plan.dataset.nodeId!==node.id){
    refs.Plan.dataset.nodeId=node.id;
    refs.Plan.innerHTML=mapPlan(node);
    refs.Plan.title='План стоянки. Красные отметки показывают, откуда придёт первая группа.';
  }
  expeditionText(refs.DetailKicker,EXPEDITION_KIND_NAMES[kind]);
  expeditionText(refs.DetailTitle,node.name);expeditionText(refs.DetailDescription,MAP_NOTES[node.id]??node.description);
  expeditionText(refs.DetailRisk,EXPEDITION_RISK[node.risk]??'Риск неизвестен');
  if(refs.DetailRisk)refs.DetailRisk.dataset.level=String(node.risk??1);
  expeditionText(refs.DetailReward,mapReward(node));
  const note=moving?'Сборщик в пути':intro?(node.id===EXPEDITION_START_ID?'':'Путь начнётся у места крушения.')
    :selected?'Маршрут можно сменить'
    :state==='available'?(canChoose?'':'Маршрут выбирает Атлас')
    :state==='current'||state==='visited'?'Добыча получена.'
    :state==='bypassed'?'Вы проехали мимо.':'';
  expeditionText(refs.DetailState,note);
  if(refs.DetailBadge){expeditionText(refs.DetailBadge,(copy[0]+' '+copy[1]).trim());refs.DetailBadge.dataset.state=state;}
}

// Reads the same expedition snapshot in local and online play. Selection,
// purchases and departure are commands; no rewards or progress live in the UI.
export class ExpeditionUI{
  constructor({sim,onCommand,onStart,onBack,onPause}){
    Object.assign(this,{sim,onCommand,onStart,onBack,onPause});this.visible=false;this.onlineSeat=null;
    this.refs={};
    for(const name of ['Panel','Route','Travel','Title','Plan','Diagram','Detail','Tabs','MapTab','KitTab','StartText','Progress','Result','ResultName','Reward','ChoiceHint','Cargo','Parts','Scrap','Balance','Manifest','ReadyNote','TravelTitle','TravelDescription','TravelTime','Map','DetailKicker','DetailTitle','DetailDescription','DetailRisk','DetailReward','DetailRewardLabel','DetailState','DetailBadge','Select','Install','Equipment','Offers','OfferTitle','OfferTabs','OfferCards','Loadout','Decision','IntroActions','Start','Back','Pause','RepairCost']){
      this.refs[name]=document.getElementById('expedition'+name);
    }
    this.map=new ExpeditionMap(this.refs.Map,{onInspect:id=>this.inspect(id)});
    this.previousPhase='';this.previousFocus=null;this.presentedRoute=null;this.inspectedNodeId=null;this.inspectionKey='';
    this.refs.Select?.addEventListener('click',()=>this.command(0,{action:'select',nodeId:this.inspectedNodeId}));
    this.refs.Install?.addEventListener('click',()=>this.installInspected());
    this.refs.Start?.addEventListener('click',()=>{if(this.visible&&this.mode==='intro')this.onStart?.();});
    this.refs.Back?.addEventListener('click',()=>{if(this.mode==='intro')this.onBack?.();});
    this.refs.Pause?.addEventListener('click',()=>{if(this.mode==='route'||this.mode==='travel')this.onPause?.();});
    this.refs.Panel?.addEventListener('keydown',event=>this.handleNavigationKey(event));
    expeditionText(this.refs.RepairCost,RUN_REPAIR.cost+' лома');
    this.repairs=['Core','Atlas','Vector'].map((suffix,index)=>{
      const target=suffix.toLowerCase(),name=index===0?'Сборщик':EXPEDITION_CREW[index-1];
      const button=document.getElementById('expeditionRepair'+suffix);
      button?.addEventListener('click',()=>this.command(0,{action:'repair',target}));
      return {target,name,button,title:button?.querySelector('.expedition-repair-title'),detail:button?.querySelector('.expedition-repair-detail')};
    });
    this.crew=EXPEDITION_CREW.map((name,seat)=>{
      const button=document.getElementById('expeditionReady'+seat);
      button?.addEventListener('click',()=>this.handleReady(seat));
      return {seat,name,button,status:document.getElementById('expeditionCrew'+seat),statusText:document.getElementById('expeditionCrewState'+seat),label:button?.querySelector('.expedition-ready-label'),key:button?.querySelector('kbd')};
    });
    this.parts=PARTS.map(part=>{
      const slot=document.createElement('span'),name=document.createElement('span');
      slot.append(expeditionIcon(part.id),name);slot.title=part.name;
      this.refs.Manifest?.appendChild(slot);return {part,slot,name};
    });
    this.refs.MapTab?.addEventListener('click',()=>this.inspect(this.inspectedNodeId));
    this.refs.KitTab?.addEventListener('click',()=>{
      const run=this.sim.run,pending=getPendingUpgradeOffers(run);
      const offer=pending.find(item=>item.seat===this.onlineSeat)??pending[0]??run.upgradeOffers?.at(-1);
      if(offer)this.inspectUpgrade(offer.id,offer.selectedId??offer.choices[0]);
    });
    this.buildEquipment();
    this.reset();
  }

  reset(){
    if(this.refs.Panel?.contains(document.activeElement))document.activeElement.blur?.();
    this.visible=false;this.mode='';this.previousPhase='';this.previousFocus=null;this.presentedRoute=null;this.inspectedNodeId=null;this.inspectionKey='';
    this.inspectedUpgrade=null;this.activeOfferId=null;this.equipmentContext='';this.outstanding=new Set();
    if(this.refs.Panel)this.refs.Panel.hidden=true;
    if(this.refs.Cargo)this.refs.Cargo.hidden=true;
    document.getElementById('hud')?.classList.remove('in-expedition');
  }

  buildEquipment(){
    this.loadoutViews=[];this.offerTabViews=new Map();this.offerCardViews=new Map();this.offerDOMKey='';this.cardDOMKey='';
    if(!this.refs.Loadout)return;
    const slots=[['shared',0,'Сборщик I','После крушения'],['shared',1,'Сборщик II','После третьей стоянки'],['personal',0,'Атлас','После получения силового модуля'],['personal',1,'Вектор','После получения силового модуля']];
    for(const [kind,slot,name,locked] of slots){
      const button=document.createElement('button');button.type='button';button.className='equipment-slot';button.dataset.owner=kind==='shared'?'shared':String(slot);
      const icon=document.createElement('span');icon.className='equipment-slot-icon';icon.setAttribute('aria-hidden','true');
      const copy=document.createElement('span'),label=document.createElement('small'),title=document.createElement('strong');
      label.textContent=name;copy.append(label,title);button.append(icon,copy);this.refs.Loadout.appendChild(button);
      const view={kind,slot,name,locked,button,icon,title,iconId:'',offerId:null,upgradeId:null};
      button.addEventListener('click',()=>{if(view.offerId&&view.upgradeId)this.inspectUpgrade(view.offerId,view.upgradeId);});
      this.loadoutViews.push(view);
    }
  }

  updateEquipment(){
    if(!this.refs.Equipment)return;
    const run=this.sim.run,show=!!run&&['route','travel'].includes(this.mode);
    this.refs.Equipment.hidden=!show;
    if(!show){this.refs.Route?.classList.remove('has-equipment','has-upgrade-offers');return;}
    this.refs.Route.classList.add('has-equipment');
    const offers=run.upgradeOffers??[],current=offers.filter(offer=>offer.nodeId===run.currentNodeId),pending=current.filter(offer=>!offer.selectedId);
    const context=run.seed+':'+this.inspectionKey;
    if(context!==this.equipmentContext){
      this.equipmentContext=context;
      const initial=pending.find(offer=>this.onlineSeat!==null&&offer.seat===this.onlineSeat)??pending[0];
      if(initial&&this.mode==='route'){
        this.activeOfferId=initial.id;this.inspectedUpgrade={offerId:initial.id,upgradeId:initial.choices[0]};
      }
    }
    // Only advance after the host acknowledges an installation. The person
    // browsing other stops or an older module keeps their inspection.
    const viewed=this.inspectedUpgrade?.offerId;
    if(this.mode==='route'&&this.outstanding.has(viewed)&&current.some(o=>o.id===viewed&&o.selectedId)){
      const next=pending.find(o=>this.onlineSeat===null||this.onlineSeat===o.seat);
      this.inspectedUpgrade=next?{offerId:next.id,upgradeId:next.choices[0]}:null;
      this.activeOfferId=next?.id??pending[0]?.id??null;
      if(!next&&run.selectedNodeId)this.inspectedNodeId=run.selectedNodeId;
      if(document.activeElement===this.refs.Install)(next?this.refs.KitTab:this.refs.MapTab)?.focus({preventScroll:true});
    }
    this.outstanding=new Set(pending.map(offer=>offer.id));
    if(!current.some(offer=>offer.id===this.activeOfferId))this.activeOfferId=(pending.find(offer=>this.onlineSeat!==null&&offer.seat===this.onlineSeat)??pending[0]??current[0])?.id??null;
    const active=current.find(offer=>offer.id===this.activeOfferId),showOffers=this.mode==='route'&&pending.length>0;
    this.refs.Offers.hidden=!showOffers;this.refs.Offers.dataset.count=String(current.length);this.refs.Route.classList.toggle('has-upgrade-offers',showOffers);
    for(const view of this.loadoutViews){
      const offer=offers.find(item=>item.kind===view.kind&&item.slot===view.slot),id=run.loadout?.[view.kind]?.[view.slot],upgrade=getUpgradeDef(id);
      view.offerId=offer?.id??null;view.upgradeId=id??offer?.choices[0]??null;
      view.button.disabled=this.mode!=='route'||!offer;
      view.button.dataset.state=upgrade?'installed':offer?'pending':'locked';
      view.button.classList.toggle('is-inspected',!!this.inspectedUpgrade&&this.inspectedUpgrade.offerId===offer?.id);
      view.button.setAttribute('aria-pressed',String(!!this.inspectedUpgrade&&this.inspectedUpgrade.offerId===offer?.id));
      expeditionText(view.title,upgrade?.name??(offer?'Выбрать':''));
      view.button.setAttribute('aria-label',view.name+'. '+(upgrade?'Установлено: '+upgrade.name:offer?'Ожидает выбора':view.locked)+'.');
      view.button.title=upgrade?.name??(offer?'Выбрать модуль':view.locked);
      const iconId=upgrade?.icon??(offer?'scrap':view.kind==='shared'?'repair':view.slot===0?'atlas_wide':'vector_long');
      if(view.iconId!==iconId){view.icon.replaceChildren(expeditionIcon(iconId));view.iconId=iconId;}
    }
    if(!showOffers||!active)return;
    expeditionText(this.refs.OfferTitle,active.kind==='shared'?'Модуль сборщика':'Личные модули');
    const domKey=current.map(offer=>offer.id).join('|');
    if(domKey!==this.offerDOMKey){
      this.refs.OfferTabs.replaceChildren();this.offerTabViews.clear();this.offerDOMKey=domKey;
      for(const offer of current){
        const button=document.createElement('button');button.type='button';button.dataset.owner=offer.kind==='shared'?'shared':String(offer.seat);
        button.addEventListener('click',()=>{const live=this.sim.run?.upgradeOffers?.find(item=>item.id===offer.id);if(live)this.inspectUpgrade(live.id,live.selectedId??live.choices[0]);});
        this.refs.OfferTabs.appendChild(button);this.offerTabViews.set(offer.id,button);
      }
    }
    for(const offer of current){
      const button=this.offerTabViews.get(offer.id);button.setAttribute('aria-pressed',String(offer.id===active.id));
      expeditionText(button,(offer.kind==='shared'?'Команда':EXPEDITION_CREW[offer.seat])+(offer.selectedId?' ✓':''));
    }
    const cardKey=active.id;
    if(this.cardDOMKey!==cardKey){
      this.refs.OfferCards.replaceChildren();this.offerCardViews.clear();this.cardDOMKey=cardKey;
      for(const id of active.choices){
        const upgrade=getUpgradeDef(id),button=document.createElement('button');button.type='button';button.className='equipment-card';button.dataset.upgradeId=id;button.dataset.owner=active.kind==='shared'?'shared':String(active.seat);
        const icon=document.createElement('span');icon.className='equipment-card-icon';icon.appendChild(expeditionIcon(upgrade.icon));
        const copy=document.createElement('span'),title=document.createElement('strong'),summary=document.createElement('span');
        title.textContent=upgrade.name;summary.textContent=upgrade.summary;copy.append(title,summary);
        const cue=document.createElement('b');cue.className='equipment-card-cue';cue.setAttribute('aria-hidden','true');
        button.append(icon,copy,cue);button.addEventListener('click',()=>this.inspectUpgrade(active.id,id));
        this.refs.OfferCards.appendChild(button);this.offerCardViews.set(id,{button,cue});
      }
    }
    for(const [id,view] of this.offerCardViews){
      const selected=this.inspectedUpgrade?.offerId===active.id&&this.inspectedUpgrade.upgradeId===id,installed=active.selectedId===id;
      view.button.classList.toggle('is-inspected',selected);view.button.classList.toggle('is-installed',installed);
      view.button.setAttribute('aria-pressed',String(selected));view.button.setAttribute('aria-label',getUpgradeDef(id).name+'. '+(installed?'Установлено.':'Осмотреть улучшение.'));
      expeditionText(view.cue,installed?'✓':selected?'◆':'○');
    }
  }

  inspectUpgrade(offerId,upgradeId){
    if(!this.visible||this.mode!=='route')return false;
    const offer=this.sim.run?.upgradeOffers?.find(item=>item.id===offerId);
    if(!offer||!offer.choices.includes(upgradeId))return false;
    this.inspectedUpgrade={offerId,upgradeId};
    if(offer.nodeId===this.sim.run.currentNodeId)this.activeOfferId=offer.id;
    this.map.inspect(null);this.updateEquipment();this.updateInspection();return true;
  }

  installInspected(){
    const inspected=this.inspectedUpgrade,offer=this.presentedRoute?.offers.find(item=>item.id===inspected?.offerId);
    if(!offer||offer.selectedId)return false;
    return this.command(offer.kind==='shared'?0:offer.seat,{action:'equip',offerId:offer.id,upgradeId:inspected.upgradeId});
  }

  updateUpgradeInspection(){
    const inspected=this.inspectedUpgrade,offer=this.sim.run?.upgradeOffers?.find(item=>item.id===inspected?.offerId),upgrade=getUpgradeDef(inspected?.upgradeId);
    if(!offer||!upgrade)return;
    const own=this.onlineSeat===null||(offer.kind==='shared'?this.onlineSeat===0:this.onlineSeat===offer.seat),installed=offer.selectedId===upgrade.id,closed=!!offer.selectedId;
    if(this.refs.Diagram.dataset.upgradeId!==upgrade.id){
      this.refs.Diagram.dataset.upgradeId=upgrade.id;
      this.refs.Diagram.innerHTML=moduleDiagram(upgrade.id);
    }
    this.refs.Detail.dataset.offering=String(offer.nodeId===this.sim.run.currentNodeId&&!offer.selectedId);
    expeditionText(this.refs.DetailKicker,offer.kind==='shared'?'Сборщик':EXPEDITION_CREW[offer.seat]);
    expeditionText(this.refs.DetailTitle,upgrade.name);expeditionText(this.refs.DetailDescription,upgrade.description);
    expeditionText(this.refs.DetailBadge,installed?'✓ Установлено':closed?'Другой вариант выбран':'○ Осмотр');this.refs.DetailBadge.dataset.state=installed?'visited':'available';
    expeditionText(this.refs.DetailRisk,upgrade.label);this.refs.DetailRisk.dataset.level='1';
    expeditionText(this.refs.DetailRewardLabel,upgrade.name);
    expeditionText(this.refs.DetailReward,upgrade.detail);
    const chooser=offer.kind==='shared'?'Атлас':EXPEDITION_CREW[offer.seat];
    expeditionText(this.refs.DetailState,installed?'Установлено до конца вылазки':closed?'Установлен другой модуль':own?'Бесплатно · до конца вылазки':chooser+' выбирает модуль');
    this.refs.Select.hidden=true;this.refs.Install.hidden=false;this.refs.Install.disabled=closed||!own;
    this.refs.Install.dataset.state=installed?'selected':closed?'locked':'available';
    expeditionText(this.refs.Install,installed?'✓ Установлено':closed?'Выбор уже сделан':!own?'Выбирает '+chooser:offer.kind==='shared'?'Установить на сборщик':'Установить модуль');
    this.refs.Install.setAttribute('aria-label',(installed?'Установлено: ':'Установить: ')+upgrade.name);
    if(closed&&document.activeElement===this.refs.Install)this.loadoutViews.find(view=>view.offerId===offer.id)?.button.focus({preventScroll:true});
  }

  handleNavigationKey(event){
    if(!this.visible||!this.mode)return;
    if(event.key==='Escape'&&this.mode==='intro'){event.preventDefault();this.onBack?.();return;}
    if(event.key!=='Tab')return;
    const nodes=[...this.refs.Panel.querySelectorAll('button')].filter(el=>!el.disabled&&!el.hidden&&el.getClientRects().length);
    if(!nodes.length)return;
    const first=nodes[0],last=nodes.at(-1),active=document.activeElement;
    if(event.shiftKey&&(active===first||active===this.refs.Title)){event.preventDefault();last.focus();}
    else if(!event.shiftKey&&active===last){event.preventDefault();first.focus();}
  }

  command(seat,command){
    const run=this.sim.run,shown=this.presentedRoute;
    if(!this.visible||this.mode!=='route'||!run||this.sim.phase!=='route'||(seat!==0&&seat!==1))return false;
    // A snapshot can arrive between painting the decision and a click. Never
    // confirm a changed route or spend its budget before that change is shown.
    if(!shown||shown.version!==this.sim.roomVersion||shown.choiceVersion!==run.choiceVersion)return false;
    if(this.onlineSeat!==null&&seat!==this.onlineSeat)return false;
    if(command.action!=='ready'&&command.action!=='equip'&&seat!==0)return false;
    if(command.action==='repair'&&!this.repairs.some(r=>r.target===command.target&&r.button&&!r.button.disabled))return false;
    if(command.action==='select'&&(!shown.choiceIds.includes(command.nodeId)||!getRunChoices(run).some(node=>node.id===command.nodeId)))return false;
    if(command.action==='equip'){
      const offer=shown.offers.find(item=>item.id===command.offerId);
      if(!offer||offer.selectedId||!offer.choices.includes(command.upgradeId)||(offer.kind==='shared'?seat!==0:seat!==offer.seat))return false;
    }
    if(command.action==='ready'&&command.ready!==false&&shown.pendingUpgrades)return false;
    this.onCommand?.(seat,{...command,version:shown.version,choiceVersion:shown.choiceVersion});
    return true;
  }

  handleReady(seat){
    const run=this.sim.run,shown=this.presentedRoute;
    if(!shown?.selectedNodeId||!getRunChoices(run).some(node=>node.id===shown.selectedNodeId))return false;
    return this.command(seat,{action:'ready',ready:!shown.ready[seat]});
  }

  inspect(nodeId){
    if(!this.visible||!['intro','route'].includes(this.mode)||!getRunNode(nodeId))return false;
    this.inspectedUpgrade=null;this.inspectedNodeId=nodeId;this.map.inspect(nodeId);this.updateEquipment();this.updateInspection();return true;
  }

  update({visible=false,onlineSeat=null,intro=false}={}){
    this.visible=!!visible;this.onlineSeat=onlineSeat===0||onlineSeat===1?onlineSeat:null;
    const run=this.sim.run,phase=this.visible?(intro?'intro':run?this.sim.phase:''):'';
    this.mode=['intro','route','travel'].includes(phase)?phase:'';
    this.updateCargo(!!run&&this.visible&&!intro);
    if(!this.refs.Panel)return;
    const showing=!!this.mode;
    document.getElementById('hud')?.classList.toggle('in-expedition',showing);
    this.refs.Panel.hidden=!showing;this.refs.Panel.dataset.mode=this.mode;
    this.refs.Route.hidden=!showing;this.refs.Travel.hidden=phase!=='travel';
    this.refs.Tabs.hidden=phase!=='route'||!run?.upgradeOffers?.length;
    this.refs.Decision.hidden=phase!=='route';this.refs.IntroActions.hidden=phase!=='intro';
    this.refs.Back.hidden=phase!=='intro';this.refs.Pause.hidden=phase==='intro';
    if(showing){
      const key=intro?'intro':String(this.sim.roomVersion)+':'+run.currentNodeId;
      if(key!==this.inspectionKey){
        this.inspectedNodeId=intro?EXPEDITION_START_ID:run.selectedNodeId??getRunChoices(run)[0]?.id??run.currentNodeId;this.inspectionKey=key;this.inspectedUpgrade=null;this.activeOfferId=null;
      }
      if(phase==='travel')this.inspectedNodeId=run.selectedNodeId;
      if(phase==='intro')this.updateIntro();
      else if(phase==='route')this.updateRoute();
      else{this.presentedRoute=null;this.updateTravel();}
      this.updateEquipment();
      this.map.update({mode:this.mode,run:intro?null:run,inspectedNodeId:this.inspectedUpgrade?null:this.inspectedNodeId});
      this.updateInspection();
    }else this.presentedRoute=null;
    if(phase!==this.previousPhase){
      if(showing&&!['intro','route','travel'].includes(this.previousPhase)){
        this.previousFocus=document.activeElement;this.refs.Title?.focus({preventScroll:true});
      }else if(showing&&this.refs.Panel.contains(document.activeElement)&&!document.activeElement.getClientRects().length){
        this.refs.Title?.focus({preventScroll:true});
      }else if(!showing&&this.refs.Panel.contains(document.activeElement)){
        document.activeElement.blur?.();
        if(this.previousFocus?.isConnected&&this.previousFocus.getClientRects?.().length)this.previousFocus.focus({preventScroll:true});
      }
      this.previousPhase=phase;
    }
  }

  updateCargo(show){
    const {Cargo,Parts,Scrap}=this.refs;
    if(!Cargo)return;
    Cargo.hidden=!show;if(!show)return;
    const run=this.sim.run,progress=getRunProgress(run);
    expeditionText(Parts,progress.parts+' / '+progress.partsTotal);expeditionText(Scrap,run.scrap);
    const cargo=run.parts.map(expeditionPartName).join(', ');
    const description='Детали корабля: '+progress.parts+' из '+progress.partsTotal+'. Лом: '+run.scrap+'. '+(cargo?'В грузовом отсеке: '+cargo+'.':'Корабельные детали ещё не найдены.');
    if(Cargo.getAttribute('aria-label')!==description){Cargo.setAttribute('aria-label',description);Cargo.title=description;}
  }

  updateResources(intro=false){
    const run=this.sim.run;
    expeditionText(this.refs.Balance,'Лом × '+(intro?0:run.scrap));
    for(const {part,slot,name} of this.parts){
      const found=!intro&&run.parts.includes(part.id);
      slot.classList.toggle('found',found);
      expeditionText(name,(found?'✓ ':'')+part.name);
    }
  }

  updateIntro(){
    this.presentedRoute=null;
    expeditionText(this.refs.Title,'Путь домой');
    expeditionText(this.refs.Progress,'0 / '+getRunRouteLength());
    this.refs.Result.hidden=true;this.updateResources(true);
    expeditionText(this.refs.ChoiceHint,'Первый выход — место крушения.');
  }

  updateRoute(){
    const run=this.sim.run,progress=getRunProgress(run),choices=getRunChoices(run),canChoose=this.onlineSeat===null||this.onlineSeat===0;
    const pending=getPendingUpgradeOffers(run),pendingUpgrades=pending.length;
    const myTurn=this.onlineSeat===null||pending.some(offer=>(offer.seat??0)===this.onlineSeat);
    const gearHint=myTurn?'Выберите оснащение':EXPEDITION_CREW[1-this.onlineSeat]+' выбирает оснащение';
    const selected=choices.find(node=>node.id===run.selectedNodeId),result=run.result;

    expeditionText(this.refs.Title,'Путь домой');
    expeditionText(this.refs.Progress,progress.completed+' / '+progress.total);this.updateResources();
    this.refs.Result.hidden=!result;
    if(result){
      expeditionText(this.refs.ResultName,result.name??getRunNode(result.nodeId)?.name??'Добыча получена');
      expeditionText(this.refs.Reward,expeditionRewardText(result)||'Путь открыт');
    }
    const nextTask=pendingUpgrades?gearHint:canChoose?'Выберите следующую стоянку':'Атлас выбирает маршрут';
    expeditionText(this.refs.ChoiceHint,selected?(canChoose?'Дальше — ':'Атлас выбрал ')+selected.name+(pendingUpgrades?' · '+gearHint:''):nextTask);
    for(const repair of this.repairs){
      if(!repair.button)continue;
      const {amount,hull}=getRunRepair(this.sim,repair.target);
      const affordable=run.scrap>=RUN_REPAIR.cost,full=amount<=0,max=hull.maxHp??hull.max;
      const hp=expeditionHP(hull.hp),gain=expeditionHP(amount);
      repair.button.disabled=!canChoose||full||!affordable;
      repair.button.style.setProperty?.('--condition',Math.min(1,hull.hp/max));
      expeditionText(repair.title,full?repair.name:repair.name+' +'+gain);
      expeditionText(repair.detail,hp+' / '+max);
      repair.button.title=full?'Ремонт не нужен':!canChoose?'Ремонт заказывает Атлас':!affordable?'Нужно '+RUN_REPAIR.cost+' лома':'Восстановить '+gain+' прочности за '+RUN_REPAIR.cost+' лома';
      repair.button.setAttribute('aria-label',repair.name+', прочность '+hp+' из '+max+'. '+repair.button.title);
    }
    for(const member of this.crew){
      const ready=!!run.ready[member.seat],own=this.onlineSeat===null||this.onlineSeat===member.seat;
      member.status?.classList.toggle('ready',ready);expeditionText(member.statusText,ready?'✓ готов':'ожидает');
      if(!member.button)continue;
      member.button.hidden=!own;member.button.disabled=!selected||pendingUpgrades>0;
      member.button.classList.toggle('is-ready',ready);member.button.setAttribute('aria-pressed',String(ready));
      expeditionText(member.label,ready?'Подождать':'Готов');expeditionText(member.key,this.onlineSeat===null?String(member.seat+1):'1');
      member.button.setAttribute('aria-label',member.name+': '+(ready?'отменить готовность':'готов к отправлению'));
    }
    this.refs.Route.classList.toggle('online-route',this.onlineSeat!==null);
    this.refs.ReadyNote.hidden=!pendingUpgrades&&!selected;
    expeditionText(this.refs.ReadyNote,pendingUpgrades?gearHint+'.':run.ready.some(Boolean)?'Ждём напарника.':'Подтвердите готовность.');
    this.presentedRoute={version:this.sim.roomVersion,choiceVersion:run.choiceVersion,selectedNodeId:run.selectedNodeId,ready:[...run.ready],choiceIds:choices.map(node=>node.id),pendingUpgrades,offers:(run.upgradeOffers??[]).map(offer=>({...offer,choices:[...offer.choices]}))};
  }

  updateInspection(){
    const equipment=!!this.inspectedUpgrade&&this.mode==='route';
    const page=equipment?'equipment':'map';
    if(this.refs.Detail.dataset.page!==page){
      this.refs.Detail.dataset.page=page;
      this.refs.Plan.parentNode.scrollTop=0;
    }
    this.refs.MapTab.setAttribute('aria-pressed',String(!equipment));
    this.refs.KitTab.setAttribute('aria-pressed',String(equipment));
    this.refs.KitTab.dataset.pending=String(this.presentedRoute?.pendingUpgrades??0);
    if(equipment){this.updateUpgradeInspection();return;}
    const node=getRunNode(this.inspectedNodeId);if(!node)return;
    const intro=this.mode==='intro',canChoose=this.onlineSeat===null||this.onlineSeat===0;
    const state=getExpeditionNodeState(node.id,{mode:this.mode,run:this.sim.run}),selected=!intro&&node.id===this.presentedRoute?.selectedNodeId;
    paintExpeditionInspection(this.refs,node,{state,intro,canChoose,selected,moving:this.mode==='travel'});
    expeditionText(this.refs.DetailRewardLabel,node.final?'Цель':'Добыча');
    this.refs.Detail.dataset.state=state;
    this.refs.Install.disabled=true;
    if(intro)expeditionText(this.refs.StartText,node.id===EXPEDITION_START_ID?'В путь':'Начать с крушения');
    if(this.refs.Install)this.refs.Install.hidden=true;
    this.refs.Select.hidden=this.mode!=='route';
    const available=this.presentedRoute?.choiceIds.includes(node.id);
    this.refs.Select.disabled=!canChoose||!available||selected;
    this.refs.Select.dataset.state=selected?'selected':available?'available':'locked';
    expeditionText(this.refs.Select,!canChoose?'Маршрут выбирает Атлас':selected?'✓ Стоянка выбрана':available?'Выбрать стоянку':state==='current'||state==='visited'?'Уже пройдена':state==='bypassed'?'Обойдена на этом пути':'Пока недоступна');
  }

  updateTravel(){
    const run=this.sim.run,node=getRunNode(run.selectedNodeId),progress=getRunProgress(run);
    expeditionText(this.refs.Title,'Путь домой');
    expeditionText(this.refs.Progress,progress.completed+' / '+progress.total);this.updateResources();this.refs.Result.hidden=true;
    expeditionText(this.refs.ChoiceHint,'Следующая стоянка: '+(node?.name??'путь открыт')+'.');
    expeditionText(this.refs.TravelTitle,node?.name??'Следующая стоянка');
    expeditionText(this.refs.TravelDescription,node?.final?'Возвращаемся к кораблю.':'Груз закреплён.');
    const remaining=Math.max(0,Math.ceil(run.travelT));expeditionText(this.refs.TravelTime,remaining?remaining+' с':'Прибываем');
  }
}
