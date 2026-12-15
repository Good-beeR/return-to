import { CFG } from './config.js';
import { len, segAABB } from './math.js';

function contentRequire(condition,message){if(!condition)throw new Error('Content validation: '+message);}
function contentFinite(value,path){contentRequire(Number.isFinite(value),path+' must be finite');}
function contentPositive(value,path){contentFinite(value,path);contentRequire(value>0,path+' must be positive');}
function contentPoint(point,path){contentRequire(point&&typeof point==='object',path+' is missing');contentFinite(point.x,path+'.x');contentFinite(point.z,path+'.z');}
function contentIds(items,path){
  contentRequire(Array.isArray(items)&&items.length>0,path+' must not be empty');const ids=new Map();
  for(const item of items){contentRequire(typeof item.id==='string'&&item.id.length>0,path+' has an invalid id');contentRequire(!ids.has(item.id),path+' duplicate id '+item.id);ids.set(item.id,item);}
  return ids;
}
function contentClearPoint(level,point,radius,path){
  contentPoint(point,path);
  contentRequire(Math.abs(point.x)+radius<level.hx+1e-8&&Math.abs(point.z)+radius<level.hz+1e-8,path+' is outside arena bounds');
  for(const wall of level.walls)contentRequire(segAABB(point.x,point.z,0,0,radius,wall)===null,path+' overlaps a wall');
}
function contentPath(level,path,label){
  contentRequire(Array.isArray(path)&&path.length>=2,label+' needs two or more points');
  for(const p of path)contentClearPoint(level,p,CFG.core.radius,label);
  for(let i=1;i<path.length;i++)for(const wall of level.walls)contentRequire(
    segAABB(path[i-1].x,path[i-1].z,path[i].x-path[i-1].x,path[i].z-path[i-1].z,CFG.core.radius,wall)===null,label+' crosses a wall');
}
export function validateGameContent({levels,encounters,nodes}){
  const levelIds=contentIds(levels,'levels'),encounterIds=contentIds(encounters,'encounters'),nodeIds=contentIds(nodes,'nodes');
  for(const level of levels){
    const label='level '+level.id;contentPositive(level.hx,label+'.hx');contentPositive(level.hz,label+'.hz');
    contentRequire([0,1,2].includes(level.theme),label+' unknown theme');contentRequire(!('waves' in level),label+' must not contain waves');
    contentRequire(Array.isArray(level.walls),label+' walls missing');
    for(const wall of level.walls){contentPoint(wall,label+' wall');contentPositive(wall.hw,label+' wall.hw');contentPositive(wall.hd,label+' wall.hd');}
    contentClearPoint(level,level.core,CFG.core.radius,label+' core');
    contentRequire(Array.isArray(level.heroSpawns)&&level.heroSpawns.length===2,label+' needs two hero spawns');
    for(const spawn of level.heroSpawns)contentClearPoint(level,spawn,CFG.hero.radius,label+' hero spawn');
    const op=level.operation;contentRequire(op,label+' operation anchors missing');
    contentPoint(op.dock,label+' dock');contentFinite(op.dock.dx,label+' dock.dx');contentFinite(op.dock.dz,label+' dock.dz');
    contentRequire(Math.abs(len(op.dock.dx,op.dock.dz)-1)<1e-6,label+' dock direction must be normalized');
    contentRequire(len(op.dock.x-level.core.x,op.dock.z-level.core.z)<1e-6,label+' core must match dock');
    contentPath(level,op.entryPath,label+' entryPath');contentPath(level,op.exitPath,label+' exitPath');
    const last=op.entryPath.at(-1),first=op.exitPath[0];
    contentRequire(len(last.x-op.dock.x,last.z-op.dock.z)<1e-6,label+' entryPath must end at dock');
    contentRequire(len(first.x-op.dock.x,first.z-op.dock.z)<1e-6,label+' exitPath must begin at dock');
    contentPoint(op.objective,label+' objective');contentClearPoint(level,op.console,CFG.hero.radius,label+' console');contentPositive(op.console.radius,label+' console radius');
    contentRequire(Array.isArray(op.boarding)&&op.boarding.length===2,label+' needs two boarding pads');
    for(const pad of op.boarding){contentClearPoint(level,pad,CFG.hero.radius,label+' boarding pad');contentPositive(pad.radius,label+' pad radius');}
    contentRequire(op.spawnSectors&&typeof op.spawnSectors==='object',label+' spawn sectors missing');
    for(const points of Object.values(op.spawnSectors)){contentRequire(Array.isArray(points),label+' sector must contain points');for(const point of points)contentPoint(point,label+' spawn point');}
    const clampIds=new Set();for(const anchor of op.clamps??[]){
      contentRequire(typeof anchor.id==='string'&&!clampIds.has(anchor.id),label+' duplicate or missing clamp id');clampIds.add(anchor.id);
      contentPositive(anchor.radius,label+' clamp radius');contentClearPoint(level,anchor,anchor.radius,label+' clamp');
      contentRequire(Number.isInteger(anchor.hits??1)&&(anchor.hits??1)>0,label+' clamp hits must be positive integer');
    }
    if(op.shipDock){contentPoint(op.shipDock,label+' shipDock');const exit=op.exitPath.at(-1);contentRequire(len(exit.x-op.shipDock.x,exit.z-op.shipDock.z)<1e-6,label+' exitPath must reach shipDock');}
    if(level.emitter)contentPoint(level.emitter,label+' emitter');
  }
  for(const encounter of encounters){
    const label='encounter '+encounter.id,level=levelIds.get(encounter.levelId),objective=encounter.objective;
    contentRequire(level,label+' unknown levelId '+encounter.levelId);contentRequire(objective,label+' objective missing');
    contentRequire(['lesson','extract','install'].includes(objective.kind),label+' unknown objective kind');
    contentRequire(['lesson','timed','clamps'].includes(objective.task),label+' unknown objective task');
    contentRequire(typeof objective.title==='string'&&objective.title.length>0,label+' objective title missing');
    contentRequire(Number.isInteger(objective.maxAlive)&&objective.maxAlive>0,label+' maxAlive must be positive integer');
    contentRequire(Array.isArray(encounter.waves)&&encounter.waves.length>0,label+' waves missing');
    contentFinite(objective.duration,label+' duration');
    if(objective.kind==='lesson')contentRequire(objective.duration===0&&objective.task==='lesson',label+' lesson must use the lesson director');
    else{
      contentPositive(objective.duration,label+' duration');
      contentRequire(Array.isArray(objective.triggers)&&objective.triggers.length===encounter.waves.length,label+' needs one trigger per group');
      for(let i=0;i<objective.triggers.length;i++){
        const trigger=objective.triggers[i];contentFinite(trigger,label+' trigger');
        contentRequire(trigger>=0&&trigger<1&&(i===0||trigger>=objective.triggers[i-1]),label+' triggers must be ordered in [0,1)');
      }
    }
    if(objective.task==='clamps'){
      contentRequire(level.operation.clamps?.length===2,label+' needs two clamp anchors');
      contentRequire(!!level.emitter,label+' clamps need an independent ammo source');
      const [a,b]=level.operation.clamps;contentRequire(len(a.x-b.x,a.z-b.z)>a.radius+b.radius+1,label+' clamps must be separated');
    }
    contentRequire(encounter.pressure&&Number.isInteger(encounter.pressure.maxWindups)&&encounter.pressure.maxWindups>0&&Number.isInteger(encounter.pressure.maxDangerous)&&encounter.pressure.maxDangerous>0,label+' attack budget invalid');
    for(let i=0;i<encounter.waves.length;i++){
      const wave=encounter.waves[i];contentRequire(Array.isArray(wave)&&wave.length>0,label+' empty group');
      for(const entry of wave){
        const profile=CFG.enemy[entry.type];contentRequire(profile,label+' unknown enemy '+entry.type);contentFinite(entry.delay??0,label+' spawn delay');contentRequire((entry.delay??0)>=0,label+' negative spawn delay');
        const point=level.operation.spawnSectors[entry.sector]?.[entry.point??0];contentRequire(point,label+' missing spawn anchor '+entry.sector+'/'+entry.point);
        contentClearPoint(level,point,profile.radius,label+' enemy spawn');
        if(!profile.providesAmmo)contentRequire(!!level.emitter,label+' melee needs an independent ammo source');
        if(objective.kind!=='lesson'){
          contentRequire(!entry.followPrevious,label+' followPrevious belongs to lesson scheduling');
          contentRequire(objective.duration*objective.triggers[i]+(entry.delay??0)<objective.duration,label+' entry is scheduled after completion');
        }
      }
    }
  }
  const visiting=new Set(),visited=new Set();
  const visit=id=>{const node=nodeIds.get(id);contentRequire(node,'unknown route node '+id);contentRequire(!visiting.has(id),'route cycle at '+id);if(visited.has(id))return;
    visiting.add(id);contentRequire(encounterIds.has(node.encounterId),'node '+id+' unknown encounterId');contentRequire(Array.isArray(node.next),'node '+id+' next must be an array');
    for(const next of node.next)visit(next);visiting.delete(id);visited.add(id);
  };
  contentRequire(nodeIds.has('crash'),'route must have crash start');for(const node of nodes)visit(node.id);
  return true;
}
