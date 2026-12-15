import { getLevelDef } from './levels.js';
import { getEncounterDef } from './encounters.js';
import { CFG } from './config.js';
import { len, segAABB, segCircle } from './math.js';
import { hazardLane } from './hazard.js';

// Each wave carries the earliest warning time in seconds. Sector coordinates
// live with the geometry, independently of the enemy recipe.
const ACT_FIGHTS={
  crash:{base:'crash_intro',b:1,names:['Обломки']},
  crossing:{base:'crash_intro',b:2,names:['Открытый переезд','Грузовая полоса'],duration:32,cap:2,title:'Прикройте переезд',
    groups:[[0,'shooter:north'],[15,'shooter:west','shooter:east']]},
  sort:{base:'battery_split',b:2,names:['Два прохода','Смещённый конвейер'],duration:32,cap:2,title:'Прикройте сортировку',
    groups:[[0,'shooter:east'],[15,'shooter:west','shooter:east']]},
  power:{base:'battery_split',b:3,names:['Центральная лента','Короткая лента'],duration:46,cap:3,title:'Силовой модуль',
    groups:[[0,'shield:west'],[14,'shooter:east','shooter:west'],[30,'shooter:west','shield:east']]},
  kiln:{base:'foundry_front',b:4,names:['Открытая печь','Боковой заслон'],duration:42,cap:3,title:'Прикройте плавильню',
    groups:[[0,'bomber:north'],[13,'shooter:west','shooter:east'],[27,'bomber:east','shooter:west']]},
  press:{base:'service_repair',b:5,names:['Длинный проезд','Смещённые прессы'],duration:42,cap:3,title:'Прикройте сборщик',
    groups:[[0,'shooter:east','rammer:west'],[15,'shooter:north'],[28,'rammer:east','shooter:west']]},
  drain:{base:'service_repair',b:6,names:['Два шлюза','Боковая дамба'],duration:46,cap:3,title:'Сброс воды',
    groups:[[0,'shooter:west','shield:east'],[16,'shooter:east','rammer:west'],[31,'shooter:west','shooter:north']]},
  quarry:{base:'scrap_raid',b:6,names:['Угольная петля','Двойной обход'],duration:50,cap:4,title:'Погрузка лома',
    groups:[[0,'shooter:east','shield:west'],[15,'bomber:north','shooter:east','shooter:west'],[35,'rammer:west','shield:east']]},
  nav:{base:'navigation_recovery',b:7,names:['Скошенный угол','Два окна'],duration:55,cap:4,title:'Навигационный блок',
    groups:[[0,'shooter:north','shield:west'],[18,'bomber:east','shooter:west'],[36,'rammer:east','shooter:west','shooter:north']]},
  launch:{base:'launch_install',b:8,names:['Пусковой стол'],duration:65,cap:4,title:'Запуск корабля',
    groups:[[0,'shooter:west','shield:east'],[21,'bomber:north','shooter:west'],[44,'rammer:east','shield:west','shooter:north','shooter:east']]}
};
const actPoint=(x,z)=>({x,z});
const actBarrier=(x,z,hw,hd,h=1.35)=>({x,z,hw,hd,h});
const actMachine=(...args)=>({...actBarrier(...args),machine:true});
const actCrate=(x,z)=>({...actBarrier(x,z,.8,.68,1.05),crate:true});
const actClamp=(x,z,id='clamp_a')=>({x,z,radius:.62,id});
function actHash(seed,key){
  let value=0x811c9dc5;
  for(const c of 'act1/1/'+(seed>>>0)+'/'+key)value=Math.imul(value^c.charCodeAt(0),0x01000193);
  return (value^(value>>>16))>>>0;
}

