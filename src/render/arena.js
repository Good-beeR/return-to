import { PAL } from '../config.js';
import { LEVELS } from '../levels.js';
import { TAU } from '../math.js';

// The three yards share a manufactured kit. Colour and large service equipment
// distinguish their jobs; the playable floor stays quieter than the robots.
const ARENA_COLORSETS=[
  {floor:'#66736f',seam:'#4e605f',deck:0x405a61,shell:0x4c6870,roof:0x70858a,crate:0x9a7958,accent:0xa99a77},
  {floor:'#607378',seam:'#4b6269',deck:0x3e5962,shell:0x45686e,roof:0x74928f,crate:0x6a8780,accent:0x9da88f},
  {floor:'#606e77',seam:'#4a5e69',deck:0x3f5663,shell:0x4c6475,roof:0x768a97,crate:0x88816a,accent:0xaaa18a}
];
function arenaColors(room){return ARENA_COLORSETS[room]||ARENA_COLORSETS[0];}

export function floorTexture(view,THREE,def){
  const W=1536,H=1024,room=LEVELS.indexOf(def),colors=arenaColors(room),sx=W/(def.hx*2),sz=H/(def.hz*2);
  const px=x=>(x+def.hx)*sx,pz=z=>(z+def.hz)*sz;
  const texture=view.canvasTex(W,H,g=>{
    g.fillStyle=colors.floor;g.fillRect(0,0,W,H);
    // Twelve large concrete/enamel panels, with a single quiet expansion seam.
    for(let row=0;row<3;row++)for(let col=0;col<4;col++){
      const x=col*W/4,y=row*H/3,w=W/4,h=H/3;
      g.fillStyle=(row*3+col)%4===0?'rgba(213,226,217,.025)':'rgba(24,44,53,.018)';
      g.fillRect(x+2,y+2,w-4,h-4);
      g.strokeStyle=colors.seam;g.globalAlpha=.48;g.lineWidth=1.8;
      g.strokeRect(x+1,y+1,w-2,h-2);g.globalAlpha=1;
      g.strokeStyle='rgba(208,222,215,.075)';g.lineWidth=1;
      g.beginPath();g.moveTo(x+3,y+h-3);g.lineTo(x+3,y+3);g.lineTo(x+w-3,y+3);g.stroke();
    }
    function mark(x,z,w,d,color){g.fillStyle=color;g.fillRect(px(x-w/2),pz(z-d/2),w*sx,d*sz);}
    function serviceDashes(x,z,w){
      for(let i=0;i<3;i++)mark(x+(i-1)*w*.28,z,w*.16,.055,'rgba(215,211,182,.34)');
    }
    // A flush service strip seats the wall; it is not another bright court frame.
    g.fillStyle='rgba(26,48,57,.15)';g.fillRect(0,0,W,30);g.fillRect(0,H-30,W,30);g.fillRect(0,30,30,H-60);g.fillRect(W-30,30,30,H-60);
    for(const wall of def.walls){
      if(!wall.crate&&!wall.machine)continue;
      mark(wall.x,wall.z,wall.hw*2+.18,wall.hd*2+.18,'rgba(32,49,56,.12)');
      serviceDashes(wall.x,wall.z+wall.hd+.22,Math.min(wall.hw*1.6,2.4));
    }
    if(room===0){
      // Loading-bay registration marks live beside the rear stores, not across combat.
      for(const x of[-9.55,9.55]){
        mark(x,-7.2,2.7,.035,'rgba(215,211,182,.23)');
        for(const end of[-1,1])mark(x+end*1.33,-6.98,.035,.43,'rgba(215,211,182,.23)');
      }
    }else if(room===1){
      // Two broad maintenance access strips explain the distribution machine.
      for(const x of[-5.25,5.25]){
        mark(x,0,.72,13.2,'rgba(138,173,170,.045)');
        for(const z of[-5.9,5.9])serviceDashes(x,z,.72);
      }
    }else{
      // Closed cable channels flank the central aisle. No raised false obstacles.
      for(const x of[-3.8,3.8]){
        mark(x,-1,.21,11.1,'rgba(26,45,57,.16)');
        mark(x-.105,-1,.022,11.1,'rgba(189,206,202,.13)');
        for(const z of[-6.5,4.5])mark(x,z,.34,.12,'rgba(181,187,172,.24)');
      }
    }
    // A few intentionally placed access covers replace random stains and scratches.
    for(const [x,z] of [[-10.65,2.5],[10.65,-2.8]]){
      mark(x,z,.66,.42,'rgba(27,46,54,.18)');
      g.strokeStyle='rgba(193,210,204,.16)';g.lineWidth=1.4;g.strokeRect(px(x-.33),pz(z-.21),.66*sx,.42*sz);
      for(const dx of[-.14,.14])mark(x+dx,z,.045,.24,'rgba(25,44,52,.28)');
    }
    // The reactor's own bright ring remains the focal signal; floor paint is secondary.
    const cx=px(def.core.x),cz=pz(def.core.z);
    g.strokeStyle='rgba(219,211,179,.26)';g.lineWidth=3;
    for(let i=0;i<4;i++){const a=i*TAU/4+.18;g.beginPath();g.arc(cx,cz,1.53*sx,a,a+.56);g.stroke();}
    if(def.emitter){
      const ex=px(def.emitter.x),ez=pz(def.emitter.z);
      g.strokeStyle='rgba(171,170,203,.35)';g.lineWidth=2;g.strokeRect(ex-36,ez-36,72,72);
      g.font='600 12px Arial,sans-serif';g.textAlign='center';g.fillStyle='rgba(193,196,209,.43)';g.fillText('HV',ex,ez+50);
    }
    g.fillStyle='rgba(218,225,211,.28)';g.font='800 52px Arial,sans-serif';g.textAlign='left';g.textBaseline='middle';
    g.fillText('0'+(room+1),px(-10.8),pz(6.7));
    g.font='700 14px Arial,sans-serif';g.fillStyle='rgba(210,222,211,.24)';
    g.fillText(['RECLAIM / A','DISTRIBUTION / B','COOLING / C'][room],px(-9.65),pz(6.72));
  });
  view.roomDisposables.push(texture);return texture;
}

