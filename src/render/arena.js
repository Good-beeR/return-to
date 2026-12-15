import { LEVELS } from '../levels.js';
import { TAU, mulberry32 } from '../math.js';
import { ART_PALETTE } from './palette.js';
import { getLocationArt } from './factions.js';
import { createCharacterArt } from './character-art.js';
import { buildOperationMarkers } from './collector.js';
import { industrialCassette, industrialLatch, industrialVent, industrialFrame } from './industrial-kit.js';

// The scavengers reuse shipping frames, old machinery and strapped scrap.
// Saturated colours belong to players, projectiles and operation signals.
function arenaSeed(def){return [...(def.id??'yard')].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,723);}
// Small, self-lit fixtures use baked texture halos rather than scene lights or
// bloom. Their muted colours and fixed positions keep combat signals dominant.
function arenaLitSign(view,THREE,parent,label,side){
  const tint=side?'#86689a':'#ab7959',face=side?'#c2afce':'#d7ad79';
  const texture=view.canvasTex(640,160,g=>{
    const glow=g.createRadialGradient(320,80,10,320,80,260);
    glow.addColorStop(0,side?'rgba(181,149,199,.14)':'rgba(233,189,122,.14)');
    glow.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=glow;g.fillRect(0,0,640,160);
    g.font='900 94px "Russo One",Arial,sans-serif';g.textAlign='center';g.textBaseline='middle';
    g.shadowColor=tint;g.shadowBlur=20;g.fillStyle=tint;g.fillText(label,320,83,590);
    g.shadowBlur=7;g.fillText(label,320,83,590);g.shadowBlur=0;g.fillStyle=face;g.fillText(label,320,83,590);
  });
  const material=new THREE.MeshBasicMaterial({map:texture,transparent:true,depthWrite:false,toneMapped:false});
  view.roomDisposables.push(texture,material);
  const mesh=view.flat(parent,2.61,.53,0xffffff,0,0,.108,{material});mesh.name='yard-lit-sign';
}

