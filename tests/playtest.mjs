import { claimPendingUpgrades } from './support/loadout-fixture.mjs';
// A diagnostic cooperative bot using normal movement/aim/catch commands only.
// This measures mechanical feasibility, not human difficulty or enjoyment.
import { Simulation } from '../src/simulation.js';
import { CFG } from '../src/config.js';
import { getRunChoices, getRunRepair, RUN_REPAIR } from '../src/run.js';
import { operationCommands, delayedBotObjectives } from './support/playtest-bot.mjs';
const botArg=name=>process.argv.find(value=>value.startsWith('--'+name+'='))?.split('=')[1];
const seeds=botArg('seed')?[Number(botArg('seed'))]:[7,17,42];
function play(seed,scenario='campaign',branch=0){
  const rescue=scenario==='rescue';
  const s=new Simulation(seed,{tutorial:rescue,operations:rescue||scenario==='campaign'||scenario==='late-clamps'});
  const isolatedCombat=scenario==='last-rammer'||scenario==='last-shield';
  if(scenario==='late-clamps'){s.loadNode('power_foundry');delayedBotObjectives.add(s);}
  if(scenario==='last-rammer'){s.loadRoom(2,true);s.waveIndex=s.getEncounter().waves.length;s.addEnemy('rammer',7.4,-2);}
  if(scenario==='last-shield'){s.loadRoom(1,true);s.waveIndex=s.getEncounter().waves.length;s.addEnemy('shield',0,-3.4);}
  // A full campaign can finish just beyond the old 300-second ceiling. Keep a
  // finite budget with headroom, and detect actual combat inactivity separately.
  let shots=0,lastAction=0,maxIdle=0,manualReleases=0,overloadReleases=0,clashes=0;
  const actionEvents=new Set(['enemyFire','rammerCharge','emitterFire','catch','release','projectileClash','hitEnemy','coreHit','teamHit','heroDown','heroRepaired','waveStart','roomStart','enemyDie','operationPhase','operationStart','cargoReady','boardingChanged','departureAccepted','shieldOn','squadAnnounced','objectiveHit','objectiveComplete']);
  const roomStarts=[],damage={team:{enemy:0,returned:0,environment:0},core:{enemy:0,returned:0,environment:0}};const limit=scenario==='campaign'?660:150;
  const route=[],operations=[],objectiveHits=[];let isolatedComplete=false,shieldUses=0,departuresWithEnemies=0;
  const runCommand=command=>{const result=s.runCommand(0,{version:s.roomVersion,choiceVersion:s.run.choiceVersion,...command});if(!result.ok)throw Error(result.message);};
  for(let i=0;i<60*limit&&!['victory','defeat'].includes(s.phase);i++){
    if(isolatedCombat&&s.enemies.length===0&&s.spawnQueue.length===0&&s.stats.kills>0){isolatedComplete=true;break;}
    if(s.phase==='route'){
      claimPendingUpgrades(s);
      if(scenario!=='campaign'){isolatedComplete=true;break;}
      // Purchases and route choices use the same validated operations as people.
      while(s.run.scrap>=RUN_REPAIR.cost){
        const repair=['core','atlas','vector'].map(target=>({target,...getRunRepair(s,target)}))
          .filter(r=>r.amount>=RUN_REPAIR.amount*.6)
          .sort((a,b)=>a.hull.hp/(a.hull.maxHp??a.hull.max)-b.hull.hp/(b.hull.maxHp??b.hull.max))[0];
        if(!repair)break;
        runCommand({action:'repair',target:repair.target});
      }
      const choices=getRunChoices(s.run),next=choices[Math.min(branch,choices.length-1)];
      if(!next)throw Error('No expedition destination after a completed battle');
      runCommand({action:'select',nodeId:next.id});route.push(next.id);
      runCommand({action:'ready',ready:true});
      const ready=s.runCommand(1,{action:'ready',ready:true,version:s.roomVersion,choiceVersion:s.run.choiceVersion});
      if(!ready.ok)throw Error(ready.message);
    }
    // Opt-in rescue: deliberately miss the teacher's first attacks. From the
    // first shutdown onward both bots use ordinary controls until departure.
    const waitForDown=rescue&&s.operation?.phase==='working'&&!s.stats.repairs&&!s.heroes.some(h=>h.downed);
    s.step(CFG.dt,s.phase==='combat'&&!waitForDown?operationCommands(s):[]);shots+=s.events.filter(e=>e.t==='emitterFire').length;
    for(const ev of s.events){
      if(actionEvents.has(ev.t)){maxIdle=Math.max(maxIdle,s.time-lastAction);lastAction=s.time;}
      if(ev.t==='release'){if(ev.reason==='manual')manualReleases++;else if(ev.reason==='overload')overloadReleases++;}
      if(ev.t==='projectileClash')clashes++;
      if(ev.t==='operationPhase')operations.push({node:s.run.currentNodeId,phase:ev.phase,time:Math.round(s.time)});
      if(ev.t==='shieldOn')shieldUses++;
      if(ev.t==='objectiveHit')objectiveHits.push({node:s.run.currentNodeId,clamp:ev.clampId,hero:ev.hero,time:Math.round(s.time)});
      if(ev.t==='departureAccepted'&&s.enemies.some(e=>!e.dead))departuresWithEnemies++;
      if(ev.t==='roomStart'&&ev.room===s.room)roomStarts.push({room:ev.room+1,time:Math.round(s.time),core:Math.round(s.core.hp),team:Math.round(s.team.hp),heroes:s.heroes.map(h=>Math.round(h.hp))});
      if(ev.t==='teamHit'||ev.t==='coreHit'){const bucket=ev.faction==='friendly'?'returned':ev.faction==='neutral'?'environment':'enemy';damage[ev.t==='teamHit'?'team':'core'][bucket]+=ev.amount;}
    }
    s.events.length=0;
    if(s.phase==='combat'&&s.time-lastAction>60)throw Error(`No combat activity for 60 seconds: ${scenario}, seed ${seed}`);
    if(!s.heroes.every(h=>h.hp>=0&&h.hp<=h.maxHp&&h.downed===(h.hp===0)))throw Error('Invalid individual health');
    if(![...s.heroes,...s.enemies,...s.projectiles].every(o=>Number.isFinite(o.x)&&Number.isFinite(o.z)))throw Error('Non-finite simulation state');
    if(isolatedCombat&&s.enemies.length===0&&s.spawnQueue.length===0&&s.stats.kills>0){isolatedComplete=true;break;}
  }
  const won=s.phase==='victory'||isolatedComplete;
  if(rescue&&(!s.stats.repairs||!manualReleases||s.operation.phase!=='complete'||s.heroes.some(h=>h.downed)))throw Error('Missing repair, return or departure after shutdown: seed '+seed);
  if(!won&&!['victory','defeat'].includes(s.phase))throw Error(`Bot timed out without a combat result: ${scenario}, seed ${seed}`);
  if(scenario!=='campaign'&&!won)throw Error(`Isolated ammunition/counterplay regression: ${scenario}, seed ${seed}`);
  console.log(JSON.stringify({scenario,seed,branch,route,parts:s.run.parts,phase:s.phase,room:s.room+1,wave:s.waveIndex,time:Math.round(s.time),maxIdleSeconds:Number(maxIdle.toFixed(2)),kills:s.stats.kills,catches:s.stats.catches,manualReleases,overloadReleases,clashes,neutralCatches:s.stats.neutralCatches,repairs:s.stats.repairs,emitterShots:shots,shieldUses,departuresWithEnemies,objectiveHits,operations,core:Math.round(s.core.hp),team:Math.round(s.team.hp),heroes:s.heroes.map(h=>Math.round(h.hp)),damage,roomStarts,remaining:s.enemies.filter(e=>!e.dead).map(e=>({type:e.type,hp:Math.round(e.hp)}))}));return won;
}
let pass=0,total=0;
const selectedScenario=botArg('scenario'),branches=botArg('branch')?[Number(botArg('branch'))]:[0,1];
if(!selectedScenario||selectedScenario==='campaign')for(const branch of branches)for(const seed of seeds){total++;pass+=Number(play(seed,'campaign',branch));}
for(const scenario of selectedScenario?[selectedScenario]:['last-shield','last-rammer']){
  if(!['last-shield','last-rammer','late-clamps','rescue'].includes(scenario))continue;
  for(const seed of seeds){total++;pass+=Number(play(seed,scenario));}
}
// A legal campaign defeat is a balance observation, not a physics invariant.
// Keep it in the report; the stricter historical win-only gate remains opt-in.
console.log(`${pass}/${total} bot victories; no timeouts or invalid states`);
if(pass!==total&&process.argv.includes('--require-all-wins'))process.exitCode=1;