function actGeometry(id,fight,variant,crane){
  const source=getLevelDef(getEncounterDef(fight.base).levelId);
  const level=structuredClone(source),op=level.operation;
  level.actBattle=fight.b;level.variant=variant?'B':'A';level.variantName=fight.names[variant];
  if(fight.b===1)return level;
  // Keep the perimeter (including the ship opening), emitter and transport
  // anchors. Only change the modules inside the playable footprint.
  const perimeter=level.walls.filter(w=>Math.abs(w.x)>=level.hx||Math.abs(w.z)>=level.hz||w.emitterBase);
  const blocks=(...items)=>{level.walls=[...perimeter,...items];};
  const signs=(a,b)=>{level.decor.signs=[a,b];};
  const p=actPoint,m=actMachine,w=actBarrier,c=actCrate;
  const v=variant;
  op.clamps=[];
  op.spawnSectors={
    west:[p(-7.6,-5.7),p(-9.4,-3.6),p(-5.4,-5.4)],
    east:[p(7.6,-5.7),p(9.4,-3.6),p(5.4,-5.4)],
    north:[p(0,-5.8),p(2.4,-6),p(-2.4,-6)]
  };
  if(id==='crossing'){
    signs('ПЕРЕЕЗД','ПУТЬ 02');
    blocks(c(-10.2,-6.2),c(10.2,6.1),m(8.9,-1.3,1.2,.9),v?w(-6,1.6,.7,1.45):c(-9.1,.2));
  }else if(id==='sort'){
    signs('ЛЕНТА','ОТБОР');
    blocks(m(v?-2:0,-1.1,v?2.45:3.2,1.05),m(v?4.6:8,1.5,.9,1.3),c(-8.4,1.3),c(10,6));
  }else if(id==='power'){
    op.clamps=[actClamp(-5.6,-.6)];
    blocks(m(v?.9:0,-.8,v?2.35:3.1,1.2,1.9),w(-8.4,1.4,.8,.8),w(8.4,1.4,.8,.8),
      c(-10.3,-6.25),c(10.2,6.1));
    if(!crane)level.walls.push({...c(-3.9,1.1),craneLoad:true});
  }else if(id==='kiln'){
    op.spawnSectors.north=[p(-3.2,-5.6),p(0,-5.6)];
    op.spawnSectors.east=[p(6,-5.6),p(7.5,-3.5),p(3,-5.1)];
    blocks(c(-10.1,-5.9),m(9.2,-5.7,1.2,.7),w(v?6.2:8.8,v?.8:2.6,.7,v?1.7:1.15));
  }else if(id==='press'){
    signs('ПРЕСС','ОТХОД');
    blocks(m(-5,-3.5,1.18,.82),m(5,-3.5,1.18,.82),w(-5-v,2,.8,.76),w(5+v,2,.8,.76),c(9.4,5.5));
    op.spawnSectors.west=[p(-9,-.6),p(-7,-.6),p(-8.1,-5.6)];
    op.spawnSectors.east=[p(8.4,-5.6),p(9,-.6),p(7,-.6)];
  }else if(fight.b===6){
    const hard=id==='quarry';
    signs(hard?'РАЗБОР':'ШЛЮЗ','РЕЛЕ');
    const spread=hard?3.2:4.25;
    blocks(m(-spread,-2.5,1.5,.75),m(spread,-2.5+v,1.5,.75),
      w(-4.4,2.4,.7,v?1.1:.7),w(4.4,2.4,v?1.1:.7,.7),c(9.3,5.8));
    op.relays=[-1,1].map((side,seat)=>({seat,x:side*7.3,z:(v?side*1.25:0)+(hard?-.35:.5),radius:1.25}));
  }else if(id==='nav'){
    op.spawnSectors.north=[p(0,-6.6),p(-3.4,-5.6),p(3.4,-5.6)];
    op.spawnSectors.east=[p(8.7,-1.1),p(6.7,-5.8),p(9.6,-5.6)];
    blocks(w(-5.4,-2.3,.76,v?1.3:1.7),w(5.4,-2.5,.76,v?1.6:1.15),m(0,-4.6,2.1,.66),
      c(-3.4,1.9),c(3.4,1.9),{...w(10.3,1.7,.48,1.22),breakable:true});
    op.clamps=[actClamp(-7.6,v?.9:.2),actClamp(7.6,v?.1:1,'clamp_b')];
  }else if(id==='launch'){
    op.relays=[-1,1].map((side,seat)=>({seat,x:side*6.4,z:1.2,radius:1.25}));
    op.clamps=[actClamp(0,-3.1,'stop')];
  }
  return level;
}

