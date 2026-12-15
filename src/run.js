import { getEncounterDef } from './encounters.js';
import { normalizeRunSeed, createUpgradeOffers, getPendingUpgradeOffers, getUpgradeDef, actMarketStock } from './upgrades.js';
import { ACT_NODES, ACT_PRICES, getActNode } from './act.js';
// Expedition progression is simulation state. It has no renderer, input-device
// or wall-clock dependency and is shared by the local game and the server.
export const PARTS=Object.freeze([
  Object.freeze({id:'power',name:'Силовой модуль'}),
  Object.freeze({id:'navigation',name:'Навигационный блок'})
]);
export const RUN_REPAIR=Object.freeze({cost:5,amount:20});
export const RUN_TRAVEL_TIME=1.4;

export const RUN_NODES=Object.freeze([
  {
    "id": "crash",
    "name": "МЕСТО КРУШЕНИЯ",
    "label": "Первый сигнал",
    "risk": 1,
    "description": "Разбудите сборщик и отбейте первую группу разборщиков. Один ловит — второй отвечает.",
    "next": [
      "power_yard",
      "power_foundry"
    ],
    "reward": {
      "scrap": 5,
      "teamRepair": 8,
      "coreRepair": 8
    },
    "encounterId": "crash_intro"
  },
  {
    "id": "power_yard",
    "name": "СКЛАД БАТАРЕЙ",
    "label": "Два прохода",
    "risk": 2,
    "description": "Силовой модуль за грузовым разделителем. Щитоносцы прикрывают стрелков; обходите укрытие с двух сторон.",
    "next": [
      "service_depot",
      "scrap_exchange"
    ],
    "reward": {
      "scrap": 7,
      "part": "power"
    },
    "encounterId": "battery_split"
  },
  {
    "id": "power_foundry",
    "name": "ОСТЫВШАЯ ПЛАВИЛЬНЯ",
    "label": "Открытый фронт",
    "risk": 2,
    "description": "Силовой модуль на открытой площадке. Состав противников знакомый; линии перехвата шире.",
    "next": [
      "service_depot",
      "scrap_exchange"
    ],
    "reward": {
      "scrap": 7,
      "part": "power"
    },
    "encounterId": "foundry_front"
  },
  {
    "id": "service_depot",
    "name": "РЕМОНТНЫЙ ДВОР",
    "label": "Восстановление",
    "risk": 2,
    "description": "Освободите старую мастерскую. Автоматика починит роботов и сборщик после боя.",
    "next": [
      "nav_wreck"
    ],
    "reward": {
      "scrap": 3,
      "teamRepair": 20,
      "coreRepair": 20
    },
    "encounterId": "service_repair"
  },
  {
    "id": "scrap_exchange",
    "name": "ДВОР РАЗБОРЩИКОВ",
    "label": "Запас лома",
    "risk": 3,
    "description": "Мастерская занята тяжёлыми разборщиками. Ремонта нет, зато хватит лома на несколько починок.",
    "next": [
      "nav_wreck"
    ],
    "reward": {
      "scrap": 13
    },
    "encounterId": "scrap_raid"
  },
  {
    "id": "nav_wreck",
    "name": "ОБЛОМКИ НАВИГАТОРА",
    "label": "Последняя деталь",
    "risk": 3,
    "description": "Навигационный блок уцелел среди обломков. Используйте тяжёлый контейнер и следите за бомбами.",
    "next": [
      "launch"
    ],
    "reward": {
      "scrap": 8,
      "part": "navigation"
    },
    "encounterId": "navigation_recovery"
  },
  {
    "id": "launch",
    "name": "СТАРТОВАЯ ПЛОЩАДКА",
    "label": "Домой",
    "risk": 4,
    "final": true,
    "description": "Верните детали к кораблю. Защитите сборщик, пока он устанавливает модули и готовит запуск.",
    "next": [],
    "reward": {
      "scrap": 0
    },
    "encounterId": "launch_install"
  }
]);

