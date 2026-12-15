import { getLevelDef } from './levels.js';
import { getEncounterDef, resolveEncounter } from './encounters.js';
import { OPERATION_PRESENTATIONS } from './operation-presentation.js';

// Draw a shallow elevation above the actual footprint. Hatch lines stop at
// the bevel so multiple charts can coexist without clip paths or shared IDs.
function mapPlanBlock(wall,w,d){
  if(wall.emitterBase)return '<circle r="4" fill="#65547e" stroke="#ad96d7"/><circle r="1.7" fill="#ecdaff"/>';
  const y=Math.round(wall.h*2.5),a=w-1,b=d-1;
  const face=`M${-w} ${-b}l1 -1H${a}l1 1V${b}l-1 1H${-a}l-1 -1Z`;
  let ink='';
  if(wall.crate)ink=`M${-a} ${-b}L${a} ${b}M${-a} ${b}L${a} ${-b}`;
  else for(let i=5;i<2*(a+b);i+=5){
    const dx=Math.min(2*a,i),dy=i-dx,l=Math.min(dx,2*b-dy);
    ink+=`M${dx-a} ${dy-b}l${-l} ${l}`;
  }
  return `<path d="${face}" fill="#56445e" stroke="#180f23" stroke-width="2"/>
    <g transform="translate(0 ${-y})">
      <path d="${face}" fill="${wall.crate?'#986b60':wall.breakable?'#b37756':'#8d7794'}" stroke="#e1cdd3"/>
      <path d="${ink}" stroke="#3a2946" stroke-width="1.5" opacity=".8"/>
      <path d="M${-a} ${-d}H${a}" stroke="#ffe8cb" stroke-width="1.5"/>
    </g>`;
}

// The same layout can host two encounters. Resolve the first squad from the
// selected encounter, and show the actual disembarkation pads used in play.
export function mapPlan(node,prepared=null){
  const encounter=prepared?.encounter??getEncounterDef(node?.encounterId),level=prepared?.level??getLevelDef(encounter?.levelId);
  if(!level||!encounter)return '';
  const {hx,hz,operation:op,walls,barrel}=level;
  const x=v=>Math.round(v*104/hx),z=v=>Math.round(v*49/hz);
  const at=(kind,p,body)=>`<g data-mark="${kind}" transform="translate(${x(p.x)} ${z(p.z)})">${body}</g>`;
  let grid='',rim='',blocks='';
  for(let i=-hx+2;i<hx;i+=2)grid+=`M${x(i)} -49v98`;
  for(let i=-hz+2;i<hz;i+=2)grid+=`M-104 ${z(i)}h208`;
  for(const w of walls){
    if(Math.abs(w.x)>=hx||Math.abs(w.z)>=hz){
      rim+=`M${x(w.x-w.hw)} ${z(w.z-w.hd)}H${x(w.x+w.hw)}V${z(w.z+w.hd)}H${x(w.x-w.hw)}Z`;
    }else blocks+=at('cover',w,mapPlanBlock(w,x(w.hw),z(w.hd)));
  }
  const first=resolveEncounter(encounter,level,node).waves[0]??[];
  const squad=first.map(p=>at('contact',p,`<path d="${p.type==='bomber'?'M0 -5L5 0 0 5 -5 0Z':'M-5 -3H5L0 5Z'}" fill="#ff816d" stroke="#180f23" stroke-width="1.5"/>`)).join('');
  const clamps=op.clamps.map(p=>at('clamp',p,`<circle r="6" stroke="#ffbe47" stroke-width="1.6" fill="#382737"/>
    <path d="M0 -8v4M0 4v4M-8 0h4M4 0h4" stroke="#ffce6c" stroke-width="2"/><circle r="2" fill="#ffce6c"/>`)).join('');
  const pilots=op.boarding.map((p,i)=>at('pilot',p,`<rect x="-5" y="-5" width="10" height="10" rx="${i?2:5}" fill="${i?'#4ee0ed':'#ffb036'}" stroke="#191023" stroke-width="1.5"/>
    <path d="M-1.5 0v1M1.5 0v1" stroke="#191023" stroke-width="1.8"/>`)).join('');
  const source=OPERATION_PRESENTATIONS[encounter.id]?.source;
  const cargo=source==='repair'?'M-2.5 0h5M0 -2.5v5':'M0 -2.5L2.5 0 0 2.5 -2.5 0Z';
  return `<svg xmlns="http://www.w3.org/2000/svg" class="map-plan" viewBox="-120 -60 240 120" aria-hidden="true" fill="none" stroke-linejoin="round" stroke-linecap="round">
    <path d="M-113 -60H120V53L113 60H-120V-53Z" fill="#261c31"/>
    <path d="${grid}" stroke="#6e597d" stroke-width=".7" opacity=".55"/>
    <path d="${rim}" stroke="#baa7b9" stroke-width=".8" fill="#735e7d"/>
    <path d="M-113 -45v-11h14M99 -56h14v11M-113 45v11h14M99 56h14V45" stroke="#ffdfae" stroke-width="1.5"/>
    ${blocks}
    ${barrel?at('barrel',barrel,'<rect x="-4" y="-4" width="8" height="8" rx="2" fill="#b16d43" stroke="#f4b875"/><path d="M-4 0h8" stroke="#401f32" stroke-width="2"/>'):''}
    ${squad}${clamps}${(op.relays??[]).map((p,i)=>at('relay',p,'<path d="M0 -5L5 0 0 5 -5 0Z" fill="'+(i?'#4ee0ed':'#ffb036')+'"/>')).join('')}
    ${op.shipDock?at('exit',op.shipDock,'<path d="M-6 2l6 -5 6 5M-6 -4l6 -5 6 5" stroke="#ffbe47" stroke-width="2"/>'):''}
    ${source?at('cargo',op.objective,`<path d="${cargo}" stroke="#ffbe47" stroke-width="2"/>`):''}
    ${at('console',op.console,'<path d="M-3 0H3" stroke="#ffbe47" stroke-width="2.5"/>')}
    ${at('collector',op.dock,`<path d="M-9 -3h18v8H-9Z" fill="#43333d" stroke="#e6c399"/>
      <path d="M-6 -3l3 -3h6l3 3v9H-6Z" fill="#ffbe47" stroke="#180f23" stroke-width="1.5"/>
      <path d="M-3 -2h6" stroke="#fff1d0" stroke-width="2"/><path d="M-3 2h6" stroke="#301f39" stroke-width="2.5"/>`)}
    ${pilots}
  </svg>`;
}
