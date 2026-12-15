// Factions describe the world visually, without owning encounters or progress.
// Players retain their own colours in every faction environment.
export const SCAVENGER_FACTION=Object.freeze({
  id:'scavengers',name:'МУСОРЩИКИ',
  ground:0x1b1525,plinth:0x403548,plinthDark:0x302837,
  frame:0x4c4259,trim:0xb4633a,metal:0x8f899e,
  wood:0x917057,insignia:0xd9b770
});
const SCAVENGER_LOCATION_THEMES=Object.freeze([
  Object.freeze({floor:'#5a5360',seam:'#403849',deck:0x393042,shell:0x63546c,roof:0x89768c,crate:0x967255,accent:0xac8051,metal:0x716985}),
  Object.freeze({floor:'#515565',seam:'#393f50',deck:0x333042,shell:0x535971,roof:0x7d829a,crate:0x917156,accent:0xaf8758,metal:0x6d738b}),
  Object.freeze({floor:'#565b64',seam:'#40424f',deck:0x333343,shell:0x545e6d,roof:0x828695,crate:0x886f60,accent:0xa87f60,metal:0x6c7586})
]);
const SCAVENGER_LOCATIONS=Object.freeze({
  crash_site:{code:'01',sectorLabel:'МЕСТО КРУШЕНИЯ',landmark:'ship',theme:0},
  battery_yard:{code:'02',sectorLabel:'СКЛАД БАТАРЕЙ',landmark:'cells',theme:1},
  navigation_wreck:{code:'03',sectorLabel:'НАВИГАЦИОННЫЙ УЗЕЛ',landmark:'dish',theme:2},
  cold_foundry:{code:'04',sectorLabel:'ОСТЫВШАЯ ПЛАВИЛЬНЯ',landmark:'furnace',theme:0,floor:'#5d525c',shell:0x655661,roof:0x88717a,accent:0xb78256},
  salvage_court:{code:'05',sectorLabel:'РАЗБОРОЧНЫЙ ДВОР',landmark:'gantry',theme:1,floor:'#565461',shell:0x605870,accent:0xb3935c},
  launch_pad:{code:'06',sectorLabel:'СТАРТОВАЯ ПЛОЩАДКА',landmark:'ship',theme:0,floor:'#585762',accent:0xb5a070}
});
export function getLocationArt(levelDef={}){
  const location=SCAVENGER_LOCATIONS[levelDef.id]??{};
  const theme=SCAVENGER_LOCATION_THEMES[location.theme??levelDef.theme??0]??SCAVENGER_LOCATION_THEMES[0];
  return {...SCAVENGER_FACTION,...theme,...location,
    faction:SCAVENGER_FACTION.id,factionName:SCAVENGER_FACTION.name,
    code:location.code??levelDef.code??'07',sectorLabel:location.sectorLabel??levelDef.name??'СВАЛОЧНЫЙ СЕКТОР'};
}
