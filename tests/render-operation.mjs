import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { Simulation } from '../src/simulation.js';
import { LEVELS } from '../src/levels.js';
import { CFG } from '../src/config.js';
import { sampleEntityPose } from '../src/presentation.js';
import { Renderer } from '../src/render/renderer.js';
import { ART_PALETTE } from '../src/render/palette.js';
import { operationHudInsets } from '../src/operation-presentation.js';
import { createSupportShield, stepSupportShield } from '../src/support-shield.js';

// Exercise the real vendored Three scene graph and geometry builders. Only the
// browser's canvas and GPU submission are replaced; no WebGL context is needed.
const canvasCalls=[];
function canvasContext(){
  const context={createLinearGradient:()=>({addColorStop(){}}),createRadialGradient:()=>({addColorStop(){}}),measureText:text=>({width:String(text).length*34})};
  for(const name of ['fillRect','strokeRect','beginPath','closePath','arc','moveTo','lineTo','quadraticCurveTo','stroke','fill','translate','setLineDash'])context[name]=()=>{};
  context.fillText=(text,...args)=>canvasCalls.push({text,args});return context;
}
const oldDocument=globalThis.document,oldWindow=globalThis.window;
globalThis.document={createElement(tag){assert.equal(tag,'canvas');return {width:0,height:0,getContext:()=>canvasContext()};}};
globalThis.window={innerWidth:1280,innerHeight:720,devicePixelRatio:1};
class SceneSubmission{
  constructor(){this.domElement={};this.shadowMap={};this.info={render:{calls:0}};}
  setPixelRatio(){}
  setSize(w,h){this.width=w;this.height=h;}
  render(scene,camera){scene.updateMatrixWorld(true);camera.updateMatrixWorld(true);this.lastCamera=camera;this.info.render.calls++;}
}
const container={clientWidth:1280,clientHeight:720,appendChild(){}};
const sim=new Simulation(724);
const view=new Renderer(container,sim,{...THREE,WebGLRenderer:SceneSubmission});
const tests=[];
const test=(name,run)=>tests.push({name,run});
const near=(actual,expected,tolerance=1e-6)=>assert.ok(Math.abs(actual-expected)<=tolerance,`${actual} != ${expected}`);
function operation(phase,extra={}){
  assert.ok(sim.operation,'The real simulation must create the operation');
  Object.assign(sim.operation,{phase,elapsed:0,progress:0,cargoSecured:false,boarded:[false,false],rideMix:0},extra);
  sim.phase='combat';
}
function frame(alpha=1,dt=0,phase='playing'){view.sync(alpha,dt,phase);}
function localVertices(mesh,relativeTo,visit){
  view.scene.updateMatrixWorld(true);
  const matrix=new THREE.Matrix4().copy(relativeTo.matrixWorld).invert().multiply(mesh.matrixWorld);
  const p=mesh.geometry.attributes.position,v=new THREE.Vector3();
  for(let i=0;i<p.count;i++)visit(v.fromBufferAttribute(p,i).applyMatrix4(matrix));
}
function finiteScene(){
  view.scene.updateMatrixWorld(true);
  const seen=new Set();
  view.scene.traverse(object=>{
    for(const n of [...object.matrixWorld.elements,...object.position,...object.scale,...object.quaternion])assert.ok(Number.isFinite(n),'Non-finite transform: '+object.name);
    if(object.geometry&&!seen.has(object.geometry)){
      seen.add(object.geometry);
      for(const [name,attribute] of Object.entries(object.geometry.attributes))for(const n of attribute.array)assert.ok(Number.isFinite(n),'Non-finite '+name+' in '+object.name);
    }
  });
}

test('All six authored arenas build with their own anchors, floor and landmarks',()=>{
  assert.equal(LEVELS.length,6);
  for(let room=0;room<LEVELS.length;room++){
    sim.loadRoom(room);operation('setup');const before=JSON.stringify(sim);frame();
    const def=sim.getLevel(),m=view.operationView;
    assert.ok(def.operation,'Missing operation anchors: '+def.id);
    assert.equal(view.builtVersion,sim.roomVersion);assert.equal(m.anchors,def.operation);
    near(m.objective.position.x,def.operation.objective.x);near(m.objective.position.z,def.operation.objective.z);
    near(m.console.position.x,def.operation.console.x);near(m.console.position.z,def.operation.console.z);
    for(let i=0;i<2;i++){
      near(m.pads[i].root.position.x,def.operation.boarding[i].x);near(m.pads[i].root.position.z,def.operation.boarding[i].z);
      const positions=m.pads[i].ring.geometry.attributes.position;
      let radius=0;for(let j=0;j<positions.count;j++)radius=Math.max(radius,Math.hypot(positions.getX(j),positions.getZ(j)));
      near(radius,def.operation.boarding[i].radius);
    }
    assert.ok(view.roomGroup.getObjectByName('location-landmark-'+def.id));
    const floor=view.roomGroup.getObjectByName('arena-floor');floor.geometry.computeBoundingBox();
    near(floor.geometry.boundingBox.max.x-floor.geometry.boundingBox.min.x,def.hx*2);
    assert.equal(JSON.stringify(sim),before,'Building/rendering an arena must not change simulation state');
    finiteScene();
  }
  assert.ok(!canvasCalls.some(call=>['ДОБЫЧА','МОНТАЖ','ПУЛЬТ','1 / 2'].includes(call.text)),'No generic operation or fixed keyboard labels are painted into the world');
});

test('Collector pose and lighting follow the interpolated authoritative core',()=>{
  sim.loadRoom(0);operation('arriving');
  Object.assign(sim.core,{px:3,pz:-1,x:7,z:1,pdx:0,pdz:1,dx:1,dz:0});
  const pose=sampleEntityPose(sim.core,.5),before=JSON.stringify(sim);frame(.5);
  near(view.coreMesh.root.position.x,pose.x);near(view.coreMesh.root.position.z,pose.z);
  near(view.coreMesh.root.rotation.y,Math.atan2(pose.dx,pose.dz));
  near(view.coreLight.position.x,pose.x);near(view.coreLight.position.z,pose.z);
  assert.equal(JSON.stringify(sim),before);
});