export function getRunNode(id,run){return run?.act===1?getActNode(id):RUN_NODES.find(node=>node.id===id)??null;}
export function getRunChoices(run){
  const node=getRunNode(run?.currentNodeId,run);
  return (node?.next??[]).map(id=>getRunNode(id,run)).filter(Boolean);
}
// The HUD follows the authored graph, including future branches of unequal
// length. Reject broken content explicitly instead of showing a false total.
export function getRunRouteLength(nodes=RUN_NODES,startId='crash'){
  const byId=new Map();
  for(const node of nodes){
    if(byId.has(node.id))throw new Error('Duplicate expedition node: '+node.id);
    byId.set(node.id,node);
  }
  const visiting=new Set(),lengths=new Map();
  const visit=id=>{
    const node=byId.get(id);
    if(!node)throw new RangeError('Unknown expedition node in route graph: '+id);
    if(visiting.has(id))throw new Error('Cycle in expedition route graph: '+id);
    if(lengths.has(id))return lengths.get(id);
    visiting.add(id);
    let longest=0;for(const next of node.next??[])longest=Math.max(longest,visit(next));
    visiting.delete(id);lengths.set(id,longest+1);return longest+1;
  };
  const total=visit(startId);
  for(const node of nodes)visit(node.id);
  return total;
}
const actRouteLength=getRunRouteLength(ACT_NODES);
export function getRunProgress(run){
  if(run?.act===1)return {completed:run.completed.length,total:actRouteLength,parts:run.parts.length,partsTotal:PARTS.length,
    battles:run.completed.filter(id=>getActNode(id)?.b).length,battlesTotal:getActNode('launch').b};
  return {completed:run?.completed?.length??0,total:getRunRouteLength(),parts:run?.parts?.length??0,partsTotal:PARTS.length};
}
export function createRunState(seed,actOne=false){
  const run={currentNodeId:'crash',completed:[],parts:[],scrap:0,selectedNodeId:null,
    ready:[false,false],result:null,choiceVersion:0,travelT:0,
    seed:normalizeRunSeed(seed),loadout:{shared:[],personal:[null,null]},upgradeOffers:[]};
  if(actOne){
    run.act=1;run.flags={};run.station=null;run.proposals=[null,null];
    run.drives=[['standard'],['standard']];
    run.loadout.drive=['standard','standard'];run.loadout.portal=[null,null];
  }
  return run;
}
export function hasLaunchParts(run){return PARTS.every(part=>run.parts.includes(part.id));}

// A station's repair budget is shared, but damage is individual. First close
// the gap between the two hulls, then split the rest. Keep whole HP when the
// damage was integral (a redirected projectile can deal fractional damage).
function splitRunRepair(heroes,budget){
  const missing=heroes.map(h=>Math.max(0,h.maxHp-h.hp));
  if(missing[0]+missing[1]<=budget)return missing;
  const first=missing[0]>=missing[1]?0:1,second=1-first;
  const catchup=Math.min(budget,missing[first]-missing[second]);
  const half=(budget-catchup)/2,repair=[0,0];
  repair[second]=missing.every(Number.isInteger)?Math.floor(half):half;
  repair[first]=budget-repair[second];
  return repair;
}

// Shared by the map preview and the authoritative purchase. The legacy team
// command keeps a single budget, while new buttons select one specific hull.
export function getRunRepair(sim,target){
  if(target==='team'){
    const heroRepair=splitRunRepair(sim.heroes,RUN_REPAIR.amount);
    return {amount:heroRepair[0]+heroRepair[1],heroRepair};
  }
  const hull=target==='core'?sim.core:sim.heroes.find(hero=>hero.characterId===target);
  if(!hull)return null;
  return {amount:Math.min(RUN_REPAIR.amount,Math.max(0,(hull.maxHp??hull.max)-hull.hp)),hull};
}

function applyRunHullRepair(hull,amount){
  if(amount<=0)return;
  hull.hp=Math.min(hull.maxHp??hull.max,hull.hp+amount);
  if(hull.downed){hull.downed=false;hull.repairT=0;}
}
function applyRunHeroRepair(heroes,repair){
  for(const hero of heroes)applyRunHullRepair(hero,repair[hero.id]);
}

// The only place that grants cargo, repairs or scrap. Events and service
// stops use the same caps and receipt as combat, without creating an arena.
function grantRunReward(sim,node,payout){
  const run=sim.run,fresh=!run.completed.includes(node.id),reward=fresh?payout:{};
  const scrap=reward.scrap??0;
  const part=reward.part&&!run.parts.includes(reward.part)?reward.part:null;
  const heroRepair=splitRunRepair(sim.heroes,reward.teamRepair??0);
  const teamRepair=heroRepair[0]+heroRepair[1];
  const coreRepair=Math.min(sim.core.max-sim.core.hp,reward.coreRepair??0);
  if(fresh)run.completed.push(node.id);
  run.scrap+=scrap;
  if(part)run.parts.push(part);
  if(fresh){
    run.upgradeOffers.push(...createUpgradeOffers(run,node.id));
    if(run.act===1&&node.b===6)run.drives=[['standard','tracks','hover'],['standard','tracks','hover']];
    if(run.act===1&&node.id==='nav'&&run.flags.mail)run.flags.delivered=true;
  }
  applyRunHeroRepair(sim.heroes,heroRepair);applyRunHullRepair(sim.core,coreRepair);
  run.result={nodeId:node.id,name:node.name,scrap,part,teamRepair,heroRepair,coreRepair,final:!!node.final};
}

