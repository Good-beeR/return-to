import { getActNode } from './act.js';
// Expedition equipment is explicit content. Effective values are derived from
// the authoritative run; neither the renderer nor UI modifies these values.
export const RETURN_UPGRADE_TUNING=Object.freeze({splitAngle:.14,splitDamageScale:.6,pierceEnemies:1});
export const UPGRADE_TUNING=Object.freeze({chargeRegenMultiplier:1.35,atlasArcMultiplier:1.5,atlasDurationMultiplier:1.5,vectorShortMultiplier:.65,vectorLongMultiplier:1.4});
export const UPGRADES=Object.freeze([
  {id:'piercer',name:'Пробойник',scope:'shared',category:'attack',label:'Линия огня',icon:'piercer',summary:'Пуля проходит через одного противника.',description:'Обычная возвращённая пуля пробивает одного поражённого противника и продолжает полёт. Стены, союзники и оборудование останавливают её по обычным правилам.',detail:'Только обычная пуля · 1 пробитие'},
  {id:'splitter',name:'Разветвитель',scope:'shared',category:'attack',label:'Широкий ответ',icon:'splitter',summary:'Две расходящиеся пули вместо одной.',description:'Обычный возвращённый выстрел разделяется на две более слабые пули. Учитывайте обе линии огня: напарник и сборщик остаются уязвимыми.',detail:'2 пули · по 60% урона · без повторного деления'},
  {id:'radiator',name:'Радиатор',scope:'shared',category:'support',label:'Восстановление',icon:'radiator',summary:'Закрытые порталы восстанавливаются быстрее.',description:'Оба робота восстанавливают батарею закрытого портала на 35% быстрее. Расход открытого поля и обязательная перезарядка после истощения сохраняются.',detail:'+35% к восстановлению закрытого поля'},
  {id:'armor_plate',name:'Сменная бронеплита',scope:'shared',category:'support',label:'Защита сборщика',icon:'armor_plate',summary:'Поглощает первое повреждение сборщика.',description:'Одноразовая защита поглощает первое повреждение сборщика: снаряд, взрыв или таран, включая ответный огонь. Обновляется в начале каждой операции; героев она не защищает.',detail:'1 поглощённое повреждение на операцию'},
  {id:'atlas_wide',name:'Широкий фокус',scope:'personal',characterId:'atlas',category:'ability',label:'Фазовый тормоз',icon:'atlas_wide',summary:'Более широкий сектор тормозящего импульса.',description:'Фазовый тормоз охватывает сектор на 50% шире. Помогает замедлить несколько входящих угроз, сохраняя прежнюю дальность и длительность.',detail:'+50% к ширине сектора'},
  {id:'atlas_long',name:'Долгий импульс',scope:'personal',characterId:'atlas',category:'ability',label:'Фазовый тормоз',icon:'atlas_long',summary:'Замедление действует дольше.',description:'Замедление летящих снарядов длится на 50% дольше. Пуля продолжает двигаться; взрыватель бомбы и срок жизни не останавливаются.',detail:'+50% к длительности замедления'},
  {id:'vector_double',name:'Двойной манёвр',scope:'personal',characterId:'vector',category:'ability',label:'Форсаж',icon:'vector_double',summary:'Два коротких применения вместо одного.',description:'Форсаж получает два заряда с последовательным восстановлением. Каждый манёвр короче обычного: можно сменить угол дважды, сохраняя ручной поворот.',detail:'2 заряда · по 65% обычного манёвра'},
  {id:'vector_long',name:'Дальний ход',scope:'personal',characterId:'vector',category:'ability',label:'Форсаж',icon:'vector_long',summary:'Один более дальний манёвр.',description:'Один форсаж проходит на 40% дальше за счёт большей длительности. Столкновения и уязвимость сохраняются; перехват на время движения закрыт.',detail:'+40% к дальности и длительности'}
].map(def=>Object.freeze(def)));

