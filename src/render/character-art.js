import { CFG } from '../config.js';
import { ART_PALETTE } from './palette.js';
import { TAU, clamp } from '../math.js';
import { ANTENNA_PROFILES, createAntennaMotion, updateAntennaMotion, damp } from './motion.js';

// Presentation palette of the first faction. Gameplay faction / team ownership
// remains in the simulation. The same compact shape language can dress later factions.
export const SCAVENGER_ART=Object.freeze({
  ink:ART_PALETTE.ink,cream:ART_PALETTE.cream,white:ART_PALETTE.white,bone:0xe9dab8,
  p1:ART_PALETTE.p1,p1d:ART_PALETTE.p1dk,p2:ART_PALETTE.p2,p2d:ART_PALETTE.p2dk,
  hostile:ART_PALETTE.danger,team:ART_PALETTE.acid,spare:ART_PALETTE.hazard,gold:ART_PALETTE.gold,
  steel:ART_PALETTE.steel,steelD:ART_PALETTE.steelDk,iron:ART_PALETTE.iron,dark:0x2d2839,
  rust:ART_PALETTE.rust,wood:0x8f6a52,
  shooter:0xde5530,shield:0x83567f,bomber:0xd03a75,rammer:0xae2f3d,beak:0xe0a850
});

// The collector shares the pilots' enamel and ink. Signals stay separate.
export const PILOT_INK=Object.freeze({
  plum:0x341229, ivory:0xffe6bb, gleam:0xfff4d0, joint:0x934873,
  atlas:0xff9109, vector:0x00c5c6
});

// Geometry and material helpers have one owner per Renderer. They live as long
// as the persistent model pools; arena replacement must never dispose them.
export function createCharacterArt(view,THREE){
  if(view.characterArt)return view.characterArt;
  const ART=SCAVENGER_ART;
  const smooth=t=>{t=clamp(t,0,1);return t*t*(3-2*t)};
function rbox(w,h,d,r=.06,seg=2){
  r=Math.max(.004,Math.min(r,w/2-.002,h/2-.002,d/2-.002));
  const s=seg*2+1,g=new THREE.BoxGeometry(1,1,1,s,s,s).toNonIndexed();
  const p=g.attributes.position.array,bx=w/2-r,by=h/2-r,bz=d/2-r,half=.5/s;
  for(let i=0;i<p.length;i+=3){
    const x=p[i],y=p[i+1],z=p[i+2];
    let nx=x-Math.sign(x)*half,ny=y-Math.sign(y)*half,nz=z-Math.sign(z)*half;
    const l=Math.hypot(nx,ny,nz)||1;
    p[i]=bx*Math.sign(x)+nx/l*r;p[i+1]=by*Math.sign(y)+ny/l*r;p[i+2]=bz*Math.sign(z)+nz/l*r;
  }
  const normal=new Float32Array(p.length);
  for(let i=0;i<p.length;i+=3){
    const nx=p[i]-clamp(p[i],-bx,bx),ny=p[i+1]-clamp(p[i+1],-by,by),nz=p[i+2]-clamp(p[i+2],-bz,bz),l=Math.hypot(nx,ny,nz)||1;
    normal[i]=nx/l;normal[i+1]=ny/l;normal[i+2]=nz/l;
  }
  g.setAttribute('normal',new THREE.BufferAttribute(normal,3));
  g.setAttribute('aSmooth',new THREE.BufferAttribute(normal.slice(),3));
  return g;
}
const lathe=(pts,seg=28)=>new THREE.LatheGeometry(pts.map(p=>new THREE.Vector2(p[0],p[1])),seg);
function drumGeo(rt,rb,h,bev=.03,seg=24){
  const y=h/2;
  return lathe([[0,-y],[rb-bev,-y],[rb,-y+bev],[rt,y-bev],[rt-bev,y],[0,y]],seg);
}
const sph=(r,ws=20,hs=14)=>new THREE.SphereGeometry(r,ws,hs);
/* изогнутая сужающаяся трубка: рога, захваты реактора, клювы */
function taper(pts,r0,r1,seg=18,sides=10){
  const curve=new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(...p)));
  const g=new THREE.TubeGeometry(curve,seg,1,sides,false),a=g.attributes.position,v=new THREE.Vector3(),c=new THREE.Vector3();
  for(let i=0;i<=seg;i++){curve.getPointAt(i/seg,c);const r=r0+(r1-r0)*(i/seg);
    for(let j=0;j<=sides;j++){const k=i*(sides+1)+j;v.fromBufferAttribute(a,k).sub(c).multiplyScalar(r).add(c);a.setXYZ(k,v.x,v.y,v.z)}}
  return g;
}
function roundRect(w,h,r){
  const s=new THREE.Shape(),x=-w/2,y=-h/2;
  s.moveTo(x+r,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);s.lineTo(x+w,y+h-r);s.quadraticCurveTo(x+w,y+h,x+w-r,y+h);
  s.lineTo(x+r,y+h);s.quadraticCurveTo(x,y+h,x,y+h-r);s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);
  return new THREE.ShapeGeometry(s,10);
}
const torus=(R,t,a=10,b=32,arc)=>new THREE.TorusGeometry(R,t,a,b,arc);
const tube=(pts,r,seg=20,sides=8)=>new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts.map(p=>new THREE.Vector3(...p))),seg,r,sides,false);
function extrude(points,depth,bevel=.02){
  const s=new THREE.Shape();points.forEach((p,i)=>i?s.lineTo(p[0],p[1]):s.moveTo(p[0],p[1]));s.closePath();
  const g=new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:bevel>0,bevelSize:bevel,bevelThickness:bevel,bevelSegments:2,curveSegments:16});
  g.translate(0,0,-depth/2);return g;
}
/* участок сферы с мягко-прямоугольным контуром: экран-лицо робота */
function visorPatch(R,hx,hy,n=4,rings=6,segs=48){
  const pos=[],idx=[];
  const pt=(u,v)=>{const ax=u*hx,ay=v*hy;pos.push(R*Math.sin(ax)*Math.cos(ay),R*Math.sin(ay),R*Math.cos(ax)*Math.cos(ay))};
  pt(0,0);
  for(let r=1;r<=rings;r++)for(let s=0;s<segs;s++){
    const a=s/segs*TAU,c=Math.cos(a),n2=Math.sin(a),k=r/rings;
    pt(Math.sign(c)*Math.pow(Math.abs(c),2/n)*k,Math.sign(n2)*Math.pow(Math.abs(n2),2/n)*k);
  }
  for(let s=0;s<segs;s++)idx.push(0,1+s,1+(s+1)%segs);
  for(let r=1;r<rings;r++){const a=1+(r-1)*segs,b=1+r*segs;
    for(let s=0;s<segs;s++){const t=(s+1)%segs;idx.push(a+s,b+s,b+t,a+s,b+t,a+t)}}
  const g=new THREE.BufferGeometry();
  g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));g.setIndex(idx);g.computeVertexNormals();
  return g;
}

