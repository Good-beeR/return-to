import { CFG, PAL } from '../config.js';
import { LEVELS } from '../levels.js';
import { TAU, css, clamp, len, norm, segAABB, mulberry32 } from '../math.js';
export function floorTexture(view,THREE,def){
    const W=1536,H=1024,room=LEVELS.indexOf(def),sx=W/(def.hx*2),sz=H/(def.hz*2),rnd=mulberry32(1701+room*123);
    const base=['#59615f','#505e64','#555d60'][room],seam=['#404b4c','#3e4c54','#424b50'][room],hi=['#6c7370','#65737a','#6b7172'][room];
    const px=x=>(x+def.hx)*sx,pz=z=>(z+def.hz)*sz;
    const t=view.canvasTex(W,H,g=>{
      g.fillStyle=base;g.fillRect(0,0,W,H);
      // Large slabs with subtle value variation, not a uniform checkerboard.
      for(let j=0;j<4;j++)for(let i=0;i<6;i++){
        const x=i*W/6,y=j*H/4,w=W/6,h=H/4;
        g.fillStyle=rnd()>.5?'rgba(220,225,209,.035)':'rgba(15,26,34,.055)';g.fillRect(x+2,y+2,w-4,h-4);
        g.strokeStyle=seam;g.lineWidth=2.5;g.strokeRect(x+1.5,y+1.5,w-3,h-3);
        g.strokeStyle=hi;g.lineWidth=1.5;g.beginPath();g.moveTo(x+4,y+h-4);g.lineTo(x+4,y+4);g.lineTo(x+w-4,y+4);g.stroke();
        g.fillStyle='rgba(20,30,34,.32)';for(const dx of[13,w-13])for(const dy of[13,h-13]){g.beginPath();g.arc(x+dx,y+dy,2.4,0,TAU);g.fill()}
      }
      // Layer of paint and surface wear: heavier at edges, deliberately quiet combat space.
      g.fillStyle='rgba(23,39,45,.18)';g.fillRect(0,0,W,78);g.fillRect(0,H-70,W,70);g.fillRect(0,0,69,H);g.fillRect(W-69,0,69,H);
      g.strokeStyle=room===1?'rgba(132,182,176,.57)':'rgba(225,183,103,.54)';g.lineWidth=5;g.strokeRect(37,34,W-74,H-68);
      g.strokeStyle='rgba(221,222,204,.16)';g.lineWidth=2;g.strokeRect(52,49,W-104,H-98);
      function mark(x,z,w,h,color){g.fillStyle=color;g.fillRect(px(x-w/2),pz(z-h/2),w*sx,h*sz)}
      function stripes(x,z,w,h){const X=px(x-w/2),Y=pz(z-h/2),A=w*sx,B=h*sz;g.save();g.beginPath();g.rect(X,Y,A,B);g.clip();g.fillStyle='rgba(31,39,42,.53)';g.fillRect(X,Y,A,B);g.fillStyle='rgba(223,179,93,.63)';for(let i=-B;i<A+B;i+=20){g.beginPath();g.moveTo(X+i,Y+B);g.lineTo(X+i+B,Y);g.lineTo(X+i+B+9,Y);g.lineTo(X+i+9,Y+B);g.fill()}g.restore()}
      for(const z of[-7.55,7.55])for(const x of[-9.5,9.5])stripes(x,z,2.8,.24);
      if(room===0){
        for(const z of[-3.9,3.9]){g.strokeStyle='rgba(222,212,182,.24)';g.lineWidth=4;g.setLineDash([35,26]);g.beginPath();g.moveTo(px(-10.6),pz(z));g.lineTo(px(10.6),pz(z));g.stroke();g.setLineDash([])}
      }else if(room===1){
        for(const x of[-5.3,5.3]){mark(x,0,1.35,14.4,'rgba(90,145,143,.12)');for(const off of[-.67,.67])mark(x+off,0,.048,14.4,'rgba(145,192,185,.36)');}
      }else{
        for(const x of[-3.8,3.8]){mark(x,-1,.30,11.8,'rgba(34,45,50,.38)');for(const off of[-.16,.16])mark(x+off,-1,.045,11.8,'rgba(198,163,91,.42)')}
      }
      for(let i=0;i<24;i++){
        const side=i%4,x=side===0?rnd()*W:side===1?rnd()*W:side===2?rnd()*120:W-rnd()*120,y=side===0?rnd()*145:side===1?H-rnd()*130:rnd()*H;
        g.save();g.translate(x,y);g.rotate(rnd()*Math.PI);g.fillStyle='rgba(24,36,41,.10)';g.beginPath();g.moveTo(-25,-9);g.lineTo(17,-13);g.lineTo(35,0);g.lineTo(20,15);g.lineTo(-18,10);g.closePath();g.fill();g.restore();
      }
      // Hand-placed hatches, flush with the ground (not fake collision objects).
      for(const [x,z] of [[-10,-3],[10,3],[-7.8,6.1],[7.8,-6.2]]){
        const X=px(x),Y=pz(z);g.fillStyle='rgba(30,40,44,.20)';g.fillRect(X-26,Y-17,52,34);g.strokeStyle='rgba(195,204,194,.23)';g.lineWidth=2;g.strokeRect(X-25,Y-16,50,32);
        g.fillStyle='rgba(31,41,46,.42)';for(let i=-2;i<=2;i++)g.fillRect(X+i*8-2,Y-11,4,22);
      }
      const cx=px(def.core.x),cz=pz(def.core.z);
      g.save();g.translate(cx,cz);g.strokeStyle='rgba(226,188,112,.58)';g.lineWidth=5;
      g.beginPath();g.arc(0,0,1.36*sx,0,TAU);g.stroke();
      for(let i=0;i<4;i++){const a=i*TAU/4+Math.PI/4;g.save();g.rotate(a);g.fillStyle='rgba(235,192,115,.58)';g.fillRect(-10,-1.67*sx,20,7);g.restore()}
      g.restore();
      if(def.emitter){const ex=px(def.emitter.x),ez=pz(def.emitter.z);g.strokeStyle='rgba(194,165,255,.55)';g.lineWidth=3;g.strokeRect(ex-43,ez-43,86,86);g.font='600 13px Arial,sans-serif';g.textAlign='center';g.fillStyle='rgba(194,165,255,.70)';g.fillText('HV / FAULT',ex,ez+58);}
      g.fillStyle='rgba(215,218,204,.30)';g.font='800 44px Arial,sans-serif';g.textAlign='left';g.textBaseline='middle';g.fillText('0'+(room+1),px(-10.7),pz(6.6));
      g.font='700 15px Arial,sans-serif';g.fillText(['PERIMETER / A','DISTRIBUTION / B','REACTOR / C'][room],px(-9.65),pz(6.64));
      // Sparse, low-contrast edge chips and fine scratches.
      g.lineWidth=1.5;for(let i=0;i<58;i++){const x=rnd()*W,y=rnd()*H;if(x>190&&x<W-190&&y>170&&y<H-170&&i%3!==0)continue;g.strokeStyle=i%2?'rgba(30,42,45,.23)':'rgba(219,219,196,.13)';g.beginPath();g.moveTo(x,y);g.lineTo(x+7+rnd()*24,y+(rnd()-.5)*8);g.stroke()}
    });view.roomDisposables.push(t);return t;
  }
