import { ART_PALETTE } from './palette.js';
import { clamp } from '../math.js';
import { getRunNode } from '../run.js';
import { sampleEntityPose, sampleOperationTransport } from '../presentation.js';
import { createCharacterArt, PILOT_INK } from './character-art.js';
import { getOperationPresentation } from '../operation-presentation.js';
import { industrialCassette } from './industrial-kit.js';

// The collector's solid parts fit the existing core collision circle. Signals
// outside that circle are translucent floor paint / the actual defensive field.
function collectorPayload(view,THREE,kind){
  const root=new THREE.Group();root.name='cargo-'+kind;
  view.round(root,.29,.12,.32,ART_PALETTE.iron,0,.06,0,{r:.025,shadow:true});
  if(kind==='power'){
    industrialCassette(view,THREE,root,{w:.285,h:.29,d:.30,color:ART_PALETTE.steelDk,cap:ART_PALETTE.creamDim,stripe:ART_PALETTE.amber,cells:true,y:.045,name:'secured-power-cassette'});
  }else if(kind==='navigation'){
    view.round(root,.25,.16,.25,ART_PALETTE.steel,0,.17,0,{r:.03,shadow:true});
    view.cyl(root,.10,.10,.045,ART_PALETTE.iron,0,.272,0,{n:12});
    view.cyl(root,.064,.064,.049,ART_PALETTE.cyan,0,.278,0,{n:12,material:view.flatMat(ART_PALETTE.cyan)});
  }else if(kind==='repair'){
    view.round(root,.25,.14,.25,ART_PALETTE.cream,0,.15,0,{r:.025,shadow:true});
    view.box(root,.055,.018,.17,ART_PALETTE.acid,0,.23,0);
    view.box(root,.17,.018,.055,ART_PALETTE.acid,0,.23,0);
    for(const x of[-.1,.1])view.round(root,.035,.06,.12,ART_PALETTE.iron,x,.15,.13,{r:.008});
  }else{
    view.round(root,.24,.14,.23,ART_PALETTE.rustHi,0,.15,0,{r:.025,shadow:true});
    view.round(root,.10,.05,.27,ART_PALETTE.steelDk,0,.24,0,{r:.015});
    view.box(root,.27,.045,.065,ART_PALETTE.creamDim,0,.23,0);
  }
  return root;
}

// Two visible rack sockets correspond one-for-one to the shared loadout slots.
// Hidden variants reuse persistent cached geometry; changing equipment does not
// allocate meshes or infer rewards in the render loop.
function collectorUpgrade(view,THREE,id){
  const root=new THREE.Group();root.name='collector-mod-'+id;root.userData.upgradeId=id;
  const art=createCharacterArt(view,THREE),k=art.kit(),mat=art.toon({enamel:true});
  const box=(c,w,h,d,x,y,z,r=.02)=>k.box(c,w,h,d,x,y,z,r);
  box(ART_PALETTE.iron,.29,.075,.24,0,.037,0,.025);
  let head=null,charge=null;
  if(id==='sentry'){
    const p=ART_PALETTE;
    k.cyl(p.steelDk,.115,.145,.081,0,.098,0,{seg:12});
    k.cyl(p.amber,.121,.121,.039,0,.135,0,{seg:12,bev:.009});
    head=new THREE.Group();head.name='collector-return-head';head.position.y=.158;root.add(head);
    const rot=art.kit();
    rot.box(p.ink,.27,.189,.242,0,.084,-.014,.054);
    for(const s of [-1,1]){
      rot.box(p.cream,.089,.161,.24,s*.112,.104,-.021,.034);
      rot.box(p.amber,.093,.055,.092,s*.112,.171,-.061,.014);
    }
    rot.cyl(p.iron,.087,.08,.153,0,.10,.135,{seg:12,r:[Math.PI/2,0,0]});
    rot.tor(p.gold,.077,.022,0,.10,.201,{b:14});
    rot.cyl(p.ink,.057,.057,.037,0,.10,.206,{seg:12,r:[Math.PI/2,0,0]});
    art.solid(head,rot,mat,{line:1.04});
    charge=view.sphere(head,.077,p.cyan,0,.171,-.025,{material:view.flatMat(p.cyan).clone()});
    charge.visible=false;
  }else if(id==='piercer'){
    box(ART_PALETTE.cream,.25,.12,.19,0,.115,-.025,.035);
    box(ART_PALETTE.ink,.10,.10,.31,0,.17,.025,.025);
    box(ART_PALETTE.amber,.055,.055,.32,0,.185,.025,.018);
    k.cyl(ART_PALETTE.creamDim,.060,.060,.055,0,.17,.195,{r:[Math.PI/2,0,0],seg:12});
    k.cyl(ART_PALETTE.ink,.027,.027,.058,0,.17,.198,{r:[Math.PI/2,0,0],seg:10});
  }else if(id==='splitter'){
    box(ART_PALETTE.cream,.24,.14,.18,0,.125,-.025,.04);
    for(const side of[-1,1]){
      box(ART_PALETTE.ink,.078,.09,.26,side*.075,.16,.025,.018);
      box(ART_PALETTE.amber,.039,.037,.24,side*.075,.202,.037,.01);
      box(ART_PALETTE.creamDim,.082,.07,.07,side*.075,.17,.15,.02);
    }
  }else if(id==='radiator'){
    box(0xb87743,.26,.09,.24,0,.10,0,.025);
    for(const x of[-.09,-.03,.03,.09])box(ART_PALETTE.steel,.032,.21,.23,x,.225,0,.012);
    box(ART_PALETTE.cream,.28,.05,.06,0,.16,.12,.014);
  }else{
    box(ART_PALETTE.ink,.31,.29,.10,0,.20,0,.04);
    box(ART_PALETTE.steel,.27,.25,.11,0,.21,.017,.035);
    box(ART_PALETTE.creamDim,.10,.19,.014,0,.23,.08,.015);
    // Both sides are visible as the collector turns; a bare black back looked
    // like an empty socket when the crew arrived facing north.
    box(ART_PALETTE.steel,.27,.25,.025,0,.21,-.055,.012);
    box(ART_PALETTE.creamDim,.10,.19,.014,0,.23,-.075,.012);
    box(ART_PALETTE.amber,.30,.055,.075,0,.105,.061,.018);
  }
  const shell=art.solid(root,k,mat,{line:.95});
  const broken=new THREE.Group();broken.name='spent-armor';broken.visible=false;root.add(broken);
  if(id==='armor_plate'){
    for(const z of[.086,-.087]){
      view.round(broken,.026,.13,.018,ART_PALETTE.ink,-.027,.255,z,{r:.005,rot:[0,0,-.34]});
      view.round(broken,.026,.095,.018,ART_PALETTE.ink,.006,.160,z,{r:.005,rot:[0,0,.40]});
    }
  }
  return {root,broken,shell,head,charge};
}

