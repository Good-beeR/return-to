import assert from 'node:assert/strict';
import * as THREE from '../vendor/three.module.min.js';
import { CFG } from '../src/config.js';
import { createDrive, stepDrive } from '../src/locomotion.js';
import { HOVER_PROFILES, damp, createHoverMotion, resetHoverMotion, sampleHoverVelocity, updateHoverMotion, sampleArtGlide, settleSpring } from '../src/render/motion.js';
import { ANTENNA_PROFILES, createAntennaMotion, updateAntennaMotion } from '../src/render/motion.js';
import { buildHeroCharacterArt, resetHeroCharacterMotion, updateHeroCharacterArt, buildEnemyCharacterArt, updateEnemyCharacterArt } from '../src/render/character-art.js';
const p=HOVER_PROFILES.hero;
const fresh=(profile=p)=>resetHoverMotion(createHoverMotion(),profile);
const near=(a,b,e=1e-8)=>assert.ok(Math.abs(a-b)<e,`${a} != ${b}`);
const run=(m,profile,values,seconds,dt=1/60)=>{for(let i=0;i<Math.round(seconds/dt);i++)updateHoverMotion(m,profile,{...values,time:i*dt},dt);return m;};
let count=0;
function test(name,fn){fn();console.log(`PASS M${++count} ${name}`);}
test('Экспоненциальное сглаживание не зависит от частоты кадров',()=>{
  let a=0,b=0;for(let i=0;i<30;i++)a=damp(a,1,7,1/30);for(let i=0;i<144;i++)b=damp(b,1,7,1/144);near(a,b);
});
test('Движение вперёд и назад даёт противоположный наклон',()=>{
  const a=run(fresh(),p,{vz:4.6},1),b=run(fresh(),p,{vz:-4.6},1);assert.ok(a.pitch>.03&&b.pitch<-.03);near(a.pitch,-b.pitch);
});
test('Стрейф и разворот используют локальные оси',()=>{
  const a=run(fresh(),p,{vx:4.6},1),b=run(fresh(),p,{vx:4.6,yaw:Math.PI/2},1);assert.ok(a.roll<-.04&&Math.abs(a.pitch)<.001);assert.ok(b.pitch>.03&&Math.abs(b.roll)<.001);
});
test('После остановки корпус выравнивается без качания',()=>{
  const m=run(fresh(),p,{vx:4.6,vz:3},1);run(m,p,{},1.5);assert.ok(Math.abs(m.pitch)<.001&&Math.abs(m.roll)<.001);assert.ok(Math.hypot(m.vx,m.vz)<.001);
});
test('Тяжёлые платформы имеют более спокойный наклон и меньший размах',()=>{
  const s=HOVER_PROFILES.shield,a=run(fresh(),p,{vx:p.speed},1),b=run(fresh(s),s,{vx:s.speed},1);assert.ok(Math.abs(b.roll)<Math.abs(a.roll)*.5&&s.bob<p.bob);
});
test('В покое нет периодического крена и прыжков',()=>{
  for(const profile of Object.values(HOVER_PROFILES)){const m=fresh(profile);for(let i=0;i<600;i++){updateHoverMotion(m,profile,{time:i/60},1/60);assert.ok(Math.abs(m.pitch)<1e-10&&Math.abs(m.roll)<1e-10);assert.ok(Math.abs(m.lift-profile.lift)<=profile.bob+1e-9);}}
});
test('Прицеливание стабилизирует корпус, отдача не растягивает модель',()=>{
  const a=run(fresh(),p,{vx:4.6},1),b=run(fresh(),p,{vx:4.6,brace:1},1);assert.ok(Math.abs(b.roll)<Math.abs(a.roll)*.35);const m=run(fresh(),p,{recoil:1},.15);assert.ok(m.pitch<0&&m.pitch>-.16);
});
test('Оглушение — затухающая реакция, без постоянного раскачивания',()=>{
  const m=fresh();updateHoverMotion(m,p,{stunned:true},1/60);assert.ok(m.stagger>.8);run(m,p,{stunned:true},1.5);assert.ok(m.stagger<.001&&Math.abs(m.roll)<.001&&Math.abs(m.pitch)<.001);run(m,p,{stunned:false},.1);updateHoverMotion(m,p,{stunned:true},1/60);assert.ok(m.stagger>.8);
});
test('Сильный толчок и разворот не выводят углы и высоту за пределы',()=>{
  for(const profile of Object.values(HOVER_PROFILES)){const m=fresh(profile);for(let i=0;i<300;i++){updateHoverMotion(m,profile,{vx:1e4,vz:-1e4,yaw:i*.17,time:i/60,brace:i%2,recoil:1,stunned:i%10<3,charge:true},1/60);assert.ok(Math.abs(m.roll)<=.14501&&Math.abs(m.pitch)<=.16001&&m.lift>=.012-1e-9&&m.thrust>=0&&m.thrust<=1);}}
});
test('Нулевой dt полностью замораживает анимацию на паузе',()=>{
  const m=run(fresh(),p,{vz:3},.3),snap={...m};updateHoverMotion(m,p,{vx:100,stunned:true,time:100},0);assert.deepEqual(m,snap);
});
test('Перезапуск очищает все параметры инерции и оглушения',()=>{
  const m=run(fresh(),p,{vx:4,stunned:true},.2);resetHoverMotion(m,p);assert.deepEqual(m,fresh());
});
test('Скорость берётся из фактического перемещения, а не нажатой кнопки',()=>{
  assert.deepEqual(sampleHoverVelocity({x:4,z:2,px:4,pz:2},1/60),{vx:0,vz:0});const v=sampleHoverVelocity({x:1.04,z:2.02,px:1,pz:2},.02);near(v.vx,2);near(v.vz,1);
});
test('Демонстрация движения непрерывна, ограничена и включает остановки',()=>{
  const amp=.9;for(let i=0;i<520;i++){const t=i/100,a=sampleArtGlide(t,amp),b=sampleArtGlide(t+.0001,amp);assert.ok(Math.abs(a.offset)<=amp+1e-9&&Math.abs(a.vx)<=2.0);assert.ok(Math.abs((b.offset-a.offset)/.0001-a.vx)<.003);}
  for(const t of [0,.2,1.3,3.3,4.7,5.2])assert.equal(sampleArtGlide(t,amp).vx,0);near(sampleArtGlide(0,amp).offset,sampleArtGlide(5.2,amp).offset);
});
test('Разгон наклоняет корпус сильнее установившегося хода',()=>{
  const steady=run(fresh(),p,{vz:4.6,az:0,ax:0},1);
  const thrust=run(fresh(),p,{vz:2.4,az:38,ax:0},.14);
  assert.ok(thrust.pitch>steady.pitch*1.6);assert.ok(thrust.forwardThrust>.85);
});
test('Торможение даёт краткий обратный наклон без хвоста скольжения',()=>{
  const m=run(fresh(),p,{vz:4.6,az:0,ax:0},.5);
  run(m,p,{vz:1,az:-48,ax:0},.12);assert.ok(m.pitch<-.02&&m.forwardThrust<-.9);
  run(m,p,{vz:0,az:0,ax:0},.45);assert.ok(Math.abs(m.pitch)<.002&&Math.abs(m.pitchV)<.025);
});
test('Критическая пружина сходится без качелей и независимо от FPS',()=>{
  const integrate=dt=>{let v=0,x=0;for(let i=0;i<Math.round(1/dt);i++){const n=settleSpring(x,v,.12,24,dt);assert.ok(n.value>=x&&n.value<=.12);x=n.value;v=n.velocity;}return {x,v};};
  const a=integrate(1/30),b=integrate(1/144);near(a.x,b.x);near(a.v,b.v);
});
test('Дифференциальная тяга меняет знак при обратном ускорении',()=>{
  const a=run(fresh(),p,{vx:1.5,ax:38,az:0},.12),b=run(fresh(),p,{vx:1.5,ax:-48,az:0},.12);
  assert.ok(a.sideThrust>.8&&b.sideThrust<-.8);assert.ok(a.roll<0&&b.roll>0);
});
test('Подача ускорения из симуляции не меняет фактическую скорость',()=>{
  const v=sampleHoverVelocity({x:1.04,z:2,px:1,pz:2,drive:{ax:38,az:-12}},.02);
  near(v.vx,2);near(v.vz,0);assert.equal(v.ax,38);assert.equal(v.az,-12);
});