export function floorTexture(view,THREE,def){
  const W=1536,H=1024,art=getLocationArt(def),rnd=mulberry32(arenaSeed(def));
  const sx=W/(def.hx*2),sz=H/(def.hz*2),px=x=>(x+def.hx)*sx,pz=z=>(z+def.hz)*sz;
  const texture=view.canvasTex(W,H,g=>{
    g.fillStyle=art.floor;g.fillRect(0,0,W,H);
    const mark=(x,z,w,d,color)=>{g.fillStyle=color;g.fillRect(px(x-w/2),pz(z-d/2),w*sx,d*sz);};
    const path=(points,color,width)=>{g.strokeStyle=color;g.lineWidth=width;g.beginPath();points.forEach(([x,z],i)=>i?g.lineTo(px(x),pz(z)):g.moveTo(px(x),pz(z)));g.stroke();};
    // Broad paint variation and a quiet centre keep the line of fire clear.
    const wash=(x,z,r,color)=>{
      const gradient=g.createRadialGradient(px(x),pz(z),0,px(x),pz(z),r*sx);
      gradient.addColorStop(0,color);gradient.addColorStop(1,'rgba(0,0,0,0)');
      g.fillStyle=gradient;g.fillRect(px(x-r),pz(z-r),2*r*sx,2*r*sz);
    };
    const seam=g.createRadialGradient(W/2,H/2,120,W/2,H/2,W*.46);
    seam.addColorStop(0,'rgba(35,24,49,.16)');seam.addColorStop(1,art.seam);
    const rivet=(x,y)=>{
      g.fillStyle='rgba(20,12,30,.38)';g.beginPath();g.arc(x,y+1.0,2.4,0,TAU);g.fill();
      g.fillStyle='rgba(237,219,218,.15)';g.beginPath();g.arc(x,y-.7,1.3,0,TAU);g.fill();
    };
    for(let row=0;row<5;row++)for(let col=-1;col<5;col++){
      const shift=row%2?W/10:0,x0=Math.max(0,col*W/5+shift),x1=Math.min(W,(col+1)*W/5+shift),y=row*H/5,h=H/5,w=x1-x0;
      if(w<=0)continue;
      g.fillStyle=(row+col)%3===0?'rgba(234,216,218,.040)':'rgba(24,16,35,.035)';g.fillRect(x0+2,y+2,w-4,h-4);
      g.strokeStyle=seam;g.globalAlpha=.59;g.lineWidth=2;g.strokeRect(x0+1,y+1,w-2,h-2);g.globalAlpha=1;
      g.strokeStyle='rgba(237,219,218,.10)';g.lineWidth=1;g.beginPath();g.moveTo(x0+4,y+h-4);g.lineTo(x0+4,y+4);g.lineTo(x1-4,y+4);g.stroke();
      for(const x of[x0+13,x1-13])for(const z of[y+13,y+h-13])rivet(x,z);
    }
    for(const [x,z,w,d] of [[4.8,-5.7,2.4,1.2],[-5.7,5.6,1.85,.95]]){
      const xx=px(x-w/2),zz=pz(z-d/2),ww=w*sx,dd=d*sz;
      g.fillStyle='rgba(25,15,34,.24)';g.fillRect(xx-2,zz+3,ww+4,dd+2);
      g.fillStyle='rgba(166,112,89,.30)';g.fillRect(xx,zz,ww,dd);
      g.strokeStyle='rgba(225,196,179,.16)';g.lineWidth=2;g.strokeRect(xx+2,zz+2,ww-4,dd-4);
      for(const bx of[xx+10,xx+ww/2,xx+ww-10])for(const by of[zz+10,zz+dd-10])rivet(bx,by);
    }
    wash(-6.4,-5.7,7,'rgba(34,24,47,.23)');
    wash(5.4,4.7,6,'rgba(29,21,39,.19)');
    if(def.id==='crash_site'){
      // Scored metal leading to the stranded ship. Taper the scratches before
      // they reach the first exchange. All marks are baked into the floor.
      for(const [x,z,run] of [[-7.5,-1.25,7.2],[-5.3,-2.62,5.9]]){
        const scrape=(offset,from,to,color,width)=>{
          const point=t=>[x+offset+run*t*(.64-.13*t),z-run*t];
          path([point(from),point((from+to)/2),point(to)],color,width);
        };
        scrape(0,.17,1,'rgba(35,21,41,.16)',35);
        scrape(-.12,.10,.95,'rgba(29,17,36,.24)',8);
        scrape(-.19,.06,.37,'rgba(229,183,149,.17)',3);
        scrape(.16,.29,1,'rgba(26,15,34,.21)',6);
        scrape(.25,.58,1,'rgba(223,165,129,.12)',4);
        scrape(-.45,.36,.53,'rgba(29,17,36,.17)',3);
      }
      // Small patches of screen tone soften the transition into the dark rim.
      g.fillStyle='rgba(23,14,32,.24)';
      for(const [x,z,direction] of [[-11.8,-7.8,1],[11.8,7.8,-1]]){
        for(let row=0;row<20;row++)for(let col=0;col<28;col++){
          const r=4.2*(1-col/29-row/21);if(r<.85)continue;
          g.beginPath();g.arc(px(x)+direction*(col*14+(row%2)*7),pz(z)+direction*row*14,r,0,TAU);g.fill();
        }
      }
    }
    for(const wall of def.walls){
      if(Math.abs(wall.x)>def.hx||Math.abs(wall.z)>def.hz||wall.breakable)continue;
      // Only immovable objects leave contact shadows in the floor paint.
      g.shadowColor='rgba(14,8,25,.84)';g.shadowBlur=.55*sx;g.shadowOffsetX=4096;
      g.fillStyle='#160f20';g.fillRect(px(wall.x-wall.hw)-4096-4,pz(wall.z-wall.hd)-4,wall.hw*2*sx+8,wall.hd*2*sz+8);
      g.shadowOffsetX=0;g.shadowBlur=0;g.shadowColor='transparent';
      if(!wall.crate&&!wall.machine)continue;
      const w=Math.min(wall.hw*1.6,2.4),z=wall.z+wall.hd+.20;
      for(let i=0;i<3;i++)mark(wall.x+(i-1)*w*.30,z,w*.17,.06,'rgba(222,185,120,.32)');
      if(wall.crate){
        const edge=wall.x+wall.hw,base=wall.z+wall.hd;
        for(let i=0;i<8;i++){
          const dz=.15*i,len=.36-.022*i;
          path([[edge+.08,base-dz],[edge+len,base-dz-len]],'rgba(25,14,34,.28)',3);
        }
      }
    }
    // Flush service channels run by the sides, not through the combat centre.
    for(const side of[-1,1]){
      const x=side*(def.hx-1.10);
      path([[x,-def.hz+.7],[x,def.hz-1.9]],'rgba(29,21,40,.20)',9);
      path([[x-.065,-def.hz+.7],[x-.065,def.hz-1.9]],'rgba(217,208,210,.08)',2);
      for(const z of[-5.0,1.8,5.6])mark(x,z,.36,.065,'rgba(208,178,132,.25)');
    }
    for(const [x,z] of [[-def.hx+1.6,1.8],[def.hx-1.6,-2.5]]){
      mark(x,z,.66,.47,'rgba(30,22,42,.22)');
      g.strokeStyle='rgba(204,195,205,.14)';g.lineWidth=2;g.strokeRect(px(x-.33),pz(z-.235),.66*sx,.47*sz);
      for(const dx of[-.17,0,.17])mark(x+dx,z,.045,.30,'rgba(16,12,23,.32)');
    }
    for(let i=0;i<8;i++){
      const side=i%2?1:-1,x=side*(def.hx-.65-rnd()*1.25),z=-def.hz+1+rnd()*(def.hz*2-2);
      path([[x,z],[x-side*.19,z+.16],[x-side*.40,z+.19],[x-side*.50,z+.37]],'rgba(27,18,38,.22)',2);
    }
    if(def.id==='navigation_wreck')for(const x of[-3.9,3.9]){
      mark(x,-2,.17,8.0,'rgba(27,21,40,.22)');mark(x-.09,-2,.025,8.0,'rgba(206,206,217,.16)');
    }
    if(def.id==='battery_yard'||def.id==='salvage_court')for(const x of[-7.0,7.0]){
      path([[x-1,-5.7],[x-1,-6.4],[x+1,-6.4],[x+1,-5.7]],'rgba(211,186,135,.20)',3);mark(x,-6.0,.38,.07,'rgba(211,186,135,.22)');
    }
    // Registration belongs to the authored stop, not the moving collector.
    const dock=def.operation?.dock??def.core,cx=px(dock.x),cz=pz(dock.z);
    wash(dock.x,dock.z,4.2,'rgba(242,176,91,.12)');
    g.strokeStyle='rgba(229,190,126,.28)';g.lineWidth=4;
    for(let i=0;i<4;i++){const a=i*TAU/4+.18;g.beginPath();g.arc(cx,cz,1.16*sx,a,a+.56);g.stroke();}
    if(def.emitter){
      const ex=px(def.emitter.x),ez=pz(def.emitter.z);g.strokeStyle='rgba(181,156,255,.32)';g.lineWidth=2;g.strokeRect(ex-36,ez-36,72,72);
      g.font='700 13px Arial,sans-serif';g.textAlign='center';g.fillStyle='rgba(204,191,226,.44)';g.fillText('HV',ex,ez+50);
    }
    // A stamped silhouette repeats the landmark on the far edge of the yard.
    const stamp='rgba(226,202,161,.30)',left=-def.hx+1.55,base=def.hz-1.4;
    g.textBaseline='middle';g.textAlign='left';g.fillStyle=stamp;g.font='900 90px "Russo One",Arial,sans-serif';
    g.fillText(def.actBattle?String(def.actBattle).padStart(2,'0'):art.code,px(left),pz(base+.055));
    const icon=(points,width=7)=>path(points.map(([x,z])=>[left+2.9+x,base+z]),stamp,width);
    if(art.landmark==='ship'){
      icon([[-.7,.22],[-.35,.04],[-.23,.04],[0,-.55],[.23,.04],[.35,.04],[.7,.22]],10);
      icon([[-.44,.36],[.44,.36]]);
    }else if(art.landmark==='cells'){
      for(const x of[-.39,0,.39])icon([[x,-.4],[x,.44]],15);
    }else if(art.landmark==='furnace'){
      icon([[-.5,.4],[-.5,-.4],[.5,-.4],[.5,.4]],10);
      for(const x of[-.16,.16])icon([[x,.4],[x,0]]);
    }else if(art.landmark==='dish'){
      icon([[-.56,.04],[-.19,.18],[.16,.03],[.35,-.24],[.36,-.56]]);
      icon([[.12,.06],[-.2,-.4]]);icon([[.23,.39],[.11,.02]]);
    }else{
      icon([[-.57,-.44],[.57,-.44]]);icon([[0,-.43],[0,.14],[.21,.28],[0,.48],[-.22,.31]]);
    }
    for(let i=0;i<750;i++){g.fillStyle=i%2?'rgba(242,218,222,.025)':'rgba(21,13,31,.055)';g.fillRect(rnd()*W,rnd()*H,1+rnd()*2,1+rnd()*2);}
    // Feather the rim in the floor texture, independent of resolution and HUD.
    for(const [x,z,dx,dz] of [[0,0,98,0],[W,0,-98,0],[0,0,0,93],[0,H,0,-68]]){
      const edge=g.createLinearGradient(x,z,x+dx,z+dz);
      edge.addColorStop(0,'rgba(15,9,26,.67)');edge.addColorStop(.21,'rgba(15,9,26,.36)');edge.addColorStop(1,'rgba(15,9,26,0)');
      g.fillStyle=edge;g.fillRect(x+Math.min(0,dx),z+Math.min(0,dz),Math.abs(dx)||W,Math.abs(dz)||H);
    }
  });
  view.roomDisposables.push(texture);return texture;
}