export function crateKit(view,THREE,g,w,h,d,color,serial){
    view.round(g,w*.96,h*.90,d*.96,color,0,h*.48,0,{r:.085,shadow:true,ink:1.012});
    view.round(g,w,h*.14,d,PAL.iron,0,h*.12,0,{r:.05,shadow:true});view.round(g,w,h*.16,d,PAL.steelDk,0,h*.92,0,{r:.06,shadow:true});
    for(const s of[-1,1]){
      view.round(g,w*.12,h*.76,d*.99,PAL.iron,s*w*.42,h*.51,0,{r:.035});
      view.round(g,w*.92,h*.08,d*.10,PAL.creamDim,0,h*.8,s*d*.49,{r:.025});
      view.round(g,w*.27,h*.17,.06,PAL.iron,0,h*.53,s*d*.49,{r:.04});
      view.round(g,w*.19,h*.07,.04,PAL.steel,0,h*.53,s*(d*.49+.04),{r:.018});
    }
    view.decal(g,serial,w*.36,h*.16,-w*.16,h*.30,d*.50+.012,'#e5d6b7');
    for(const s of[-1,1])for(const z of[-1,1])view.rivet(g,s*w*.39,h+.006,z*d*.36,PAL.creamDim,'y',.044);
    for(const s of[-1,1])view.box(g,w*.10,.027,d*.58,PAL.ink,s*w*.16,h+.005,0);
  }
