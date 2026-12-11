// End-to-end control and preview checks: commands change orientation, then the
// real projectile sweep must agree with the static risk shown by the preview.
import assert from 'node:assert/strict';
import { Simulation } from '../src/simulation.js';
import { Input } from '../src/input.js';
import { CFG } from '../src/config.js';

let pass=0,total=0;
function test(name,fn){total++;try{fn();pass++;console.log(`PASS AIM${total} ${name}`);}catch(e){console.error(`FAIL AIM${total} ${name}: ${e.message}`);}}
const idle={mx:0,mz:0,turn:0,catch:false,aim:null};
function fixture(kind='orb'){
  const s=new Simulation(71);s.enemies=[];s.spawnQueue=[];s.walls=[];s.core.x=10;s.core.z=7;
  const [h,ally]=s.heroes;Object.assign(h,{x:0,z:0,px:0,pz:0,dx:1,dz:0,vx:0,vz:0});
  Object.assign(ally,{x:10,z:-7,px:10,pz:-7});
  h.slot={kind,baseDamage:kind==='bomb'?30:kind==='barrel'?40:25,baseSpeed:7,combo:0,fuse:5};
  return {s,h,ally};
}
function flight(s,h,seconds=3){s.release(h);const p=s.projectiles.at(-1);assert(p);for(let i=0;i<seconds/CFG.dt&&!p.dead;i++){s.time+=CFG.dt;s.updateProjectile(p,CFG.dt);}return p;}