test('A real arrival reaches the dock and lowers passengers without render-driven movement',()=>{
  sim.loadRoom(0);assert.equal(sim.operation.phase,'arriving');const start=sim.core.z;let sawUnloading=false;
  for(let i=0;i<300&&sim.operation.phase==='arriving';i++){
    sim.step(CFG.dt,[{},{}]);
    if(sim.operation.rideMix>0&&sim.operation.rideMix<1)sawUnloading=true;
    if(i%6===0){const before=JSON.stringify(sim);frame(.5);assert.equal(JSON.stringify(sim),before);}
  }
  assert.equal(sim.operation.phase,'setup');assert.ok(sawUnloading);assert.notEqual(sim.core.z,start);frame();
  const dock=sim.getLevel().operation.dock;near(view.coreMesh.root.position.x,dock.x);near(view.coreMesh.root.position.z,dock.z);
  for(const hero of view.heroMeshes)near(hero.root.position.y,0);
  assert.equal(view.operationView.console.visible,true);assert.equal(view.operationView.entry.visible,false);
});

test('The opaque collector chassis fits the unchanged core collision footprint',()=>{
  sim.loadRoom(0);operation('setup');frame();let maxRadius=0;
  view.coreMesh.hull.traverse(object=>{
    if(object.isMesh&&!object.material.transparent)localVertices(object,view.coreMesh.root,v=>{maxRadius=Math.max(maxRadius,Math.hypot(v.x,v.z));});
  });
  assert.ok(maxRadius>.7,'The chassis should fill its intended footprint');
  assert.ok(maxRadius<=CFG.core.radius+.005,`Visible chassis radius ${maxRadius} exceeds collision radius ${CFG.core.radius}`);
});

test('Arm and track presentation is driven by operation state, with no idle drift',()=>{
  operation('setup',{elapsed:1});frame();const folded=view.coreMesh.shoulder.rotation.x;
  operation('working',{elapsed:1,workElapsed:8,progress:.4});frame();
  const deployed=view.coreMesh.shoulder.rotation.x,claw=view.coreMesh.claw.rotation.y;
  assert.notEqual(folded,deployed);frame(1,.25);
  near(view.coreMesh.shoulder.rotation.x,deployed);near(view.coreMesh.claw.rotation.y,claw);
  const wheelBefore=view.coreMesh.wheels[0].rotation.x;
  frame(1,.5);near(view.coreMesh.wheels[0].rotation.x,wheelBefore);
  operation('arriving',{elapsed:.5,vehicleDistance:1,pVehicleDistance:.8});frame(.5);
  for(const wheel of view.coreMesh.wheels)near(wheel.rotation.x,.9/.102);
  sim.operation.elapsed+=20;frame(.5);near(view.coreMesh.wheels[0].rotation.x,.9/.102);
  operation('departing',{elapsed:2});frame();near(view.coreMesh.shoulder.rotation.x,folded);
});

test('The work lamp stays upright inside the footprint and follows the actual damage warning',()=>{
  sim.loadRoom(0);
  const m=view.coreMesh,up=new THREE.Vector3(0,1,0),hp=sim.core.hp;
  for(let i=0;i<=10;i++){
    operation('working',{elapsed:i*.055,workElapsed:i*.055});frame();
    const axis=up.clone().transformDirection(m.claw.matrixWorld);
    near(axis.dot(up),1);
    m.turret.traverse(part=>{
      if(part.isMesh&&!part.material.transparent)localVertices(part,m.root,v=>{
        assert.ok(Math.hypot(v.x,v.z)<=CFG.core.radius+.005,'The boom hangs outside the chassis footprint');
      });
    });
  }
  try{
    sim.core.hp=sim.core.max*.25;frame();
    assert.equal(m.lampGlow.material.color.getHex(),ART_PALETTE.danger);
    assert.equal(m.energyMat.emissive.getHex(),ART_PALETTE.danger);
    operation('boarding');frame();assert.ok(!m.lampGlow.visible);
  }finally{sim.core.hp=hp;}
});

test('A secured part moves from the source to the rack without awarding inventory',()=>{
  sim.loadNode('power_yard');sim.run.parts=[];operation('working',{elapsed:2,progress:1});frame();
  assert.equal(view.coreMesh.cargo.power.visible,false);assert.equal(view.operationView.source.visible,true);
  operation('boarding',{progress:1,cargoSecured:true});const before=JSON.stringify(sim);frame();
  assert.equal(view.coreMesh.cargo.power.visible,true);assert.equal(view.operationView.source.visible,false);
  assert.deepEqual(sim.run.parts,[]);assert.equal(JSON.stringify(sim),before);
});

test('Earlier expedition parts remain on board through later arenas and final assembly',()=>{
  sim.run.parts=['power'];sim.loadNode('nav_wreck');operation('working',{progress:.5});frame();
  assert.equal(view.coreMesh.cargo.power.visible,true);assert.equal(view.coreMesh.cargo.navigation.visible,false);
  operation('boarding',{progress:1,cargoSecured:true});frame();assert.equal(view.coreMesh.cargo.navigation.visible,true);
  sim.run.parts=['power','navigation'];sim.loadNode('launch');operation('working');frame();
  assert.equal(view.coreMesh.cargo.power.visible,true);assert.equal(view.coreMesh.cargo.navigation.visible,true);
  assert.equal(view.coreMesh.scrap.visible,false);
});