export function machineKit(view,THREE,g,w,h,d,room){
    // Collision footprint is untouched; the visual shell occupies that footprint.
    view.round(g,w,h*.83,d,PAL.steelDk,0,h*.44,0,{r:.10,shadow:true,ink:1.015});
    view.round(g,w,h*.13,d,PAL.iron,0,h*.09,0,{r:.04,shadow:true});
    view.round(g,w,h*.15,d,room===1?0x78918c:PAL.rustHi,0,h*.91,0,{r:.06,shadow:true});
    view.round(g,w*.91,.06,d*.82,PAL.iron,0,h-.015,0,{r:.05});
    const belt=new THREE.Mesh(view.geo(`belt:${w}:${d}`,()=>new THREE.PlaneGeometry(w*.80,d*.57).rotateX(-Math.PI/2)),view.beltMat);belt.position.y=h+.023;g.add(belt);
    for(const z of[-1,1]){view.round(g,w*.88,.12,.17,PAL.creamDim,0,h+.025,z*d*.41,{r:.035,shadow:true});
      view.round(g,w*.22,h*.46,.075,PAL.iron,-w*.29,h*.52,z*d*.50,{r:.035});for(let i=0;i<5;i++)view.box(g,w*.15,.045,.02,PAL.steelDk,-w*.29,h*.36+i*h*.07,z*(d*.50+.048));
      view.round(g,w*.30,h*.32,.085,PAL.iron,w*.22,h*.50,z*d*.50,{r:.035});
      view.round(g,w*.22,h*.19,.095,0x354c4a,w*.22,h*.52,z*d*.50,{r:.025});
      for(let i=0;i<3;i++)view.box(g,w*.04,.04,.018,i===2?PAL.creamDim:0x8dbbaa,w*.15+i*w*.07,h*.54,z*(d*.50+.057),{material:view.flatMat(i===2?PAL.creamDim:0x8dbbaa)});
    }
    view.decal(g,room===1?'SORT / 02':'PUMP / 03',w*.26,h*.18,0,h*.25,d*.50+.02,'#deded0');
    for(const s of[-1,1]){view.round(g,w*.10,h*.78,d*.99,PAL.iron,s*w*.435,h*.5,0,{r:.045,shadow:true});for(const z of[-1,1])view.rivet(g,s*w*.435,h*.76,z*(d*.5+.016),PAL.creamDim,'z',.048)}
  }
export function barrierKit(view,THREE,g,w,h,d,fragile=false){
    view.round(g,w*.99,h*.94,d*.98,fragile?0x92674e:0x63767b,0,h*.48,0,{r:.07,shadow:true,ink:1.012});
    view.round(g,w,h*.14,d,PAL.iron,0,h*.12,0,{r:.04,shadow:true});view.round(g,w,.11,d,fragile?PAL.rustHi:PAL.steel,0,h-.055,0,{r:.035,shadow:true});
    const long=d>w,L=long?d:w;
    const n=Math.max(1,Math.floor(L/.85));for(let i=0;i<n;i++){
      const pos=(i+.5)/n*L-L/2;
      if(long)for(const s of[-1,1])view.round(g,.065,h*.69,.12,PAL.iron,s*w*.5,h*.48,pos,{r:.025});
      else for(const s of[-1,1])view.round(g,.12,h*.69,.065,PAL.iron,pos,h*.48,s*d*.5,{r:.025});
    }
    if(fragile){const l=view.flat(g,long?d*.75:w*.75,.25,0xffffff,long?w*.501:0,h*.62,long?0:d*.501,{rot:long?[0,Math.PI/2,0]:[0,0,0],material:view.hazardFlat});
      view.decal(g,'BREAK',Math.min(w*.82,.88),.17,0,h*.36,d*.5+.014,'#f3d9b8');
      const rr=view.box(g,long?.09:w*.64,.03,long?d*.8:.09,PAL.rustHi,0,h+.015,0);}
  }
