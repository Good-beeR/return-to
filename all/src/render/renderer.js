import { CFG, PAL } from '../config.js';
import { LEVELS } from '../levels.js';
import { TAU, css, clamp, len, norm, segAABB, mulberry32 } from '../math.js';
import { hazardLane } from '../hazard.js';
import { buildHero,catchSector,buildEnemy,buildCore,buildEmitter,buildBarrel } from './models.js';
import { updateCaptureField, updateTrajectorySignal } from './signals.js';
import { damp, resetHoverMotion, sampleHoverVelocity, updateHoverMotion, sampleArtGlide } from './motion.js';
import { applyHoverDrive } from './hover.js';
import { floorTexture,crateKit,machineKit,barrierKit,borderKit,tank,envBox,batchStatic,rebuildRoom } from './arena.js';
export class Renderer{
  constructor(container,sim,three){
    this.THREE=three;const THREE=three;
    this.sim=sim;this.container=container;this.builtVersion=-1;
    this.renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:'high-performance'});
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.75));
    this.renderer.outputColorSpace=THREE.SRGBColorSpace;
    this.renderer.toneMapping=THREE.ACESFilmicToneMapping;this.renderer.toneMappingExposure=1.03;
    this.renderer.shadowMap.enabled=true;this.renderer.shadowMap.type=THREE.PCFSoftShadowMap;
    container.appendChild(this.renderer.domElement);
    this.scene=new THREE.Scene();
    this.scene.background=new THREE.Color(PAL.sky);
    this.scene.fog=new THREE.Fog(PAL.fog,32,63);
    this.camera=new THREE.OrthographicCamera(-10,10,10,-10,.1,100);
    this.camElev=58*Math.PI/180;this.camDist=32;this.camTarget=new THREE.Vector3();
    this.menuCamera=new THREE.OrthographicCamera(-10,10,10,-10,.1,100);
    this.shake=0;this.time=0;this.dustT=0;this.motionRoomVersion=-1;this.artMotion=false;this.artMotionStart=0;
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
    for(let i=0;i<8;i++){const s=new THREE.Mesh(this.geo("spawnPlane",()=>new THREE.RingGeometry(.46,.5,40).rotateX(-Math.PI/2)),new THREE.MeshBasicMaterial({color:PAL.danger,transparent:true,opacity:.8,depthWrite:false,toneMapped:false,side:THREE.DoubleSide}));s.scale.setScalar(1.6);s.visible=false;s.position.y=.1;this.scene.add(s);this.spawnRings.push(s)}
    this.resize();
  }
  geo(k,m){if(!this.geoCache.has(k))this.geoCache.set(k,m());return this.geoCache.get(k)}
  roomGeo(m){const g=m();this.roomDisposables.push(g);return g}
  toon(c,o={}){const THREE=this.THREE;const k=c+'|'+JSON.stringify(o);if(!this.matCache.has(k))this.matCache.set(k,new THREE.MeshToonMaterial({color:c,gradientMap:this.gradient,...o}));return this.matCache.get(k)}
  ink(m,s=1.035,boil=false){const THREE=this.THREE;const o=new THREE.Mesh(m.geometry,this.outlineMat);o.scale.setScalar(s);m.add(o);return o}
  canvasTex(w,h,d){const THREE=this.THREE;const c=document.createElement('canvas');c.width=w;c.height=h;d(c.getContext('2d'),w,h);const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.anisotropy=4;return t}
  initShared(){const THREE=this.THREE;
    const data=new Uint8Array([100,164,218,255]);
    this.gradient=new THREE.DataTexture(data,4,1,THREE.RedFormat);
    this.gradient.minFilter=this.gradient.magFilter=THREE.NearestFilter;this.gradient.needsUpdate=true;
    this.outlineMat=new THREE.MeshBasicMaterial({color:PAL.ink,side:THREE.BackSide});
    this.blobGeo=this.geo('blob',()=>new THREE.CircleGeometry(.5,24).rotateX(-Math.PI/2));
    const shadowTex=this.canvasTex(128,128,g=>{const gr=g.createRadialGradient(64,64,5,64,64,63);gr.addColorStop(0,'rgba(255,255,255,.9)');gr.addColorStop(.60,'rgba(255,255,255,.62)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,128,128)});
    this.blobMat=new THREE.MeshBasicMaterial({map:shadowTex,color:0x17292f,transparent:true,opacity:.63,depthWrite:false});
    this.glowTex=this.canvasTex(128,128,g=>{const gr=g.createRadialGradient(64,64,2,64,64,64);gr.addColorStop(0,'rgba(255,255,255,1)');gr.addColorStop(.35,'rgba(255,255,255,.5)');gr.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=gr;g.fillRect(0,0,128,128)});
    // Soft layered dust. Avoid outlined speech-bubble clouds and star-shaped impacts.
    this.poofTex=this.canvasTex(128,128,g=>{for(const [x,y,r,a] of [[48,76,43,.23],[73,54,46,.31],[83,83,31,.20],[36,42,27,.16]]){const gr=g.createRadialGradient(x,y,0,x,y,r);gr.addColorStop(0,`rgba(170,178,171,${a})`);gr.addColorStop(.55,`rgba(140,151,145,${a*.75})`);gr.addColorStop(1,'rgba(100,111,108,0)');g.fillStyle=gr;g.fillRect(0,0,128,128);}});
    this.swirlTex=this.canvasTex(256,256,g=>{g.translate(128,128);g.strokeStyle='#fff';g.lineWidth=9;g.beginPath();g.arc(0,0,104,0,TAU);g.stroke();g.lineWidth=5;g.setLineDash([18,12]);g.beginPath();g.arc(0,0,80,0,TAU);g.stroke();g.setLineDash([]);g.lineWidth=4;for(let i=0;i<3;i++){g.beginPath();for(let a=0;a<TAU*1.2;a+=.15){const r=18+a*10+i*4,x=Math.cos(a+i*2.1)*r,y=Math.sin(a+i*2.1)*r;a===0?g.moveTo(x,y):g.lineTo(x,y);if(r>70)break}g.stroke()}for(let i=0;i<12;i++){const a=i/12*TAU;g.beginPath();g.moveTo(Math.cos(a)*92,Math.sin(a)*92);g.lineTo(Math.cos(a)*100,Math.sin(a)*100);g.stroke()}});
    this.arcTex=this.canvasTex(32,64,g=>{g.fillStyle='#8bbab6';g.fillRect(0,0,32,64);g.fillStyle='#fff3dc';for(let y=0;y<64;y+=16)g.fillRect(6,y,20,8)});
    this.arcTex.wrapS=this.arcTex.wrapT=THREE.RepeatWrapping;
    this.tagTex=this.canvasTex(128,128,g=>{g.strokeStyle='rgba(168,232,42,.85)';g.lineWidth=8;g.lineCap='round';g.beginPath();g.moveTo(20,90);g.quadraticCurveTo(50,20,80,70);g.quadraticCurveTo(100,100,112,40);g.stroke();g.font='900 44px "Russo One",sans-serif';g.fillStyle='rgba(255,61,138,.8)';g.fillText('7',86,110)});
    this.beltTex=this.canvasTex(128,64,g=>{g.fillStyle='#293c43';g.fillRect(0,0,128,64);g.fillStyle='#54696a';for(let x=0;x<128;x+=32)g.fillRect(x,0,22,64);g.fillStyle='#82928c';for(let x=16;x<128;x+=32){g.fillRect(x-6,20,12,10);g.fillRect(x-3,36,8,8)}});
    this.beltTex.wrapS=THREE.RepeatWrapping;this.beltTex.repeat.set(3,1);
    this.hazardTex=this.canvasTex(128,32,g=>{g.fillStyle='#d7ad6c';g.fillRect(0,0,128,32);g.fillStyle='#263a42';for(let x=-32;x<160;x+=32){g.beginPath();g.moveTo(x,32);g.lineTo(x+16,0);g.lineTo(x+32,0);g.lineTo(x+16,32);g.closePath();g.fill()}});
    this.hazardTex.wrapS=THREE.RepeatWrapping;
    this.signTexCache={};
    this.beltMat=new THREE.MeshToonMaterial({map:this.beltTex,gradientMap:this.gradient});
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
    this.scene.add(new THREE.HemisphereLight(0xe4f0e5,0x596b75,1.12));
    const key=new THREE.DirectionalLight(0xffe6c2,2.0);key.position.set(-7,17,8);key.castShadow=true;
    key.shadow.mapSize.set(2048,2048);key.shadow.camera.left=-20;key.shadow.camera.right=20;key.shadow.camera.top=17;key.shadow.camera.bottom=-17;
    key.shadow.camera.near=1;key.shadow.camera.far=45;key.shadow.bias=-.0002;key.shadow.normalBias=.025;this.scene.add(key);
    const rim=new THREE.DirectionalLight(0x9bd2e5,.72);rim.position.set(6,7,-12);this.scene.add(rim);
    this.coreLight=new THREE.PointLight(PAL.amber,5,6,2);this.scene.add(this.coreLight);
    this.flashLights=[];for(let i=0;i<3;i++){const l=new THREE.PointLight(0xffffff,0,6,2);this.scene.add(l);this.flashLights.push({l,t:0})}
  }
  flash(x,z,c,i=26){let b=this.flashLights[0];for(const f of this.flashLights)if(f.t<b.t)b=f;b.t=1;b.l.color.set(c);b.l.intensity=i*.38;b.l.position.set(x,1.4,z)}
  initPools(){const THREE=this.THREE;
    const N=this.pN=400;
    this.pPos=new Float32Array(N*3);this.pCol=new Float32Array(N*3);this.pVel=new Float32Array(N*3);
    this.pLife=new Float32Array(N);this.pMax=new Float32Array(N);this.pBase=new Float32Array(N*3);this.pHead=0;
    for(let i=0;i<N;i++)this.pPos[i*3+1]=-999;
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(this.pPos,3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color',new THREE.BufferAttribute(this.pCol,3).setUsage(THREE.DynamicDrawUsage));
    this.points=new THREE.Points(g,new THREE.PointsMaterial({size:.10,map:this.glowTex,vertexColors:true,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,sizeAttenuation:true,opacity:.85,toneMapped:false}));
    this.points.frustumCulled=false;this.scene.add(this.points);
    this.sparkPos=new Float32Array(N*6);this.sparkCol=new Float32Array(N*6);
    const sg=new THREE.BufferGeometry();sg.setAttribute('position',new THREE.BufferAttribute(this.sparkPos,3).setUsage(THREE.DynamicDrawUsage));sg.setAttribute('color',new THREE.BufferAttribute(this.sparkCol,3).setUsage(THREE.DynamicDrawUsage));
    this.sparkLines=new THREE.LineSegments(sg,new THREE.LineBasicMaterial({vertexColors:true,transparent:true,opacity:.86,depthWrite:false,toneMapped:false}));this.sparkLines.frustumCulled=false;this.scene.add(this.sparkLines);
    this.beams=[];
    for(let i=0;i<5;i++){
      const m=new THREE.Mesh(this.geo('beam',()=>new THREE.CylinderGeometry(1,1,1,8,1,true)),new THREE.MeshBasicMaterial({map:this.arcTex,transparent:true,opacity:0,blending:THREE.AdditiveBlending,depthWrite:false}));
      m.visible=false;this.scene.add(m);
      const p=this.glowSprite(PAL.acid,.9);p.visible=false;this.scene.add(p);
      this.beams.push({m,pulse:p,t:0,a:null,b:null});
    }
    this.rings=[];for(let i=0;i<10;i++){const s=new THREE.Mesh(this.geo('shockRing',()=>new THREE.RingGeometry(.93,1,48).rotateX(-Math.PI/2)),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,opacity:0,depthWrite:false,toneMapped:false,side:THREE.DoubleSide}));s.visible=false;this.scene.add(s);this.rings.push({m:s,t:0,max:1})}
    this.poofs=[];for(let i=0;i<12;i++){const s=new THREE.Sprite(new THREE.SpriteMaterial({map:this.poofTex,transparent:true,opacity:0,depthWrite:false}));s.visible=false;this.scene.add(s);this.poofs.push({m:s,t:0,max:1,spin:0})}
    this.impacts=[];for(let i=0;i<12;i++){const s=this.glowSprite(0xffffff,.5);s.visible=false;this.scene.add(s);this.impacts.push({m:s,t:0,max:1})}
    this.projPool=[];
    for(let i=0;i<CFG.proj.maxProj;i++){
      const root=new THREE.Group();
      const orb=new THREE.Mesh(this.geo('orb',()=>new THREE.SphereGeometry(CFG.proj.orbR,12,10)),new THREE.MeshBasicMaterial({color:0xffffff,toneMapped:false}));
      const orbGlow=this.glowSprite(0xffffff,.55);orbGlow.material.opacity=.35;
      this.ink(orb,1.20,false);
      const trail=new THREE.Mesh(this.geo('trailPlane',()=>new THREE.PlaneGeometry(.24,.63).rotateX(-Math.PI/2)),new THREE.MeshBasicMaterial({map:this.trailTex,color:0xffffff,transparent:true,depthWrite:false,toneMapped:false,side:THREE.DoubleSide,opacity:.8}));
      const factionMark=new THREE.Mesh(this.geo('factionMark',()=>new THREE.RingGeometry(.29,.335,32).rotateX(-Math.PI/2)),new THREE.MeshBasicMaterial({color:0xffffff,transparent:true,depthWrite:false,toneMapped:false,opacity:.86,side:THREE.DoubleSide}));
      const blastMark=new THREE.Mesh(this.geo('blastMark',()=>new THREE.RingGeometry(CFG.proj.bombAoE-.065,CFG.proj.bombAoE,64).rotateX(-Math.PI/2)),new THREE.MeshBasicMaterial({color:PAL.danger,transparent:true,depthWrite:false,toneMapped:false,opacity:.7,side:THREE.DoubleSide}));
      const ring=new THREE.Mesh(this.geo('fring',()=>new THREE.TorusGeometry(.27,.04,6,20)),new THREE.MeshBasicMaterial({color:PAL.acid,transparent:true,opacity:.95,blending:THREE.AdditiveBlending,depthWrite:false}));
      const bomb=new THREE.Group();
      const bBody=new THREE.Mesh(this.geo('bombBody',()=>new THREE.SphereGeometry(.22,16,12)),this.toon(PAL.iron));this.ink(bBody,1.035,false);
      bomb.add(bBody);for(const y of [-.13,.13])this.cyl(bomb,.215,.215,.065,PAL.steelDk,0,y,0,{n:12});
      const bombBand=this.torus(bomb,.221,.028,PAL.magenta,0,0,0,{rot:[Math.PI/2,0,0],n:20,material:new THREE.MeshBasicMaterial({color:PAL.magenta,toneMapped:false})});
      this.cyl(bomb,.12,.15,.085,PAL.ink,0,.22,0,{n:10});
      const spark=this.glowSprite(PAL.magenta,.4);spark.position.y=.26;bomb.add(spark);
      const drum=new THREE.Group();
      const dBody=new THREE.Mesh(this.geo('drum',()=>new THREE.CylinderGeometry(.42,.42,.8,14)),this.toon(PAL.rustDk));this.ink(dBody,1.05,false);
      const band=new THREE.Mesh(this.geo('drumBand',()=>new THREE.CylinderGeometry(.43,.43,.2,14)),new THREE.MeshToonMaterial({map:this.hazardTex,gradientMap:this.gradient}));
      const cap=new THREE.Mesh(this.geo('drumCap',()=>new THREE.CylinderGeometry(.44,.44,.08,14)),this.toon(PAL.iron));const cap2=cap.clone();cap.position.y=.4;cap2.position.y=-.4;
      drum.add(dBody,band,cap,cap2);
      root.add(orb,orbGlow,ring,bomb,drum,trail,factionMark,blastMark);
      root.visible=false;this.scene.add(root);
      this.projPool.push({root,orb,orbGlow,ring,bomb,bombBand,spark,drum,trail,factionMark,blastMark,usedId:-1});
    }
    this.projMap=new Map();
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
  scrap(x,z,n=14){for(const c of[PAL.steel,PAL.rust,PAL.gold,PAL.ash])this.burst(x,z,c,Math.ceil(n/4),3.4,.7,3.2,.6)}
  beam(ax,az,bx,bz,c){let b=this.beams[0];for(const q of this.beams)if(q.t<b.t)b=q;b.t=1;b.a={x:ax,z:az};b.b={x:bx,z:bz};b.m.material.color.set(c);b.pulse.material.color.set(c);b.m.visible=true;b.pulse.visible=true}
  ring(x,z,c,m=2){let b=this.rings[0];for(const r of this.rings)if(r.t<b.t)b=r;b.t=1;b.max=m;b.m.material.color.set(c);b.m.position.set(x,.045,z);b.m.visible=true}
  poof(x,z,m=1.6,y=.6){let b=this.poofs[0];for(const p of this.poofs)if(p.t<b.t)b=p;b.t=1;b.max=m;b.spin=(Math.random()-.5)*1.4;b.m.position.set(x,y,z);b.m.material.rotation=Math.random()*TAU;b.m.visible=true}
  impact(x,z,c,m=1,y=.8){let b=this.impacts[0];for(const s of this.impacts)if(s.t<b.t)b=s;b.t=1;b.max=m;b.m.material.color.set(c);b.m.position.set(x,y,z);b.m.visible=true}
  // Art kit: one material library, shared bevels, reusable industrial components.
  roundedGeo(w,h,d,r=.09){const THREE=this.THREE;
    const b=Math.min(r*.38,w*.12,h*.12,d*.22),x=w/2-b,y=h/2-b;
    const q=Math.max(.001,Math.min(r-b,x*.8,y*.8));
    return this.geo(`round:${w}:${h}:${d}:${r}`,()=>{
      const s=new THREE.Shape();s.moveTo(-x+q,-y);s.lineTo(x-q,-y);s.quadraticCurveTo(x,-y,x,-y+q);
      s.lineTo(x,y-q);s.quadraticCurveTo(x,y,x-q,y);s.lineTo(-x+q,y);s.quadraticCurveTo(-x,y,-x,y-q);
      s.lineTo(-x,-y+q);s.quadraticCurveTo(-x,-y,-x+q,-y);
      const g=new THREE.ExtrudeGeometry(s,{depth:d-2*b,bevelEnabled:true,bevelThickness:b,bevelSize:b,bevelSegments:2,steps:1,curveSegments:3});
      g.translate(0,0,-d/2+b);return g;
    });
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
  rivet(p,x,y,z,c=PAL.steelDk,axis='z',r=.035){return this.cyl(p,r,r,.025,c,x,y,z,{n:6,rot:axis==='z'?[Math.PI/2,0,0]:axis==='x'?[0,0,Math.PI/2]:[0,0,0]})}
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
    const a=this.w/this.h,s=Math.sin(this.camElev);
    const reserve=this.h<620?.83:.79;
    this.halfH=Math.max((def.hz*s+.33)/reserve,(def.hx+1.2)/(a*.95));
    this.camera.left=-this.halfH*a;this.camera.right=this.halfH*a;this.camera.top=this.halfH;this.camera.bottom=-this.halfH;this.camera.updateProjectionMatrix();
  }

  resize(){this.w=this.container.clientWidth||window.innerWidth;this.h=this.container.clientHeight||window.innerHeight;this.renderer.setSize(this.w,this.h);this.fitCamera(LEVELS[this.sim.room])}
  sync(alpha,rdt,phase='playing'){
    this.time+=rdt;const sim=this.sim,menuMode=phase==='menu';
    if(sim.roomVersion!==this.builtVersion)this.rebuildRoom();
    if(this.motionRoomVersion!==sim.roomVersion){this.resetMotion();this.motionRoomVersion=sim.roomVersion;}
    this.shake=Math.max(0,this.shake-rdt*4);
    const shake=phase==='paused'?0:this.shake;
    // Continuous, damped impact shake instead of independent random jumps each frame.
    const shx=Math.sin(this.time*52)*shake*.065,shz=Math.cos(this.time*43)*shake*.040;
    // Fixed orthographic board keeps WASD and screen-space directions aligned.
    const tx=shx,tz=.05+shz;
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
    if(rdt>0&&this.dustT<=0){this.dustT=1.0;const def=LEVELS[sim.room];
      this.burst((Math.random()*2-1)*def.hx,(Math.random()*2-1)*def.hz,Math.random()<.2?PAL.rustHi:PAL.ash,1,.25,2.6,.5,1.2+Math.random()*2.5)}
    for(const h of sim.heroes){
      const m=this.heroMeshes[h.id];
      const x=h.px+(h.x-h.px)*alpha,z=h.pz+(h.z-h.pz)*alpha;
      const demo=phase==='art'&&this.artMotion?sampleArtGlide(this.time-this.artMotionStart,.90,h.id?1:-1):null;
      m.root.position.set(x+(demo?.offset??0),0,z);
      const dx=h.pdx+(h.dx-h.pdx)*alpha,dz=h.pdz+(h.dz-h.pdz)*alpha;
      m.root.rotation.y=Math.atan2(dx,dz);
      const act=h.active&&h.stun<=0,hot=h.cooldown>0,pc=h.id?PAL.p2:PAL.p1;
      const velocity=demo??(phase==='playing'?sampleHoverVelocity(h,CFG.dt):{vx:0,vz:0});
      updateHoverMotion(m.drive.motion,m.drive.profile,{...velocity,yaw:m.root.rotation.y,time:this.time,seed:h.id*1.7,brace:act?1:0,recoil:h.releaseKick||0,impact:h.catchFlash*.55,stunned:h.stun>0},rdt);
      applyHoverDrive(m);
      // A restrained head reaction, no periodic clownish shaking or squash of metal shells.
      m.head.rotation.z=damp(m.head.rotation.z,-m.drive.motion.roll*.38,18,rdt);
      m.head.rotation.x=damp(m.head.rotation.x,-m.drive.motion.pitch*.32,18,rdt);
      const bt=(this.time+h.id*1.85)%4.7,blink=bt<.16?1-.91*Math.sin(Math.PI*bt/.16)**2:1;
      for(const eye of m.eyes)eye.scale.y=blink;
      for(let i=0;i<m.chargeLeds.length;i++)m.chargeLeds[i].material.color.set(hot?PAL.danger:h.charge>=(i+.5)/3?pc:PAL.steelDk);
      const open=act||!!h.slot||h.catchFlash>.15;
      m.aperture=damp(m.aperture,open?1:0,18,rdt);
      for(const v of m.vanes){const r=.12+m.aperture*.064;v.mesh.position.x=v.x*r;v.mesh.position.y=v.y*r;}
      m.ring.material.color.set(hot?PAL.danger:open?pc:h.id?PAL.p2dk:PAL.p1dk);
      m.disc.material.color.set(hot?PAL.danger:pc);m.devGlow.material.color.set(hot?PAL.danger:pc);
      updateCaptureField(m.fan,act&&!menuMode,h.catchFlash);
      m.disc.material.opacity=.08+.59*m.aperture+h.catchFlash*.18;m.disc.rotation.z+=rdt*(open?1.8:0);
      m.devGlow.material.opacity=hot?.17+.05*Math.sin(this.time*6):open?.18+h.catchFlash*.24:0;
      m.charge.material.uniforms.uFill.value=hot?1-h.cooldown/CFG.hero.overheatTime:h.charge;
      m.charge.material.uniforms.uColor.value.set(hot||h.stun>0||h.failFlash>0?PAL.danger:h.charge<CFG.hero.minActivation?0xd39b64:pc);
      m.charge.material.uniforms.uAlpha.value=h.immunity>0?.62:.95;
      m.stunFx.visible=h.stun>0;
      if(h.stun>0){m.stunFx.children[0].material.opacity=.45+.45*h.stun/CFG.hero.stunTime}
      m.ghost.visible=m.cdRing.visible=!!h.slot&&!menuMode;
      if((h.slot||act||h.manualAim)&&h.stun<=0&&!menuMode){
        m.preview.visible=true;
        const aim=sim.releaseTrace(h);
        const kc=h.slot?(aim.risk?PAL.danger:PAL.gold):pc;
        m.ghost.material.color.set(kc);
        m.preview.rotation.y=Math.atan2(aim.dx,aim.dz)-m.root.rotation.y;
        const t=1-h.releaseT/CFG.hero.releaseDelay;
        updateTrajectorySignal(m.line,{length:aim.length-CFG.hero.deviceOff,offset:CFG.hero.deviceOff,color:kc,alpha:h.slot?1:.55,progress:h.slot?clamp(t,0,1):-1});
        m.ghost.scale.setScalar(.86+clamp(t,0,1)*.14);
        m.cdRing.material.uniforms.uFill.value=clamp(t,0,1);m.cdRing.material.uniforms.uColor.value.set(kc);
      }else m.preview.visible=false;
    }
    const used={shooter:0,shield:0,bomber:0,rammer:0};
    for(const e of sim.enemies){
      const pool=this.enemyPools[e.type];if(used[e.type]>=pool.length)continue;
      const m=pool[used[e.type]++];m.root.visible=!menuMode;
      if(m.boundId!==e.id){m.boundId=e.id;this.resetUnitMotion(m);if(m.shieldArm)m.shieldArm.rotation.x=e.open?-1.15:0;}
      const x=e.px+(e.x-e.px)*alpha,z=e.pz+(e.z-e.pz)*alpha;
      const demo=phase==='art'&&this.artMotion?sampleArtGlide(this.time-this.artMotionStart,e.type==='shooter'?.65:.42,e.id%2?1:-1):null;
      m.root.position.set(x+(demo?.offset??0),0,z);m.root.rotation.y=Math.atan2(e.dx,e.dz);
      for(const fm of m.flashMeshes){if(!fm.userData.ownMat){fm.material=fm.material.clone();fm.userData.ownMat=true}fm.material.emissive.setRGB(e.flash*.38,e.flash*.25,e.flash*.15)}
      const windup=e.state==='aim'?clamp(e.t/CFG.enemy[e.type].telegraph,0,1):0;
      const recoil=e.fireFlash||0;
      const velocity=demo??(phase==='playing'?sampleHoverVelocity(e,CFG.dt):{vx:0,vz:0});
      const ch=e.type==='rammer'&&e.state==='charge';
      const brace=e.state==='telegraph'?clamp(e.t/CFG.enemy.rammer.telegraph,0,1):windup;
      updateHoverMotion(m.drive.motion,m.drive.profile,{...velocity,yaw:m.root.rotation.y,time:this.time,seed:e.id*.97,brace,recoil,impact:e.flash,charge:ch,recover:e.state==='recover'},rdt);
      applyHoverDrive(m);
      // Mechanical recoil belongs to the weapon, not to the entire robot.
      if(m.weapon){
        if(e.type==='shooter')m.weapon.position.z=damp(m.weapon.position.z,.40+windup*.035-recoil*.09,22,rdt);
        else if(e.type==='shield')m.weapon.position.z=damp(m.weapon.position.z,.36-recoil*.065,22,rdt);
        else if(e.type==='bomber')m.weapon.position.y=damp(m.weapon.position.y,.94+windup*.018-recoil*.065,20,rdt);
      }
      m.hpRing.visible=m.hpTrack.visible=e.hp<e.maxHp; m.hpRing.material.uniforms.uFill.value=clamp(e.hp/e.maxHp,0,1);
      if(e.type==='shield'&&m.shieldArm){
        const tg=e.open?-1.15:0;m.shieldArm.rotation.x+=(tg-m.shieldArm.rotation.x)*Math.min(1,rdt*8);
        m.root.userData.openGlow.visible=e.open;
        if(e.open)m.root.userData.openGlow.material.opacity=.4+Math.sin(this.time*8)*.2;
      }
      if(e.type==='rammer'){
        m.strip.visible=e.state==='telegraph';
        if(m.strip.visible)updateTrajectorySignal(m.strip,{length:e.rayLen,width:e.radius*2,alpha:.60+.40*brace,progress:brace});
        if(ch&&phase==='playing'&&Math.random()<1-Math.exp(-12*rdt))this.burst(x-e.dx*.40,z-e.dz*.40,PAL.ash,1,.65,.25,.3,.12);
      }
      m.aim.visible=e.state==='aim';
      if(m.aim.visible){const off=e.radius+.2;updateTrajectorySignal(m.aim,{length:(e.aimLen||5)-off,offset:off,alpha:.56+.44*windup,progress:windup});}
    }
    for(const t in this.enemyPools)for(let i=used[t];i<this.enemyPools[t].length;i++)this.enemyPools[t][i].root.visible=false;
    const seen=new Set(sim.projectiles.map(p=>p.id));
    for(const [id,slot] of this.projMap){if(!seen.has(id)){this.projPool[slot].usedId=-1;this.projPool[slot].root.visible=false;this.projMap.delete(id);}}
    for(const p of sim.projectiles){
      let slot=this.projMap.get(p.id);
      if(slot===undefined){slot=-1;for(let i=0;i<this.projPool.length;i++)if(this.projPool[i].usedId===-1){slot=i;break}if(slot===-1)continue;this.projPool[slot].usedId=p.id;this.projMap.set(p.id,slot)}
      const m=this.projPool[slot];m.root.visible=!menuMode;
      const x=p.px+(p.x-p.px)*alpha,z=p.pz+(p.z-p.pz)*alpha;
      const isOrb=p.kind==='orb',neu=p.faction==='neutral';
      const y=p.kind==='bomb'?.40:p.kind==='barrel'?.45:.64;
      m.root.position.set(x,y,z);
      m.orb.visible=m.orbGlow.visible=isOrb;
      m.ring.visible=isOrb&&(p.faction==='friendly'||neu);
      m.bomb.visible=p.kind==='bomb';m.drum.visible=p.kind==='barrel';
      const color=p.faction==='hostile'?PAL.danger:neu?PAL.hazard:PAL.gold,d=norm(p.vx,p.vz);
      m.trail.visible=isOrb;m.trail.material.color.set(color);m.trail.rotation.y=Math.atan2(d.x,d.z);const trailLength=clamp(len(p.vx,p.vz)*.075,.28,.92);m.trail.scale.set(.72,1,trailLength/.63);m.trail.position.set(-d.x*trailLength*.5,-.015,-d.z*trailLength*.5);
      m.factionMark.visible=!isOrb||neu;m.factionMark.position.y=.035-y;m.factionMark.material.color.set(color);
      m.blastMark.visible=p.kind==='bomb'&&p.fuse<1.25;m.blastMark.position.y=.034-y;m.blastMark.material.color.set(PAL.danger);m.blastMark.material.opacity=.38+clamp(1-p.fuse/1.25,0,1)*.43;
      if(isOrb){
        const col=p.faction==='hostile'?PAL.danger:neu?PAL.hazard:PAL.gold;
        m.orb.material.color.set(col);m.orbGlow.material.color.set(col);
        m.orbGlow.scale.setScalar(neu?.44:.51);m.orbGlow.material.opacity=.50;
        m.orb.scale.setScalar(neu?1.10:1.12);
        m.ring.material.color.set(neu?PAL.hazard:PAL.gold);m.ring.rotation.x=neu?Math.PI/3:Math.PI/2;m.ring.rotation.y=neu?Math.atan2(d.x,d.z):0;m.ring.scale.setScalar(neu?.79:.85+p.combo*.10);
      }else if(p.kind==='bomb'){
        const pulse=1+Math.sin(this.time*(p.fuse<1?14:5))*.035;
        m.bomb.scale.setScalar(1);m.bomb.rotation.y+=rdt*.95;
        m.spark.material.color.set(p.faction==='friendly'?PAL.gold:PAL.danger);m.bombBand.material.color.set(p.faction==='friendly'?PAL.gold:PAL.danger);
        m.spark.scale.setScalar(.41+(pulse-1)*1.3);
      }else{m.drum.rotation.z=Math.PI/2;m.drum.rotation.y=p.spin}
      if(phase==='playing'&&p.kind==='bomb'&&Math.random()<1-Math.exp(-3*rdt)){const tc=p.faction==='hostile'?(p.kind==='bomb'?PAL.magenta:PAL.danger):neu?PAL.hazard:PAL.gold;this.burst(x,z,tc,1,.3,.26,.2,y)}
    }
    const cm=this.coreMesh;cm.root.position.set(sim.core.x,0,sim.core.z);
    const hpF=sim.core.hp/sim.core.max,low=hpF<.3;
    cm.crystal.rotation.y+=rdt*.45;cm.crystal.rotation.x=Math.sin(this.time*.6)*.07;
    cm.crystal.position.y=1.43+Math.sin(this.time*1.6)*.065;
    cm.crystalMat.emissive.set(low?PAL.danger:PAL.amber);
    cm.crystalMat.emissiveIntensity=(low?.48+Math.sin(this.time*10)*.2:.32)+sim.core.flash*.8;
    cm.crystal.scale.set(.85*(1+sim.core.flash*.09),1.35*(1+sim.core.flash*.09),.85*(1+sim.core.flash*.09));
    cm.glow.material.color.set(low?PAL.danger:PAL.amber);
    cm.glow.scale.setScalar(1.72+Math.sin(this.time*2)*.10+sim.core.flash*.55);
    cm.halo.material.color.set(low?PAL.danger:PAL.amber);cm.halo.material.rotation-=rdt*.25;
    cm.ring1.rotation.set(Math.PI/2+.24,this.time*.34,0);
    cm.ring2.rotation.set(Math.PI/2-.37,-this.time*.22,.20);
    cm.orbiters.forEach((s,i)=>{const a=this.time*.9+i/3*TAU;s.position.set(Math.cos(a)*.64,1.43+Math.sin(this.time*2+i)*.12,Math.sin(a)*.64)});
    cm.hpRing.material.uniforms.uFill.value=hpF;cm.hpRing.material.uniforms.uColor.value.set(low?PAL.danger:PAL.amber);
    this.coreLight.position.set(sim.core.x,2.2,sim.core.z);
    this.coreLight.color.set(low?PAL.danger:PAL.amber);
    this.coreLight.intensity=5+Math.sin(this.time*2)*.5+sim.core.flash*7;
    const em=sim.emitter;
    if(em){this.emitterMesh.root.visible=!menuMode;this.emitterMesh.root.position.set(em.x,0,em.z);
      const emMesh=this.emitterMesh;emMesh.root.rotation.y=0;
      const target=em.angle||0,dy=Math.atan2(Math.sin(target-emMesh.turret.rotation.y),Math.cos(target-emMesh.turret.rotation.y));
      emMesh.turret.rotation.y+=damp(0,dy,14,rdt);
      if(em.pulse>0)emMesh.turret.rotation.y=target;
      emMesh.turret.position.x=-Math.sin(emMesh.turret.rotation.y)*em.pulse*.055;
      emMesh.turret.position.z=-Math.cos(emMesh.turret.rotation.y)*em.pulse*.055;
      emMesh.aim.visible=!!em.aim&&!menuMode;
      if(em.aim){const off=CFG.proj.emitterMuzzle,L=Math.max(0,hazardLane(sim,em,em.dx,em.dz)-off),progress=1-clamp(em.t/CFG.proj.emitterWindup,0,1);updateTrajectorySignal(emMesh.aim,{length:L,offset:off,alpha:.65+.35*progress,progress});emMesh.aim.rotation.y=target;emMesh.aim.position.set(em.dx*(off+L*.5),.059,em.dz*(off+L*.5));}
      emMesh.cd.visible=em.active;emMesh.cd.material.uniforms.uFill.value=clamp(1-em.t/em.period,0,1);
      emMesh.ring.material.color.set(em.active?PAL.hazard:PAL.steelDk);emMesh.orb.material.color.set(em.active?PAL.hazard:PAL.iron);
      this.emitterMesh.glow.material.opacity=em.active?((em.aim?.38:.10)+em.pulse*.34):0;this.emitterMesh.orb.scale.setScalar(.78+em.pulse*.28)}else this.emitterMesh.root.visible=false;
    const b=sim.barrel;
    if(b&&!b.inSlot){this.barrelMesh.root.visible=!menuMode;
      const bx=b.px+(b.x-b.px)*alpha,bz=b.pz+(b.z-b.pz)*alpha;
      this.barrelMesh.root.position.set(bx,0,bz);
      const rolling=len(b.vx,b.vz)>CFG.barrel.catchMin;
      this.barrelMesh.body.rotation.x=Math.PI/2;this.barrelMesh.body.rotation.y=b.spin;
      this.barrelMesh.glow.material.opacity=rolling?.5+Math.sin(this.time*8)*.2:0;
    }else this.barrelMesh.root.visible=false;
    for(let i=0;i<this.spawnRings.length;i++){
      const s=sim.spawnQueue[i],r=this.spawnRings[i];
      if(s&&!menuMode&&s.t<=CFG.spawnTelegraph){r.visible=true;r.position.set(s.x,.046,s.z);const t=1-s.t/CFG.spawnTelegraph;r.scale.setScalar(1+t*1.1);r.material.opacity=.38+.46*clamp(t,0,1);r.rotation.y=0}else r.visible=false;
    }
    this.beltTex.offset.x-=rdt*.5;
    if(this.roomGroup)for(const wg of this.roomGroup.children){
      if(wg.userData.wallId!==undefined){const w=sim.walls.find(x=>x.id===wg.userData.wallId);if(w&&w.broken)wg.visible=false}
      if(wg.userData.needle)wg.userData.needle.rotation.z=Math.sin(this.time*2+wg.position.x)*.7;
      if(wg.userData.piston)wg.userData.piston.position.y=(wg.userData.piston.userData.baseY??(wg.userData.piston.userData.baseY=wg.userData.piston.position.y))+Math.sin(this.time*3+wg.position.x)*.12;
      if(wg.userData.sideGear)wg.userData.sideGear.rotation.z+=rdt*1.2;
    }
    if(this.valves)for(let i=0;i<this.valves.length;i++)this.valves[i].rotation.z+=rdt*(i%2?.3:-.3);
    this.updateFx(rdt);
    if(menuMode&&this.w>800){
      const cx=sim.core.x,cz=sim.core.z,cam=this.menuCamera,a=this.w/this.h,H=4.05,W=H*a;
      cam.left=-W;cam.right=W;cam.top=H;cam.bottom=-H;cam.updateProjectionMatrix();
      const tx=cx-W*.48,tz=cz+.62;
      cam.position.set(tx,7.8,tz+15.2);cam.lookAt(tx,.65,tz);
      for(let i=0;i<2;i++){const h=this.heroMeshes[i];h.root.position.set(cx+(i?1.24:-1.24),0,cz+1.55);h.root.rotation.y=i?-.22:.22;h.fan.visible=h.preview.visible=h.stunFx.visible=h.ghost.visible=h.cdRing.visible=false;h.charge.visible=h.baseRing.visible=false;}
      this.renderer.render(this.scene,cam);
    }else{
      for(const h of this.heroMeshes)h.charge.visible=h.baseRing.visible=true;
      this.renderer.render(this.scene,this.camera);
    }
  }
  updateFx(rdt){const THREE=this.THREE;
    for(let i=0;i<this.pN;i++){
      if(this.pLife[i]<=0)continue;
      this.pLife[i]-=rdt;
      if(this.pLife[i]<=0){this.pPos[i*3+1]=-999;this.pCol[i*3]=this.pCol[i*3+1]=this.pCol[i*3+2]=0;continue}
      this.pVel[i*3+1]-=6*rdt;
      this.pPos[i*3]+=this.pVel[i*3]*rdt;this.pPos[i*3+1]+=this.pVel[i*3+1]*rdt;this.pPos[i*3+2]+=this.pVel[i*3+2]*rdt;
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
      b.m.scale.set(.018+b.t*.012,L,.018+b.t*.012);b.m.material.opacity=Math.min(.62,b.t*.95);
      const pt=clamp(1-b.t,0,1);b.pulse.position.set(ax+(bx-ax)*pt,.64,az+(bz-az)*pt);b.pulse.material.opacity=Math.min(.9,b.t*1.5);b.pulse.scale.setScalar(.27);
    }
    for(const r of this.rings){if(r.t<=0){r.m.visible=false;continue}r.t=Math.max(0,r.t-rdt*3.4);r.m.scale.setScalar(r.max*(.25+.75*(1-r.t)));r.m.material.opacity=r.t*.58}
    for(const p of this.poofs){if(p.t<=0){p.m.visible=false;continue}p.t=Math.max(0,p.t-rdt*2.2);p.m.scale.setScalar(p.max*(.5+(1-p.t)*.9));p.m.material.opacity=Math.min(.75,p.t*.8);p.m.material.rotation+=p.spin*rdt;p.m.position.y+=rdt*.5}
    for(const s of this.impacts){if(s.t<=0){s.m.visible=false;continue}s.t=Math.max(0,s.t-rdt*10);s.m.scale.setScalar(s.max*(.45+(1-s.t)*.55));s.m.material.opacity=s.t*.85}
    for(const f of this.flashLights)if(f.t>0){f.t-=rdt*5;f.l.intensity=Math.max(0,f.t)*9}
  }
  setArtMotion(on){this.artMotion=on;this.artMotionStart=this.time;this.resetMotion();}
  resetUnitMotion(m){
    resetHoverMotion(m.drive.motion,m.drive.profile);m.bodyG.scale.set(1,1,1);applyHoverDrive(m);
    if(m.head)m.head.rotation.set(0,0,0);
    if(m.device){m.aperture=0;for(const v of m.vanes){v.mesh.position.x=v.x*.12;v.mesh.position.y=v.y*.12;}m.ghost.visible=m.cdRing.visible=false;}
    if(m.weapon){if(m.type==='shooter')m.weapon.position.z=.40;else if(m.type==='shield')m.weapon.position.z=.36;else if(m.type==='bomber')m.weapon.position.y=.94;}
  }
  resetMotion(){for(const m of this.heroMeshes)this.resetUnitMotion(m);for(const pool of Object.values(this.enemyPools))for(const m of pool){this.resetUnitMotion(m);m.boundId=null;}}
  resetEffects(){
    this.resetMotion();this.motionRoomVersion=-1;
    this.shake=0;this.pLife.fill(0);this.pCol.fill(0);for(let i=0;i<this.pN;i++)this.pPos[i*3+1]=-999;
    for(const group of [this.rings,this.poofs,this.impacts])for(const f of group){f.t=0;f.m.visible=false;}
    for(const b of this.beams){b.t=0;b.m.visible=false;b.pulse.visible=false;}
    for(const f of this.flashLights){f.t=0;f.l.intensity=0;}
    for(const p of this.projPool){p.usedId=-1;p.root.visible=false;}this.projMap.clear();
    for(const pool of Object.values(this.enemyPools))for(const e of pool){e.root.visible=false;e.boundId=null;}
    for(const s of this.spawnRings)s.visible=false;
  }
  addShake(a){this.shake=Math.min(1,this.shake+a)}
}