// Re-entering an arena never grants anything. Only a completed encounter can
// commit its reward, and completed node IDs make that commit idempotent.
export function completeRunEncounter(sim){
  const run=sim.run,node=getRunNode(run.currentNodeId,run);
  if(!node||!node.encounterId||getEncounterDef(node.encounterId)?.levelId!==sim.getLevel().id||sim.phase!=='combat')return false;
  if(sim.operation&&sim.operation.phase!=='complete')return false;
  if(node.final&&!hasLaunchParts(run))return false;
  grantRunReward(sim,node,node.reward);
  if(run.act===1){run.proposals=[null,null];run.station=null;run.flags.fastRepair=false;}
  run.selectedNodeId=null;run.ready=[false,false];run.travelT=0;run.choiceVersion++;
  sim.clearEncounter();
  sim.phase=node.final?'victory':'route';
  sim.ev({t:'encounterComplete',room:sim.room,nodeId:node.id,result:{...run.result}});
  if(node.final){sim.endDelay=1.4;sim.ev({t:'victory',x:sim.core.x,z:sim.core.z});}
  return true;
}

function rejectRunCommand(code,message){return {ok:false,code,message};}

// A quiet stop has a route screen and a fresh command version, but no
// combat operation. Never roll another stall on a repaint or reconnect.
export function arriveActStop(sim,node){
  const run=sim.run,stop=getActNode(node?.id);
  if(run.act!==1||!stop||stop.b)throw new RangeError('Expected a non-combat act stop');
  if(run.station?.id===stop.id&&run.currentNodeId===stop.id)return false;
  if(run.completed.includes(stop.id))return false;
  sim.clearEncounter();sim.operation=null;sim.roomVersion++;sim.phase='route';
  run.currentNodeId=stop.id;run.result=null;run.travelT=0;
  run.selectedNodeId=null;run.ready=[false,false];run.proposals=[null,null];run.choiceVersion++;
  run.station={id:stop.id,resolved:stop.kind==='service',choice:null,stock:stop.kind==='market'?actMarketStock(run,stop.id):[]};
  if(run.station.resolved)grantRunReward(sim,stop,stop.reward);
  sim.ev({t:'routeChanged',nodeId:stop.id,reason:'arrive'});
  return true;
}

// Both the UI and the authority ask for the same offers. Only an option ID
// crosses the wire: price, slot, stock, upgrade and event outcome stay local.
export function getActActions(sim){
  const run=sim.run,station=run.station;
  if(run.act!==1||!station||station.resolved||station.id!==run.currentNodeId)return [];
  const node=getActNode(station.id);
  if(node.kind==='event'){
    const hp=node.id==='battery'?splitRunRepair(sim.heroes,10):null;
    return [
      {id:'sell',name:node.sale,description:'+2 лома',cost:0,kind:'event',scrap:2},
      {id:'keep',name:node.keep,description:hp?'Атлас +'+hp[0]+' · Вектор +'+hp[1]+'. Свет останется включён.':node.effect,cost:0,kind:'event'}
    ];
  }
  if(node.kind!=='market')return [];
  const options=[],shared=run.loadout.shared;
  for(const upgradeId of station.stock){
    const upgrade=getUpgradeDef(upgradeId);
    if(upgrade?.scope!=='shared'||shared.includes(upgradeId))continue;
    if(shared.length<2)options.push({id:'buy:'+upgradeId,kind:'buy',upgradeId,slot:shared.length,cost:ACT_PRICES.buy,
      name:upgrade.name,description:upgrade.summary});
    for(const [slot,old] of shared.entries()){
      options.push({id:'swap:'+slot+':'+upgradeId,kind:'swap',upgradeId,slot,cost:ACT_PRICES.swap,
        name:upgrade.name,description:'Заменит «'+getUpgradeDef(old).name+'». '+upgrade.summary});
    }
  }
  options.push({id:'kit',kind:'kit',name:'Ремкомплект',description:'В следующем бою первый ремонт напарника займёт 1,25 с.',cost:ACT_PRICES.kit});
  options.push({id:'pass',kind:'pass',name:'Проехать мимо',description:'Сохранить лом и установленное оснащение.',cost:0});
  return options.map(option=>({...option,disabled:option.cost>run.scrap}));
}