test('The 120-degree shield matches its collision radius and direction independently of chassis yaw',()=>{
  sim.loadRoom(0);operation('working',{shield:{...createSupportShield({dx:0,dz:-1}),t:2}});
  Object.assign(sim.core,{x:1,px:1,z:2,pz:2,dx:1,pdx:1,dz:0,pdz:0});frame();
  const shield=view.coreMesh.shield;assert.equal(shield.root.visible,true);
  const center=new THREE.Vector3(1,0,2),v=new THREE.Vector3();view.scene.updateMatrixWorld(true);
  const positions=shield.wall.geometry.attributes.position;
  for(let i=0;i<positions.count;i++){
    v.fromBufferAttribute(positions,i).applyMatrix4(shield.wall.matrixWorld).sub(center);
    near(Math.hypot(v.x,v.z),2.2);assert.ok(-v.z/2.2>=Math.cos(Math.PI/3)-1e-6,'Shield exceeded its 120-degree collision sector');
  }
  sim.operation.shield.halfAngle=Math.PI/3;frame();near(shield.halfAngle,Math.PI/3);
  sim.operation.phase='boarding';frame();assert.equal(shield.root.visible,true);
  sim.operation.phase='departing';frame();assert.equal(shield.root.visible,false,'Departure disables the physical shield even when its timer is retained');
  sim.operation.phase='working';frame();assert.equal(shield.root.visible,true);
  sim.operation.shield.t=0;frame();assert.equal(shield.root.visible,false);
});

test('Phase markers guide arrival, setup, salvage, boarding and departure without stale signals',()=>{
  sim.loadRoom(1);const expected={arriving:[true,false,false,false,false],setup:[false,false,true,true,false],working:[false,false,true,true,false],boarding:[false,false,true,true,true],departing:[false,true,false,false,false],complete:[false,false,false,false,false]};
  for(const [phase,visible] of Object.entries(expected)){
    operation(phase,{shield:{...createSupportShield({dx:0,dz:1}),cooldown:5}});frame();const m=view.operationView;
    assert.deepEqual([m.entry.visible,m.exit.visible,m.objective.visible,m.console.visible,m.pads.every(p=>p.root.visible)],visible,phase);
  }
  operation('working',{shield:createSupportShield({dx:0,dz:1})});frame();
  assert.equal(view.operationView.consoleRing.visible,false,'Global shield activation must not point players to the inactive console');
  assert.ok(view.operationView.screenLine.opacity<.2,'The physical console remains with its screen inactive');
});

test('Boarding status and riding height follow the snapshot; hidden modes hide operation signals',()=>{
  operation('boarding',{boarded:[true,false]});frame();const pads=view.operationView.pads;
  assert.ok(pads[0].fill.material.opacity>pads[1].fill.material.opacity);
  assert.equal(pads[0].number.visible,false);assert.equal(pads[1].number.visible,true);
  operation('arriving',{rideMix:1});frame();
  for(const hero of view.heroMeshes){near(hero.root.position.y,.54);assert.equal(hero.charge.visible,false);assert.equal(hero.baseRing.visible,false);}
  operation('setup',{rideMix:0});frame();for(const hero of view.heroMeshes)near(hero.root.position.y,0);
  frame(1,0,'paused');assert.equal(view.operationView.root.visible,true);
  for(const mode of ['menu','help','art']){frame(1,0,mode);assert.equal(view.operationView.root.visible,false,mode);}
  sim.phase='route';frame();assert.equal(view.operationView.root.visible,false);
});

function gallerySetup(){
  sim.loadRoom(0);
  for(let i=0;i<600&&sim.operation.phase==='arriving';i++)sim.step(CFG.dt,[]);
  assert.equal(sim.operation.phase,'setup');
}

function assertInPortrait(object){
  const camera=view.menuCamera;
  assert.ok(view.renderer.lastCamera===camera&&camera.top<view.camera.top/2);
  const clip=new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
  const viewport=new THREE.Box3(new THREE.Vector3(-1,-1,-1),new THREE.Vector3(1,1,1));
  assert.ok(viewport.containsBox(new THREE.Box3().setFromObject(object).applyMatrix4(clip)),'Cropped '+object.name);
}

test('Gallery close-up frames both real pilots without moving them or changing the combat camera',()=>{
  gallerySetup();
  const previous=view.artView,atlas=sim.heroes[0],active=atlas.active;
  try{
    view.artView='arena';frame(1,CFG.dt,'art');
    const board=view.camera,pose=board.matrixWorld.clone(),projection=board.projectionMatrix.clone();
    const before=JSON.stringify(sim);
    view.artView='crew';frame(1,CFG.dt,'art');
    board.updateMatrixWorld(true);
    assert.ok(board.matrixWorld.equals(pose)&&board.projectionMatrix.equals(projection));
    for(const h of sim.heroes){
      const m=view.heroMeshes[h.id];
      near(m.root.position.x,h.x);near(m.root.position.z,h.z);near(m.root.rotation.y,Math.atan2(h.dx,h.dz));
      assert.ok(m.root.visible);assertInPortrait(m.bodyG);
      assert.ok(!m.charge.visible&&m.eyeParts.every(e=>e.sclera.geometry===e.idle));
    }
    assert.equal(JSON.stringify(sim),before);
    atlas.active=true;frame(1,CFG.dt,'art');
    const pilot=view.heroMeshes[0];
    assert.ok(pilot.eyeParts.every(e=>e.sclera.geometry===e.focus));
    near(pilot.root.rotation.y,Math.atan2(atlas.dx,atlas.dz));
    atlas.active=active;view.artView='arena';frame(1,CFG.dt,'art');
    assert.ok(view.renderer.lastCamera===board&&pilot.charge.visible);
    assert.ok(pilot.eyeParts.every(e=>e.sclera.geometry===e.idle));
    view.artView='crew';frame(1,CFG.dt,'playing');
    assert.ok(view.renderer.lastCamera===board);
    assert.equal(JSON.stringify(sim),before);
  }finally{view.artView=previous;atlas.active=active;}
});