export function crateKit(view,THREE,g,w,h,d,color,serial){
  const lid=new THREE.Color(color).lerp(new THREE.Color(0x9aa9a2),.18).getHex();
  view.round(g,w*.97,h*.83,d*.97,color,0,h*.48,0,{r:.085,shadow:true,ink:1.009});
  view.round(g,w,h*.16,d,PAL.iron,0,h*.08,0,{r:.045,shadow:true});
  view.round(g,w,h*.15,d,lid,0,h*.875,0,{r:.06,shadow:true});
  // One recessed lid and two broad latches read as a storage case from above.
  view.round(g,w*.72,.035,d*.62,PAL.iron,0,h-.024,0,{r:.045});
  view.round(g,w*.64,.034,d*.53,color,0,h-.018,0,{r:.035});
  for(const s of[-1,1])view.round(g,w*.12,.035,d*.25,PAL.steelDk,s*w*.40,h-.018,0,{r:.02});
  view.round(g,w*.44,h*.19,.045,PAL.iron,0,h*.43,d*.486,{r:.025});
  view.round(g,w*.27,h*.065,.038,0x899b98,0,h*.44,d*.494,{r:.015});
  view.decal(g,serial,w*.24,h*.12,-w*.28,h*.68,d*.488,'#c9d0bc');
}

