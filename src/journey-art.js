import { ACT_NODES } from './act.js';
import { mapLandmark } from './map-landmarks.js';
import { mapTerrain } from './map-terrain.js';
import { moduleDiagram } from './module-diagram.js';

export const JOURNEY_KINDS={fight:'Бой',event:'Событие',market:'Рынок',service:'Мастерская',elite:'Тяжёлый бой',final:'Запуск'};
const journeySigns={
 fight:'<path d="M12 16l7 7-7 7m22-14-7 7 7 7"/><circle cx="23" cy="23" r="2" fill="currentColor"/>',
 elite:'<path d="m11 18 12-6 12 6m-24 8 12-6 12 6m-24 8 12-6 12 6"/>',
 event:'<circle cx="23" cy="23" r="2.5" fill="currentColor"/><path d="M18 18q-5 5 0 10m10-10q5 5 0 10m-14-14q-8 9 0 18m18-18q8 9 0 18"/>',
 market:'<path d="M14 24v9h18v-9M11 20l4-7h16l4 7q-2 6-8 1-4 5-8 0-5 5-8-1Zm9-7-1 7m7-7 1 7M21 33v-6h5v6"/>',
 service:'<path d="M21 15l4 4 5-1 2-6q5 12-6 13l-9 10-5-5 10-9q-3-4-1-6Z"/>',
 final:'<path d="M18 29q-4-11 5-21 9 10 5 21Zm-1-7-4 4v7l6-4m10-7 4 4v7l-6-4M23 33v5"/><circle cx="23" cy="19" r="2"/>'
};
export function journeySign(kind){
 const base=kind==='event'?'M23 1 45 23 23 45 1 23Z':kind==='service'?'M8 5h30l3 3v30l-3 3H8l-3-3V8Z':kind==='market'||kind==='final'?'M23 3a20 20 0 1 0 .1 0Z':'M23 2l18 10v22L23 44 5 34V12Z';
 return '<svg viewBox="0 0 46 46" focusable="false" aria-hidden="true" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round"><path d="'+base+'" stroke="#150f1e" stroke-width="5" fill="var(--fill,#37283b)"/><path d="'+base+'" stroke-width="1.8"/><g stroke-width="2.4">'+journeySigns[kind]+'</g></svg>';
}


const journeyTruck=`<svg viewBox="0 0 74 64" aria-hidden="true" stroke="#181223" stroke-width="3" stroke-linejoin="round">
 <ellipse cx="36" cy="55" rx="33" ry="7" stroke="none" fill="#1b1624" opacity=".65"/>
 <g class="truck-bob">
 <path d="M56 30V7" stroke-width="3.5"/><circle cx="56" cy="7" r="4.6" fill="#ffb535"/>
 <rect x="7" y="23" width="60" height="32" rx="8" fill="#746078"/>
 <rect x="6" y="36" width="62" height="19" rx="7" fill="#2c2539"/>
 <path d="m18 13 35-1q6 0 8 8l2 18-51 1 1-19q1-7 5-7Z" fill="#ffb12f"/>
 <path d="M18 18h36l2 14H16Z" fill="#1c1c30"/>
 <path d="M26 27v-4m21 0v4" stroke="#9ff9ee" stroke-width="4" stroke-linecap="round"/>
 <path d="M12 38h50v10H12Z" fill="#e1a97c"/>
 <path d="M23 39h28v12H23Z" fill="#423244"/><path d="M29 43h16m-16 4h16" stroke="#e0b995" stroke-width="1.6"/>
 <g fill="#fff1bc"><circle cx="15" cy="43" r="6"/><circle cx="59" cy="43" r="6"/></g>
 </g></svg>`;