test('Collector inspection animates the arm and previews work signals only inside the gallery',()=>{
  gallerySetup();
  const m=view.coreMesh,previous=view.artView,fx=view.artFx,motion=view.artMotion;
  const lit=()=>m.leds.filter(led=>led.material.color.getHex()===ART_PALETTE.acid).length;
  try{
    const before=JSON.stringify(sim);
    view.artView='collector';view.artFx=false;frame(1,0,'art');
    assert.ok(m.root.visible&&view.heroMeshes.every(h=>!h.root.visible));
    assertInPortrait(m.hull);
    const folded=m.shoulder.rotation.x;
    view.setArtMotion(true);frame(1,.5,'art');const midway=m.shoulder.rotation.x;
    frame(1,.5,'art');const deployed=m.shoulder.rotation.x;
    assert.ok(folded<midway&&midway<deployed,'The arm should unfold progressively');
    view.setArtMotion(false);view.artFx=true;frame(1,0,'art');
    assert.ok(m.lampGlow.visible&&m.gauge.visible);assert.equal(m.leds.length,5);assert.equal(lit(),3);
    near(m.shoulder.rotation.x,deployed);
    frame();
    assert.ok(view.renderer.lastCamera===view.camera&&view.heroMeshes.every(h=>h.root.visible));
    assert.ok(!m.lampGlow.visible&&!m.gauge.visible);assert.equal(lit(),0);near(m.shoulder.rotation.x,folded);
    assert.equal(JSON.stringify(sim),before);
    operation('working',{elapsed:1,progress:.4});frame();
    assert.ok(m.lampGlow.visible&&m.gauge.visible);assert.equal(lit(),2);near(m.shoulder.rotation.x,deployed);
    const normal=new THREE.Vector3(0,0,-1).transformDirection(m.gauge.matrixWorld);
    assert.ok(normal.dot(view.camera.getWorldDirection(new THREE.Vector3()))<-.6,'Work lights must face the gameplay camera');
  }finally{view.artView=previous;view.artFx=fx;view.setArtMotion(motion);}
});

test('Exact spawn warnings remain at the real points without duplicate averaged sector marks',()=>{
  sim.loadRoom(2);operation('working');frame();assert.deepEqual(view.operationView.sectors,{});
  const [id,points]=Object.entries(sim.getLevel().operation.spawnSectors)[0],point=points[0];
  sim.spawnQueue=[{...point,sector:id,t:CFG.spawnTelegraph*.5}];frame();
  assert.equal(view.spawnRings[0].visible,true);near(view.spawnRings[0].position.x,point.x);near(view.spawnRings[0].position.z,point.z);
  sim.spawnQueue[0].t=CFG.spawnTelegraph+1;frame();assert.equal(view.spawnRings[0].visible,false);
  sim.spawnQueue.length=0;frame();assert.ok(view.spawnRings.every(s=>!s.visible));
});

test('Lesson, repair and installation use their actual equipment and cargo semantics',()=>{
  sim.loadNode('crash');operation('working');frame();assert.equal(view.operationView.objective.visible,false);
  operation('boarding',{cargoSecured:true});frame();assert.equal(view.coreMesh.scrap.visible,false);
  sim.loadNode('service_depot');operation('working');frame();
  assert.equal(view.operationView.source.userData.semantic,'repair');assert.ok(view.operationView.objective.visible);
  operation('boarding',{cargoSecured:true});frame();assert.ok(view.coreMesh.repair.visible);assert.equal(view.coreMesh.scrap.visible,false);
  sim.loadNode('scrap_exchange');operation('boarding',{cargoSecured:true});frame();assert.ok(view.coreMesh.scrap.visible);assert.equal(view.coreMesh.repair.visible,false);
  sim.loadNode('launch');operation('working');frame();assert.equal(view.operationView.source.userData.semantic,'assembly');
});

test('Room replacement disposes room resources once and reuses the collector and shared kit',()=>{
  sim.loadRoom(4);operation('setup');frame();
  const collector=view.coreMesh,oldRoom=view.roomGroup,oldMarkers=view.operationView,resources=[...new Set(view.roomDisposables)],counts=new Map();
  for(const resource of resources){counts.set(resource,0);resource.addEventListener('dispose',()=>counts.set(resource,counts.get(resource)+1));}
  let sharedDisposals=0;for(const resource of view.geoCache.values())resource.addEventListener('dispose',()=>sharedDisposals++);
  const childCount=view.scene.children.length,geoCount=view.geoCache.size,matCount=view.matCache.size;
  for(let i=0;i<3;i++){sim.loadRoom(4);operation('setup');frame();}
  assert.equal(view.coreMesh,collector);assert.equal(oldRoom.parent,null);assert.notEqual(view.operationView,oldMarkers);
  assert.equal(view.scene.children.length,childCount);assert.equal(view.geoCache.size,geoCount);assert.equal(view.matCache.size,matCount);
  assert.equal(sharedDisposals,0);assert.ok(resources.length>10);
  assert.ok([...counts.values()].every(count=>count===1),'Room-owned textures, materials and geometries must be disposed exactly once');
});

test('Every phase in every arena remains finite at supported canvas sizes',()=>{
  for(const [width,height] of [[400,720],[640,720],[1280,720],[1920,1080]]){
    container.clientWidth=width;container.clientHeight=height;view.resize();
    assert.ok(view.camera.left<view.camera.right);assert.ok(view.camera.bottom<view.camera.top);
  }
  for(let room=0;room<LEVELS.length;room++){
    sim.loadRoom(room);
    for(const phase of ['arriving','setup','working','boarding','departing','complete']){
      operation(phase,{elapsed:1,workElapsed:4,progress:.55,cargoSecured:phase==='boarding',rideMix:phase==='arriving'?1:0,shield:{...createSupportShield({dx:1,dz:0}),t:phase==='working'?2:0}});
      frame(.5);finiteScene();
    }
  }
});

test('North character tops and the southern playfield stay inside the reserved HUD bands',()=>{
  sim.loadRoom(0);operation('working');
  for(const online of [true,false])for(const [width,height] of [[400,720],[400,800],[640,720],[1280,720],[1920,1080]]){
    view.operationOnline=online;
    container.clientWidth=width;container.clientHeight=height;view.resize();frame();
    const def=sim.getLevel(),north=new THREE.Vector3(0,1.90,-def.hz-.3).project(view.camera),south=new THREE.Vector3(0,0,def.hz+.3).project(view.camera);
    const northY=(1-north.y)*height/2,southY=(1-south.y)*height/2;
    const {top,bottom}=operationHudInsets(width,height,online);
    assert.ok(northY>=top-.01,`${width}x${height}: northern silhouette enters top HUD at ${northY}`);
    assert.ok(southY<=height-bottom+.01,`${width}x${height}: southern floor enters cards at ${southY}`);
    if(width===1280){
      const pixels=def.hx*height/view.halfH;
      assert.ok(Math.abs(pixels-(online?895:915))<=2,`Unexpected arena width: ${pixels}`);
      const pose=[view.halfH,view.camTargetZ];
      for(const phase of ['setup','boarding','working']){
        operation(phase);view.resize();frame();
        assert.deepEqual([view.halfH,view.camTargetZ],pose,'A changed objective must not move the camera');
      }
    }
  }
});

