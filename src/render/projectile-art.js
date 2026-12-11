import { CFG, PAL } from '../config.js';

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
    const material=new THREE.MeshToonMaterial({color:PAL.danger,gradientMap:gradient,
      emissive:PAL.danger,emissiveIntensity:.055});
    // The persistent material cache owns this texture, just like the pool.
    // Slot clones share it; disposing an individual slot must not free it.
    material.addEventListener('dispose',()=>gradient.dispose());
    view.matCache.set(bodyMaterialKey,material);
  }
  // Detail 0 is non-indexed and already carries a flat normal per triangle.
  const body=new THREE.Mesh(
    view.geo('orbFacetedBody',()=>new THREE.DodecahedronGeometry(CFG.proj.orbR,0)),
    view.matCache.get(bodyMaterialKey).clone()
  );
  // A thin silhouette supports the facets without recreating a thick flat disc.
  view.ink(body,1.045,false);
  body.scale.setScalar(1.12);
  root.add(body);

  const shadowKey='orbProjectileShadow';
  if(!view.matCache.has(shadowKey)){
    const material=view.blobMat.clone();material.opacity=.26;
    view.matCache.set(shadowKey,material);
  }
  const shadow=new THREE.Mesh(view.blobGeo,view.matCache.get(shadowKey));
  shadow.scale.setScalar(.38);shadow.renderOrder=1;root.add(shadow);

  const trail=new THREE.Mesh(
    view.geo('orbShortTrail',()=>new THREE.PlaneGeometry(.18,.56).rotateX(-Math.PI/2)),
    new THREE.MeshBasicMaterial({map:view.trailTex,color:PAL.danger,transparent:true,
      depthWrite:false,toneMapped:false,side:THREE.DoubleSide,opacity:.43})
  );
  root.add(trail);
  return {root,body,shadow,trail,faction:null};
}

export function updateOrbProjectileVisual(visual,projectile,height){
  visual.root.visible=projectile.kind==='orb';
  if(!visual.root.visible)return;
  const neutral=projectile.faction==='neutral';
  const color=projectile.faction==='hostile'?PAL.danger:neutral?PAL.hazard:PAL.gold;
  if(visual.faction!==projectile.faction){
    visual.faction=projectile.faction;
    visual.body.material.color.set(color);
    visual.body.material.emissive.set(color);
    visual.trail.material.color.set(color);
  }
  const speed=Math.hypot(projectile.vx,projectile.vz);
  const dx=speed>1e-6?projectile.vx/speed:0,dz=speed>1e-6?projectile.vz/speed:1;
  const heading=Math.atan2(dx,dz),combo=Math.max(0,Math.min(CFG.combo.max,projectile.combo||0));
  // A stable facet orientation avoids an unrelated looping wobble. Heading
  // follows the real velocity; it does not steer or stretch the projectile.
  visual.body.rotation.set(.24,heading+.38,.18);
  visual.body.scale.setScalar(neutral?1.10:1.12);
  visual.body.material.emissiveIntensity=.055+combo*.012;
  visual.shadow.position.y=.024-height;

  const length=Math.max(.20,Math.min(.56,speed*.045));
  visual.trail.visible=speed>1e-6;
  visual.trail.rotation.y=heading;
  visual.trail.scale.set(1,1,length/.56);
  visual.trail.position.set(-dx*length*.5,-.015,-dz*length*.5);
  visual.trail.material.opacity=.43+combo*.025;
}
