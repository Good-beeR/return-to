import assert from 'node:assert/strict';
import { createRunState, completeRunEncounter, applyRunCommand, cancelRunDeparture, getRunNode } from '../src/run.js';
import { getEncounterDef } from '../src/encounters.js';
import { UPGRADES, getUpgradeDef, createUpgradeOffers, getPendingUpgradeOffers, getEffectiveUpgrades, newRunSeed } from '../src/upgrades.js';

const cases=[];const test=(name,fn)=>cases.push({name,fn});
function world(seed=731){
  return {run:createRunState(seed),phase:'combat',roomVersion:1,room:0,heroes:[{id:0,characterId:'atlas',hp:38,maxHp:50},{id:1,characterId:'vector',hp:38,maxHp:50}],
    core:{hp:72,max:100},operation:{phase:'complete'},events:[],
    getLevel(){return {id:getEncounterDef(getRunNode(this.run.currentNodeId).encounterId).levelId};},clearEncounter(){},ev(event){this.events.push(event);}};
}
const command=(sim,seat,action,fields={})=>applyRunCommand(sim,seat,{action,version:sim.roomVersion,choiceVersion:sim.run.choiceVersion,...fields});
const install=(sim,offer,id=offer.choices[0])=>command(sim,offer.kind==='shared'?0:offer.seat,'equip',{offerId:offer.id,upgradeId:id});
function finish(sim,nodeId=sim.run.currentNodeId){sim.run.currentNodeId=nodeId;sim.phase='combat';sim.operation.phase='complete';assert(completeRunEncounter(sim));}
function claim(sim){for(const offer of getPendingUpgradeOffers(sim.run))assert(install(sim,offer).ok);}