/* ---------- сборщик: десятки деталей → одна сетка с цветом в вершинах ---------- */
class Kit{
  constructor(){this.pos=[];this.nrm=[];this.smo=[];this.col=[];this.m=new THREE.Matrix4();this.q=new THREE.Quaternion();this.e=new THREE.Euler();this.v=new THREE.Vector3();this.s=new THREE.Vector3();this.c=new THREE.Color()}
  add(geo,color,o={}){
    const g=geo.index?geo.toNonIndexed():geo.clone();
    const p=o.p||[0,0,0],r=o.r||[0,0,0],s=o.s??1;
    if(o.q)this.q.copy(o.q);else this.q.setFromEuler(this.e.set(r[0],r[1],r[2],o.order||'XYZ'));
    this.m.compose(this.v.set(p[0],p[1],p[2]),this.q,typeof s==='number'?this.s.set(s,s,s):this.s.set(s[0],s[1],s[2]));
    g.applyMatrix4(this.m);
    const a=g.attributes.position.array,nv=a.length/3,map=new Map(),keys=new Array(nv);
    for(let t=0;t<nv/3;t++){
      const i=t*9,ux=a[i+3]-a[i],uy=a[i+4]-a[i+1],uz=a[i+5]-a[i+2],vx=a[i+6]-a[i],vy=a[i+7]-a[i+1],vz=a[i+8]-a[i+2];
      const nx=uy*vz-uz*vy,ny=uz*vx-ux*vz,nz=ux*vy-uy*vx,l=Math.hypot(nx,ny,nz);
      if(l<1e-10)continue;
      for(let k=0;k<3;k++){const j=t*3+k,key=Math.round(a[j*3]*2e3)+','+Math.round(a[j*3+1]*2e3)+','+Math.round(a[j*3+2]*2e3);
        keys[j]=key;let list=map.get(key);if(!list)map.set(key,list=[]);list.push(nx/l,ny/l,nz/l,l)}
    }
    this.c.set(color);
    const cos=Math.cos((o.crease??48)*Math.PI/180);
    for(let t=0;t<nv/3;t++){
      if(!keys[t*3])continue;
      const own=map.get(keys[t*3]);let fx=0,fy=0,fz=0;
      { const i=t*9,ux=a[i+3]-a[i],uy=a[i+4]-a[i+1],uz=a[i+5]-a[i+2],vx=a[i+6]-a[i],vy=a[i+7]-a[i+1],vz=a[i+8]-a[i+2];
        fx=uy*vz-uz*vy;fy=uz*vx-ux*vz;fz=ux*vy-uy*vx;const l=Math.hypot(fx,fy,fz)||1;fx/=l;fy/=l;fz/=l; }
      for(let k=0;k<3;k++){
        const j=t*3+k,list=map.get(keys[j])||own;
        let nx=0,ny=0,nz=0,sx=0,sy=0,sz=0;
        for(let q=0;q<list.length;q+=4){
          const lx=list[q],ly=list[q+1],lz=list[q+2],w=Math.sqrt(list[q+3]);
          sx+=lx*w;sy+=ly*w;sz+=lz*w;
          if(lx*fx+ly*fy+lz*fz>cos){nx+=lx*w;ny+=ly*w;nz+=lz*w}
        }
        let l=Math.hypot(nx,ny,nz)||1;this.nrm.push(nx/l,ny/l,nz/l);
        l=Math.hypot(sx,sy,sz)||1;this.smo.push(sx/l,sy/l,sz/l);
        this.pos.push(a[j*3],a[j*3+1],a[j*3+2]);
        this.col.push(this.c.r,this.c.g,this.c.b);
      }
    }
    g.dispose();return this;
  }
  box(c,w,h,d,x=0,y=0,z=0,r=.05,o={}){return this.add(rbox(w,h,d,r,o.seg??2),c,{...o,p:[x,y,z]})}
  cyl(c,rt,rb,h,x=0,y=0,z=0,o={}){return this.add(drumGeo(rt,rb,h,o.bev??Math.min(.025,h*.25,rt*.4),o.seg??20),c,{...o,p:[x,y,z]})}
  sph(c,r,x=0,y=0,z=0,o={}){return this.add(sph(r,o.ws??18,o.hs??12),c,{...o,p:[x,y,z]})}
  tor(c,R,t,x=0,y=0,z=0,o={}){return this.add(torus(R,t,o.a??8,o.b??28,o.arc),c,{...o,p:[x,y,z]})}
  /* aoY: запечённое затемнение у основания */
  build(ao){
    if(ao){const[y0,y1,k]=ao;for(let i=0;i<this.pos.length;i+=3){const f=1-k*(1-smooth((this.pos[i+1]-y0)/(y1-y0)));this.col[i]*=f;this.col[i+1]*=f;this.col[i+2]*=f}}
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(this.pos,3));
    g.setAttribute('normal',new THREE.Float32BufferAttribute(this.nrm,3));
    g.setAttribute('aSmooth',new THREE.Float32BufferAttribute(this.smo,3));
    g.setAttribute('color',new THREE.Float32BufferAttribute(this.col,3));
    return g;
  }
}
const kit=()=>new Kit();


  // One lighting ramp belongs to the Renderer. Machines, armour and scenery
  // share the response while keeping their own material colour and contrast.
  const ramp=view.gradient;
  const resolution={value:new THREE.Vector2(1280,720)},pixelRatio={value:1},outlines=new Map();
  const materials=[],geometries=new Set();
  const ownGeometry=g=>{geometries.add(g);return g};
  function toon(o={}){
    const m=new THREE.MeshToonMaterial({gradientMap:ramp,vertexColors:o.vc??true,color:o.color??0xffffff});
    if(o.enamel){
      // Measure the room light on white, then paint one shadow over the
      // enamel. Retain the shared ramp and shadows without bleaching the ink.
      m.toneMapped=false;
      m.onBeforeCompile=shader=>{
        shader.fragmentShader=shader.fragmentShader
          .replace('#include <lights_toon_fragment>', '#include <lights_toon_fragment>\nmaterial.diffuseColor=vec3(1.0);')
          .replace('#include <opaque_fragment>', `
            float lightBand=smoothstep(.36,.45,dot(reflectedLight.directDiffuse,vec3(1./3.)));
            outgoingLight=diffuseColor.rgb*mix(vec3(.59,.43,.65),vec3(1.),lightBand)+totalEmissiveRadiance;
            #include <opaque_fragment>`);
      };
      m.customProgramCacheKey=()=>'rts-enamel-v1';
      materials.push(m);return m;
    }
    const u={uRim:{value:o.rim??.14},uRimColor:{value:new THREE.Color(o.rimColor??0xb8bfd8)}};
    m.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,u);
      shader.fragmentShader='uniform float uRim;uniform vec3 uRimColor;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',
        `vec3 rtsArtV=isOrthographic?vec3(0.,0.,1.):normalize(vViewPosition);
         float rtsArtF=smoothstep(.55,.82,1.-clamp(dot(normal,rtsArtV),0.,1.));
         outgoingLight+=uRimColor*rtsArtF*uRim;
         #include <opaque_fragment>`);
    };
    m.customProgramCacheKey=()=>'rts-scavenger-toon-v1';materials.push(m);return m;
  }
  const glowMat=(color,k=1,o={})=>{const m=new THREE.MeshBasicMaterial({toneMapped:false,...o});m.color.set(color).multiplyScalar(k);materials.push(m);return m};
  function outlineMat(width=1.6){
    if(outlines.has(width))return outlines.get(width);
    const m=new THREE.ShaderMaterial({side:THREE.BackSide,toneMapped:false,
      uniforms:{uRes:resolution,uPx:pixelRatio,uWidth:{value:width},uColor:{value:new THREE.Color(ART.ink)},uOpacity:{value:1}},
      vertexShader:`attribute vec3 aSmooth;uniform vec2 uRes;uniform float uPx,uWidth;
        void main(){vec4 clip=projectionMatrix*modelViewMatrix*vec4(position,1.);
          vec2 dir=(projectionMatrix*vec4(normalize(normalMatrix*aSmooth),0.)).xy*uRes;
          dir=length(dir)>1e-4?normalize(dir):vec2(0.);
          float portrait=1.+1.25*smoothstep(180.,480.,projectionMatrix[1][1]*uRes.y/uPx);
          clip.xy+=dir*uWidth*portrait*uPx*2./uRes*clip.w;gl_Position=clip;}`,
      fragmentShader:`uniform vec3 uColor;uniform float uOpacity;void main(){gl_FragColor=vec4(uColor,uOpacity);\n#include <colorspace_fragment>\n}`});
    materials.push(m);outlines.set(width,m);return m;
  }
  function ensureSmooth(geo){
    if(geo.attributes.aSmooth)return geo;
    geo.computeVertexNormals();
    const p=geo.attributes.position,n=geo.attributes.normal,groups=new Map(),keys=[];
    for(let i=0;i<p.count;i++){
      const key=Math.round(p.getX(i)*2e3)+','+Math.round(p.getY(i)*2e3)+','+Math.round(p.getZ(i)*2e3);
      keys.push(key);let v=groups.get(key);if(!v)groups.set(key,v=new THREE.Vector3());v.x+=n.getX(i);v.y+=n.getY(i);v.z+=n.getZ(i);
    }
    const out=new Float32Array(p.count*3);for(let i=0;i<p.count;i++){const v=groups.get(keys[i]).clone().normalize();out.set([v.x,v.y,v.z],i*3)}
    geo.setAttribute('aSmooth',new THREE.BufferAttribute(out,3));return geo;
  }
  function inked(geo,mat,o={}){
    ownGeometry(geo);const mesh=new THREE.Mesh(geo,mat);mesh.castShadow=o.cast??true;mesh.receiveShadow=true;
    const width=o.line??1.45;
    if(width){
      ensureSmooth(geo);const ink=new THREE.Mesh(geo,outlineMat(width));ink.name='character-ink';mesh.add(ink);
      // Fixed pixel width; unlike animated line boil this is stable under camera shake.
      ink.onBeforeRender=renderer=>{renderer.getDrawingBufferSize?.(resolution.value);pixelRatio.value=renderer.getPixelRatio?.()??1};
    }
    mesh.userData.ownMat=true;return mesh;
  }
  function outline(geo,width=.95){
    ensureSmooth(geo);const mesh=new THREE.Mesh(geo,outlineMat(width));mesh.name='industrial-ink';mesh.userData.pixelOutline=true;return mesh;
  }
  function updateResolution(renderer){renderer.getDrawingBufferSize?.(resolution.value);pixelRatio.value=renderer.getPixelRatio?.()??1;}
  const part=(parent,geo,mat,x=0,y=0,z=0)=>{ownGeometry(geo);const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);parent.add(m);return m};
  const solid=(parent,k,mat,o={})=>{const m=inked(k.build(o.ao),mat,{line:o.line??1.45});parent.add(m);return m};
  view.characterArt={kit,solid,part,toon,glowMat,inked,outline,updateResolution,rbox,lathe,drumGeo,sph,taper,roundRect,torus,tube,extrude,visorPatch,ownGeometry,materials,dispose(){for(const m of materials)m.dispose();for(const g of geometries)g.dispose()}};
  return view.characterArt;
}