export function crateKit(view,THREE,g,w,h,d,color,serial){
  const light=new THREE.Color(color).lerp(new THREE.Color(ART_PALETTE.creamDim),.24).getHex();
  industrialFrame(view,THREE,g,{w,h,d,color,cap:light,name:'salvage-case'});
  // Broad recessed wood panels, cast corners and two strap saddles replace the
  // tiny crossed lattice. This is the same repair grammar as enemy armour.
  for(const s of[-1,1]){
    view.round(g,w*.37,h*.56,.045,color,s*w*.205,h*.49,d/2-.022,{r:.06});
    view.round(g,w*.13,h*.81,d*.98,ART_PALETTE.iron,s*w*.31,h*.49,0,{r:Math.min(w,h,d)*.04});
    view.round(g,w*.15,h*.10,d*.81,light,s*w*.31,h*.91,0,{r:.035});
  }
  // The roof is visible from the actual game camera: timber grain comes from
  // three large boards, and the two steel straps wrap visibly over the lid.
  view.round(g,w*.81,.025,d*.82,ART_PALETTE.iron,0,h*.989,0,{r:.05});
  for(let i=0;i<3;i++)view.round(g,w*.25,.042,d*.78,i===1?color:light,(i-1)*w*.26,h*1.012,0,{r:.025});
  for(const x of[-w*.31,w*.31]){
    view.round(g,w*.12,.055,d*.97,ART_PALETTE.iron,x,h*1.046,0,{r:.022});
    view.round(g,w*.17,.061,d*.17,light,x,h*1.075,d*.15,{r:.026});
  }
  industrialLatch(view,THREE,g,{w:Math.min(w*.24,.34),h:h*.25,x:0,y:h*.47,z:d/2-.006,color:light});
  view.decal(g,serial,w*.23,h*.13,-w*.22,h*.68,d/2+.006,'#e5d7bc');
}

export function machineKit(view,THREE,g,w,h,d,theme){
  const art=getLocationArt({id:g.userData.locationId,theme}),dark=ART_PALETTE.ink;
  const cellY=h*.45,bodyH=h*.53;
  industrialFrame(view,THREE,g,{w,h:bodyH,d,color:art.shell,cap:art.roof,name:'machine-chassis'});
  // Deep front sockets and cast corner guards keep the true solid footprint
  // visible. The working components occupy the top, like a robot's equipment.
  industrialVent(view,THREE,g,{w:w*.38,h:bodyH*.42,x:-w*.19,y:bodyH*.50,z:d/2-.018,color:art.roof,rows:2});
  industrialLatch(view,THREE,g,{w:Math.min(.24,w*.12),h:bodyH*.40,x:w*.29,y:bodyH*.51,z:d/2-.009,color:art.accent});
  if(art.landmark==='cells'){
    const count=w>2.7?3:2,pitch=(w-.20)/count;
    for(let i=0;i<count;i++)industrialCassette(view,THREE,g,{w:pitch*.88,h:h*.67,d:d*.82,color:art.shell,cap:art.roof,stripe:art.accent,cells:true,x:(i-(count-1)/2)*pitch,y:cellY,name:'battery-rack-cassette-'+i});
  }else if(art.landmark==='dish'){
    const topH=h*.51;
    industrialCassette(view,THREE,g,{w:w*.48,h:topH,d:d*.78,color:art.shell,cap:art.roof,stripe:0xb6bbb2,x:-w*.17,y:cellY,name:'navigation-processor'});
    const bx=w*.29;
    view.cyl(g,Math.min(w*.14,d*.31),Math.min(w*.17,d*.36),topH*.65,ART_PALETTE.iron,bx,cellY+topH*.34,0,{n:16,shadow:true});
    view.cyl(g,Math.min(w*.14,d*.31),Math.min(w*.14,d*.31),topH*.16,art.roof,bx,cellY+topH*.76,0,{n:16,shadow:true});
    view.cyl(g,Math.min(w*.085,d*.19),Math.min(w*.085,d*.19),.035,0x617c89,bx,cellY+topH*.86,0,{n:16});
  }else if(art.landmark==='furnace'){
    view.round(g,w*.94,h*.51,d*.94,art.shell,0,h*.735,0,{r:Math.min(w,h,d)*.14,shadow:true});
    const radius=Math.min(w*.25,h*.28);
    view.cyl(g,radius*1.14,radius*1.14,.08,ART_PALETTE.iron,0,h*.65,d/2-.012,{n:20,rot:[Math.PI/2,0,0],shadow:true});
    view.torus(g,radius,.06,art.accent,0,h*.65,d/2+.037,{n:20});
    view.cyl(g,radius*.80,radius*.80,.022,dark,0,h*.65,d/2+.048,{n:20,rot:[Math.PI/2,0,0]});
    for(const s of[-1,1])view.round(g,w*.16,h*.43,d*.98,art.roof,s*w*.37,h*.78,0,{r:.09,shadow:true});
    industrialVent(view,THREE,g,{w:w*.47,h:h*.25,x:0,y:h*.97,z:-d*.11,color:art.roof,turn:0,rows:2}).rotation.x=-Math.PI/2;
  }else{
    industrialCassette(view,THREE,g,{w:w*.66,h:h*.57,d:d*.86,color:art.shell,cap:art.roof,stripe:art.accent,y:cellY,name:'service-cassette'});
    for(const s of[-1,1])view.round(g,w*.12,h*.43,d*.77,art.accent,s*w*.41,h*.69,0,{r:Math.min(w,h,d)*.065,shadow:true});
  }
  view.decal(g,art.landmark==='cells'?'CELL / 02':art.landmark==='dish'?'NAV / 03':art.landmark==='furnace'?'HEAT / 04':'SALVAGE',Math.min(1.05,w*.34),.14,0,bodyH*.82,d/2+.008,'#d7cdbb');
}