function collectorShieldGeometry(THREE,wall){
  const geo=new THREE.BufferGeometry();
  geo.setAttribute('position',new THREE.BufferAttribute(new Float32Array(48*6*3),3));
  geo.setAttribute('uv',new THREE.BufferAttribute(new Float32Array(48*6*2),2));
  geo.userData.wall=wall;
  return geo;
}

function collectorSetShieldArc(model,halfAngle){
  if(model.halfAngle===halfAngle)return;
  model.halfAngle=halfAngle;
  for(const geo of [model.wall.geometry,model.rim.geometry]){
    const p=geo.attributes.position.array,uv=geo.attributes.uv.array,wall=geo.userData.wall;let k=0,q=0;
    for(let i=0;i<48;i++){
      const a=-halfAngle+i/48*halfAngle*2,b=-halfAngle+(i+1)/48*halfAngle*2;
      const va=[Math.sin(a),wall?.10:.047,Math.cos(a)],vb=[Math.sin(b),wall?.10:.047,Math.cos(b)];
      const vc=wall?[Math.sin(a),1.32,Math.cos(a)]:[Math.sin(a)*.976,.047,Math.cos(a)*.976];
      const vd=wall?[Math.sin(b),1.32,Math.cos(b)]:[Math.sin(b)*.976,.047,Math.cos(b)*.976];
      for(const v of [va,vb,vc,vc,vb,vd])for(const n of v)p[k++]=n;
      for(const pair of [[i/48,0],[(i+1)/48,0],[i/48,1],[i/48,1],[(i+1)/48,0],[(i+1)/48,1]])for(const n of pair)uv[q++]=n;
    }
    geo.attributes.position.needsUpdate=true;geo.attributes.uv.needsUpdate=true;geo.computeBoundingSphere();
  }
  if(model.ends)for(let i=0;i<2;i++){
    const a=halfAngle*(i?1:-1);model.ends[i].position.set(Math.sin(a),.71,Math.cos(a));
  }
  if(model.turnArrow){const angle=halfAngle-.12;model.turnArrow.position.set(Math.sin(angle),.065,Math.cos(angle));model.turnArrow.rotation.y=angle+Math.PI/2;}
}