export function buildHeroCharacterArt(view,THREE,id,chassis){
  const {kit,solid,part,toon,glowMat,rbox,lathe,sph,torus,tube,visorPatch,roundRect,inked,ownGeometry}=createCharacterArt(view,THREE);
  const ART=SCAVENGER_ART,paint=PILOT_INK,col=id?paint.vector:paint.atlas,dk=id?ART.p2d:ART.p1d,face=paint.plum;
  const mat=toon({enamel:true});
  // Only the sprung shell travels on impact. The coupler and the ground
  // indicators keep their own anchors on the chassis and root respectively.
  const bodyG=new THREE.Group();bodyG.name='hero-suspension';chassis.add(bodyG);
  const flat=(hex,k=1)=>glowMat(hex,k);
  const k=kit();
  k.cyl(ART.dark,.2,.23,.15,0,.22,0);
  if(id)k.box(col,.57,.53,.49,0,.48,0,.07);
  else k.add(lathe([[0,.2],[.25,.21],[.35,.27],[.367,.34],[.34,.52],[.26,.69],[0,.74]],32),col,{s:[1,1,.94]});
  const fz=id?.25:.29;
  k.box(ART.cream,.36,.3,.12,0,.46,fz,.06,{seg:3});
  k.cyl(ART.iron,.098,.098,.05,0,.465,fz+.07,{r:[Math.PI/2,0,0]});k.cyl(ART.cream,.074,.074,.02,0,.465,fz+.095,{r:[Math.PI/2,0,0]});
  k.tor(ART.dark,.17,.055,0,.73,0,{r:[Math.PI/2,0,0]});
  k.box(dk,.4,.4,.2,0,.5,-.34,.075,{seg:3});k.box(ART.dark,.34,.07,.15,0,.715,-.35,.03);
  k.box(face,.26,.061,.03,0,.47,-.445,.012);
  const hull=solid(bodyG,k,mat,{line:1.8});

  const needle=part(bodyG,rbox(.018,.075,.012,.004),flat(ART.hostile),0,.465,fz+.115);
  needle.geometry.translate(0,.022,0);
  const cellGeo=rbox(.075,.045,.09,.015);
  const cells=[-1,0,1].map(i=>part(bodyG,cellGeo,flat(col,1.5),i*.095,.76,-.35));

  /* голова слегка запрокинута к камере, чтобы лицо читалось сверху */
  const head=new THREE.Group();head.position.y=id?1.105:1.055;bodyG.add(head);
  const hk=kit(),glint=flat(paint.gleam);
  if(id){
    hk.box(paint.ivory,.74,.54,.58,0,-.025,0,.055);
    hk.box(col,.72,.155,.53,0,.25,-.019,.075,{seg:3});
    part(head,rbox(.22,.012,.044,.005),glint,-.16,.328,.12);
    part(head,roundRect(.614,.402,.035),flat(face),0,-.03,.294);
  }else{
    hk.sph(paint.ivory,.36,0,0,0,{ws:36,hs:24,s:[1.14,.91,1]});
    // Expose an ivory brow between the cap and visor even when Atlas leans in.
    const cap=Array.from({length:15},(_,i)=>{const a=1.07*(1-i/14);return [.389*Math.sin(a),.389*Math.cos(a)]});
    // Tuck the edge into the head so a flat underside cannot draw a second outline.
    hk.add(lathe([[cap[0][0]-.05,cap[0][1]-.014],...cap],36),col,{s:[1.13,.91,1]});
    const arc=[-.30,-.24,-.18,-.12,-.06].map(x=>[x,.91*Math.sqrt(.389**2-(x/1.13)**2-.125**2),.125]);
    part(head,tube(arc,.021,12),glint);
    const v=part(head,visorPatch(.366,1.07,.53,2.4),flat(face),0,0,0);v.scale.set(1.14,.91,1);v.rotation.x=.10;
  }
  for(const s of[-1,1]){
    const x=s*(id?.385:.414);
    hk.cyl(paint.joint,.094,.094,.066,x,-.024,0,{r:[0,0,Math.PI/2]});
    hk.cyl(face,.046,.046,.014,x+s*.034,-.024,0,{r:[0,0,Math.PI/2]});
  }
  const headShell=solid(head,hk,mat,{line:2.1});

  /* глаза: обычные / довольные / оглушён */
  const white=flat(paint.ivory),pupil=flat(face),disc=new THREE.CircleGeometry(1,32);
  // Cut the eyelid directly into the oval. A rectangular mask sticks past
  // the curved visor as the head tips towards the other player.
  function eyeShape(angle,cut){
    const path=new THREE.Shape();
    path.absarc(0,0,1,Math.PI-cut+angle,TAU+cut+angle,false);
    return ownGeometry(new THREE.ShapeGeometry(path,16));
  }
  const eyes=[-1,1].map(s=>{
    const g=new THREE.Group();
    if(id)g.position.set(s*.112,-.03,.30);
    else{const ax=s*.32,ay=-.085,R=.373;g.position.set(R*Math.sin(ax)*Math.cos(ay)*1.14,R*Math.sin(ay)*.91,R*Math.cos(ax)*Math.cos(ay));g.rotation.y=ax*.87}
    head.add(g);
    const open=new THREE.Group();g.add(open);
    const idle=id?disc:eyeShape(s*.21,.48),focus=eyeShape(s*.34,.10);
    const sclera=part(open,idle,white);sclera.scale.set(id?.097:.11,id?.153:.115,1);
    const p=part(open,disc,pupil,-s*.008,-.032,.004);p.scale.set(.033,id?.054:.046,1);
    const happy=part(g,torus(.062,.019,8,20,Math.PI),white,0,-.015,.004);happy.visible=false;
    const dead=new THREE.Group();g.add(dead);dead.visible=false;
    for(const r of[.78,-.78]){const b=part(dead,rbox(.15,.036,.012,.01),white);b.rotation.z=r}
    return{g,open,pupil:p,sclera,idle,focus,full:disc,happy,dead,side:s};
  });
  const mouth=part(head,torus(.04,.012,6,14,Math.PI),white,0,id?-.152:-.144,id?.302:.34);
  mouth.visible=false;
  mouth.rotation.set(id?0:.45,0,Math.PI);

  const antennaProfile=ANTENNA_PROFILES[id],length=antennaProfile.length;
  const ant=new THREE.Group();ant.position.set(id?.185:0,id?.32:.348,-.02);ant.rotation.z=antennaProfile.restZ;head.add(ant);
  const ak=kit(),bend=id?.073:0;
  ak.add(tube([[0,-.01,0],[0,length*.48,0],[bend,length,0]],.023,12),paint.ivory);
  solid(ant,ak,mat,{line:1.25});
  const tip=inked(sph(.084,16,12),flat(id?paint.vector:ART.gold),{line:1.65,cast:false});tip.position.set(bend,length,0);ant.add(tip);
  const tipColor=tip.material.color.clone();

  // The face tilts up. Keep the mast upright so it also reads from behind.
  head.rotation.x=-.30;
  ant.rotation.x=-head.rotation.x;
  return {id,head,eyes:eyes.map(e=>e.g),eyeParts:eyes,mouth,ant,tip,tipColor,glint,needle,chargeLeds:cells,col,dk,artMat:mat,hull,headShell,
    suspension:bodyG,antennaProfile,antennaMotion:createAntennaMotion(),
    art:true,faceTilt:head.rotation.x,hadSlot:false,happyT:0};
}

