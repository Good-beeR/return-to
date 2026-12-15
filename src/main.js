import { Simulation } from './simulation.js';
import { Input } from './input.js';
import { AudioEngine } from './audio.js';
import { Renderer } from './render/renderer.js';
import { UI, $ } from './ui.js';
import { Game, showTests, fatal } from './game.js';
import { CFG } from './config.js';
import { runSelfTests } from './selftest.js';
import { OnlineGame } from './online-game.js';
import { JourneyUI } from './journey-ui.js';
import { OperationUI } from './operation-ui.js';

async function boot(){
  const params=new URLSearchParams(location.search);
  if(params.has('selftest')){
    showTests(runSelfTests());
    $('btnTestsClose').onclick=()=>{params.delete('selftest');location.search=params.toString();};
    return;
  }
  // Self-tests remain usable before WebGL or Three.js is available.
  $('btnTests').onclick=()=>showTests(runSelfTests());$('btnTestsClose').onclick=()=>$('selftest').classList.remove('show');
  let THREE;
  try{THREE=await import('three');}
  catch(err){fatal('Не удалось загрузить 3D-модуль. Откройте <b>preview.html</b> либо запустите модульный проект через <b>start.bat</b> / <b>npm run dev</b>. Самопроверка: <b>?selftest=1</b>.');console.error(err);return;}
  // Arena lettering is painted once into canvas textures. Load the bundled
  // Cyrillic fonts before building them, including the offline distribution.
  if(document.fonts?.load)await Promise.allSettled([
    document.fonts.load('400 16px "Russo One"','МУСОРЩИКИ RETURN'),
    document.fonts.load('400 16px Rubik','Атлас Вектор'),
    document.fonts.load('700 16px Rubik','СБОРЩИК')
  ]);
  const sim=new Simulation(20260,{tutorial:true,operations:true,actOne:true}),input=new Input(),audio=new AudioEngine();
  let renderer;
  try{renderer=new Renderer($('stage'),sim,THREE);renderer.rebuildRoom();}
  catch(err){fatal('Не удалось создать 3D-сцену: '+String(err.message||err));console.error(err);return;}
  const ui=new UI(sim,renderer,THREE),game=new Game({sim,input,audio,renderer,ui});
  game.expeditionUI=new JourneyUI({sim,onCommand:(seat,command)=>game.expeditionCommand(seat,command),onStart:()=>game.launchFromMap(),onBack:()=>game.closeStartMap(),onPause:()=>game.pause()});
  game.operationUI=new OperationUI({sim,renderer,THREE,onAction:(seat,kind,stamp)=>game.operationAction(seat,kind,stamp)});
  const online=new OnlineGame(game);game.online=online;
  if(params.has('debug'))window.RTS={sim,game,renderer,input,online,CFG,runSelfTests};
  if(params.has('room'))online.join(params.get('room'));
  else if(params.has('art'))game.openArt(0);
}
boot().catch(err=>{console.error(err);fatal('Ошибка запуска. Подробности в консоли браузера.');});
