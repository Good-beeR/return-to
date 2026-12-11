import { CFG, PAL } from './config.js';
import { LEVELS } from './levels.js';
import { clamp, css } from './math.js';
import { resetPortal } from './portal.js';
import { $ } from './ui.js';
import { runSelfTests } from './selftest.js';

export class Game{
  constructor({sim,input,audio,renderer,ui}){
    Object.assign(this,{sim,input,audio,renderer,ui});
    this.phase='menu';this.acc=0;this.lastT=performance.now();this.hitstop=0;this.online=null;
    this.restartT=0;this.raf=null;this.endShown=false;this.fpsAcc=0;this.fpsN=0;this.fpsT=0;
    const params=new URLSearchParams(location.search);this.debug=params.has('debug');this.debugScenario=this.debug&&params.get('scenario')==='rammer'?'rammer':null;
    input.onBlur=()=>{if(this.online?.active)this.online.setForeground(false);else if(this.phase==='playing')this.pause()};
    input.onPadStart=()=>{if(this.phase==='playing')this.pause();else if(this.phase==='paused')this.resume();else if(this.phase==='help')ui.toggleHelp(false)};
    input.onPad=(i,on)=>{if(ui)ui.toast(on?`Геймпад ${i+1} подключён`:'Геймпад отключён',false,2)};
    ui.onHelp=show=>this.setHelp(show);
    window.addEventListener('resize',()=>renderer&&renderer.resize());
    window.addEventListener('focus',()=>{if(this.online?.active)this.online.setForeground(!document.hidden)});
    document.addEventListener('visibilitychange',()=>{if(this.online?.active)this.online.setForeground(!document.hidden&&document.hasFocus())});
    this.bindButtons();this.loop=this.loop.bind(this);this.raf=requestAnimationFrame(this.loop);
  }
  bindButtons(){const {sim,audio,ui}=this;
    $('btnStart').onclick=()=>{audio.init();audio.resume();audio.play('ui');this.start()};
    $('btnResume').onclick=()=>{audio.play('ui');this.resume()};
    $('btnPause').onclick=()=>{audio.play('ui');if(this.phase==='help')ui.toggleHelp(false);if(this.phase==='playing')this.pause();else if(this.phase==='paused')this.resume()};
    $('btnPauseRestart').onclick=()=>{audio.play('ui');this.fullRestart()};
    $('btnAgain').onclick=()=>{audio.play('ui');this.fullRestart()};
    $('btnPauseMenu').onclick=()=>{audio.play('ui');this.toMenu()};
    $('btnEndMenu').onclick=()=>{audio.play('ui');this.toMenu()};
    $('btnSound').onclick=()=>this.toggleSound();
    $('btnPauseSound').onclick=()=>this.toggleSound();
    $('btnTests').onclick=()=>{audio.play('ui');showTests(runSelfTests())};
    $('btnArt').onclick=()=>this.openArt(0);$('artPrev').onclick=()=>this.openArt((sim.room+LEVELS.length-1)%LEVELS.length);$('artNext').onclick=()=>this.openArt((sim.room+1)%LEVELS.length);$('artFx').onclick=()=>this.toggleArtFx();$('artMotion').onclick=()=>this.toggleArtMotion();$('artExit').onclick=()=>this.toMenu();
    $('btnTestsClose').onclick=()=>{audio.play('ui');$('selftest').classList.remove('show')};
  }
  toggleSound(){const {audio,ui}=this;
    audio.init();audio.setMuted(!audio.muted);
    $('icoSoundOn').style.display=audio.muted?'none':'block';
    $('icoSoundOff').style.display=audio.muted?'block':'none';
    $('btnSound').classList.toggle('muted',audio.muted);
    $('btnPauseSound').textContent='ЗВУК: '+(audio.muted?'ВЫКЛ':'ВКЛ');
    if(!audio.muted)audio.play('ui');
  }
  openArt(room){const {sim,input,renderer,ui}=this;
    const keepMotion=this.phase==='art'&&!!this.artMotion;
    sim.reset();ui.reset();if(room!==0)sim.loadRoom(room,true);sim.events.length=0;sim.projectiles.length=0;sim.spawnQueue.length=0;sim.enemies.length=0;
    const def=LEVELS[room],poses=room===0?[[-5.7,-3.3,'shooter'],[5.7,-3.3,'shooter']]:room===1?[[-6,-3.5,'shooter'],[5.2,-2.8,'shield'],[5.6,3.9,'shield']]:[[-8.3,-4.7,'bomber'],[7.6,-2.5,'rammer'],[0,-2.3,'shield'],[-7.6,2.8,'shooter']];
    for(const [x,z,type] of poses){const e=sim.addEnemy(type,x,z);e.dx=0;e.dz=1;e.cd=99;}
    for(const h of sim.heroes){h.dx=h.pdx=h.id?-.24:.24;h.dz=h.pdz=Math.sqrt(1-h.dx*h.dx);h.moveMag=0;h.stepPhase=0;}
    // Deliberate static screenshot positions; all actual level geometry remains the same.
    if(room===0){sim.heroes[0].x=sim.heroes[0].px=-2.5;sim.heroes[0].z=sim.heroes[0].pz=2.0;sim.heroes[1].x=sim.heroes[1].px=2.5;sim.heroes[1].z=sim.heroes[1].pz=2.0;}
    if(room===2){sim.heroes[0].x=sim.heroes[0].px=-2.3;sim.heroes[0].z=sim.heroes[0].pz=5.8;sim.heroes[1].x=sim.heroes[1].px=2.3;sim.heroes[1].z=sim.heroes[1].pz=5.8;}
    this.phase='art';this.artFx=false;this.artMotion=keepMotion;input.clear();input.active=true;renderer.builtVersion=-1;this.clearArtFx();renderer.setArtMotion(keepMotion);
    $('menu').classList.remove('show');$('pause').classList.remove('show');$('end').classList.remove('show');$('hud').style.display='none';$('banner').classList.remove('show');$('artBar').classList.add('show');$('artHint').classList.add('show');
    $('artTitle').textContent=`0${room+1} / ${def.name}`;$('artFx').textContent='ЭФФЕКТЫ: ВЫКЛ';$('artFx').setAttribute('aria-pressed','false');this.updateArtMotionButton();
  }
  clearArtFx(){const {sim,renderer}=this;
    renderer.resetEffects();for(const h of sim.heroes){resetPortal(h);h.slot=null;h.releaseT=0;h.catchFlash=0;h.squash=0;}
    sim.projectiles.length=0;if(sim.emitter){sim.emitter.aim=null;sim.emitter.active=false;sim.emitter.pulse=0;}for(const e of sim.enemies){e.state='idle';e.open=false;}
  }
  toggleArtFx(){const {sim,renderer}=this;
    if(this.phase!=='art')return;this.artFx=!this.artFx;
    if(this.artFx&&this.artMotion){this.artMotion=false;renderer.setArtMotion(false);this.updateArtMotionButton();}
    this.clearArtFx();
    if(this.artFx){
      const h=sim.heroes[0],p=sim.heroes[1];h.active=true;h.portalState='active';h.charge=.78;p.slot={kind:'orb',baseDamage:22,baseSpeed:7,combo:2};p.releaseT=.15;if(sim.emitter){sim.emitter.active=true;sim.emitter.aim={dx:1,dz:0};sim.emitter.dx=1;sim.emitter.dz=0;sim.emitter.angle=Math.PI/2;sim.emitter.t=CFG.proj.emitterWindup*.5;}
      const e=sim.enemies[0];if(e){e.state=e.type==='rammer'?'telegraph':'aim';e.aimLen=4.8;e.rayLen=5;}
      const room=sim.room,z=room===0?-.8:room===1?2.1:3.1;
      sim.addProjectile({kind:'orb',faction:'hostile',x:-3.7,z,vx:0,vz:6,baseDamage:22});
      sim.addProjectile({kind:'orb',faction:'friendly',x:3.4,z:z-.9,vx:0,vz:-6,baseDamage:22,combo:2});
      if(sim.emitter)sim.addProjectile({kind:'orb',faction:'neutral',x:-6.9,z:4.6,vx:CFG.proj.neutralSpeed,vz:0,baseDamage:CFG.proj.neutralDmg,life:CFG.proj.neutralLife});
      if(room===2){const b=sim.addProjectile({kind:'bomb',faction:'hostile',x:7,z:3.5,vx:0,vz:3,baseDamage:30});if(b)b.fuse=.7;}
      renderer.beam(h.x,h.z,p.x,p.z,PAL.cyan);renderer.impact(h.x,h.z,PAL.p1,.8,.8);
    }
    $('artFx').textContent='ЭФФЕКТЫ: '+(this.artFx?'ВКЛ':'ВЫКЛ');$('artFx').setAttribute('aria-pressed',String(this.artFx));
  }
  updateArtMotionButton(){const b=$('artMotion');b.textContent='ДВИЖЕНИЕ: '+(this.artMotion?'ВКЛ':'ВЫКЛ');b.setAttribute('aria-pressed',String(!!this.artMotion));}
  toggleArtMotion(){
    if(this.phase!=='art')return;
    if(this.artFx)this.toggleArtFx();
    this.artMotion=!this.artMotion;this.renderer.setArtMotion(this.artMotion);this.updateArtMotionButton();
  }
  hideArt(){ this.artMotion=false;this.renderer.setArtMotion(false); $('artBar').classList.remove('show');$('artHint').classList.remove('show'); }
  start(){const {sim,input,audio,renderer,ui}=this;
    if(this.online?.active){this.online.restart();return;}
    this.hideArt();renderer.builtVersion=-1;sim.reset();
    if(this.debugScenario==='rammer'){sim.loadRoom(2,true);sim.waveIndex=LEVELS[2].waves.length;sim.addEnemy('rammer',7.4,-2);sim.events.length=0;}
    renderer.resetEffects();ui.reset();input.clear();this.acc=0;this.hitstop=0;this.restartT=0;this.endShown=false;
    ui.tutStep=0;ui.tutDone=sim.room!==0;this.phase='playing';input.active=true;
    $('menu').classList.remove('show');$('end').classList.remove('show');$('pause').classList.remove('show');
    $('hud').style.display='block';audio.resume();audio.room=sim.room;
    ui.banner(this.debugScenario?'ДИАГНОСТИКА / ТАРАН':`СЕКТОР 0${sim.room+1}`,LEVELS[sim.room].name,this.debugScenario?'Оцените работу аварийного излучателя':LEVELS[sim.room].sub,1.8);
    this.lastT=performance.now();
  }
  fullRestart(){if(this.online?.active){this.online.restart();return;}const {audio,ui}=this;audio.play('ui');this.start();ui.toast('Операция перезапущена',false,2)}
  toMenu(){if(this.online?.active){this.online.leave();return;}const {sim,input,audio,renderer,ui}=this;sim.reset();renderer.builtVersion=-1;renderer.resetEffects();ui.reset();this.hideArt();this.phase='menu';input.active=false;input.clear();$('hud').style.display='none';$('pause').classList.remove('show');$('end').classList.remove('show');$('menu').classList.add('show');audio.resume()}
  pause(){if(this.online?.active){this.online.pause();return;}const {input,audio}=this;if(this.phase!=='playing')return;this.phase='paused';input.clear();input.active=false;$('pause').classList.add('show');audio.suspend()}
  resume(){if(this.online?.active){this.online.resume();return;}const {input,audio}=this;if(this.phase!=='paused')return;this.phase='playing';input.clear();input.active=true;$('pause').classList.remove('show');this.acc=0;this.lastT=performance.now();audio.resume()}
  setHelp(show){
    if(this.online?.active){this.online.help(show);return;}
    const {input,audio}=this;
    if(show&&this.phase==='playing'){
      this.phase='help';input.clear();input.active=false;this.restartT=0;audio.suspend();
    }else if(!show&&this.phase==='help'){
      this.phase='playing';input.clear();input.active=true;this.acc=0;this.lastT=performance.now();audio.resume();
    }
  }
  dispatch(events){const {sim,audio,renderer,ui}=this;
    for(const e of events){
      audio.play(e.t,e);
      switch(e.t){
        case 'portalOverheat':renderer.poof(e.x,e.z,.65,.82);renderer.burst(e.x,e.z,PAL.rustHi,6,1.3,.24,.8,.8);ui.label(e.x,e.z,'Перегрев',css(PAL.danger));break;
        case 'portalReady':break;
        case 'teamHit':ui.label(e.x,e.z,'−'+e.amount,css(PAL.danger));$('teamWrap').classList.remove('hit');void $('teamWrap').offsetWidth;$('teamWrap').classList.add('hit');if(e.faction==='friendly')ui.friendlyFire('team');break;
        case 'catch':{const a=sim.heroes[e.catcher],b=sim.heroes[e.receiver],off=CFG.hero.deviceOff;renderer.beam(e.hx+a.dx*off,e.hz+a.dz*off,e.tx+b.dx*off,e.tz+b.dz*off,PAL.cyan);renderer.impact(e.x,e.z,e.catcher?PAL.p2:PAL.p1,.58,.64);renderer.burst(e.x,e.z,PAL.cyan,7,2.4,.18,.7,.64);break;}
        case 'release':{const c=e.automatic?PAL.danger:(e.hero?PAL.p2:PAL.p1);renderer.impact(e.x+e.dx*.65,e.z+e.dz*.65,c,.62,.64);renderer.burst(e.x+e.dx*.55,e.z+e.dz*.55,c,7,3.8,.18,.6,.64,e);break;}
        case 'projectileClash':renderer.impact(e.x,e.z,PAL.cream,.48,.64);renderer.burst(e.x,e.z,PAL.steel,6,2.1,.16,.5,.64);break;
        case 'catchAbsorbed':ui.absorbedFeedback(e.hero??e.catcher);renderer.impact(e.x,e.z,e.hero?PAL.p2:PAL.p1,.38,.64);break;
        case 'comboUp':ui.showCombo(e.mult);break;
        case 'failCatch':ui.failFeedback(e.hero,e.reason);break;
        case 'hitEnemy':renderer.impact(e.x,e.z,e.faction==='neutral'?PAL.hazard:PAL.gold,.66,.65);renderer.burst(e.x,e.z,e.faction==='neutral'?PAL.hazard:PAL.gold,10,3.5,.20,1,.65);this.hitstop=Math.max(this.hitstop,.025);break;
        case 'blockedShield':renderer.impact(e.x,e.z,PAL.steel,.65,.65);renderer.burst(e.x,e.z,PAL.gold,9,3.4,.22,1.1,.65);ui.label(e.x,e.z,'Блок',css(PAL.steel));break;
        case 'explosion':{const c=e.faction==='friendly'?PAL.gold:PAL.danger;renderer.poof(e.x,e.z,2.3,.60);renderer.impact(e.x,e.z,c,1.65,.55);renderer.burst(e.x,e.z,PAL.gold,20,5,.36,1.8,.5);renderer.scrap(e.x,e.z,8);renderer.ring(e.x,e.z,c,e.radius);renderer.flash(e.x,e.z,c,21);renderer.addShake(.40);this.hitstop=Math.max(this.hitstop,.05);break;}
        case 'enemyDie':renderer.poof(e.x,e.z,1.65,.55);renderer.scrap(e.x,e.z,18);renderer.impact(e.x,e.z,PAL.gold,1.05,.65);renderer.addShake(.13);this.hitstop=Math.max(this.hitstop,.04);break;
        case 'heroStun':renderer.burst(e.x,e.z,PAL.gold,9,3.8,.22,.85,.58,e);renderer.impact(e.x,e.z,PAL.danger,.65,.64);renderer.addShake(.16);this.hitstop=Math.max(this.hitstop,.025);break;
        case 'coreHit':renderer.burst(e.x,e.z,PAL.gold,13,3.5,.28,1.3,1.05);renderer.impact(e.x,e.z,PAL.danger,.95,1.05);renderer.addShake(.32);$('coreWrap').classList.remove('hit');void $('coreWrap').offsetWidth;$('coreWrap').classList.add('hit');if(e.faction==='friendly')ui.friendlyFire('core');break;
        case 'enemyFire':renderer.impact(e.x+e.dx*.60,e.z+e.dz*.60,PAL.danger,.50,.64);break;
        case 'enemySpawn':renderer.poof(e.x,e.z,.9,.28);break;
        case 'emitterActive':ui.toast('Фиолетовые снаряды опасны для всех. Перехватывайте их для ответного огня.',false,5,{title:'АВАРИЙНЫЙ ИЗЛУЧАТЕЛЬ',priority:2});break;
        case 'emitterFire':renderer.impact(e.x+e.dx*.68,e.z+e.dz*.68,PAL.hazard,.55,.64);break;
        case 'fizzle':renderer.burst(e.x,e.z,e.faction==='neutral'?PAL.hazard:e.faction==='hostile'?PAL.danger:PAL.steel,4,1.6,.15,.6,.60);break;
        case 'wallBreak':renderer.poof(e.x,e.z,1.9,.65);renderer.scrap(e.x,e.z,20);renderer.addShake(.38);ui.toast('Барьер разрушен. Открыта новая линия огня.',false,2.0,{title:'ИЗМЕНЕНИЕ СЕКТОРА'});break;
        case 'barrelPush':renderer.burst(e.x,e.z,PAL.rust,4,1.3,.20,.4,.15);break;
        case 'barrelHit':renderer.impact(e.x,e.z,PAL.gold,.75,.50);renderer.addShake(.17);break;
        case 'rammerCrash':renderer.addShake(.32);renderer.poof(e.x,e.z,1.1,.35);renderer.burst(e.x,e.z,PAL.gold,10,3.2,.26,1,.35);break;
        case 'waveStart':if(e.wave>1)ui.toast(`Волна ${e.wave} / ${e.total} · обнаружено подкрепление`,false,2.2,{title:'НОВЫЕ КОНТАКТЫ'});break;
        case 'roomCleared':ui.banner('Операция завершена','Сектор защищён','Ремонт: реактор +'+CFG.core.healOnRoom+' · команда +'+CFG.team.healOnRoom+' · переход через 3 с',2.8);break;
        case 'roomStart':if(e.room>0){audio.room=e.room;ui.banner(`СЕКТОР ${e.room+1} / ${LEVELS.length}`,e.name,e.sub,2.8);if(e.room===1)ui.toast('Теперь поле расходует заряд, а ответный огонь может задеть команду и реактор. Отпускайте кнопку между перехватами.',false,6,{title:'БОЕВОЙ СЕКТОР'});if(e.room===2)ui.toast('<b>Тяжёлый боеприпас:</b> толкните контейнер и перехватите его в движении. Пробивает обычных врагов и повреждённые барьеры; закрытый щит его остановит.',false,5)}break;
        case 'victory':renderer.scrap(e.x,e.z,40);renderer.ring(e.x,e.z,PAL.acid,4);renderer.poof(e.x,e.z,3,1.5);break;
        case 'defeat':renderer.burst(e.x,e.z,PAL.danger,36,6,1,4);renderer.poof(e.x,e.z,3.4,1.5);renderer.addShake(1);break;
      }
    }
  }
  showEnd(win){const {sim,input}=this;
    this.endShown=true;this.phase=win?'victory':'defeat';input.active=false;input.clear();
    const s=sim.stats;
    $('endKicker').textContent=win?'ОТЧЁТ ОБ ОПЕРАЦИИ':'ОПЕРАЦИЯ ПРЕРВАНА';
    $('endTitle').textContent=win?'Контроль восстановлен':sim.defeatReason==='team'?'Перехватчики потеряны':'Реактор потерян';
    $('endTitle').style.color=win?'var(--acid)':'var(--danger)';
    $('endSub').textContent=win?'Все три сектора защищены.':sim.defeatReason==='team'?'Общий запас прочности исчерпан. Перехватчики выведены из строя.':'Запас прочности реактора исчерпан.';
    const hpF=sim.core.hp/sim.core.max;
    const rank=win?(hpF>.85&&sim.team.hp/sim.team.max>.85&&s.time<330?'S':hpF>.6?'A':hpF>.3?'B':'C'):'—';
    $('endRank').textContent=rank;
    const mm=Math.floor(s.time/60),ss=Math.floor(s.time%60).toString().padStart(2,'0');
    $('endStats').innerHTML=[[mm+':'+ss,'Время'],[s.catches,'Перехватов'],[s.redirects,'Выпусков'],[s.kills,'Целей устранено'],[('×'+(1+CFG.combo.per*s.maxCombo).toFixed(2)).replace(/0$/,''),'Макс-комбо'],[Math.ceil(sim.core.hp),'Реактор'],[Math.ceil(sim.team.hp),'Команда'],[s.overheats,'Перегревов'],[s.heroHits,'Попаданий']].map(([v,l])=>`<div class="stat"><div class="sv">${v}</div><div class="sl">${l}</div></div>`).join('');
    $('end').classList.add('show');
  }
  loop(now){const {sim,input,audio,renderer,ui}=this;
    this.raf=requestAnimationFrame(this.loop);
    let rdt=Math.min(CFG.maxFrameDt,(now-this.lastT)/1000);this.lastT=now;
    if(this.debug){this.fpsAcc+=rdt;this.fpsN++;this.fpsT+=rdt;
      if(this.fpsT>.5){$('fps').style.display='block';$('fps').textContent=`FPS ${Math.round(this.fpsN/this.fpsAcc)} · draw ${renderer?renderer.renderer.info.render.calls:0} · proj ${sim.projectiles.length}`;this.fpsAcc=0;this.fpsN=0;this.fpsT=0}}
    if(input.consume('KeyM'))this.toggleSound();
    if((this.phase==='playing'||this.phase==='help')&&input.consume('Slash'))ui.toggleHelp();
    if(this.phase==='help'&&(input.consume('Escape')||input.consume('KeyP')))ui.toggleHelp(false);
    if(this.phase==='playing'||this.phase==='paused'){if(input.consume('Escape')||input.consume('KeyP')){if(this.phase==='playing')this.pause();else this.resume()}}
    if(this.phase==='art'){
      if(input.consume('Escape'))this.toMenu();
      else if(input.consume('ArrowLeft'))this.openArt((sim.room+LEVELS.length-1)%LEVELS.length);
      else if(input.consume('ArrowRight'))this.openArt((sim.room+1)%LEVELS.length);
      else if(input.consume('KeyF'))this.toggleArtFx();
      else if(input.consume('KeyH'))this.toggleArtMotion();
    }
    const pads=this.online?.active&&this.online.foreground===false?[]:input.pollGamepads();
    if(this.phase==='playing'){
      if(input.keys.has('KeyR')){this.restartT+=rdt;if(this.restartT>=CFG.restartHold){this.restartT=0;this.fullRestart()}}else this.restartT=0;
      if(this.online?.active){this.acc=0;this.hitstop=0;}
      else if(this.hitstop>0)this.hitstop-=rdt;
      else{this.acc+=rdt;let steps=0;
        while(this.acc>=CFG.dt&&steps<CFG.maxCatchup){sim.step(CFG.dt,input.commands(pads));this.dispatch(sim.events);sim.events.length=0;this.acc-=CFG.dt;steps++}
        if(steps>=CFG.maxCatchup)this.acc=0}
      if((sim.phase==='victory'||sim.phase==='defeat')&&sim.endDelay<=0&&!this.endShown)this.showEnd(sim.phase==='victory');
    }
    input.endFrame();audio.update();
    const frozen=this.phase==='paused'||this.phase==='help';
    if(renderer){const a=this.phase==='playing'?(this.online?.active?this.online.alpha(now):clamp(this.acc/CFG.dt,0,1)):1;renderer.sync(a,frozen?0:rdt,this.phase)}
    if(ui&&this.phase!=='menu'&&this.phase!=='art')ui.update(frozen?0:rdt,this.restartT,this.phase==='playing');
  }
}
export function showTests(res){
  const list=$('testList');list.innerHTML='';let pass=0;
  for(const r of res){if(r.ok)pass++;const row=document.createElement('div');row.className='test-row '+(r.ok?'ok':'bad');
    row.innerHTML=`<span class="tid">T${String(r.id).padStart(2,'0')}</span><span>${r.name}${r.err?' · '+r.err:''}</span><span class="tst">${r.ok?'✓ PASS':'✗ FAIL'}</span>`;list.appendChild(row)}
  $('testSum').textContent=`ПРОЙДЕНО ${pass} / ${res.length} · проверка реальных правил Simulation, без заглушек`;
  $('selftest').classList.add('show');console.table(res.map(r=>({id:r.id,name:r.name,ok:r.ok})));return res;
}
export function fatal(m){$('fatalMsg').innerHTML=m;$('fatal').classList.add('show')}