export function machineKit(view,THREE,g,w,h,d,room){
  const colors=arenaColors(room),modules=w>5?3:2,span=w*.85/modules;
  // The full collider footprint stays solid and visible, including the contact plinth.
  const plinth=h*.15,shellBottom=plinth-.025,shellTop=h-.145,face=d*.485;
  // Inset the shell beneath full-size structural layers. The former full-size
  // shell/lid shared wide vertical faces where their heights overlapped.
  view.round(g,w*.97,shellTop-shellBottom,d*.97,colors.shell,0,(shellTop+shellBottom)*.5,0,{r:.10,shadow:true,ink:1.009});
  view.round(g,w,plinth,d,PAL.iron,0,plinth*.5,0,{r:.045,shadow:true});
  view.round(g,w,.13,d,colors.roof,0,h-.10,0,{r:.06,shadow:true});
  view.round(g,w*.91,.035,d*.78,PAL.iron,0,h-.025,0,{r:.05});
  for(let i=0;i<modules;i++){
    const x=(i-(modules-1)/2)*span;
    view.round(g,span*.91,.04,d*.67,colors.roof,x,h-.021,0,{r:.045});
    if(modules===3&&i===1){
      view.round(g,span*.62,.018,d*.34,colors.shell,x,h-.007,0,{r:.03});
      view.box(g,span*.46,.012,.075,colors.accent,x,h+.004,0);
    }else{
      // Three large cooling apertures, rather than a miniature striped conveyor.
      for(let slot=0;slot<3;slot++)view.round(g,span*.66,.012,d*.095,PAL.iron,x,h+.002,(slot-1)*d*.18,{r:.018});
    }
  }
  for(const x of[-w*.35,w*.35]){
    view.round(g,w*.20,h*.39,.060,PAL.iron,x,h*.43,face+.025,{r:.035});
    view.round(g,w*.16,h*.27,.035,colors.shell,x,h*.43,face+.056,{r:.025});
  }
  view.decal(g,room===1?'02 / RELAY':'03 / COOLANT',w*.35,h*.15,0,h*.46,face+.020,'#c5d0bf');
  for(const s of[-1,1])view.round(g,w*.055,h*.70,d*.98,PAL.steelDk,s*w*.453,h*.49,0,{r:.025});
}

export function barrierKit(view,THREE,g,w,h,d,fragile=false){
  const body=fragile?0x936d52:0x4a646e,cap=fragile?0xac8865:0x6c858b,roof=fragile?0x997755:0x789096;
  view.round(g,w*.99,h*.88,d*.99,body,0,h*.48,0,{r:.075,shadow:true,ink:1.009});
  view.round(g,w,h*.17,d,PAL.iron,0,h*.085,0,{r:.045,shadow:true});
  view.round(g,w,.13,d,cap,0,h-.105,0,{r:.045,shadow:true});
  const long=d>w,L=long?d:w,n=Math.max(1,Math.round(L/1.75)),pitch=L/n;
  // Large removable armour panels define the long baffles and small junction blocks.
  for(let i=0;i<n;i++){
    const pos=(i+.5)*pitch-L/2,pw=long?w*.79:pitch*.86,pd=long?pitch*.86:d*.79;
    view.round(g,pw,.022,pd,PAL.iron,long?0:pos,h-.027,long?pos:0,{r:.035});
    view.round(g,pw*.91,.023,pd*.91,roof,long?0:pos,h-.013,long?pos:0,{r:.025});
  }
  view.round(g,w*.58,h*.35,.035,PAL.iron,0,h*.44,d*.496,{r:.025});
  view.round(g,w*.49,h*.24,.025,body,0,h*.44,d*.501,{r:.018});
  if(fragile){
    // The breakable panel keeps an unmistakable hazard band, inside its original shell.
    view.flat(g,w*.68,Math.min(d*.34,.68),0xffffff,0,h+.006,0,{rot:[-Math.PI/2,0,0],material:view.hazardFlat});
    view.decal(g,'BREAK',Math.min(w*.68,.78),.15,0,h*.43,d*.51,'#ecd6b6');
  }else{
    view.box(g,Math.min(w*.30,.45),.012,.11,0xa7aa95,-w*.20,h+.004,-d*.34);
  }
}

export function borderKit(view,THREE,g,w,def,room){
  const horizontal=w.hw>w.hd,front=horizontal&&w.z>0,north=horizontal&&w.z<0;
  const L=horizontal?w.hw*2:w.hd*2,t=horizontal?w.hd*2:w.hw*2,h=front?.30:north?.92:.57,colors=arenaColors(room);
  // The low front wall and all collision dimensions are retained. The matte cap
  // no longer makes a bright continuous frame around the playable floor.
  const shell=new THREE.Group();if(!horizontal)shell.rotation.y=Math.PI/2;g.add(shell);
  view.round(shell,L-.04,h,t-.025,0x344e59,0,h/2,0,{r:.06,shadow:true});
  view.box(shell,L,.085,t+.015,0x627a80,0,h-.025,0,{shadow:true});
  view.box(shell,L,.075,t+.035,PAL.iron,0,.065,0);
  const sections=Math.max(2,Math.round(L/4.2));
  for(let i=0;i<sections;i++){
    const x=-L/2+(i+.5)*L/sections;
    view.round(shell,.16,h+.045,t+.025,PAL.steelDk,x,h*.5,0,{r:.025,shadow:true});
    if(north||i===0||i===sections-1)view.box(shell,.42,.012,t*.38,colors.accent,x,h+.025,0);
  }
}