export function buildEnemyCharacterArt(view,THREE,type,bodyG,root){
  const {kit,solid,part,toon,glowMat,rbox,taper,extrude,visorPatch,torus,sph,inked}=createCharacterArt(view,THREE);
  const ART=SCAVENGER_ART,mat=toon({rim:.13,rimColor:0xe0b7a4}),face=0x2a0f22;
  const chassisBody=bodyG,artRig=new THREE.Group();artRig.name='scavenger-shell';bodyG.add(artRig);bodyG=artRig;
  // The plough is broad but short: the reference's long body must not imply a
  // hitbox almost twice the real radius. Mechanical ports may extend to muzzle origins.
  if(type==='rammer')artRig.scale.set(.9,.95,.64);
  else if(type==='shield')artRig.scale.x=.9;
  const rig=bodyG,m={type,bodyG:chassisBody,artRig,root,art:true,artMat:mat};
  const glowSprite=(c,size,opacity)=>{const sp=view.glowSprite(c,size);sp.material.opacity=opacity;return sp};
function ruff(k,n,R,y,len,rad,z=0){
  const up=new THREE.Vector3(0,1,0);
  for(let i=0;i<n;i++){const a=i/n*TAU,d=new THREE.Vector3(Math.cos(a),-.28,Math.sin(a)).normalize();
    k.add(new THREE.ConeGeometry(rad,len,8),i%2?ART.bone:0xc9b890,{p:[Math.cos(a)*R,y,z+Math.sin(a)*R],q:new THREE.Quaternion().setFromUnitVectors(up,d),s:[1,1,.8]})}
}
function beak(k,x,y,z,r,len,color=ART.beak){
  k.add(taper([[0,0,0],[0,.015,len*.45],[0,-len*.12,len*.82],[0,-len*.36,len]],r,.012,14,10),color,{p:[x,y,z]});
  k.add(taper([[0,-r*.7,0],[0,-r*.9,len*.5]],r*.62,.012,6,8),0x9a6a34,{p:[x,y,z]});
}
function foeEyes(parent,y,z,gap,r,tilt=-.12){
  const sclera=glowMat(0xffe9d2,1.12),pupil=glowMat(0x4a0714),brow=glowMat(ART.ink),disc=new THREE.CircleGeometry(1,24);
  const g=new THREE.Group();g.position.set(0,y,z);g.rotation.x=tilt;parent.add(g);
  const list=[-1,1].map(s=>{const e=new THREE.Group();e.position.x=s*gap;e.rotation.y=s*.2;g.add(e);
    const rim=part(e,disc,brow,0,0,-.004);rim.scale.set(r*1.22,r*1.2,1);
    const w=part(e,disc,sclera);w.scale.set(r,r*.96,1);
    const p=part(e,disc,pupil,-s*r*.18,-r*.12,.004);p.scale.set(r*.42,r*.52,1);
    const sp=part(e,disc,sclera,-s*r*.18+r*.16,0,.008);sp.scale.set(r*.13,r*.13,1);
    const b=part(e,rbox(r*2.7,r*.62,.04,.015),brow,0,r*.84,.016);b.rotation.z=s*.42;
    return{e,p}});
  return{g,list,sclera};
}

  const k=kit();
  if(type==='shooter'){
    const col=ART.shooter;
    k.sph(col,.345,0,.68,0,{ws:30,hs:22});
    k.cyl(ART.dark,.22,.14,.16,0,.39,0);
    k.box(0x9b3a2a,.36,.28,.14,0,.7,-.29,.05);
    for(let i=0;i<3;i++)k.add(extrude([[-.11,0],[.1,0],[-.06,.2-i*.03]],.05,.014),i?0x9b3a2a:ART.dark,{p:[0,.99-i*i*.018-i*.012,.04-i*.13],r:[0,Math.PI/2,0]});
    ruff(k,13,.29,.52,.24,.075);
    beak(k,0,.6,.31,.105,.36);
    solid(bodyG,k,mat,{line:1.8});
    const v=part(bodyG,visorPatch(.352,.9,.46,3.4),glowMat(face),0,.68,0);v.rotation.x=-.3;
    m.eyes=foeEyes(bodyG,.77,.354,.118,.095,-.32);
    m.wings=[-1,1].map(s=>{const w=new THREE.Group();w.position.set(s*.28,.74,-.04);bodyG.add(w);const wk=kit();
      const wing=[[0,.1],[.34,.04],[.28,-.04],[.31,-.08],[.2,-.12],[.22,-.17],[0,-.14]].map(p=>[p[0]*s,p[1]]);
      wk.add(extrude(s>0?wing:wing.reverse(),.07,.018),0x9b3a2a);
      const edge=[[.02,.105],[.34,.045],[.29,-.01],[.02,.025]].map(([x,y])=>[x*s,y]);
      wk.add(extrude(s>0?edge:edge.reverse(),.086,.008),col);
      wk.sph(ART.steel,.06,0,0,0);solid(w,wk,mat,{line:1.6});w.scale.x=.60;return w});
    poseShooter(m,0,0,0);
    m.muzzle=[0,.56,.66];
  }else if(type==='shield'){
    const col=ART.shield;
    k.box(col,.74,.58,.54,0,.54,-.04,.2,{seg:3});k.box(ART.dark,.6,.16,.46,0,.24,-.04,.06);
    for(const s of[-1,1]){k.sph(col,.18,s*.44,.76,-.04);k.sph(ART.bone,.07,s*.5,.88,-.04,{s:[1,1.3,1]});k.cyl(ART.iron,.08,.09,.34,s*.44,.56,.02);k.sph(ART.dark,.11,s*.45,.37,.08)}
    ruff(k,15,.27,.87,.22,.07,-.02);
    k.sph(col,.25,0,1.07,.0,{ws:24,hs:18});k.box(ART.steelD,.34,.1,.3,0,1.27,-.04,.045);
    k.cyl(ART.iron,.02,.025,.18,.13,1.39,-.1,{seg:8});
    beak(k,0,.99,.22,.075,.24);
    solid(bodyG,k,mat);
    const v=part(bodyG,visorPatch(.256,.95,.5,3.4),glowMat(face),0,1.07,0);v.rotation.x=-.34;
    m.eyes=foeEyes(bodyG,1.13,.262,.088,.067,-.4);
    m.weak=new THREE.Group();m.weak.position.set(0,.56,.24);bodyG.add(m.weak);
    const wc=inked(sph(.13,16,12),glowMat(0xfff0a8,1.9),{line:2,cast:false});m.weak.add(wc);m.weak.add(glowSprite(0xffd060,.65,.25));m.weak.visible=false;
    /* щит из куска дорожного ограждения */
    const arc=(r0,r1,a,h,bev)=>{const pts=[],n=16;for(let i=0;i<=n;i++){const q=-a/2+a*i/n;pts.push([Math.sin(q)*r1,-Math.cos(q)*r1])}for(let i=n;i>=0;i--){const q=-a/2+a*i/n;pts.push([Math.sin(q)*r0,-Math.cos(q)*r0])}
      const g=extrude(pts,h,bev);g.rotateX(-Math.PI/2);return g};
    m.shield=new THREE.Group();m.shield.position.set(0,.12,0);rig.add(m.shield);
    const sk=kit(),R=.48,a=CFG.enemy.shield.halfArc*2,H=.68,hinge=R+.05;
    sk.add(arc(R,R+.09,a,H,.022),ART.steel,{p:[0,H/2+.02,0],crease:40});
    for(const y of[.03,H+.01])sk.add(arc(R-.012,R+.118,a+.07,.09,.018),ART.iron,{p:[0,y,0],crease:40});
    sk.add(arc(R+.07,R+.108,a-.04,.13,.006),0xc4466f,{p:[0,H*.76,0],crease:40});
    sk.cyl(0xc4466f,.2,.2,.05,0,H*.4,R+.12,{r:[Math.PI/2,0,0],seg:6});
    sk.add(extrude([[-.1,.07],[.1,.07],[.07,-.02],[0,-.12],[-.07,-.02]],.03,.008),ART.bone,{p:[0,H*.4,R+.155]});
    for(const q of[-.95,-.6,.6,.95])for(const y of[.14,H*.62])sk.sph(0x6a6f88,.036,Math.sin(q)*(R+.095),y,Math.cos(q)*(R+.095),{ws:8,hs:6});
    solid(m.shield,sk,mat).geometry.translate(0,0,-hinge);
    m.shield.position.z=m.shieldZ=hinge;
    // A telescoping cannon is visible only during the authoritative opening.
    // Its muzzle reaches radius + .2, at the same height as ordinary projectiles.
    m.cannon=new THREE.Group();m.cannon.position.set(0,.605,.40);bodyG.add(m.cannon);
    const gun=kit();gun.cyl(ART.dark,.095,.13,.32,0,0,.16,{r:[Math.PI/2,0,0]});
    gun.tor(ART.steel,.09,.024,0,0,.337);solid(m.cannon,gun,mat,{line:1.35});
    m.outlet=part(m.cannon,new THREE.CircleGeometry(.069,16),glowMat(ART.hostile,.65),0,0,.35);m.outlet.name='projectile-outlet';
    m.cannon.userData.baseZ=.40;m.cannon.position.z=.19;
    m.muzzle=[0,.64,CFG.enemy.shield.radius+.2];
  }else if(type==='bomber'){
    const col=ART.bomber;
    k.sph(col,.47,0,.6,0,{ws:32,hs:24,s:[1,.9,1]});
    k.sph(0xf1c9c4,.3,0,.48,.27,{s:[1,.82,.7]});
    k.tor(ART.dark,.462,.036,0,.52,0,{r:[Math.PI/2,0,0],b:36});
    for(let i=0;i<8;i++){const a=i/8*TAU+.4;k.sph(ART.steel,.036,Math.cos(a)*.49,.52,Math.sin(a)*.49,{ws:8,hs:6})}
    ruff(k,12,.2,.96,.18,.062,.13);
    k.sph(0xa72b5c,.23,0,1.09,.15,{ws:24,hs:18});
    beak(k,0,1.0,.35,.072,.22);
    solid(bodyG,k,mat);
    const v=part(bodyG,visorPatch(.236,.95,.52,3.4),glowMat(face),0,1.09,.15);v.rotation.x=-.38;
    m.eyes=foeEyes(bodyG,1.16,.39,.084,.066,-.44);
    m.mortar=new THREE.Group();m.mortar.position.set(0,.86,-.23);bodyG.add(m.mortar);m.mortar.rotation.x=-.18;m.mortar.userData.baseY=.86;
    const mk=kit();mk.cyl(ART.iron,.17,.22,.52,0,.22,0,{bev:.05});mk.tor(ART.dark,.18,.05,0,.48,0,{r:[Math.PI/2,0,0]});mk.tor(ART.steel,.21,.035,0,.2,0,{r:[Math.PI/2,0,0]});
    solid(m.mortar,mk,mat,{line:1.55});
    const mg=glowMat(0xff4f9a,.35);part(m.mortar,new THREE.CircleGeometry(.14,20),mg,0,.505,0).rotation.x=-Math.PI/2;m.muzzleMat=mg;
    // The top tube is a loading hopper. The forward bomb outlet makes the
    // actual flat projectile trajectory legible without inventing vertical physics.
    m.cannon=new THREE.Group();m.cannon.position.set(0,.35,.44);bodyG.add(m.cannon);
    const gun=kit();gun.cyl(ART.dark,.14,.18,.31,0,0,.155,{r:[Math.PI/2,0,0]});
    gun.tor(ART.steel,.135,.025,0,0,.325);gun.tor(ART.bomber,.135,.022,0,0,.347);
    solid(m.cannon,gun,mat,{line:1.35});m.outlet=part(m.cannon,new THREE.CircleGeometry(.108,16),glowMat(0x37102a),0,0,.36);m.outlet.name='projectile-outlet';
    m.cannon.userData.baseZ=.44;
    m.muzzle=[0,.4,CFG.enemy.bomber.radius+.3];
  }else{
    const col=ART.rammer;
    k.box(col,.76,.42,.84,0,.47,-.04,.17,{seg:3});
    k.box(0x7d1f2e,.66,.3,.6,0,.7,-.2,.14,{seg:3});
    for(let i=0;i<3;i++)for(const s of[-1,1])k.box(ART.bone,.27,.03,.085,s*.115,.855,-.4+i*.18,.012,{r:[0,s*.55,0]});
    for(const s of[-1,1]){k.box(ART.dark,.13,.24,.86,s*.37,.42,-.06,.055);for(let i=0;i<3;i++)k.sph(ART.steel,.036,s*.445,.45,-.36+i*.3,{ws:8,hs:6})}
    k.cyl(ART.iron,.08,.1,.24,.19,.72,-.52,{r:[-.7,0,0]});
    k.sph(col,.26,0,.66,.43,{ws:24,hs:18});
    for(const s of[-1,1]){
      k.box(ART.steel,.5,.28,.11,s*.22,.3,.64,.035,{r:[0,s*.46,0]});
      k.box(ART.iron,.52,.07,.14,s*.22,.17,.65,.025,{r:[0,s*.46,0]});
      k.add(taper([[s*.2,.76,.38],[s*.46,.76,.5],[s*.43,.8,.63],[s*.32,.9,.74]],.085,.012,18,10),ART.bone);
      k.tor(ART.dark,.075,.028,s*.28,.762,.42,{r:[0,s*1.15,0]});
    }
    solid(bodyG,k,mat);
    const v=part(bodyG,visorPatch(.266,.92,.48,3.4),glowMat(face),0,.66,.43);v.rotation.x=-.5;
    m.eyes=foeEyes(bodyG,.77,.668,.095,.07,-.58);
    m.muzzle=[0,.5,.9];
  }

  m.hotColor=new THREE.Color(ART.hostile);m.halo=glowSprite(ART.hostile,.65,0);m.halo.position.set(0,type==='bomber'||type==='shield'?1.15:.78,.45);bodyG.add(m.halo);
  m.flashMeshes=[];bodyG.traverse(object=>{if(object.isMesh&&object.material===mat)m.flashMeshes.push(object)});
  m.weapon=m.mortar??null;
  m.shieldArm=m.shield??null;m.shieldOpenAngle=1.28;
  if(m.shieldArm){m.shieldArm.name='scavenger-shield';root.userData.openGlow=glowSprite(ART.gold,.68,0);root.userData.openGlow.position.set(0,1.06,0);root.add(root.userData.openGlow)}
  return m;
}

