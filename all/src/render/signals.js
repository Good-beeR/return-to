import { CFG } from '../config.js';

// Device projections share one visual language: fine rails, broken contours and
// an open end bracket. World units keep their stroke weight stable at any range.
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
    float contour=1.-smoothstep(.012,.012+aa,abs(r-uRadius));
    float segments=1.-smoothstep(.72,.80,fract((a+uHalf)/(2.*uHalf)*18.));
    float endAngle=1.-smoothstep(.009,.009+angleAA,abs(abs(a)-uHalf));
    float endStroke=endAngle*smoothstep(uRadius-.19,uRadius-.17,r)*(1.-smoothstep(uRadius,uRadius+aa,r));
    float nose=(1.-smoothstep(.014,.014+aa,abs(p.x)))*smoothstep(uRadius-.13,uRadius-.11,r)*(1.-smoothstep(uRadius,uRadius+aa,r));
    float area=(1.-smoothstep(uRadius-aa,uRadius,r))*inside;
    float fill=area*(.014+.018*pow(clamp(r/uRadius,0.,1.),3.));
    float pulse=(1.-smoothstep(.025,.025+aa,abs(r-uRadius*uFlash)))*area*uFlash*.32;
    float alpha=max(fill,max(contour*segments*inside*.85,max(endStroke*.90,nose*.70)))+pulse;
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

export function createTrajectorySignal(view,THREE,color,corridor=false){
  const geometry=view.geo('signalPlane',()=>new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2));
  const material=projectionMaterial(THREE,color,{
    uLength:{value:1},uWidth:{value:.4},uProgress:{value:-1},uCorridor:{value:corridor?1:0}
  },`varying vec2 vUv;uniform vec3 uColor;uniform float uAlpha,uLength,uWidth,uProgress,uCorridor;
  void main(){
    float x=(vUv.x-.5)*uWidth,z=(1.-vUv.y)*uLength;
    float aa=max(fwidth(x)*.70,.003),az=max(fwidth(z)*.70,.005);
    float halfWidth=uCorridor>.5?uWidth*.5-.026:.055;
    float rail=1.-smoothstep(.010,.010+aa,abs(abs(x)-halfWidth));
    float fade=mix(1.,.45,clamp(z/max(uLength,.001),0.,1.));
    float centre=(1.-smoothstep(.007,.007+aa,abs(x)))*(1.-smoothstep(.16,.18,mod(z,.60)));
    float terminal=1.-smoothstep(.16,.16+az,uLength-z);
    float capWidth=uCorridor>.5?halfWidth:.145;
    float endSides=(1.-smoothstep(.011,.011+aa,abs(abs(x)-capWidth)))*terminal;
    float endCaps=(1.-smoothstep(.012,.012+az,uLength-z))*smoothstep(capWidth-.075,capWidth-.055,abs(x))*(1.-smoothstep(capWidth,capWidth+aa,abs(x)));
    float tickZ=clamp(uProgress,0.,1.)*max(0.,uLength-.19);
    float tick=(1.-smoothstep(.040,.040+az,abs(z-tickZ)))*(1.-smoothstep(.09,.09+aa,abs(x)))*step(0.,uProgress);
    float alpha;
    if(uCorridor>.5){
      float arrow=1.-smoothstep(.016,.016+az,abs(mod(z+abs(x)*.85,.85)-.19));
      arrow*=1.-smoothstep(halfWidth*.50,halfWidth*.72,abs(x));
      alpha=max(.025, max(rail*.70,arrow*.38))*fade;
      alpha=max(alpha,endSides*.90+endCaps*.90);
    }else{
      alpha=max(rail*.52*fade,centre*.16);
      alpha=max(alpha,max(endSides*.95,endCaps*.95));
      alpha=max(alpha,tick*.95);
    }
    if(alpha<.008)discard;
    gl_FragColor=vec4(uColor,min(1.,alpha*uAlpha));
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