export function tank(view,THREE,g,x,z,rad,h,c){
  view.cyl(g,rad*.92,rad,h*.13,PAL.iron,x,h*.065,z,{n:12,shadow:true});
  view.cyl(g,rad,rad,h*.74,c,x,h*.50,z,{n:12,shadow:true});
  view.cyl(g,rad*.72,rad,h*.12,c,x,h*.93,z,{n:12,shadow:true});
  view.cyl(g,rad*1.015,rad*1.015,.075,PAL.steelDk,x,h*.31,z,{n:12});
  view.cyl(g,rad*.28,rad*.28,.12,PAL.iron,x,h+.015,z,{n:10});
}

export function envBox(view,THREE,g,x,z,w,h,d,c,tag){
  const p=new THREE.Group();p.position.set(x,0,z);g.add(p);
  const face=d*.48,shellBottom=.10,shellTop=h-.08;
  // A separate inset shell and raised lid have different exposed planes.
  // Matching body/roof tops at exactly h made camera shake reveal z-fighting.
  view.round(p,w*.96,shellTop-shellBottom,d*.96,c,0,(shellTop+shellBottom)*.5,0,{r:.08,shadow:true});
  view.box(p,w,.14,d,PAL.iron,0,.07,0,{shadow:true});
  view.round(p,w,.12,d,0x607a80,0,h-.06,0,{r:.045,shadow:true});
  // A single large service door replaces rows of generic ribs.
  view.round(p,w*.78,h*.58,.060,PAL.iron,0,h*.48,face+.024,{r:.035});
  view.round(p,w*.70,h*.48,.032,c,0,h*.48,face+.054,{r:.025});
  if(tag)view.decal(p,tag,Math.min(w*.68,2.5),Math.min(.25,h*.20),0,h*.52,face+.086,'#c5d0bf');
  return p;
}

