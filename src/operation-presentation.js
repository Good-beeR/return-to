// Meaning belongs to the encounter, not to the arena or the reward fallback.
// This table is presentation-only: it never changes tasks, rewards or clocks.
const POWER_OPERATION_ART=Object.freeze({
  kind:'power',source:'power',label:'Силовой модуль',
  setup:'Подойдите к пульту',action:'Начать извлечение',
  title:'Извлечение силового модуля',hint:'Верните снаряды в крепления A и B. Прикрывайте сборщик.',
  ready:'Модуль закреплён — к сборщику',depart:'Уходим с силовым модулем'
});
export const OPERATION_PRESENTATIONS=Object.freeze({
  crash_intro:Object.freeze({kind:'lesson',source:null,label:'Учебный запуск',
    setup:'Запустите сборщик',action:'Запустить сборщик',title:'Перехват и ответ',
    hint:'Один ловит выстрел, второй наводится и отвечает.',
    ready:'Вернитесь к своим меткам',depart:'Экспедиция начинается'}),
  battery_split:POWER_OPERATION_ART,
  foundry_front:POWER_OPERATION_ART,
  service_repair:Object.freeze({kind:'repair',source:'repair',label:'Ремонтный стенд',
    setup:'Подключите ремонтный стенд',action:'Подключить стенд',title:'Сборка ремонтного комплекта',
    hint:'Прикрывайте работающий стенд. Ремонт будет получен после отправления.',
    ready:'Комплект готов — к сборщику',depart:'Забираем ремонтный комплект'}),
  scrap_raid:Object.freeze({kind:'scrap',source:'scrap',label:'Запас лома',
    setup:'Запустите погрузку лома',action:'Начать погрузку',title:'Погрузка лома',
    hint:'Прикрывайте сборщик, пока он собирает запас металла.',
    ready:'Лом погружен — к сборщику',depart:'Уходим с грузом'}),
  navigation_recovery:Object.freeze({kind:'navigation',source:'navigation',label:'Навигационный блок',
    setup:'Подойдите к пульту',action:'Начать извлечение',title:'Извлечение навигационного блока',
    hint:'Верните снаряды в крепления A и B. Прикрывайте сборщик.',
    ready:'Блок закреплён — к сборщику',depart:'Уходим с навигационным блоком'}),
  launch_install:Object.freeze({kind:'install',source:'assembly',label:'Корабельные модули',
    setup:'Подготовьте корабельные модули',action:'Подготовить модули',title:'Подготовка к запуску',
    hint:'Прикрывайте подготовку. Затем сборщик доставит команду к кораблю.',
    ready:'Модули готовы — на борт',depart:'К трапу корабля'})
});

export function getOperationPresentation(sim){
  const encounter=sim.getEncounter?.();
  const b=encounter?.actBattle;
  if(b>1){
    const art=[2,4,5,6].includes(b)?OPERATION_PRESENTATIONS.scrap_raid:OPERATION_PRESENTATIONS[encounter.id];
    const objective=encounter.objective,relays=objective.task==='relays'||objective.task==='launch';
    const hint=relays?'Встаньте каждый в свой круг и включите реле.':
      b===3?'Верните снаряд в боковое крепление.':art.hint;
    return {...art,setup:'Подойдите к пульту',title:objective.title,hint,
      action:relays?'Подать питание':art.action,ready:'Вернитесь к своим меткам'};
  }
  return OPERATION_PRESENTATIONS[encounter?.id]??{
    kind:'work',source:'scrap',label:encounter?.objective?.title??'Операция',
    setup:'Подключите сборщик',action:encounter?.objective?.actionName??'Начать работу',
    title:encounter?.objective?.title??'Работа сборщика',hint:encounter?.objective?.hint??'Прикрывайте сборщик.',
    ready:'Работа завершена — к сборщику',depart:'Покидаем стоянку'
  };
}

export function getOperationKey(seat,onlineSeat=null){return onlineSeat===null?String(seat+1):'1';}

// Keep the camera and both kinds of world labels in the same fixed frame.
// No phase, hint or remaining time can change these margins mid-fight.
export function operationHudInsets(width,height,online=false){
  const narrow=width<700,short=!narrow&&height<=540;
  return {top:(narrow?88:short?46:58)+(online?18:0),bottom:narrow?138:short?72:96};
}

