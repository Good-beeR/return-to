import { CFG } from '../config.js';
import { ART_PALETTE } from './palette.js';
import { TAU } from '../math.js';
import { buildHoverDrive } from './hover.js';
import { createCaptureField, createTrajectorySignal, createRepairSignal } from './signals.js';
import { buildCollector } from './collector.js';
import { buildHeroCharacterArt, buildEnemyCharacterArt, createCharacterArt, SCAVENGER_ART, PILOT_INK } from './character-art.js';

function heroPersonalEquipment(view,THREE,parent,id){
  const art=createCharacterArt(view,THREE),variants={},ids=id?['vector_double','vector_long']:['atlas_wide','atlas_long'];
  for(const name of ids){
    const root=new THREE.Group();root.name='personal-mod-'+name;root.userData.upgradeId=name;root.position.set(0,.40,-.32);parent.add(root);
    const k=art.kit(),col=id?ART_PALETTE.p2:ART_PALETTE.p1;
    k.box(ART_PALETTE.iron,.34,.22,.13,0,.12,-.03,.035);
    if(name==='atlas_wide'){
      for(const s of[-1,1]){
        k.box(ART_PALETTE.cream,.11,.21,.17,s*.19,.16,-.015,.035,{r:[0,s*.23,0]});
        k.box(col,.047,.14,.025,s*.20,.17,-.112,.014);
      }
      k.box(ART_PALETTE.steel,.37,.045,.10,0,.265,-.025,.016);
    }else if(name==='atlas_long'){
      for(const s of[-1,1]){
        k.cyl(col,.065,.065,.25,s*.09,.14,-.045,{seg:12,bev:.014});
        for(const y of[.025,.255])k.cyl(ART_PALETTE.cream,.071,.071,.037,s*.09,y,-.045,{seg:12,bev:.008});
      }
      k.box(ART_PALETTE.iron,.31,.05,.15,0,.14,-.045,.018);
    }else if(name==='vector_double'){
      for(const s of[-1,1]){
        k.box(ART_PALETTE.cream,.15,.23,.16,s*.12,.15,-.025,.04);
        k.cyl(ART_PALETTE.ink,.060,.070,.035,s*.12,.13,-.123,{r:[Math.PI/2,0,0],seg:12});
        k.cyl(col,.042,.042,.039,s*.12,.13,-.127,{r:[Math.PI/2,0,0],seg:12});
      }
    }else{
      k.box(ART_PALETTE.cream,.29,.26,.17,0,.16,-.025,.045);
      k.box(col,.22,.047,.18,0,.24,-.025,.018);
      k.cyl(ART_PALETTE.ink,.085,.085,.04,0,.10,-.124,{r:[Math.PI/2,0,0],seg:12});
      k.cyl(col,.061,.061,.043,0,.10,-.127,{r:[Math.PI/2,0,0],seg:12});
    }
    art.solid(root,k,art.toon({rim:.10,rimColor:ART_PALETTE.cream}),{line:1.05});root.visible=false;variants[name]=root;
  }
  return variants;
}

