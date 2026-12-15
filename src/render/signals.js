import { CFG } from '../config.js';
import { ART_PALETTE } from './palette.js';

// The return is a continuous stroke. Incoming fire has directional teeth.
// Use screen derivatives for the minimum stroke, world units for reach and angle.
// These meshes only read simulation data; they never choose or steer a target.
const SIGNAL_VERTEX=`varying vec2 vUv;
void main(){vUv=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}`;

function projectionMaterial(THREE,color,uniforms,fragment){
  return new THREE.ShaderMaterial({
    uniforms:{uColor:{value:new THREE.Color(color)},uAlpha:{value:1},...uniforms},
    vertexShader:SIGNAL_VERTEX,fragmentShader:fragment,
    transparent:true,depthWrite:false,side:THREE.DoubleSide,toneMapped:false,
    extensions:{derivatives:true}
  });
}

export function createCaptureField(view,THREE,color){
  const radius=CFG.hero.catchRange,extent=radius+.065;
  const geometry=view.geo('captureProjection',()=>new THREE.PlaneGeometry(extent*2,extent).rotateX(-Math.PI/2));
  const material=projectionMaterial(THREE,color,{
    uRadius:{value:radius},uExtent:{value:extent},uHalf:{value:CFG.hero.catchHalf},uFlash:{value:0}
  },`varying vec2 vUv;uniform vec3 uColor;uniform float uAlpha,uRadius,uExtent,uHalf,uFlash;
  void main(){
    vec2 p=vec2((vUv.x-.5)*2.*uExtent,(1.-vUv.y)*uExtent);
    float r=length(p),a=atan(p.x,p.y),aa=max(fwidth(r)*.70,.003);
    float angleAA=max(fwidth(a)*.70,.002);
    float inside=1.-smoothstep(uHalf-angleAA,uHalf+angleAA,abs(a));
    float contour=1.-smoothstep(.023,.023+aa,abs(r-uRadius));
    float segments=1.-smoothstep(.77,.85,fract((a+uHalf)/(2.*uHalf)*12.));
    float endAngle=1.-smoothstep(.009,.009+angleAA,abs(abs(a)-uHalf));
    float endStroke=endAngle*smoothstep(uRadius-.19,uRadius-.17,r)*(1.-smoothstep(uRadius,uRadius+aa,r));
    float nose=(1.-smoothstep(.014,.014+aa,abs(p.x)))*smoothstep(uRadius-.13,uRadius-.11,r)*(1.-smoothstep(uRadius,uRadius+aa,r));
    float area=(1.-smoothstep(uRadius-aa,uRadius,r))*inside;
    float fill=area*(.028+.115*pow(clamp(r/uRadius,0.,1.),3.));
    float pulse=(1.-smoothstep(.025,.025+aa,abs(r-uRadius*uFlash)))*area*uFlash*.32;
    float alpha=max(fill,max(contour*segments*inside,max(endStroke,nose)))+pulse;
    if(alpha<.008)discard;
    gl_FragColor=vec4(uColor,min(1.,alpha*uAlpha));
    #include <colorspace_fragment>
  }`);
  const field=new THREE.Mesh(geometry,material);
  field.position.set(0,.047,CFG.hero.deviceOff+extent*.5);
  field.visible=false;field.renderOrder=2;
  return field;
}

export function updateCaptureField(field,active,flash=0){
  field.visible=active;
  field.material.uniforms.uFlash.value=Math.max(0,Math.min(1,flash));
}

