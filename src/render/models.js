import { CFG, PAL } from '../config.js';
import { LEVELS } from '../levels.js';
import { TAU } from '../math.js';
import { buildHoverDrive } from './hover.js';
import { createCaptureField, createTrajectorySignal } from './signals.js';
// Two chassis from the same workshop: a compact armored interceptor and a
// narrow sensor-frame interceptor. All gameplay dimensions remain shared.
function buildAtlasShell(view,THREE,bodyG,col,dk){
  const B=(...a)=>view.round(bodyG,...a);
  B(.69,.61,.58,PAL.iron,0,.49,0,{r:.14,shadow:true,ink:1.04});
  B(.72,.49,.59,col,0,.58,-.025,{r:.14,shadow:true,ink:1.025});
  B(.64,.43,.22,dk,0,.54,.24,{r:.095,shadow:true,ink:1.025});
  B(.54,.40,.12,PAL.iron,0,.54,.348,{r:.07});
  B(.40,.105,.05,PAL.steelDk,0,.35,.386,{r:.026});
  B(.43,.48,.21,dk,0,.54,-.35,{r:.07,ink:1.045});
  B(.28,.25,.045,PAL.iron,0,.56,-.475,{r:.03});
  const chargeLeds=[];
  for(let i=0;i<3;i++)chargeLeds.push(view.box(bodyG,.19,.034,.022,col,0,.64-i*.075,-.503,{material:view.flatMat(col).clone()}));
  const head=new THREE.Group();head.position.y=1.09;bodyG.add(head);
  const H=(...a)=>view.round(head,...a);
  H(.77,.62,.68,PAL.cream,0,0,0,{r:.21,ink:1.035,shadow:true});
  H(.79,.25,.70,col,0,.216,-.025,{r:.135,ink:1.025,shadow:true});
  H(.66,.38,.095,PAL.ink,0,-.045,.33,{r:.12});
  H(.58,.29,.038,0x263e43,0,-.035,.388,{r:.095});
  H(.55,.043,.018,0x52676b,0,.084,.414,{r:.018});
  const eyes=[];
  for(const s of[-1,1]){
    const eye=new THREE.Group();eye.position.set(s*.139,-.022,.42);head.add(eye);
    view.round(eye,.118,.123,.029,0xeaf9ed,0,0,0,{r:.05,material:view.flatMat(0xeaf9ed)});
    view.round(eye,.041,.059,.016,0x22343a,s*.012,-.01,.021,{r:.018,material:view.flatMat(0x22343a)});eyes.push(eye);
    view.cyl(head,.125,.125,.087,PAL.iron,s*.41,-.015,-.015,{rot:[0,0,Math.PI/2],ink:1.05});
    view.cyl(head,.09,.09,.10,col,s*.46,-.015,-.015,{rot:[0,0,Math.PI/2]});
    view.cyl(head,.038,.038,.11,PAL.cream,s*.49,-.015,-.015,{rot:[0,0,Math.PI/2]});
  }
  H(.15,.018,.02,0x6a8583,0,-.15,.412,{r:.006});
  view.decal(head,'01',.32,.16,0,.354,-.015,'#242c30',null,[-Math.PI/2,0,0]);
  H(.32,.13,.035,dk,0,-.02,-.35,{r:.035});
  view.decal(head,'01',.25,.10,0,-.02,-.374,'#f2ead8',null,[0,Math.PI,0]);
  view.link(head,[-.23,.31,-.13],[-.29,.51,-.14],.022,PAL.iron);
  view.sphere(head,.055,col,-.29,.52,-.14,{material:view.flatMat(col)});
  for(const side of[-1,1]){
    B(.17,.30,.40,PAL.iron,side*.36,.56,-.012,{r:.058,shadow:true});
    B(.12,.22,.33,dk,side*.413,.59,-.015,{r:.042});
    for(let j=0;j<2;j++)B(.025,.037,.13,PAL.steel,side*.479,.57+j*.061,-.028,{r:.009});
    view.rivet(bodyG,side*.32,.72,.306,PAL.creamDim,'z',.036);
  }
  return {head,eyes,chargeLeds};
}
function buildVectorShell(view,THREE,bodyG,col,dk){
  const B=(...a)=>view.round(bodyG,...a);
  // Slender load-bearing spine and long side armor, not a scaled Atlas torso.
  B(.49,.64,.50,PAL.iron,0,.57,-.045,{r:.065,shadow:true,ink:1.03});
  B(.54,.56,.47,PAL.cream,0,.64,-.055,{r:.08,shadow:true,ink:1.025});
  B(.56,.42,.20,dk,0,.54,.235,{r:.055,shadow:true});
  B(.52,.39,.11,PAL.iron,0,.54,.35,{r:.055});
  B(.35,.07,.045,PAL.steelDk,0,.335,.384,{r:.018});
  for(const side of[-1,1]){
    B(.12,.53,.42,col,side*.266,.625,-.045,{r:.044,shadow:true,ink:1.025});
    B(.035,.25,.25,dk,side*.333,.66,-.075,{r:.018});
    view.rivet(bodyG,side*.235,.82,.191,PAL.creamDim,'z',.028);
  }
  // The rear battery is vertically keyed to this chassis, with the same three indicators.
  B(.25,.55,.18,dk,0,.605,-.352,{r:.045,shadow:true,ink:1.03});
  B(.17,.29,.035,PAL.iron,0,.64,-.45,{r:.026});
  const chargeLeds=[];
  for(let i=0;i<3;i++)chargeLeds.push(view.box(bodyG,.115,.033,.021,col,0,.724-i*.078,-.478,{material:view.flatMat(col).clone()}));
  view.cyl(bodyG,.13,.15,.13,PAL.iron,0,.965,-.045,{n:10,shadow:true});
  view.cyl(bodyG,.15,.15,.035,PAL.steel,0,1.005,-.045,{n:10});
  const head=new THREE.Group();head.position.set(0,1.305,-.04);bodyG.add(head);
  const H=(...a)=>view.round(head,...a);
  // Tall capsule with a recessed mono-optic and chamfered cyan rails.
  H(.49,.69,.56,PAL.cream,0,.015,0,{r:.095,shadow:true,ink:1.035});
  H(.43,.13,.57,col,0,.298,-.012,{r:.045,shadow:true,ink:1.025});
  H(.35,.39,.075,PAL.ink,0,-.035,.283,{r:.065});
  H(.285,.18,.033,0x263e43,0,-.015,.329,{r:.048});
  for(const side of[-1,1]){
    H(.083,.43,.12,col,side*.225,-.012,.20,{r:.032,shadow:true});
    H(.029,.22,.19,PAL.steelDk,side*.257,-.065,-.022,{r:.011});
    H(.027,.035,.16,PAL.steel,side*.273,.045,-.022,{r:.009});
  }
  const eye=new THREE.Group();eye.position.set(0,-.008,.353);head.add(eye);
  view.round(eye,.215,.084,.023,0xeaf9ed,0,0,0,{r:.025,material:view.flatMat(0xeaf9ed)});
  view.round(eye,.047,.067,.013,0x22343a,0,0,.016,{r:.013,material:view.flatMat(0x22343a)});
  H(.14,.022,.018,dk,0,-.181,.324,{r:.008});
  // A solid rear sensor fin gives the top-down silhouette a swept-back outline.
  // It carries no blinking beacon and does not compete with projectile tells.
  const fin=H(.15,.34,.12,dk,0,.235,-.274,{r:.032,shadow:true});fin.rotation.x=-.24;
  H(.16,.27,.11,col,0,.05,-.30,{r:.03,shadow:true});
  view.decal(head,'02',.25,.12,0,.37,-.014,'#242c30',null,[-Math.PI/2,0,0]);
  H(.24,.12,.026,PAL.iron,0,-.14,-.291,{r:.022});
  view.decal(head,'02',.19,.079,0,-.14,-.31,'#f2ead8',null,[0,Math.PI,0]);
  return {head,eyes:[eye],chargeLeds};
}
export function buildHero(view,THREE,id){
    const col=id?PAL.p2:PAL.p1,dk=id?PAL.p2dk:PAL.p1dk,root=new THREE.Group(),bodyG=new THREE.Group();root.add(bodyG);
    const {head,eyes,chargeLeds}=id?buildVectorShell(view,THREE,bodyG,col,dk):buildAtlasShell(view,THREE,bodyG,col,dk);
    const drive=buildHoverDrive(view,THREE,root,bodyG,id?'heroVector':'hero',dk);
    // Fixed phase coupler. All animated components remain inside the armored collar.
    const device=new THREE.Group();device.position.set(0,.565,.397);bodyG.add(device);
    const n=id?6:28;
    view.cyl(device,.278,.278,.155,PAL.ink,0,0,-.013,{n,rot:[Math.PI/2,0,0],ink:1.025,shadow:true});
    view.cyl(device,.245,.245,.10,PAL.steelDk,0,0,.051,{n,rot:[Math.PI/2,0,0]});
    view.cyl(device,.202,.202,.08,0x1a3039,0,0,.077,{n,rot:[Math.PI/2,0,0]});
    const ring=view.torus(device,.225,.032,col,0,0,.110,{n,material:view.flatMat(col).clone()});
    view.torus(device,.177,.012,PAL.creamDim,0,0,.118,{n});
    const vanes=[];
    for(let i=0;i<4;i++){
      const a=i*TAU/4+Math.PI/4;
      const lug=view.round(device,.091,.101,.078,dk,Math.cos(a)*.25,Math.sin(a)*.25,.04,{r:.017});lug.rotation.z=a-Math.PI/2;
      const vane=view.round(device,.13,.076,.026,PAL.steelDk,Math.cos(a)*.12,Math.sin(a)*.12,.129,{r:.012});vane.rotation.z=a-Math.PI/2;
      vanes.push({mesh:vane,x:Math.cos(a),y:Math.sin(a)});
    }
    const disc=new THREE.Mesh(view.geo('devDisc',()=>new THREE.CircleGeometry(.164,28)),new THREE.MeshBasicMaterial({map:view.swirlTex,color:col,transparent:true,opacity:.08,depthWrite:false,side:THREE.DoubleSide,toneMapped:false}));disc.position.z=.123;device.add(disc);
    const devGlow=view.glowSprite(col,.66);devGlow.position.z=.145;devGlow.material.opacity=0;device.add(devGlow);
    const fan=view.catchSector(col);root.add(fan);
    const charge=view.arcRing(.51,.58,col);charge.position.y=.034;root.add(charge);
    const baseRing=view.part(root,view.geo('heroTrack',()=>new THREE.RingGeometry(.505,.59,48).rotateX(-Math.PI/2)),PAL.ink,0,.029,0,{material:view.flatMat(0x27323a)});
    const preview=new THREE.Group();preview.visible=false;root.add(preview);
    const line=createTrajectorySignal(view,THREE,PAL.gold);preview.add(line);
    const ghost=view.sphere(device,.10,PAL.acid,0,0,.155,{material:new THREE.MeshBasicMaterial({color:PAL.acid,transparent:true,opacity:.9,toneMapped:false})});
    const cdRing=view.arcRing(.278,.303,PAL.acid);cdRing.rotation.x=Math.PI/2;cdRing.position.set(0,0,.17);device.add(cdRing);
    ghost.visible=cdRing.visible=false;
    const shadow=view.blob(CFG.hero.radius*1.05);root.add(shadow);
    // Two floor-level warning segments. No orbiting stars or cartoon stun icon.
    const stunFx=new THREE.Group();stunFx.position.y=.052;stunFx.visible=false;root.add(stunFx);
    const stunMat=new THREE.MeshBasicMaterial({color:PAL.danger,transparent:true,opacity:.9,depthWrite:false,toneMapped:false,side:THREE.DoubleSide});
    for(const angle of [0,Math.PI]){const m=new THREE.Mesh(view.geo('stunSegment',()=>new THREE.RingGeometry(.65,.70,24,1,0,Math.PI*.52).rotateX(-Math.PI/2)),stunMat);m.rotation.y=angle+.73;stunFx.add(m);}
    return{root,bodyG,head,eyes,device,ring,disc,devGlow,fan,charge,baseRing,preview,line,ghost,cdRing,drive,stunFx,chargeLeds,vanes,aperture:0,id};
  }
