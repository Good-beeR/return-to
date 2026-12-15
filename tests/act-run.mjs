import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Simulation} from '../src/simulation.js';
import {CFG} from '../src/config.js';
import {ACT_NODES,ACT_PRICES,getActNode} from '../src/act.js';
import {captureState,applyState} from '../src/net-state.js';
import {getUpgradeDef,getPendingUpgradeOffers,hasModule} from '../src/upgrades.js';
import {getRunProgress,getRunChoices,getActActions,completeRunEncounter} from '../src/run.js';

// Controlled battle completions exercise the real reward, command, transition
// and arrival code. They do not measure whether humans can win these fights.
let checks=0;
const test=(name,fn)=>{fn();console.log('PASS ACT '+(++checks)+' '+name);};
const start=(seed=17)=>new Simulation(seed,{actOne:true});
const packet=(s,command)=>({...command,version:s.roomVersion,choiceVersion:s.run.choiceVersion});
function send(s,seat,command){
  const result=s.runCommand(seat,packet(s,command));
  assert(result.ok,JSON.stringify([s.run.currentNodeId,seat,command,result]));
}
function denied(s,seat,command,code){
  const state=captureState(s),result=s.runCommand(seat,packet(s,command));
  assert.equal(result.ok,false);assert.equal(result.code,code);
  assert.deepEqual(captureState(s),state);
}
function agree(s,command,seat=0){
  send(s,seat,command);assert.deepEqual(s.run.proposals[seat],command);
  send(s,1-seat,{action:'accept'});
  assert.deepEqual(s.run.proposals,[null,null]);
}
function finish(s){
  assert.equal(s.phase,'combat');assert(s.operation);
  s.operation.phase='complete';assert(completeRunEncounter(s));
  assert(!completeRunEncounter(s),'must pay once');
}
function gear(s,build='sentry'){
  for(const offer of getPendingUpgradeOffers(s.run)){
    const shared=build==='sentry'?'sentry':offer.choices.find(id=>getUpgradeDef(id).category===build);
    const id=({shared,drive:offer.seat?'hover':'tracks',portal:offer.seat?'capacitor':'relay'})[offer.kind]??offer.choices[0];
    const command={action:'equip',offerId:offer.id,upgradeId:id};
    if(offer.kind==='shared')agree(s,command,1);else send(s,offer.seat,command);
  }
}
function arrive(s,target){
  const version=s.roomVersion;
  assert.equal(s.phase,'travel');
  for(let n=0;n<100&&s.phase==='travel';n++)s.step(CFG.dt,[]);
  assert.equal(s.run.currentNodeId,target);assert.equal(s.roomVersion,version+1);
  assert.equal(s.phase,getActNode(target).b?'combat':'route');
  assert.deepEqual(s.run.proposals,[null,null]);assert.deepEqual(s.run.ready,[false,false]);
  assert.equal(s.run.selectedNodeId,null);
}
function shop(id='marketA',scrap=12){
  const s=start();finish(s);gear(s);s.run.scrap=scrap;s.loadNode(id);return s;
}
const choose=optionId=>({action:'station',optionId});
const select=nodeId=>({action:'select',nodeId});
const paths=[];
function walk(id,ids=[]){
  assert(!ids.includes(id));const node=getActNode(id),path=[...ids,id];
  if(node.final)paths.push(path);
  else{assert(node.next.length>0);for(const next of node.next)walk(next,path);}
}

test('All 32 routes match the design graph and contain 8 fights, 4 breaks and both parts',()=>{
  const draft=readFileSync(new URL('../docs/ACT_ONE.html',import.meta.url),'utf8');
  const {nodes}=JSON.parse(draft.match(/<script type="application\/json" id="plan">([^<]+)<\/script>/)[1]);
  assert.equal(ACT_NODES.length,nodes.length);
  for(const spec of nodes){
    const node=getActNode(spec.id);
    for(const key of ['n','row','b','kind','next'])assert.deepEqual(node[key],spec[key],spec.id+' '+key);
    assert.equal(node.reward.scrap,spec.scrap);assert.equal(!!node.encounterId,!!node.b);
  }
  walk('crash');assert.equal(paths.length,32);assert.equal(new Set(paths.flat()).size,ACT_NODES.length);
  for(const path of paths){
    const places=path.map(getActNode);
    assert.deepEqual(places.map(n=>n.n),Array.from({length:12},(_,i)=>i+1));
    assert.deepEqual(places.map(n=>n.b).filter(Boolean),[1,2,3,4,5,6,7,8]);
    assert.deepEqual(places.map(n=>n.reward.part).filter(Boolean),['power','navigation']);
    assert.equal(places.filter(n=>['marketA','marketB'].includes(n.id)).length,1);
  }
});

