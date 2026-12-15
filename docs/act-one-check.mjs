// Проверка макета и текущего графа. Симуляцию, сохранения и игру не запускает.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {RUN_NODES} from '../src/run.js';
import {getEncounterDef} from '../src/encounters.js';

const html=readFileSync(new URL('./ACT_ONE.html',import.meta.url),'utf8');
const {nodes,battles,prices}=JSON.parse(html.match(/<script type="application\/json" id="plan">([^<]+)<\/script>/)[1]);
function paths(rows){
  const index=new Map(rows.map(n=>[n.id,n]));
  assert.equal(index.size,rows.length);
  const seen=new Set(),routes=[];
  function walk(id,previous){
    const n=index.get(id);
    assert(n&&!previous.includes(n),id+' отсутствует или образует цикл');
    seen.add(id);
    assert.equal(n.next.length,new Set(n.next).size);
    const route=previous.concat(n);
    if(!n.next.length){assert.equal(id,'launch');routes.push(route)}
    for(const to of n.next)walk(to,route);
  }
  walk('crash',[]);
  assert.equal(index.size,seen.size);
  return routes;
}
// Сверить таблицу проекта с данными, которыми пользуется интерактивная схема.
const brief=readFileSync(new URL('./ACT_ONE.md',import.meta.url),'utf8');
const specs=brief.split(/\r?\n/).filter(s=>/^\| B[1-8] /.test(s));
assert.equal(specs.length,battles.length,'В таблице должны быть все профили и вариант B6');
const verified=new Set();
for(const row of specs){
  const [,name,,groupText,,duration,cap,pressure]=row.split('|').map(v=>v.trim());
  const index=name.includes('альтернатива')?8:Number(name[1])-1;
  const b=battles[index];
  assert.deepEqual(groupText.split(' / '),b.waves,name);
  assert.equal(duration,b.sec?String(b.sec):'По выполнению',name);
  assert.equal(+cap,b.cap,name);
  assert.deepEqual(pressure.split(' / ').map(Number),[b.wind,b.heavy],name);
  verified.add(index);
}
assert.equal(verified.size,battles.length);
console.log('Совпадают профили боёв в документе и макете',verified.size);
const old=paths(RUN_NODES);
console.log('Игра сейчас. Маршрутов %d, посещений %s, верхние границы резерва %s',old.length,
  [...new Set(old.map(p=>p.length))],old.map(p=>p.reduce((s,n)=>s+getEncounterDef(n.encounterId).waves.flat().length,0)));
const routes=paths(nodes),gross=[],totals=[],early=[],late=[];
assert.equal(routes.length,32);
assert.deepEqual(prices,{fit:8,swap:4,kit:3,repair:5});
for(const p of routes){
  assert.equal(p.length,12);
  assert.deepEqual(p.filter(n=>n.b).map(n=>n.b),[1,2,3,4,5,6,7,8]);
  assert.deepEqual(p.filter(n=>n.part).map(n=>n.part),['power','navigation']);
  assert(p.some(n=>n.kind==='event')&&p.some(n=>n.kind==='market'));
  assert.equal(p.slice(4,6).filter(n=>n.kind==='market').length,1);
  let chain=0,income=0,maxEvent=0,count=0;
  p.forEach((n,i)=>{
    assert.equal(n.n,i+1);
    assert.equal(!!n.b,['fight','elite','final'].includes(n.kind));
    if(n.b){
      assert(++chain<=2);
      const b=battles[n.elite?8:n.b-1];
      assert(b.cap<=4&&b.wind<=2&&b.heavy<=1);
      assert.equal(b.reward,n.scrap);
      const types=b.waves.join('');
      assert.match(types,/^[СЩБТ]+$/u);
      if(n.b<3)assert(!types.includes('Щ'));
      if(n.b<4)assert(!types.includes('Б'));
      if(n.b<5)assert(!types.includes('Т'));
      if(n.b===4)assert.equal(b.waves[0],'Б');
      if(n.b===5)assert.match(b.waves[0],/Т/);
      assert(b.waves.every(w=>w.length<=b.cap&&/[СБЩ]/.test(w)));
      count+=types.length;
    }else{
      chain=0;
      if(n.kind==='event'){assert.equal(n.reward.split('|').length,2);maxEvent+=2}
      if(n.id==='marketA')early.push(income);
      if(n.id==='marketB')late.push(income);
    }
    income+=n.scrap;
  });
  assert.equal(income,p.some(n=>n.kind==='elite')?33:29);
  assert.equal(count,p.some(n=>n.kind==='elite')?43:42);
  gross.push(income,income+maxEvent);totals.push(count);
}
const edges=nodes.flatMap(a=>a.next.map(id=>[a,nodes.find(n=>n.id===id)]));
for(const [a,b] of edges)for(const [c,d] of edges)
  if(a.n===c.n)assert((a.row-c.row)*(b.row-d.row)>=0,'Пересечение дорог');
const range=xs=>[Math.min(...xs),Math.max(...xs)];
assert.deepEqual(range(gross),[29,37]);assert.deepEqual(range(early),[12,12]);assert.deepEqual(range(late),[16,16]);
console.log('Макет',{nodes:nodes.length,edges:edges.length,paths:routes.length,fights:8,quiet:4,reserve:range(totals),scrap:range(gross),beforeEvents:[early[0],late[0]]});