// Floor paint, below every projected attack and actual projectile. The wrench
// and the broken perimeter share one texture. Neither rotates with the chassis.
export function createRepairSignal(view,THREE){
  const radius=CFG.repair.radius,root=new THREE.Group();
  root.name='field-repair';root.visible=false;
  const key='repair-stencil';
  if(!view.matCache.has(key)){
    const map=view.canvasTex(256,256,g=>{
      g.lineCap='round';g.setLineDash([19,12]);
      g.beginPath();g.arc(128,128,124,0,Math.PI*2);
      g.strokeStyle='#251829';g.lineWidth=7;g.stroke();
      g.strokeStyle='#e2b567';g.lineWidth=4;g.stroke();
      g.setLineDash([]);
      g.translate(202,167);
      g.fillStyle='#ffcf6a';g.strokeStyle='#23192b';g.lineWidth=6;
      g.beginPath();g.arc(0,0,30,0,Math.PI*2);g.stroke();g.fill();
      g.fillStyle='#23192b';g.beginPath();g.moveTo(-17,11);g.lineTo(-2,-4);
      g.quadraticCurveTo(-6,-21,14,-19);g.lineTo(5,-10);g.lineTo(11,-4);
      g.lineTo(20,-13);g.quadraticCurveTo(22,6,5,3);g.lineTo(-10,18);
      g.quadraticCurveTo(-20,21,-17,11);g.fill();
    });
    view.matCache.set(key,new THREE.MeshBasicMaterial({map,transparent:true,depthWrite:false,toneMapped:false}));
  }
  const stencil=new THREE.Mesh(view.geo(key,()=>new THREE.PlaneGeometry(2*radius,2*radius).rotateX(-Math.PI/2)),view.matCache.get(key));
  stencil.position.y=.045;
  const progress=view.arcRing(radius-.095,radius,ART_PALETTE.gold);
  progress.position.y=.049;progress.renderOrder=1;
  const restart=view.arcRing(.62,.68,ART_PALETTE.cream);
  restart.position.y=.043;
  root.add(stencil,progress,restart);
  return {root,stencil,progress,restart};
}

export function updateRepairSignal(model,h,visible){
  const {root,stencil,progress,restart}=model.repair;
  root.visible=visible&&(model.downed||h.repairShieldT>0);
  if(!root.visible)return;
  root.rotation.y=-model.root.rotation.y;
  stencil.visible=model.downed;
  // Keep the tool towards the interior when a robot drops at the wall.
  stencil.scale.set(h.x>0?-1:1,1,h.z>0?-1:1);
  progress.visible=model.downed&&h.repairT>0;
  if(progress.visible)progress.material.uniforms.uFill.value=Math.min(1,h.repairT/(h.repairTime??CFG.repair.duration));
  restart.visible=!model.downed;
  if(restart.visible){
    // Impulse, then a short protection arc. Read the simulation timer directly
    // so a late snapshot cannot replay the restart or extend the protection.
    const elapsed=Math.max(0,CFG.repair.shieldTime-h.repairShieldT);
    const impulse=Math.max(0,1-elapsed/.32);
    restart.scale.setScalar(1+.57*Math.sin(Math.PI*impulse));
    const u=restart.material.uniforms;
    u.uFill.value=Math.min(1,h.repairShieldT/CFG.repair.shieldTime);
    u.uAlpha.value=.58+.42*impulse;
  }
}

export function createTrajectorySignal(view,THREE,color,corridor=false){
  const geometry=view.geo('signalPlane',()=>new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2));
  const material=projectionMaterial(THREE,color,{
    uLength:{value:1},uWidth:{value:.4},uProgress:{value:-1},uCorridor:{value:corridor?1:0}
  },`varying vec2 vUv;uniform vec3 uColor;uniform float uAlpha,uLength,uWidth,uProgress,uCorridor;
  void main(){
    float x=(vUv.x-.5)*uWidth,z=(1.-vUv.y)*uLength;
    float aa=max(fwidth(x)*.70,.003),az=max(fwidth(z)*.70,.005);
    float fade=mix(1.,.76,clamp(z/max(uLength,.001),0.,1.));
    float terminal=1.-smoothstep(.19,.19+az,uLength-z);
    float capWidth=uCorridor>.5?uWidth*.5-.026:.156;
    float rail=1.-smoothstep(.018,.018+aa,abs(abs(x)-capWidth));
    float endCaps=(1.-smoothstep(.034,.034+az,uLength-z))*smoothstep(capWidth-.115,capWidth-.09,abs(x))*(1.-smoothstep(capWidth,capWidth+aa,abs(x)));
    float tickZ=clamp(uProgress,0.,1.)*max(0.,uLength-.19);
    float tick=(1.-smoothstep(.040,.040+az,abs(z-tickZ)))*(1.-smoothstep(.09,.09+aa,abs(x)))*step(0.,uProgress);
    float alpha,highlight=0.;
    if(uCorridor>.5){
      float arrow=1.-smoothstep(.037,.037+az,abs(mod(z+abs(x)*.85,.85)-.54));
      arrow*=1.-smoothstep(uWidth*.25,uWidth*.36,abs(x));
      alpha=max(.055, max(rail*.95,arrow*.72))*fade;
    }else if(uProgress>=0.){
      // The tip of each V points away from the shooter. The brighter section
      // advances with the real wind-up, never with a second animation clock.
      float spine=1.-smoothstep(.015,.015+aa,abs(x));
      float mark=1.-smoothstep(.047,.047+az,abs(mod(z+abs(x)*.94,.53)-.32));
      mark*=1.-smoothstep(.126,.126+aa,abs(x));
      float hot=1.-smoothstep(tickZ,tickZ+.16,z);
      alpha=max(spine*.34,mark*(.74+.26*hot));
      highlight=.14*hot*mark;
    }else{
      float spine=1.-smoothstep(.016,.016+aa,abs(x));
      float edge=1.-smoothstep(.050,.050+aa,abs(x));
      alpha=max(.24*edge,spine*.92)*fade;
      highlight=.20*spine;
    }
    alpha=max(alpha,max(rail*terminal,max(endCaps,tick)));
    if(alpha<.008)discard;
    gl_FragColor=vec4(mix(uColor,vec3(1.,.93,.78),highlight),min(1.,alpha*uAlpha));
    #include <colorspace_fragment>
  }`);
  const line=new THREE.Mesh(geometry,material);line.visible=false;line.renderOrder=3;
  return line;
}