function actSchedule(id,level,fight,seed,night){
  const base=getEncounterDef(fight.base),b=fight.b;
  const pressure={maxWindups:b<=2?1:2,maxDangerous:b<=3?0:1,spacing:b<=2?.9:CFG.attackSpacing};
  if(b===1)return {...base,actBattle:b,pressure};
  const triggers=[],waves=fight.groups.map(([time,...group],squad)=>{
    triggers.push((time+(night&&id==='quarry'&&squad===1?6:0))/fight.duration);
    return group.map((entry,i)=>{
      const [type,sector]=entry.split(':'),sides=level.operation.spawnSectors[sector];
      const intro=squad===0&&(i===0||b===5);
      const point=intro?0:b===8?(squad+i)%sides.length:actHash(seed,id+'/flank/'+squad+'/'+i)%sides.length;
      const delay=b===2||b===5&&squad===0?i*3:i*1.4;
      return {type,sector,point,delay,required:intro,firstRam:b===5&&squad===0&&type==='rammer'};
    });
  });
  const task=b===8?'launch':b===6?'relays':level.operation.clamps.length?'clamps':'timed';
  const kind=b===8?'install':'extract';
  return {...base,actBattle:b,tutorial:false,pressure,waves,
    objective:{...base.objective,title:fight.title,kind,task,maxAlive:fight.cap,duration:fight.duration,triggers,rangedClearance:2.5}};
}

function actClearPoint(level,x,z,radius){
  if(Math.abs(x)>level.hx-radius||Math.abs(z)>level.hz-radius)return false;
  const {dock}=level.operation;
  if((x-dock.x)**2+(z-dock.z)**2<(radius+CFG.core.radius)**2)return false;
  for(const w of level.walls){
    const dx=Math.max(0,Math.abs(w.x-x)-w.hw),dz=Math.max(0,Math.abs(w.z-z)-w.hd);
    if(dx*dx+dz*dz<radius*radius)return false;
  }
  return true;
}
function actReturnLine(level,x,z,target){
  const dx=target.x-x,dz=target.z-z,d2=dx*dx+dz*dz,r=CFG.proj.orbR;
  if(d2<4||d2>100)return false;
  const {dock,clamps}=level.operation;
  if(segCircle(x,z,dx,dz,r,dock.x,dock.z,CFG.core.radius)!==null)return false;
  if(clamps.some(c=>c!==target&&segCircle(x,z,dx,dz,r,c.x,c.z,c.radius)!==null))return false;
  return !level.walls.some(w=>segAABB(x,z,dx,dz,r,w)!==null);
}
// Four-connected footprint on a quarter-unit grid. Tests can use scale=10
// to reproduce the finer reference measurement in docs/act-one-space.mjs.
function actReachable(level,radius,scale,targets=[]){
  const {hx,hz,operation:op}=level,width=hx*2*scale,count=width*hz*2*scale;
  const cells=new Uint8Array(count),queue=new Int32Array(count);
  const index=p=>Math.floor((p.z+hz)*scale)*width+Math.floor((p.x+hx)*scale);
  const x=i=>(i%width+.5)/scale-hx,z=i=>(Math.floor(i/width)+.5)/scale-hz;
  let free=0,end=0;
  for(let i=0;i<count;i++)if(actClearPoint(level,x(i),z(i),radius)){cells[i]=1;free++;}
  const visit=i=>{if(cells[i]===1){cells[i]=2;queue[end++]=i;}};
  visit(index(op.boarding[0]));
  const direct=targets.map(()=>0);
  for(let head=0;head<end;head++){
    const i=queue[head];
    if(i%width>0)visit(i-1);
    if(i%width<width-1)visit(i+1);
    visit(i-width);visit(i+width);
    for(let n=0;n<targets.length;n++)if(actReturnLine(level,x(i),z(i),targets[n]))direct[n]++;
  }
  return {free:free/count,connected:end===free&&end>0,reachable:p=>cells[index(p)]===2,lines:direct.map(n=>n/end)};
}
export function actLayoutIssue(level,battle,scale=4){
  const op=level.operation;
  for(const path of [op.entryPath,op.exitPath])for(let i=1;i<path.length;i++){
    const a=path[i-1],b=path[i];
    if(level.walls.some(w=>segAABB(a.x,a.z,b.x-a.x,b.z-a.z,CFG.core.radius,w)!==null))return 'vehicle-path';
  }
  const hero=actReachable(level,CFG.hero.radius,scale,op.clamps);
  const points=[...op.boarding,op.console,op.objective,...op.clamps,...op.relays??[]];
  if(!hero.connected||points.some(p=>!hero.reachable(p)))return 'hero-path';
  if(battle===3&&(hero.free<.75||hero.free>.81))return 'warehouse-area';
  if(hero.lines.some(share=>share<.30))return 'return-line';
  const largest=Math.max(...Object.values(CFG.enemy).map(e=>e.radius));
  const enemy=actReachable(level,largest,scale);
  for(const p of Object.values(op.spawnSectors).flat()){
    if(!actClearPoint(level,p.x,p.z,largest+.2)||!enemy.reachable(p))return 'spawn-path';
    if(len(p.x-op.dock.x,p.z-op.dock.z)<6||op.boarding.some(b=>len(p.x-b.x,p.z-b.z)<5))return 'spawn-distance';
  }
  for(let turn=0;turn<1;turn+=.125){
    let lanes=0;
    for(let i=0;i<32;i++){
      const angle=Math.PI*(i+turn)/16;
      if(hazardLane(level,level.emitter,Math.cos(angle),Math.sin(angle))>=5.32)lanes++;
    }
    if(lanes<8)return 'emitter-lanes';
  }
  return null;
}