export function barrierKit(view,THREE,g,w,h,d,fragile=false){
  const body=fragile?0x936047:0x70667d,cap=fragile?0xba855c:0xa198a9;
  industrialFrame(view,THREE,g,{w,h,d,color:body,cap,name:fragile?'breakable-salvage':'cast-bulkhead'});
  if(fragile){
    for(const x of[-w*.31,w*.31])view.round(g,w*.12,h*.80,d*.98,ART_PALETTE.iron,x,h*.49,0,{r:.045});
    view.flat(g,w*.56,Math.min(d*.34,.58),0xffffff,0,h+.012,0,{rot:[-Math.PI/2,0,0],material:view.hazardFlat});
    industrialLatch(view,THREE,g,{w:Math.min(w*.24,.30),h:h*.25,y:h*.49,z:d/2-.005,color:cap});
  }else{
    const long=d>w,L=long?d:w,n=Math.max(1,Math.round(L/1.6)),pitch=L/n;
    for(let i=0;i<n;i++){
      const at=(i+.5)*pitch-L/2,pw=long?w*.67:pitch*.74,pd=long?pitch*.74:d*.67;
      view.round(g,pw,.05,pd,ART_PALETTE.iron,long?0:at,h-.01,long?at:0,{r:Math.min(pw,pd)*.19});
      view.round(g,pw*.76,.072,pd*.75,body,long?0:at,h+.018,long?at:0,{r:Math.min(pw,pd)*.14});
    }
    industrialVent(view,THREE,g,{w:w*.65,h:h*.39,y:h*.50,z:d/2-.025,color:cap,rows:2});
    view.round(g,Math.min(w*.28,.36),.035,d*.18,ART_PALETTE.creamDim,-w*.20,h+.041,-d*.25,{r:.018});
  }
}

export function borderKit(view,THREE,g,w,def,theme){
  const art=getLocationArt(def),horizontal=w.hw>w.hd,front=horizontal&&w.z>0,north=horizontal&&w.z<0;
  const L=horizontal?w.hw*2:w.hd*2,t=horizontal?w.hd*2:w.hw*2,h=front?.26:north?.92:.56;
  const shell=new THREE.Group();if(!horizontal)shell.rotation.y=Math.PI/2;g.add(shell);
  view.round(shell,L,h*.22,t,0x3a3047,0,h*.11,0,{r:.025,shadow:true,ink:1.021});
  const sections=Math.max(1,Math.round(L/2.5)),step=L/sections;
  for(let i=0;i<sections;i++){
    const x=-L/2+(i+.5)*step;
    view.round(shell,step-.035,h-.08,t-.04,art.shell,x,(h-.08)/2+.05,0,{r:.045,shadow:true});
    view.round(shell,step-.018,.105,t,art.roof,x,h-.028,0,{r:.028,shadow:true,ink:1.022});
    if(north){
      view.round(shell,step*.68,.40,.038,0x453b50,x,.43,t/2-.001,{r:.025});
      if(i%3===0)for(let k=0;k<3;k++)view.box(shell,step*.43,.037,.020,0x2d2538,x,.34+k*.10,t/2+.028);
      else{
        view.box(shell,step*.45,.13,.025,0x2d2538,x,.43,t/2+.026);
        const lamp=i%2?0xb99563:0x9c7eaa;
        view.box(shell,step*.34,.037,.016,lamp,x,.465,t/2+.048,{material:view.flatMat(lamp)});
      }
    }
    if(!front)view.box(shell,.27,.016,t*.55,art.accent,x,h+.033,0);
  }
}

export function tank(view,THREE,g,x,z,rad,h,c){
  view.cyl(g,rad*.96,rad,h*.12,0x382e44,x,h*.06,z,{n:12,shadow:true});view.cyl(g,rad,rad,h*.72,c,x,h*.48,z,{n:12,shadow:true});
  view.cyl(g,rad*.70,rad,h*.15,c,x,h*.915,z,{n:12,shadow:true});
  for(const y of[h*.28,h*.70])view.cyl(g,rad*1.015,rad*1.015,.075,ART_PALETTE.iron,x,y,z,{n:12});
  view.cyl(g,rad*.24,rad*.24,.10,ART_PALETTE.iron,x,h+.015,z,{n:10});
}