function finishActStation(sim,option){
  const run=sim.run,station=run.station,node=getActNode(station.id);
  const payout={scrap:option.scrap??0};
  if(option.kind==='event'){
    run.flags[node.id]=option.id==='keep';
    if(node.id==='battery'&&run.flags.battery)payout.teamRepair=10;
  }
  if(option.kind==='kit')run.flags.kit=true;
  if(option.upgradeId)run.loadout.shared[option.slot]=option.upgradeId;
  run.scrap-=option.cost;
  station.resolved=true;station.choice=option.id;
  grantRunReward(sim,node,payout);
  Object.assign(run.result,{choice:option.id,cost:option.cost,outcome:option.name,description:option.description});
}

function commitActChange(sim,reason,detail={}){
  const run=sim.run;
  run.selectedNodeId=null;run.ready=[false,false];run.proposals=[null,null];run.choiceVersion++;
  sim.ev({t:'routeChanged',reason,nodeId:run.currentNodeId,...detail});
  return {ok:true};
}

// The first press stores an intent. Only a matching press from the other
// seat, against that revision of the world, can spend scrap or start travel.
// The callbacks only exist while processing a command; all persisted state
// consists of plain serializable data.
function agreeActChoice(sim,seat,proposal,commit){
  const run=sim.run;
  const matches=value=>value&&Object.keys(proposal).every(key=>value[key]===proposal[key]);
  if(matches(run.proposals[1-seat])){
    run.proposals=[null,null];run.ready=[false,false];run.choiceVersion++;
    commit();
    if(sim.phase==='route')sim.ev({t:'routeChanged',reason:proposal.action,nodeId:run.currentNodeId,...proposal});
    return {ok:true};
  }
  if(matches(run.proposals[seat]))return {ok:true};
  run.proposals[seat]=proposal;run.ready[seat]=proposal.action==='select';run.choiceVersion++;
  sim.ev({t:'routeChanged',reason:'proposal',nodeId:run.currentNodeId,seat});
  return {ok:true};
}

function equipActOffer(sim,seat,command){
  const run=sim.run,offer=run.upgradeOffers.find(item=>item.id===command.offerId);
  if(!offer||offer.nodeId!==run.currentNodeId||offer.selectedId)return rejectRunCommand('offer','Предложение уже закрыто.');
  const id=command.upgradeId,def=getUpgradeDef(id);
  if(!offer.choices.includes(id)||def?.scope!==offer.kind)return rejectRunCommand('upgrade','Этого модуля нет в предложении.');
  if(offer.kind==='shared'){
    if(run.loadout.shared.length!==offer.slot)return rejectRunCommand('slot','Общий слот уже занят.');
    return agreeActChoice(sim,seat,{action:'equip',offerId:offer.id,upgradeId:id},()=>{
      run.loadout.shared.push(id);offer.selectedId=id;
    });
  }
  if(offer.seat!==seat||def.characterId&&def.characterId!==sim.heroes[seat].characterId)
    return rejectRunCommand('owner','Каждый выбирает оснащение своего робота.');
  if(offer.kind==='drive'&&!run.drives[seat].includes(id))run.drives[seat].push(id);
  run.loadout[offer.kind][seat]=id;offer.selectedId=id;
  return commitActChange(sim,'equip',{seat,offerId:offer.id,upgradeId:id});
}