// The shell settles around the fixed portal without shifting the aim.
export function resetHeroCharacterMotion(m){
  if(m.wings)poseShooter(m,0,0,0);
  if(!m.antennaMotion)return;
  m.artMat.color.setScalar(1);m.tip.material.color.copy(m.tipColor);m.glint.visible=true;
  for(const eye of m.eyes)eye.visible=true;
  Object.assign(m.antennaMotion,createAntennaMotion());
  m.ant.rotation.set(-m.faceTilt,0,m.antennaProfile.restZ);
  m.head.rotation.set(m.faceTilt,0,0);m.suspension.position.y=0;
  m.hadSlot=false;m.happyT=0;
  poseHeroFace(m,false,false,0,1);
}

// A disabled rig rests on its skids. A dark visor deliberately differs from
// the brief crossed eyes of a stun. Only this hero's own materials are dimmed.
export function poseDisabledHero(m){
  const side=m.id?1:-1;
  m.bodyG.position.y=-.027;m.bodyG.rotation.z=side*.035;
  m.suspension.position.y=-.085;m.head.rotation.set(.25,0,side*.18);
  m.ant.rotation.set(.38,0,side*.68);
  m.needle.rotation.z=1.15;
  m.artMat.color.setScalar(.38);m.tip.material.color.setScalar(.11);m.glint.visible=false;
  for(const eye of m.eyes)eye.visible=false;
  m.mouth.visible=false;
}

