import { PAL } from '../config.js';
import { clamp } from '../math.js';
import { HOVER_PROFILES, createHoverMotion, resetHoverMotion } from './motion.js';

// Shared magnetic drive kit. Hull, nacelles, exhaust and floor reflection are
// separate layers so the body may bank without tilting the ground indicators.
export function buildHoverDrive(view,THREE,root,body,kind,color){
  const specs={
    hero:    {w:.62,d:.54,x:.35,z:-.065,depth:.55,pod:.25,y:.235,light:0x9bdcd5},
    heroVector:{w:.48,d:.66,x:.32,z:-.08,depth:.76,pod:.19,y:.235,light:0x9bdcd5},
    shooter: {w:.54,d:.52,x:.34,z:-.045,depth:.49,pod:.25,y:.255,light:0xe9a775},
    shield:  {w:.72,d:.66,x:.365,z:0,depth:.65,pod:.27,y:.205,light:0xe0ba83},
    bomber:  {w:.66,d:.61,x:.345,z:-.045,depth:.55,pod:.27,y:.205,light:0xe3abc5},
    rammer:  {w:.72,d:.82,x:.41,z:-.03,depth:.92,pod:.25,y:.215,light:0xe4b67b}
  };
  const s=specs[kind],profile=HOVER_PROFILES[kind==='heroVector'?'hero':kind],g=new THREE.Group();body.add(g);
  const R=(...a)=>view.round(g,...a);
  R(s.w,.17,s.d,PAL.iron,0,s.y,0,{r:.065,shadow:true,ink:1.025});
  R(s.w*.76,.065,s.d*.76,PAL.steelDk,0,s.y-.095,0,{r:.035});
  const jets=[],pools=[];
  for(const sign of [-1,1]){
    const x=sign*s.x,pod=new THREE.Group();pod.position.set(x,s.y,s.z);g.add(pod);
    view.round(pod,s.pod,.23,s.depth,PAL.ink,0,0,0,{r:.075,shadow:true,ink:1.035});
    view.round(pod,s.pod*.94,.115,s.depth*.94,color,0,.085,0,{r:.042,shadow:true});
    // Recessed side cooling slot and a single luminous status strip.
    view.round(pod,.035,.080,s.depth*.61,PAL.steelDk,sign*s.pod*.49,.005,0,{r:.012});
    view.round(pod,.023,.032,s.depth*.38,s.light,sign*(s.pod*.50+.012),.008,0,{r:.009,material:view.flatMat(s.light)});
    view.round(pod,s.pod*.74,.050,s.depth*.73,PAL.steelDk,0,-.112,0,{r:.022});
    const stations=kind==='rammer'||kind==='shield'||kind==='heroVector'?[-s.depth*.23,s.depth*.23]:[0];
    for(const z of stations){
      const rr=s.pod*.36,nozzleY=s.y-.142;
      view.cyl(pod,rr*1.15,rr,.056,PAL.iron,0,-.137,z,{n:12});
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
  return {motion,profile,jets,pools};
}
export function applyHoverDrive(model){
  const d=model.drive,m=d.motion;model.bodyG.position.y=m.lift;model.bodyG.rotation.x=m.pitch;model.bodyG.rotation.z=m.roll;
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