export function envBox(view,THREE,g,x,z,w,h,d,c,tag){
  const p=new THREE.Group();p.position.set(x,0,z);g.add(p);
  const top=new THREE.Color(c).lerp(new THREE.Color(ART_PALETTE.steel),.33).getHex();
  industrialFrame(view,THREE,p,{w,h,d,color:c,cap:top,name:'cargo-container'});
  for(const s of[-1,1]){
    view.round(p,w*.105,h*.70,d*.98,ART_PALETTE.iron,s*w*.34,h*.49,0,{r:Math.min(h,d)*.055});
    industrialLatch(view,THREE,p,{w:Math.min(.24,w*.12),h:Math.min(.31,h*.31),x:s*w*.34,y:h*.50,z:d/2-.002,color:top});
  }
  // One broad inset panel and a seam communicate storage at gameplay scale.
  view.round(p,w*.50,h*.44,.040,ART_PALETTE.iron,0,h*.50,d/2-.018,{r:.07});
  view.round(p,w*.46,h*.36,.035,c,0,h*.50,d/2+.008,{r:.045});
  if(tag)view.decal(p,tag,Math.min(w*.40,2.1),Math.min(.24,h*.20),0,h*.52,d/2+.029,'#ded1ba');
  return p;
}

// Only ordinary, opaque static meshes are merged. Shared resources stay cached;
// the extra buffers belong to this room and are disposed on a location change.
export function batchStatic(view,THREE,group){
  group.updateMatrixWorld(true);const buckets=new Map(),inv=group.matrixWorld.clone().invert();
  group.traverse(o=>{
    if(!o.isMesh||o.isInstancedMesh||o.material.transparent||Array.isArray(o.material)||!o.geometry.attributes.normal||!o.geometry.attributes.uv)return;
    const key=`${o.material.id}:${o.castShadow}:${o.receiveShadow}`;let bucket=buckets.get(key);
    if(!bucket)buckets.set(key,bucket={items:[],mat:o.material,cast:o.castShadow,receive:o.receiveShadow});bucket.items.push(o);
  });
  for(const bucket of buckets.values()){
    if(bucket.items.length<3)continue;
    let count=0;for(const m of bucket.items)count+=m.geometry.index?m.geometry.index.count:m.geometry.attributes.position.count;
    const positions=new Float32Array(count*3),normals=new Float32Array(count*3),smooth=new Float32Array(count*3),uvs=new Float32Array(count*2),vec=new THREE.Vector3(),normal=new THREE.Vector3();let i=0;
    for(const m of bucket.items){
      const mat=inv.clone().multiply(m.matrixWorld),nm=new THREE.Matrix3().getNormalMatrix(mat),geo=m.geometry,pa=geo.attributes.position,na=geo.attributes.normal,sa=geo.attributes.aSmooth??na,ua=geo.attributes.uv,idx=geo.index,N=idx?idx.count:pa.count;
      for(let j=0;j<N;j++,i++){
        const k=idx?idx.getX(j):j;vec.fromBufferAttribute(pa,k).applyMatrix4(mat);normal.fromBufferAttribute(na,k).applyMatrix3(nm).normalize();
        positions.set([vec.x,vec.y,vec.z],i*3);normals.set([normal.x,normal.y,normal.z],i*3);normal.fromBufferAttribute(sa,k).applyMatrix3(nm).normalize();smooth.set([normal.x,normal.y,normal.z],i*3);uvs.set([ua.getX(k),ua.getY(k)],i*2);
      }
      m.removeFromParent();
    }
    const geo=new THREE.BufferGeometry();geo.setAttribute('position',new THREE.BufferAttribute(positions,3));geo.setAttribute('normal',new THREE.BufferAttribute(normals,3));geo.setAttribute('aSmooth',new THREE.BufferAttribute(smooth,3));geo.setAttribute('uv',new THREE.BufferAttribute(uvs,2));view.roomDisposables.push(geo);
    const mesh=new THREE.Mesh(geo,bucket.mat);mesh.castShadow=bucket.cast;mesh.receiveShadow=bucket.receive;group.add(mesh);
  }
}

// The compressed scrap is a backdrop. Four cached meshes carry baked light
// and occlusion, so neither the key shadow map nor combat flashes relight it.
function yardScrapGeometry(view,THREE,variant){
  const k=createCharacterArt(view,THREE).kit(),cube=view.geo('yard-scrap-cube',()=>new THREE.BoxGeometry(1,1,1));
  const plate=(color,w,h,d,x,y,z,yaw=0,roll=0)=>k.add(cube,color,{s:[w,h,d],p:[x,y,z],r:[0,yaw,roll]});
  const base=[0x55495e,0x604851,0x49475b,0x52475c][variant],strap=0x251d31;
  if(variant===3){
    // Silhouettes in the back rows and supporting tiers under other bales.
    plate(base,1.56,1.09,1.52,0,.545,0);
    for(const x of[-.47,.47])plate(0x362b42,.115,.045,1.52,x,1.09,0);
  }else{
    k.box(base,1.58,1.10,1.55,0,.55,0,.17,{seg:1});
    plate(0x715955,.51,.30,.095,-.17,.54,.75,0,.18);
    plate(0x60566a,.32,.27,.078,.22,.73,.749,0,-.25);
    for(const x of[-.49,.49]){
      plate(strap,.112,.058,1.56,x,1.105,0);
      plate(strap,.112,1.06,.062,x,.56,.77);
    }
    if(variant===0){
      plate(0x6c5a5a,.73,.10,.46,-.05,1.11,-.25,.25);
      plate(0x433745,.57,.11,.41,.13,1.12,.21,-.19);
      plate(0x6a6275,.18,.08,.56,-.27,1.15,.22,.36);
    }else if(variant===1){
      k.tor(0x34293f,.268,.108,0,1.13,.14,{a:5,b:10,r:[Math.PI/2,0,0]});
      plate(0x79594f,.66,.135,.17,0,1.11,-.46,-.22);
    }else{
      for(let j=0;j<3;j++)plate(j===1?0x73534d:0x5c576c,.75,.12,.19,.02,1.11,-.4+j*.36,-.17);
    }
  }
  const geo=k.build([0,.9,.42]),{normal,color}=geo.attributes;
  for(let i=0;i<color.count;i++){
    const shade=normal.getY(i)>.7?1:normal.getY(i)>.25?.81:.58;
    color.setXYZ(i,color.getX(i)*shade,color.getY(i)*shade,color.getZ(i)*shade);
  }
  return geo;
}