test('A rotating shield interpolates authoritative angles and points its arrow along actual rotation',()=>{
  sim.loadRoom(0);operation('working',{shield:{...createSupportShield({dx:0,dz:1}),t:4}});
  stepSupportShield(sim,.2);const before=JSON.stringify(sim);frame(.5);
  const state=sim.operation.shield,expected=sampleEntityPose({x:0,z:0,...state},.5),model=view.coreMesh.shield;
  near(model.root.rotation.y+view.coreMesh.root.rotation.y,Math.atan2(expected.dx,expected.dz));
  const displayed=model.root.rotation.y;frame(.5,.4);near(model.root.rotation.y,displayed);
  assert.equal(JSON.stringify(sim),before,'Render time must not rotate the physical shield');
  assert.equal(model.turnArrow.visible,true);view.scene.updateMatrixWorld(true);
  const at=new THREE.Vector3();model.turnArrow.getWorldPosition(at);at.sub(view.coreMesh.root.position);
  const forward=new THREE.Vector3(0,0,1).transformDirection(model.turnArrow.matrixWorld),tangent=new THREE.Vector3(-at.z,0,at.x).normalize();
  assert.ok(forward.dot(tangent)>.99,'Rotation arrow points against the actual authoritative motion');
});

test('Both physical clamp targets use authored positions and disappear only after authoritative hits',()=>{
  for(const node of ['power_yard','power_foundry','nav_wreck']){
    sim.loadNode(node);operation('working');frame();const markers=view.operationView.clamps;
    assert.equal(markers.length,2,node);assert.equal(sim.operation.task.clamps.length,2);
    for(let i=0;i<2;i++){
      const state=sim.operation.task.clamps[i],marker=markers.find(m=>m.id===state.id);
      assert.ok(marker);near(marker.root.position.x,state.x);near(marker.root.position.z,state.z);
      assert.equal(marker.intact.visible,true);assert.equal(marker.broken.visible,false);
      const positions=marker.ring.geometry.attributes.position;let radius=0;
      for(let j=0;j<positions.count;j++)radius=Math.max(radius,Math.hypot(positions.getX(j),positions.getZ(j)));
      near(radius,state.radius);
    }
    sim.operation.task.clamps[0].remainingHits=0;const before=JSON.stringify(sim);frame();
    assert.equal(markers[0].intact.visible,false);assert.equal(markers[0].broken.visible,true);assert.equal(markers[0].label.visible,false);
    assert.equal(markers[1].intact.visible,true);assert.equal(JSON.stringify(sim),before);
  }
});

test('The final physical exit points north to the visible ship gangway',()=>{
  sim.loadNode('launch');operation('departing');frame();const def=sim.getLevel(),dock=def.operation.shipDock;
  assert.ok(dock);assert.deepEqual(def.operation.exitPath.at(-1),{x:dock.x,z:dock.z});
  const ship=view.roomGroup.getObjectByName('stranded-ship'),gangway=view.roomGroup.getObjectByName('ship-gangway');
  assert.ok(ship&&gangway);assert.deepEqual(gangway.userData.shipDock,{x:dock.x,z:dock.z});
  const position=new THREE.Vector3();ship.getWorldPosition(position);assert.ok(position.z<dock.z&&dock.z<def.operation.dock.z);
});


// The reference art had long legs, broad pods and a long plough. These checks
// catch misleading overhangs while allowing small ears, rivets and muzzle tools.
function opaqueCharacterBounds(model){
  const box=new THREE.Box3();let radius=0;
  model.bodyG.traverseVisible(object=>{
    if(!object.isMesh||object.material.transparent||object.name==='character-ink')return;
    localVertices(object,model.root,v=>{box.expandByPoint(v);radius=Math.max(radius,Math.hypot(v.x,v.z));});
  });
  return {box,radius};
}

test('Character armour fits the collision footprint and camera, with only deliberate weapon overhang',()=>{
  sim.loadRoom(0);operation('working');frame();
  for(const hero of view.heroMeshes){
    view.resetUnitMotion(hero);hero.ghost.visible=false;
    const {box}=opaqueCharacterBounds(hero),r=CFG.hero.radius;
    assert.ok(box.min.x>=-r-.08&&box.max.x<=r+.08,'Hero silhouette implies a wider collision body');
    assert.ok(box.min.z>=-r-.08,'Hero backpack implies a larger rear collision body');
    assert.ok(box.max.z<=CFG.hero.deviceOff+CFG.proj.orbR,'Portal tool exceeds its release envelope');
    assert.ok(box.max.y<=1.90,'Hero silhouette exceeds the camera headroom');
  }
  for(const type of ['shooter','shield','bomber','rammer']){
    const model=view.enemyPools[type][0];view.resetUnitMotion(model);
    const {box,radius}=opaqueCharacterBounds(model),r=CFG.enemy[type].radius;
    assert.ok(box.min.x>=-r-.08&&box.max.x<=r+.08,type+' armour is too broad');
    assert.ok(box.min.z>=-r-.08,type+' armour extends too far behind its collision circle');
    const weaponAllowance=type==='rammer'?.10:type==='bomber'?.34:.24;
    assert.ok(box.max.z<=r+weaponAllowance,type+' front does not match the real firing/contact reach');
    assert.ok(box.max.y<=1.90,type+' silhouette exceeds the camera headroom');
    if(type==='rammer')assert.ok(radius<=r+.10,'The plough falsely implies a much larger contact radius');
  }
});

