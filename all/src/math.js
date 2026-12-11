export const css=h=>'#'+h.toString(16).padStart(6,'0');
export const TAU=Math.PI*2;
export const clamp=(v,a,b)=>v<a?a:v>b?b:v;
export const len=(x,z)=>Math.hypot(x,z);
export function norm(x,z){const l=Math.hypot(x,z)||1;return{x:x/l,z:z/l}}
export function dirAngle(dx,dz){return Math.atan2(dz,dx)}
export function rotToward(dx,dz,tx,tz,maxStep){
  const a=dirAngle(dx,dz),b=dirAngle(tx,tz);let d=(b-a)%TAU;
  if(d>Math.PI)d-=TAU;if(d<-Math.PI)d+=TAU;
  const na=a+clamp(d,-maxStep,maxStep);return{x:Math.cos(na),z:Math.sin(na)};
}
export function segAABB(px,pz,dx,dz,r,w){
  const minx=w.x-w.hw-r,maxx=w.x+w.hw+r,minz=w.z-w.hd-r,maxz=w.z+w.hd+r;
  let t0=0,t1=1;
  if(Math.abs(dx)<1e-9){if(px<minx||px>maxx)return null}
  else{let a=(minx-px)/dx,b=(maxx-px)/dx;if(a>b){const s=a;a=b;b=s}t0=Math.max(t0,a);t1=Math.min(t1,b);if(t0>t1)return null}
  if(Math.abs(dz)<1e-9){if(pz<minz||pz>maxz)return null}
  else{let a=(minz-pz)/dz,b=(maxz-pz)/dz;if(a>b){const s=a;a=b;b=s}t0=Math.max(t0,a);t1=Math.min(t1,b);if(t0>t1)return null}
  return t0;
}
export function segCircle(px,pz,dx,dz,r,cx,cz,cr){
  const fx=px-cx,fz=pz-cz,R=r+cr,a=dx*dx+dz*dz;
  if(a<1e-12)return fx*fx+fz*fz<=R*R?0:null;
  const b=2*(fx*dx+fz*dz),c=fx*fx+fz*fz-R*R;
  if(c<=0)return 0;
  const disc=b*b-4*a*c;if(disc<0)return null;
  const t=(-b-Math.sqrt(disc))/(2*a);
  return t>=0&&t<=1?t:null;
}
export function circleAABBPush(p,r,w){
  const cx=clamp(p.x,w.x-w.hw,w.x+w.hw),cz=clamp(p.z,w.z-w.hd,w.z+w.hd);
  let dx=p.x-cx,dz=p.z-cz;const d2=dx*dx+dz*dz;
  if(d2>=r*r)return false;
  if(d2>1e-9){const d=Math.sqrt(d2),push=(r-d)/d;p.x+=dx*push;p.z+=dz*push}
  else{const ox=Math.min(p.x-(w.x-w.hw),(w.x+w.hw)-p.x),oz=Math.min(p.z-(w.z-w.hd),(w.z+w.hd)-p.z);
    if(ox<oz)p.x+=(p.x<w.x?-(ox+r):(ox+r));else p.z+=(p.z<w.z?-(oz+r):(oz+r))}
  return true;
}
export function pushCircles(a,ra,b,rb,share){
  let dx=a.x-b.x,dz=a.z-b.z;const R=ra+rb,d2=dx*dx+dz*dz;
  if(d2>=R*R)return false;
  if(d2<1e-9){a.x+=R*share;b.x-=R*(1-share);return true;}
  const d=Math.sqrt(d2),ov=(R-d)/d;
  a.x+=dx*ov*share;a.z+=dz*ov*share;b.x-=dx*ov*(1-share);b.z-=dz*ov*(1-share);
  return true;
}
export function mulberry32(seed){let a=seed>>>0;return()=>{a|=0;a=(a+0x6D2B79F5)|0;let t=Math.imul(a^(a>>>15),1|a);t=(t+Math.imul(t^(t>>>7),61|t))^t;return((t^(t>>>14))>>>0)/4294967296}}