function arenaScrapSurround(view,THREE,parent,def){
  const {hx,hz}=def,rnd=mulberry32(arenaSeed(def)+917);
  const piles=[[],[],[],[]],entryX=def.operation?.entryPath[0]?.x??0;
  // Vary the skyline in large banks instead of giving every column a random
  // height. The ship, service gate and approach to the ramp stay open.
  const mound=(x,z)=>Math.max(0,1-Math.hypot(x*.27,z*.22));
  for(let i=-13;i<=13;i++)for(let j=-9;j<=9;j++){
    const x=i*1.75,z=j*1.75,dx=Math.abs(x)-hx,dz=Math.abs(z)-hz;
    const distance=Math.max(dx,dz);
    if(distance<1.95)continue;
    if(z>hz&&Math.abs(x-entryX)<2.45)continue;
    if(z<-hz&&Math.abs(x)<4.85&&dz<5.4)continue;
    if(Math.abs(x)>hx+1&&dx<3&&Math.abs(z+hz+1)<1.9)continue;
    const side=Math.sign(x),rise=Math.max(mound(dx-3.5,z+4+side*2),mound(dx-4,z-5+side*1.8),mound(Math.abs(x)-9,z+hz+4));
    const tiers=1+Math.floor(2.65*rise+rnd()*.81);
    const dim=(.76+rnd()*.18)/(1+.085*(distance-2)**2);
    const baseY=z<-hz&&dz<4&&dx<2.2?0:-1.14;
    const columnX=x+(rnd()-.5)*.35,columnZ=z+(rnd()-.5)*.39;
    for(let n=0;n<tiers;n++){
      const cap=n===tiers-1,variant=cap&&distance<5?Math.floor(rnd()*3):3;
      const yaw=(rnd()-.5)*.41+(rnd()<.32?Math.PI/2:0);
      piles[variant].push({x:columnX+(rnd()-.5)*.14,y:baseY+n*1.09,z:columnZ+(rnd()-.5)*.16,
        yaw,scale:.94+rnd()*.13,height:cap?.76+rnd()*.47:1,dim:dim*(cap?1:.74)});
    }
  }
  const material=new THREE.MeshBasicMaterial({vertexColors:true,toneMapped:false});
  view.roomDisposables.push(material);
  const transform=new THREE.Object3D(),color=new THREE.Color();
  piles.forEach((list,variant)=>{
    if(!list.length)return;
    const geo=view.geo('yard-scrap-'+variant,()=>yardScrapGeometry(view,THREE,variant));
    const mesh=new THREE.InstancedMesh(geo,material,list.length);
    mesh.name='scrap-bank-'+variant;
    list.forEach((item,index)=>{
      transform.position.set(item.x,item.y,item.z);transform.rotation.y=item.yaw;
      transform.scale.set(item.scale,item.height,item.scale);transform.updateMatrix();
      mesh.setMatrixAt(index,transform.matrix);mesh.setColorAt(index,color.setScalar(item.dim));
    });
    parent.add(mesh);view.roomDisposables.push(mesh);
  });
}

