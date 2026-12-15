import assert from 'node:assert/strict';
import { LEVELS } from '../src/levels.js';
import { ENCOUNTERS } from '../src/encounters.js';
import { RUN_NODES } from '../src/run.js';
import { validateGameContent } from '../src/content-validation.js';
let pass=0,total=0;
const clone=()=>structuredClone({levels:LEVELS,encounters:ENCOUNTERS,nodes:RUN_NODES});
function test(name,fn){total++;try{fn();pass++;console.log(`PASS CONTENT${total} ${name}`);}catch(e){console.error(`FAIL CONTENT${total} ${name}: ${e.stack}`);}}
test('The authored route, operations, paths and shooting targets are valid',()=>assert(validateGameContent(clone())));
const cases=[
 ['duplicate level ids',c=>{c.levels[1].id=c.levels[0].id;},/duplicate id/],
 ['missing route destination',c=>{c.nodes[0].next=['missing'];},/unknown route node/],
 ['cyclic route',c=>{c.nodes.at(-1).next=['crash'];},/cycle/],
 ['unknown encounter or arena',c=>{c.encounters[1].levelId='missing';},/unknown levelId/],
 ['missing spawn point',c=>{c.encounters[1].waves[0][0].point=999;},/missing spawn anchor/],
 ['missing group trigger',c=>{c.encounters[1].objective.triggers.pop();},/one trigger per group/],
 ['unreachable trigger at completion',c=>{c.encounters[1].objective.triggers[2]=1;},/triggers/],
 ['spawn due after completion',c=>{c.encounters[1].waves[2][1].delay=50;},/scheduled after completion/],
 ['non-finite work duration',c=>{c.encounters[1].objective.duration=NaN;},/finite/],
 ['empty actor cap',c=>{c.encounters[1].objective.maxAlive=0;},/maxAlive/],
 ['invalid attack budget',c=>{c.encounters[1].pressure.maxDangerous=0;},/attack budget/],
 ['unknown enemy profile',c=>{c.encounters[1].waves[0][0].type='missing';},/unknown enemy/],
 ['missing physical clamp',c=>{c.levels[1].operation.clamps.pop();},/two clamp anchors/],
 ['missing independent ammunition',c=>{delete c.levels[1].emitter;},/independent ammo source/],
 ['vehicle corridor crosses cover',c=>{c.levels[1].operation.exitPath=[{...c.levels[1].core},{x:0,z:-5}];},/crosses a wall/],
 ['ship arrival does not reach the authored dock',c=>{c.levels.at(-1).operation.shipDock.z=-6;},/reach shipDock/]
];
for(const [name,mutate,pattern] of cases)test('Rejects '+name,()=>{const c=clone();mutate(c);assert.throws(()=>validateGameContent(c),pattern);});
test('A reserve may contain a group larger than cap because entries release individually',()=>{
  const c=clone();c.encounters[1].objective.maxAlive=1;assert(validateGameContent(c));
});
console.log(`\n${pass}/${total} content validation checks passed`);if(pass!==total)process.exitCode=1;