export function catchSector(view,THREE,col){
    return createCaptureField(view,THREE,col);
  }
export function buildEnemy(view,THREE,type){
    const root=new THREE.Group(),bodyG=new THREE.Group();root.add(bodyG);let shieldArm=null,flashMeshes=[],weapon=null;
    const B=(...a)=>view.round(bodyG,...a),C=(...a)=>view.cyl(bodyG,...a),S=(...a)=>view.sphere(bodyG,...a);
    const hostile=PAL.danger, dark=PAL.iron;
    const eye=(x,y,z,sz=1)=>{
      view.round(bodyG,.25*sz,.20*sz,.07,dark,x,y,z,{r:.055*sz});
      view.round(bodyG,.153*sz,.09*sz,.038,0xffd5a5,x,y,z+.046,{r:.035,material:view.flatMat(0xffd5a5)});
      view.round(bodyG,.053*sz,.087*sz,.025,hostile,x,y,z+.068,{r:.018,material:view.flatMat(hostile)});
      const brow=view.round(bodyG,.21*sz,.036*sz,.04,PAL.ink,x,y+.085*sz,z+.052,{r:.012});brow.rotation.z=x<0?-.24:x>0?.24:-.14;
    };
    if(type==='shooter'){
      // Light scavenger: suspended chassis with an actual magnetic drive.
      C(.29,.26,.23,dark,0,.40,0,{n:8,shadow:true});
      C(.30,.30,.075,PAL.steelDk,0,.49,0,{n:8});
      const h=B(.76,.58,.67,PAL.rust,0,.73,0,{r:.17,ink:1.045,shadow:true});flashMeshes.push(h);
      B(.59,.15,.57,PAL.rustHi,-.03,1.005,-.015,{r:.055});
      B(.55,.30,.10,dark,0,.77,.333,{r:.08});eye(0,.81,.397,1.35);
      weapon=new THREE.Group();weapon.position.set(0,.56,.40);bodyG.add(weapon);
      view.cyl(weapon,.145,.18,.35,PAL.steelDk,0,0,.03,{rot:[Math.PI/2,0,0],shadow:true});
      view.cyl(weapon,.157,.157,.08,PAL.ink,0,0,.22,{rot:[Math.PI/2,0,0]});
      view.cyl(weapon,.092,.092,.09,hostile,0,0,.238,{rot:[Math.PI/2,0,0],material:view.flatMat(hostile)});
      view.torus(weapon,.119,.021,PAL.creamDim,0,0,.265,{n:16});
      for(const s of[-1,1]){C(.11,.11,.07,PAL.iron,s*.38,.73,-.03,{rot:[0,0,Math.PI/2]});view.rivet(bodyG,s*.424,.73,-.03,PAL.steel,'x',.045)}
      view.decal(bodyG,'S1',.23,.12,0,1.09,-.02,'#3b2d26',null,[-Math.PI/2,0,0]);
    }else if(type==='shield'){
      const h=B(.82,.83,.68,PAL.steelDk,0,.63,0,{r:.12,ink:1.04,shadow:true});flashMeshes.push(h);
      B(.88,.19,.73,PAL.rustHi,0,1.04,-.015,{r:.07});B(.63,.24,.055,dark,0,.85,.348,{r:.05});
      eye(-.14,.86,.382,.84);eye(.14,.86,.382,.84);
      B(.44,.35,.13,PAL.iron,0,.60,-.375,{r:.05});view.decal(bodyG,'S2',.29,.14,0,1.15,0,'#343334',null,[-Math.PI/2,0,0]);
      shieldArm=new THREE.Group();shieldArm.position.set(0,.61,.035);bodyG.add(shieldArm);
      // Curved armored face matches the simulation's 140° protected front.
      const arc=CFG.enemy.shield.halfArc*2;
      const plate=view.part(shieldArm,view.geo('shieldSurface',()=>new THREE.CylinderGeometry(.70,.65,.85,16,1,true,-arc/2,arc)),PAL.steel,0,0,0,{material:view.toon(0x778783,{side:THREE.DoubleSide}),shadow:true});
      for(const y of[-.41,.41])view.part(shieldArm,view.geo('shieldRim'+y,()=>new THREE.TorusGeometry(.697,.045,8,24,arc)),PAL.iron,0,y,0,{rot:[Math.PI/2,0,Math.PI/2-arc/2]});
      for(const a of[-.77,0,.77]){const p=new THREE.Group();p.position.set(Math.sin(a)*.69,0,Math.cos(a)*.69);p.rotation.y=a;shieldArm.add(p);view.round(p,.13,.79,.09,PAL.iron,0,0,0,{r:.035});view.round(p,.078,.28,.10,PAL.rustHi,0,.1,.025,{r:.02})}
      view.decal(shieldArm,'//',.30,.18,0,0,.75,'#e1d3ac');
      weapon=new THREE.Group();weapon.position.set(0,.61,.36);bodyG.add(weapon);
      view.cyl(weapon,.11,.14,.27,PAL.iron,0,0,.12,{rot:[Math.PI/2,0,0],n:10});view.torus(weapon,.091,.022,hostile,0,0,.27,{n:16,material:view.flatMat(hostile)});
      const og=view.glowSprite(PAL.acid,.65);og.position.y=1.1;og.visible=false;bodyG.add(og);root.userData.openGlow=og;
    }else if(type==='bomber'){
      const b=B(.85,.76,.76,0x98647a,0,.54,0,{r:.22,ink:1.045,shadow:true});flashMeshes.push(b);
      B(.79,.24,.76,PAL.iron,0,.83,-.025,{r:.09});B(.58,.22,.075,PAL.iron,0,.64,.38,{r:.065});eye(-.14,.64,.43,.84);eye(.14,.64,.43,.84);
      for(const s of[-1,1]){C(.135,.145,.50,PAL.rustDk,s*.36,.51,-.15,{n:10});C(.16,.16,.085,PAL.iron,s*.36,.68,-.15,{n:10})}
      const mortar=new THREE.Group();mortar.position.set(0,.94,-.09);mortar.rotation.x=.50;bodyG.add(mortar);weapon=mortar;
      view.cyl(mortar,.23,.20,.40,PAL.steelDk,0,.15,0,{shadow:true,ink:1.04});view.cyl(mortar,.275,.275,.10,PAL.iron,0,.38,0);view.cyl(mortar,.176,.176,.105,PAL.ink,0,.387,0);view.torus(mortar,.191,.026,PAL.magenta,0,.45,0,{rot:[Math.PI/2,0,0]});
      view.decal(bodyG,'03',.29,.13,0,.45,.398,'#f3d9d2');
    }else{
      const h=B(.88,.52,1.02,0x987d4d,0,.38,-.045,{r:.15,ink:1.045,shadow:true});flashMeshes.push(h);
      B(.73,.18,.68,PAL.rustHi,0,.68,-.105,{r:.06});
      B(.68,.24,.18,PAL.iron,0,.43,.48,{r:.045});eye(-.15,.46,.59,.82);eye(.15,.46,.59,.82);
      B(.90,.24,.23,PAL.steel,0,.23,.62,{r:.055,ink:1.05,shadow:true});
      for(const s of[-1,1]){const horn=B(.20,.25,.33,PAL.creamDim,s*.31,.26,.75,{r:.045});horn.rotation.x=.15}
      for(let i=0;i<3;i++)view.box(bodyG,.12,.028,.45,PAL.iron,-.23+i*.23,.78,-.1);
      view.decal(bodyG,'04',.28,.13,0,.797,-.075,'#e7d8b8',null,[-Math.PI/2,0,0]);
    }
    const drive=buildHoverDrive(view,THREE,root,bodyG,type,({shooter:PAL.rustDk,shield:PAL.steelDk,bomber:PAL.magentaDk,rammer:0x987d4d})[type]);
    root.add(view.blob(CFG.enemy[type].radius*1.07));
    const aim=createTrajectorySignal(view,THREE,PAL.danger);root.add(aim);
    const strip=createTrajectorySignal(view,THREE,PAL.danger,true);root.add(strip);
    const hpTrack=view.part(root,view.geo('enemyHpTrack',()=>new THREE.RingGeometry(.58,.64,32).rotateX(-Math.PI/2)),0x252f35,0,.027,0,{material:view.flatMat(0x252f35)});
    const hpRing=view.arcRing(.585,.634,PAL.danger);hpRing.position.y=.033;root.add(hpRing);hpTrack.visible=hpRing.visible=false;
    return{root,bodyG,flashMeshes,shieldArm,weapon,drive,aim,strip,type,hpTrack,hpRing};
  }
