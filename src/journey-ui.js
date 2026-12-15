import { getActNode } from './act.js';
import { getActActions, getRunProgress, getRunRepair, getRunChoices, RUN_REPAIR, RUN_TRAVEL_TIME } from './run.js';
import { getPendingUpgradeOffers, getUpgradeDef } from './upgrades.js';
import { actLevel, actEncounter } from './act-encounters.js';
import { mapPlan } from './map-plan.js';
import { mapLandmark } from './map-landmarks.js';
import { journeyDiagram, journeySign, JourneyChart, JOURNEY_KINDS } from './journey-art.js';

const journeyNames=['Атлас','Вектор','Сборщик'];
const journeyGroups={drive:'Шасси',portal:'Портал',personal:'Способность',shared:'Общий модуль'};
const journeyFace=i=>'<svg class="j-face" viewBox="-3 -3 68 69" aria-hidden="true"><use href="#'+(i?'faceVector':'faceAtlas')+'"/></svg>';
const journeyPrice=n=>'<span class="j-price"><i></i>'+n+'</span>';
const journeyNum=n=>Number(n.toFixed(1)).toLocaleString('ru-RU');
const journeyGauge=h=>'<span class="j-gauge" style="--pct:'+100*h.hp/(h.maxHp??h.max)+'%"><i></i>'+Math.ceil(h.hp)+' / '+(h.maxHp??h.max)+'</span>';
function journeyDamage(sim){
 const low=[...sim.heroes,sim.core].map((h,i)=>{
   const max=h.maxHp??h.max;
   if(h.hp>=max)return '';
   const text=journeyNames[i]+' · '+Math.ceil(h.hp)+' из '+max;
   return '<span class="j-wear" data-hull="'+i+'" data-critical="'+(h.hp<=max*.3)+'" role="img" aria-label="'+text+'" title="'+text+'">'+
     (i<2?journeyFace(i):'<svg viewBox="0 0 42 36" aria-hidden="true" fill="#efe2c2" stroke="#191221" stroke-width="2.5"><rect x="2" y="12" width="38" height="20" rx="5"/><path d="M7 23V6h28v17Z"/><path d="M13 18v-6h16v6Z" fill="#443044"/><path d="M6 26h8m14 0h8"/></svg>')+
     Math.ceil(h.hp)+'</span>';
 }).join('');
 return low?'<div class="j-worn">'+low+'</div>':'';
}
const journeyTag=node=>JOURNEY_KINDS[node.kind]+(node.b?' '+node.b+' / 8':'');
const journeyResult=(run,node)=>{
 const r=run.result;if(!r)return node.label;
 const lines=[r.outcome||r.name];
 if(r.scrap)lines.push('+'+r.scrap+' лома');
 if(r.coreRepair)lines.push('Сборщик +'+journeyNum(r.coreRepair));
 if(r.teamRepair)lines.push('Атлас +'+journeyNum(r.heroRepair[0])+' · Вектор +'+journeyNum(r.heroRepair[1]));
 if(node.b===6)lines.push('Все шасси открыты');
 if(node.b===7&&run.flags.delivered)lines.push('Письмо доставлено');
 return lines.join('  ·  ');
};
function journeyFit(run,slot,id){
 const shared=run.loadout.shared.slice();shared[slot]=id;
 if(shared.includes('sentry')&&shared.includes('splitter'))return 'Турель разделит заряд и дождётся, пока оба пути освободятся от союзников.';
 if(shared.includes('sentry')&&shared.includes('piercer'))return 'Заряд турели сможет пробить первого врага и попасть во второго.';
 if(shared.includes('piercer')&&shared.includes('splitter'))return 'Обе ветви смогут пробить по одной цели. Уведите напарника с обеих линий.';
 return '';
}
const journeyGuide=(id,seat)=>{
 const u=getUpgradeDef(id),aim=seat?'← → · прицел «,» и «.»':'A D · прицел Q E';
 switch(id){
  case 'tracks':return (seat?'↑ ↓':'W S')+' вдоль корпуса · поворот '+aim+'. На геймпаде за прицел отвечает правый стик.';
  case 'hover':return 'Прицел удерживает направление. Поворот '+(seat?'«,» и «.»':'Q E')+' или правым стиком. Начните тормозить заранее.';
  case 'relay':return 'Перехватите снаряд за первые 0,35 с после открытия поля. Ответ напарника получит +25% к урону и +6% к скорости.';
  case 'sentry':return 'После передачи подойдите к работающему сборщику с обычным зарядом. Нажмите 1 / 2 или X. Турель сама найдёт свободную линию.';
  default:return u.description;
 }
};
function journeyScene(node){
 if(node.kind==='market')return `<svg viewBox="0 0 210 136" fill="none" stroke="#181224" stroke-width="3.5" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true">
 <ellipse cx="104" cy="122" rx="98" ry="10" stroke="none" fill="#171225"/>
 <path d="M37 100V31h132v69Z" fill="#583f4a"/><path d="M127 86V43h41v40Z" fill="#272131"/>
 <path d="M32 98V26h8v72m125 0V26h8v72" fill="#cf9466"/>
 <g class="j-vendor"><path d="M85 62V43"/><circle cx="85" cy="41" r="4" fill="#ffb434"/>
 <path d="M59 86v-9q0-24 28-24t28 24v11" fill="#f3a332"/>
 <rect x="61" y="65" rx="8" width="51" height="19" fill="#251c30"/>
 <path d="M77 72v5m17-5v5" stroke="#ffeac4" stroke-width="5"/>
 <path d="m105 83 21-7 4-10h8l2 9-7 12-17 5" fill="#aa7152"/></g>
 <path d="M19 93h170v27H19Z" fill="#815e59"/><path d="M12 88h184v10H12Z" fill="#db995a"/>
 <path d="M14 28 34 8h136l21 20H14Z" fill="#e2803e"/>
 <path d="M48 28 60 8h27l-4 20m34 0-5-20h29l8 20" fill="#ffdda5"/>
 <path d="M14 28h177v7q-17 15-37 0-17 15-35 0-17 15-35 0-17 15-35 0-17 15-35 0Z" fill="#df6140"/>
 <path d="M49 28h35v7q-17 15-35 0Zm70 0h35v7q-17 15-35 0Z" fill="#ffdb9c"/>
 <g fill="#eab369"><path d="M28 105h39v10H28Zm112 0h39v10h-39Z"/></g>
 <path d="M81 91h46v33H81Z" fill="#4a4054"/><path d="M96 98h15l5 9-5 10H96l-5-10Z" fill="#ffd367"/><circle cx="104" cy="107" r="3" fill="#3c2a3c"/>
 <path d="M142 83V67h20v16Z" fill="#65c7bb"/><path d="M146 67v-5h11v5"/><path d="M143 76h19" stroke="#ffedba"/></svg>`;

 if(node.id==='mail'||node.id==='battery'||node.id==='night'){
   const letter=node.id==='mail',light=node.id==='battery';
   return `<svg viewBox="0 0 230 150" fill="none" stroke="#181224" stroke-width="4" stroke-linejoin="round" aria-hidden="true">
   <path d="M37 134H200V35L151 9H43Z" fill="#53415b"/>
   <path d="M24 137H209L217 147H8Z" fill="#342538"/>
   <path d="M42 20L146 7L168 17L46 30Z" fill="#947181"/>
   <rect x="61" y="35" rx="7" width="95" height="85" fill="#342942"/>
   ${light?'<path d="M72 48H145V102H72Z" fill="#ffcd73"/><path d="M112 48v54M74 74h71M28 140q-22-8 9-22T65 94" /><path d="M24 88h28v40H24Z" fill="#65bbc7"/><path d="M30 88v-6h15v6M42 96l-8 11h7l-6 10" stroke="#ffe096"/>':
   letter?'<path d="M72 52h72v11H72Z" fill="#171225"/><g transform="rotate(-9 118 92)"><path d="M64 72h112v62H64Z" fill="#edc99f"/><path d="m64 134 55-43 57 43Z" fill="#e1af87"/><path d="m64 72 56 41 56-41Z" fill="#ffedc5"/><circle cx="120" cy="111" r="10" fill="#d65842"/></g>':
   '<path d="M85 132V20h9v112Z" fill="#bc938e"/><path d="M75 41h40l57-20v68l-57-21H75Z" fill="#e78343"/><ellipse cx="172" cy="55" rx="15" ry="34" fill="#372539"/><path d="M198 50l17-7m-17 20 17 6" stroke="#ffd277"/>'}
   </svg>`;
 }
 return mapLandmark(node.kind==='service'?'service_depot':'scrap_exchange');
}
function journeyBrief(node,run,first=false){
 let art=node.b?mapPlan(node,{level:actLevel(run,node),encounter:actEncounter(run,node)}):journeyScene(node);
 if(first)art=mapLandmark('crash');
 return '<div class="j-art">'+art+'</div><div class="j-copy"><small>'+journeyTag(node)+(node.reward.scrap?' &nbsp; · &nbsp; +'+node.reward.scrap+' лома':'')+'</small><strong>'+node.name+'</strong><span>'+node.description+'</span>'+(first?'':'<em>'+node.consequence+'</em>')+'</div>';
}
const journeyEquals=(a,b)=>a&&b&&Object.keys(a).every(k=>a[k]===b[k]);