test('Q/E и запятая/точка независимо вращают обоих роботов на месте',()=>{
  const oldNav=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>[]},configurable:true});
  try{
    const input=Object.create(Input.prototype);input.keys=new Set();input.gpPrev=[{},{}];
    for(const [code,id,sign] of [['KeyQ',0,-1],['KeyE',0,1],['Comma',1,-1],['Period',1,1]]){
      const {s}=fixture();const h=s.heroes[id];h.x=0;h.z=0;h.dx=1;h.dz=0;s.heroes[1-id].x=8;s.heroes[1-id].z=-6;
      input.keys=new Set([code]);const cmds=input.commands();assert.equal(cmds[1-id].turn,0);
      for(let i=0;i<20;i++)s.updateHero(h,cmds[id],CFG.dt);
      assert.equal(h.x,0);assert.equal(h.z,0);assert(Math.sign(h.dz)===sign);assert(h.manualAim);
    }
  }finally{if(oldNav)Object.defineProperty(globalThis,'navigator',oldNav);else delete globalThis.navigator;}
});
test('Отпускание клавиши и нулевой стик сохраняют выставленное направление',()=>{
  const {s,h}=fixture();for(let i=0;i<13;i++)s.updateHero(h,{...idle,turn:-1},CFG.dt);
  const dx=h.dx,dz=h.dz;
  for(let i=0;i<40;i++)s.updateHero(h,i%2?{...idle,aim:{x:0,z:0}}:idle,CFG.dt);
  assert.equal(h.dx,dx);assert.equal(h.dz,dz);assert.equal(h.x,0);assert.equal(h.z,0);assert(!h.manualAim);
});
test('Ручной доворот совмещается с движением без подмены направлением шага',()=>{
  const {s,h}=fixture();h.slot=null;
  for(let i=0;i<18;i++)s.updateHero(h,{...idle,mz:1,turn:-1},CFG.dt);
  assert(h.z>1&&h.x===0);assert(h.dx>.5&&h.dz<-.5);
  // Direct right-stick aiming takes precedence if both input forms are present.
  s.updateHero(h,{...idle,mz:1,turn:1,aim:{x:-2,z:0}},CFG.dt);assert.equal(h.dx,-1);assert.equal(h.dz,0);
});
test('Оглушение блокирует и ручной поворот, и прицел стиком',()=>{
  const {s,h}=fixture();h.stun=.4;h.vx=h.vz=0;
  for(let i=0;i<12;i++)s.updateHero(h,{...idle,mx:1,turn:1,aim:{x:0,z:-1}},CFG.dt);
  assert.equal(h.dx,1);assert.equal(h.dz,0);assert.equal(h.x,0);assert.equal(h.z,0);assert(h.stun>0);
});
test('Первый реальный объект закрывает союзника или реактор в подсказке и полёте',()=>{
  for(const target of ['hero','core']){
    const {s,h,ally}=fixture();const body=target==='hero'?ally:s.core;body.x=4;body.z=0;
    s.walls=[{x:2,z:0,hw:.15,hd:1}];const trace=s.releaseTrace(h);
    assert.equal(trace.kind,'wall');assert.equal(trace.risk,null);flight(s,h);assert.equal(s.team.hp,100);assert.equal(s.core.hp,100);
  }
  const {s,h}=fixture();s.core.x=5;s.core.z=0;const e=s.addEnemy('shooter',2,0);
  const trace=s.releaseTrace(h);assert.equal(trace.kind,'enemy');assert.equal(trace.risk,null);
  flight(s,h);assert(e.hp<e.maxHp);assert.equal(s.core.hp,100);
});
test('Бомба в близкую стену предупреждает о взрыве и действительно ранит выпускающего',()=>{
  const {s,h}=fixture('bomb');s.walls=[{x:1.2,z:0,hw:.1,hd:2}];
  const trace=s.releaseTrace(h);assert.equal(trace.kind,'wall');assert.equal(trace.risk,'blast');
  flight(s,h);assert.equal(s.team.hp,100-CFG.team.bombDamage);assert(h.stun>0);
});
test('Подсказка контейнера видит реактор за разрушаемой перегородкой и обычным врагом',()=>{
  const {s,h}=fixture('barrel');s.core.x=5;s.core.z=0;s.walls=[{x:2,z:0,hw:.1,hd:1,breakable:true}];
  const e=s.addEnemy('shooter',3.3,0);const trace=s.releaseTrace(h);
  assert.equal(trace.kind,'core');assert.equal(trace.risk,'core');
  flight(s,h);assert(s.walls[0].broken);assert(e.hp<e.maxHp);assert.equal(s.core.hp,100-CFG.proj.barrelCoreDmg);
});
test('Подсказка бомбы учитывает оставшийся запал и союзника сбоку от точки взрыва',()=>{
  const {s,h,ally}=fixture('bomb');h.slot.fuse=.1;ally.x=5.5;ally.z=2;
  const trace=s.releaseTrace(h);assert.equal(trace.risk,'blast');assert(trace.length<6);
  flight(s,h);assert.equal(s.team.hp,100-CFG.team.bombDamage);assert(ally.stun>0);
});
test('Start геймпада опрашивается в паузе, не повторяется при удержании и не меняет фазу внутри commands',()=>{
  const oldNav=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const pad=()=>({connected:true,axes:[0,0,0,0],buttons:Array.from({length:10},()=>({pressed:false,value:0}))});
  const pads=[pad(),pad()];
  Object.defineProperty(globalThis,'navigator',{value:{getGamepads:()=>pads},configurable:true});
  try{
    const input=Object.create(Input.prototype);input.keys=new Set();input.pressed=new Set();input.gpPrev=[{},{}];
    let phase='playing',transitions=0;input.onPadStart=()=>{phase=phase==='playing'?'paused':'playing';transitions++;input.clear();};
    pads[0].buttons[9].pressed=true;input.commands();assert.equal(transitions,0);
    input.pollGamepads();assert.equal(phase,'paused');assert.equal(transitions,1);
    input.pollGamepads();assert.equal(transitions,1);
    pads[0].buttons[9].pressed=false;input.pollGamepads();
    pads[0].buttons[9].pressed=pads[1].buttons[9].pressed=true;input.pollGamepads();
    assert.equal(phase,'playing');assert.equal(transitions,2);
  }finally{if(oldNav)Object.defineProperty(globalThis,'navigator',oldNav);else delete globalThis.navigator;}
});
console.log(`\n${pass}/${total} manual aim / preview checks passed`);if(pass!==total)process.exitCode=1;