export function buildCollector(view,THREE){
  const root=new THREE.Group(),hull=new THREE.Group();root.name='collector';hull.name='collector-solid';root.add(hull);
  const art=createCharacterArt(view,THREE),bodyKit=art.kit(),bodyMaterial=art.toon({enamel:true});
  const {plum,ivory}=PILOT_INK,ochre=0xffb019,belt=0x733554,hub=0xba6379;
  const B=(color,w,h,d,x,y,z,r=.04)=>bodyKit.box(color,w,h,d,x,y,z,r);
  // One continuous belt and two rolling hubs per track. Only the hubs turn.
  const wheels=[];
  for(const s of [-1,1]){
    B(plum,.315,.345,1.08,s*.563,.183,0,.148);
    B(belt,.175,.306,1.095,s*.56,.183,0,.085);
    bodyKit.add(art.roundRect(.943,.256,.128),belt,{p:[s*.723,.181,0],r:[0,s*Math.PI/2,0]});
    for(const z of [-.305,.305]){
      const wheel=new THREE.Group();wheel.position.set(s*.741,.181,z);hull.add(wheel);
      const roller=art.kit();
      roller.cyl(plum,.102,.102,.053,0,0,0,{r:[0,0,Math.PI/2],bev:.009});
      roller.cyl(hub,.082,.082,.022,s*.03,0,0,{r:[0,0,Math.PI/2],bev:.005});
      roller.add(new THREE.CircleGeometry(.025,16),belt,{p:[s*.043,.037,0],r:[0,s*Math.PI/2,0]});
      art.solid(wheel,roller,bodyMaterial,{line:1.04});
      wheels.push(wheel);
    }
  }
  // The wide cream lip visually ties the two boarding pads together. The
  // ochre band wraps around the whole body, including the rear seen on arrival.
  B(plum,1.17,.23,1.05,0,.245,0,.083);
  B(ochre,1.37,.236,1.113,0,.395,0,.048);
  B(ivory,1.445,.121,1.13,0,.517,0,.058);
  const slash=new THREE.Shape();
  slash.moveTo(-.12,-.061);slash.lineTo(-.006,-.061);slash.lineTo(.12,.061);slash.lineTo(.006,.061);
  const band=new THREE.ShapeGeometry(slash);
  for(const s of [-1,1]){
    for(const x of [-.23,0,.23])bodyKit.add(band,plum,{p:[x,.394,s*.558],r:[0,s===1?0:Math.PI,0]});
    for(const z of [-.12,.12])bodyKit.add(band,plum,{p:[s*.686,.394,z],r:[0,s*Math.PI/2,0]});
  }
  B(plum,.78,.095,.135,0,.248,.551,.045);
  B(plum,.78,.095,.135,0,.248,-.551,.045);
  const riderMounts=[];
  for(let id=0;id<2;id++){
    // The local axes match operationRidePoint. The pads stay low under the skids.
    const pad=new THREE.Group();pad.name='collector-rider-'+id;pad.userData.seat=id;pad.position.set(id?-.55:.55,.59,.10);hull.add(pad);
    const seat=art.kit();
    seat.box(plum,.29,.036,.46,0,0,0,.017);
    for(const z of [-.141,.141])seat.add(art.roundRect(.209,.065,.016),id?PILOT_INK.vector:PILOT_INK.atlas,{p:[0,.02,z],r:[-Math.PI/2,0,0]});
    art.solid(pad,seat,bodyMaterial,{line:0});
    riderMounts.push(pad);
  }
  art.solid(hull,bodyKit,bodyMaterial,{line:1.6});

  const rack=new THREE.Group();rack.name='collector-cargo';rack.position.set(0,.60,-.04);root.add(rack);
  const cargo={};
  for(const [kind,x] of [['power',-.16],['navigation',.16]]){
    view.round(rack,.262,.05,.272,belt,x,0,0,{r:.024,material:view.flatMat(belt)});
    const payload=collectorPayload(view,THREE,kind);payload.scale.setScalar(.78);payload.position.set(x,.019,0);payload.visible=false;rack.add(payload);cargo[kind]=payload;
  }
  const scrap=collectorPayload(view,THREE,'scrap');scrap.scale.setScalar(.80);scrap.position.set(0,.63,.24);scrap.visible=false;root.add(scrap);
  const repair=collectorPayload(view,THREE,'repair');repair.scale.setScalar(.80);repair.position.set(0,.63,.24);repair.visible=false;root.add(repair);
  const upgradeBays=[];
  for(let i=0;i<2;i++){
    const bay=new THREE.Group();bay.name='collector-upgrade-bay-'+i;bay.position.set(i?.34:-.34,.61,-.40);root.add(bay);
    const socket=art.kit();
    socket.box(plum,.34,.069,.27,0,0,0,.034);
    socket.box(belt,.225,.03,.19,0,.026,0,.015);
    art.solid(bay,socket,bodyMaterial,{line:0});
    const variants={};for(const id of ['piercer','splitter','radiator','armor_plate','sentry']){const model=collectorUpgrade(view,THREE,id);bay.add(model.root);model.root.visible=false;variants[id]=model;}
    upgradeBays.push({root:bay,variants});
  }

  // A folded yellow boom and its caged work lamp are the vehicle's silhouette.
  // The cradle stays upright as the two links unfold towards the work site.
  const turret=new THREE.Group();turret.position.set(0,.655,-.425);root.add(turret);
  const pivot=art.kit();
  pivot.cyl(plum,.137,.161,.102,0,-.011,0);
  pivot.cyl(ochre,.127,.135,.075,0,.054,0);
  art.solid(turret,pivot,bodyMaterial,{line:1.2});
  const shoulder=new THREE.Group();turret.add(shoulder);
  const boom=art.kit(),across={r:[0,0,Math.PI/2]};
  boom.box(ochre,.16,.46,.145,0,.217,0,.049);
  boom.cyl(plum,.097,.097,.179,0,.073,0,across);
  boom.cyl(ochre,.053,.053,.191,0,.073,0,across);
  art.solid(shoulder,boom,bodyMaterial,{line:1.6});
  const elbow=new THREE.Group();elbow.position.y=.44;shoulder.add(elbow);
  const jib=art.kit();
  jib.box(ochre,.157,.625,.135,0,.298,0,.036);
  jib.box(ivory,.162,.52,.039,0,.348,-.058,.019);
  jib.cyl(plum,.112,.112,.198,0,0,0,across);
  jib.cyl(ochre,.087,.087,.21,0,0,0,across);
  jib.cyl(plum,.037,.037,.222,0,0,0,across);
  art.solid(elbow,jib,bodyMaterial,{line:1.58});
  // The boom obscures the front lip in the overhead camera. Progress now
  // travels along its upper surface from the pivot to the work lamp.
  const gauge=new THREE.Group(),leds=[];
  gauge.position.set(0,.323,-.082);elbow.add(gauge);
  view.round(gauge,.135,.455,.022,plum,0,0,0,{r:.01,material:view.flatMat(plum)});
  for(let i=0;i<5;i++){
    const mat=view.flatMat(ART_PALETTE.steelDk).clone();
    leds.push(view.round(gauge,.097,.063,.015,ART_PALETTE.steelDk,0,(i-2)*.086,-.013,{r:.007,material:mat}));
  }
  const claw=new THREE.Group();claw.name='collector-lamp-cradle';claw.position.y=.60;elbow.add(claw);
  const cage=art.kit();
  cage.cyl(plum,.068,.068,.196,0,0,0,across);
  cage.cyl(ochre,.036,.036,.21,0,0,0,across);
  cage.cyl(plum,.069,.147,.079,0,-.067,0);
  cage.cyl(ivory,.146,.15,.046,0,-.105,0,{bev:.01});
  for(const s of [-1,1]){
    cage.add(art.tube([[s*.125,-.117,0],[s*.124,-.194,0],[s*.083,-.244,0]],.02,8),plum);
  }
  art.solid(claw,cage,bodyMaterial,{line:1.3});
  const energyMat=art.toon({enamel:true,vc:false});
  const lamp=art.inked(art.sph(.118,24,16),energyMat,{line:1.18,cast:false});
  lamp.position.y=-.146;lamp.scale.y=.91;claw.add(lamp);
  const lampGlow=view.glowSprite(ART_PALETTE.gold,1.15);
  lampGlow.name='collector-work-light';lampGlow.position.y=-.215;claw.add(lampGlow);

  const hpRing=view.arcRing(.94,1.005,ART_PALETTE.amber);hpRing.position.y=.038;root.add(hpRing,view.blob(.86));

  const shieldRoot=new THREE.Group();shieldRoot.name='collector-shield';shieldRoot.visible=false;root.add(shieldRoot);
  const shieldPixels=new Uint8Array(64*32*4);
  for(let y=0;y<32;y++)for(let x=0;x<64;x++){
    const line=x%8===0||y%8===0,edge=y<2||y>29,a=line?150:38;
    shieldPixels.set([255,255,255,edge?220:a],(y*64+x)*4);
  }
  const shieldTexture=new THREE.DataTexture(shieldPixels,64,32,THREE.RGBAFormat);shieldTexture.needsUpdate=true;
  shieldTexture.minFilter=shieldTexture.magFilter=THREE.LinearFilter;
  const wall=new THREE.Mesh(collectorShieldGeometry(THREE,true),new THREE.MeshBasicMaterial({map:shieldTexture,color:ART_PALETTE.cyan,transparent:true,opacity:.38,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));
  wall.material.addEventListener('dispose',()=>shieldTexture.dispose());
  const rim=new THREE.Mesh(collectorShieldGeometry(THREE,false),new THREE.MeshBasicMaterial({color:ART_PALETTE.cyan,transparent:true,opacity:.65,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));
  const top=new THREE.Mesh(rim.geometry,new THREE.MeshBasicMaterial({color:ART_PALETTE.cyan,transparent:true,opacity:.40,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));top.position.y=1.27;
  const ends=[];
  for(let i=0;i<2;i++){
    const end=view.cyl(shieldRoot,.009,.009,1.22,ART_PALETTE.cyan,0,.71,0,{n:6,material:new THREE.MeshBasicMaterial({color:ART_PALETTE.cyan,transparent:true,opacity:.75,depthWrite:false,toneMapped:false})});ends.push(end);
  }
  const arrowGeometry=view.geo('collector-shield-turn-arrow',()=>{
    const geometry=new THREE.BufferGeometry();geometry.setAttribute('position',new THREE.Float32BufferAttribute([-.035,0,-.045,.035,0,-.045,0,0,.065],3));return geometry;
  });
  const turnArrow=new THREE.Mesh(arrowGeometry,new THREE.MeshBasicMaterial({color:ART_PALETTE.cream,transparent:true,opacity:.8,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));turnArrow.name='shield-turn-direction';
  shieldRoot.add(wall,rim,top,turnArrow);
  const shield={root:shieldRoot,wall,rim,top,ends,turnArrow,halfAngle:null};collectorSetShieldArc(shield,Math.PI/3);
  return {root,hull,wheels,riderMounts,upgradeBays,rack,cargo,scrap,repair,energyMat,lampGlow,turret,shoulder,elbow,claw,hpRing,gauge,leds,shield};
}

export function updateCollector(view,model,alpha,phase){
  const sim=view.sim,core=sim.core,operation=sim.operation,pose=sampleEntityPose(core,alpha);
  const yaw=Math.atan2(pose.dx??0,pose.dz??1),opPhase=operation?.phase??'setup';
  model.root.position.set(pose.x,0,pose.z);model.root.rotation.y=yaw;
  const elapsed=operation?.elapsed??0,transport=sampleOperationTransport(operation,alpha);
  for(const wheel of model.wheels)wheel.rotation.x=transport.distance/.102;
  const hp=clamp(core.hp/(core.max||1),0,1),color=hp<.3?ART_PALETTE.danger:ART_PALETTE.amber,flash=core.flash||0;
  // The gallery rehearses the same fold and light cues without advancing a job.
  const inspecting=phase==='art'&&view.artView==='collector';
  const cycle=inspecting&&view.artMotion?(view.time-view.artMotionStart)%5.2:0;
  const preview=inspecting&&view.artFx;
  const lighting=inspecting?(preview||cycle>=1&&cycle<3.6):opPhase==='working'&&(phase==='playing'||phase==='paused');
  const lampColor=hp<.3?ART_PALETTE.danger:0xffdc92;
  model.energyMat.color.set(lighting?(hp<.3?ART_PALETTE.danger:PILOT_INK.gleam):0xffbd62);
  model.energyMat.emissive.set(lampColor);model.energyMat.emissiveIntensity=(lighting?.64:.06)+flash*.45;
  model.lampGlow.visible=lighting;model.lampGlow.material.color.set(lampColor);
  model.lampGlow.material.opacity=.49+flash*.18;
  model.hpRing.material.uniforms.uFill.value=hp;model.hpRing.material.uniforms.uColor.value.set(color);
  model.hpRing.visible=phase!=='menu'&&phase!=='art';
  const progress=inspecting?(preview ? .6 : clamp((cycle-1)/2.4,0,1)):clamp(operation?.progress??0,0,1);
  model.gauge.visible=lighting||progress>0;
  for(let i=0;i<model.leds.length;i++)model.leds[i].material.color.set(progress>=(i+1)/5?ART_PALETTE.acid:ART_PALETTE.steelDk);

  const node=getRunNode(sim.run?.currentNodeId,sim.run),secured=!!operation?.cargoSecured;
  for(const part of ['power','navigation'])model.cargo[part].visible=!!sim.run?.parts?.includes(part)||(secured&&node?.reward.part===part);
  for(let i=0;i<model.upgradeBays.length;i++){
    const equipped=sim.run?.loadout?.shared?.[i];
    for(const [id,part] of Object.entries(model.upgradeBays[i].variants)){
      part.root.visible=id===equipped;part.broken.visible=id==='armor_plate'&&operation?.armor?.available===false;
      part.shell.material.color.set(part.broken.visible?0x85818e:0xffffff);
      if(part.head&&part.root.visible){
        const gun=operation?.sentry;
        part.root.visible=sim.run?.act===1;
        part.head.rotation.y=gun?Math.atan2(gun.dx,gun.dz)-yaw:0;
        part.head.rotation.x=-(gun?.flash??0)*.22;
        part.charge.visible=!!gun?.slot||gun?.flash>0;
        part.charge.material.color.set(gun?.flash>0?ART_PALETTE.white:gun?.slot?.relay?ART_PALETTE.gold:ART_PALETTE.cyan);
      }
    }
  }
  const art=getOperationPresentation(sim);
  model.scrap.visible=secured&&art.kind==='scrap';model.repair.visible=secured&&art.kind==='repair';
  const work=inspecting?(preview?1:clamp(Math.min(cycle,4.6-cycle),0,1)):
    opPhase==='working'?clamp(elapsed/.55,0,1):opPhase==='boarding'?1-clamp(elapsed/.65,0,1):0;
  const eased=work*work*(3-2*work),objective=sim.getLevel?.().operation?.objective;
  const targetYaw=objective?Math.atan2(objective.x-pose.x,objective.z-pose.z)-yaw:0;
  // Fold across the deck so the joint and lamp read separately from behind.
  const restYaw=.64;
  model.turret.rotation.y=restYaw+eased*Math.atan2(Math.sin(targetYaw-restYaw),Math.cos(targetYaw-restYaw));
  model.shoulder.rotation.x=-.76+eased*1.01;
  model.elbow.rotation.x=1.87-eased*.8;
  model.claw.rotation.x=-model.shoulder.rotation.x-model.elbow.rotation.x;
  // No wall-clock idle oscillation: a paused authoritative operation freezes.
  model.claw.rotation.y=lighting?Math.sin((inspecting?cycle:(operation.workElapsed??elapsed))*1.8)*.16:0;

  const state=operation?.shield,active=!!state&&state.t>0&&sim.phase==='combat'&&(opPhase==='working'||opPhase==='boarding')&&(phase==='playing'||phase==='paused');
  model.shield.root.visible=active;
  if(active){
    const radius=state.radius??2.2,halfAngle=clamp(state.halfAngle??Math.PI/3,.01,Math.PI);
    collectorSetShieldArc(model.shield,halfAngle);
    model.shield.root.scale.set(radius,1,radius);
    // The rotating collision arc belongs to the simulation. Interpolation only
    // smooths its previous/current authoritative directions, including online.
    const direction=sampleEntityPose({x:0,z:0,dx:state.dx??0,dz:state.dz??1,pdx:state.pdx??state.dx,pdz:state.pdz??state.dz},alpha);
    model.shield.root.rotation.y=Math.atan2(direction.dx,direction.dz)-yaw;
    const fade=clamp(state.t/Math.min(.4,state.duration??8),0,1);
    model.shield.wall.material.opacity=.38*fade;model.shield.rim.material.opacity=.75*fade;model.shield.top.material.opacity=.42*fade;
    for(const end of model.shield.ends)end.material.opacity=.70*fade;
    model.shield.turnArrow.visible=(state.angularSpeed??0)!==0;model.shield.turnArrow.material.opacity=.80*fade;
    const spin=-Math.sign(state.angularSpeed??0),edge=spin*(halfAngle-.12);
    model.shield.turnArrow.position.set(Math.sin(edge),.065,Math.cos(edge));model.shield.turnArrow.rotation.y=edge+spin*Math.PI/2;
    model.shield.root.userData.radius=radius;model.shield.root.userData.halfAngle=halfAngle;
  }
  view.coreLight.position.set(pose.x,1.45,pose.z);view.coreLight.color.set(lampColor);
  view.coreLight.intensity=(lighting?2.45:1.10)+flash*2.7;
}

function operationMaterial(view,THREE,color,opacity){
  const material=new THREE.MeshBasicMaterial({color,transparent:true,opacity,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
  view.roomDisposables.push(material);return material;
}

function operationDisc(view,THREE,parent,radius,color,opacity=.65,stroke=.045){
  const mesh=new THREE.Mesh(view.roomGeo(()=>new THREE.RingGeometry(Math.max(.01,radius-stroke),radius,40).rotateX(-Math.PI/2)),operationMaterial(view,THREE,color,opacity));
  mesh.position.y=.041;parent.add(mesh);return mesh;
}

// Short pad numbers need the whole texture. The long sign decals reserve
// most of their width for text and reduce two digits to a few pixels.
function boardingStencil(view,THREE,pad,seat){
  const paint=operationMaterial(view,THREE,0xffffff,.94);
  paint.map=view.canvasTex(128,96,g=>{
    g.font='400 84px "Russo One",sans-serif';g.textAlign='center';g.textBaseline='middle';
    g.fillStyle='#23182f';g.fillText('0'+(seat+1),65,57,104);
    g.fillStyle=seat?'#a1f7ff':'#ffe6a5';g.fillText('0'+(seat+1),64,51,104);
  });
  view.roomDisposables.push(paint.map);
  return view.flat(pad,1.04,.94,0xffffff,0,.048,0,{rot:[-Math.PI/2,0,0],material:paint});
}

function operationStripe(view,THREE,parent,a,b,width,material){
  const dx=b.x-a.x,dz=b.z-a.z,length=Math.hypot(dx,dz);if(length<.0001)return null;
  const mesh=new THREE.Mesh(view.geo('operation-unit-stripe',()=>new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2)),material);
  mesh.position.set((a.x+b.x)/2,.031,(a.z+b.z)/2);mesh.rotation.y=Math.atan2(dx,dz);mesh.scale.set(width,1,length);parent.add(mesh);return mesh;
}

function operationPath(view,THREE,points){
  const root=new THREE.Group(),material=operationMaterial(view,THREE,ART_PALETTE.creamDim,.38);root.name='collector-drive-path';
  for(let i=1;i<points.length;i++){
    const a=points[i-1],b=points[i],length=Math.hypot(b.x-a.x,b.z-a.z);if(length<.001)continue;
    for(let at=.1;at<length;at+=.62){
      const from=at/length,to=Math.min(at+.28,length)/length;
      operationStripe(view,THREE,root,{x:a.x+(b.x-a.x)*from,z:a.z+(b.z-a.z)*from},{x:a.x+(b.x-a.x)*to,z:a.z+(b.z-a.z)*to},.065,material);
    }
  }
  return root;
}

function operationRelayMarker(view,THREE,anchor){
  const {seat,x,z,radius}=anchor,root=new THREE.Group(),color=seat?ART_PALETTE.p2:ART_PALETTE.p1;
  root.name='power-relay-'+seat;root.position.set(x,0,z);
  const ring=operationDisc(view,THREE,root,radius,color,.9,.09);
  const plate=new THREE.Mesh(view.roomGeo(()=>new THREE.CircleGeometry(radius-.13,12).rotateX(-Math.PI/2)),operationMaterial(view,THREE,ART_PALETTE.ink,.65));
  plate.position.y=.035;root.add(plate);
  const number=boardingStencil(view,THREE,root,seat);
  number.position.x=.32;number.scale.multiplyScalar(.83);
  const bolt=new THREE.Group(),check=new THREE.Group();root.add(bolt,check);
  const stroke=operationMaterial(view,THREE,color,1);
  const draw=(parent,points)=>{
    for(let i=1;i<points.length;i++){
      const [x,z]=points[i-1],[u,v]=points[i];
      operationStripe(view,THREE,parent,{x,z},{x:u,z:v},.14,stroke).position.y=.05;
    }
  };
  draw(bolt,[[-.38,-.54],[-.69,.06],[-.27,-.06],[-.59,.54]]);
  draw(check,[[-.61,-.04],[-.17,.4],[.59,-.41]]);
  return {root,ring,number,bolt,check};
}

function operationClampMarker(view,THREE,anchor,index){
  const root=new THREE.Group();root.name='salvage-clamp-'+anchor.id;root.userData.semantic='salvage-clamp';root.position.set(anchor.x,0,anchor.z);
  // Only the energy field intercepts projectiles. These low mechanical pads
  // are intentionally traversable by robots; no new body collider is implied.
  const radius=anchor.radius??.6;
  view.cyl(root,radius*.79,radius*.82,.065,ART_PALETTE.ink,0,.035,0,{n:8,shadow:true});
  view.cyl(root,radius*.70,radius*.72,.025,ART_PALETTE.steelDk,0,.079,0,{n:8,shadow:true});
  const intact=new THREE.Group();root.add(intact);
  for(const side of[-1,1]){
    view.round(intact,.20,.14,.48,ART_PALETTE.amber,side*.23,.13,0,{r:.045,shadow:true,ink:1.04});
    view.round(intact,.083,.045,.30,ART_PALETTE.cream,side*.17,.217,0,{r:.018});
    for(const z of[-.13,.13])view.cyl(intact,.042,.042,.023,ART_PALETTE.ink,side*.27,.21,z,{n:6});
  }
  view.cyl(intact,.13,.13,.028,ART_PALETTE.ink,0,.113,0,{n:8});
  view.cyl(intact,.092,.092,.032,ART_PALETTE.gold,0,.138,0,{n:8,material:view.flatMat(ART_PALETTE.gold)});
  const ring=operationDisc(view,THREE,root,radius,ART_PALETTE.amber,.8);
  const field=new THREE.Group();field.position.y=.45;field.rotation.x=-view.camElev;intact.add(field);
  const targetMat=operationMaterial(view,THREE,ART_PALETTE.gold,.82);
  view.torus(field,.165,.014,ART_PALETTE.gold,0,0,0,{n:16,material:targetMat});
  for(const side of[-1,1]){
    view.box(field,.058,.020,.014,ART_PALETTE.gold,side*.165,0,0,{material:targetMat});
    view.box(field,.020,.058,.014,ART_PALETTE.gold,0,side*.165,0,{material:targetMat});
  }
  const broken=new THREE.Group();broken.visible=false;root.add(broken);
  for(const side of[-1,1]){const jaw=view.round(broken,.18,.07,.45,ART_PALETTE.steelDk,side*.34,.075,0,{r:.025});jaw.rotation.y=side*.45;}
  const shutters=anchor.id==='stop'?[-1,1].map(side=>{
    const panel=new THREE.Group();root.add(panel);
    view.round(panel,.49,.09,.93,ART_PALETTE.steelDk,0,.147,0,{r:.035});
    for(const z of [-.3,0,.3]){
      const rib=view.box(panel,.3,.025,.095,ART_PALETTE.creamDim,0,.2,z);rib.rotation.y=side*.48;
    }
    return panel;
  }):[];
  const label=view.decal(root,String.fromCharCode(65+index),.43,.30,0,.048,radius+.22,'#ffdc96',null,[-Math.PI/2,0,0]);
  return {id:anchor.id,root,intact,broken,ring,label,shutters};
}

function operationProjectMesh(view,mesh,opacity){
  const source=mesh.material,material=source.clone();
  material.transparent=true;material.opacity=opacity;material.depthWrite=false;
  // Pixel outlines keep the Renderer-owned viewport uniforms when a schematic
  // needs an independent translucent material. Only its opacity is local.
  if(source.uniforms?.uRes){
    material.uniforms.uRes=source.uniforms.uRes;material.uniforms.uPx=source.uniforms.uPx;
    material.uniforms.uOpacity.value=opacity;
  }
  mesh.material=material;mesh.castShadow=false;view.roomDisposables.push(material);
}

function operationSource(view,THREE,kind){
  const root=new THREE.Group();root.name='operation-equipment-'+(kind??'lesson');
  root.userData.semantic=kind??'lesson';
  if(kind==='assembly'){
    const power=collectorPayload(view,THREE,'power'),nav=collectorPayload(view,THREE,'navigation');
    power.position.x=-.19;nav.position.x=.19;root.add(power,nav);
    view.round(root,.66,.035,.40,ART_PALETTE.creamDim,0,.015,0,{r:.025});
  }else if(kind==='repair'){
    const kit=collectorPayload(view,THREE,'repair');root.add(kit);
    for(const x of[-.22,.22]){
      view.round(root,.09,.16,.28,ART_PALETTE.steel,x,.09,0,{r:.025});
      view.box(root,.05,.018,.16,ART_PALETTE.acid,x,.177,0);
    }
  }else if(kind){root.add(collectorPayload(view,THREE,kind));}
  // Schematic above a flush service hatch: deliberately translucent so robots
  // can cross it without implying an unimplemented solid crate collision.
  root.scale.set(2,.65,2);root.position.y=.065;
  root.traverse(mesh=>{
    if(!mesh.isMesh)return;
    operationProjectMesh(view,mesh,.82);
  });
  return root;
}

export function buildOperationMarkers(view,THREE,def){
  const root=new THREE.Group();root.name='operation-markers';
  const anchors=def.operation;if(!anchors)return {root,anchors:null};
  const objective=new THREE.Group();objective.name='salvage-source';objective.position.set(anchors.objective.x,0,anchors.objective.z);root.add(objective);
  const art=getOperationPresentation(view.sim),accent=art.kind==='repair'?ART_PALETTE.acid:art.kind==='navigation'?ART_PALETTE.cyan:ART_PALETTE.amber;
  const sourceRing=operationDisc(view,THREE,objective,.60,accent,.4);
  // A flush hatch is traversable scenery. Its payload is a luminous schematic,
  // not a crate with an unrepresented collision body.
  const sourcePlate=new THREE.Mesh(view.roomGeo(()=>new THREE.CircleGeometry(.49,12).rotateX(-Math.PI/2)),operationMaterial(view,THREE,ART_PALETTE.iron,.72));sourcePlate.position.y=.025;objective.add(sourcePlate);
  const source=operationSource(view,THREE,art.source);objective.add(source);
  const workRing=view.arcRing(.66,.71,accent);workRing.position.y=.039;objective.add(workRing);view.roomDisposables.push(workRing.material);

  const console=new THREE.Group();console.name='operation-console';console.position.set(anchors.console.x,0,anchors.console.z);root.add(console);
  const consoleRing=operationDisc(view,THREE,console,anchors.console.radius,ART_PALETTE.gold,.24);
  view.round(console,.49,.055,.42,ART_PALETTE.iron,0,.04,0,{r:.06});
  view.round(console,.22,.07,.18,ART_PALETTE.steelDk,0,.085,-.025,{r:.025});
  const consoleHead=new THREE.Group();consoleHead.name='collector-work-panel';consoleHead.position.set(0,.32,0);consoleHead.rotation.x=-.76;console.add(consoleHead);
  view.round(consoleHead,.78,.47,.065,ART_PALETTE.cream,0,0,0,{r:.055});
  // Only the low base is opaque. The projected panel remains traversable.
  consoleHead.traverse(mesh=>{if(mesh.isMesh)operationProjectMesh(view,mesh,.36);});
  const screenLine=operationMaterial(view,THREE,0xffffff,.96);
  screenLine.map=view.canvasTex(168,88,g=>{
    g.fillStyle='#ffda8b';g.fillRect(0,0,168,88);
    g.strokeStyle='#352134';g.lineWidth=10;g.lineCap='round';
    g.beginPath();g.arc(45,48,23,-.92,Math.PI+.92);g.stroke();
    g.beginPath();g.moveTo(45,16);g.lineTo(45,40);g.stroke();
    g.fillStyle='#75413a';
    for(let i=0;i<3;i++)g.fillRect(92,23+i*17,54-i*10,8);
  });
  view.roomDisposables.push(screenLine.map);
  view.flat(consoleHead,.70,.37,0xffffff,0,0,.047,{material:screenLine});
  const panelGlow=view.glowSprite(ART_PALETTE.gold,1.85);
  panelGlow.name='console-light';panelGlow.position.set(0,.33,.06);console.add(panelGlow);
  view.roomDisposables.push(panelGlow.material);
  const pads=anchors.boarding.map((anchor,i)=>{
    const pad=new THREE.Group();pad.name='boarding-pad-'+i;pad.position.set(anchor.x,0,anchor.z);root.add(pad);
    const ring=operationDisc(view,THREE,pad,anchor.radius,i?ART_PALETTE.p2:ART_PALETTE.p1,.8,.075);
    const fill=new THREE.Mesh(view.roomGeo(()=>new THREE.CircleGeometry(Math.max(.05,anchor.radius-.08),32).rotateX(-Math.PI/2)),operationMaterial(view,THREE,i?ART_PALETTE.p2:ART_PALETTE.p1,.10));fill.position.y=.033;pad.add(fill);
    const number=boardingStencil(view,THREE,pad,i);
    return {root:pad,ring,fill,number};
  });
  const entry=operationPath(view,THREE,anchors.entryPath??[]),exit=operationPath(view,THREE,anchors.exitPath??[]);root.add(entry,exit);
  const clamps=(anchors.clamps??[]).map((anchor,index)=>operationClampMarker(view,THREE,anchor,index));
  const relays=(anchors.relays??[]).map(anchor=>operationRelayMarker(view,THREE,anchor));
  for(const marker of [...clamps,...relays])root.add(marker.root);
  const rampLights=[];
  if(anchors.shipDock&&relays.length){
    const {x,z}=anchors.shipDock;
    for(let i=0;i<3;i++){
      const light=operationMaterial(view,THREE,ART_PALETTE.amber,.8);
      for(const side of [-1,1]){
        const tip=z+1.25+i*.46;
        const stripe=operationStripe(view,THREE,root,{x,z:tip},{x:x+side*.48,z:tip+.22},.105,light);
        stripe.position.y=.052;
      }
      rampLights.push(light);
    }
  }
  const link=new THREE.Group();link.name='salvage-transfer';root.add(link);
  const transferMat=operationMaterial(view,THREE,ART_PALETTE.amber,.32);
  const start=anchors.dock,end=anchors.objective,length=Math.hypot(end.x-start.x,end.z-start.z);
  if(length>.1){
    const begin=Math.min(.95/length,.5),stop=Math.max(begin,1-.6/length);
    operationStripe(view,THREE,link,{x:start.x+(end.x-start.x)*begin,z:start.z+(end.z-start.z)*begin},{x:start.x+(end.x-start.x)*stop,z:start.z+(end.z-start.z)*stop},.04,transferMat);
  }
  // Flush cable channels give the two separated clamps a visible connection
  // to the same part without introducing an obstacle or a new interaction.
  const cableMat=operationMaterial(view,THREE,ART_PALETTE.ink,.65),wireMat=operationMaterial(view,THREE,ART_PALETTE.amber,.35);
  for(const anchor of [...anchors.clamps??[],...anchors.relays??[]]){
    const mid={x:anchor.x,z:anchors.objective.z};
    for(const [a,b] of [[anchor,mid],[mid,anchors.objective]]){
      operationStripe(view,THREE,link,a,b,.065,cableMat);
      const wire=operationStripe(view,THREE,link,a,b,.018,wireMat);if(wire)wire.position.y=.034;
    }
  }
  // One short flush cable makes the outboard panel belong to this machine.
  // Exact spawn telegraphs already exist; an averaged sector '!' is redundant.
  const panelCable=new THREE.Group();panelCable.name='operation-panel-cable';root.add(panelCable);
  const panelLine=operationMaterial(view,THREE,ART_PALETTE.steelDk,.65);
  operationStripe(view,THREE,panelCable,anchors.console,{x:anchors.dock.x-.65,z:anchors.dock.z},.045,panelLine);
  return {root,anchors,art,objective,source,sourceRing,workRing,console,consoleRing,screenLine,panelGlow,panelCable,pads,entry,exit,link,sectors:{},clamps,relays,rampLights};
}

export function updateOperationMarkers(view,phase){
  const m=view.operationView,op=view.sim.operation;if(!m)return;
  const visible=(phase==='playing'||phase==='paused'||phase==='art'&&view.sim.run?.act===1)&&view.sim.phase==='combat'&&!!op&&!!m.anchors;
  m.root.visible=visible;if(!visible)return;
  const setup=op.phase==='setup',working=op.phase==='working',boarding=op.phase==='boarding';
  m.objective.visible=!!m.art.source&&(setup||working||boarding);m.source.visible=!op.cargoSecured;
  m.sourceRing.material.opacity=working?.60:boarding?.12:.30;m.workRing.visible=working;
  m.workRing.material.uniforms.uFill.value=clamp(op.progress??0,0,1);
  m.console.visible=setup||working||boarding;
  const nearby=setup&&view.sim.heroes.some(h=>Math.hypot(h.x-m.anchors.console.x,h.z-m.anchors.console.z)<=m.anchors.console.radius);
  m.consoleRing.visible=setup;m.consoleRing.material.opacity=nearby?.78:.48;
  m.screenLine.opacity=setup?.96:.11;
  m.panelGlow.visible=setup;m.panelGlow.material.opacity=nearby?.46:.33;
  m.panelCable.visible=m.console.visible;m.link.visible=!!m.art.source&&(setup||working);
  for(const [i,light] of (m.rampLights??[]).entries()){
    light.visible=op.workElapsed>=44&&(working||boarding||op.phase==='departing');
    light.opacity=.62+.35*Math.cos(op.elapsed*6+i*2);
  }
  for(const [seat,marker] of (m.relays??[]).entries()){
    const active=!!op.task?.relays?.[seat]?.active;
    marker.root.visible=setup||working;
    marker.number.visible=marker.bolt.visible=!active;
    marker.check.visible=active;
    const last=op.task?.relays?.[1-seat]?.active;
    marker.ring.material.opacity=active?.28:working?.76+.23*Math.sin(op.elapsed*(last?7:4)):.48;
    marker.ring.scale.setScalar(working&&last&&!active?1.06+.05*Math.cos(op.elapsed*7):1);
  }
  for(const marker of m.clamps){
    const state=op.task?.clamps?.find(clamp=>clamp.id===marker.id),intact=!!state&&state.remainingHits>0;
    marker.root.visible=(setup||working||boarding)&&!!state;
    const targetable=intact&&!state.locked;
    marker.intact.visible=targetable;marker.broken.visible=!intact;
    marker.ring.material.opacity=targetable?.8:.16;marker.ring.material.color.set(targetable?ART_PALETTE.amber:ART_PALETTE.steelDk);
    marker.label.visible=targetable;
    for(const [i,panel] of (marker.shutters??[]).entries()){
      const opening=state?.locked?0:working?clamp((op.elapsed-(state?.openedAt??0))/.38,0,1):1;
      panel.position.set((i?1:-1)*(.26+.49*opening),-.27*opening*opening,0);
      panel.visible=opening<1;
    }
  }
  for(let i=0;i<m.pads.length;i++){
    const pad=m.pads[i],boarded=!!op.boarded?.[i];pad.root.visible=boarding;
    pad.ring.material.opacity=boarded?1:.86;pad.fill.material.opacity=boarded?.38:.12;
    pad.number.visible=!boarded;
  }
  m.entry.visible=op.phase==='arriving';m.exit.visible=op.phase==='departing';
}