function poseHeroFace(m,stunned,focus,load,blink,glance=0){
  const happy=m.happyT>0&&!stunned;
  for(const eye of m.eyeParts){
    eye.open.visible=!stunned&&!happy;eye.happy.visible=happy;eye.dead.visible=stunned;
    eye.open.scale.y=blink*(1+load*.10);
    eye.pupil.position.x=-eye.side*.008+glance*.032;
    eye.pupil.position.y=focus?-.038:m.id?-.047:-.032;
    eye.sclera.geometry=load>=.35?eye.full:focus?eye.focus:eye.idle;
  }
  m.mouth.visible=happy;
}

export function updateHeroCharacterArt(view,m,h,time,dt,portrait=false){
  if(!m.art||!(dt>0))return;
  const drive=m.drive.motion,stunned=h.stun>0;
  const focus=!stunned&&((h.active&&!h.portalSuppressed)||!!h.slot);
  const caught=(h.catchFlash||0)**2,received=h.slot?clamp((h.chargeReadyT||0)/CFG.hero.receiveTime,0,1):0;
  const load=Math.max(caught,received),recoil=h.releaseKick||0;
  const mast=updateAntennaMotion(m.antennaMotion,m.antennaProfile,drive,m.root.rotation.y,load*.30+recoil*.35+drive.stagger*.24,dt);
  m.ant.rotation.set(mast.x-m.faceTilt,0,mast.z+m.antennaProfile.restZ);
  m.suspension.position.y=damp(m.suspension.position.y,-.072*load-.026*recoil,30,dt);
  m.head.rotation.x=damp(m.head.rotation.x,m.faceTilt-drive.pitch*.42+.11*load-.08*recoil,21,dt);
  // Only the posed pair in the title shot or the gallery exchange a glance.
  const glance=portrait&&!focus&&!stunned?(h.id?-1:1):0;
  m.head.rotation.z=damp(m.head.rotation.z,-drive.roll*.52+(h.id?1:-1)*(.08*load+.15*drive.stagger)-glance*(h.id?.14:.04),18,dt);
  if(m.hadSlot&&!h.slot&&recoil>0&&!stunned)m.happyT=.48;
  if(stunned||focus)m.happyT=0;
  m.hadSlot=!!h.slot;m.happyT=Math.max(0,m.happyT-dt);
  const bt=(time+h.id*1.85)%4.7,blink=bt<.16?1-.91*Math.sin(Math.PI*bt/.16)**2:1;
  poseHeroFace(m,stunned,focus,load,blink,glance);
  m.needle.rotation.z=1.15-clamp(h.charge,0,1)*2.3;
}

