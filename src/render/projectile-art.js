import { CFG } from '../config.js';
import { ART_PALETTE } from './palette.js';

// Small, lit solids belong to the same material world as the robots. The
// projectile pool owns these meshes for its lifetime; no per-shot allocation.
export function buildOrbProjectileVisual(view,THREE){
  const root=new THREE.Group();
  const bodyMaterialKey='orbProjectileBody';
  if(!view.matCache.has(bodyMaterialKey)){
    // At projectile scale the arena's soft ramp merges the visible facets.
    // Keep the lit face bright; give the side faces enough contrast to read.
    const gradient=new THREE.DataTexture(new Uint8Array([20,64,140,255]),4,1,THREE.RedFormat);
    gradient.minFilter=gradient.magFilter=THREE.NearestFilter;gradient.needsUpdate=true;
    const material=new THREE.MeshToonMaterial({color:ART_PALETTE.danger,gradientMap:gradient,
      emissive:ART_PALETTE.danger,emissiveIntensity:.055});
    // The persistent material cache owns this texture, just like the pool.
    // Slot clones share it; disposing an individual slot must not free it.
    material.addEventListener('dispose',()=>gradient.dispose());
    view.matCache.set(bodyMaterialKey,material);
  }
  // An eight-sided physical slug has a readable nose and a dark rear collar.
  // Its long axis follows velocity. The glow and short wake are not colliders.
  const body=new THREE.Mesh(
    view.geo('returnSlugBody',()=>{
      const r=CFG.proj.orbR;
      const points=[[0,-r],[r*.67,-r],[r*.89,-r*.68],[r*.89,r*.26],[r*.60,r*.76],[0,r*1.25]];
      const geometry=new THREE.LatheGeometry(points.map(([x,y])=>new THREE.Vector2(x,y)),8).rotateX(Math.PI/2).toNonIndexed();
      geometry.computeVertexNormals();return geometry;
    }),
    view.matCache.get(bodyMaterialKey).clone()
  );
  // A thin silhouette supports the facets without recreating a thick flat disc.
  view.ink(body,1.045,false);
  body.scale.setScalar(1);
  root.add(body);
  const collar=new THREE.Mesh(view.geo('returnSlugCollar',()=>new THREE.CylinderGeometry(.148,.148,.055,8).rotateX(Math.PI/2)),view.toon(ART_PALETTE.iron));
  collar.position.z=-.10;body.add(collar);
  const seam=new THREE.Mesh(view.geo('returnSlugSeam',()=>new THREE.TorusGeometry(.144,.012,4,8)),view.flatMat(ART_PALETTE.cream));
  seam.position.z=-.068;body.add(seam);

  const shadowKey='orbProjectileShadow';
  if(!view.matCache.has(shadowKey)){
    const material=view.blobMat.clone();material.opacity=.26;
    view.matCache.set(shadowKey,material);
  }
  const shadow=new THREE.Mesh(view.blobGeo,view.matCache.get(shadowKey));
  shadow.scale.setScalar(.38);shadow.renderOrder=1;root.add(shadow);

  const trail=new THREE.Mesh(
    view.geo('orbShortTrail',()=>new THREE.PlaneGeometry(.24,1).rotateX(-Math.PI/2)),
    new THREE.MeshBasicMaterial({map:view.trailTex,color:ART_PALETTE.danger,transparent:true,
      depthWrite:false,toneMapped:false,opacity:.72})
  );
  const glow=view.glowSprite(ART_PALETTE.danger,.70);
  glow.material.opacity=.34;
  root.add(trail,glow);
  return {root,body,shadow,trail,glow,faction:null};
}

export function updateOrbProjectileVisual(visual,projectile,height){
  visual.root.visible=projectile.kind==='orb';
  if(!visual.root.visible)return;
  const neutral=projectile.faction==='neutral';
  const color=projectile.faction==='hostile'?ART_PALETTE.danger:neutral?ART_PALETTE.hazard:ART_PALETTE.acid;
  if(visual.faction!==projectile.faction){
    visual.faction=projectile.faction;
    visual.body.material.color.set(color);
    visual.body.material.emissive.set(color);
    visual.trail.material.color.set(color);
    visual.glow.material.color.set(color);
  }
  const speed=Math.hypot(projectile.vx,projectile.vz);
  const dx=speed>1e-6?projectile.vx/speed:0,dz=speed>1e-6?projectile.vz/speed:1;
  const heading=Math.atan2(dx,dz),combo=Math.max(0,Math.min(CFG.combo.max,projectile.combo||0));
  // A stable facet orientation avoids an unrelated looping wobble. Heading
  // follows the real velocity; it does not steer or stretch the projectile.
  visual.body.rotation.set(0,heading,0);
  visual.body.scale.setScalar(1);
  visual.body.material.emissiveIntensity=.17+combo*.012;
  visual.shadow.position.y=.024-height;

  const length=Math.max(.20,Math.min(.76,speed*.098));
  visual.trail.visible=speed>1e-6;
  visual.trail.rotation.y=heading;
  visual.trail.scale.set(1,1,length);
  const offset=length*.5+CFG.proj.orbR*.75;
  visual.trail.position.set(-dx*offset,-.015,-dz*offset);
  visual.trail.material.opacity=.72+combo*.025;
}