test('A hit flashes one batched scavenger without recolouring a second instance',()=>{
  sim.enemies=[];const first=sim.addEnemy('shooter',-2,-3),second=sim.addEnemy('shooter',2,-3);
  first.flash=.8;second.flash=0;const before=JSON.stringify(sim);frame(1,.016);
  const a=view.enemyPools.shooter[0],b=view.enemyPools.shooter[1];
  assert.notEqual(a.artMat,b.artMat,'Per-enemy reactions need independent materials');
  assert.ok(a.artMat.emissive.r>0);near(b.artMat.emissive.r,0);near(b.artMat.emissive.g,0);near(b.artMat.emissive.b,0);
  assert.ok(a.flashMeshes.every(mesh=>mesh.material===a.artMat),'Cloning the toon material discards its shader hook');
  assert.equal(JSON.stringify(sim),before);
});

test('Portal aperture and forward cannon outlets follow the actual shot origins under manual yaw',()=>{
  sim.enemies=[];operation('working');
  for(const hero of sim.heroes)Object.assign(hero,{x:hero.id?2:-2,px:hero.id?2:-2,z:0,pz:0,dx:.6,pdx:.6,dz:-.8,pdz:-.8});
  const shield=sim.addEnemy('shield',-2,-3),bomber=sim.addEnemy('bomber',2,-3);
  for(const enemy of [shield,bomber])Object.assign(enemy,{dx:.6,pdx:.6,dz:-.8,pdz:-.8,state:'aim',t:.1,open:true});
  const before=JSON.stringify(sim);frame(1,.35);view.scene.updateMatrixWorld(true);
  for(const hero of sim.heroes){
    const aperture=new THREE.Vector3();view.heroMeshes[hero.id].disc.getWorldPosition(aperture);
    const expected=new THREE.Vector3(hero.x+hero.dx*CFG.hero.deviceOff,.64,hero.z+hero.dz*CFG.hero.deviceOff);
    assert.ok(aperture.distanceTo(expected)<CFG.proj.orbR,'The visible portal is detached from the released projectile');
  }
  for(const enemy of [shield,bomber]){
    const model=view.enemyPools[enemy.type][0],outlet=new THREE.Vector3();model.outlet.getWorldPosition(outlet);
    const offset=enemy.radius+(enemy.type==='bomber'?.3:.2),height=enemy.type==='bomber'?.4:.64;
    const expected=new THREE.Vector3(enemy.x+enemy.dx*offset,height,enemy.z+enemy.dz*offset);
    assert.ok(outlet.distanceTo(expected)<.08,enemy.type+' visible cannon does not explain the actual launch origin');
  }
  assert.equal(JSON.stringify(sim),before,'Art articulation must not turn, move or fire units');
});

test('Industrial shells share the character ramp and stable pixel outline without resizing their bounds',()=>{
  sim.loadNode('power_yard');operation('working');frame();
  const pilot=view.heroMeshes[0].artMat,body=view.coreMesh.hull.children.find(m=>m.isMesh&&m.material.vertexColors).material;
  assert.equal(pilot.gradientMap,view.gradient);assert.equal(body.gradientMap,view.gradient);
  assert.equal(body.customProgramCacheKey(),pilot.customProgramCacheKey());
  assert.equal(body.toneMapped,false);
  const geometry=view.roundedGeo(2.4,1.2,1.7,.20);geometry.computeBoundingBox();
  near(geometry.boundingBox.max.x-geometry.boundingBox.min.x,2.4,1e-6);
  near(geometry.boundingBox.max.y-geometry.boundingBox.min.y,1.2,1e-6);
  near(geometry.boundingBox.max.z-geometry.boundingBox.min.z,1.7,1e-6);
  let outlined=0;
  view.roomGroup.traverse(mesh=>{
    if(mesh.isMesh&&mesh.material.uniforms?.uWidth){
      assert.ok(mesh.geometry.attributes.aSmooth,'Static merging must preserve the screen-space outline normals');
      assert.equal(mesh.material.uniforms.uRes.value,view.heroMeshes[0].hull.children[0].material.uniforms.uRes.value);
      outlined++;
    }
  });
  assert.ok(outlined>10);
});

test('Two actual rider positions and all eight loadout artefacts follow authoritative state',()=>{
  sim.loadRoom(0);frame();view.scene.updateMatrixWorld(true);
  for(let id=0;id<2;id++){
    const pad=view.coreMesh.riderMounts[id].getWorldPosition(new THREE.Vector3()),hero=sim.heroes[id];
    near(pad.x,hero.x);near(pad.z,hero.z);
  }
  operation('working');
  const sets=[{shared:['piercer','radiator'],personal:['atlas_wide','vector_double']},{shared:['splitter','armor_plate'],personal:['atlas_long','vector_long']}];
  for(const loadout of sets){
    sim.run.loadout=loadout;const before=JSON.stringify(sim);frame();
    assert.equal(view.coreMesh.upgradeBays.length,2);
    for(let i=0;i<2;i++){
      const visible=Object.entries(view.coreMesh.upgradeBays[i].variants).filter(([,m])=>m.root.visible).map(([id])=>id);
      assert.deepEqual(visible,[loadout.shared[i]]);
      assert.deepEqual(Object.entries(view.heroMeshes[i].equipment).filter(([,m])=>m.visible).map(([id])=>id),[loadout.personal[i]]);
      const bounds=opaqueCharacterBounds(view.heroMeshes[i]);assert.ok(bounds.box.min.z>=-CFG.hero.radius-.08,'Equipped pack exceeds the unchanged collider envelope');
    }
    assert.equal(JSON.stringify(sim),before);
  }
  sim.operation.armor={available:false,uses:1};frame();
  const plate=view.coreMesh.upgradeBays[1].variants.armor_plate;assert.equal(plate.broken.visible,true);assert.notEqual(plate.shell.material.color.getHex(),0xffffff);
  const resources=[view.geoCache.size,view.matCache.size,view.characterArt.materials.length];
  for(let i=0;i<12;i++){sim.run.loadout=sets[i%2];frame();}
  assert.deepEqual([view.geoCache.size,view.matCache.size,view.characterArt.materials.length],resources,'Equipment switches must reuse the persistent pool');
});