test('Eight stable definitions contain four common modules and two alternatives per hero',()=>{
  assert.equal(UPGRADES.length,8);assert.equal(new Set(UPGRADES.map(def=>def.id)).size,8);
  assert.equal(UPGRADES.filter(def=>def.scope==='shared').length,4);
  for(const id of ['atlas','vector'])assert.equal(UPGRADES.filter(def=>def.characterId===id).length,2);
  assert(UPGRADES.every(def=>def.name&&def.summary&&def.description&&def.detail));
});
test('A fixed offer seed is repeatable and creates varied attack/support pairs without combat randomness',()=>{
  const rng=Math.random;Math.random=()=>{throw new Error('Offer selection must not consume global combat RNG');};
  try{
    const seen=new Set();
    for(let seed=0;seed<128;seed++){
      const a=world(seed),b=world(seed);a.aiRng={state:99};b.aiRng={state:723};
      finish(a);finish(b);assert.deepEqual(a.run.upgradeOffers,b.run.upgradeOffers);
      const offer=a.run.upgradeOffers[0];assert.deepEqual(offer.choices.map(id=>getUpgradeDef(id).category),['attack','support']);
      seen.add(offer.choices.join(','));assert.equal(a.aiRng.state,99);
      const snapshot=JSON.stringify(a.run);for(let n=0;n<10;n++)assert.deepEqual(createUpgradeOffers(a.run,'crash'),[]);
      assert.equal(JSON.stringify(a.run),snapshot);
    }
    assert.equal(seen.size,4);
  }finally{Math.random=rng;}
});
test('A real new run can have a fresh independent seed while explicit diagnostic seed zero is preserved',()=>{
  assert.equal(createRunState(0).seed,0);assert.equal(createRunState(-1).seed,0xffffffff);
  const seeds=new Set(Array.from({length:32},()=>newRunSeed()));assert(seeds.size>28);
  const original=world(700);finish(original);claim(original);const restarted=createRunState(701);
  assert.deepEqual(restarted.loadout,{shared:[],personal:[null,null]});assert.deepEqual(restarted.upgradeOffers,[]);
  assert.notEqual(restarted.seed,original.run.seed);
});
test('Finishing an encounter grants its choices once; reload and repeated completion never reroll them',()=>{
  const sim=world();assert.deepEqual(sim.run.upgradeOffers,[]);sim.operation.phase='departing';assert.equal(completeRunEncounter(sim),false);
  sim.operation.phase='complete';finish(sim);const offers=structuredClone(sim.run.upgradeOffers),scrap=sim.run.scrap;
  assert.equal(offers.length,1);assert.equal(completeRunEncounter(sim),false);
  finish(sim);assert.deepEqual(sim.run.upgradeOffers,offers);assert.equal(sim.run.scrap,scrap);
  claim(sim);const installed=structuredClone(sim.run.loadout);finish(sim);
  assert.deepEqual(sim.run.loadout,installed);assert.equal(sim.run.upgradeOffers.length,1);
});
test('Every real route has exactly three reward moments and four occupied slots before navigation',()=>{
  for(const power of ['power_yard','power_foundry'])for(const service of ['service_depot','scrap_exchange']){
    const sim=world(991);finish(sim);assert.equal(sim.run.upgradeOffers.length,1);claim(sim);
    const first=sim.run.loadout.shared[0];finish(sim,power);assert.equal(getPendingUpgradeOffers(sim.run).length,2);claim(sim);
    finish(sim,service);assert.equal(getPendingUpgradeOffers(sim.run).length,1);
    const second=getPendingUpgradeOffers(sim.run)[0];assert(!second.choices.includes(first));
    assert.deepEqual(second.choices.map(id=>getUpgradeDef(id).category),['attack','support']);claim(sim);
    assert.equal(sim.run.loadout.shared.length,2);assert.equal(new Set(sim.run.loadout.shared).size,2);
    assert(sim.run.loadout.personal.every(Boolean));const loadout=structuredClone(sim.run.loadout);
    finish(sim,'nav_wreck');assert.equal(sim.run.upgradeOffers.length,4);assert.deepEqual(sim.run.loadout,loadout);
    finish(sim,'launch');assert.equal(sim.phase,'victory');assert.equal(sim.run.upgradeOffers.length,4);
  }
});
test('Shared installation belongs to host; personal installation belongs only to its own seat',()=>{
  const sim=world();finish(sim);const shared=sim.run.upgradeOffers[0],before=JSON.stringify(sim.run);
  assert.equal(command(sim,1,'equip',{offerId:shared.id,upgradeId:shared.choices[0]}).code,'host');assert.equal(JSON.stringify(sim.run),before);
  claim(sim);finish(sim,'power_foundry');const [atlas,vector]=getPendingUpgradeOffers(sim.run);
  assert.equal(command(sim,1,'equip',{offerId:atlas.id,upgradeId:atlas.choices[0]}).code,'owner');
  assert.equal(command(sim,0,'equip',{offerId:vector.id,upgradeId:vector.choices[0]}).code,'owner');
  assert(install(sim,vector,'vector_long').ok);assert.equal(sim.run.loadout.personal[0],null);assert.equal(sim.run.loadout.personal[1],'vector_long');
  assert(install(sim,atlas,'atlas_wide').ok);
});
test('Unavailable IDs, wrong offer and previous-run reward IDs cannot install equipment',()=>{
  const sim=world();finish(sim);const offer=sim.run.upgradeOffers[0],before=JSON.stringify(sim.run);
  assert.equal(command(sim,0,'equip',{offerId:offer.id,upgradeId:'vector_double'}).code,'upgrade');
  assert.equal(command(sim,0,'equip',{offerId:'absent',upgradeId:offer.choices[0]}).code,'offer');
  const other=world(732);finish(other);
  assert.equal(command(other,0,'equip',{offerId:offer.id,upgradeId:offer.choices[0]}).code,'offer');
  assert.equal(JSON.stringify(sim.run),before);
});
test('Installation commits once, clears consent and invalidates earlier route and equipment commands',()=>{
  const sim=world();finish(sim);const offer=sim.run.upgradeOffers[0],oldVersion=sim.run.choiceVersion;
  sim.run.ready=[true,true];assert(install(sim,offer).ok);
  assert.deepEqual(sim.run.ready,[false,false]);assert.equal(sim.run.choiceVersion,oldVersion+1);
  const installed=JSON.stringify(sim.run),events=sim.events.length;
  assert(install(sim,offer).ok);assert.equal(JSON.stringify(sim.run),installed);assert.equal(sim.events.length,events);
  assert.equal(install(sim,offer,offer.choices[1]).code,'claimed');
  assert.equal(command(sim,0,'equip',{offerId:offer.id,upgradeId:offer.choices[0],choiceVersion:oldVersion}).code,'choice');
  assert.equal(command(sim,0,'select',{nodeId:'power_yard',choiceVersion:oldVersion}).code,'choice');
});
test('Pending choices block either ready; cancelling departure keeps all equipment and offers',()=>{
  const sim=world();finish(sim);assert(command(sim,0,'select',{nodeId:'power_yard'}).ok);
  for(const seat of [0,1])assert.equal(command(sim,seat,'ready',{ready:true}).code,'upgrades');
  assert(command(sim,1,'ready',{ready:false}).ok);claim(sim);
  assert(command(sim,0,'ready',{ready:true}).ok);assert(command(sim,1,'ready',{ready:true}).ok);
  const loadout=structuredClone(sim.run.loadout),offers=structuredClone(sim.run.upgradeOffers);assert.equal(sim.phase,'travel');
  assert(cancelRunDeparture(sim));assert.equal(sim.phase,'route');assert.deepEqual(sim.run.ready,[false,false]);
  assert.deepEqual(sim.run.loadout,loadout);assert.deepEqual(sim.run.upgradeOffers,offers);
});
test('Both personal decisions must finish before the team can depart; scrap remains a repair resource',()=>{
  const sim=world();finish(sim);const scrap=sim.run.scrap;claim(sim);assert.equal(sim.run.scrap,scrap);
  finish(sim,'power_yard');const [atlas,vector]=getPendingUpgradeOffers(sim.run);assert(install(sim,atlas).ok);
  assert(command(sim,0,'select',{nodeId:'service_depot'}).ok);assert.equal(command(sim,0,'ready').code,'upgrades');
  assert(install(sim,vector).ok);assert(command(sim,0,'ready').ok);assert(command(sim,1,'ready').ok);assert.equal(sim.phase,'travel');
});
test('Effective parameters are pure, hero-specific and do not accumulate on repeated reads',()=>{
  const sim=world();sim.run.loadout={shared:['radiator','splitter'],personal:['atlas_long','vector_double']};
  const before=JSON.stringify(sim.run),atlas=getEffectiveUpgrades(sim,sim.heroes[0]),vector=getEffectiveUpgrades(sim,sim.heroes[1]);
  assert.equal(atlas.chargeRegenMultiplier,1.35);assert.equal(atlas.splitter,true);assert.equal(atlas.piercer,false);
  assert.equal(atlas.atlasDurationMultiplier,1.5);assert.equal(atlas.vectorCharges,1);
  assert.equal(vector.vectorCharges,2);assert.equal(vector.vectorDurationMultiplier,.65);assert.equal(vector.atlasDurationMultiplier,1);
  for(let n=0;n<100;n++)assert.deepEqual(getEffectiveUpgrades(sim,sim.heroes[0]),atlas);
  assert.equal(JSON.stringify(sim.run),before);
});

let passed=0;
for(const {name,fn} of cases){try{fn();passed++;console.log('PASS UPG'+passed+' '+name);}catch(error){console.error('FAIL '+name+'\n'+error.stack);process.exitCode=1;}}
console.log(`${passed}/${cases.length} upgrade progression checks passed`);