export class JourneyUI{
 constructor(options){
   Object.assign(this,options);
   const el=this.root=document.getElementById('journey');
   el.innerHTML='<div class="j-stage"><header></header><main><div class="j-map"></div><section class="j-options"></section></main><footer></footer></div>';
   this.header=el.querySelector('header');this.mapEl=el.querySelector('.j-map');
   this.panel=el.querySelector('.j-options');this.footer=el.querySelector('footer');
   this.chart=new JourneyChart(this.mapEl,id=>this.inspect(id));
   el.addEventListener('click',e=>{const b=e.target.closest('button[data-j]');if(b&&!b.disabled)this.click(b.dataset.j,b.dataset.v)});
   this.reset();
 }
 reset(){
   this.root.hidden=true;document.getElementById('hud').classList.remove('in-expedition');
   this.ctx=null;this.key=null;this.mode=null;this.stop=null;this.padState=[];this.chart.last=null;this.restartPanel();
 }
 restartPanel(){this.page='';this.index=0;this.peek=null;this.owner=null;this.list=[];this.offerKey=null}
 inspect(id){
   if(this.mode==='travel')return;
   const index=this.list.findIndex(x=>x.command?.nodeId===id);
   if(index!==-1){this.index=index;this.peek=null}
   else this.peek=this.mode==='intro'&&id==='crash'?null:id;
   this.paint();
 }
 click(kind,v){
   if(kind==='start')return this.onStart();
   if(kind==='back')return this.ctx.intro?this.onBack():this.onPause();
   if(kind==='ready')return this.handleReady(Number(v));
   if(kind==='accept')return this.send(Number(v),{action:'accept'});
   if(kind==='drive')return this.send(Number(v[0]),{action:'drive',upgradeId:v.slice(1)});
   if(kind==='garage'){this.page=this.page?'':'garage';this.index=0;this.peek=null}
   if(kind==='return'){this.peek=null;this.page='';this.index=0}
   if(kind==='owner'){this.owner=Number(v);this.index=0}
   if(kind==='choose'){this.index=Number(v);this.peek=null}
   this.paint();
 }
 send(seat,command){
   if(this.sim.phase!=='route'||!this.ctx||this.ctx.intro||this.ctx.onlineSeat!=null&&seat!==this.ctx.onlineSeat)return;
   if(this.stamp.version!==this.sim.roomVersion||this.stamp.choiceVersion!==this.sim.run.choiceVersion)return this.update(this.ctx);
   this.onCommand(seat,{...command,...this.stamp});
   if(this.ctx)this.update(this.ctx);
 }
 handleReady(seat){
   if(this.root.hidden||this.peek||!this.list[this.index]||this.list[this.index].disabled)return;
   const action=this.list[this.index],p=this.sim.run.proposals[seat];
   if(action.owner!=null&&seat!==action.owner)return;
   this.send(seat,journeyEquals(p,action.command)?{action:'clear'}:action.command);
 }
 poll(input,pads){
   if(this.root.hidden||this.mode==='travel')return;
   const cycle=dir=>{
     if(!this.list.length)return;
     for(let i=0;i<this.list.length;i++){
       this.index=(this.index+dir+this.list.length)%this.list.length;
       if(!this.list[this.index].disabled)break;
     }
     this.peek=null;this.paint();
   };
   if(input.consume('ArrowLeft')||input.consume('KeyA'))cycle(-1);
   if(input.consume('ArrowRight')||input.consume('KeyD'))cycle(1);
   if(input.consume('KeyG'))this.click('garage');
   for(const pad of pads){
     if(!pad)continue;
     const seat=this.ctx?.onlineSeat??input.padAssignments.get(pad.index);if(seat==null)continue;
     const prev=this.padState[pad.index],held=n=>!!pad.buttons[n]?.pressed;
     const now={chassis:held(5),left:held(14)||pad.axes[0]<-.65,right:held(15)||pad.axes[0]>.65,ready:held(0),garage:held(3)};
     this.padState[pad.index]=now;if(!prev)continue;
     if(now.left&&!prev.left)cycle(-1);
     if(now.right&&!prev.right)cycle(1);
     if(now.garage&&!prev.garage)this.click('garage');
     if(now.chassis&&!prev.chassis&&this.mode==='garage'){
       const run=this.sim.run,available=run.drives[seat];
       if(available.length>1)this.send(seat,{action:'drive',upgradeId:available[(available.indexOf(run.loadout.drive[seat])+1)%available.length]});
     }
     if(now.ready&&!prev.ready)this.handleReady(seat);
   }
 }
 update(ctx){
   const {run,phase,roomVersion}=this.sim;
   const show=ctx.visible&&(ctx.intro||phase==='route'||phase==='travel');
   if(!show){if(!this.root.hidden)this.reset();return}
   this.ctx=ctx;
   const stop=ctx.intro?'intro':run.currentNodeId;
   const key=[stop,ctx.onlineSeat,phase,roomVersion,run.choiceVersion].join('/');
   if(this.key!==key){
     if(this.stop!==stop)this.restartPanel();
     this.stop=stop;this.key=key;
     this.root.hidden=false;document.getElementById('hud').classList.add('in-expedition');
     const partner=ctx.onlineSeat==null?null:run.proposals[1-ctx.onlineSeat];
     if(partner){this.page=partner.action==='repair'?'garage':'';this.peek=null}
     this.paint(partner);
   }
   if(phase==='travel'&&!ctx.intro)this.chart.move(Math.min(1,1-run.travelT/RUN_TRAVEL_TIME));
 }
 paint(partner=null){
   const {run,phase,roomVersion}=this.sim,{intro,onlineSeat}=this.ctx;
   const node=getActNode(intro?'crash':run.currentNodeId),progress=getRunProgress(run);
   const offers=getPendingUpgradeOffers(run);
   const offer=offers.find(o=>o.seat===(onlineSeat??this.owner))??offers[0];
   const waiting=run.station&&!run.station.resolved;
   const mode=this.mode=intro?'intro':phase==='travel'?'travel':this.page|| (offer?'equip':waiting?'stop':'route');
   const old=this.root.contains(document.activeElement)?document.activeElement?.dataset:null;
   this.stamp={version:roomVersion,choiceVersion:run.choiceVersion};
   this.root.dataset.mode=mode;this.root.dataset.kind=node.kind;this.list=[];let title='Последняя смена',above='',extra='';
   if(mode==='garage'){
     title='Оснащение';
     this.list=this.garage();
     if(this.list[this.index]?.disabled)this.index=Math.max(0,this.list.findIndex(x=>!x.disabled));
     above='<h3>Ремонт корпуса &nbsp; '+journeyPrice(RUN_REPAIR.cost)+'</h3>';
     extra=this.loadout();
   }else if(mode==='equip'){
     if(this.offerKey!==offer.id){this.index=0;this.offerKey=offer.id}
     title=journeyGroups[offer.kind];
     above='<div class="j-owners">'+(offer.seat==null?journeyFace(0)+journeyFace(1)+'<h3>На двоих</h3>':offers.map(o=>'<button data-j="owner" data-v="'+o.seat+'" aria-pressed="'+(o===offer)+'" '+(onlineSeat!=null&&onlineSeat!==o.seat?'disabled':'')+'>'+journeyFace(o.seat)+journeyNames[o.seat]+'</button>').join(''))+'</div>';
     this.list=offer.choices.map(id=>{
       const u=getUpgradeDef(id);
       return {name:u.name,owner:offer.seat,command:{action:'equip',upgradeId:id,offerId:offer.id},
         body:'<div class="j-diagram" data-module="'+id+'">'+journeyDiagram(id,offer.seat)+'</div><div class="j-copy"><small>'+u.label+'</small><strong>'+u.name+'</strong><span>'+u.summary+'</span></div>',
         hint:journeyGuide(id,onlineSeat==null?offer.seat:0)+(id==='capacitor'&&run.loadout.shared.includes('sentry')?' Успеете довезти его до турели.':'')};
     });
   }else if(mode==='stop'){
     title=node.name;
     const market=node.kind==='market';
     above='<div class="j-scene">'+journeyScene(node)+'<div class="j-copy"><small>'+node.label+'</small><strong>'+(market?'Одна сделка за остановку':node.description)+'</strong>'+(market?'<span>На борту &nbsp; '+run.loadout.shared.map(id=>getUpgradeDef(id).name).join(' · ')+'</span>':'')+'</div></div>';
     this.list=getActActions(this.sim).map(item=>{
       const def=getUpgradeDef(item.upgradeId);
       const label=item.kind==='swap'?'Вместо «'+getUpgradeDef(run.loadout.shared[item.slot]).name+'»':item.kind==='buy'?'В свободное гнездо':item.kind==='kit'?'На один бой':item.kind==='pass'?'Без покупки':'';
       return {item,label,disabled:item.disabled,name:item.name+' '+label,command:{action:'station',optionId:item.id},
         body:'<div class="j-copy"><small>'+label+'</small><strong>'+item.name+'</strong><span>'+(def?def.summary:item.description)+'</span></div>'+(item.cost?journeyPrice(item.cost):''),
         hint:def?(journeyFit(run,item.slot,def.id)||journeyGuide(def.id,0)):null};
     });
     if(this.list[this.index]?.disabled&&!partner)this.index=this.list.findIndex(x=>!x.disabled);
   }else if(mode==='route'){
     this.list=getRunChoices(run).map(n=>({name:n.name,command:{action:'select',nodeId:n.id},body:journeyBrief(n,run)}));
   }
   if(partner)this.index=this.list.findIndex(x=>journeyEquals(partner,x.command));
   if(!this.list[this.index])this.index=0;
   const pick=this.list[this.index],dest=this.peek??pick?.command?.nodeId??(mode==='travel'?run.selectedNodeId:node.id);
   const mapped=['intro','travel','route'].includes(mode);
   this.mapEl.hidden=!mapped;
   if(mapped)this.chart.update(intro?null:run,dest,mode==='travel');
   this.header.innerHTML='<div class="j-title"><small>Акт I'+(intro?'':' &nbsp; / &nbsp; '+progress.completed+' из '+progress.total)+'</small><h2>'+title+'</h2></div>'+
     (intro?'<div class="j-stats">8 боёв &nbsp; · &nbsp; 4 остановки</div>':
     (mode==='garage'||mode==='travel'?'':journeyDamage(this.sim))+'<div class="j-stats">'+(progress.parts?'<span>Детали '+progress.parts+'/2</span>':'')+journeyPrice(run.scrap)+'</div>'+
     (mode==='travel'?'':'<button aria-label="'+(this.page?'Вернуться':'Гараж')+'" data-j="garage">'+(this.page?'← Вернуться':journeySign('service')+'<span>Гараж</span>')+'</button>'))+
     (mode==='travel'?'':'<button data-j="back" aria-label="'+(intro?'В меню':'Пауза')+'">'+(intro?'← В меню':'Ⅱ')+'</button>');
   if(this.peek||intro||mode==='travel'){
     this.panel.innerHTML='<div class="j-preview">'+journeyBrief(getActNode(dest),run,intro&&!this.peek)+'</div>';
   }else{
     this.panel.innerHTML=above+this.offerDeck(pick)+extra+
       (pick?.hint?'<div class="j-hint">'+pick.hint+'</div>':'');
   }
   this.footer.innerHTML=this.peek?'<button data-j="return" class="j-go">← Назад к выбору</button>':
     intro?'<div class="j-mission">'+journeyFace(0)+journeyFace(1)+'<span>Верните корабль в строй<small>Найдите силовой модуль и навигатор.</small></span></div><button data-j="start" class="j-go">В путь <span>↗</span></button>':
     mode==='travel'?'<div class="j-mission">В пути…</div>':this.confirm(node,pick);
   if(old?.j)this.root.querySelector('[data-j="'+old.j+'"]'+(old.v==null?'':'[data-v="'+old.v+'"]'))?.focus({preventScroll:true});
 }
 offerDeck(pick){
   const selected=x=>x===pick&&!x.disabled;
   const card=(x,inner)=>'<button data-j="choose" data-v="'+this.list.indexOf(x)+'" aria-pressed="'+selected(x)+'" '+(x.item?.upgradeId?'aria-label="'+x.name+' · '+x.item.cost+' лома" ':'')+(x.disabled?'disabled':'')+'>'+inner+'</button>';
   if(!this.list.some(x=>x.item?.upgradeId))return '<div class="j-deck">'+this.list.map(x=>card(x,x.body)).join('')+'</div>';
   const slots=new Map();
   for(const x of this.list){
     const id=x.item.upgradeId??'other';
     if(!slots.has(id))slots.set(id,[]);
     slots.get(id).push(x);
   }
   const rows=[];
   for(const [id,options] of slots){
     if(id==='other'){
       rows.push('<div class="j-deck j-small">'+options.map(x=>card(x,x.body)).join('')+'</div>');
       continue;
     }
     const def=getUpgradeDef(id);
     rows.push('<section class="j-sale"><div class="j-product">'+journeyDiagram(id)+'<div class="j-copy"><strong>'+def.name+'</strong><span>'+def.summary+'</span></div></div><div class="j-deck">'+
       options.map(x=>card(x,'<span class="j-price-label">'+x.label+'</span>'+journeyPrice(x.item.cost))).join('')+'</div></section>');
   }
   return '<div class="j-stock">'+rows.join('')+'</div>';
 }
 garage(){
   return ['atlas','vector','core'].map((target,i)=>{
     const {hull,amount}=getRunRepair(this.sim,target);
     return {name:journeyNames[i],command:{action:'repair',target},disabled:!amount||this.sim.run.scrap<RUN_REPAIR.cost,
       body:(i<2?journeyFace(i):journeySign('service'))+'<div class="j-copy"><strong>'+journeyNames[i]+'</strong>'+journeyGauge(hull)+'<span>'+(amount?'Ремонт +'+journeyNum(amount):'Исправен')+'</span></div>'};
   });
 }
 loadout(){
   const {loadout:l,drives,flags}=this.sim.run,local=this.ctx.onlineSeat;
   const gear=id=>id?'<span title="'+getUpgradeDef(id).description+'">'+getUpgradeDef(id).name+'</span>':'';
   return '<div class="j-rigs">'+[0,1].map(s=>'<section><h3>'+journeyNames[s]+'</h3><div>'+drives[s].map(id=>
     '<button data-j="drive" data-v="'+s+id+'" aria-pressed="'+(l.drive[s]===id)+'" '+(local!=null&&local!==s?'disabled':'')+'>'+getUpgradeDef(id).name+'</button>').join('')+'</div><p>'+journeyGuide(l.drive[s],local==null?s:0)+'</p>'+gear(l.personal[s])+gear(l.portal[s])+'</section>').join('')+
     '<section><h3>На двоих</h3>'+l.shared.map(id=>'<b>'+getUpgradeDef(id).name+'</b><p>'+getUpgradeDef(id).summary+'</p>').join('')+(flags.kit?'<span>Ремкомплект</span>':'')+'</section></div>';
 }
 confirm(node,pick){
   const {run}=this.sim,local=this.ctx.onlineSeat;
   const votes=run.proposals;
   const label=this.mode==='route'?'Выезд':this.mode==='equip'?'Установить':this.mode==='garage'?'Ремонт':'Выбрать';
   const hint=this.mode==='equip'&&getUpgradeDef(pick?.command?.upgradeId)?.scope==='drive'&&(local==null||local===pick.owner)?'Штатный ход можно вернуть в гараже. Все шасси откроются после шестого боя.':pick?.disabled?(this.list.every(x=>!getRunRepair(this.sim,x.command.target).amount)?'Все корпуса исправны':'Мало лома для ремонта'):
     this.mode==='stop'?(node.kind==='market'?(pick.item.cost?'Остаток после покупки · '+journeyPrice(run.scrap-pick.item.cost):'Лом останется у вас'):'Решите вместе'):
     pick?.owner!=null&&local!=null&&pick.owner!==local?'Выбирает '+journeyNames[pick.owner]:journeyResult(run,node);
   if(this.mode==='garage'&&pick?.disabled)return '<span class="j-receipt">'+hint+'</span><button data-j="return">← Вернуться</button>';
   let details='<span class="j-receipt">'+hint+'</span>',buttons='';
   for(const s of [0,1]){
     if(pick?.owner!=null&&pick.owner!==s)continue;
     const vote=votes[s],matches=journeyEquals(vote,pick?.command),other=local!=null&&local!==s;
     if(vote&&!matches){
       const option=getActActions(this.sim).find(x=>x.id===vote.optionId);
       const name=this.list.find(x=>journeyEquals(vote,x.command))?.name??(vote.target?'Ремонт · '+journeyNames[['atlas','vector','core'].indexOf(vote.target)]:getActNode(vote.nodeId)?.name??getUpgradeDef(vote.upgradeId)?.name??option?.name??'Другой выбор');
       details='<button class="j-counter" data-j="accept" data-v="'+(1-s)+'">'+journeyNames[s]+' · '+name+(option?.cost?' · '+journeyPrice(option.cost):vote.target?' · '+journeyPrice(RUN_REPAIR.cost):'')+' — принять</button>';
       if(local===s)details='<span>Ваш выбор · '+name+'</span>';
     }
     buttons+='<button class="j-ready seat-'+s+'" data-j="ready" data-v="'+s+'" '+(other||!pick||pick.disabled?'disabled':'')+' aria-pressed="'+!!matches+'">'+
       (other?'':'<kbd>'+(local!=null?1:s+1)+'</kbd>')+journeyNames[s]+'<span>'+(matches?'✓':other?'…':label)+'</span></button>';
   }
   return details+'<div class="j-controls">'+buttons+'</div>';
 }
}