// Keep the drive at 60 Hz. Sample the resulting motion like Renderer.sync at
// each display rate. Only the tip's excursion relative to its socket is measured.
function mastStop(profile,fps){
  const drive=createDrive(),hover=fresh(),mast=createAntennaMotion(),samples=[];
  for(let i=1;i<=90;i++){
    const step=stepDrive(drive,i<=60?CFG.hero.speed:0,0,CFG.hero,CFG.dt);
    if(i%(60/fps))continue;
    updateHoverMotion(hover,p,{vx:step.x/CFG.dt,ax:drive.ax,az:drive.az},1/fps);
    updateAntennaMotion(mast,profile,hover,0,0,1/fps);
    if(i>=60)samples.push(profile.length*(Math.sin(profile.restZ)-Math.sin(profile.restZ+mast.z))*778/24);
  }
  return samples;
}
test('На торможении у обеих антенн один видимый обратный взмах при 30 и 60 кадрах/с',()=>{
  const peaks=[];
  for(const profile of ANTENNA_PROFILES){
    const slow=mastStop(profile,30),fast=mastStop(profile,60);
    near(Math.max(...slow),Math.max(...fast),.25);
    for(const samples of [slow,fast]){
      const peak=Math.max(...samples),tail=samples.slice(samples.indexOf(peak));
      assert.ok(samples[0]<-1&&peak>2&&peak<3);
      assert.ok(Math.min(...tail)<-.2&&Math.min(...tail)>-.8);
      assert.ok(tail.slice(tail.indexOf(Math.min(...tail))).every(v=>v<.2));
      assert.ok(samples.slice(Math.floor((samples.length-1)*.8)).every(v=>Math.abs(v)<.2));
    }
    peaks.push(fast.indexOf(Math.max(...fast)));
  }
  assert.ok(peaks[0]<peaks[1],'Мягкая антенна Вектора догоняет корпус позже');
});
test('Инерция антенны следует локальным осям и не накапливается на паузе',()=>{
  for(const profile of ANTENNA_PROFILES){
    const side=createAntennaMotion(),ahead=createAntennaMotion(),hover=run(fresh(),p,{vx:p.speed},1);
    updateAntennaMotion(side,profile,hover,0,0,.1);
    updateAntennaMotion(ahead,profile,hover,Math.PI/2,0,.1);
    assert.ok(side.z>0&&ahead.x<0);near(side.x,0);near(ahead.z,0);near(side.z,-ahead.x);
    const saved={...side};updateAntennaMotion(side,profile,hover,1,1,0);assert.deepEqual(side,saved);
    for(let i=0;i<240;i++){
      const sign=Math.sin(i*.35)>0?1:-1;
      updateAntennaMotion(side,profile,{vx:20*sign,vz:20*sign,sideThrust:sign,forwardThrust:sign},0,0,1/60);
      assert.ok(Math.abs(side.x)<=.62&&Math.abs(side.z)<=.62);
    }
    updateAntennaMotion(side,profile,fresh(),0,0,3);near(side.x,0);near(side.z,0);
  }
});
test('Оба робота принимают заряд без рук, сброс возвращает подвеску и антенну в покой',()=>{
  for(const id of [0,1]){
    const root=new THREE.Group(),chassis=new THREE.Group();root.add(chassis);root.rotation.y=Math.PI;
    const model={...buildHeroCharacterArt({gradient:null},THREE,id,chassis),drive:{motion:fresh()},root};
    const h=Object.freeze({id,stun:0,slot:{kind:'orb'},chargeReadyT:CFG.hero.receiveTime,charge:1});
    const aim=root.quaternion.clone();
    assert.ok(!model.hands?.length,'У героя не должно быть отдельных кистей');
    const shell=new THREE.Box3().setFromObject(model.hull,true);
    for(const part of model.suspension.children){
      if(part===model.head||part===model.hull)continue;
      const box=new THREE.Box3().setFromObject(part,true);
      assert.ok(box.min.x>=shell.min.x&&box.max.x<=shell.max.x,'Боковые детали выступают за силуэт корпуса');
    }
    updateHeroCharacterArt(null,model,h,1,1/30);
    assert.ok(model.suspension.position.y<-.025);
    assert.ok(model.eyeParts.every(e=>e.sclera.geometry===e.full));
    assert.ok(model.antennaMotion.vx>0);assert.ok(root.quaternion.equals(aim));
    const shot={...h,slot:null,releaseKick:1};
    updateHeroCharacterArt(null,model,shot,1,0);assert.equal(model.happyT,0);
    updateHeroCharacterArt(null,model,shot,1.1,1/60);assert.ok(model.eyeParts[0].happy.visible);
    resetHeroCharacterMotion(model);
    assert.deepEqual(model.antennaMotion,createAntennaMotion());near(model.suspension.position.y,0);
    near(model.happyT,0);
    assert.equal(model.eyeParts[0].happy.visible,false);assert.ok(root.quaternion.equals(aim));
  }
});
test('Стрелок раскрывает крылья по ходу предупреждения и складывает при попадании',()=>{
  const root=new THREE.Group(),chassis=new THREE.Group();root.add(chassis);
  const m=buildEnemyCharacterArt({gradient:null,glowSprite:()=>new THREE.Sprite()},THREE,'shooter',chassis,root);
  const pose=(duration,t,flash=0)=>{
    updateEnemyCharacterArt(null,m,{type:'shooter',state:'aim',t,telegraphDuration:duration,flash},0,1/60);
    return m.wings[1].rotation.z;
  };
  const idle=pose(1,0),half=pose(1.1,.55),full=pose(1,1);
  assert.ok(idle<half&&half<full);near(pose(.72,.36),half);
  assert.ok(pose(1,1,1)<idle);near(root.rotation.y,0);near(m.artRig.rotation.y,0);
  resetHeroCharacterMotion(m);near(m.wings[1].rotation.z,idle);near(m.artRig.position.y,0);
});
console.log(`\n${count}/${count} motion tests passed`);
