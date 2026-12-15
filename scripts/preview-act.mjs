// Standalone crew gallery and between-battle checkpoints from a bot run.
// No debug path or mutable save format in the shipped game.
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { Simulation } from '../src/simulation.js';
import { CFG } from '../src/config.js';
import { getPendingUpgradeOffers } from '../src/upgrades.js';
import { getActActions } from '../src/run.js';
import { captureState } from '../src/net-state.js';
import { operationCommands } from '../tests/support/playtest-bot.mjs';

const root=new URL('../',import.meta.url),out=new URL('test-results/last-shift/',root);
const source=await readFile(new URL('preview.html',root),'utf8');
const anchor='const online=new OnlineGame(game);game.online=online;';
if(!source.includes(anchor))throw Error('Build preview.html first');
await mkdir(out,{recursive:true});
for(const view of ['crew','collector']){
  const init="\ngame.openArt(0);game.setArtView('"+view+"');\n";
  await writeFile(new URL(view+'.html',out),source.replace(anchor,()=>anchor+init));
}
const sim=new Simulation(7,{actOne:true,tutorial:true});
const route=['crash','crossing','mail','power','marketA','kilnB','press','night','quarry','nav','marketC','launch'];
const previews={crash:'shared',crossing:'drive',mail:'event',marketA:'market',press:'portal',nav:'late',marketC:'exchange'};
const command=(seat,action)=>{
  const result=sim.runCommand(seat,{...action,version:sim.roomVersion,choiceVersion:sim.run.choiceVersion});
  if(!result.ok)throw Error(result.message);
};
const agree=action=>{command(0,action);command(1,{action:'accept'})};
for(let i=0;i<60*950&&sim.phase!=='victory'&&sim.phase!=='defeat';i++){
  if(sim.phase==='route'){
    const run=sim.run,id=run.currentNodeId,name=previews[id];
    if(name){
      const init=`
      game.start();
      applyState(sim,${JSON.stringify(captureState(sim))},{interpolate:false});
      game.syncSimulationPhase('combat',0);
      game.expeditionUI.update({visible:true,intro:false,onlineSeat:null});
      `;
      await writeFile(new URL(name+'.html',out),source.replace(anchor,()=>anchor+init));
      console.log(name,run.scrap,run.loadout.shared);
    }
    for(const o of getPendingUpgradeOffers(run)){
      const upgradeId=['sentry','standard','relay'].find(id=>o.choices.includes(id))??o.choices[0];
      const equip={action:'equip',offerId:o.id,upgradeId};
      if(o.kind==='shared')agree(equip);else command(o.seat,equip);
    }
    if(run.station&&!run.station.resolved){
      const action=getActActions(sim).find(o=>!o.disabled&&(o.id==='keep'||o.kind==='buy'||o.id==='pass'));
      agree({action:'station',optionId:action.id});
    }
    agree({action:'select',nodeId:route[route.indexOf(id)+1]});
  }
  sim.step(CFG.dt,sim.phase==='combat'?operationCommands(sim):[]);
  sim.events.length=0;
}
if(sim.phase!=='victory')throw Error('Checkpoint run ended at '+sim.run.currentNodeId);