// Attach the tracks to the ground pose, the grav skids to the sprung hull,
// and both portal fittings to the recoiling collar. Each painted assembly
// is baked into a single outlined mesh, independent of the pilot's backpack.
function heroRigEquipment(view,THREE,root,body,device,id){
  const p=ART_PALETTE,col=id?p.p2:p.p1,dk=id?p.p2dk:p.p1dk;
  const art=createCharacterArt(view,THREE),mat=art.toon({rim:.10,rimColor:p.cream});
  const group=(parent,name)=>{
    const g=new THREE.Group();g.name='rig-'+name;g.userData.upgradeId=name;
    g.visible=false;parent.add(g);return g;
  };
  const tracks=group(root,'tracks'),hover=group(body,'hover');
  const relay=group(device,'relay'),capacitor=group(device,'capacitor');
  const t=art.kit(),v=art.kit(),r=art.kit(),c=art.kit();
  t.box(p.iron,.64,.18,.51,0,.177,0,.06);
  t.cyl(dk,.29,.26,.085,0,.27,0,{seg:16});
  t.box(p.ink,.46,.085,.12,0,.176,.28,.03);
  for(const s of [-1,1]){
    // Broad dark belts with steel shoes, countersunk bogies and a bright
    // nose stripe so reverse travel remains readable under a turned turret.
    const x=s*.325;
    t.box(p.ink,.203,.256,.684,x,.157,0,.094);
    for(const z of [-.209,0,.209]){
      t.cyl(p.steelDk,.091,.091,.042,s*.417,.152,z,{seg:12,r:[0,0,Math.PI/2]});
      t.cyl(z>0?col:p.iron,.051,.051,.032,s*.432,.152,z,{seg:8,r:[0,0,Math.PI/2]});
    }
    for(const z of [-.25,-.15,-.05,.05,.15,.25])
      t.box(p.iron,.212,.04,.055,x,.276,z,.012,{seg:1});
    t.box(dk,.17,.069,.365,x,.305,-.033,.025);
    t.box(col,.179,.046,.169,x,.322,.127,.016);
    t.box(p.cream,.155,.069,.05,x,.185,.338,.018);
    t.box(p.gold,.22,.036,.060,s*.094,.226,.329,.012,{r:[0,s*.46,0]});
    // Swept outboard skates with a turquoise ceramic exhaust lip.
    const sweep={r:[0,-s*.29,0]};
    v.box(p.ink,.148,.156,.53,s*.374,.222,-.023,.055,sweep);
    v.box(col,.136,.075,.49,s*.374,.294,-.026,.03,sweep);
    v.box(p.cream,.146,.047,.094,s*.414,.318,-.163,.016,sweep);
    v.box(p.cyan,.156,.045,.477,s*.378,.166,-.042,.018,sweep);
    v.cyl(p.iron,.071,.089,.092,s*.424,.223,-.262,{seg:12,r:[Math.PI/2,-s*.29,0]});
    v.cyl(p.cyan,.052,.052,.04,s*.438,.223,-.304,{seg:12,r:[Math.PI/2,-s*.29,0]});
    // Two hooked relay contacts flank the intake. The capacitor instead
    // carries a pair of steel-banded storage cells with copper end caps.
    r.box(p.iron,.112,.157,.14,s*.265,.045,.04,.03);
    r.box(p.cream,.083,.231,.105,s*.311,.113,.087,.033,{r:[0,0,-s*.35]});
    r.box(p.amber,.091,.067,.16,s*.346,.203,.114,.022);
    c.box(p.ink,.141,.217,.138,s*.279,.004,.046,.04);
    c.cyl(dk,.09,.09,.304,s*.3,0,.081,{seg:12});
    for(const y of [-.15,.15])c.cyl(p.cream,.096,.096,.056,s*.3,y,.081,{seg:12,bev:.011});
    c.cyl(p.amber,.052,.052,.025,s*.3,.185,.081,{seg:12,bev:.006});
    for(const y of [-.075,.075])c.cyl(p.steel,.093,.093,.023,s*.3,y,.081,{seg:12,bev:.005});
  }
  for(const [part,k] of [[tracks,t],[hover,v],[relay,r],[capacitor,c]])art.solid(part,k,mat,{line:1.04});
  const pulse=view.flatMat(p.gold).clone(),cells=view.flatMat(p.cyan).clone();
  for(const s of [-1,1]){
    view.round(relay,.062,.047,.049,p.gold,s*.346,.205,.199,{r:.012,material:pulse});
    view.cyl(capacitor,.094,.094,.087,p.cyan,s*.3,0,.081,{n:12,material:cells});
  }
  return {tracks,hover,relay,capacitor,pulse,cells};
}

