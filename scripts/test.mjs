import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const testRoot=fileURLToPath(new URL('../',import.meta.url));
const uiSuites=['journey-ui','map-plan','expedition-ui','operation-ui','upgrade-ui'];
const combatSuites=['act-run','act-encounters','rig','run','hero-abilities','upgrade-effects','upgrades','motion','combat','repair','ai','enemy-turn','aim','aim-feel','locomotion','spacing','relay','input','projectiles','tutorial','trajectory','presentation','expedition','operations','operation-shield','objectives','encounter-director','content-validation','attack-budget',...uiSuites,'game-flow','render-operation'];
const networkSuites=['network-act','network-server','network-client','online-input','network-expedition','network-operations'];
const selectedSuites=process.argv[2]==='network'?networkSuites:process.argv[2]==='ui'?uiSuites:[...combatSuites,...networkSuites];
for(const name of selectedSuites){
  const result=spawnSync(process.execPath,['tests/'+name+'.mjs'],{cwd:testRoot,stdio:'inherit'});
  if(result.error){console.error(result.error.message);process.exit(1);}
  if(result.status!==0)process.exit(result.status??1);
}
console.log(`\nAll ${selectedSuites.length} test suites passed.`);
