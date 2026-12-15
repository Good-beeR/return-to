export class AudioEngine{
  constructor(){this.ctx=null;this.muted=false;this.musicT=0;this.musicStep=0;this.room=0}
  init(){
    if(this.ctx)return;
    const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
    this.ctx=new AC();
    this.master=this.ctx.createGain();this.master.gain.value=.8;
    this.comp=this.ctx.createDynamicsCompressor();this.comp.threshold.value=-18;this.comp.ratio.value=6;
    this.master.connect(this.comp);this.comp.connect(this.ctx.destination);
    this.sfxGain=this.ctx.createGain();this.sfxGain.gain.value=.9;this.sfxGain.connect(this.master);
    this.musGain=this.ctx.createGain();this.musGain.gain.value=.14;this.musGain.connect(this.master);
    const nb=this.ctx.createBuffer(1,this.ctx.sampleRate,this.ctx.sampleRate);
    const d=nb.getChannelData(0);for(let i=0;i<d.length;i++)d[i]=Math.random()*2-1;
    this.noiseBuf=nb;
    // ветер смога
    const wind=this.ctx.createBufferSource();wind.buffer=nb;wind.loop=true;
    const wf=this.ctx.createBiquadFilter();wf.type='lowpass';wf.frequency.value=380;
    const wg=this.ctx.createGain();wg.gain.value=.05;
    const lfo=this.ctx.createOscillator();lfo.frequency.value=.07;
    const lg=this.ctx.createGain();lg.gain.value=160;
    lfo.connect(lg);lg.connect(wf.frequency);lfo.start();
    wind.connect(wf);wf.connect(wg);wg.connect(this.musGain);wind.start();
    const hum=this.ctx.createOscillator(),hg=this.ctx.createGain();
    hum.type='sine';hum.frequency.value=49;hg.gain.value=.04;hum.connect(hg);hg.connect(this.musGain);hum.start();
    this.musicT=this.ctx.currentTime+.1;
  }
  setMuted(m){this.muted=m;if(this.master)this.master.gain.setTargetAtTime(m?0:.8,this.ctx.currentTime,.03)}
  suspend(){if(this.ctx&&this.ctx.state==='running')this.ctx.suspend()}
  resume(){if(this.ctx&&this.ctx.state==='suspended')this.ctx.resume();if(this.ctx)this.musicT=Math.max(this.musicT,this.ctx.currentTime+.1)}
  tone(f,dur,type='sine',vol=.2,slide=0,delay=0){
    if(!this.ctx||this.muted)return;
    const t=this.ctx.currentTime+delay,o=this.ctx.createOscillator(),g=this.ctx.createGain();
    o.type=type;o.frequency.setValueAtTime(f,t);
    if(slide)o.frequency.exponentialRampToValueAtTime(Math.max(20,f+slide),t+dur);
    g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(vol,t+.008);g.gain.exponentialRampToValueAtTime(.0001,t+dur);
    o.connect(g);g.connect(this.sfxGain);o.start(t);o.stop(t+dur+.05);
  }
  noise(dur,freq,vol=.25,type='lowpass',delay=0){
    if(!this.ctx||this.muted)return;
    const t=this.ctx.currentTime+delay,src=this.ctx.createBufferSource();src.buffer=this.noiseBuf;src.loop=true;
    const f=this.ctx.createBiquadFilter();f.type=type;f.frequency.value=freq;
    const g=this.ctx.createGain();g.gain.setValueAtTime(vol,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);
    src.connect(f);f.connect(g);g.connect(this.sfxGain);src.start(t);src.stop(t+dur+.05);
  }
  play(n,o={}){
    if(!this.ctx||this.muted)return;
    switch(n){
      case 'abilityUse':
        if(o.ability==='phase_brake'){this.tone(330,.22,'sine',.10,-170);this.noise(.16,820,.07,'bandpass');}
        else{this.noise(.19,1100,.11,'bandpass');this.tone(100,.16,'triangle',.08,80);}
        break;
      case 'coreArmorHit':this.noise(.09,1800,.13,'bandpass');this.tone(430,.10,'triangle',.08,-170);break;
      case 'deviceOn':this.tone(155,.11,'triangle',.13,90);this.noise(.06,1700,.07,'bandpass');break;
      case 'portalOverheat':this.tone(240,.24,'triangle',.13,-150);this.noise(.26,1800,.13,'lowpass');break;
      case 'portalReady':this.tone(410,.07,'sine',.055,-20);break;
      case 'teamHit':this.tone(105,.14,'sine',.18,-50);break;
      case 'heroDown':this.tone(245,.32,'triangle',.17,-188);this.noise(.17,620,.13,'lowpass');break;
      case 'heroRepaired':this.tone(305,.10,'triangle',.16,80);this.tone(610,.18,'sine',.13,75,.09);break;
      case 'catch':this.tone(110,.15,'sine',.25,85);this.noise(.13,950,.20,'bandpass');this.tone(360,.085,'triangle',.08,-100,.035);break;
      case 'receive':this.tone(460,.09,'sine',.06,110);break;
      case 'release':this.tone(95,.15,'sine',.34,-55);this.noise(.10,1350,.23,'bandpass');this.tone(245,.075,'triangle',.09,-150);break;
      case 'chargeWarning':this.tone(560,.085,'sine',.075,20);this.tone(680,.10,'sine',.065,0,.13);break;
      case 'projectileClash':this.noise(.10,2350,.13,'bandpass');this.tone(740,.075,'triangle',.055,-290);break;
      case 'catchAbsorbed':this.tone(245,.09,'sine',.09,-65);this.noise(.055,1250,.055,'bandpass');break;
      case 'comboUp':case 'combo':{const l=o.level||1;this.tone(500+l*150,.12,'triangle',.2,130);this.tone(750+l*150,.15,'sine',.12,170,.05);this.noise(.04,4000,.06,'highpass');break}
      case 'failCatch':case 'fail':this.tone(180,.12,'square',.11,-60);break;
      case 'hitEnemy':this.noise(.085,1600,.24,'bandpass');this.tone(125,.10,'triangle',.20,-70);break;
      case 'blockedShield':this.noise(.11,3100,.23,'bandpass');this.tone(690,.09,'triangle',.075,-250);break;
      case 'explosion':this.noise(.42,340,.45);this.tone(95,.30,'sine',.42,-68);this.noise(.16,1900,.18,'bandpass');break;
      case 'heroStun':this.noise(.13,900,.23,'bandpass');this.tone(105,.18,'triangle',.19,-65);break;
      case 'coreHit':this.tone(128,.23,'triangle',.23,-75);this.noise(.14,1100,.22,'bandpass');break;
      case 'enemyDie':this.noise(.27,700,.27);this.tone(105,.20,'triangle',.24,-65);this.noise(.12,2500,.11,'bandpass',.035);break;
      case 'enemyFire':this.tone(185,.095,'triangle',.12,-80);this.noise(.07,1400,.10,'bandpass');break;
      case 'emitterFire':this.tone(290,.11,'sine',.10,45);this.noise(.08,1800,.065,'bandpass');break;
      case 'fizzle':this.noise(.06,2600,.06,'highpass');break;
      case 'enemySpawn':case 'spawn':this.tone(90,.3,'sawtooth',.09,40);this.noise(.2,300,.08);break;
      case 'rammerTelegraph':this.tone(160,.25,'sawtooth',.11,60);break;
      case 'rammerCharge':this.noise(.2,700,.15);this.tone(120,.2,'square',.09,80);break;
      case 'rammerCrash':this.noise(.18,500,.28);this.tone(100,.18,'sine',.24,-40);break;
      case 'barrelPush':this.tone(110,.12,'sine',.15,-30);this.noise(.08,600,.1);break;
      case 'barrelHit':this.noise(.1,800,.22);this.tone(180,.12,'triangle',.18,-60);break;
      case 'wallBreak':this.noise(.3,900,.3);this.tone(220,.2,'triangle',.15,-120);this.noise(.2,3800,.1,'highpass',.05);break;
      case 'shieldOpen':this.tone(500,.14,'triangle',.09,220);break;
      case 'roomCleared':this.tone(146,.45,'sine',.10);this.tone(220,.40,'triangle',.06,0,.12);break;
      case 'victory':this.tone(110,.8,'sine',.15);this.tone(165,.72,'triangle',.075,0,.12);this.tone(220,.65,'sine',.075,0,.24);break;
      case 'defeat':this.tone(110,.75,'sine',.16,-70);this.noise(.3,340,.12);break;
      case 'ui':this.noise(.04,1600,.045,'bandpass');this.tone(300,.045,'sine',.045,-30);break;
      case 'waveStart':this.tone(90,.24,'triangle',.11,-25);break;
    }
  }
  update(){
    if(!this.ctx||this.muted||this.ctx.state!=='running')return;
    const stepDur=60/76,base=[55,49,58.27][this.room]||55;
    if(this.musicT<this.ctx.currentTime-.1)this.musicT=this.ctx.currentTime+.05;
    while(this.musicT<this.ctx.currentTime+.20){
      const st=this.musicStep%8,t=this.musicT;
      if(st===0||st===4){const o=this.ctx.createOscillator(),g=this.ctx.createGain();o.type='sine';o.frequency.value=base*(st===4?1.5:1);g.gain.setValueAtTime(.0001,t);g.gain.exponentialRampToValueAtTime(.075,t+.19);g.gain.exponentialRampToValueAtTime(.0001,t+stepDur*2.7);o.connect(g);g.connect(this.musGain);o.start(t);o.stop(t+stepDur*2.8);}
      this.musicT+=stepDur;this.musicStep++;
    }
  }
}