function heroBoostPresentation(view,THREE,root){
  const group=new THREE.Group();group.name='vector-directional-thrust';group.visible=false;root.add(group);
  const material=new THREE.MeshBasicMaterial({map:view.trailTex,color:ART_PALETTE.cyan,transparent:true,opacity:.50,depthWrite:false,side:THREE.DoubleSide,toneMapped:false});
  const jets=[];
  for(const x of[-.23,.23]){
    const streak=new THREE.Mesh(view.geo('boost-streak',()=>new THREE.PlaneGeometry(1,1).rotateX(Math.PI/2)),material);
    streak.position.set(x,.17,-.52);streak.scale.set(.13,1,.62);group.add(streak);jets.push(streak);
  }
  return {root:group,jets,material};
}

// Model factories compose art, the existing hover rig and authoritative signals.
// Local +Z is always forward. No pose here changes movement or collision rules.
export function buildHero(view,THREE,id){
    // Visual contract for replacement art: root is the floor-space collider
    // centre, local +Z is forward; bodyG alone receives cosmetic hover/lean.
    // Device/field/shot markers follow the existing presentation handles below.
    // Mesh size and attachment changes must not rewrite CFG or simulation pose.
    const col=id?ART_PALETTE.p2:ART_PALETTE.p1,dk=id?ART_PALETTE.p2dk:ART_PALETTE.p1dk,root=new THREE.Group(),bodyG=new THREE.Group();root.add(bodyG);
    const shell=buildHeroCharacterArt(view,THREE,id,bodyG);
    const {head,eyes,chargeLeds}=shell;
    const drive=buildHoverDrive(view,THREE,root,bodyG,id?'heroVector':'hero',dk);
    // The short recoil starts here. Aim, capture and shot origins stay on root.
    const device=new THREE.Group();device.position.set(0,.565,.397);bodyG.add(device);
    device.userData.restZ=device.position.z;
    // Align the hexagonal shell with the opening. The bright tab marks the top
    // even when seen from the overhead camera.
    const n=id?6:32,rot=[Math.PI/2,id?Math.PI/6:0,0],ink=PILOT_INK.plum;
    view.cyl(device,.28,.28,.18,ink,0,0,.014,{n,rot,material:view.flatMat(ink),shadow:true});
    view.cyl(device,.26,.26,.108,ink,0,0,.063,{n,rot,material:view.flatMat(ink)});
    const rim=view.geo('pilot-rim-'+n,()=>new THREE.RingGeometry(.19,.26,n));
    const ring=view.part(device,rim,col,0,0,.147,{material:view.flatMat(col).clone()});
    view.box(device,.079,.062,.047,PILOT_INK.ivory,0,id?.19:.22,.13,{material:view.flatMat(PILOT_INK.ivory)});
    // The four sliding leaves share one silhouette. The rim masks the outer
    // ends as they retract, leaving the charged centre completely clear.
    const leaf=view.geo('portal-leaf',()=>{
      const shape=new THREE.Shape();
      shape.absarc(0,-.12,.18,Math.PI*.25+.025,Math.PI*.75-.025,false);
      shape.lineTo(-.055,-.10);shape.lineTo(.018,-.064);
      return new THREE.ShapeGeometry(shape,8);
    });
    const vanes=[];
    for(let i=0;i<4;i++){
      const a=i*TAU/4+Math.PI/4;
      const vane=view.part(device,leaf,PILOT_INK.joint,Math.cos(a)*.12,Math.sin(a)*.12,.129,{material:view.flatMat(PILOT_INK.joint)});
      vane.rotation.z=a-Math.PI/2;
      vanes.push({mesh:vane,x:Math.cos(a),y:Math.sin(a)});
    }
    const disc=new THREE.Mesh(view.geo('devDisc',()=>new THREE.CircleGeometry(.164,28)),new THREE.MeshBasicMaterial({map:view.swirlTex,color:col,transparent:true,opacity:.08,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));disc.position.z=.123;device.add(disc);
    const devGlow=view.glowSprite(col,.66);devGlow.position.z=.145;devGlow.material.opacity=0;device.add(devGlow);
    const fan=view.catchSector(col);root.add(fan);
    const charge=view.arcRing(.51,.58,col);charge.position.y=.034;root.add(charge);
    const baseRing=view.part(root,view.geo('heroTrack',()=>new THREE.RingGeometry(.505,.59,48).rotateX(-Math.PI/2)),ART_PALETTE.ink,0,.029,0,{material:view.flatMat(0x31273e)});
    const preview=new THREE.Group();preview.visible=false;root.add(preview);
    const line=createTrajectorySignal(view,THREE,ART_PALETTE.gold);preview.add(line);
    const secondaryPreview=new THREE.Group();preview.add(secondaryPreview);
    const secondaryLine=createTrajectorySignal(view,THREE,ART_PALETTE.gold);secondaryPreview.add(secondaryLine);secondaryPreview.visible=false;
    const equipment=heroPersonalEquipment(view,THREE,bodyG,id),boost=heroBoostPresentation(view,THREE,root);
    drive.rig=heroRigEquipment(view,THREE,root,bodyG,device,id);
    const repair=createRepairSignal(view,THREE);root.add(repair.root);
    const ghost=view.sphere(device,.10,ART_PALETTE.acid,0,0,.155,{material:new THREE.MeshBasicMaterial({color:ART_PALETTE.acid,transparent:true,opacity:.9,toneMapped:false})});
    const cdRing=view.arcRing(.278,.303,ART_PALETTE.acid);cdRing.rotation.x=Math.PI/2;cdRing.position.set(0,0,.17);device.add(cdRing);
    ghost.visible=cdRing.visible=false;
    const shadow=view.blob(CFG.hero.radius*1.05);root.add(shadow);
    // Two floor-level warning segments. No orbiting stars or cartoon stun icon.
    const stunFx=new THREE.Group();stunFx.position.y=.052;stunFx.visible=false;root.add(stunFx);
    const stunMat=new THREE.MeshBasicMaterial({color:ART_PALETTE.danger,transparent:true,opacity:.9,depthWrite:false,toneMapped:false,side:THREE.DoubleSide});
    for(const angle of [0,Math.PI]){const m=new THREE.Mesh(view.geo('stunSegment',()=>new THREE.RingGeometry(.65,.70,24,1,0,Math.PI*.52).rotateX(-Math.PI/2)),stunMat);m.rotation.y=angle+.73;stunFx.add(m);}
    return{...shell,root,bodyG,head,eyes,device,ring,disc,devGlow,fan,charge,baseRing,preview,line,secondaryPreview,secondaryLine,equipment,boost,ghost,cdRing,drive,stunFx,chargeLeds,vanes,repair,downed:false,aperture:0,id};
  }
export function catchSector(view,THREE,col){return createCaptureField(view,THREE,col);}

export function buildEnemy(view,THREE,type){
  const root=new THREE.Group(),bodyG=new THREE.Group();root.add(bodyG);
  root.name='scavenger-'+type;bodyG.name='scavenger-body';root.userData.faction='scavengers';
  const art=buildEnemyCharacterArt(view,THREE,type,bodyG,root);
  const drive=buildHoverDrive(view,THREE,root,bodyG,type,({shooter:0x9b3a2a,shield:0x684364,bomber:0x963556,rammer:0x7d1f2e})[type]);
  root.add(view.blob(CFG.enemy[type].radius*1.07));
  const aim=createTrajectorySignal(view,THREE,ART_PALETTE.danger);root.add(aim);
  const strip=createTrajectorySignal(view,THREE,ART_PALETTE.danger,true);root.add(strip);
  const hpTrack=view.part(root,view.geo('enemyHpTrack',()=>new THREE.RingGeometry(.58,.64,32).rotateX(-Math.PI/2)),0x30263a,0,.027,0,{material:view.flatMat(0x30263a)});
  const hpRing=view.arcRing(.585,.634,ART_PALETTE.danger);hpRing.position.y=.033;root.add(hpRing);hpTrack.visible=hpRing.visible=false;
  return {...art,root,bodyG,drive,aim,strip,type,hpTrack,hpRing};
}

export function buildCore(view,THREE){return buildCollector(view,THREE);}
export function buildEmitter(view,THREE){
    const root=new THREE.Group();view.cyl(root,.37,.40,.20,ART_PALETTE.ink,0,.10,0,{n:8,shadow:true});
    view.cyl(root,.34,.39,.25,ART_PALETTE.steelDk,0,.30,0,{n:8,shadow:true});view.cyl(root,.38,.38,.08,ART_PALETTE.creamDim,0,.47,0,{n:8});
    const turret=new THREE.Group();turret.position.y=.64;root.add(turret);
    const coil=view.round(turret,.72,.36,.63,ART_PALETTE.iron,0,0,-.04,{r:.09,ink:1.04,shadow:true});
    view.round(turret,.59,.12,.45,ART_PALETTE.steel,0,.19,-.1,{r:.045});
    for(const x of [-.25,.25])view.round(turret,.12,.23,.39,ART_PALETTE.steelDk,x,0,.20,{r:.035});
    view.cyl(turret,.16,.19,.38,ART_PALETTE.steelDk,0,0,.37,{rot:[Math.PI/2,0,0],n:12,shadow:true});
    view.cyl(turret,.19,.19,.09,ART_PALETTE.ink,0,0,.57,{rot:[Math.PI/2,0,0],n:12});
    const ring=view.torus(turret,.13,.025,ART_PALETTE.hazard,0,0,.625,{material:view.flatMat(ART_PALETTE.hazard).clone(),n:20});
    const orb=view.sphere(turret,.105,ART_PALETTE.hazard,0,0,.622,{material:view.flatMat(ART_PALETTE.hazard).clone()});
    const glow=view.glowSprite(ART_PALETTE.hazard,.55);glow.position.set(0,0,.65);turret.add(glow);
    const cd=view.arcRing(.52,.58,ART_PALETTE.hazard);cd.position.y=.036;root.add(cd,view.blob(.53));
    const aim=createTrajectorySignal(view,THREE,ART_PALETTE.hazard);root.add(aim);
    view.decal(root,'HV',.28,.17,0,.27,.425,'#e3d6fa');return{root,turret,ring,orb,glow,cd,coil,aim};
  }
export function buildBarrel(view,THREE){
  const root=new THREE.Group(),body=new THREE.Group();body.position.y=.47;root.add(body);
  const {kit,solid,toon}=createCharacterArt(view,THREE),A=SCAVENGER_ART,k=kit(),mat=toon({rim:.20,rimColor:0xffd9b0});
  k.cyl(A.rust,.40,.40,.82,0,0,0,{bev:.04,seg:20});
  for(const y of[-.23,.23])k.tor(0x8a4a2e,.401,.026,0,y,0,{r:[Math.PI/2,0,0],b:24});
  for(const s of[-1,1]){
    k.cyl(A.iron,.43,.43,.075,0,s*.41,0,{seg:20});k.cyl(A.steelD,.29,.29,.025,0,s*.454,0,{seg:16});
    k.box(A.steel,.28,.026,.065,0,s*.477,0,.01);
    for(let i=0;i<6;i++){const a=i/6*TAU;k.sph(A.steel,.028,Math.cos(a)*.35,s*.455,Math.sin(a)*.35,{ws:8,hs:6})}
  }
  for(let i=0;i<16;i++){const a=i/16*TAU;k.box(i%2?A.dark:0xf0b03a,.16,.25,.028,Math.sin(a)*.401,0,Math.cos(a)*.401,.006,{r:[0,a,0]})}
  solid(body,k,mat,{line:1.55});
  const glow=view.glowSprite(ART_PALETTE.acid,.95);glow.position.y=.45;glow.material.opacity=0;root.add(glow,view.blob(.52));
  return {root,body,glow};
}