// Architectural scale is set by a full-height access door, not by scaling a
// storage case. Exterior buildings share a plinth, cornice and recessed glazing.
function stationBuilding(view,THREE,parent,{x,z,w,h,d,color,roof,wide=false}){
  const building=new THREE.Group();building.position.set(x,0,z);parent.add(building);
  const face=d*.5;
  view.round(building,w,h-.20,d,color,0,(h+.20)*.5,0,{r:.12,shadow:true});
  view.round(building,w+.06,.23,d+.06,PAL.iron,0,.115,0,{r:.045,shadow:true});
  view.round(building,w+.06,.18,d+.06,roof,0,h+.025,0,{r:.045,shadow:true});
  // Solid parts stand clear of the wall surface; no layered coplanar facades.
  const door=(x,width,height,loading)=>{
    view.round(building,width+.18,height+.14,.075,PAL.iron,x,height*.5+.15,face+.046,{r:.04});
    view.round(building,width,height,.045,PAL.steelDk,x,height*.5+.15,face+.103,{r:.025});
    if(loading){
      for(const y of[.70,1.30])view.box(building,width-.12,.045,.025,color,x,y,face+.146);
    }else{
      view.round(building,.10,.26,.055,0x93a79e,x+width*.29,.97,face+.15,{r:.02});
    }
    view.box(building,width+.28,.10,.15,roof,x,height+.28,face+.065,{shadow:true});
  };
  if(wide){
    for(const x of[-w*.325,w*.325])door(x,Math.min(3.55,w*.27),1.96,true);
    door(0,1.12,1.80,false);
  }else door(0,Math.min(1.18,w*.47),1.80,false);
  const glassWidth=wide?w*.80:w*.66,glassY=h-.48;
  view.round(building,glassWidth,.46,.075,PAL.iron,0,glassY,face+.046,{r:.035});
  view.round(building,glassWidth-.17,.29,.035,0x69868a,0,glassY,face+.106,{r:.018});
  for(const x of wide?[-w*.255,0,w*.255]:[0])view.box(building,.075,.39,.065,color,x,glassY,face+.12);
  if(!wide){
    // One large roof ventilator gives the side wings a readable stepped top.
    view.round(building,w*.59,.42,d*.42,PAL.steelDk,0,h+.32,-d*.13,{r:.055,shadow:true});
    view.round(building,w*.61,.075,d*.44,roof,0,h+.565,-d*.13,{r:.025});
    for(const dx of[-.18,.18])view.box(building,w*.16,.018,d*.29,PAL.iron,dx*w,h+.612,-d*.13);
  }
  return building;
}
export function batchStatic(view,THREE,group){
    // Batch the non-interactive scenery by material, preserving geometry normals and UVs.
    group.updateMatrixWorld(true);const buckets=new Map(),inv=group.matrixWorld.clone().invert();
    group.traverse(o=>{if(!o.isMesh||o.material.transparent||Array.isArray(o.material)||!o.geometry.attributes.normal||!o.geometry.attributes.uv||o.children.length)return;
      const key=`${o.material.id}:${o.castShadow}:${o.receiveShadow}`;let b=buckets.get(key);if(!b)buckets.set(key,b={items:[],mat:o.material,cast:o.castShadow,receive:o.receiveShadow});b.items.push(o)});
    for(const b of buckets.values()){
      if(b.items.length<3)continue;let count=0;for(const m of b.items)count+=m.geometry.index?m.geometry.index.count:m.geometry.attributes.position.count;
      const p=new Float32Array(count*3),n=new Float32Array(count*3),u=new Float32Array(count*2),vec=new THREE.Vector3(),normal=new THREE.Vector3();let i=0;
      for(const m of b.items){const mat=inv.clone().multiply(m.matrixWorld),nm=new THREE.Matrix3().getNormalMatrix(mat),geo=m.geometry,pa=geo.attributes.position,na=geo.attributes.normal,ua=geo.attributes.uv,idx=geo.index,N=idx?idx.count:pa.count;
        for(let j=0;j<N;j++,i++){const k=idx?idx.getX(j):j;vec.fromBufferAttribute(pa,k).applyMatrix4(mat);normal.fromBufferAttribute(na,k).applyMatrix3(nm).normalize();p.set([vec.x,vec.y,vec.z],i*3);n.set([normal.x,normal.y,normal.z],i*3);u.set([ua.getX(k),ua.getY(k)],i*2)}
        m.removeFromParent();
      }
      const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(p,3));geo.setAttribute('normal',new THREE.BufferAttribute(n,3));geo.setAttribute('uv',new THREE.BufferAttribute(u,2));view.roomDisposables.push(geo);
      const mesh=new THREE.Mesh(geo,b.mat);mesh.castShadow=b.cast;mesh.receiveShadow=b.receive;group.add(mesh);
    }
  }
