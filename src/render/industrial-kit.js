import { ART_PALETTE } from './palette.js';

// Recovered industrial equipment uses the same cast corners, deep sockets and
// broad clamps at every scale. The helpers return ordinary, cache-backed meshes;
// no scene resources, animation state or collision shapes are owned here.
export function industrialCassette(view,THREE,parent,{w=.78,h=.70,d=1.04,color=ART_PALETTE.steelDk,cap=ART_PALETTE.steel,stripe=ART_PALETTE.creamDim,x=0,y=0,z=0,cells=false,name='power-cassette'}={}){
  const root=new THREE.Group();root.name=name;root.userData.industrial='cassette';root.position.set(x,y,z);parent.add(root);
  const box=(W,H,D,C,X,Y,Z,r,shadow=true)=>view.round(root,W,H,D,C,X,Y,Z,{r,shadow,ink:shadow?1.014:undefined});
  const dark=ART_PALETTE.iron,ink=ART_PALETTE.ink;
  box(w,.14*h,d,ink,0,.07*h,0,.07*Math.min(w,d));
  box(w*.86,h*(cells?.44:.63),d*.88,color,0,h*(cells?.33:.425),0,Math.min(w,h,d)*.15);
  if(cells){
    const radius=Math.min(w*.17,h*.235),length=Math.max(.01,d*.79-radius*2);
    const geometry=view.geo(`cassette-cell:${radius}:${length}`,()=>new THREE.CapsuleGeometry(radius,length,4,12).rotateX(Math.PI/2));
    for(const s of[-1,1]){
      view.part(root,geometry,stripe,s*w*.205,h*.67,0,{shadow:true,ink:1.014});
      box(w*.34,h*.09,d*.13,cap,s*w*.205,h*.56,d*.40,Math.min(w,h,d)*.035);
      box(w*.34,h*.09,d*.13,cap,s*w*.205,h*.56,-d*.40,Math.min(w,h,d)*.035);
    }
  }else box(w*.96,h*.15,d*.94,color,0,h*.78,0,Math.min(w,h,d)*.09);
  // Two cast shoulders and a recessed, wide connector identify a swappable part.
  for(const s of[-1,1])box(w*.17,h*.72,d*.96,dark,s*w*.405,h*.43,0,Math.min(w,h,d)*.055);
  box(w*.51,h*.31,d*.035,ink,0,h*.43,d*.452,Math.min(w,h,d)*.045,false);
  box(w*.37,h*.15,d*.042,stripe,0,h*.46,d*.473,Math.min(w,h,d)*.025,false);
  if(!cells)box(w*.44,h*.035,d*.53,dark,0,h*.866,0,Math.min(w,h,d)*.02,false);
  // A true U-shaped grab handle, with an open dark gap beneath the bridge.
  for(const s of[-1,1])box(w*.105,h*.13,d*.16,cap,s*w*.25,h*.902,0,Math.min(w,h,d)*.025);
  box(w*.60,h*.09,d*.18,cap,0,h*.955,0,Math.min(w,h,d)*.035);
  return root;
}

export function industrialLatch(view,THREE,parent,{x=0,y=0,z=0,w=.24,h=.28,color=ART_PALETTE.creamDim,turn=0}={}){
  const root=new THREE.Group();root.name='cast-latch';root.position.set(x,y,z);root.rotation.y=turn;parent.add(root);
  view.round(root,w,h,.065,ART_PALETTE.ink,0,0,0,{r:w*.17});
  view.round(root,w*.65,h*.68,.075,color,0,0,.032,{r:w*.16,shadow:true});
  view.round(root,w*.30,h*.23,.013,ART_PALETTE.iron,0,-h*.04,.078,{r:w*.06});
  return root;
}

export function industrialVent(view,THREE,parent,{x=0,y=0,z=0,w=.9,h=.45,d=.07,color=ART_PALETTE.steelDk,turn=0,rows=3}={}){
  const root=new THREE.Group();root.name='recessed-vent';root.position.set(x,y,z);root.rotation.y=turn;parent.add(root);
  view.round(root,w,h,d,ART_PALETTE.ink,0,0,0,{r:Math.min(w,h)*.18});
  for(let i=0;i<rows;i++)view.round(root,w*.77,h/(rows*2.7),d*.68,color,0,(i-(rows-1)/2)*h/(rows+.4),d*.40,{r:Math.min(w,h)*.045});
  return root;
}

export function industrialFrame(view,THREE,parent,{w,h,d,color=ART_PALETTE.steelDk,cap=ART_PALETTE.steel,x=0,y=0,z=0,name='cast-frame'}={}){
  const root=new THREE.Group();root.name=name;root.userData.industrial='frame';root.position.set(x,y,z);parent.add(root);
  const rim=Math.min(w,d)*.12,bevel=Math.min(w,h,d)*.12;
  view.round(root,w,.16*h,d,ART_PALETTE.ink,0,.08*h,0,{r:bevel*.65,shadow:true,ink:1.012});
  view.round(root,w-rim*.45,.67*h,d-rim*.45,color,0,.485*h,0,{r:bevel,shadow:true,ink:1.014});
  view.round(root,w,.17*h,d,cap,0,.915*h,0,{r:bevel*.75,shadow:true,ink:1.014});
  for(const sx of[-1,1])for(const sz of[-1,1])view.round(root,rim,h*.73,rim,ART_PALETTE.iron,sx*(w-rim)/2,h*.50,sz*(d-rim)/2,{r:rim*.31,shadow:true});
  return root;
}