export function buildCore(view,THREE){
    const root=new THREE.Group();const c=(...a)=>view.cyl(root,...a),b=(...a)=>view.round(root,...a);
    c(.86,.90,.22,PAL.ink,0,.11,0,{n:8,shadow:true});c(.85,.85,.15,PAL.steelDk,0,.27,0,{n:8,shadow:true});
    c(.68,.82,.39,PAL.iron,0,.48,0,{n:8,shadow:true,ink:1.025});c(.68,.68,.12,PAL.rustHi,0,.70,0,{n:8});
    c(.56,.56,.13,PAL.ink,0,.79,0,{n:8});c(.46,.46,.15,PAL.steelDk,0,.81,0,{n:8});
    // Three chunky containment clamps, crystal stays visible from every side.
    for(let i=0;i<3;i++){const a=i/3*TAU+.35;const g=new THREE.Group();g.rotation.y=a;root.add(g);view.round(g,.25,.27,.39,PAL.creamDim,0,.62,.61,{r:.06,shadow:true});view.round(g,.14,.43,.19,PAL.iron,0,.97,.56,{r:.04});view.round(g,.19,.13,.24,PAL.rustHi,0,1.16,.52,{r:.035});view.box(g,.10,.045,.02,PAL.amber,0,.72,.825,{material:view.flatMat(PAL.amber)});}
    view.decal(root,'07',.42,.16,0,.46,.776,'#e4d6b8');
    const crystalMat=new THREE.MeshToonMaterial({color:0xefc16b,gradientMap:view.gradient,emissive:PAL.amber,emissiveIntensity:.16});
    const crystal=view.part(root,view.geo('coreGem',()=>new THREE.OctahedronGeometry(.49,0)),PAL.gold,0,1.43,0,{material:crystalMat,scale:[.85,1.35,.85],shadow:true});
    const glow=view.glowSprite(PAL.amber,1.36);glow.position.y=1.43;glow.material.opacity=.11;root.add(glow);
    const halo=new THREE.Sprite(new THREE.SpriteMaterial({map:view.swirlTex,color:PAL.amber,transparent:true,opacity:.045,depthWrite:false}));halo.scale.setScalar(1.7);halo.position.y=1.43;root.add(halo);
    const ring1=view.torus(root,.57,.035,PAL.gold,0,1.43,0,{n:32});const ring2=view.torus(root,.68,.026,PAL.steel,0,1.43,0,{n:32});
    const orbiters=[];for(let i=0;i<3;i++){const s=view.glowSprite(PAL.gold,.16);s.material.opacity=.30;root.add(s);orbiters.push(s)}
    const hpRing=view.arcRing(1.04,1.11,PAL.amber);hpRing.position.y=.045;root.add(hpRing,view.blob(.93));
    return{root,crystal,crystalMat,ring1,ring2,glow,halo,orbiters,hpRing};
  }