export function borderKit(view,THREE,g,w,def,room){
    const horizontal=w.hw>w.hd,front=horizontal&&w.z>0,north=horizontal&&w.z<0;
    const L=horizontal?w.hw*2:w.hd*2,t=horizontal?w.hd*2:w.hw*2;
    // Front is cut away, side walls taper toward camera, back remains a clear boundary.
    const h=front?.30:north?.92:.57;
    const shell=new THREE.Group();if(!horizontal)shell.rotation.y=Math.PI/2;g.add(shell);
    view.round(shell,L,h,t,0x3c5056,0,h/2,0,{r:.065,shadow:true});
    view.box(shell,L,.10,t+.025,PAL.steelDk,0,h-.025,0,{shadow:true});
    view.box(shell,L,.046,t+.045,room===1?0x819d98:0xb8955e,0,h+.052,0);
    view.box(shell,L,.08,t+.055,PAL.ink,0,.08,0);
    const n=Math.round(L/2.1);
    for(let i=0;i<n;i++){
      const x=-L/2+(i+.5)*L/n;
      view.round(shell,.19,h+.09,t+.07,PAL.iron,x,h*.5,0,{r:.035,shadow:true});
      if(north||!horizontal&&i%2===0){view.box(shell,.60,.075,.026,PAL.creamDim,x,h*.63,t/2+.018);}
    }
  }
export function tank(view,THREE,g,x,z,rad,h,c){
    view.cyl(g,rad*.86,rad,h*.13,PAL.iron,x,.08,z,{n:12,shadow:true});
    view.cyl(g,rad,rad,h*.72,c,x,h*.49,z,{n:12,shadow:true});
    view.cyl(g,rad*.72,rad,h*.15,c,x,h*.92,z,{n:12,shadow:true});
    for(const y of[h*.28,h*.70])view.cyl(g,rad*1.04,rad*1.04,.10,PAL.iron,x,y,z,{n:12});
    view.cyl(g,rad*.31,rad*.31,.16,PAL.steelDk,x,h+.045,z,{n:10});
  }