test('Splitter previews show both physical branch directions without a fictitious centre line',()=>{
  sim.loadRoom(0);operation('working');sim.run.loadout={shared:['splitter'],personal:[null,null]};
  const h=sim.heroes[0];Object.assign(h,{x:-4,px:-4,z:4,pz:4,dx:0,pdx:0,dz:-1,pdz:-1,manualAim:true,slot:{kind:'orb',baseDamage:20,baseSpeed:8,combo:0},releaseT:2});
  const trace=sim.releaseTrace(h);assert.equal(trace.branches.length,2);frame();view.scene.updateMatrixWorld(true);
  const model=view.heroMeshes[0],primary=model.preview.getWorldDirection(new THREE.Vector3()),secondary=model.secondaryPreview.getWorldDirection(new THREE.Vector3());
  assert.equal(model.preview.visible,true);assert.equal(model.secondaryPreview.visible,true);
  near(primary.x,trace.branches[0].dx);near(primary.z,trace.branches[0].dz);near(secondary.x,trace.branches[1].dx);near(secondary.z,trace.branches[1].dz);
  assert.ok(Math.abs(primary.x)>.01&&Math.abs(secondary.x)>.01);
  near(model.line.scale.z,trace.branches[0].length-CFG.hero.deviceOff);near(model.secondaryLine.scale.z,trace.branches[1].length-CFG.hero.deviceOff);
  sim.run.loadout.shared=['piercer'];frame();assert.equal(model.secondaryPreview.visible,false);
});

test('Vector thrust reads movement direction while the opaque body retains manual aim and a closed capture field',()=>{
  sim.loadRoom(0);operation('working');const h=sim.heroes[1];
  Object.assign(h,{x:2,px:2,z:3,pz:3.15,dx:1,pdx:1,dz:0,pdz:0,manualAim:true,active:true,portalSuppressed:true});
  Object.assign(h.ability,{id:'boost',activeT:.15,activeDuration:.25,dx:0,dz:-1,speed:9});
  const before=JSON.stringify(sim);frame(1,.02);const m=view.heroMeshes[1];view.scene.updateMatrixWorld(true);
  assert.equal(m.boost.root.visible,true);assert.equal(m.fan.visible,false);assert.equal(m.artMat.transparent,false);
  near(m.root.rotation.y,Math.PI/2);const direction=m.boost.root.getWorldDirection(new THREE.Vector3());near(direction.x,0);near(direction.z,-1);
  const length=m.boost.jets[0].scale.z,opacity=m.boost.material.opacity;frame(1,0,'paused');near(m.boost.jets[0].scale.z,length);near(m.boost.material.opacity,opacity);
  assert.equal(JSON.stringify(sim),before);
  h.ability.activeT=0;frame();assert.equal(m.boost.root.visible,false);assert.equal(m.fan.visible,false,'The final suppressed fixed step must not reopen the field');
});

test('Brake markers preserve projectile provenance, fade from authoritative time and disappear on expiry',()=>{
  sim.loadRoom(0);operation('working');
  const p=sim.addProjectile({kind:'orb',faction:'hostile',x:-3,z:2,vx:0,vz:3,baseDamage:20});Object.assign(p,{brakeT:.8,brakeDuration:1.05,brakeScale:.35});
  const before=JSON.stringify(sim);frame();const model=view.projPool[view.projMap.get(p.id)];
  assert.equal(model.brakeMark.visible,true);const full=model.brakeMaterial.opacity;
  assert.equal(p.faction,'hostile');assert.equal(JSON.stringify(sim),before);
  p.brakeT=.10;frame();assert.ok(model.brakeMaterial.opacity<full);p.brakeT=0;frame();assert.equal(model.brakeMark.visible,false);
});

test('Atlas pulse uses its device origin, clips at real obstacles and freezes without render time',()=>{
  sim.loadRoom(0);operation('working');view.resetEffects();
  sim.walls=[{x:0,z:-2,hw:6,hd:.1}];Object.assign(sim.core,{x:8,px:8,z:6,pz:6});
  const event={hero:0,ability:'phase_brake',activation:9,x:0,z:0,dx:0,dz:-1,range:4.2,halfAngle:Math.PI/3};
  const before=JSON.stringify(sim);view.abilityUse(event);view.abilityUse(event);
  assert.equal(view.brakePulses.filter(p=>p.t>0).length,1);const pulse=view.brakePulses.find(p=>p.t>0);
  near(pulse.mesh.position.z,-CFG.hero.deviceOff);const vertices=pulse.mesh.geometry.attributes.position;
  for(let i=0;i<vertices.count;i++)assert.ok(pulse.mesh.position.z+vertices.getZ(i)>=-1.9001,'Impulse visual passes through the wall');
  view.updateFx(0);const state=[pulse.t,pulse.mesh.scale.x,pulse.mesh.material.opacity];view.updateFx(0);assert.deepEqual([pulse.t,pulse.mesh.scale.x,pulse.mesh.material.opacity],state);
  assert.equal(JSON.stringify(sim),before);view.updateFx(.40);assert.equal(pulse.mesh.visible,false);assert.equal(pulse.t,0);
});

