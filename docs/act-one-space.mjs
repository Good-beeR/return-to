// node docs/act-one-space.mjs
import { CFG } from '../src/config.js';
import { getEncounterDef } from '../src/encounters.js';
import { getLevelDef } from '../src/levels.js';
import { segAABB, segCircle } from '../src/math.js';
import { RUN_NODES } from '../src/run.js';

const scale=10; // десять ячеек на единицу мира
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const share=(n,total)=>total?`${n}/${total} (${(100*n/total).toFixed(1).replace('.',',')}%)`:'—';

function free(level,p){
  const r=CFG.hero.radius;
  if(Math.abs(p.x)+r>level.hx||Math.abs(p.z)+r>level.hz)return false;
  if(distance(p,level.operation.dock)<r+CFG.core.radius)return false;
  // Расстояние от центра робота до ближайшей точки прямоугольника стены.
  return !level.walls.some(w=>Math.hypot(
    Math.max(0,Math.abs(w.x-p.x)-w.hw),Math.max(0,Math.abs(w.z-p.z)-w.hd)
  )<r);
}

function directLine(level,p,target){
  const d=distance(p,target);
  if(d<2||d>10)return false;
  const {dock,clamps}=level.operation,r=CFG.proj.orbR;
  const dx=target.x-p.x,dz=target.z-p.z;
  if(level.walls.some(w=>segAABB(p.x,p.z,dx,dz,r,w)!==null))return false;
  if(segCircle(p.x,p.z,dx,dz,r,dock.x,dock.z,CFG.core.radius)!==null)return false;
  return !clamps.some(c=>c!==target&&segCircle(p.x,p.z,dx,dz,r,c.x,c.z,c.radius)!==null);
}

function measure(level){
  const {hx,hz,operation:op}=level,width=2*hx*scale,height=2*hz*scale;
  if(!Number.isInteger(width)||!Number.isInteger(height))throw Error('Размер арены не кратен шагу сетки');
  const cells=new Map();
  for(let i=0;i<width*height;i++){
    const p={x:(i%width+.5)/scale-hx,z:(Math.floor(i/width)+.5)/scale-hz};
    if(free(level,p))cells.set(i,p);
  }
  const index=p=>Math.floor((p.z+hz)*scale)*width+Math.floor((p.x+hx)*scale);
  const start=index(op.boarding[0]),seen=new Set();
  const visit=i=>{if(cells.has(i))seen.add(i);};
  visit(start);
  // Set перечисляет и добавленные клетки. Пробуем четыре соседние стороны.
  for(const i of seen){
    if(i%width>0)visit(i-1);
    if(i%width<width-1)visit(i+1);
    visit(i-width);visit(i+width);
  }
  const anchors={atlas:op.boarding[0],vector:op.boarding[1],console:op.console,objective:op.objective};
  for(const c of op.clamps)anchors[c.id]=c;
  if(op.shipDock)anchors.shipDock=op.shipDock;
  const missing=Object.keys(anchors).filter(k=>!seen.has(index(anchors[k])));
  const lines=op.clamps.map(c=>{
    let count=0;
    for(const i of seen)if(directLine(level,cells.get(i),c))count++;
    return share(count,seen.size);
  });
  return [level.id,share(cells.size,width*height),share(seen.size,cells.size),
    missing.length?'Недоступны '+missing.join(', '):'Все',lines[0]??'—',lines[1]??'—'];
}

console.log(`Шаг ${1/scale}. Свободная площадь — доля всех ячеек, где помещается робот радиуса ${CFG.hero.radius}.
Учитываются границы, целые стены и припаркованный сборщик радиуса ${CFG.core.radius}.
Связность — доля свободных клеток, достижимых от высадки Атласа по четырём направлениям.
Проверяем клетки обеих высадок, пульта, точки работы, креплений и трапа, если он есть.
A и B — доля ВСЕХ достижимых клеток с прямой линией к центру крепления на расстоянии от 2 до 10.
Снаряду радиуса ${CFG.proj.orbR} мешают стены, сборщик и второе крепление.
Это приближение по центрам ячеек. Движущиеся тела, контейнер, щит, доворот и момент выпуска исключены.
Показатель описывает геометрию, вероятность попадания по нему оценивать нельзя.\n`);
console.log('| Арена | Свободно | Связность | Точки | A | B |');
console.log('|---|---|---|---|---|---|');
const ids=new Set(RUN_NODES.map(n=>getEncounterDef(n.encounterId).levelId));
for(const id of ids)console.log('| '+measure(getLevelDef(id)).join(' | ')+' |');