export function envBox(view,THREE,g,x,z,w,h,d,c,tag){
    const p=new THREE.Group();p.position.set(x,0,z);g.add(p);
    view.round(p,w,h,d,c,0,h/2,0,{r:.11,shadow:true});view.box(p,w+.05,.14,d+.04,PAL.iron,0,h-.07,0,{shadow:true});
    view.box(p,w+.035,.11,d+.03,PAL.steelDk,0,.10,0,{shadow:true});
    if(w>1){const n=Math.max(2,Math.round(w/.65));for(let i=0;i<n;i++)view.box(p,.07,h*.66,.07,PAL.steelDk,(i+.5)*w/n-w/2,h*.50,d*.5+.015)}
    if(tag)view.decal(p,tag,Math.min(w*.77,2.5),.30,0,h*.63,d*.5+.065,'#d0d5c7','#293d43');
    return p;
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
    if(view.roomGroup){view.scene.remove(view.roomGroup);for(const d of view.roomDisposables)d.dispose();view.roomDisposables.length=0}
    const def=LEVELS[view.sim.room],room=view.sim.room,grp=view.roomGroup=new THREE.Group(),set=new THREE.Group();grp.add(set);view.signs=[];view.valves=[];
    const hx=def.hx,hz=def.hz;
    const fm=new THREE.MeshStandardMaterial({map:view.floorTexture(def),roughness:.94,metalness:0});view.roomDisposables.push(fm);
    const floor=new THREE.Mesh(view.geo('floorExact',()=>new THREE.PlaneGeometry(hx*2,hz*2)),fm);floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;grp.add(floor);
    view.round(set,hx*2+1.33,.60,hz*2+1.30,0x364950,0,-.34,0,{r:.13,shadow:true});
    view.round(set,hx*2+1.82,.22,hz*2+1.77,0x22343c,0,-.70,0,{r:.10,shadow:true});
    // World under the raised slab; continuous, non-floating architecture.
    view.box(set,75,.4,70,0x283a42,0,-1.1,-3,{shadow:true});
    for(const x of[-1,1])for(let i=0;i<8;i++)view.round(set,.24,.34,1.13,0x53666a,x*(hx+.74),-.40,-hz+1+i*2,{r:.045,shadow:true});
    for(let i=0;i<10;i++)view.round(set,1.25,.25,.13,0x53666a,-hx+1.2+i*2.4,-.37,hz+.69,{r:.04,shadow:true});
    // Walkable geometry and collider IDs are the original ones. Low cover does not hide bullets.
    for(const w of view.sim.walls){if(w.emitterBase)continue;const wg=new THREE.Group();wg.position.set(w.x,0,w.z);wg.userData.wallId=w.id;grp.add(wg);
      const h=w.h||1.4,W=w.hw*2,D=w.hd*2;
      if(Math.abs(w.x)>hx||Math.abs(w.z)>hz){view.borderKit(wg,w,def,room)}
      else if(w.crate)view.crateKit(wg,W,Math.min(h,.98),D,room===1?0x66847e:0x9b7751,'C'+String(w.id).padStart(2,'0'));
      else if(w.machine)view.machineKit(wg,W,Math.min(h,1.28),D,room);
      else view.barrierKit(wg,W,Math.min(h,1.05),D,!!w.breakable);
      if(!w.breakable)view.batchStatic(wg);
    }
    // An authored exterior composition: silhouettes first, detail second.
    const exterior=new THREE.Group();set.add(exterior);
    const wallColor=room===1?0x40595e:room===2?0x485b60:0x455b60;
    view.box(exterior,hx*2+6,.22,6,0x354b51,0,-.72,-hz-3,{shadow:true});
    for(const x of[-1,1])view.box(exterior,3.2,.22,hz*2+2,0x364b51,x*(hx+2.55),-.72,0,{shadow:true});
    // A modular rear retaining wall with visible loading bays and steel pilasters.
    for(let i=0;i<6;i++){
      const x=-10.5+i*4.2;
      view.envBox(exterior,x,-hz-2.85,4.0,1.65+(i%3===0?.35:0),1.1,wallColor,null);
      view.round(exterior,.22,2.07,1.2,PAL.iron,x-2.02,.92,-hz-2.85,{r:.04,shadow:true});
      view.round(exterior,2.75,.65,.13,0x263b43,x,.68,-hz-2.22,{r:.055,shadow:true});
      for(let j=0;j<4;j++)view.box(exterior,2.54,.06,.04,0x566b6d,x,.45+j*.15,-hz-2.13);
    }
    // Room-specific landmarks, all beyond the arena wall.
    if(room===0){
      const left=view.envBox(exterior,-9.6,-hz-1.6,3.8,1.38,1.5,0x8d7053,'SALVAGE');
      const top=view.envBox(exterior,-9.3,-hz-2.0,2.8,1.05,1.25,0x667f7f,'07');top.position.y=1.35;
      const scrap=new THREE.Group();scrap.position.set(8.7,0,-hz-1.8);exterior.add(scrap);
      view.envBox(scrap,0,0,3.8,.65,1.4,0x786952,'SCRAP');
      for(let i=0;i<4;i++){const q=view.cyl(scrap,.44,.44,.17,0x293d43,-1.2+i*.74,.82+(i%2)*.24,-.05,{rot:[Math.PI/2,0,0],n:12,shadow:true});view.torus(scrap,.31,.06,0x718082,-1.2+i*.74,.82+(i%2)*.24,.05,{n:12})}
      view.tank(exterior,-hx-2.35,-4.7,.73,1.9,0x867758);view.tank(exterior,-hx-2.7,-2.8,.51,1.35,0x567177);
      view.envBox(exterior,hx+2.2,2.9,1.65,1.02,2.0,0x8a6e53,'');
    }else if(room===1){
      view.envBox(exterior,-8.7,-hz-1.95,4.0,2.1,1.4,0x516f71,'SERVICE');
      view.envBox(exterior,8.7,-hz-1.95,4.4,1.88,1.55,0x53656e,'DEPOT');
      for(const x of[-10,-7.2,7.3,10.1])view.round(exterior,.095,.85,.08,0x9fb7a2,x,1.13,-hz-1.09,{material:view.flatMat(0x9fb7a2),r:.02});
      view.envBox(exterior,-hx-2.2,1.5,1.8,1.25,3,0x516f71,'');view.envBox(exterior,hx+2.25,-2.8,1.9,1.42,3.4,0x62747d,'');
      for(const x of[-hx-2.2,hx+2.2]){view.box(exterior,.13,.14,2.8,0x75988f,x,1.3,-.3,{material:view.flatMat(0x75988f)});}
    }else{
      for(const x of[-8.9,-6.65,6.65,8.9])view.tank(exterior,x,-hz-1.8,.79,2.12+(Math.abs(x)>8?.35:0),0x6a807f);
      for(const x of[-7.8,7.8]){view.link(exterior,[x,.42,-hz-1.8],[x,1.8,-hz-1.8],.12,PAL.rustDk);}
      view.envBox(exterior,-hx-2.1,-2.9,1.6,1.45,3.5,0x69787b,'');view.envBox(exterior,hx+2.1,2.4,1.6,1.25,3.0,0x69787b,'');
    }
    // Pipework and stanchions in the rear lane. Lower than the sightline across the field.
    view.link(exterior,[-5.7,1.30,-hz-1.43],[5.7,1.30,-hz-1.43],.12,room===1?0x7d9690:0xa08258,{shadow:true});
    for(const x of[-5.7,-3.6,0,3.6,5.7]){
      view.cyl(exterior,.17,.17,.14,PAL.iron,x,1.30,-hz-1.43,{rot:[0,0,Math.PI/2]});
      if(Math.abs(x)>5)view.link(exterior,[x,.17,-hz-1.43],[x,1.30,-hz-1.43],.12,PAL.rustDk,{shadow:true});
    }
    for(const x of[-3.5,3.5]){
      const v=new THREE.Group();v.position.set(x,1.32,-hz-1.25);grp.add(v);view.torus(v,.21,.045,PAL.rustHi,0,0,0,{n:12});for(let i=0;i<3;i++){const sp=view.box(v,.36,.045,.045,PAL.rustHi);sp.rotation.z=i*Math.PI/3}view.valves.push(v);
    }
    // Distinctive signs mounted on the back of the arena, readable from the actual camera.
    const names=def.decor.signs;for(let i=0;i<2;i++){
      const x=i?4.7:-4.7,y=1.57,z=-hz-1.2;
      view.round(exterior,2.7,.55,.16,0x23383f,x,y,z,{r:.065,shadow:true});
      view.box(exterior,2.4,.035,.035,room===1?0x8db4a9:0xbe9c65,x,y+.205,z+.1);
      view.decal(exterior,names[i],2.42,.34,x,y,z+.10,'#dbd9bc');
      for(const s of[-1,1])view.link(exterior,[x+s*1.08,.90,z],[x+s*1.08,y-.23,z],.05,PAL.steelDk);
    }
    // Grounded industrial silhouettes around the diorama; no shapes cross the front wall.
    for(const s of[-1,1]){
      for(let i=0;i<3;i++){
        const z=-hz+1+i*5.2,x=s*(hx+1.42);
        view.round(exterior,.42,.49,.42,PAL.iron,x,.245,z,{r:.06,shadow:true});view.box(exterior,.27,.12,.28,0x9e9d7c,x,.46,z);
      }
      view.link(exterior,[s*(hx+1.38),.25,-hz+1],[s*(hx+1.38),.25,hz-1.2],.067,0x697b7b);
      view.link(exterior,[s*(hx+1.38),.43,-hz+1],[s*(hx+1.38),.43,hz-1.2],.045,0x697b7b);
      const low=new THREE.Group();low.position.set(s*(hx+1.9),-.45,hz+.8);exterior.add(low);view.round(low,1.4,.24,1.3,0x3c5359,0,.12,0,{r:.06,shadow:true});for(let i=0;i<4;i++)view.box(low,1.0,.035,.08,PAL.iron,0,.245,-.4+i*.25);
    }
    // Far skyline: 2-3 large shapes per side, kept low contrast and behind the arena.
    for(let i=0;i<8;i++){
      const x=-17.5+i*5.0,z=-hz-7-(i%3)*1.45,h=2.2+(i*17%5)*.62;
      const col=[0x30464d,0x354c53,0x3e555a][i%3];view.envBox(exterior,x,z,3.7,h,2.4,col,'');
      if(i%2===0){view.box(exterior,2.0,.6,1.5,0x3b5055,x+.25,h+.3,z);}
      for(let j=0;j<2;j++)view.box(exterior,.62,.055,.03,0x78918e,x-.5+j*1.05,h*.64,z+1.22,{material:view.flatMat(0x78918e)});
    }
    view.stackPos=[[-hx-2.5,-hz-3.8],[hx+2.5,-hz-3.8]];
    for(const [x,z] of view.stackPos){view.cyl(exterior,.34,.47,3.0,PAL.steelDk,x,1.05,z,{n:10,shadow:true});view.cyl(exterior,.44,.44,.20,PAL.iron,x,2.53,z,{n:10});view.cyl(exterior,.27,.27,.035,PAL.ink,x,2.648,z,{n:10});}
    view.batchStatic(set);view.scene.add(grp);view.builtVersion=view.sim.roomVersion;
    for(let i=0;i<view.smoke.length;i++){const s=view.smoke[i],p=view.stackPos[i%2];s.userData.x=p[0];s.userData.z=p[1]}
    view.fitCamera(def);
  }