test('A disabled robot powers down immediately, including its loaded device, drive and aim',()=>{
  sim.reset();operation('working');
  for(const h of sim.heroes){
    const m=view.heroMeshes[h.id],other=view.heroMeshes[1-h.id];
    Object.assign(h,{manualAim:true,slot:{kind:'orb',baseDamage:20,combo:0},releaseT:2});
    frame(1,.03);assert.ok(m.preview.visible&&m.ghost.visible);
    // Even a snapshot containing the old effects must present an inert shell.
    Object.assign(h,{hp:0,downed:true,stun:.3,active:true,catchFlash:1});
    const before=JSON.stringify(sim);frame();
    assert.ok(m.downed);assert.ok(m.bodyG.position.y<0);assert.ok(m.head.rotation.x>0);
    assert.ok(m.eyes.every(eye=>!eye.visible));assert.ok(!m.mouth.visible);
    assert.ok(m.artMat.color.r<other.artMat.color.r);assert.ok(other.eyes.every(eye=>eye.visible));
    for(const obj of [m.ghost,m.cdRing,m.fan,m.stunFx,m.preview,m.boost.root,m.charge,m.baseRing])assert.ok(!obj.visible);
    assert.ok(m.drive.jets.every(j=>!j.mesh.visible)&&m.drive.pools.every(p=>!p.visible));
    near(m.devGlow.material.opacity,0);near(m.disc.material.opacity,0);
    const pose=m.head.matrixWorld.clone();frame(1,.07);assert.ok(pose.equals(m.head.matrixWorld));
    assert.equal(JSON.stringify(sim),before);
    Object.assign(h,{hp:CFG.repair.hp,downed:false,stun:0,active:false,catchFlash:0,slot:null,releaseT:0,manualAim:false});
    frame();assert.ok(!m.downed&&m.eyes.every(eye=>eye.visible));near(m.head.rotation.x,m.faceTilt);
    assert.ok(m.drive.jets.every(j=>j.mesh.visible)&&m.drive.pools.every(p=>p.visible));
    near(m.artMat.color.r,1);assert.ok(m.tip.material.color.equals(m.tipColor));
  }
});

test('Field repair radius, progress and restart use snapshot time, including pause and late recovery',()=>{
  sim.reset();operation('boarding');const h=sim.heroes[0],m=view.heroMeshes[0],r=m.repair;
  Object.assign(h,{hp:0,downed:true,repairT:0,dx:.6,pdx:.6,dz:-.8,pdz:-.8});frame();
  assert.ok(r.root.visible&&r.stencil.visible&&!r.progress.visible&&!r.restart.visible);
  near(r.root.rotation.y+m.root.rotation.y,0);
  assert.equal(r.stencil.material.depthWrite,false);assert.ok(r.stencil.material.depthTest);
  assert.ok(r.progress.renderOrder<m.line.renderOrder);
  let radius=0;localVertices(r.progress,m.root,v=>{radius=Math.max(radius,Math.hypot(v.x,v.z));});
  near(radius,CFG.repair.radius);
  h.repairT=CFG.repair.duration*.37;
  const before=JSON.stringify(sim);frame(1,0,'paused');
  assert.equal(r.progress.visible,true);near(r.progress.material.uniforms.uFill.value,.37);
  frame(1,.1);near(r.progress.material.uniforms.uFill.value,.37);assert.equal(JSON.stringify(sim),before);
  Object.assign(h,{downed:false,hp:CFG.repair.hp,repairT:0,repairShieldT:CFG.repair.shieldTime-.16});frame();
  assert.ok(!r.progress.visible&&!r.stencil.visible&&r.restart.visible);assert.ok(r.restart.scale.x>1);
  h.repairShieldT=CFG.repair.shieldTime*.25;frame();
  near(r.restart.material.uniforms.uFill.value,.25);near(r.restart.scale.x,1);
  h.repairShieldT=0;frame();assert.ok(!r.root.visible);
  Object.assign(h,{hp:0,downed:true,repairT:1});frame();assert.ok(r.root.visible);
  sim.phase='defeat';frame();assert.ok(!r.root.visible);
  sim.reset();frame();assert.ok(!r.root.visible&&!m.downed);
});

test('Exchange accents keep their pose on pause, expire and clear between rooms',()=>{
  sim.loadRoom(0);operation('working');frame();view.resetEffects();
  const before=JSON.stringify(sim);
  const marks=view.scene.children.filter(m=>m.geometry===view.geoCache.get('exchange-ink'));
  const active=()=>marks.filter(m=>m.visible);
  assert.equal(active().length,0);
  view.impact(2,1,0xffffff,.58,.64,{t:'catch'});
  view.impact(-2,3,0xffffff,.62,.64,{t:'release',dx:1,dz:0});
  const [star,exit]=active();assert.equal(active().length,2);
  assert.notEqual(star.material.map,exit.material.map);near(exit.rotation.y,Math.PI/2);
  view.updateFx(.05);
  const values=()=>active().map(m=>[m.scale.x,m.material.opacity]);
  const state=values();view.updateFx(0);assert.deepEqual(values(),state);
  view.updateFx(.06);assert.deepEqual(active(),[exit]);
  view.updateFx(.03);assert.equal(active().length,0);
  for(let i=0;i<20;i++)view.impact(0,0,0xffffff,.58,.64,{t:'catch'});
  assert.equal(active().length,marks.length);
  view.resetEffects();assert.equal(active().length,0);assert.equal(JSON.stringify(sim),before);
});

test('Device kick stays cosmetic and the projectile wake follows the real velocity',()=>{
  sim.loadRoom(0);operation('working');
  const p=sim.addProjectile({kind:'orb',faction:'hostile',x:-3,z:2,vx:CFG.tutorial.orbSpeed,vz:0,baseDamage:20});
  sim.heroes[0].releaseKick=1;
  const before=JSON.stringify(sim);frame();
  const hero=view.heroMeshes[0],device=hero.device;
  assert.ok(device.position.z<device.userData.restZ);
  const {trail,glow,body}=view.projPool[view.projMap.get(p.id)].orbVisual;
  assert.ok(trail.position.x<0);near(trail.rotation.y,Math.PI/2);
  assert.ok(body.material.color.equals(glow.material.color));near(body.scale.x,1);
  assert.equal(JSON.stringify(sim),before);
  view.resetUnitMotion(hero);near(device.position.z,device.userData.restZ);
  p.vx=0;p.vz=-4;p.faction='friendly';frame();
  assert.ok(trail.position.z>0);assert.ok(body.material.color.equals(glow.material.color));
  p.vz=0;frame();assert.equal(trail.visible,false);
});

let failed=0;
try{
  for(const {name,run} of tests){try{run();console.log('PASS '+name);}catch(error){failed++;console.error('FAIL '+name);console.error(error.stack);}}
}finally{
  if(oldDocument===undefined)delete globalThis.document;else globalThis.document=oldDocument;
  if(oldWindow===undefined)delete globalThis.window;else globalThis.window=oldWindow;
}
console.log(`${tests.length-failed}/${tests.length} render operation checks passed.`);
if(failed)process.exitCode=1;
