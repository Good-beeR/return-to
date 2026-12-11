import assert from 'node:assert/strict';
import { HOVER_PROFILES, damp, createHoverMotion, resetHoverMotion, sampleHoverVelocity, updateHoverMotion, sampleArtGlide, settleSpring } from '../src/render/motion.js';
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
console.log(`\n${count}/${count} motion tests passed`);