// Telegraph progress and fire/hit flashes already belong to the simulation.
// Using them directly also restores the right pose on a late network snapshot.
function poseShooter(m,tel,recoil,hit){
  const fold=hit*hit,spread=(1-fold)*Math.max(tel*(2-tel),recoil**4);
  m.artRig.position.y=-.042*spread-.035*fold;
  m.artRig.position.z=-.055*recoil;
  for(let i=0;i<m.wings.length;i++){
    const sign=i?1:-1,w=m.wings[i];
    w.position.y=.72+.105*spread-.045*fold;
    w.rotation.y=sign*(.65-.49*spread+.58*fold);
    w.rotation.z=sign*(-.78+1.50*spread-.23*fold);
  }
}

export function updateEnemyCharacterArt(view,m,e,time,dt){
  if(!m.art)return;
  const C=CFG.enemy[e.type],aim=e.state==='aim'||e.state==='telegraph';
  const tel=aim?clamp(e.t/(e.telegraphDuration??C.telegraph),0,1):0,recoil=e.fireFlash||0;
  m.eyes.sclera.color.set(0xffe9d2).lerp(m.hotColor,tel*.75);
  for(const q of m.eyes.list)q.e.scale.y=1-tel*.23;
  m.halo.material.opacity=tel*.22;
  if(m.wings)poseShooter(m,tel,recoil,e.flash||0);
  if(m.shieldArm){
    m.shieldArm.rotation.x=damp(m.shieldArm.rotation.x,e.open?m.shieldOpenAngle:0,9,dt);
    m.weak.visible=!!e.open;m.weak.scale.setScalar(1);
    m.root.userData.openGlow.visible=!!e.open;m.root.userData.openGlow.material.opacity=e.open?.16:0;
  }
  if(m.cannon){
    const base=m.cannon.userData.baseZ,target=e.type==='shield'&&!e.open?.19:base;
    m.cannon.position.z=damp(m.cannon.position.z,target-recoil*.045,22,dt);
  }
  if(m.mortar){
    m.mortar.position.y=damp(m.mortar.position.y,m.mortar.userData.baseY+tel*.018-recoil*.065,20,dt);
    m.muzzleMat.color.set(SCAVENGER_ART.bomber).multiplyScalar(.45+tel*1.5);
  }
}
