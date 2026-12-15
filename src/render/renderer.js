import { CFG } from '../config.js';
import { ART_PALETTE } from './palette.js';
import { LEVELS } from '../levels.js';
import { TAU, css, clamp, len, norm, segAABB, segCircle, mulberry32 } from '../math.js';
import { hazardLane } from '../hazard.js';
import { buildHero,catchSector,buildEnemy,buildCore,buildEmitter,buildBarrel } from './models.js';
import { createCharacterArt, poseDisabledHero, resetHeroCharacterMotion, updateHeroCharacterArt, updateEnemyCharacterArt } from './character-art.js';
import { operationHudInsets } from '../operation-presentation.js';
import { updateCaptureField, updateTrajectorySignal, updateRepairSignal, exchangeInk } from './signals.js';
import { damp, resetHoverMotion, sampleHoverVelocity, updateHoverMotion, sampleArtGlide } from './motion.js';
import { applyHoverDrive } from './hover.js';
import { buildOrbProjectileVisual, updateOrbProjectileVisual } from './projectile-art.js';
import { sampleEntityPose, sampleOperationTransport } from '../presentation.js';
import { updateCollector, updateOperationMarkers } from './collector.js';
import { floorTexture,crateKit,machineKit,barrierKit,borderKit,tank,envBox,batchStatic,rebuildRoom } from './arena.js';
export class Renderer{
  constructor(container,sim,three){
    this.THREE=three;const THREE=three;
    this.sim=sim;this.container=container;this.builtVersion=-1;
    this.renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.75));
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.06;
    this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);
    this.scene=new THREE.Scene();
    this.scene.background=new THREE.Color(ART_PALETTE.sky);
    this.scene.fog=new THREE.Fog(ART_PALETTE.fog,32,63);
    this.camera=new THREE.OrthographicCamera(-10,10,10,-10,.1,100);
    this.camElev=55*Math.PI/180;this.camDist=32;this.camTarget=new THREE.Vector3();this.camTargetZ=0;
    this.menuCamera=new THREE.OrthographicCamera(-10,10,10,-10,.1,100);
    this.shake=0;this.time=0;this.dustT=0;this.motionRoomVersion=-1;this.artMotion=false;this.artMotionStart=0;
    this.artView='arena';this.artFx=false;
    this.geoCache=new Map();this.matCache=new Map();this.boil=[];this.roomDisposables=[];
    this.initShared();this.initLights();this.initPools();this.initAmbient();
    this.roomGroup=null;
    this.heroMeshes=[this.buildHero(0),this.buildHero(1)];
    this.heroMeshes.forEach(m=>this.scene.add(m.root));
    this.enemyPools={};
    for(const t of ['shooter','shield','bomber','rammer']){this.enemyPools[t]=[];for(let i=0;i<4;i++){const m=this.buildEnemy(t);m.root.visible=false;this.scene.add(m.root);this.enemyPools[t].push(m)}}
    this.coreMesh=this.buildCore();this.scene.add(this.coreMesh.root);
    this.emitterMesh=this.buildEmitter();this.scene.add(this.emitterMesh.root);
    this.barrelMesh=this.buildBarrel();this.scene.add(this.barrelMesh.root);
    this.spawnRings=[];
    this.ensureSpawnRings(8);
    this.resize();
  }
  ensureSpawnRings(count){
    const THREE=this.THREE;
    while(this.spawnRings.length<count){
      const ring=new THREE.Mesh(this.geo('spawnPlane',()=>new THREE.RingGeometry(.46,.5,40).rotateX(-Math.PI/2)),new THREE.MeshBasicMaterial({color:ART_PALETTE.danger,transparent:true,opacity:.8,depthWrite:false,toneMapped:false,side:THREE.DoubleSide}));
      ring.scale.setScalar(1.6);ring.visible=false;ring.position.y=.1;this.scene.add(ring);this.spawnRings.push(ring);
    }
  }
  enemyVisual(type,index){
    const pool=this.enemyPools[type];
    if(!pool)throw new Error('Unknown enemy visual: '+type);
    while(pool.length<=index){const model=this.buildEnemy(type);model.root.visible=false;this.scene.add(model.root);pool.push(model);}
    return pool[index];
  }
  geo(k,m){if(!this.geoCache.has(k))this.geoCache.set(k,m());return this.geoCache.get(k)}
  roomGeo(m){const g=m();this.roomDisposables.push(g);return g}
  toon(c,o={}){const k=c+'|'+JSON.stringify(o);if(!this.matCache.has(k))this.matCache.set(k,createCharacterArt(this,this.THREE).toon({color:c,vc:false,rim:.085,rimColor:ART_PALETTE.cream,...o}));return this.matCache.get(k)}
  ink(m,s=1.035,boil=false){const art=createCharacterArt(this,this.THREE),o=art.outline(m.geometry,clamp(.65+(s-1)*25,.8,1.3));m.add(o);return o}
  canvasTex(w,h,d){const THREE=this.THREE;const c=document.createElement('canvas');c.width=w;c.height=h;d(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t}
  initShared(){const THREE=this.THREE;
    const data=new Uint8Array(128*4),smooth=x=>{x=clamp(x,0,1);return x*x*(3-2*x);};
    for(let i=0;i<128;i++){const x=i/127*2-1,v=.37+.31*smooth((x+.10)/.12)+.32*smooth((x-.43)/.16);data.set([v*255,v*255,v*255,255],i*4);}
    this.gradient=new THREE.DataTexture(data,128,1,THREE.RGBAFormat);
    this.gradient.minFilter=this.gradient.magFilter=THREE.LinearFilter;this.gradient.needsUpdate=true;
    this.outlineMat=new THREE.MeshBasicMaterial({color:ART_PALETTE.ink,side:THREE.BackSide});
    this.blobGeo=this.geo('blob',()=>new THREE.CircleGeometry(.5,24).rotateX(-Math.PI/2));
    const shadowTex=this.canvasTex(128,128,g=>{const gr=g.createRadialGradient(64,64,5,64,64,63);gr.addColorStop(0,'rgba(255,255,255,.9)');gr.addColorStop(.60,'rgba(255,255,255,.62)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,128,128)});
    this.blobMat=new THREE.MeshBasicMaterial({map:shadowTex,color:0x17111f,transparent:true,opacity:.60,depthWrite:false});
    this.glowTex=this.canvasTex(128,128,g=>{const gr=g.createRadialGradient(64,64,2,64,64,64);gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.35,'rgba(255,255,255,.5)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,128,128)});
    // Keep ordinary debris soft. Ink marks are reserved for the exchange.
    this.poofTex=this.canvasTex(128,128,g=>{for(const [x,y,r,a] of [[48,76,43,.23],[73,54,46,.31],[83,83,31,.20],[36,42,27,.16]]){const gr=g.createRadialGradient(x,y,0,x,y,r);gr.addColorStop(0,`rgba(170,178,171,${a})`);gr.addColorStop(.55,`rgba(140,151,145,${a*.75})`);gr.addColorStop(1,'rgba(100,111,108,0)');g.fillStyle=gr;g.fillRect(0,0,128,128);}});
    this.swirlTex=this.canvasTex(256,256,g=>{g.translate(128,128);g.strokeStyle='#fff';g.lineWidth=9;g.beginPath();g.arc(0,0,104,0,TAU);g.stroke();g.lineWidth=5;g.setLineDash([18,12]);g.beginPath();g.arc(0,0,80,0,TAU);g.stroke();g.setLineDash([]);g.lineWidth=4;for(let i=0;i<3;i++){g.beginPath();for(let a=0;a<TAU*1.2;a+=.15){const r=18+a*10+i*4,x=Math.cos(a+i*2.1)*r,y=Math.sin(a+i*2.1)*r;a===0?g.moveTo(x,y):g.lineTo(x,y);if(r>70)break}g.stroke()}for(let i=0;i<12;i++){const a=i/12*TAU;g.beginPath();g.moveTo(Math.cos(a)*92,Math.sin(a)*92);g.lineTo(Math.cos(a)*100,Math.sin(a)*100);g.stroke()}});
    this.arcTex=this.canvasTex(32,64,g=>{g.fillStyle='#8bbab6';g.fillRect(0,0,32,64);g.fillStyle='#fff3dc';for(let y=0;y<64;y+=16)g.fillRect(6,y,20,8)});
    this.arcTex.wrapS=this.arcTex.wrapT=THREE.RepeatWrapping;
    this.tagTex=this.canvasTex(128,128,g=>{g.strokeStyle='rgba(168,232,42,.85)';g.lineWidth=8;g.lineCap='round';g.beginPath();g.moveTo(20,90);g.quadraticCurveTo(50,20,80,70);g.quadraticCurveTo(100,100,112,40);g.stroke();g.font='900 44px "Russo One",sans-serif';g.fillStyle='rgba(255,61,138,.8)';g.fillText('7',86,110)});
    this.hazardTex=this.canvasTex(128,32,g=>{g.fillStyle='#d7ad6c';g.fillRect(0,0,128,32);g.fillStyle='#263a42';for(let x=-32;x<160;x+=32){g.beginPath();g.moveTo(x,32);g.lineTo(x+16,0);g.lineTo(x+32,0);g.lineTo(x+16,32);g.closePath();g.fill()}});
    this.hazardTex.wrapS=THREE.RepeatWrapping;
    this.signTexCache={};
    this.hazardMat=new THREE.MeshToonMaterial({map:this.hazardTex,gradientMap:this.gradient});
    this.hazardFlat=new THREE.MeshBasicMaterial({map:this.hazardTex,side:THREE.DoubleSide,toneMapped:false});
    this.trailTex=this.canvasTex(64,128,g=>{const grad=g.createLinearGradient(0,0,0,128);grad.addColorStop(0,'rgba(255,255,255,0)');grad.addColorStop(1,'rgba(255,255,255,.85)');g.fillStyle=grad;g.beginPath();g.moveTo(32,0);g.lineTo(4,128);g.lineTo(60,128);g.closePath();g.fill()});
  }
  signTex(text,color){
    const k=text+css(color);
    if(this.signTexCache[k])return this.signTexCache[k];
    const t=this.canvasTex(256,96,g=>{
      g.fillStyle='#1b1712';g.fillRect(0,0,256,96);
      g.strokeStyle='#7e3f1a';g.lineWidth=6;g.strokeRect(4,4,248,88);
      g.font='900 40px "Russo One",sans-serif';g.textAlign='center';g.textBaseline='middle';
      g.shadowColor=css(color);g.shadowBlur=18;g.fillStyle=css(color);
      g.fillText(text,128,50);g.fillText(text,128,50);
      g.shadowBlur=0;g.fillStyle='rgba(20,16,12,.5)';
      g.fillRect(30,44,40,6); // битая секция
    });
    this.signTexCache[k]=t;return t;
  }
  glowSprite(c,s){const THREE=this.THREE;const m=new THREE.SpriteMaterial({map:this.glowTex,color:c,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,opacity:.55,toneMapped:false});const sp=new THREE.Sprite(m);sp.scale.setScalar(s);return sp}
  blob(r){const THREE=this.THREE;const m=new THREE.Mesh(this.blobGeo,this.blobMat);m.scale.setScalar(r*2.5);m.position.y=.018;return m}
  arcRing(i,o,c){const THREE=this.THREE;
    const g=this.geo(`arc${i}_${o}`,()=>new THREE.RingGeometry(i,o,48).rotateX(-Math.PI/2));
    const m=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.DoubleSide,
      uniforms:{uFill:{value:1},uColor:{value:new THREE.Color(c)},uAlpha:{value:.9}},
      vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
      fragmentShader:`varying vec2 vUv;uniform float uFill;uniform vec3 uColor;uniform float uAlpha;
        void main(){vec2 p=vUv*2.-1.;float a=atan(p.x,p.y);float f=a<0.?(a+6.2831853)/6.2831853:a/6.2831853;
        if(f>uFill)discard;gl_FragColor=vec4(uColor,uAlpha);
        #include <colorspace_fragment>
      }`});
    return new THREE.Mesh(g,m);
  }
  initLights(){const THREE=this.THREE;
    this.scene.add(new THREE.HemisphereLight(0xc9c0e8,0x3a2620,1.25));
    const key=new THREE.DirectionalLight(0xffdcb4,2.15);key.position.set(-7,17,8);key.castShadow=true;
    key.shadow.mapSize.set(2048,2048);key.shadow.camera.left=-20;key.shadow.camera.right=20;key.shadow.camera.top=17;key.shadow.camera.bottom=-17;
    key.shadow.camera.near=1;key.shadow.camera.far=45;key.shadow.bias=-.0002;key.shadow.normalBias=.025;this.scene.add(key);
    const rim=new THREE.DirectionalLight(0x7daaff,.72);rim.position.set(6,7,-12);this.scene.add(rim);
    this.coreLight=new THREE.PointLight(ART_PALETTE.amber,1.8,5,2);this.scene.add(this.coreLight);
    this.flashLights=[];for(let i=0;i<3;i++){const l=new THREE.PointLight(0xffffff,0,6,2);this.scene.add(l);this.flashLights.push({l,t:0,peak:0})}
  }
  flash(x,z,c,i=26){let b=this.flashLights[0];for(const f of this.flashLights)if(f.t<b.t)b=f;b.t=1;b.peak=i*.38;b.l.color.set(c);b.l.intensity=b.peak;b.l.position.set(x,1.4,z)}
  initPools(){const THREE=this.THREE;
    const N=this.pN=400;
    this.pPos=new Float32Array(N*3);this.pCol=new Float32Array(N*3);this.pVel=new Float32Array(N*3);
    this.pLife=new Float32Array(N);this.pMax=new Float32Array(N);this.pBase=new Float32Array(N*3);this.pHead=0;
    for(let i=0;i<N;i++)this.pPos[i*3+1]=-999;
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(this.pPos,3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color',new THREE.BufferAttribute(this.pCol,3).setUsage(THREE.DynamicDrawUsage));
    this.points=new THREE.Points(g,new THREE.PointsMaterial({size:.085,map:this.glowTex,vertexColors:true,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,sizeAttenuation:true,opacity:.66,toneMapped:false}));
    this.points.frustumCulled=false;this.scene.add(this.points);
    this.sparkPos=new Float32Array(N*6);this.sparkCol=new Float32Array(N*6);
    const sg=new THREE.BufferGeometry();sg.setAttribute('position',new THREE.BufferAttribute(this.sparkPos,3).setUsage(THREE.DynamicDrawUsage));sg.setAttribute('color',new THREE.BufferAttribute(this.sparkCol,3).setUsage(THREE.DynamicDrawUsage));
    this.sparkLines=new THREE.LineSegments(sg,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.78,depthWrite:false,toneMapped:false}));this.sparkLines.frustumCulled=false;this.scene.add(this.sparkLines);
    this.exchange=exchangeInk(this,THREE);
    this.beams=[];
    for(let i=0;i<5;i++){
      const m=new THREE.Mesh(this.geo('beam',()=>new THREE.CylinderGeometry(1,1,1,8,1,true)),new THREE.MeshBasicMaterial({map:this.arcTex,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false,toneMapped:false}));
      m.visible=false;this.scene.add(m);
      const p=this.glowSprite(ART_PALETTE.acid,.9);p.visible=false;this.scene.add(p);
      this.beams.push({m,pulse:p,t:0,a:null,b:null});
    }
    this.rings=[];for(let i=0;i<10;i++){const s=new THREE.Mesh(this.geo('shockRing',()=>new THREE.RingGeometry(.93,1,48).rotateX(-Math.PI/2)),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,depthWrite:false,toneMapped:false,side:THREE.DoubleSide}));s.visible=false;this.scene.add(s);this.rings.push({m:s,t:0,max:1})}
    this.poofs=[];for(let i=0;i<12;i++){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:this.poofTex,transparent:true,opacity:0,depthWrite:false}));s.visible=false;this.scene.add(s);this.poofs.push({m:s,t:0,max:1,spin:0})}
    this.impacts=[];for(let i=0;i<12;i++){const s=this.glowSprite(0xffffff,.5);s.visible=false;this.scene.add(s);this.impacts.push({m:s,t:0,max:1})}
    this.projPool=[];
    for(let i=0;i<CFG.proj.maxProj;i++){
      const root=new THREE.Group();
      const orbVisual=buildOrbProjectileVisual(this,THREE);
      const factionMark=new THREE.Mesh(this.geo('factionMark',()=>new THREE.RingGeometry(.29,.335,32).rotateX(-Math.PI/2)),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,depthWrite:false,toneMapped:false,opacity:.86,side:THREE.DoubleSide}));
      const blastMark=new THREE.Mesh(this.geo('blastMark',()=>new THREE.RingGeometry(CFG.proj.bombAoE-.065,CFG.proj.bombAoE,64).rotateX(-Math.PI/2)),new THREE.MeshBasicMaterial({color:ART_PALETTE.danger,transparent:true,depthWrite:false,toneMapped:false,opacity:.7,side:THREE.DoubleSide}));
      const brakeMark=new THREE.Group();brakeMark.name='braked-projectile';brakeMark.visible=false;
      const brakeMaterial=new THREE.MeshBasicMaterial({color:ART_PALETTE.amber,transparent:true,opacity:.82,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
      for(const side of[-1,1]){
        const bracket=new THREE.Mesh(this.geo('brake-bracket',()=>new THREE.RingGeometry(.94,1,16,1,-Math.PI*.28,Math.PI*.56).rotateX(-Math.PI/2)),brakeMaterial);
        bracket.rotation.y=side<0?Math.PI:0;brakeMark.add(bracket);
      }
      const bomb=new THREE.Group();
      const bBody=new THREE.Mesh(this.geo('bombBody',()=>new THREE.SphereGeometry(.22,16,12)),this.toon(ART_PALETTE.iron));this.ink(bBody,1.035,false);
      bomb.add(bBody);for(const y of [-.13,.13])this.cyl(bomb,.215,.215,.065,ART_PALETTE.steelDk,0,y,0,{n:12});
      const bombBand=this.torus(bomb,.221,.028,ART_PALETTE.magenta,0,0,0,{rot:[Math.PI/2,0,0],n:20,material:new THREE.MeshBasicMaterial({color:ART_PALETTE.magenta,toneMapped:false})});
      this.cyl(bomb,.12,.15,.085,ART_PALETTE.ink,0,.22,0,{n:10});
      const spark=this.glowSprite(ART_PALETTE.magenta,.4);spark.position.y=.26;bomb.add(spark);
      const drum=new THREE.Group();
      const dBody=new THREE.Mesh(this.geo('drum',()=>new THREE.CylinderGeometry(.42,.42,.8,14)),this.toon(ART_PALETTE.rustDk));this.ink(dBody,1.05,false);
      const band=new THREE.Mesh(this.geo('drumBand',()=>new THREE.CylinderGeometry(.43,.43,.2,14)),new THREE.MeshToonMaterial({map:this.hazardTex,gradientMap:this.gradient}));
      const cap=new THREE.Mesh(this.geo('drumCap',()=>new THREE.CylinderGeometry(.44,.44,.08,14)),this.toon(ART_PALETTE.iron));const cap2=cap.clone();cap.position.y=.4;cap2.position.y=-.4;
      drum.add(dBody,band,cap,cap2);
      root.add(orbVisual.root,bomb,drum,factionMark,blastMark,brakeMark);
      root.visible=false;this.scene.add(root);
      this.projPool.push({root,orbVisual,bomb,bombBand,spark,drum,factionMark,blastMark,brakeMark,brakeMaterial,usedId:-1});
    }
    this.projMap=new Map();
    this.brakePulses=[];this.abilityActivations=new Map();
    for(let i=0;i<4;i++){
      const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.BufferAttribute(new Float32Array(32*6*3),3).setUsage(THREE.DynamicDrawUsage));
      const mesh=new THREE.Mesh(geometry,new THREE.MeshBasicMaterial({color:ART_PALETTE.gold,transparent:true,opacity:0,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));
      mesh.name='atlas-brake-pulse';mesh.visible=false;mesh.frustumCulled=false;this.scene.add(mesh);this.brakePulses.push({mesh,t:0,life:.34});
    }
  }
  initAmbient(){const THREE=this.THREE;
    this.ambient=new THREE.Group();this.scene.add(this.ambient);this.smoke=[];this.shafts=[];this.bigMarks=[];this.towers=[];
    for(let i=0;i<4;i++){const sp=new THREE.Sprite(new THREE.SpriteMaterial({map:this.glowTex,color:0x829592,transparent:true,opacity:.12,depthWrite:false}));sp.userData={seed:i*.61,x:0,z:0};this.ambient.add(sp);this.smoke.push(sp)}
  }
  burst(x,z,c,n=10,s=3,l=.5,u=2,y=.5,direction=null){const THREE=this.THREE;
    const col=new THREE.Color(c);
    for(let i=0;i<n;i++){
      const idx=this.pHead;this.pHead=(this.pHead+1)%this.pN;
      const a=direction?Math.atan2(direction.dz,direction.dx)+(Math.random()-.5)*1.9:Math.random()*TAU,sp=s*(.4+Math.random()*.8);
      this.pPos[idx*3]=x;this.pPos[idx*3+1]=y;this.pPos[idx*3+2]=z;
      this.pVel[idx*3]=Math.cos(a)*sp;this.pVel[idx*3+1]=u*(.3+Math.random()*.9);this.pVel[idx*3+2]=Math.sin(a)*sp;
      this.pLife[idx]=this.pMax[idx]=l*(.6+Math.random()*.7);
      this.pBase[idx*3]=col.r;this.pBase[idx*3+1]=col.g;this.pBase[idx*3+2]=col.b;
    }
  }
  scrap(x,z,n=14){for(const c of[ART_PALETTE.steel,ART_PALETTE.rust,ART_PALETTE.gold,ART_PALETTE.ash])this.burst(x,z,c,Math.ceil(n/4),3.4,.7,3.2,.6)}
  beam(ax,az,bx,bz,c){let b=this.beams[0];for(const q of this.beams)if(q.t<b.t)b=q;b.t=1;b.a={x:ax,z:az};b.b={x:bx,z:bz};b.m.material.color.set(c);b.pulse.material.color.set(c);b.m.visible=true;b.pulse.visible=true}
  ring(x,z,c,m=2){let b=this.rings[0];for(const r of this.rings)if(r.t<b.t)b=r;b.t=1;b.max=m;b.m.material.color.set(c);b.m.position.set(x,.045,z);b.m.visible=true}
  poof(x,z,m=1.6,y=.6){let b=this.poofs[0];for(const p of this.poofs)if(p.t<b.t)b=p;b.t=1;b.max=m;b.spin=(Math.random()-.5)*1.4;b.m.position.set(x,y,z);b.m.material.rotation=Math.random()*TAU;b.m.visible=true}
  impact(x,z,c,m=1,y=.8,event=null){
    let b=this.impacts[0];for(const s of this.impacts)if(s.t<b.t)b=s;
    b.t=1;b.max=m;b.m.material.color.set(c);b.m.position.set(x,y,z);b.m.visible=true;
    if(event)this.exchange.show(x,z,y,event);
  }
  abilityUse(event){
    if(event.ability!=='phase_brake')return;
    const key=this.sim.roomVersion+':'+event.hero,activation=event.activation??0;
    if(this.abilityActivations.get(key)===activation)return;this.abilityActivations.set(key,activation);
    const range=event.range??CFG.abilities.phase_brake.range,half=event.halfAngle??CFG.abilities.phase_brake.halfAngle;
    const yaw=Math.atan2(event.dx,event.dz),x=event.x+event.dx*CFG.hero.deviceOff,z=event.z+event.dz*CFG.hero.deviceOff;
    let pulse=this.brakePulses[0];for(const p of this.brakePulses)if(p.t<pulse.t)pulse=p;
    const rays=[];
    for(let i=0;i<=32;i++){
      const angle=yaw-half+i/32*half*2,dx=Math.sin(angle),dz=Math.cos(angle);let fraction=1;
      for(const wall of this.sim.walls)if(!wall.broken){const t=segAABB(x,z,dx*range,dz*range,0,wall);if(t!==null)fraction=Math.min(fraction,t);}
      const core=this.sim.core,t=segCircle(x,z,dx*range,dz*range,0,core.x,core.z,core.radius);
      if(t!==null)fraction=Math.min(fraction,t);
      rays.push({dx,dz,length:Math.max(0,range*fraction-.025)});
    }
    const positions=pulse.mesh.geometry.attributes.position.array;let at=0;
    for(let i=0;i<32;i++){
      const a=rays[i],b=rays[i+1],pa=[a.dx*a.length,0,a.dz*a.length],pb=[b.dx*b.length,0,b.dz*b.length];
      const qa=[a.dx*Math.max(0,a.length-.13),0,a.dz*Math.max(0,a.length-.13)],qb=[b.dx*Math.max(0,b.length-.13),0,b.dz*Math.max(0,b.length-.13)];
      for(const vertex of[pa,pb,qa,qa,pb,qb])for(const value of vertex)positions[at++]=value;
    }
    pulse.mesh.geometry.attributes.position.needsUpdate=true;pulse.mesh.geometry.computeBoundingSphere();
    pulse.mesh.position.set(x,.12,z);pulse.t=pulse.life;pulse.mesh.visible=true;pulse.mesh.scale.setScalar(.15);pulse.mesh.material.opacity=.60;
  }
  coreArmorHit(event){this.impact(event.x,event.z,ART_PALETTE.creamDim,.72,.56);this.burst(event.x,event.z,ART_PALETTE.steel,9,2.1,.38,1.3,.52);}
  // Art kit: one material library, shared bevels, reusable industrial components.
  roundedGeo(w,h,d,r=.09){
    // Cast corners share the same construction as the robots' armour. The
    // bounds remain exactly the requested physical envelope on every axis.
    return this.geo(`round:${w}:${h}:${d}:${r}`,()=>createCharacterArt(this,this.THREE).rbox(w,h,d,r,Math.max(w,h,d)>1?2:1));
  }
  part(parent,geo,color,x=0,y=0,z=0,opt={}){const THREE=this.THREE;
    const m=new THREE.Mesh(geo,opt.material||this.toon(color));m.position.set(x,y,z);
    if(opt.rot)m.rotation.set(...opt.rot);if(opt.scale)m.scale.set(...opt.scale);
    if(opt.shadow){m.castShadow=true;m.receiveShadow=true}if(opt.ink)this.ink(m,opt.ink,false);
    parent.add(m);return m;
  }
  box(p,w,h,d,c,x=0,y=0,z=0,o={}){const THREE=this.THREE;return this.part(p,this.geo(`box:${w}:${h}:${d}`,()=>new THREE.BoxGeometry(w,h,d)),c,x,y,z,o)}
  round(p,w,h,d,c,x=0,y=0,z=0,o={}){return this.part(p,this.roundedGeo(w,h,d,o.r??.08),c,x,y,z,o)}
  cyl(p,rt,rb,h,c,x=0,y=0,z=0,o={}){const THREE=this.THREE;const n=o.n||12;return this.part(p,this.geo(`cyl:${rt}:${rb}:${h}:${n}`,()=>new THREE.CylinderGeometry(rt,rb,h,n)),c,x,y,z,o)}
  sphere(p,r,c,x=0,y=0,z=0,o={}){const THREE=this.THREE;return this.part(p,this.geo(`sphere:${r}`,()=>new THREE.SphereGeometry(r,16,12)),c,x,y,z,o)}
  torus(p,r,t,c,x=0,y=0,z=0,o={}){const THREE=this.THREE;const n=o.n||28;return this.part(p,this.geo(`torus:${r}:${t}:${n}`,()=>new THREE.TorusGeometry(r,t,8,n)),c,x,y,z,o)}
  link(p,a,b,r,c,o={}){const THREE=this.THREE;const A=new THREE.Vector3(...a),B=new THREE.Vector3(...b),v=B.clone().sub(A),m=this.cyl(p,r,r,1,c,0,0,0,o);m.position.copy(A.add(B).multiplyScalar(.5));m.scale.y=v.length();m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),v.normalize());return m}
  flat(p,w,h,c,x,y,z,o={}){const THREE=this.THREE;return this.part(p,this.geo(`plane:${w}:${h}`,()=>new THREE.PlaneGeometry(w,h)),c,x,y,z,{...o,material:o.material||this.flatMat(c)})}
  flatMat(c){const THREE=this.THREE;const k='flat:'+c;if(!this.matCache.has(k))this.matCache.set(k,new THREE.MeshBasicMaterial({color:c,toneMapped:false}));return this.matCache.get(k)}
  decal(p,text,w,h,x,y,z,fg='#d6d9cd',bg=null,rot=[0,0,0]){const THREE=this.THREE;
    const k=`label:${text}:${fg}:${bg}`;if(!this.signTexCache[k])this.signTexCache[k]=this.canvasTex(512,128,(g,W,H)=>{
      if(bg){g.fillStyle=bg;g.fillRect(0,0,W,H);g.strokeStyle=fg;g.globalAlpha=.35;g.lineWidth=3;g.strokeRect(7,7,W-14,H-14);g.globalAlpha=1}
      g.font='900 72px Arial,sans-serif';g.textAlign='center';g.textBaseline='middle';g.fillStyle=fg;g.fillText(text,W/2,H/2+3,W-24);
    });
    const mk='labelmat:'+k;if(!this.matCache.has(mk))this.matCache.set(mk,new THREE.MeshBasicMaterial({map:this.signTexCache[k],transparent:true,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2,toneMapped:false}));
    return this.flat(p,w,h,0xffffff,x,y,z,{rot,material:this.matCache.get(mk)});
  }
  rivet(p,x,y,z,c=ART_PALETTE.steelDk,axis='z',r=.035){return this.cyl(p,r,r,.025,c,x,y,z,{n:6,rot:axis==='z'?[Math.PI/2,0,0]:axis==='x'?[0,0,Math.PI/2]:[0,0,0]})}
  buildHero(id){const THREE=this.THREE;return buildHero(this,THREE,id);}
  catchSector(col){const THREE=this.THREE;return catchSector(this,THREE,col);}
  buildEnemy(type){const THREE=this.THREE;return buildEnemy(this,THREE,type);}
  buildCore(){const THREE=this.THREE;return buildCore(this,THREE);}
  buildEmitter(){const THREE=this.THREE;return buildEmitter(this,THREE);}
  buildBarrel(){const THREE=this.THREE;return buildBarrel(this,THREE);}
  floorTexture(def){const THREE=this.THREE;return floorTexture(this,THREE,def);}
  crateKit(g,w,h,d,color,serial){const THREE=this.THREE;return crateKit(this,THREE,g,w,h,d,color,serial);}
  machineKit(g,w,h,d,room){const THREE=this.THREE;return machineKit(this,THREE,g,w,h,d,room);}
  barrierKit(g,w,h,d,fragile=false){const THREE=this.THREE;return barrierKit(this,THREE,g,w,h,d,fragile);}
  borderKit(g,w,def,room){const THREE=this.THREE;return borderKit(this,THREE,g,w,def,room);}
  tank(g,x,z,rad,h,c){const THREE=this.THREE;return tank(this,THREE,g,x,z,rad,h,c);}
  envBox(g,x,z,w,h,d,c,tag){const THREE=this.THREE;return envBox(this,THREE,g,x,z,w,h,d,c,tag);}
  batchStatic(group){const THREE=this.THREE;return batchStatic(this,THREE,group);}
  rebuildRoom(){const THREE=this.THREE;return rebuildRoom(this,THREE);}
  fitCamera(def){
    const a=this.w/this.h,s=Math.sin(this.camElev),c=Math.cos(this.camElev);
    const compact=clamp((700-this.h)/100,0,1);
    // Expose the service strip on tall screens; retain the width-limited scale
    // whenever the available vertical play area can accommodate it.
    this.camTargetZ=-.35+.25*compact;
    const baseHalfH=Math.max((def.hz*s+1-.55*compact)/(.80+.04*compact),(def.hx+1.2)/(a*.95));
    // Reserve fixed HUD space, including the operation actions. The camera
    // does not change framing when a hero approaches a screen edge.
    const {top,bottom}=this.sim.operation
      ?operationHudInsets(this.w,this.h,this.operationOnline)
      :{top:this.w<700?100:76,bottom:this.w<=600?160:124};
    const north=(def.hz+.3)*s+(1.90-.25)*c,south=-(def.hz+.3)*s-.25*c;
    this.halfH=Math.max(baseHalfH,this.h*(north-south)/(2*Math.max(1,this.h-top-bottom)));
    // Find a target that satisfies both margins. Limiting the target shift by
    // zoom delta alone can leave the bottom band covered on tall displays.
    const minTarget=(-this.halfH*(1-2*bottom/this.h)-south)/s;
    const maxTarget=(this.halfH*(1-2*top/this.h)-north)/s;
    this.camTargetZ=clamp(this.camTargetZ,Math.min(minTarget,maxTarget),Math.max(minTarget,maxTarget));
    this.camera.left=-this.halfH*a;this.camera.right=this.halfH*a;this.camera.top=this.halfH;this.camera.bottom=-this.halfH;this.camera.updateProjectionMatrix();
  }

  resize(){this.w=this.container.clientWidth||window.innerWidth;this.h=this.container.clientHeight||window.innerHeight;this.renderer.setSize(this.w,this.h);this.fitCamera(this.sim.getLevel?.()??LEVELS[this.sim.room])}
  sync(alpha,rdt,phase='playing'){
    this.time+=rdt;const sim=this.sim,menuMode=phase==='menu';
    this.characterArt?.updateResolution(this.renderer);
    const crewView=phase==='art'&&this.artView==='crew';
    const collectorView=phase==='art'&&this.artView==='collector';
    const showField=!menuMode&&!collectorView;
    const glide=crewView?.39:.90;
    const transport=sampleOperationTransport(sim.operation,alpha),riding=transport.rideMix>.01;
    const transferring=sim.operation?.transportStage==='unload'||sim.operation?.transportStage==='board';
    const combatVisible=(sim.getControlPolicy?.().combat??true)||phase==='art';
    if(sim.roomVersion!==this.builtVersion)this.rebuildRoom();
    if(this.motionRoomVersion!==sim.roomVersion){this.resetMotion();this.motionRoomVersion=sim.roomVersion;}
    this.shake=damp(this.shake,0,14,rdt);
    if(this.shake<.002)this.shake=0;
    const shake=phase==='paused'?0:this.shake;
    // Continuous, damped impact shake instead of independent random jumps each frame.
    const shx=Math.sin(this.time*52)*shake*.065,shz=Math.cos(this.time*43)*shake*.040;
    // Fixed orthographic board keeps WASD and screen-space directions aligned.
    const tx=shx,tz=this.camTargetZ+shz;
    this.camera.position.set(tx,Math.sin(this.camElev)*this.camDist+.25,tz+Math.cos(this.camElev)*this.camDist);
    this.camera.lookAt(tx,.25,tz);
    for(const s of this.signs){
      const f=Math.sin(this.time*7+s.seed*5)>.92?.25:(Math.sin(this.time*1.3+s.seed)>.98?.5:1);
      s.m.material.opacity=f;s.glow.material.opacity=.35*f;
    }
    for(const s of this.smoke){
      const u=s.userData,ph=(this.time*.25+u.seed)%1;
      s.position.set(u.x+Math.sin(this.time*.5+u.seed)*.4,2.7+ph*3,u.z);
      s.scale.setScalar(1+ph*2.6);s.material.opacity=.13*(1-ph);
      s.material.rotation+=rdt*.2;
    }
    for(const s of this.shafts)s.material.opacity=.04+Math.sin(this.time*.6)*.015;
    for(const m of this.bigMarks)m.material.rotation+=rdt*.03;
    this.dustT-=rdt;
    if(rdt>0&&this.dustT<=0){this.dustT=1.0;const def=sim.getLevel?.()??LEVELS[sim.room];
      this.burst((Math.random()*2-1)*def.hx,(Math.random()*2-1)*def.hz,Math.random()<.2?ART_PALETTE.rustHi:ART_PALETTE.ash,1,.25,2.6,.5,1.2+Math.random()*2.5)}
    for(const h of sim.heroes){
      const m=this.heroMeshes[h.id];
      m.root.visible=!collectorView;
      const {x,z,dx,dz}=sampleEntityPose(h,alpha);
      const demo=phase==='art'&&this.artMotion?sampleArtGlide(this.time-this.artMotionStart,glide,h.id?1:-1):null;
      m.root.position.set(x+(demo?.offset??0),transport.height,z);
      m.root.rotation.y=Math.atan2(dx,dz);
      const personal=sim.run?.loadout?.personal?.[h.id];
      for(const [id,part] of Object.entries(m.equipment))part.visible=id===personal;
      const downed=!!h.downed&&!riding&&!menuMode&&phase!=='art';
      if(m.downed!==downed){
        this.resetUnitMotion(m);
        if(downed)this.disableHeroVisual(m);
      }
      updateRepairSignal(m,h,!menuMode&&!riding&&combatVisible&&sim.phase==='combat'&&phase!=='art');
      if(downed)continue;
      const act=h.active&&!h.portalSuppressed&&h.stun<=0&&!riding&&combatVisible,hot=h.cooldown>0,pc=h.id?ART_PALETTE.p2:ART_PALETTE.p1;
      const velocity=demo??(phase==='playing'&&(!riding||transferring)?sampleHoverVelocity(transferring?{...h,drive:null}:h,sim.renderDt??CFG.dt):{vx:0,vz:0});
      updateHoverMotion(m.drive.motion,m.drive.profile,{...velocity,yaw:m.root.rotation.y,time:this.time,seed:h.id*1.7,brace:act?1:h.slot?.3:0,recoil:h.releaseKick||0,impact:h.catchFlash*.55,stunned:h.stun>0},rdt);
      applyHoverDrive(m,sim,h,alpha);
      const boost=h.ability,boostActive=boost?.id==='boost'&&boost.activeT>0&&!riding&&!menuMode;
      m.boost.root.visible=boostActive;
      if(boostActive){
        const motion=sampleHoverVelocity(h,sim.renderDt??CFG.dt),speed=Math.hypot(motion.vx,motion.vz),strength=clamp(speed/Math.max(1,boost.speed??9),0,1),length=.15+strength*.65;
        m.boost.root.rotation.y=Math.atan2(boost.dx,boost.dz)-m.root.rotation.y;
        m.boost.material.opacity=(.24+strength*.30)*clamp(boost.activeT/.07,0,1);
        for(const jet of m.boost.jets){jet.scale.set(.075+strength*.075,1,length);jet.position.z=-.20-length*.5;}
      }
      updateHeroCharacterArt(this,m,h,this.time,rdt,crewView||(menuMode&&this.w>800));
      for(let i=0;i<m.chargeLeds.length;i++)m.chargeLeds[i].material.color.set(hot?ART_PALETTE.danger:h.charge>=(i+.5)/3?pc:ART_PALETTE.steelDk);
      const open=act||!!h.slot||h.catchFlash>.15;
      // Short mechanical recoil inside the collar, never applied to the root or trace.
      m.device.position.z=m.device.userData.restZ-.049*(h.releaseKick||0);
      m.aperture=damp(m.aperture,open?1:0,18,rdt);
      for(const v of m.vanes){const r=.12+m.aperture*.064;v.mesh.position.x=v.x*r;v.mesh.position.y=v.y*r;}
      m.ring.material.color.set(hot?ART_PALETTE.danger:open?pc:m.col);
      m.disc.material.color.set(hot?ART_PALETTE.danger:pc);m.devGlow.material.color.set(hot?ART_PALETTE.danger:pc);
      updateCaptureField(m.fan,act&&!menuMode,h.catchFlash);
      m.disc.material.opacity=.08+.59*m.aperture+h.catchFlash*.18;m.disc.rotation.z+=rdt*(open?1.8:0);
      m.devGlow.material.opacity=hot?.17+.05*Math.sin(this.time*6):open?.18+h.catchFlash*.24:0;
      m.charge.material.uniforms.uFill.value=hot?1-h.cooldown/CFG.hero.overheatTime:h.charge;
      m.charge.material.uniforms.uColor.value.set(hot||h.stun>0||h.failFlash>0?ART_PALETTE.danger:h.charge<CFG.hero.minActivation?0xd39b64:pc);
      m.charge.material.uniforms.uAlpha.value=h.immunity>0?.62:.95;
      m.stunFx.visible=h.stun>0;
      if(h.stun>0){m.stunFx.children[0].material.opacity=.45+.45*h.stun/CFG.hero.stunTime}
      const warning=!!h.slot&&h.releaseT<=(CFG.hero.releaseWarning??1);
      m.ghost.visible=m.cdRing.visible=!!h.slot&&!menuMode&&!riding&&combatVisible;
      if((h.slot||act||h.manualAim)&&!menuMode&&!riding&&combatVisible){
        m.preview.visible=true;
        const trace=sim.releaseTrace({...h,x,z,dx,dz}),aim=trace.branches?.[0]??trace;
        const kc=h.slot&&aim.risk?ART_PALETTE.danger:pc;
        m.ghost.material.color.set(warning?ART_PALETTE.danger:pc);
        m.preview.rotation.y=Math.atan2(aim.dx,aim.dz)-m.root.rotation.y;
        const remaining=clamp(h.releaseT/(h.slot?.holdTime??CFG.hero.releaseDelay),0,1);
        updateTrajectorySignal(m.line,{length:aim.length-CFG.hero.deviceOff,offset:CFG.hero.deviceOff,color:kc,alpha:h.stun>0?.36:h.slot?1:.58,progress:-1});
        const second=trace.branches?.[1];m.secondaryPreview.visible=!!second;
        if(second){
          m.secondaryPreview.rotation.y=Math.atan2(second.dx,second.dz)-Math.atan2(aim.dx,aim.dz);
          updateTrajectorySignal(m.secondaryLine,{length:second.length-CFG.hero.deviceOff,offset:CFG.hero.deviceOff,color:h.slot&&second.risk?ART_PALETTE.danger:pc,alpha:h.stun>0?.36:h.slot?1:.58,progress:-1});
        }
        m.ghost.scale.setScalar(.92);
        m.cdRing.material.uniforms.uFill.value=remaining;m.cdRing.material.uniforms.uColor.value.set(warning?ART_PALETTE.danger:pc);
      }else m.preview.visible=false;
    }
    const used={shooter:0,shield:0,bomber:0,rammer:0};
    for(const e of sim.enemies){
      const m=this.enemyVisual(e.type,used[e.type]++);m.root.visible=showField;
      if(m.boundId!==e.id){m.boundId=e.id;this.resetUnitMotion(m);if(m.shieldArm)m.shieldArm.rotation.x=e.open?(m.shieldOpenAngle??-1.15):0;}
      const {x,z,dx,dz}=sampleEntityPose(e,alpha);
      const demo=phase==='art'&&this.artMotion?sampleArtGlide(this.time-this.artMotionStart,e.type==='shooter'?.65:.42,e.id%2?1:-1):null;
      m.root.position.set(x+(demo?.offset??0),0,z);m.root.rotation.y=Math.atan2(dx,dz);
      for(const fm of m.flashMeshes){if(!fm.userData.ownMat){fm.material=fm.material.clone();fm.userData.ownMat=true}fm.material.emissive.setRGB(e.flash*.38,e.flash*.25,e.flash*.15)}
      const windup=e.state==='aim'?clamp(e.t/(e.telegraphDuration??CFG.enemy[e.type].telegraph),0,1):0;
      const recoil=e.fireFlash||0;
      const velocity=demo??(phase==='playing'?sampleHoverVelocity(e,sim.renderDt??CFG.dt):{vx:0,vz:0});
      const ch=e.type==='rammer'&&e.state==='charge';
      const brace=e.state==='telegraph'?clamp(e.t/CFG.enemy.rammer.telegraph,0,1):windup;
      updateHoverMotion(m.drive.motion,m.drive.profile,{...velocity,yaw:m.root.rotation.y,time:this.time,seed:e.id*.97,brace,recoil,impact:e.flash,charge:ch,recover:e.state==='recover'},rdt);
      applyHoverDrive(m);
      // Mechanical recoil belongs to the weapon, not to the entire robot.
      updateEnemyCharacterArt(this,m,e,this.time,rdt);
      m.hpRing.visible=m.hpTrack.visible=e.hp<e.maxHp; m.hpRing.material.uniforms.uFill.value=clamp(e.hp/e.maxHp,0,1);
      if(e.type==='rammer'){
        m.strip.visible=e.state==='telegraph';
        if(m.strip.visible)updateTrajectorySignal(m.strip,{length:e.rayLen,width:e.radius*2,alpha:.60+.40*brace,progress:brace});
        if(ch&&phase==='playing'&&Math.random()<1-Math.exp(-12*rdt))this.burst(x-e.dx*.40,z-e.dz*.40,ART_PALETTE.ash,1,.65,.25,.3,.12);
      }
      m.aim.visible=e.state==='aim';
      if(m.aim.visible){const off=e.radius+.2;updateTrajectorySignal(m.aim,{length:(e.aimLen??5)-off,offset:off,alpha:.80+.20*windup,progress:windup});}
    }
    for(const t in this.enemyPools)for(let i=used[t];i<this.enemyPools[t].length;i++)this.enemyPools[t][i].root.visible=false;
    const seen=new Set(sim.projectiles.map(p=>p.id));
    for(const [id,slot] of this.projMap){if(!seen.has(id)){this.projPool[slot].usedId=-1;this.projPool[slot].root.visible=false;this.projMap.delete(id);}}
    for(const p of sim.projectiles){
      let slot=this.projMap.get(p.id);
      if(slot===undefined){slot=-1;for(let i=0;i<this.projPool.length;i++)if(this.projPool[i].usedId===-1){slot=i;break}if(slot===-1)continue;this.projPool[slot].usedId=p.id;this.projMap.set(p.id,slot)}
      const m=this.projPool[slot];m.root.visible=showField;
      const x=p.px+(p.x-p.px)*alpha,z=p.pz+(p.z-p.pz)*alpha;
      const isOrb=p.kind==='orb',neu=p.faction==='neutral';
      const y=p.kind==='bomb'?.40:p.kind==='barrel'?.45:.64;
      m.root.position.set(x,y,z);
      m.brakeMark.visible=p.brakeT>0;
      if(m.brakeMark.visible){
        const radius=(p.radius??(p.kind==='bomb'?.22:p.kind==='barrel'?.42:.18))+.11;
        m.brakeMark.scale.set(radius,1,radius);m.brakeMark.position.y=.045;
        m.brakeMark.rotation.y=Math.atan2(p.vx,p.vz);m.brakeMaterial.opacity=.82*clamp(p.brakeT/.24,0,1);
      }
      updateOrbProjectileVisual(m.orbVisual,p,y);
      m.bomb.visible=p.kind==='bomb';m.drum.visible=p.kind==='barrel';
      const color=p.faction==='hostile'?ART_PALETTE.danger:neu?ART_PALETTE.hazard:ART_PALETTE.gold;
      m.factionMark.visible=!isOrb||neu;m.factionMark.position.y=.035-y;m.factionMark.material.color.set(color);
      m.blastMark.visible=p.kind==='bomb'&&p.fuse<1.25;m.blastMark.position.y=.034-y;m.blastMark.material.color.set(ART_PALETTE.danger);m.blastMark.material.opacity=.38+clamp(1-p.fuse/1.25,0,1)*.43;
      if(p.kind==='bomb'){
        const pulse=1+Math.sin(this.time*(p.fuse<1?14:5))*.035;
        m.bomb.scale.setScalar(1);m.bomb.rotation.y+=rdt*.95;
        m.spark.material.color.set(p.faction==='friendly'?ART_PALETTE.gold:ART_PALETTE.danger);m.bombBand.material.color.set(p.faction==='friendly'?ART_PALETTE.gold:ART_PALETTE.danger);
        m.spark.scale.setScalar(.41+(pulse-1)*1.3);
      }else if(p.kind==='barrel'){m.drum.rotation.z=Math.PI/2;m.drum.rotation.y=p.spin}
      if(phase==='playing'&&p.kind==='bomb'&&Math.random()<1-Math.exp(-3*rdt)){const tc=p.faction==='hostile'?(p.kind==='bomb'?ART_PALETTE.magenta:ART_PALETTE.danger):neu?ART_PALETTE.hazard:ART_PALETTE.gold;this.burst(x,z,tc,1,.3,.26,.2,y)}
    }
    updateCollector(this,this.coreMesh,alpha,phase);
    updateOperationMarkers(this,crewView||collectorView?'portrait':phase);
    const em=sim.emitter;
    if(em){this.emitterMesh.root.visible=showField;this.emitterMesh.root.position.set(em.x,0,em.z);
      const emMesh=this.emitterMesh;emMesh.root.rotation.y=0;
      const target=em.angle||0,dy=Math.atan2(Math.sin(target-emMesh.turret.rotation.y),Math.cos(target-emMesh.turret.rotation.y));
      emMesh.turret.rotation.y+=damp(0,dy,14,rdt);
      if(em.pulse>0)emMesh.turret.rotation.y=target;
      emMesh.turret.position.x=-Math.sin(emMesh.turret.rotation.y)*em.pulse*.055;
      emMesh.turret.position.z=-Math.cos(emMesh.turret.rotation.y)*em.pulse*.055;
      emMesh.aim.visible=!!em.aim&&!menuMode;
      if(em.aim){const off=CFG.proj.emitterMuzzle,L=Math.max(0,hazardLane(sim,em,em.dx,em.dz)-off),progress=1-clamp(em.t/CFG.proj.emitterWindup,0,1);updateTrajectorySignal(emMesh.aim,{length:L,offset:off,alpha:.65+.35*progress,progress});emMesh.aim.rotation.y=target;emMesh.aim.position.set(em.dx*(off+L*.5),.059,em.dz*(off+L*.5));}
      emMesh.cd.visible=em.active;emMesh.cd.material.uniforms.uFill.value=clamp(1-em.t/em.period,0,1);
      emMesh.ring.material.color.set(em.active?ART_PALETTE.hazard:ART_PALETTE.steelDk);emMesh.orb.material.color.set(em.active?ART_PALETTE.hazard:ART_PALETTE.iron);
      this.emitterMesh.glow.material.opacity=em.active?((em.aim?.38:.10)+em.pulse*.34):0;this.emitterMesh.orb.scale.setScalar(.78+em.pulse*.28)}else this.emitterMesh.root.visible=false;
    const b=sim.barrel;
    if(b&&!b.inSlot){this.barrelMesh.root.visible=showField;
      const bx=b.px+(b.x-b.px)*alpha,bz=b.pz+(b.z-b.pz)*alpha;
      this.barrelMesh.root.position.set(bx,0,bz);
      const rolling=len(b.vx,b.vz)>CFG.barrel.catchMin;
      this.barrelMesh.body.rotation.x=Math.PI/2;this.barrelMesh.body.rotation.y=b.spin;
      this.barrelMesh.glow.material.opacity=rolling?.5+Math.sin(this.time*8)*.2:0;
    }else this.barrelMesh.root.visible=false;
    this.ensureSpawnRings(sim.spawnQueue.length);
    for(let i=0;i<this.spawnRings.length;i++){
      const s=sim.spawnQueue[i],r=this.spawnRings[i];
      if(s&&!menuMode&&s.t<=CFG.spawnTelegraph){r.visible=true;r.position.set(s.x,.046,s.z);const t=1-s.t/CFG.spawnTelegraph;r.scale.setScalar(1+t*1.1);r.material.opacity=.38+.46*clamp(t,0,1);r.rotation.y=0}else r.visible=false;
    }
    if(this.roomGroup)for(const wg of this.roomGroup.children){
      if(wg.userData.wallId!==undefined){const w=sim.walls.find(x=>x.id===wg.userData.wallId);if(w&&w.broken)wg.visible=false}
      if(wg.userData.needle)wg.userData.needle.rotation.z=Math.sin(this.time*2+wg.position.x)*.7;
      if(wg.userData.piston)wg.userData.piston.position.y=(wg.userData.piston.userData.baseY??(wg.userData.piston.userData.baseY=wg.userData.piston.position.y))+Math.sin(this.time*3+wg.position.x)*.12;
      if(wg.userData.sideGear)wg.userData.sideGear.rotation.z+=rdt*1.2;
    }
    this.updateFx(rdt);
    if(collectorView){
      // Frame the near track and boom from the vehicle's front quarter.
      const cam=this.menuCamera,core=this.coreMesh.root,{x,z}=core.position;
      const aspect=this.w/this.h,height=Math.max(1.13,1.14/aspect),angle=core.rotation.y-.91;
      cam.left=-height*aspect;cam.right=height*aspect;cam.top=height;cam.bottom=-height;
      cam.position.set(x+Math.sin(angle)*9,5.18,z+Math.cos(angle)*9);
      cam.lookAt(x,.61,z);cam.updateProjectionMatrix();
      this.renderer.render(this.scene,cam);
    }else if(crewView){
      // The gallery uses the real crew, loadout and animation. Only reframe
      // the shot; leave the overhead camera and simulation poses intact.
      const [a,b]=sim.heroes,cam=this.menuCamera,aspect=this.w/this.h;
      const x=(a.x+b.x)/2,z=(a.z+b.z)/2;
      for(const h of this.heroMeshes)h.charge.visible=h.baseRing.visible=false;
      const halfWidth=Math.abs(b.x-a.x)/2+.80+(this.artMotion?glide:0);
      const height=Math.max(1.48+Math.abs(b.z-a.z)*.2,halfWidth/aspect);
      cam.left=-height*aspect;cam.right=height*aspect;cam.top=height;cam.bottom=-height;
      cam.position.set(x,3.8,z+9);cam.lookAt(x,.88,z);cam.updateProjectionMatrix();
      this.renderer.render(this.scene,cam);
    }else if(menuMode&&this.w>800){
      // Compose the actual expedition models inside the yard for the title
      // screen. These presentation poses never enter the simulation; normal
      // collector/hero synchronization restores the authoritative poses.
      const def=sim.getLevel?.()??LEVELS[sim.room];
      const cx=0,cz=-def.hz*.60,cam=this.menuCamera,a=this.w/this.h,H=3.6,W=H*a;
      cam.left=-W;cam.right=W;cam.top=H;cam.bottom=-H;cam.updateProjectionMatrix();
      const tx=cx-W*.48,tz=cz+.78;
      cam.position.set(tx,4.9,tz+15.2);cam.lookAt(tx,.65,tz);
      this.coreMesh.root.position.set(cx,0,cz);this.coreMesh.root.rotation.y=.06;
      this.coreLight.position.set(cx,1.3,cz);
      for(let i=0;i<2;i++){const h=this.heroMeshes[i];h.root.position.set(cx+(i?1.24:-1.24),0,cz+1.55);h.root.rotation.y=i?-.22:.22;h.fan.visible=h.preview.visible=h.stunFx.visible=h.ghost.visible=h.cdRing.visible=false;h.charge.visible=h.baseRing.visible=false;}
      for(const [type,side] of [['bomber',-1],['shooter',1]]){
        const m=this.enemyVisual(type,0);this.resetUnitMotion(m);
        m.root.visible=true;m.root.position.set(cx+side*2.15,0,cz-1.4);m.root.rotation.y=-side*.3;
        m.aim.visible=m.hpRing.visible=m.hpTrack.visible=false;
        for(const mesh of m.flashMeshes)mesh.material.emissive.setRGB(0,0,0);
      }
      this.renderer.render(this.scene,cam);
    }else{
      for(const h of this.heroMeshes)h.charge.visible=h.baseRing.visible=!h.downed&&!riding&&combatVisible;
      this.renderer.render(this.scene,this.camera);
    }
  }
  updateFx(rdt){const THREE=this.THREE;
    this.exchange.update(rdt);
    for(const pulse of this.brakePulses){
      if(pulse.t<=0){pulse.mesh.visible=false;continue;}
      pulse.t=Math.max(0,pulse.t-rdt);const progress=1-pulse.t/pulse.life;
      pulse.mesh.scale.setScalar(.15+.85*(1-(1-progress)*(1-progress)));
      pulse.mesh.material.opacity=.65*(1-progress)*(1-progress);pulse.mesh.visible=pulse.t>0;
    }
    for(let i=0;i<this.pN;i++){
      if(this.pLife[i]<=0)continue;
      this.pLife[i]-=rdt;
      if(this.pLife[i]<=0){this.pPos[i*3+1]=-999;this.pCol[i*3]=this.pCol[i*3+1]=this.pCol[i*3+2]=0;continue}
      this.pPos[i*3]+=this.pVel[i*3]*rdt;this.pPos[i*3+1]+=this.pVel[i*3+1]*rdt-3*rdt*rdt;this.pPos[i*3+2]+=this.pVel[i*3+2]*rdt;
      this.pVel[i*3+1]-=6*rdt;
      if(this.pPos[i*3+1]<.05){this.pPos[i*3+1]=.05;this.pVel[i*3+1]*=-.4}
      const f=this.pLife[i]/this.pMax[i];
      this.pCol[i*3]=this.pBase[i*3]*f;this.pCol[i*3+1]=this.pBase[i*3+1]*f;this.pCol[i*3+2]=this.pBase[i*3+2]*f;
    }
    this.points.geometry.attributes.position.needsUpdate=true;this.points.geometry.attributes.color.needsUpdate=true;
    for(let i=0;i<this.pN;i++){const j=i*3,k=i*6;const alive=this.pLife[i]>0;for(let q=0;q<3;q++){this.sparkPos[k+q]=alive?this.pPos[j+q]:0;this.sparkPos[k+3+q]=alive?this.pPos[j+q]-this.pVel[j+q]*.032:0;this.sparkCol[k+q]=alive?this.pCol[j+q]:0;this.sparkCol[k+3+q]=alive?this.pCol[j+q]*.20:0;}}
    this.sparkLines.geometry.attributes.position.needsUpdate=true;this.sparkLines.geometry.attributes.color.needsUpdate=true;
    const up=new THREE.Vector3(0,1,0),dir=new THREE.Vector3();
    this.arcTex.offset.y-=rdt*2.2;
    for(const b of this.beams){
      if(b.t<=0){b.m.visible=false;b.pulse.visible=false;continue}
      b.t=Math.max(0,b.t-rdt*4.5);
      const ax=b.a.x,az=b.a.z,bx=b.b.x,bz=b.b.z;
      dir.set(bx-ax,0,bz-az);const L=dir.length();dir.normalize();
      b.m.position.set((ax+bx)/2,.64,(az+bz)/2);b.m.quaternion.setFromUnitVectors(up,dir);
      const radius=.024+b.t*.028;
      b.m.scale.set(radius,L,radius);b.m.material.opacity=Math.min(.84,b.t*1.18);
      const pt=clamp((1-b.t)*1.48,0,1);
      b.pulse.position.set(ax+(bx-ax)*pt,.66,az+(bz-az)*pt);
      b.pulse.material.opacity=Math.min(1,b.t*3);b.pulse.scale.setScalar(.62+.30*pt);
    }
    for(const r of this.rings){if(r.t<=0){r.m.visible=false;continue}r.t=Math.max(0,r.t-rdt*3.4);r.m.scale.setScalar(r.max*(.25+.75*(1-r.t)));r.m.material.opacity=r.t*.46}
    for(const p of this.poofs){if(p.t<=0){p.m.visible=false;continue}p.t=Math.max(0,p.t-rdt*2.7);p.m.scale.setScalar(p.max*(.5+(1-p.t)*.75));p.m.material.opacity=Math.min(.58,p.t*.68);p.m.material.rotation+=p.spin*rdt;p.m.position.y+=rdt*.5}
    for(const s of this.impacts){if(s.t<=0){s.m.visible=false;continue}s.t=Math.max(0,s.t-rdt*10);s.m.scale.setScalar(s.max*(.45+(1-s.t)*.55));s.m.material.opacity=s.t*.72}
    for(const f of this.flashLights)if(f.t>0){f.t=Math.max(0,f.t-rdt*6);f.l.intensity=f.peak*f.t*f.t}
  }
  setArtMotion(on){this.artMotion=on;this.artMotionStart=this.time;this.resetMotion();}
  disableHeroVisual(m){
    m.downed=true;poseDisabledHero(m);
    for(const jet of m.drive.jets)jet.mesh.visible=false;
    for(const pool of m.drive.pools)pool.visible=false;
    for(const led of m.chargeLeds)led.material.color.set(ART_PALETTE.iron);
    m.ring.material.color.set(ART_PALETTE.steelDk);
    m.disc.material.opacity=m.devGlow.material.opacity=0;
    m.boost.root.visible=m.fan.visible=m.preview.visible=m.stunFx.visible=false;
  }
  resetUnitMotion(m){
    resetHoverMotion(m.drive.motion,m.drive.profile);m.bodyG.scale.set(1,1,1);applyHoverDrive(m);
    resetHeroCharacterMotion(m);
    if(m.device){
      m.downed=false;m.repair.root.visible=false;
      for(const jet of m.drive.jets)jet.mesh.visible=true;
      for(const pool of m.drive.pools)pool.visible=true;
      m.device.position.z=m.device.userData.restZ;m.aperture=0;
      for(const v of m.vanes){v.mesh.position.x=v.x*.12;v.mesh.position.y=v.y*.12;}
      m.ghost.visible=m.cdRing.visible=false;
    }
  }
  resetMotion(){for(const m of this.heroMeshes)this.resetUnitMotion(m);for(const pool of Object.values(this.enemyPools))for(const m of pool){this.resetUnitMotion(m);m.boundId=null;}}
  resetEffects(){
    this.resetMotion();this.motionRoomVersion=-1;this.exchange.clear();
    this.shake=0;this.pLife.fill(0);this.pCol.fill(0);for(let i=0;i<this.pN;i++)this.pPos[i*3+1]=-999;
    for(const group of [this.rings,this.poofs,this.impacts])for(const f of group){f.t=0;f.m.visible=false;}
    for(const b of this.beams){b.t=0;b.m.visible=false;b.pulse.visible=false;}
    for(const f of this.flashLights){f.t=0;f.l.intensity=0;}
    for(const p of this.projPool){p.usedId=-1;p.root.visible=false;}this.projMap.clear();
    for(const pulse of this.brakePulses){pulse.t=0;pulse.mesh.visible=false;}this.abilityActivations.clear();
    for(const pool of Object.values(this.enemyPools))for(const e of pool){e.root.visible=false;e.boundId=null;}
    for(const s of this.spawnRings)s.visible=false;
  }
  addShake(a){this.shake=Math.min(1,this.shake+a)}
}