test('32 paths × 3 seeds × 2 event outcomes settle with actual prices, receipts and loadouts',()=>{
  for(const ids of paths)for(const option of ['keep','sell'])for(const [seed,build] of [[7,'sentry'],[17,'attack'],[42,'support']]){
    const s=start(seed);let spent=0;
    for(const [index,id] of ids.entries()){
      const node=getActNode(id);
      if(node.b){
        if(id==='nav')assert.equal(s.run.flags.fastRepair,option==='keep'&&ids.includes('mail'));
        assert.equal(s.getLevel().id,node.levelId);
        finish(s);gear(s,build);
      }else if(node.kind==='event')agree(s,choose(option));
      else if(node.kind==='market'){
        const items=getActActions(s);
        const trade=build==='sentry'||id==='marketC'?items.find(a=>a.kind==='pass'):
          items.find(a=>a.kind==='buy'&&getUpgradeDef(a.upgradeId).category===build)??items.find(a=>a.kind==='buy');
        agree(s,choose(trade.id));
        if(trade.kind==='buy'){
          spent+=8;assert.equal(s.run.loadout.shared[1],trade.upgradeId);
        }
      }
      else assert(s.run.station.resolved);
      assert.deepEqual(s.run.completed,ids.slice(0,index+1));
      if(node.final)continue;
      assert.deepEqual(getRunChoices(s.run).map(n=>n.id),node.next);
      const next=ids[index+1];agree(s,select(next),index%2);arrive(s,next);
    }
    assert.equal(s.phase,'victory');assert.equal(s.run.flags.delivered===true,option==='keep'&&ids.includes('mail'));
    assert.equal(s.run.scrap,(ids.includes('quarry')?33:29)+(option==='sell'?(ids.includes('night')?4:2):0)-spent);
    assert.deepEqual(getRunProgress(s.run),{completed:12,total:12,parts:2,partsTotal:2,battles:8,battlesTotal:8});
    assert.deepEqual(s.run.loadout.portal,['relay','capacitor']);
    if(build==='sentry')assert.deepEqual(s.run.loadout.shared,['sentry']);
    else assert.equal(getUpgradeDef(s.run.loadout.shared[0]).category,build);
  }
});

test('Disagreements, cancellation, stale packets and rejoin cannot create consent',()=>{
  const s=start();finish(s);
  denied(s,0,select('sort'),'upgrades');
  const [offer]=getPendingUpgradeOffers(s.run);
  assert.equal(offer.choices.length,3);assert(offer.choices.includes('sentry'));
  assert(offer.choices.every(id=>getUpgradeDef(id).scope==='shared'));
  const equipment={action:'equip',offerId:offer.id,upgradeId:'sentry'};
  send(s,1,equipment);send(s,1,equipment);assert(!hasModule(s,'sentry'));
  const stale=packet(s,{action:'accept'});
  send(s,1,{action:'clear'});assert(!s.runCommand(0,stale).ok);
  agree(s,equipment);assert(hasModule(s,'sentry'));
  denied(s,1,select('launch'),'destination');
  send(s,0,select('sort'));send(s,1,select('crossing'));assert.equal(s.phase,'route');
  const mirror=start();applyState(mirror,captureState(s));
  assert.deepEqual(mirror.run.proposals,[select('sort'),select('crossing')]);
  const pending=packet(s,{action:'accept'});s.cancelDeparture();assert(!s.runCommand(0,pending).ok);
  assert.deepEqual(s.run.proposals,[null,null]);assert.deepEqual(s.run.ready,[false,false]);
  send(s,0,select('sort'));send(s,1,select('sort'));assert.equal(s.phase,'travel');
  s.cancelDeparture();assert.equal(s.phase,'route');assert.equal(s.run.selectedNodeId,null);
  agree(s,select('crossing'));arrive(s,'crossing');assert.equal(s.runCommand(0,pending).code,'version');
});

test('Personal chassis and portal choices require their owner, with reversible standard drive',()=>{
  const s=start();s.loadNode('sort');finish(s);
  const [offer]=getPendingUpgradeOffers(s.run);
  const command={action:'equip',offerId:offer.id,upgradeId:'tracks'};
  denied(s,1,command,'owner');denied(s,0,{...command,upgradeId:'relay'},'upgrade');
  gear(s);assert.deepEqual(s.run.loadout.drive,['tracks','hover']);
  const drive=upgradeId=>({action:'drive',upgradeId});
  denied(s,1,drive('tracks'),'drive');
  send(s,0,drive('standard'));assert(hasModule(s,'standard',0));
  send(s,0,drive('tracks'));assert(hasModule(s,'tracks',0));
  s.loadNode('press');finish(s);gear(s);assert(hasModule(s,'capacitor',s.heroes[1]));
  s.loadNode('drain');finish(s);send(s,1,drive('tracks'));send(s,0,drive('hover'));
  assert.deepEqual(s.run.loadout.drive,['hover','tracks']);
});

