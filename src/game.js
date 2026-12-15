import { actGallery } from './act-encounters.js';
import { CFG } from './config.js';
import { ART_PALETTE } from './render/palette.js';
import { LEVELS } from './levels.js';
import { getRunNode, getRunProgress } from './run.js';
import { newRunSeed } from './upgrades.js';
import { clamp, css } from './math.js';
import { resetPortal } from './portal.js';
import { $ } from './ui.js';
import { runSelfTests } from './selftest.js';

export class Game{
  constructor({sim,input,audio,renderer,ui}){
    Object.assign(this,{sim,input,audio,renderer,ui});
    this.phase='menu';this.startMapOpen=false;this.acc=0;this.lastT=performance.now();this.online=null;
    input.isOnline=()=>!!this.online?.active;
    this.restartT=0;this.raf=null;this.endShown=false;this.fpsAcc=0;this.fpsN=0;this.fpsT=0;
    const params=new URLSearchParams(location.search);this.debug=params.has('debug');this.debugScenario=this.debug&&params.get('scenario')==='rammer'?'rammer':null;
    this.fixedSeed=this.debug&&/^\d{1,10}$/.test(params.get('seed')??'')?Number(params.get('seed'))>>>0:null;
    input.onBlur=()=>{if(this.online?.active)this.online.setForeground(false);else if(this.phase==='playing')this.pause()};
    input.onPadStart=()=>{if(this.phase==='playing')this.pause();else if(this.phase==='paused')this.resume();else if(this.phase==='help')ui.toggleHelp(false)};
    input.onPad=(i,on)=>{if(ui)ui.toast(on?`Геймпад ${i+1} подключён`:'Геймпад отключён',false,2)};
    ui.onHelp=show=>this.setHelp(show);
    ui.onAbility=(seat,stamp)=>this.abilityAction(seat,stamp);
    window.addEventListener('resize',()=>renderer&&renderer.resize());
    window.addEventListener('focus',()=>{if(this.online?.active)this.online.setForeground(!document.hidden)});
    document.addEventListener('visibilitychange',()=>{if(this.online?.active)this.online.setForeground(!document.hidden&&document.hasFocus())});
    this.bindButtons();this.loop=this.loop.bind(this);this.raf=requestAnimationFrame(this.loop);
  }
  bindButtons(){const {sim,audio,ui}=this;
    $('btnStart').onclick=()=>{audio.init();audio.resume();audio.play('ui');this.openStartMap()};
    $('btnResume').onclick=()=>{audio.play('ui');this.resume()};
    $('btnPause').onclick=()=>{audio.play('ui');if(this.phase==='help')ui.toggleHelp(false);if(this.phase==='playing')this.pause();else if(this.phase==='paused')this.resume()};
    $('btnPauseRestart').onclick=()=>{audio.play('ui');this.fullRestart()};
    $('btnAgain').onclick=()=>{audio.play('ui');this.fullRestart()};
    $('btnPauseMenu').onclick=()=>{audio.play('ui');this.toMenu()};
    $('btnEndMenu').onclick=()=>{audio.play('ui');this.toMenu()};
    $('btnSound').onclick=()=>this.toggleSound();
    $('btnPauseSound').onclick=()=>this.toggleSound();
    $('btnTests').onclick=()=>{audio.play('ui');showTests(runSelfTests())};
    $('btnArt').onclick=()=>this.openArt(0);$('artPrev').onclick=()=>this.shiftArt(-1);$('artNext').onclick=()=>this.shiftArt(1);$('artFx').onclick=()=>this.toggleArtFx();$('artMotion').onclick=()=>this.toggleArtMotion();$('artExit').onclick=()=>this.toMenu();
    $('btnTestsClose').onclick=()=>{audio.play('ui');$('selftest').classList.remove('show')};
    $('artCrew').onclick=()=>this.toggleArtView('crew');
    $('artCollector').onclick=()=>this.toggleArtView('collector');
  }
  toggleSound(){const {audio,ui}=this;
    audio.init();audio.setMuted(!audio.muted);
    $('icoSoundOn').style.display=audio.muted?'none':'block';
    $('icoSoundOff').style.display=audio.muted?'block':'none';
    $('btnSound').classList.toggle('muted',audio.muted);
    $('btnPauseSound').textContent='ЗВУК: '+(audio.muted?'ВЫКЛ':'ВКЛ');
    if(!audio.muted)audio.play('ui');
  }
  shiftArt(delta){
    const total=this.gallery?.length??LEVELS.length;
    this.openArt(((this.artIndex??0)+total+delta)%total);
  }
  openArt(room){const {sim,input,renderer,ui}=this;
    this.startMapOpen=false;this.expeditionUI?.reset();
    const keepMotion=this.phase==='art'&&!!this.artMotion;
    if(sim.actOne)this.gallery??=actGallery();
    this.artIndex=room;
    const slide=this.gallery?.[room];
    if(slide){
      sim.reset();sim.run.seed=slide.seed;sim.run.flags.crane=slide.crane;
      sim.loadNode(slide.id);
      // Stop on the first frame in which both pilots have disembarked.
      for(let tick=0;tick<600&&sim.operation?.phase==='arriving';tick++)sim.step(CFG.dt,[]);
      const b=sim.getLevel().actBattle;
      if(b>=3){sim.run.loadout.drive=['tracks','hover'];sim.run.loadout.shared=['sentry']}
      if(b>=6)sim.run.loadout.portal=['relay','capacitor'];
    }else{
      const operations=sim.operationsEnabled;sim.operationsEnabled=false;
      try{sim.reset();if(room!==0)sim.loadRoom(room,true);}finally{sim.operationsEnabled=operations;}
    }
    ui.reset();this.operationUI?.reset();sim.events.length=0;sim.projectiles.length=0;sim.spawnQueue.length=0;sim.enemies.length=0;
    const def=sim.getLevel(),poses=sim.getEncounter().waves.flat().filter((s,i,all)=>all.findIndex(other=>other.x===s.x&&other.z===s.z)===i).slice(0,4);
    for(const {x,z,type} of poses){const e=sim.addEnemy(type,x,z);e.dx=0;e.dz=1;e.cd=99;}
    for(const h of sim.heroes){h.dx=h.pdx=h.id?-.24:.24;h.dz=h.pdz=Math.sqrt(1-h.dx*h.dx);h.moveMag=0;h.stepPhase=0;}
    // Use real start/spawn positions: the art viewer covers every current layout.
    this.phase='art';this.artFx=false;this.artMotion=keepMotion;input.clear();input.active=true;renderer.builtVersion=-1;this.clearArtFx();renderer.setArtMotion(keepMotion);
    $('menu').classList.remove('show');$('pause').classList.remove('show');$('end').classList.remove('show');$('hud').style.display='none';$('banner').classList.remove('show');$('artBar').classList.add('show');$('artHint').classList.add('show');
    $('artTitle').textContent=slide?(room+1)+' / '+this.gallery.length+' · '+getRunNode(slide.id,sim.run).name+' · '+slide.name+(slide.crane?' · Кран поднят':''):`0${room+1} / ${def.name}`;$('artFx').textContent='ЭФФЕКТЫ: ВЫКЛ';$('artFx').setAttribute('aria-pressed','false');this.updateArtMotionButton();
  }
  clearArtFx(){const {sim,renderer}=this;
    renderer.artFx=this.artFx;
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
      if(renderer.artView!=='collector'){
        renderer.beam(h.x,h.z,p.x,p.z,ART_PALETTE.cyan);renderer.impact(h.x,h.z,ART_PALETTE.p1,.8,.8);
      }
    }
    $('artFx').textContent='ЭФФЕКТЫ: '+(this.artFx?'ВКЛ':'ВЫКЛ');$('artFx').setAttribute('aria-pressed',String(this.artFx));
  }
  updateArtMotionButton(){const b=$('artMotion');b.textContent='ДВИЖЕНИЕ: '+(this.artMotion?'ВКЛ':'ВЫКЛ');b.setAttribute('aria-pressed',String(!!this.artMotion));}
  toggleArtMotion(){
    if(this.phase!=='art')return;
    if(this.artFx)this.toggleArtFx();
    this.artMotion=!this.artMotion;this.renderer.setArtMotion(this.artMotion);this.updateArtMotionButton();
  }
  toggleArtView(view){
    this.setArtView(this.renderer.artView===view?'arena':view);
  }
  setArtView(view){
    if((this.renderer.artView??'arena')===view)return;
    this.renderer.artView=view;
    $('artCrew').setAttribute('aria-pressed',String(view==='crew'));
    $('artCollector').setAttribute('aria-pressed',String(view==='collector'));
  }
  hideArt(){ this.setArtView('arena');this.artMotion=false;this.renderer.setArtMotion(false); $('artBar').classList.remove('show');$('artHint').classList.remove('show'); }
  openStartMap(){
    if(this.phase!=='menu'||this.online?.active)return false;
    this.startMapOpen=true;
    if(this.sim.run?.act===1)this.sim.run.seed=this.fixedSeed??newRunSeed();
    this.input.clear();this.input.active=false;
    $('menu').classList.remove('show');$('hud').style.display='none';
    this.expeditionUI?.update({visible:true,intro:true,onlineSeat:null});
    return true;
  }
  closeStartMap(){
    if(!this.startMapOpen||this.online?.active)return false;
    this.startMapOpen=false;this.expeditionUI?.reset();this.input.clear();
    $('menu').classList.add('show');$('btnStart').focus?.();
    return true;
  }
  launchFromMap(){
    if(!this.startMapOpen||this.phase!=='menu'||this.online?.active)return false;
    this.start();return true;
  }
  start(){const {sim,input,audio,renderer,ui}=this;
    if(this.online?.active){this.online.restart();return;}
    const seed=this.startMapOpen&&sim.run?.act===1?sim.run.seed:this.fixedSeed??newRunSeed();
    this.startMapOpen=false;this.hideArt();renderer.builtVersion=-1;sim.seed=seed;sim.reset();
    if(this.debugScenario==='rammer'){
      const operations=sim.operationsEnabled;sim.operationsEnabled=false;
      try{if(sim.run.act)sim.reset();sim.loadRoom(2,true);}finally{sim.operationsEnabled=operations;}
      sim.waveIndex=sim.getEncounter().waves.length;sim.addEnemy('rammer',7.4,-2);sim.events.length=0;
    }
    renderer.resetEffects();ui.reset();this.expeditionUI?.reset();this.operationUI?.reset();input.clear();this.acc=0;this.restartT=0;this.endShown=false;
    ui.tutStep=0;ui.tutDone=sim.room!==0;this.phase='playing';input.active=true;
    $('menu').classList.remove('show');$('end').classList.remove('show');$('pause').classList.remove('show');
    $('hud').style.display='block';audio.resume();audio.room=LEVELS[sim.room].theme??0;
    const node=getRunNode(sim.run?.currentNodeId,sim.run);
    ui.banner(this.debugScenario?'ДИАГНОСТИКА / ТАРАН':'ЭКСПЕДИЦИЯ / СТОЯНКА 1',node?.name??LEVELS[sim.room].name,this.debugScenario?'Оцените работу аварийного излучателя':'Восстановите сборщик. Научитесь отвечать вместе.',1.8);
    sim.events.length=0;
    this.lastT=performance.now();
  }
  fullRestart(){if(this.online?.active){this.online.restart();return;}const {audio,ui}=this;audio.play('ui');this.start();ui.toast('Экспедиция начата заново',false,2)}
  toMenu(){if(this.online?.active){this.online.leave();return;}const {sim,input,audio,renderer,ui}=this;sim.reset();renderer.builtVersion=-1;renderer.resetEffects();ui.reset();this.expeditionUI?.reset();this.operationUI?.reset();this.hideArt();this.startMapOpen=false;this.phase='menu';input.active=false;input.clear();$('hud').style.display='none';$('pause').classList.remove('show');$('end').classList.remove('show');$('menu').classList.add('show');audio.resume()}
  cancelDeparture(){
    const previousPhase=this.sim.phase,previousVersion=this.sim.roomVersion,previousOperation=this.operationStamp();
    if(!this.sim.cancelDeparture())return;
    this.syncSimulationPhase(previousPhase,previousVersion,previousOperation);
    this.dispatch(this.sim.events.splice(0));
  }
  pause(){if(this.online?.active){this.online.pause();return;}const {input,audio}=this;if(this.phase!=='playing')return;this.cancelDeparture();this.phase='paused';input.clear();input.active=false;$('pause').classList.add('show');audio.suspend()}
  resume(){if(this.online?.active){this.online.resume();return;}const {input,audio}=this;if(this.phase!=='paused')return;this.phase='playing';input.clear();this.clearAbilityPresses();input.active=true;$('pause').classList.remove('show');this.acc=0;this.lastT=performance.now();audio.resume()}
  clearAbilityPresses(){for(const hero of this.sim.heroes)if(hero.ability)hero.ability.pressed=false;}
  setHelp(show){
    if(this.online?.active){this.online.help(show);return;}
    const {input,audio}=this;
    if(show&&this.phase==='playing'){
      this.cancelDeparture();this.phase='help';input.clear();input.active=false;this.restartT=0;audio.suspend();
    }else if(!show&&this.phase==='help'){
      this.phase='playing';input.clear();this.clearAbilityPresses();input.active=true;this.acc=0;this.lastT=performance.now();audio.resume();
    }
  }
  expeditionCommand(seat,command){
    if(this.phase!=='playing'||this.sim.phase!=='route')return;
    if(this.online?.active){this.online.expedition(command);return;}
    const previousPhase=this.sim.phase,previousVersion=this.sim.roomVersion;
    const result=this.sim.runCommand(seat,command);
    if(!result.ok){this.ui.toast(result.message||'Это действие сейчас недоступно.',true,2);return;}
    this.audio.play('ui');this.syncSimulationPhase(previousPhase,previousVersion);
    this.dispatch(this.sim.events.splice(0));
  }
  operationStamp(){const op=this.sim.operation;return op?{phase:op.phase,revision:op.revision}:null;}
  abilityAction(seat,stamp){
    const sim=this.sim,hero=sim.heroes[seat];
    if(this.phase!=='playing'||!sim.getControlPolicy().combat||!hero||hero.downed)return false;
    if((seat!==0&&seat!==1)||(this.online?.active&&seat!==this.online.client.seat))return false;
    if(stamp?.roomVersion!==sim.roomVersion||stamp.revision!==(sim.operation?.revision??0))return false;
    if(!hero.ability||hero.ability.charges<=0||hero.ability.activeT>0||hero.stun>0)return false;
    return this.input.queueAbilityAction(this.online?.active?0:seat);
  }
  operationAction(seat,kind,stamp){
    const sim=this.sim,op=sim.operation;
    if(this.phase!=='playing'||sim.phase!=='combat'||!op||stamp?.roomVersion!==sim.roomVersion||stamp.revision!==op.revision)return false;
    if((seat!==0&&seat!==1)||(this.online?.active&&seat!==this.online.client.seat))return false;
    const action=sim.getOperationAction(seat);
    if(kind==='interact'?!action.canInteract:kind==='support'?!action.canSupport:true)return false;
    return this.input.queueWorldAction(this.online?.active?0:seat,kind);
  }
  syncSimulationPhase(previousPhase,previousVersion,previousOperation=null){
    const sim=this.sim,op=sim.operation;
    const worldChanged=previousPhase!==sim.phase||previousVersion!==sim.roomVersion;
    const operationChanged=!!previousOperation&&(previousOperation.phase!==op?.phase||previousOperation.revision!==op?.revision);
    const changed=worldChanged||operationChanged;
    if(!changed)return false;
    const continuousCombat=!worldChanged&&previousOperation?.phase==='working'&&op?.phase==='boarding';
    if(continuousCombat)this.input.clearWorldActions();
    else{this.input.clear();if(!this.online?.active)this.clearAbilityPresses();this.renderer?.resetEffects?.();}
    this.restartT=0;
    if(this.sim.phase!=='combat'){
      this.ui.bannerT=0;this.ui.toastT=0;
      for(const id of ['banner','toast','contextGuide'])$(id)?.classList.remove('show');
    }
    return true;
  }
  // Presentation feedback never pauses or advances the authoritative world.
  // Recoil, impacts and camera shake retain their existing visual strengths.
  dispatch(events){const {sim,audio,renderer,ui}=this;
    for(const e of events){
      audio.play(e.t,e);
      switch(e.t){
        case 'abilityUse':renderer.abilityUse?.(e);break;
        case 'coreArmorHit':renderer.coreArmorHit?.(e);break;
        case 'portalOverheat':renderer.poof(e.x,e.z,.65,.82);renderer.burst(e.x,e.z,ART_PALETTE.rustHi,6,1.3,.24,.8,.8);ui.label(e.x,e.z,'Перегрев',css(ART_PALETTE.danger));break;
        case 'portalReady':break;
        case 'teamHit':{
          const card=$('card'+(e.hero+1));
          ui.label(e.x,e.z,'−'+Math.ceil(e.amount),css(ART_PALETTE.danger));
          card.classList.remove('hit');void card.offsetWidth;card.classList.add('hit');
          if(e.faction==='friendly')ui.friendlyFire(e.hero);break;
        }
        case 'heroRepaired':ui.label(e.x,e.z,'+'+e.hp,css(ART_PALETTE.acid));break;
        case 'catch':{
          const off=CFG.hero.deviceOff;
          renderer.beam(e.hx+e.hdx*off,e.hz+e.hdz*off,e.tx+e.tdx*off,e.tz+e.tdz*off,ART_PALETTE.cyan);
          renderer.impact(e.x,e.z,e.catcher?ART_PALETTE.p2:ART_PALETTE.p1,.58,.64,e);
          renderer.burst(e.x,e.z,ART_PALETTE.cyan,7,2.4,.18,.7,.64);break;
        }
        case 'relayOn':audio.play('ui');renderer.ring(e.x,e.z,e.hero?ART_PALETTE.p2:ART_PALETTE.p1,1.3);break;
        case 'stopOpened':audio.play('ui');renderer.burst(e.x,e.z,ART_PALETTE.gold,10,3,1,.48);break;
        case 'sentryLoad':audio.play('catch',e);renderer.ring(e.x,e.z,ART_PALETTE.cyan,1.3);break;
        case 'sentryFire':audio.play('release',e);renderer.burst(e.x,e.z,ART_PALETTE.gold,9,3,1,.48);break;
        case 'release':{
          const c=e.automatic?ART_PALETTE.danger:(e.hero?ART_PALETTE.p2:ART_PALETTE.p1);
          renderer.impact(e.x+e.dx*.65,e.z+e.dz*.65,c,.62,.64,e.automatic?null:e);
          renderer.burst(e.x+e.dx*.55,e.z+e.dz*.55,c,7,3.8,.18,.6,.64,e);break;
        }
        case 'projectileClash':renderer.impact(e.x,e.z,ART_PALETTE.cream,.48,.64);renderer.burst(e.x,e.z,ART_PALETTE.steel,6,2.1,.16,.5,.64);break;
        case 'catchAbsorbed':if(!e.offline)ui.absorbedFeedback(e.hero??e.catcher);renderer.impact(e.x,e.z,e.hero?ART_PALETTE.p2:ART_PALETTE.p1,.38,.64);break;
        case 'comboUp':ui.showCombo(e.mult);break;
        case 'failCatch':ui.failFeedback(e.hero,e.reason);break;
        case 'hitEnemy':renderer.impact(e.x,e.z,e.faction==='neutral'?ART_PALETTE.hazard:ART_PALETTE.gold,.66,.65);renderer.burst(e.x,e.z,e.faction==='neutral'?ART_PALETTE.hazard:ART_PALETTE.gold,10,3.5,.20,1,.65);break;
        case 'blockedShield':renderer.impact(e.x,e.z,ART_PALETTE.steel,.65,.65);renderer.burst(e.x,e.z,ART_PALETTE.gold,9,3.4,.22,1.1,.65);ui.label(e.x,e.z,'Блок',css(ART_PALETTE.steel));break;
        case 'explosion':{const c=e.faction==='friendly'?ART_PALETTE.gold:ART_PALETTE.danger;renderer.poof(e.x,e.z,2.3,.60);renderer.impact(e.x,e.z,c,1.65,.55);renderer.burst(e.x,e.z,ART_PALETTE.gold,20,5,.36,1.8,.5);renderer.scrap(e.x,e.z,8);renderer.ring(e.x,e.z,c,e.radius);renderer.flash(e.x,e.z,c,21);renderer.addShake(.40);break;}
        case 'enemyDie':renderer.poof(e.x,e.z,1.65,.55);renderer.scrap(e.x,e.z,18);renderer.impact(e.x,e.z,ART_PALETTE.gold,1.05,.65);renderer.addShake(.13);break;
        case 'heroStun':renderer.burst(e.x,e.z,ART_PALETTE.gold,9,3.8,.22,.85,.58,e);renderer.impact(e.x,e.z,ART_PALETTE.danger,.65,.64);renderer.addShake(.16);break;
        case 'coreHit':renderer.burst(e.x,e.z,ART_PALETTE.gold,13,3.5,.28,1.3,1.05);renderer.impact(e.x,e.z,ART_PALETTE.danger,.95,1.05);renderer.addShake(.32);$('coreWrap').classList.remove('hit');void $('coreWrap').offsetWidth;$('coreWrap').classList.add('hit');if(e.faction==='friendly')ui.friendlyFire('core');break;
        case 'enemyFire':renderer.impact(e.x+e.dx*.60,e.z+e.dz*.60,ART_PALETTE.danger,.50,.64);break;
        case 'enemySpawn':renderer.poof(e.x,e.z,.9,.28);break;
        case 'emitterActive':ui.toast('Фиолетовый снаряд тоже можно поймать.',false,3,{title:'АВАРИЙНЫЙ ИЗЛУЧАТЕЛЬ',priority:2});break;
        case 'emitterFire':renderer.impact(e.x+e.dx*.68,e.z+e.dz*.68,ART_PALETTE.hazard,.55,.64);break;
        case 'fizzle':renderer.burst(e.x,e.z,e.faction==='neutral'?ART_PALETTE.hazard:e.faction==='hostile'?ART_PALETTE.danger:ART_PALETTE.steel,4,1.6,.15,.6,.60);break;
        case 'wallBreak':renderer.poof(e.x,e.z,1.9,.65);renderer.scrap(e.x,e.z,20);renderer.addShake(.38);break;
        case 'barrelPush':renderer.burst(e.x,e.z,ART_PALETTE.rust,4,1.3,.20,.4,.15);break;
        case 'barrelHit':renderer.impact(e.x,e.z,ART_PALETTE.gold,.75,.50);renderer.addShake(.17);break;
        case 'rammerCrash':renderer.addShake(.32);renderer.poof(e.x,e.z,1.1,.35);renderer.burst(e.x,e.z,ART_PALETTE.gold,10,3.2,.26,1,.35);break;
        case 'waveStart':if(e.wave>1)ui.toast(`Волна ${e.wave} из ${e.total}`,false,2.2,{title:'НОВЫЕ КОНТАКТЫ'});break;
        case 'operationStart':audio.play('ui');break;
        case 'objectiveHit':renderer.impact(e.x,e.z,ART_PALETTE.gold,.48,.48);if(e.remainingHits===0){renderer.scrap(e.x,e.z,5);renderer.poof(e.x,e.z,.5,.28);}break;
        case 'objectiveBlocked':renderer.impact(e.x,e.z,ART_PALETTE.steel,.3,.42);break;
        case 'objectiveComplete':if(e.kind==='clamps')ui.toast('Крепления сняты.',false,2.4,{title:'ГРУЗ ОСВОБОЖДЁН'});break;
        case 'cargoReady':audio.play('ui');break;
        case 'shieldOn':audio.play('ui');break;
        case 'shieldHit':renderer.impact(e.x,e.z,ART_PALETTE.cyan,.42,.64);renderer.burst(e.x,e.z,ART_PALETTE.cyan,4,1.8,.14,.45,.64);break;
        case 'encounterComplete':audio.play('roomCleared');break;
        case 'departure':audio.play('ui');break;
        case 'roomStart':{
          const progress=getRunProgress(sim.run);audio.room=LEVELS[sim.room].theme??0;
          ui.banner(`СТОЯНКА ${Math.min(progress.completed+1,progress.total)} / ${progress.total}`,e.name,e.sub,2.5);
          if(['power_yard','power_foundry','crossing','sort'].includes(e.nodeId))ui.toast('Теперь ваш выстрел может задеть напарника и сборщик.',false,3.5,{title:'ЗА ПРЕДЕЛАМИ МЕСТА КРУШЕНИЯ'});
          if(e.nodeId==='nav_wreck'||e.nodeId==='nav')ui.toast('Толкните контейнер и поймайте его на ходу.',false,3.5,{title:'ТЯЖЁЛЫЙ БОЕПРИПАС'});
          break;
        }
        case 'victory':renderer.scrap(e.x,e.z,40);renderer.ring(e.x,e.z,ART_PALETTE.acid,4);renderer.poof(e.x,e.z,3,1.5);break;
        case 'defeat':renderer.burst(e.x,e.z,ART_PALETTE.danger,36,6,1,4);renderer.poof(e.x,e.z,3.4,1.5);renderer.addShake(1);break;
      }
    }
  }
  showEnd(win){const {sim,input}=this;
    this.endShown=true;this.phase=win?'victory':'defeat';input.active=false;input.clear();
    const s=sim.stats,progress=getRunProgress(sim.run),report=$('end'),crewLost=sim.defeatReason==='team';
    report.dataset.outcome=win?'win':crewLost?'team':'core';
    $('endKicker').textContent=getRunNode(sim.run?.currentNodeId,sim.run)?.name??LEVELS[sim.room].name;
    $('endTitle').textContent=win?'Курс домой':crewLost?'Оба робота отключены':'Сборщик потерян';
    $('endSub').textContent=win?(sim.run?.act===1?(sim.run.flags.delivered?'«Письмо доставлено». Внизу один за другим гаснут огни пустой смены.':'«Принято. Двое». Диспетчер в последний раз называет ваши имена.'):'Атлас и Вектор на борту. Огни свалки гаснут далеко внизу.'):crewLost?
      'Встаньте в круг у напарника на 2 секунды, пока ваш робот ещё на ходу.':
      'Направьте прицел в сторону угрозы и включите общий щит. Он прикроет сборщик на 8 секунд.';
    const rank=$('endRank'),hpF=sim.core.hp/sim.core.max;
    rank.hidden=!win;
    rank.textContent=win?(hpF>.85&&sim.team.hp/sim.team.max>.85&&s.time<(sim.run?.act===1?660:330)?'S':hpF>.6?'A':hpF>.3?'B':'C'):'';
    rank.setAttribute('aria-label',win?'Ранг '+rank.textContent:'');
    $('endStops').textContent=progress.completed+' / '+progress.total;
    $('endDuration').textContent=Math.floor(s.time/60)+':'+Math.floor(s.time%60).toString().padStart(2,'0');
    $('endCatches').textContent=s.catches;
    $('endRepairs').textContent=s.repairs;
    $('endMore').open=false;
    $('endRedirects').textContent=s.redirects;
    $('endKills').textContent=s.kills;
    $('endParts').textContent=progress.parts+' / '+progress.partsTotal;
    $('endCore').textContent=Math.ceil(sim.core.hp);
    $('endScrap').textContent=sim.run?.scrap??0;
    report.classList.add('show');
    ($('btnAgain').disabled?$('btnEndMenu'):$('btnAgain')).focus?.({preventScroll:true});
  }
  loop(now){const {sim,input,audio,renderer,ui}=this;
    this.raf=requestAnimationFrame(this.loop);
    let rdt=Math.min(CFG.maxFrameDt,(now-this.lastT)/1000);this.lastT=now;
    if(this.debug){this.fpsAcc+=rdt;this.fpsN++;this.fpsT+=rdt;
      if(this.fpsT>.5){$('fps').style.display='block';$('fps').textContent=`FPS ${Math.round(this.fpsN/this.fpsAcc)} · draw ${renderer?renderer.renderer.info.render.calls:0} · proj ${sim.projectiles.length}`;this.fpsAcc=0;this.fpsN=0;this.fpsT=0}}
    if(input.consume('KeyM'))this.toggleSound();
    if((this.phase==='playing'&&sim.phase==='combat'||this.phase==='help')&&input.consume('Slash'))ui.toggleHelp();
    if(this.phase==='help'&&(input.consume('Escape')||input.consume('KeyP')))ui.toggleHelp(false);
    if(this.phase==='playing'||this.phase==='paused'){if(input.consume('Escape')||input.consume('KeyP')){if(this.phase==='playing')this.pause();else this.resume()}}
    if(this.phase==='art'){
      if(input.consume('Escape'))this.toMenu();
      else if(input.consume('ArrowLeft'))this.shiftArt(-1);
      else if(input.consume('ArrowRight'))this.shiftArt(1);
      else if(input.consume('KeyF'))this.toggleArtFx();
      else if(input.consume('KeyH'))this.toggleArtMotion();
      else if(input.consume('KeyC'))this.toggleArtView('crew');
      else if(input.consume('KeyV'))this.toggleArtView('collector');
    }
    if(!this.online?.active&&this.phase==='playing')input.active=Object.values(sim.getControlPolicy()).some(Boolean);
    const pads=this.online?.active&&this.online.foreground===false?[]:input.pollGamepads();
    if(this.phase==='playing'){
      if(sim.phase==='route'){
        this.expeditionUI?.poll?.(input,pads);
        if(input.consume('Digit1'))this.expeditionUI?.handleReady(this.online?.active?this.online.client.seat:0);
        if(!this.online?.active&&input.consume('Digit2'))this.expeditionUI?.handleReady(1);
      }
      if(input.keys.has('KeyR')){this.restartT+=rdt;if(this.restartT>=CFG.restartHold){this.restartT=0;this.fullRestart()}}else this.restartT=0;
      if(this.online?.active){this.acc=0;}
      else{this.acc+=rdt;let steps=0;
        while(this.acc>=CFG.dt&&steps<CFG.maxCatchup){
          const previousPhase=sim.phase,previousVersion=sim.roomVersion,previousOperation=this.operationStamp();
          const policy=sim.getControlPolicy();
          sim.step(CFG.dt,Object.values(policy).some(Boolean)?input.commands(pads):[]);
          const boundary=this.syncSimulationPhase(previousPhase,previousVersion,previousOperation);
          this.dispatch(sim.events);sim.events.length=0;this.acc-=CFG.dt;steps++;
          if(boundary){this.acc=0;break;}
        }
        if(steps>=CFG.maxCatchup)this.acc=0}
      if((sim.phase==='victory'||sim.phase==='defeat')&&sim.endDelay<=0&&!this.endShown)this.showEnd(sim.phase==='victory');
    }
    input.endFrame();audio.update();
    const frozen=this.phase==='paused'||this.phase==='help';
    if(renderer&&!(sim.run?.act===1&&['route','travel'].includes(sim.phase)&&this.phase!=='menu')){const a=this.phase==='playing'?(this.online?.active?this.online.alpha(now):clamp(this.acc/CFG.dt,0,1)):1;renderer.sync(a,frozen?0:rdt,this.phase)}
    if(ui&&this.phase!=='menu'&&this.phase!=='art')ui.update(frozen?0:rdt,this.restartT,this.phase==='playing');
    this.expeditionUI?.update({visible:this.phase==='playing'||(this.phase==='menu'&&this.startMapOpen&&!this.online?.active),intro:this.phase==='menu'&&this.startMapOpen&&!this.online?.active,onlineSeat:this.online?.active?this.online.client.seat:null});
    this.operationUI?.update({visible:this.phase==='playing',onlineSeat:this.online?.active?this.online.client.seat:null});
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