function arenaLocationLandmark(view,THREE,parent,def){
  const root=new THREE.Group();root.name='location-landmark-'+def.id;parent.add(root);const art=getLocationArt(def),rear=-def.hz-1.03,dark=0x352c42;
  if(art.landmark==='ship'){
    const final=def.id==='launch_pad',ship=new THREE.Group();ship.name='stranded-ship';ship.position.set(0,0,-def.hz-2.75);root.add(ship);
    // The same salvage craft lists to port at the crash, then departs upright.
    // Keep even the cockpit dim enough to frame the heroes in the title view.
    if(!final)ship.rotation.set(.02,.13,.115);
    const hull=final?0x988b84:0x685968,cowl=final?0xb4a69a:0x82717a;
    const trim=final?0xab7955:0x875745,wingPaint=final?0x787c94:0x5d576f;
    for(const s of[-1,1]){
      const footY=final?.15:.15-s*.21;
      view.link(ship,[s*1.38,.83,-.35],[s*1.84,footY,.55],.10,ART_PALETTE.iron,{shadow:true});
      view.round(ship,.58,.20,.82,dark,s*1.85,footY,.55,{r:.06,shadow:true});
    }
    view.round(ship,4.15,1.30,2.47,hull,0,1.12,-.06,{r:.38,shadow:true,ink:1.024});
    view.round(ship,3.81,.20,2.57,trim,0,.79,-.08,{r:.08,shadow:true});
    view.round(ship,2.18,.73,1.50,cowl,0,1.93,.14,{r:.22,shadow:true,ink:1.016});
    view.round(ship,1.78,.44,.14,dark,0,1.95,.85,{r:.10});
    view.round(ship,1.57,.29,.07,final?0x729ba5:0x465269,0,1.98,.945,{r:.065});
    view.box(ship,.07,.35,.035,cowl,0,1.97,.991);
    view.round(ship,1.63,.065,.69,dark,0,2.305,.24,{r:.045});
    view.round(ship,1.45,.045,.53,final?0x84a8ae:0x55647b,0,2.357,.24,{r:.035});
    view.box(ship,.065,.052,.56,cowl,0,2.36,.24);
    view.round(ship,.85,.77,.09,dark,0,1.13,1.205,{r:.12});
    if(!final){
      view.round(ship,.66,.58,.045,0x64596e,0,1.14,1.268,{r:.075});
      view.decal(ship,'07',.45,.21,0,1.19,1.297,'#baaa9f');
    }else{
      for(const s of[-1,1])view.box(ship,.075,.68,.052,trim,s*.32,1.13,1.265);
    }
    for(const s of[-1,1]){
      const wing=new THREE.Group();wing.position.set(s*2.52,0,-.25);ship.add(wing);
      if(!final&&s<0)wing.rotation.set(-.085,-.18,.18);
      view.round(wing,2.16,.19,1.80,wingPaint,s*.15,1.05,0,{r:.12,shadow:true,ink:1.018});
      view.round(wing,.76,.55,2.0,ART_PALETTE.iron,0,1.10,.14,{r:.18,shadow:true,ink:1.012});
      for(const z of[-.44,.50])view.box(wing,.65,.023,.13,trim,0,1.38,z);
      view.cyl(wing,.29,.34,.29,wingPaint,0,1.10,1.22,{n:14,rot:[Math.PI/2,0,0],shadow:true});
      view.cyl(wing,.21,.21,.025,final?0xbb9a63:0x2c2437,0,1.10,1.377,{n:14,rot:[Math.PI/2,0,0]});
      view.round(wing,.32,.78,.62,trim,s*.91,1.40,-.33,{r:.075,shadow:true});
    }
    view.round(root,6.1,.14,3.2,art.deck,0,.01,-def.hz-2.5,{r:.06});
    if(def.operation?.shipDock){
      const dock=def.operation.shipDock,from=-def.hz-1.30,to=dock.z-.90,gangway=new THREE.Group();gangway.name='ship-gangway';gangway.userData.shipDock={x:dock.x,z:dock.z};root.add(gangway);
      view.round(gangway,1.65,.075,Math.abs(to-from),ART_PALETTE.steelDk,dock.x,.04,(from+to)/2,{r:.025});
      for(let z=from+.18;z<to;z+=.42)view.box(gangway,1.27,.016,.045,ART_PALETTE.creamDim,dock.x,.086,z);
      view.decal(gangway,'ТРАП',1.18,.27,dock.x,.043,dock.z+.62,'#d1c8b6',null,[-Math.PI/2,0,0]);
    }
  }else if(art.landmark==='cells'){
    view.round(root,5.0,.32,1.42,dark,0,.16,rear-.53,{r:.055,shadow:true});
    for(const x of[-1.42,0,1.42]){
      view.cyl(root,.45,.46,2.65,art.shell,x,1.58,rear-.52,{n:14,shadow:true});for(const y of[.54,2.57])view.cyl(root,.49,.49,.16,art.roof,x,y,rear-.52,{n:14});
      view.cyl(root,.19,.19,.25,0xad875b,x,3.02,rear-.52,{n:10,shadow:true});view.round(root,.27,1.11,.055,dark,x,1.58,rear-.05,{r:.035});view.round(root,.14,.79,.026,0xc0a56b,x,1.57,rear-.004,{r:.018});
    }
    view.link(root,[-1.42,2.99,rear-.52],[1.42,2.99,rear-.52],.075,ART_PALETTE.iron,{shadow:true});
  }else if(art.landmark==='furnace'){
    view.round(root,4.55,3.45,1.17,0x6a4e57,0,1.72,rear-.43,{r:.20,shadow:true,ink:1.012});view.round(root,4.63,.24,1.23,art.roof,0,3.45,rear-.43,{r:.05,shadow:true});
    view.cyl(root,1.13,1.13,.14,dark,0,1.70,rear+.19,{n:20,rot:[Math.PI/2,0,0],shadow:true});view.torus(root,.93,.12,0x9a7762,0,1.70,rear+.29,{n:20});view.cyl(root,.79,.79,.07,0x3b2b35,0,1.70,rear+.32,{n:20,rot:[Math.PI/2,0,0]});
    for(const y of[1.23,1.65,2.07])view.box(root,1.38,.085,.05,0x574652,0,y,rear+.38);
    view.round(root,2.05,.18,.53,art.accent,0,.56,rear+.36,{r:.04});for(const s of[-1,1])view.cyl(root,.24,.28,4.1,0x655968,s*1.68,2.05,rear-.48,{n:10,shadow:true});
  }else if(art.landmark==='dish'){
    view.envBox(root,-.45,rear-.6,4.8,1.92,1.38,0x626677,'NAV / 03');view.link(root,[1.3,1.7,rear-.6],[1.55,3.20,rear-.68],.12,ART_PALETTE.iron,{shadow:true});
    const dish=new THREE.Group();dish.position.set(1.55,3.18,rear-.65);dish.rotation.set(-.26,-.24,-.08);root.add(dish);
    const geometry=view.geo('scavenger-dish-bowl',()=>new THREE.LatheGeometry([[0,-.08],[.28,-.055],[.62,.04],[.95,.20],[1.2,.38],[1.2,.46],[.95,.28],[.62,.12],[.28,.025],[0,0]].map(p=>new THREE.Vector2(...p)),24).rotateX(Math.PI/2));
    const bowl=view.part(dish,geometry,ART_PALETTE.creamDim,0,0,0,{shadow:true});bowl.receiveShadow=false;view.torus(dish,1.2,.055,ART_PALETTE.steelDk,0,0,.46,{n:32});
    for(const a of[0,TAU/3,TAU*2/3])view.link(dish,[Math.cos(a)*1.05,Math.sin(a)*1.05,.4],[0,0,1.0],.028,ART_PALETTE.iron);
    view.cyl(dish,.09,.12,.24,art.accent,0,0,1.0,{n:10,rot:[Math.PI/2,0,0]});
  }else{
    // The hoist is entirely behind the north wall, away from enemy warnings.
    for(const s of[-1,1]){
      view.round(root,.33,3.95,.40,art.accent,s*3.2,1.975,rear-.15,{r:.04,shadow:true});view.round(root,.75,.22,.82,dark,s*3.2,.11,rear-.15,{r:.05,shadow:true});
      view.link(root,[s*3.2,2.75,rear-.15],[s*2.25,3.87,rear-.15],.065,ART_PALETTE.iron,{shadow:true});
    }
    view.round(root,7.05,.43,.55,art.accent,0,4.0,rear-.15,{r:.065,shadow:true});view.box(root,6.65,.09,.57,dark,0,3.92,rear-.15);
    view.round(root,.91,.47,.74,ART_PALETTE.iron,-.65,3.55,rear-.10,{r:.07,shadow:true});for(const dx of[-.12,.12])view.link(root,[-.65+dx,3.45,rear-.03],[-.65+dx,2.08,rear-.03],.020,ART_PALETTE.steel);
    view.cyl(root,.19,.19,.28,dark,-.65,2.03,rear-.03,{n:10,rot:[Math.PI/2,0,0]});const hook=view.geo('scavenger-crane-hook',()=>new THREE.TorusGeometry(.24,.055,8,20,Math.PI*1.65));view.part(root,hook,art.accent,-.65,1.67,rear-.03,{rot:[0,0,-.3],shadow:true});
  }
  return root;
}