function applyActDecision(sim,seat,command){
  if(sim.phase!=='route')return rejectRunCommand('phase','Сейчас нельзя изменить маршрут.');
  const run=sim.run,other=run.proposals[1-seat];
  if(command.action==='clear'||command.action==='ready'&&command.ready===false){
    if(!run.proposals[seat])return {ok:true};
    run.proposals[seat]=null;run.ready[seat]=false;run.choiceVersion++;
    sim.ev({t:'routeChanged',reason:'clear',nodeId:run.currentNodeId,seat});
    return {ok:true};
  }
  if(command.action==='accept'){
    if(!other)return rejectRunCommand('proposal','У напарника пока нет предложения.');
    command=other;
  }
  if(command.action==='equip')return equipActOffer(sim,seat,command);
  if(command.action==='drive'){
    const id=command.upgradeId;
    if(!run.drives[seat].includes(id))return rejectRunCommand('drive','Это шасси ещё не доступно.');
    if(run.loadout.drive[seat]===id)return {ok:true};
    run.loadout.drive[seat]=id;
    return commitActChange(sim,'drive',{seat,upgradeId:id});
  }
  if(command.action==='repair'){
    const target=command.target;
    if(!['atlas','vector','core'].includes(target))return rejectRunCommand('target','Выберите корпус для ремонта.');
    const {amount,hull}=getRunRepair(sim,target);
    if(amount<=0)return rejectRunCommand('full','Этот корпус исправен.');
    if(run.scrap<RUN_REPAIR.cost)return rejectRunCommand('scrap','Не хватает лома для ремонта.');
    return agreeActChoice(sim,seat,{action:'repair',target},()=>{
      applyRunHullRepair(hull,amount);
      run.scrap-=RUN_REPAIR.cost;
    });
  }
  if(command.action==='station'){
    const option=getActActions(sim).find(item=>item.id===command.optionId);
    if(!option)return rejectRunCommand('option','Это предложение уже недоступно.');
    if(option.disabled)return rejectRunCommand('scrap','Не хватает лома на покупку.');
    return agreeActChoice(sim,seat,{action:'station',optionId:option.id},()=>finishActStation(sim,option));
  }
  if(command.action==='select'||command.action==='ready'){
    if(run.station&&!run.station.resolved)return rejectRunCommand('station','Сначала решите, что делать на стоянке.');
    if(getPendingUpgradeOffers(run).length)return rejectRunCommand('upgrades','Сначала установите найденное оснащение.');
    const choices=getRunChoices(run);
    const target=command.action==='select'?command.nodeId:other?.nodeId??(choices.length===1?choices[0].id:null);
    const node=choices.find(item=>item.id===target);
    if(!node)return rejectRunCommand('destination','Выберите доступную стоянку.');
    if(node.final&&!hasLaunchParts(run))return rejectRunCommand('parts','Для запуска нужны обе детали.');
    return agreeActChoice(sim,seat,{action:'select',nodeId:node.id},()=>{
      run.selectedNodeId=node.id;run.ready=[true,true];run.travelT=RUN_TRAVEL_TIME;
      sim.phase='travel';sim.ev({t:'departure',nodeId:node.id});
    });
  }
  return rejectRunCommand('action','Неизвестное действие маршрута.');
}