export function updateTrajectorySignal(line,{length,offset=0,width=.4,color,alpha=1,progress=-1}){
  const L=Math.max(0,length);
  line.visible=L>.08;
  if(!line.visible)return;
  line.scale.set(width,1,L);line.position.set(0,.059,offset+L*.5);
  const u=line.material.uniforms;
  u.uLength.value=L;u.uWidth.value=width;u.uAlpha.value=alpha;u.uProgress.value=progress;
  if(color!==undefined)u.uColor.value.set(color);
}

// Two ink accents, baked once for the lifetime of the renderer. The shot leaves
// through the empty centre of the paired strokes. Local +Z is canvas down.
export function exchangeInk(view,THREE){
  const stamp=draw=>view.canvasTex(128,128,g=>{
    g.lineJoin='round';g.lineWidth=7;g.strokeStyle='#21152b';g.fillStyle='#ffedb9';
    const shape=points=>{
      g.beginPath();g.moveTo(...points[0]);
      for(let i=1;i<points.length;i++)g.lineTo(...points[i]);
      g.closePath();g.stroke();g.fill();
    };
    draw(shape);
  });
  const catchMark=stamp(shape=>shape([[74,6],[80,44],[113,30],[88,62],[122,78],
    [80,80],[86,111],[59,88],[35,122],[41,80],[6,89],[36,60],[15,26],[54,44]]));
  const releaseMark=stamp(shape=>{
    shape([[39,35],[45,61],[7,96]]);
    shape([[89,35],[121,96],[83,61]]);
  });
  const plane=view.geo('exchange-ink',()=>new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2));
  const pool=Array.from({length:6},()=>{
    const mesh=new THREE.Mesh(plane,new THREE.MeshBasicMaterial({map:catchMark,transparent:true,
      depthWrite:false,toneMapped:false,side:THREE.DoubleSide}));
    mesh.visible=false;mesh.renderOrder=5;view.scene.add(mesh);
    return {mesh,age:0};
  });
  let head=0;
  return {
    show(x,z,y,event){
      const {mesh}=pool[head],caught=event.t==='catch';
      pool[head].age=0;head=(head+1)%pool.length;
      mesh.position.set(x,y+.045,z);mesh.material.map=caught?catchMark:releaseMark;
      mesh.rotation.y=caught?0:Math.atan2(event.dx,event.dz);
      mesh.material.opacity=1;mesh.scale.setScalar(caught?.82:1.04);mesh.visible=true;
    },
    update(dt){
      if(dt<=0)return;
      for(const mark of pool){
        const mesh=mark.mesh;if(!mesh.visible)continue;
        const caught=mesh.material.map===catchMark;
        mark.age+=dt;
        const k=mark.age/(caught?.10:.13);
        if(k>=1){mesh.visible=false;continue;}
        mesh.scale.setScalar(caught?.82+.20*Math.sin(k*Math.PI):1.04+.48*k);
        mesh.material.opacity=1-k*k;
      }
    },
    clear(){for(const mark of pool)mark.mesh.visible=false;}
  };
}