export function rebuildRoom(view,THREE){
  if(view.roomGroup){view.scene.remove(view.roomGroup);for(const d of view.roomDisposables)d.dispose();view.roomDisposables.length=0;}
  const def=view.sim.getLevel?.()??LEVELS[view.sim.room],theme=def.theme??0,art=getLocationArt(def),grp=view.roomGroup=new THREE.Group(),set=new THREE.Group();
  grp.name='scavenger-yard';grp.userData.faction=art.faction;grp.add(set);view.signs=[];view.valves=[];const hx=def.hx,hz=def.hz;
  const fm=new THREE.MeshToonMaterial({map:view.floorTexture(def),gradientMap:view.gradient});view.roomDisposables.push(fm);
  const floor=new THREE.Mesh(view.roomGeo(()=>new THREE.PlaneGeometry(hx*2,hz*2)),fm);floor.name='arena-floor';floor.rotation.x=-Math.PI/2;floor.receiveShadow=true;grp.add(floor);
  view.round(set,hx*2+1.35,.90,hz*2+1.32,art.plinth,0,-.48,0,{r:.12,shadow:true,ink:1.026});
  view.round(set,hx*2+1.83,.23,hz*2+1.80,art.plinthDark,0,-1.015,0,{r:.08,shadow:true,ink:1.022});
  view.box(set,85,.30,75,art.ground,0,-1.29,-4,{material:view.flatMat(art.ground)});
  for(const x of[-9,-3,3,9])view.round(set,.65,.66,.14,0x63536a,x,-.48,hz+.69,{r:.035,shadow:true});
  view.link(set,[-hx+.1,-.60,hz+.82],[hx-.1,-.60,hz+.82],.10,0x8e624e);
  // Actual authored walls are the only solid objects inside the combat bounds.
  // The launch gate keeps its split geometry and its real north approach.
  for(const w of view.sim.walls){
    if(w.emitterBase)continue;const wg=new THREE.Group();wg.position.set(w.x,0,w.z);wg.userData.wallId=w.id;wg.userData.locationId=def.id;grp.add(wg);
    const h=w.h||1.4,W=w.hw*2,D=w.hd*2;
    if(Math.abs(w.x)>hx||Math.abs(w.z)>hz)view.borderKit(wg,w,def,theme);
    else if(w.crate)view.crateKit(wg,W,Math.min(h,1.18),D,art.crate,'C'+String(w.id).padStart(2,'0'));
    else if(w.machine)view.machineKit(wg,W,Math.min(h,1.32),D,theme);
    else view.barrierKit(wg,W,Math.min(h,1.10),D,!!w.breakable);
    if(!w.breakable)view.batchStatic(wg);
  }
  const exterior=new THREE.Group();exterior.name='scavenger-surround';set.add(exterior);
  view.round(exterior,hx*2+4.8,.24,4.4,art.deck,0,-.12,-hz-2.65,{r:.06});
  for(const side of[-1,1])view.round(exterior,.76,.23,hz*2+.45,art.deck,side*(hx+1.00),-.2,-.225,{r:.06});
  arenaScrapSurround(view,THREE,exterior,def);arenaLocationLandmark(view,THREE,exterior,def);
  const names=def.decor?.signs??[art.sectorLabel,'УТИЛЬ'];
  for(let i=0;i<2;i++){
    const x=i?9.2:-9.2,y=1.27,z=-hz-.69,plaque=new THREE.Group();plaque.position.set(x,y,z);plaque.rotation.x=-.30;exterior.add(plaque);
    view.round(plaque,2.85,.67,.12,0x342b42,0,0,0,{r:.06,shadow:true});view.round(plaque,2.71,.53,.025,0x45394f,0,0,.076,{r:.045});arenaLitSign(view,THREE,plaque,names[i],i);
    for(const s of[-1,1])view.link(exterior,[x+s*1.05,0,z-.16],[x+s*1.05,y-.04,z-.07],.045,ART_PALETTE.iron);
  }
  // Vent tops remain aligned to the existing smoke emitters. No scenery wobble.
  view.stackPos=[[-hx-1.9,-hz-1.1],[hx+1.9,-hz-1.1]];
  for(const [x,z] of view.stackPos){view.cyl(exterior,.32,.42,2.52,0x62546d,x,1.26,z,{n:10,shadow:true});view.cyl(exterior,.40,.40,.18,0x3a3046,x,2.54,z,{n:10});view.cyl(exterior,.25,.25,.03,ART_PALETTE.ink,x,2.645,z,{n:10});}
  view.operationView=buildOperationMarkers(view,THREE,def);grp.add(view.operationView.root);view.batchStatic(set);view.scene.add(grp);view.builtVersion=view.sim.roomVersion;
  for(let i=0;i<view.smoke.length;i++){const smoke=view.smoke[i],position=view.stackPos[i%2];smoke.userData.x=position[0];smoke.userData.z=position[1];}
  view.fitCamera(def);
}