export function rebuildRoom(view,THREE){
  if(view.roomGroup){view.scene.remove(view.roomGroup);for(const d of view.roomDisposables)d.dispose();view.roomDisposables.length=0;}
  const def=LEVELS[view.sim.room],room=view.sim.room,colors=arenaColors(room),grp=view.roomGroup=new THREE.Group(),set=new THREE.Group();
  grp.add(set);view.signs=[];view.valves=[];
  const hx=def.hx,hz=def.hz;
  const fm=new THREE.MeshStandardMaterial({map:view.floorTexture(def),roughness:.96,metalness:0});view.roomDisposables.push(fm);
  const floor=new THREE.Mesh(view.geo('floorExact',()=>new THREE.PlaneGeometry(hx*2,hz*2)),fm);
  floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;grp.add(floor);
  view.round(set,hx*2+1.33,.60,hz*2+1.30,0x344e59,0,-.34,0,{r:.13,shadow:true});
  view.round(set,hx*2+1.82,.22,hz*2+1.77,0x243b46,0,-.70,0,{r:.10,shadow:true});
  view.box(set,75,.4,70,0x2d434e,0,-1.1,-3,{shadow:true});
  // Four broad structural mounts replace the fine teeth around the plinth.
  for(const x of[-9,-3,3,9])view.round(set,1.05,.20,.14,0x516b73,x,-.38,hz+.69,{r:.035,shadow:true});
  for(const x of[-1,1])for(const z of[-5.5,4.7])view.round(set,.22,.29,1.2,0x516b73,x*(hx+.74),-.40,z,{r:.035,shadow:true});
  // Only render existing simulation walls. IDs, transforms and footprint sizes
  // remain untouched, including breakable-wall visibility and emitter ownership.
  for(const w of view.sim.walls){
    if(w.emitterBase)continue;
    const wg=new THREE.Group();wg.position.set(w.x,0,w.z);wg.userData.wallId=w.id;grp.add(wg);
    const h=w.h||1.4,W=w.hw*2,D=w.hd*2;
    if(Math.abs(w.x)>hx||Math.abs(w.z)>hz)view.borderKit(wg,w,def,room);
    else if(w.crate)view.crateKit(wg,W,Math.min(h,.98),D,colors.crate,'C'+String(w.id).padStart(2,'0'));
    else if(w.machine)view.machineKit(wg,W,Math.min(h,1.28),D,room);
    else view.barrierKit(wg,W,Math.min(h,1.05),D,!!w.breakable);
    if(!w.breakable)view.batchStatic(wg);
  }
  const exterior=new THREE.Group();set.add(exterior);
  // A continuous service deck actually meets the bases of its equipment.
  // It sits beyond the physical perimeter, never inside the combat footprint.
  view.round(exterior,hx*2+4.8,.26,4.4,colors.deck,0,-.13,-hz-2.65,{r:.07,shadow:true});
  // The side walks meet the rear deck at z=-hz-.45, without overlapping tops.
  for(const s of[-1,1])view.round(exterior,2.7,.25,hz*2+.45,colors.deck,s*(hx+1.95),-.125,-.225,{r:.06,shadow:true});
  // A full-height station hall anchors the yard. The upper roof may continue
  // beyond a tight gameplay frame; the visible facade reads as architecture.
  stationBuilding(view,THREE,exterior,{x:0,z:-hz-1.92,w:13.6,h:3.20,d:2.04,color:0x405b65,roof:0x647e86,wide:true});
  // Side wings sit entirely beyond the collision perimeter. They establish the
  // scale beside the robots without projecting over the playable floor.
  const wingHeights=room===0?[2.85,3.38]:room===1?[3.20,2.90]:[3.00,3.55];
  stationBuilding(view,THREE,exterior,{x:-hx-2.0,z:2.0,w:2.68,h:wingHeights[0],d:3.8,color:colors.shell,roof:colors.roof});
  stationBuilding(view,THREE,exterior,{x:hx+2.0,z:-2.1,w:2.68,h:wingHeights[1],d:3.5,color:room===0?0x536973:colors.shell,roof:colors.roof});
  if(room===0){
    // Reclamation: a compact cargo stack and a two-spool loading cradle.
    view.envBox(exterior,-9.5,-hz-1.6,3.7,1.05,1.55,0x89765a,'CARGO');
    const upper=view.envBox(exterior,-9.85,-hz-1.86,2.35,.67,1.2,0x687d7e,'07');upper.position.y=1.05;
    view.envBox(exterior,8.7,-hz-1.65,3.7,.51,1.4,0x766d58,'');
    for(const x of[7.85,9.55]){
      view.cyl(exterior,.48,.48,.59,0x354e5b,x,1.0,-hz-1.64,{rot:[Math.PI/2,0,0],n:12,shadow:true});
      view.cyl(exterior,.48,.48,.10,0x7d9191,x,1.0,-hz-1.29,{rot:[Math.PI/2,0,0],n:12,shadow:true});
      view.cyl(exterior,.18,.18,.11,PAL.iron,x,1.0,-hz-1.23,{rot:[Math.PI/2,0,0],n:10});
    }
    view.tank(exterior,-hx-2,-4.7,.73,2.25,0x758986);
  }else if(room===1){
    // Distribution: two switchgear cabinets connected to the same service bus.
    for(const [x,w,h] of[[-8.75,3.55,1.44],[8.65,3.8,1.22]]){
      view.envBox(exterior,x,-hz-1.68,w,h,1.5,colors.shell,x<0?'CONTROL':'RELAY');
      view.box(exterior,w*.53,.045,.085,0x9baea0,x,h-.15,-hz-.88);
    }
  }else{
    // Cooling: paired pressure vessels, grouped rather than scattered as skyline.
    for(const x of[-8.95,-7.15,7.15,8.95])view.tank(exterior,x,-hz-1.75,.71,Math.abs(x)>8?1.82:1.57,0x728a92);
    for(const x of[-8.05,8.05])view.link(exterior,[x-.75,.45,-hz-.94],[x+.75,.45,-hz-.94],.10,0x526d7d,{shadow:true});
  }
  // One legible manifold and two valve wheels; no repeated micro-fasteners.
  view.link(exterior,[-5.7,2.13,-hz-.76],[5.7,2.13,-hz-.76],.11,0x728b8b,{shadow:true});
  for(const x of[-5.7,5.7])view.link(exterior,[x,.16,-hz-.76],[x,2.13,-hz-.76],.11,PAL.steelDk,{shadow:true});
  for(const x of[-3.5,3.5]){
    const valve=new THREE.Group();valve.position.set(x,2.13,-hz-.60);grp.add(valve);
    view.torus(valve,.18,.04,0xa08263,0,0,0,{n:12});
    for(const a of[0,Math.PI/2]){const spoke=view.box(valve,.30,.038,.038,0xa08263);spoke.rotation.z=a;}
    view.valves.push(valve);
  }
  const names=def.decor.signs;
  for(let i=0;i<2;i++){
    const x=i?4.65:-4.65,y=1.34,z=-hz-.70,plaque=new THREE.Group();
    plaque.position.set(x,y,z);plaque.rotation.x=-20*Math.PI/180;exterior.add(plaque);
    // Both shell and lettering share a shallow physical tilt toward the reader.
    // This is a fixed sign, not a camera-facing UI billboard.
    view.round(plaque,2.9,.70,.12,0x2b4651,0,0,0,{r:.045,shadow:true});
    view.decal(plaque,names[i],2.50,.42,0,0,.073,'#c8d1c1');
    for(const s of[-1,1])view.link(exterior,[x+s*1.07,0,z-.16],[x+s*1.07,y-.02,z-.06],.045,PAL.steelDk);
  }
  // Side service conduits are low and outside the collision wall. The foreground
  // stays cut away so enemies, projectiles and the heroes' feet are never hidden.
  for(const s of[-1,1]){
    for(const z of[-5.9,5.8]){
      view.round(exterior,.36,.33,.40,PAL.iron,s*(hx+1.37),.165,z,{r:.04,shadow:true});
      view.box(exterior,.23,.06,.24,0x7f9695,s*(hx+1.37),.31,z);
    }
    view.link(exterior,[s*(hx+1.37),.16,-5.9],[s*(hx+1.37),.16,5.8],.065,0x536e79);
    const drain=new THREE.Group();drain.position.set(s*(hx+1.9),-.46,hz+.65);exterior.add(drain);
    view.round(drain,1.35,.20,1.15,0x3b5663,0,.1,0,{r:.05,shadow:true});
    for(const z of[-.31,0,.31])view.box(drain,.96,.025,.10,PAL.iron,0,.205,z);
  }
  // Two quiet exhaust stacks ground the existing ambient smoke. Their top height
  // remains aligned with renderer.js; the former eight-building skyline is gone.
  view.stackPos=[[-hx-1.9,-hz-1.10],[hx+1.9,-hz-1.10]];
  for(const [x,z] of view.stackPos){
    view.cyl(exterior,.31,.40,2.52,PAL.steelDk,x,1.26,z,{n:10,shadow:true});
    view.cyl(exterior,.39,.39,.18,PAL.iron,x,2.54,z,{n:10});
    view.cyl(exterior,.25,.25,.03,PAL.ink,x,2.645,z,{n:10});
  }
  view.batchStatic(set);view.scene.add(grp);view.builtVersion=view.sim.roomVersion;
  for(let i=0;i<view.smoke.length;i++){const smoke=view.smoke[i],position=view.stackPos[i%2];smoke.userData.x=position[0];smoke.userData.z=position[1];}
  view.fitCamera(def);
}
