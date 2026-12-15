// node tests/act-playtest.mjs [--seed=7] [--branch=0 | --all] [--require-all-wins] [--mixed]
// A route number encodes the five forks, least significant bit first.
// Normal fixed-step controls and two-seat agreement only. Losses are data.
import assert from 'node:assert/strict';
import { Simulation } from '../src/simulation.js';
import { CFG } from '../src/config.js';
import { getActActions, getRunChoices, getRunRepair, RUN_REPAIR } from '../src/run.js';
import { getPendingUpgradeOffers } from '../src/upgrades.js';
import { operationCommands } from './support/playtest-bot.mjs';

// The mixed run fits both replacement drives on visit 2. Convert the bot's
// desired direction to a left stick, preserving simulation turn and braking.
const mixed=process.argv.includes('--mixed');
function pilotCommands(s){
  const commands=operationCommands(s);
  if(!mixed)return commands;
  return commands.map((cmd,i)=>{
    const h=s.heroes[i],{mx=0,mz=0}=cmd;
    if(s.getOperationAction(i)?.interaction==='sentry'&&s.getOperationAction(i).canInteract
      &&h.slot?.kind==='orb'&&!s.operation.task?.clamps?.some(c=>c.remainingHits>0))cmd.interactPressed=true;
    if(s.run.loadout.drive[i]!=='tracks'||!Math.hypot(mx,mz))return cmd;
    const goal=Math.atan2(mx,mz)-h.chassisYaw;
    const forward=Math.cos(goal)>=0?1:-1;
    const turn=Math.atan2(forward*Math.sin(goal),forward*Math.cos(goal));
    return {...cmd,mx:Math.min(1,Math.max(-1,-turn*6)),mz:Math.abs(turn)>.43?0:-forward*Math.min(1,Math.hypot(mx,mz))};
  });
}
function chooseStop(s,branch,fork){
  const command=(seat,action)=>{
    const result=s.runCommand(seat,{...action,version:s.roomVersion,choiceVersion:s.run.choiceVersion});
    assert.ok(result.ok,result.message);
  };
  const agree=action=>{command(0,action);command(1,{action:'accept'});};
  for(const offer of getPendingUpgradeOffers(s.run)){
    const wanted=mixed?{shared:'sentry',drive:['tracks','hover'][offer.seat],portal:['relay','capacitor'][offer.seat]}:{drive:'standard'};
    const upgradeId=wanted[offer.kind]??offer.choices[0];
    const equip={action:'equip',offerId:offer.id,upgradeId};
    if(offer.kind==='shared')agree(equip);else command(offer.seat,equip);
  }
  if(s.run.station&&!s.run.station.resolved){
    const options=getActActions(s).filter(option=>!option.disabled);
    const option=options.find(o=>o.id==='keep'||o.kind==='buy')??options.find(o=>o.id==='pass');
    agree({action:'station',optionId:option.id});
  }
  while(s.run.scrap>=RUN_REPAIR.cost){
    const damaged=['atlas','vector','core'].map(target=>({target,...getRunRepair(s,target)}))
      .filter(body=>body.amount>=RUN_REPAIR.amount*.6)
      .sort((a,b)=>a.hull.hp/(a.hull.maxHp??a.hull.max)-b.hull.hp/(b.hull.maxHp??b.hull.max));
    if(!damaged.length)break;
    agree({action:'repair',target:damaged[0].target});
  }
  const choices=getRunChoices(s.run),next=choices.length===1?choices[0]:choices[(branch>>fork++)&1];
  agree({action:'select',nodeId:next.id});
  return fork;
}

function playAct(seed,branch){
  const s=new Simulation(seed,{actOne:true,tutorial:true});
  let sentryShots=0,fork=0,relays=0,targets=0,lastActivity=0;
  for(let i=0;i<60*950&&!['defeat','victory'].includes(s.phase);i++){
    if(s.phase==='route')fork=chooseStop(s,branch,fork);
    s.step(CFG.dt,s.phase==='combat'?pilotCommands(s):[]);
    for(const ev of s.events){
      if(ev.t==='sentryFire')sentryShots++;
      if(ev.t==='relayOn')relays++;
      if(ev.t==='objectiveHit')targets++;
      if(['relayOn','objectiveHit','enemyFire','emitterFire','rammerCharge','catch','release','roomStart','operationPhase','heroRepaired'].includes(ev.t))lastActivity=s.time;
    }
    s.events.length=0;
    if(s.time-lastActivity>65)break;
    assert.ok(s.run.scrap>=0&&s.heroes.every(h=>h.downed===(h.hp===0)&&Number.isFinite(h.x+h.z+h.hp)));
  }
  const {phase,run}=s;
  const result={seed,branch,phase,...(mixed?{sentryShots,build:run.loadout}:{}),node:run.currentNodeId,route:run.completed,time:Math.round(s.time),
    relays,targets,core:s.core.hp,heroes:s.heroes.map(h=>h.hp),repairs:s.stats.repairs,catches:s.stats.catches};
  console.log(JSON.stringify(result));
  assert.ok(['victory','defeat'].includes(phase),'Act bot stalled in '+run.currentNodeId+' / '+s.operation?.phase);
  if(phase==='victory'){
    assert.equal(fork,5);assert.equal(run.completed.length,12);
    assert.equal(relays,4);assert.equal(targets,4);
  }
  return phase==='victory';
}
const argument=key=>process.argv.find(v=>v.startsWith('--'+key+'='))?.split('=')[1];
const seeds=argument('seed')?[Number(argument('seed'))]:[7,17,42];
const branches=argument('branch')?[Number(argument('branch'))]:process.argv.includes('--all')?Array.from({length:32},(_,i)=>i):[0,31];
let passed=0;
for(const seed of seeds)for(const branch of branches)passed+=Number(playAct(seed,branch));
console.log(`${passed}/${seeds.length*branches.length} act victories`);
if(passed<seeds.length*branches.length&&process.argv.includes('--require-all-wins'))process.exitCode=1;
