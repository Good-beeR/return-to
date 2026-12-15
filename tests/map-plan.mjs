import assert from 'node:assert/strict';
import { getEncounterDef } from '../src/encounters.js';
import { getLevelDef } from '../src/levels.js';
import { RUN_NODES } from '../src/run.js';
import { mapPlan } from '../src/map-plan.js';
import { mapLandmark } from '../src/map-landmarks.js';
import { UPGRADES } from '../src/upgrades.js';
import { moduleDiagram } from '../src/module-diagram.js';

const plans=new Map();
for(const node of RUN_NODES){
  const encounter=getEncounterDef(node.encounterId);
  const level=getLevelDef(encounter.levelId),op=level.operation;
  const before=JSON.stringify([node,encounter,level]);
  const svg=mapPlan(node);
  assert.match(svg,/^<svg .*viewBox="-120 -60 240 120".*<\/svg>$/s);
  assert.doesNotMatch(svg,/NaN|undefined|Infinity|\sid=|\shref=|<text|<script/);
  assert.equal(mapPlan(node),svg);
  assert.equal(JSON.stringify([node,encounter,level]),before);
  const marks=[...svg.matchAll(/data-mark="(\w+)" transform="translate\((-?\d+) (-?\d+)\)"/g)];
  function verify(kind,points){
    const actual=marks.filter(m=>m[1]===kind);
    assert.equal(actual.length,points.length,node.id+' / '+kind);
    points.forEach(({x,z},i)=>{
      assert(Math.abs(+actual[i][2]-104*x/level.hx)<=.5,node.id+' / '+kind+' x');
      assert(Math.abs(+actual[i][3]-49*z/level.hz)<=.5,node.id+' / '+kind+' z');
    });
  }
  verify('collector',[op.dock]);
  verify('pilot',op.boarding);
  verify('console',[op.console]);
  verify('clamp',op.clamps);
  verify('exit',op.shipDock?[op.shipDock]:[]);
  verify('barrel',level.barrel?[level.barrel]:[]);
  verify('cover',level.walls.filter(w=>Math.abs(w.x)<level.hx&&Math.abs(w.z)<level.hz));
  verify('contact',encounter.waves[0].map(s=>op.spawnSectors[s.sector][s.point??0]));
  plans.set(node.id,svg);
}
assert.notEqual(plans.get('power_yard'),plans.get('power_foundry'));
assert.notEqual(plans.get('service_depot'),plans.get('scrap_exchange'));
assert.equal(mapPlan({encounterId:'unknown'}),'');
for(const [definitions,draw] of [[RUN_NODES,mapLandmark],[UPGRADES,moduleDiagram]]){
  const drawings=definitions.map(({id})=>{
    const art=draw(id);
    assert.match(art,/<svg .*viewBox=.*<\/svg>/s,id);
    assert.doesNotMatch(art,/NaN|undefined|Infinity|<script|<image/,id);
    return art;
  });
  assert.equal(new Set(drawings).size,definitions.length);
  assert.equal(draw('missing'),'');
}
console.log('PASS Arena plans match the disembarkation, objectives, obstacles and first squad at all '+plans.size+' stops.');