test('Markets share stock across the fork, enforce budget, slots and one transaction per stop',()=>{
  const s=shop(),other=shop('marketB',16);
  assert.deepEqual(other.run.station.stock,s.run.station.stock);
  const items=getActActions(s),buy=items.find(a=>a.kind==='buy');
  assert.equal(items.filter(a=>a.kind==='buy').length,2);
  assert(items.every(a=>a.upgradeId!=='sentry'));
  assert.equal(buy.cost,8);assert.equal(ACT_PRICES.swap,4);
  denied(s,1,select('kilnB'),'station');denied(s,0,choose('buy:tracks'),'option');
  send(s,1,choose(buy.id));assert.equal(s.run.scrap,12);
  const confirm=packet(s,{action:'accept'});
  assert(s.runCommand(0,confirm).ok);assert.equal(s.run.scrap,4);assert(!s.runCommand(0,confirm).ok);
  assert.deepEqual(s.run.loadout.shared,['sentry',buy.upgradeId]);
  denied(s,0,choose('pass'),'option');assert.deepEqual(getActActions(s),[]);
  s.loadNode('marketC');const last=getActActions(s);
  assert(!last.some(a=>a.kind==='buy'));assert.equal(last.filter(a=>a.kind==='swap').length,4);
  const trade=last.find(a=>a.kind==='swap'&&a.slot===0);
  agree(s,choose(trade.id),1);assert.equal(s.run.scrap,0);
  assert.deepEqual(s.run.loadout.shared,[trade.upgradeId,buy.upgradeId]);
  assert(!hasModule(s,'sentry'));
});

test('No hidden purchases, free exit at zero scrap and next-battle-only kit',()=>{
  const s=shop('marketA',0);assert(getActActions(s).every(item=>item.disabled||item.kind==='pass'));
  denied(s,0,choose('kit'),'scrap');agree(s,choose('pass'));assert.equal(s.run.scrap,0);
  const kit=shop('marketB',3);agree(kit,choose('kit'));assert.equal(kit.run.scrap,0);
  agree(kit,select('press'));arrive(kit,'press');
  assert(kit.run.flags.fastRepair);assert(!kit.run.flags.kit);finish(kit);gear(kit);
  agree(kit,select('work'));arrive(kit,'work');agree(kit,select('drain'));arrive(kit,'drain');
  assert(!kit.run.flags.fastRepair);
});

test('Paid repairs are joint, single-target and separate from the merchant',()=>{
  const s=shop();s.heroes[1].hp=42;
  const command={action:'repair',target:'vector'};
  denied(s,1,{action:'repair',target:'team'},'target');denied(s,0,{action:'repair',target:'atlas'},'full');
  send(s,1,command);assert.equal(s.heroes[1].hp,42);assert.equal(s.run.scrap,12);
  send(s,0,{action:'accept'});assert.equal(s.heroes[1].hp,50);assert.equal(s.run.scrap,7);
  const buy=getActActions(s).find(a=>a.kind==='buy');assert(buy.disabled);
  denied(s,1,choose(buy.id),'scrap');agree(s,choose('pass'));assert.equal(s.run.scrap,7);
});

test('Service repair closes the deficit once, including events with no missing HP',()=>{
  const s=start();s.core.hp=91;s.heroes[0].hp=19;s.heroes[1].hp=48;s.loadNode('work');
  assert.equal(s.core.hp,100);assert.deepEqual(s.run.result.heroRepair,[12,0]);
  assert.equal(s.run.result.coreRepair,9);
  const snapshot=captureState(s);s.loadNode('work');assert.deepEqual(captureState(s),snapshot);
  s.loadNode('dock');assert.deepEqual(s.run.result.heroRepair,[12,0]);
  const event=start();event.loadNode('battery');
  assert.match(getActActions(event)[1].description,/Атлас \+0.*Вектор \+0/);
  agree(event,choose('keep'));assert(event.run.flags.battery);assert.equal(event.run.result.teamRepair,0);
  denied(event,1,choose('sell'),'option');assert.equal(event.run.scrap,0);
});
console.log('Act route, economy and joint decisions: '+checks+' checks passed.');