// Use the rendered plane endpoints, including the second branch of a split
// return. This follows the interpolated preview without recalculating the aim.
export function projectOperationObstacles(renderer,vector,sim){
  const {w,h,camera}=renderer,occupied=[],lines=[],heroes=[];
  const screen=()=>{
    vector.project(camera);
    return {x:(1+vector.x)*w/2,y:(1-vector.y)*h/2};
  };
  const reserve=(pos,radius,height)=>{
    if(!pos)return;
    const top=screenAt(pos.x-radius,(pos.y??0)+height,pos.z-radius);
    const bottom=screenAt(pos.x+radius,pos.y??0,pos.z+radius);
    const rect={x:top.x,y:top.y,width:bottom.x-top.x,height:bottom.y-top.y};
    occupied.push(rect);return rect;
  };
  const screenAt=(x,y,z)=>{vector.set(x,y,z);return screen();};
  const reserveLine=plane=>{
    if(!plane?.visible)return;
    vector.set(0,0,-.5).applyMatrix4(plane.matrixWorld);const start=screen();
    vector.set(0,0,.5).applyMatrix4(plane.matrixWorld);lines.push({start,end:screen()});
  };
  for(const [seat,mesh] of renderer.heroMeshes.entries()){
    heroes[seat]=reserve(mesh.root.position,.55,1.9);
    if(!mesh.preview.visible)continue;
    reserveLine(mesh.line);
    if(mesh.secondaryPreview.visible)reserveLine(mesh.secondaryLine);
  }
  for(const pool of Object.values(renderer.enemyPools??{}))for(const mesh of pool){
    if(!mesh.root.visible)continue;
    reserveLine(mesh.aim);reserveLine(mesh.strip);
  }
  if(renderer.emitterMesh?.root.visible)reserveLine(renderer.emitterMesh.aim);
  reserve(renderer.coreMesh?.root.position,.9,1.35);
  for(const enemy of sim.enemies)if(!enemy.dead)reserve(enemy,enemy.radius,1.5);
  for(const shot of sim.projectiles)reserve(shot,shot.radius??.16,.68);
  return {occupied,lines,heroes};
}

// Clip the centreline against the padded label, keeping diagonal shots clear
// without treating their entire bounding box as occupied.
function crossesPrompt({start,end},rect){
  let near=0,far=1;
  for(const axis of ['x','y']){
    const a=rect[axis]-6-start[axis],b=a+(axis==='x'?rect.width:rect.height)+12;
    const delta=end[axis]-start[axis];
    if(Math.abs(delta)<1e-6){if(a>0||b<0)return false;continue;}
    near=Math.max(near,Math.min(a/delta,b/delta));
    far=Math.min(far,Math.max(a/delta,b/delta));
    if(near>far)return false;
  }
  return true;
}

// Screen-space placement shared by the contextual hints. Try nearby positions
// first; fixed HUD and payload tags remain readable even at the bottom edge.
export function placeOperationPrompt(anchor,width,height,viewport,occupied=[],lines=[],side=0){
  const margin=10,clampX=x=>Math.max(margin,Math.min(viewport.width-width-margin,x));
  const clampY=y=>Math.max(viewport.top??90,Math.min(viewport.height-height-(viewport.bottom??170),y));
  const candidates=(side?[
    ...[side,-side].map(sign=>({x:anchor.x+sign*(anchor.width/2+12+width/2)-width/2,y:anchor.y-height/2})),
    {x:anchor.x-width/2,y:anchor.y-anchor.height/2-height-12},
    {x:anchor.x-width/2,y:anchor.y+anchor.height/2+12}
  ]:[
    {x:anchor.x-width/2,y:anchor.y+18},
    {x:anchor.x-width/2,y:anchor.y-height-18},
    {x:anchor.x+22,y:anchor.y-height/2},
    {x:anchor.x-width-22,y:anchor.y-height/2},
    {x:anchor.x-width/2,y:anchor.y+height+34}
  ]).map(p=>({x:clampX(p.x),y:clampY(p.y),width,height}));
  const overlap=(a,b)=>Math.max(0,Math.min(a.x+a.width,b.x+b.width+7)-Math.max(a.x,b.x-7))*Math.max(0,Math.min(a.y+a.height,b.y+b.height+7)-Math.max(a.y,b.y-7));
  const scoreOf=candidate=>occupied.reduce((sum,rect)=>sum+overlap(candidate,rect),0)+
    (lines.some(line=>crossesPrompt(line,candidate))?width*height:0);
  let chosen=candidates[0],best=Infinity;
  for(const candidate of candidates){
    const score=scoreOf(candidate);
    if(score<best){chosen=candidate;best=score;}
    if(score===0)return candidate;
  }
  // Two nearby bodies can occupy every close candidate. In that case try the
  // actual free edges before accepting an overlap with a character or HUD.
  const edges=occupied.flatMap(rect=>[
    {x:anchor.x-width/2,y:rect.y-height-10},
    {x:anchor.x-width/2,y:rect.y+rect.height+10},
    {x:rect.x-width-10,y:anchor.y-height/2},
    {x:rect.x+rect.width+10,y:anchor.y-height/2}
  ]).map(p=>({x:clampX(p.x),y:clampY(p.y),width,height}));
  const distance=p=>(p.x+width/2-anchor.x)**2+(p.y+height/2-anchor.y)**2;
  edges.sort((a,b)=>distance(a)-distance(b));
  for(const candidate of edges){
    const score=scoreOf(candidate);
    if(score<best){chosen=candidate;best=score;}
    if(score===0)return candidate;
  }
  return chosen;
}