// Each candidate has a finite authored geometry. Never reroll one that was
// already rejected for this configuration, or discard a paid crane change.
const actLayoutsChecked=new Map();
function actValidLayout(id,fight,variant,crane){
  const key=[id,variant,+crane].join('/');
  if(actLayoutsChecked.has(key))return actLayoutsChecked.get(key);
  const rejected=[];
  for(let i=0;i<Math.min(16,fight.names.length);i++){
    const candidate=(variant+i)%fight.names.length,level=actGeometry(id,fight,candidate,crane);
    const reason=actLayoutIssue(level,fight.b);
    if(reason){rejected.push({variant:level.variant,reason});continue;}
    level.rejected=rejected;
    actLayoutsChecked.set(key,level);
    return level;
  }
  throw new Error('No safe layout for '+id+': '+JSON.stringify(rejected));
}
const actLayoutCache=new Map();
function actFightData(run,node){
  // The early and late furnace visits share the very same plan.
  const id=node.id==='kilnB'?'kiln':node.id,fight=ACT_FIGHTS[id];
  if(!fight)return null;
  const seed=run.seed>>>0,crane=id==='power'&&!!run.flags?.crane,night=id==='quarry'&&!!run.flags?.night;
  const key=[seed,id,+crane,+night].join('/');
  if(actLayoutCache.has(key))return actLayoutCache.get(key);
  const variant=actHash(seed,id+'/floor')%fight.names.length;
  const level=actValidLayout(id,fight,variant,crane);
  const result={level,encounter:actSchedule(id,level,fight,seed,night)};
  if(actLayoutCache.size>=256)actLayoutCache.delete(actLayoutCache.keys().next().value);
  actLayoutCache.set(key,result);
  return result;
}
export function actLevel(run,node){return actFightData(run,node)?.level??null;}
export function actEncounter(run,node){return actFightData(run,node)?.encounter??null;}

// Use the same seed pipeline as the campaign in the art viewer.
export function actGallery(){
  const slides=[];
  for(const [id,fight] of Object.entries(ACT_FIGHTS)){
    const seeds=new Map();
    for(let seed=1;seed<=1024&&seeds.size<fight.names.length;seed++){
      const index=actHash(seed,id+'/floor')%fight.names.length;
      if(!seeds.has(index))seeds.set(index,seed);
    }
    for(const [index,name] of fight.names.entries()){
      if(!seeds.has(index))continue;
      for(const crane of id==='power'?[false,true]:[false]){
        slides.push({id,seed:seeds.get(index),name,crane});
      }
    }
  }
  return slides;
}