export const ACT_UPGRADES=Object.freeze([
  ...UPGRADES,
  {id:'sentry',name:'Автотурель',scope:'shared',category:'support',label:'Огневая поддержка',icon:'sentry',
    summary:'Загрузите в сборщик обычный заряд для автоматического ответа.',
    description:'Во время работы подойдите с обычным зарядом к сборщику и нажмите кнопку пульта. Турель выстрелит по ближайшей цели на свободной линии.',
    detail:'Радиус 2,4 · один выстрел спустя 0,6 с при наличии цели'},
  {id:'standard',name:'Штатный ход',scope:'drive',category:'drive',label:'Базовое шасси',icon:'standard',
    summary:'Корпус и прицел поворачиваются по ходу движения.',
    description:'Свободный ход в любом направлении. Для точного ответа используйте ручной поворот прицела.',
    detail:'Бесплатная смена между боями'},
  {id:'tracks',name:'Гусеницы',scope:'drive',category:'drive',label:'Тяжёлое шасси',icon:'tracks',
    summary:'Быстро тормозят. При открытом поле теряют меньше скорости.',
    description:'Вперёд и назад по оси корпуса. Клавиши влево и вправо разворачивают шасси. Направление прицела можно менять отдельно.',
    detail:'Ниже скорость · короче тормозной путь'},
  {id:'hover',name:'Гравиподвес',scope:'drive',category:'drive',label:'Скользящее шасси',icon:'hover',
    summary:'Быстрый разгон и боковое скольжение. Прицел независимый.',
    description:'Движение сохраняет направление прицела. Поворачивайте его вручную и начинайте тормозить заранее.',
    detail:'Разгон быстрее · прицел поворачивается отдельно'},
  {id:'relay',name:'Эстафета',scope:'portal',category:'portal',label:'Точный перехват',icon:'relay',
    summary:'Откройте поле перед попаданием, чтобы усилить ответ напарника.',
    description:'Если поймать чужой снаряд в первые 0,35 секунды после открытия поля, серия напарника вырастет на один шаг.',
    detail:'Шаг серии · +25% урона и +6% скорости'},
  {id:'capacitor',name:'Накопитель',scope:'portal',category:'portal',label:'Больше времени',icon:'capacitor',
    summary:'Полученный заряд хранится 4,5 секунды.',
    description:'Дополнительные полторы секунды на смену позиции и прицеливание перед автоматическим выпуском.',
    detail:'4,5 с вместо 3 с'}
].map(def=>Object.freeze(def)));
export function getUpgradeDef(id){return ACT_UPGRADES.find(def=>def.id===id)??null;}
const upgradeRun=value=>value?.run??value;
export function hasSharedUpgrade(value,id){return (upgradeRun(value)?.loadout?.shared??[]).includes(id);}
export function hasModule(value,id,seatOrHero=null){
  const def=getUpgradeDef(id);if(!def)return false;
  const slots=upgradeRun(value)?.loadout?.[def.scope]??[];
  if(def.scope==='shared'||seatOrHero===null)return slots.includes(id);
  return slots[typeof seatOrHero==='number'?seatOrHero:seatOrHero?.id]===id;
}
export function getPersonalUpgrade(value,seatOrHero){
  const seat=typeof seatOrHero==='number'?seatOrHero:seatOrHero?.id;
  return upgradeRun(value)?.loadout?.personal?.[seat]??null;
}
export function getEffectiveUpgrades(value,hero=null){
  const run=upgradeRun(value),personal=run?.loadout?.personal??[];
  const own=hero===null?personal:[getPersonalUpgrade(run,hero)];
  return {
    piercer:hasSharedUpgrade(run,'piercer'),splitter:hasSharedUpgrade(run,'splitter'),
    chargeRegenMultiplier:hasSharedUpgrade(run,'radiator')?UPGRADE_TUNING.chargeRegenMultiplier:1,
    armorPlate:hasSharedUpgrade(run,'armor_plate'),
    atlasArcMultiplier:own.includes('atlas_wide')?UPGRADE_TUNING.atlasArcMultiplier:1,
    atlasDurationMultiplier:own.includes('atlas_long')?UPGRADE_TUNING.atlasDurationMultiplier:1,
    vectorCharges:own.includes('vector_double')?2:1,
    vectorDistanceMultiplier:own.includes('vector_double')?UPGRADE_TUNING.vectorShortMultiplier:own.includes('vector_long')?UPGRADE_TUNING.vectorLongMultiplier:1,
    vectorDurationMultiplier:own.includes('vector_double')?UPGRADE_TUNING.vectorShortMultiplier:own.includes('vector_long')?UPGRADE_TUNING.vectorLongMultiplier:1
  };
}