export function buildEmitter(view,THREE){
    const root=new THREE.Group();view.cyl(root,.37,.40,.20,PAL.ink,0,.10,0,{n:8,shadow:true});
    view.cyl(root,.34,.39,.25,PAL.steelDk,0,.30,0,{n:8,shadow:true});view.cyl(root,.38,.38,.08,PAL.creamDim,0,.47,0,{n:8});
    const turret=new THREE.Group();turret.position.y=.64;root.add(turret);
    const coil=view.round(turret,.72,.36,.63,PAL.iron,0,0,-.04,{r:.09,ink:1.04,shadow:true});
    view.round(turret,.59,.12,.45,PAL.steel,0,.19,-.1,{r:.045});
    for(const x of [-.25,.25])view.round(turret,.12,.23,.39,PAL.steelDk,x,0,.20,{r:.035});
    view.cyl(turret,.16,.19,.38,PAL.steelDk,0,0,.37,{rot:[Math.PI/2,0,0],n:12,shadow:true});
    view.cyl(turret,.19,.19,.09,PAL.ink,0,0,.57,{rot:[Math.PI/2,0,0],n:12});
    const ring=view.torus(turret,.13,.025,PAL.hazard,0,0,.625,{material:view.flatMat(PAL.hazard).clone(),n:20});
    const orb=view.sphere(turret,.105,PAL.hazard,0,0,.622,{material:view.flatMat(PAL.hazard).clone()});
    const glow=view.glowSprite(PAL.hazard,.55);glow.position.set(0,0,.65);turret.add(glow);
    const cd=view.arcRing(.52,.58,PAL.hazard);cd.position.y=.036;root.add(cd,view.blob(.53));
    const aim=createTrajectorySignal(view,THREE,PAL.hazard);root.add(aim);
    view.decal(root,'HV',.28,.17,0,.27,.425,'#d7c8f5');return{root,turret,ring,orb,glow,cd,coil,aim};
  }
export function buildBarrel(view,THREE){
    const root=new THREE.Group(),body=new THREE.Group();body.position.y=.47;root.add(body);
    view.cyl(body,.40,.40,.85,PAL.rust,0,0,0,{n:16,ink:1.04,shadow:true});
    for(const y of[-.29,.29])view.cyl(body,.435,.435,.10,PAL.iron,0,y,0,{n:16,shadow:true});
    for(const y of[-.44,.44])view.cyl(body,.43,.43,.08,PAL.steelDk,0,y,0,{n:16});
    view.cyl(body,.43,.43,.17,PAL.creamDim,0,0,0,{n:16,material:view.hazardMat});
    view.cyl(body,.075,.075,.035,PAL.ink,.17,.495,.04,{n:8});
    const glow=view.glowSprite(PAL.acid,.95);glow.position.y=.45;glow.material.opacity=0;root.add(glow,view.blob(.52));return{root,body,glow};
  }