export function applyRunCommand(sim,seat,command){
  if(seat!==0&&seat!==1)return rejectRunCommand('seat','Неизвестный игрок.');
  if(!command||typeof command!=='object')return rejectRunCommand('command','Команда маршрута не распознана.');
  if(command.version!==sim.roomVersion)return rejectRunCommand('version','Локация уже сменилась.');
  const run=sim.run;
  if(command.choiceVersion!==run.choiceVersion)return rejectRunCommand('choice','Решение уже изменилось. Подтвердите текущий маршрут.');
  if(run.act===1)return applyActDecision(sim,seat,command);
  const ready=command.ready===undefined?true:command.ready;
  // A retried absolute ready=true after the second confirmation is harmless.
  if(sim.phase==='travel'&&command.action==='ready'&&ready===true&&run.ready[seat])return {ok:true};
  if(sim.phase!=='route')return rejectRunCommand('phase','Маршрут доступен после завершения боя.');
  if(command.action==='select'){
    if(seat!==0)return rejectRunCommand('host','Маршрут выбирает первый игрок.');
    const node=getRunChoices(run).find(choice=>choice.id===command.nodeId);
    if(!node)return rejectRunCommand('destination','Эта локация сейчас недоступна.');
    if(node.final&&!hasLaunchParts(run))return rejectRunCommand('parts','Для запуска нужны силовой и навигационный модули.');
    if(run.selectedNodeId===node.id)return {ok:true};
    run.selectedNodeId=node.id;run.ready=[false,false];run.choiceVersion++;
    sim.ev({t:'routeChanged',nodeId:node.id,reason:'select'});
    return {ok:true};
  }
  if(command.action==='repair'){
    if(seat!==0)return rejectRunCommand('host','Ломом распоряжается первый игрок.');
    const repair=getRunRepair(sim,command.target);
    if(!repair)return rejectRunCommand('target','Выберите робота или сборщик.');
    const {amount,hull,heroRepair}=repair;
    if(amount<=0)return rejectRunCommand('full','Этот объект уже полностью исправен.');
    if(run.scrap<RUN_REPAIR.cost)return rejectRunCommand('scrap','Не хватает лома для ремонта.');
    if(heroRepair)applyRunHeroRepair(sim.heroes,heroRepair);
    else applyRunHullRepair(hull,amount);
    run.scrap-=RUN_REPAIR.cost;run.ready=[false,false];run.choiceVersion++;
    sim.ev({t:'routeChanged',nodeId:run.selectedNodeId,reason:'repair',target:command.target,amount,cost:RUN_REPAIR.cost});
    return {ok:true};
  }
  if(command.action==='equip'){
    const offer=run.upgradeOffers.find(item=>item.id===command.offerId);
    if(!offer)return rejectRunCommand('offer','Это предложение оснащения недоступно.');
    if(offer.kind==='shared'&&seat!==0)return rejectRunCommand('host','Общее оснащение устанавливает первый игрок.');
    if(offer.kind==='personal'&&offer.seat!==seat)return rejectRunCommand('owner','Каждый робот выбирает собственный мод.');
    if(!offer.choices.includes(command.upgradeId))return rejectRunCommand('upgrade','Этого улучшения нет в предложении.');
    if(offer.selectedId)return offer.selectedId===command.upgradeId?{ok:true}:rejectRunCommand('claimed','Улучшение этой награды уже установлено.');
    const upgrade=getUpgradeDef(command.upgradeId);
    if(!upgrade||upgrade.scope!==offer.kind)return rejectRunCommand('upgrade','Улучшение не подходит для этого слота.');
    if(offer.kind==='shared'){
      if(run.loadout.shared.includes(upgrade.id))return rejectRunCommand('duplicate','Этот модуль уже установлен.');
      if(run.loadout.shared[offer.slot])return rejectRunCommand('slot','Этот слот оснащения уже занят.');
      run.loadout.shared[offer.slot]=upgrade.id;
    }else{
      const characterId=sim.heroes?.[seat]?.characterId??(seat===0?'atlas':'vector');
      if(upgrade.characterId!==characterId)return rejectRunCommand('owner','Этот мод предназначен другому герою.');
      if(run.loadout.personal[seat])return rejectRunCommand('slot','Личный мод уже установлен.');
      run.loadout.personal[seat]=upgrade.id;
    }
    offer.selectedId=upgrade.id;run.ready=[false,false];run.choiceVersion++;
    sim.ev({t:'routeChanged',nodeId:run.selectedNodeId,reason:'equip',offerId:offer.id,upgradeId:upgrade.id,seat});
    return {ok:true};
  }
  if(command.action==='ready'){
    if(typeof ready!=='boolean')return rejectRunCommand('ready','Готовность должна быть подтверждением или отменой.');
    if(ready&&!run.selectedNodeId)return rejectRunCommand('destination','Сначала выберите следующую локацию.');
    if(ready){
      const selected=getRunChoices(run).find(node=>node.id===run.selectedNodeId);
      if(!selected)return rejectRunCommand('destination','Выбранная локация больше недоступна.');
      if(selected.final&&!hasLaunchParts(run))return rejectRunCommand('parts','Для запуска нужны обе детали корабля.');
      if(getPendingUpgradeOffers(run).length)return rejectRunCommand('upgrades','Сначала установите найденное оснащение.');
    }
    if(run.ready[seat]===ready)return {ok:true};
    run.ready[seat]=ready;
    if(run.ready.every(Boolean)){
      sim.phase='travel';run.travelT=RUN_TRAVEL_TIME;
      sim.ev({t:'departure',nodeId:run.selectedNodeId});
    }
    return {ok:true};
  }
  return rejectRunCommand('action','Неизвестное действие маршрута.');
}

export function cancelRunDeparture(sim){
  if(sim.phase!=='route'&&sim.phase!=='travel')return false;
  if(sim.run.act===1){
    if(sim.phase!=='travel'&&!sim.run.proposals.some(Boolean)&&!sim.run.ready.some(Boolean))return false;
    sim.phase='route';sim.run.travelT=0;
    commitActChange(sim,'cancel');
    return true;
  }
  const changed=sim.phase==='travel'||sim.run.ready.some(Boolean);
  sim.phase='route';sim.run.travelT=0;sim.run.ready=[false,false];
  if(changed)sim.ev({t:'routeChanged',nodeId:sim.run.selectedNodeId,reason:'cancel'});
  return changed;
}
