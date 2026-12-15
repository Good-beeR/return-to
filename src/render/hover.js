import { ART_PALETTE } from './palette.js';
import { clamp } from '../math.js';
import { rigDrive, rigPortal, RIG_TUNING } from '../rig.js';
import { HOVER_PROFILES, createHoverMotion, resetHoverMotion } from './motion.js';

// Shared magnetic drive kit. Hull, nacelles, exhaust and floor reflection are
// separate layers so the body may bank without tilting the ground indicators.
export function buildHoverDrive(view,THREE,root,body,kind,color){
  // These are visual nacelle dimensions, independent of the motion profiles.
  // Corners stay close to the unchanged circular gameplay footprints.
  const specs={
    hero:      {w:.60,d:.48,x:.29,z:-.025,depth:.46,pod:.20,y:.235,light:0x9bdcd5},
    heroVector:{w:.48,d:.54,x:.27,z:-.035,depth:.58,pod:.18,y:.235,light:0x9bdcd5},
    shooter:   {w:.54,d:.48,x:.30,z:-.025,depth:.46,pod:.22,y:.255,light:0xe9a775},
    shield:    {w:.68,d:.60,x:.35,z:0,depth:.60,pod:.24,y:.205,light:0xe0ba83},
    bomber:    {w:.64,d:.56,x:.32,z:-.025,depth:.51,pod:.24,y:.205,light:0xe3abc5},
    rammer:    {w:.68,d:.62,x:.32,z:-.015,depth:.62,pod:.22,y:.215,light:0xe4b67b}
  };
  const s=specs[kind],profile=HOVER_PROFILES[kind==='heroVector'?'hero':kind],g=new THREE.Group();body.add(g);
  const R=(...a)=>view.round(g,...a);
  R(s.w,.17,s.d,ART_PALETTE.iron,0,s.y,0,{r:.065,shadow:true,ink:1.025});
  R(s.w*.76,.065,s.d*.76,ART_PALETTE.steelDk,0,s.y-.095,0,{r:.035});
  const jets=[],pools=[];
  for(const sign of [-1,1]){
    const x=sign*s.x,pod=new THREE.Group();pod.position.set(x,s.y,s.z);g.add(pod);
    view.round(pod,s.pod,.23,s.depth,ART_PALETTE.ink,0,0,0,{r:.075,shadow:true,ink:1.035});
    view.round(pod,s.pod*.94,.115,s.depth*.94,color,0,.085,0,{r:.042,shadow:true});
    // Recessed side cooling slot and a single luminous status strip.
    view.round(pod,.035,.080,s.depth*.61,ART_PALETTE.steelDk,sign*s.pod*.49,.005,0,{r:.012});
    view.round(pod,.023,.032,s.depth*.38,s.light,sign*(s.pod*.50+.012),.008,0,{r:.009,material:view.flatMat(s.light)});
    view.round(pod,s.pod*.74,.050,s.depth*.73,ART_PALETTE.steelDk,0,-.112,0,{r:.022});
    const stations=kind==='rammer'||kind==='shield'||kind==='heroVector'?[-s.depth*.23,s.depth*.23]:[0];
    for(const z of stations){
      const rr=s.pod*.36,nozzleY=s.y-.142;
      view.cyl(pod,rr*1.15,rr,.056,ART_PALETTE.iron,0,-.137,z,{n:12});
      view.cyl(pod,rr*.76,rr*.76,.028,s.light,0,-.162,z,{n:12,material:view.flatMat(s.light)});
      // Soft fading plume. A single tapered volume, no spinning or flickering sprites.
      const mat=new THREE.ShaderMaterial({transparent:true,depthWrite:false,side:THREE.FrontSide,
        uniforms:{uColor:{value:new THREE.Color(s.light)},uOpacity:{value:.30}},
        vertexShader:`varying vec2 vUv;void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`,
        fragmentShader:`varying vec2 vUv;uniform vec3 uColor;uniform float uOpacity;void main(){float a=pow(clamp(vUv.y,0.,1.),1.8);gl_FragColor=vec4(uColor,a*uOpacity);\n#include <colorspace_fragment>\n}`});
      const jet=new THREE.Mesh(view.geo('hoverPlume',()=>new THREE.CylinderGeometry(.70,1.25,1,16,1,true)),mat);
      jet.position.set(x,nozzleY-.045,s.z+z);g.add(jet);jets.push({mesh:jet,x,z:s.z+z,nozzleY,rr});
      const pool=new THREE.Mesh(view.geo('hoverPool',()=>new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2)),new THREE.MeshBasicMaterial({map:view.glowTex,color:s.light,transparent:true,opacity:.10,depthWrite:false,toneMapped:false}));
      pool.position.set(x,.023,s.z+z);pool.renderOrder=1;pool.scale.set(.42,1,.43);root.add(pool);pools.push(pool);
    }
  }
  const motion=resetHoverMotion(createHoverMotion(),profile);
  return {motion,profile,jets,pools,standard:g};
}
export function applyHoverDrive(model,sim,h,alpha=1){
  const d=model.drive,m=d.motion;model.bodyG.position.y=m.lift;model.bodyG.rotation.x=m.pitch;model.bodyG.rotation.z=m.roll;
  if(d.rig&&sim&&h){
    const r=d.rig,drive=rigDrive(sim,h),portal=rigPortal(sim,h),tracked=drive==='tracks';
    r.tracks.visible=tracked;r.hover.visible=drive==='hover';d.standard.visible=!tracked;
    for(const pool of d.pools)pool.visible=!tracked;
    r.relay.visible=portal==='relay';r.capacitor.visible=portal==='capacitor';
    const windowOpen=h.active&&h.fieldAge<=RIG_TUNING.relayWindow+1e-8;
    r.pulse.color.set(windowOpen?ART_PALETTE.white:h.active?ART_PALETTE.iron:ART_PALETTE.gold);
    r.relay.position.z=windowOpen?.052:0;
    r.cells.color.set(h.slot?(h.releaseT<1?ART_PALETTE.amber:ART_PALETTE.cyan):ART_PALETTE.cyanDk);
    if(tracked){
      const yaw=h.chassisYaw??model.root.rotation.y,prev=h.prevChassisYaw??yaw;
      r.tracks.rotation.y=prev+(yaw-prev)*alpha-model.root.rotation.y;
      // Tracks touch the ground. Keep the impact in the sprung upper hull.
      model.bodyG.position.y=m.lift*.32;
      model.bodyG.rotation.x*=.57;model.bodyG.rotation.z*=.45;
      return;
    }
  }
  for(let i=0;i<d.jets.length;i++){
    const j=d.jets[i],p=d.pools[i];
    // Differential thrust explains the lean: the opposite side/front lifts
    // during acceleration, and switches sides when braking or reversing.
    const side=j.x/(Math.abs(j.x)||1),fore=clamp(j.z/.24,-1,1);
    const power=clamp(m.thrust-side*m.sideThrust*.19-fore*m.forwardThrust*.17,.08,1);
    const height=Math.max(.035,j.nozzleY+m.lift-j.z*m.pitch+j.x*m.roll-.028);
    j.mesh.scale.set(j.rr*(.72+power*.30),height,j.rr*(.72+power*.30));
    j.mesh.position.y=j.nozzleY-height*.5;
    j.mesh.material.uniforms.uOpacity.value=.12+power*.31;
    p.material.opacity=.060+power*.11;p.scale.x=.34+power*.16;p.scale.z=.37+power*.15;
  }
}