// All roads and stations share one layout. Decorative landmarks cannot become extra hit targets.
const journeyPoint=n=>[63+(n.n-1)*97.5,174+n.row*89+(n.n===7?12:0)];
const journeyLocation=n=>{const [x,y]=journeyPoint(n);return 'left:'+x/12+'%;top:'+y/3.5+'%'};
const journeyEdges=ACT_NODES.flatMap(n=>n.next.map(id=>{
  const [x,y]=journeyPoint(n),[ex,ey]=journeyPoint(ACT_NODES.find(t=>t.id===id)),mid=(x+ex)/2;
  return {a:n.id,b:id,d:'M'+x+' '+y+'C'+mid+' '+y+' '+mid+' '+ey+' '+ex+' '+ey};
}));
function journeyScenery(){
 return `<div class="j-earth" aria-hidden="true">${mapTerrain()}</div>
 <div class="j-region"><span>Разъезд</span><span>Литейная</span><span>Космопорт</span></div>
 ${['crash','power_foundry','launch'].map((id,i)=>'<div aria-hidden="true" class="j-district district-'+i+'">'+mapLandmark(id)+'</div>').join('')}
 <svg class="j-lines" aria-hidden="true" width="100%" height="100%" viewBox="0 0 1200 350" preserveAspectRatio="none">
 ${journeyEdges.map(e=>'<path class="j-bed" d="'+e.d+'"/>').join('')}
 ${journeyEdges.map(e=>'<path data-road d="'+e.d+'"/>').join('')}</svg>
 ${ACT_NODES.map(n=>'<button type="button" class="j-pin" data-stop="'+n.id+'" data-kind="'+n.kind+'" style="'+journeyLocation(n)+'" title="'+n.name+'" aria-label="'+n.n+'. '+n.name+'. '+JOURNEY_KINDS[n.kind]+'">'+journeySign(n.kind)+'<span>'+n.name+'</span></button>').join('')}
 <div class="j-truck" aria-hidden="true">${journeyTruck}</div>`;
}
export class JourneyChart{
 constructor(root,onInspect){
   this.root=root;root.innerHTML='<div class="j-chart"><div class="j-contour">'+journeyScenery()+'</div></div><div class="j-key">'+Object.entries(JOURNEY_KINDS).map(([id,label])=>'<span data-kind="'+id+'">'+journeySign(id)+label+'</span>').join('')+'</div>';
   this.buttons=[...root.querySelectorAll('[data-stop]')];
   this.roads=[...root.querySelectorAll('[data-road]')];this.truck=root.querySelector('.j-truck');
   this.buttons.forEach(b=>b.onclick=()=>onInspect(b.dataset.stop));
 }
 update(run,inspect,travel=false){
   const id=run?.currentNodeId??'crash',visited=run?.completed??[],current=ACT_NODES.find(n=>n.id===id);
   const future=new Set(),follow=n=>{if(future.has(n.id))return;future.add(n.id);for(const next of n.next)follow(ACT_NODES.find(t=>t.id===next))};
   follow(current);
   this.buttons.forEach((b,i)=>{
     const n=ACT_NODES[i],active=n.id===inspect;
     b.setAttribute('aria-pressed',String(active));b.disabled=travel;
     b.classList.toggle('is-here',!travel&&id===n.id);
     b.dataset.state=n.id===id?'here':visited.includes(n.id)?'past':!future.has(n.id)?'off':run&&current.next.includes(n.id)?'next':'later';
   });
   this.roads.forEach((p,i)=>{
     const {a,b}=journeyEdges[i];
     p.setAttribute('class',a===id&&run?(b===inspect?'j-chosen':'j-open'):visited.includes(a)&&(visited.includes(b)||b===id)?'j-past':future.has(a)?'j-road':'j-lost');
   });
   const from=journeyPoint(current),dest=ACT_NODES.find(n=>n.id===inspect)??current;
   this.from=from;this.to=journeyPoint(dest);this.move(0);
   const c=this.root.querySelector('.j-chart');
   const target=travel?current:dest;
   if(this.last!==target.id||!this.root.offsetWidth){
     this.last=target.id;
     c.scrollLeft=this.buttons.find(b=>b.dataset.stop===target.id).offsetLeft-c.clientWidth/2;
   }
 }
 move(t){
   const [x,y]=this.from,[u,v]=this.to;
   this.truck.style.left=(x+(u-x)*(1.5*t-1.5*t*t+t*t*t))/12+'%';
   this.truck.style.top=(y+(v-y)*t*t*(3-2*t))/3.5+'%';
 }
}

const journeyParts={
 standard:'M-16 1h32v11h-32ZM-13 12v4h6v-4m14 0v4h6v-4',
 tracks:'M-26 -7h12v24h-12Zm40 0h12v24H14ZM-26 0h12m-12 8h12m28-8h12M14 8h12',
 hover:'M-24 0q24 10 48 0l-5 8q-19 6-38 0Zm7 16h34m-25 5H8',
 relay:'M-6 -22V-31h12v9L18-15l-6 10-12-5-12 5-6-10Z',
 capacitor:'M-24 -6h12v19h-12Zm36 0h12v19H12Z'
};
export function journeyDiagram(id,seat=0){
 const found=moduleDiagram(id);if(found)return found;
 const tone=seat?'#60dce2':'#ffb62e';
 const front=id==='sentry';
 const tech=front?`<path d="M105 64h70l-7-17h-59Z" fill="#957685"/><rect x="116" y="25" width="43" height="27" rx="8" fill="#ffae37"/>
 <rect x="144" y="29" width="30" height="15" rx="5" fill="#a3a0b0"/><circle cx="128" cy="38" r="6.5" fill="#fff6ae"/>
 <path stroke="#ffd679" d="M180 36h48m-8-7 9 7-9 7" fill="none"/><path stroke="#7ae9e9" stroke-dasharray="3 5" d="M39 36h71"/>
 <circle r="8" cx="70" cy="36" stroke="#78e6da" fill="#fff5bb"/>`
 :`<g transform="translate(137 44)" fill="${tone}"><path d="${journeyParts[id]??journeyParts.standard}" stroke-width="3"/>
 <use href="#${seat?'faceVector':'faceAtlas'}" transform="translate(-18 -28) scale(.58)"/>
 ${id==='capacitor'?'<circle cx="65" cy="-4" r="21" stroke="#9fe7e0" fill="#32263e"/><path d="M65-19V-4L75 0" fill="none" stroke="#ffe0a2"/>':
 id==='relay'?'<path d="M-41 -4h-29m94 0h42m-8-8 9 8-9 8" stroke="#fff4b8" fill="none"/><circle cx="81" cy="-4" r="8" stroke="#ffd07a" fill="#fff2b0"/>':
 id==='tracks'?'<path d="M-46 12A48 19 0 1 1 45 14m-8-6 8 7 11-2M0-35v8" fill="none" stroke="#ffdc8c"/>':
 id==='hover'?'<path stroke="#79e6eb" d="M-80-9h45m-26 9h23m-41 8h38m72-9h48m-8-8 9 8-9 8" fill="none"/>':
 '<path d="M-48-13v25m-6-18 6-8 6 8m88 0 6-8 6 8m-6-7v25" fill="none" stroke="#ffe6aa"/>'}
 </g>`;
 return '<svg viewBox="0 0 280 84" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" stroke="#100f1b" stroke-width="3"><ellipse cx="138" cy="68" rx="43" ry="5" fill="#17111f" stroke="none"/>'+tech+'</svg>';
}