// Offer randomness has its own seed and no relationship to combat RNG state.
let upgradeSeedSerial=0;
export function newRunSeed(){
  const random=new Uint32Array(1);
  if(globalThis.crypto?.getRandomValues)globalThis.crypto.getRandomValues(random);
  else random[0]=(Date.now()^Math.floor((globalThis.performance?.now?.()??0)*1000))>>>0;
  upgradeSeedSerial=(upgradeSeedSerial+0x9e3779b9)>>>0;
  return (random[0]^upgradeSeedSerial)>>>0;
}
export function normalizeRunSeed(seed){return Number.isFinite(seed)?seed>>>0:newRunSeed();}
const upgradeHash=(seed,key)=>{
  let value=(seed^0x811c9dc5)>>>0;
  for(let i=0;i<key.length;i++){value^=key.charCodeAt(i);value=Math.imul(value,0x01000193)>>>0;}
  value^=value>>>16;value=Math.imul(value,0x7feb352d);value^=value>>>15;
  return value>>>0;
};
export function getPendingUpgradeOffers(run){return (run?.upgradeOffers??[]).filter(offer=>!offer.selectedId);}

// Keep combat randomness and vendor selection independent. Market A and B
// are two possible arrival times at the same stall.
export function actMarketStock(run,nodeId){
  const key=nodeId==='marketC'?'last':'kilns';
  return ACT_UPGRADES.filter(def=>def.scope==='shared'&&!hasSharedUpgrade(run,def.id))
    .map(def=>({id:def.id,roll:upgradeHash(run.seed,'market:'+key+':'+def.id)}))
    .sort((a,b)=>a.roll-b.roll).slice(0,2).map(item=>item.id);
}
function actEquipmentOffers(run,nodeId){
  const stage=getActNode(nodeId)?.b,kind=({1:'shared',2:'drive',3:'personal',5:'portal'})[stage];
  if(!kind)return [];
  const prefix='act1:'+run.seed.toString(16)+':'+kind+':';
  const owners=kind==='shared'?[null]:[0,1];
  return owners.flatMap(seat=>{
    const id=prefix+(seat??'both');
    if(run.upgradeOffers.some(offer=>offer.id===id))return [];
    let choices;
    if(kind==='shared'){
      const pick=category=>{
        const group=UPGRADES.filter(def=>def.scope==='shared'&&def.category===category);
        return group[upgradeHash(run.seed,'act1:'+category)%group.length].id;
      };
      choices=[pick('attack'),pick('support'),'sentry'];
    }else{
      choices=ACT_UPGRADES.filter(def=>def.scope===kind&&(!def.characterId||def.characterId===['atlas','vector'][seat])).map(def=>def.id);
    }
    return [{id,nodeId,kind,seat,slot:seat??0,choices,selectedId:null}];
  });
}
// Return new offers only. run.js commits them with the encounter's one-shot
// reward, then owns permissions, installation and the choice-version boundary.
export function createUpgradeOffers(run,nodeId){
  if(run.act===1)return actEquipmentOffers(run,nodeId);
  const stage=nodeId==='crash'?'shared:0':['power_yard','power_foundry'].includes(nodeId)?'personal':['service_depot','scrap_exchange'].includes(nodeId)?'shared:1':null;
  if(!stage)return [];
  const prefix='equipment:'+run.seed.toString(16)+':';
  const existing=new Set((run.upgradeOffers??[]).map(offer=>offer.id));
  if(stage==='personal')return ['atlas','vector'].flatMap((characterId,seat)=>{
    const id=prefix+'personal:'+seat;
    return existing.has(id)?[]:[{id,nodeId,kind:'personal',seat,slot:seat,choices:UPGRADES.filter(def=>def.characterId===characterId).map(def=>def.id),selectedId:null}];
  });
  const id=prefix+stage;if(existing.has(id))return [];
  const choices=['attack','support'].map(category=>{
    const candidates=UPGRADES.filter(def=>def.scope==='shared'&&def.category===category&&!hasSharedUpgrade(run,def.id));
    return candidates[upgradeHash(run.seed,stage+':'+category)%candidates.length]?.id;
  }).filter(Boolean);
  return choices.length?[{id,nodeId,kind:'shared',seat:null,slot:Number(stage.at(-1)),choices,selectedId:null}]:[];
}
