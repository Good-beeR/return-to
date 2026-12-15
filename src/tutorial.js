import { CFG } from './config.js';
import { LEVELS } from './levels.js';
import { getEncounterForLevel, resolveEncounter } from './encounters.js';
import { norm, len, segCircle } from './math.js';
import { stopDrive } from './locomotion.js';

// Battery and interception rules are shared with normal combat. This director
// stages the first shooter's attacks and records what each human has done.
// safeRules is only the existing friendly-damage protection, not free energy.
export const TUTORIAL_TUNING=CFG.tutorial;

export function createTutorial(encounter=0){
  // Numeric input is retained for isolated legacy tutorial fixtures.
  const level=typeof encounter==='number'?LEVELS[encounter]:null;
  const definition=level?resolveEncounter(getEncounterForLevel(level.id),level):encounter;
  const active=!!definition?.tutorial;
  return {
    active,safeRules:active,stage:active?'catch':'done',
    catcherId:0,receiverId:1,loadedHeroId:null,enemyId:null,
    captures:[0,0],releases:[0,0],manualReleases:[0,0],overloads:[0,0],hits:[0,0],
    shotsFired:0,successfulReturns:0,lastReleaseHeroId:null,returnInFlight:false,
    waitReason:null,completed:false,lessonComplete:false,swapRemaining:0,nextShotAt:0,wasBusy:false,
    practiceTotal:active?definition.waves.slice(1).flat().length:0,
    practiceKills:0,practiceEnemyIds:[],practiceShotsFired:0
  };
}

function tutorialBusy(world){
  return world.heroes.some(h=>!!h.slot)||world.projectiles.some(p=>!p.dead);
}

function tutorialSetStage(world,stage){
  const t=world.tutorial;
  if(t.stage===stage)return;
  t.stage=stage;t.waitReason=null;
  world.ev({t:'tutorialStep',stage,catcher:t.catcherId,receiver:t.receiverId});
}

export function updateTutorial(world,dt){
  const t=world.tutorial;
  if(!t?.active)return;
  if(world.phase==='route'||world.phase==='travel'||world.phase==='victory'){
    t.completed=true;t.loadedHeroId=null;t.returnInFlight=false;
    tutorialSetStage(world,'done');return;
  }
  if(world.phase!=='combat'||t.stage==='done')return;
  const busy=tutorialBusy(world);
  if(t.wasBusy&&!busy){
    t.nextShotAt=Math.max(t.nextShotAt,world.time+TUTORIAL_TUNING.exchangePause);
    t.returnInFlight=false;
  }
  t.wasBusy=busy;
  t.loadedHeroId=world.heroes.find(h=>h.slot)?.id??null;
  if(t.stage==='practice'){
    t.waitReason=null;
    return;
  }
  if(t.stage==='swap'){
    t.swapRemaining=Math.max(0,t.swapRemaining-dt);
    if(t.swapRemaining===0&&!busy)tutorialSetStage(world,'catch');
  }else if(t.loadedHeroId!==null){
    t.receiverId=t.loadedHeroId;
    tutorialSetStage(world,'release');
  }else if(t.stage==='release'&&!busy){
    tutorialSetStage(world,'catch');
  }
}

// Call once from Simulation.ev. Existing event names keep the tutorial out of
// collision code. A real death advances the encounter regardless of roles;
// sector completion still belongs to the ordinary wave scheduler.
export function recordTutorialEvent(world,event){
  const t=world.tutorial;
  if(!t?.active||t.stage==='done')return;
  if(event.t==='enemySpawn'&&event.type==='shooter'){
    if(t.enemyId===null&&!t.lessonComplete)t.enemyId=event.enemy;
    else if(t.lessonComplete&&event.enemy!==t.enemyId&&!t.practiceEnemyIds.includes(event.enemy))t.practiceEnemyIds.push(event.enemy);
  }else if(event.t==='enemyFire'&&t.practiceEnemyIds.includes(event.enemy)){
    t.practiceShotsFired++;
  }else if(event.t==='catch'){
    t.captures[event.catcher]++;
    t.catcherId=event.catcher;t.receiverId=event.receiver;t.loadedHeroId=event.receiver;
    t.returnInFlight=false;
    if(t.stage!=='practice')tutorialSetStage(world,'release');
  }else if(event.t==='release'){
    t.releases[event.hero]++;
    if(event.reason==='manual')t.manualReleases[event.hero]++;
    else if(event.reason==='overload'||event.automatic)t.overloads[event.hero]++;
    t.lastReleaseHeroId=event.hero;t.loadedHeroId=world.heroes.find(h=>h.slot)?.id??null;t.returnInFlight=true;
  }else if(event.t==='hitEnemy'&&(event.enemy===t.enemyId||t.practiceEnemyIds.includes(event.enemy))&&event.amount>0){
    const hero=event.hero??event.owner??t.lastReleaseHeroId;
    if(hero!==0&&hero!==1)return;
    t.hits[hero]++;t.successfulReturns++;t.returnInFlight=false;
    if(event.enemy===t.enemyId&&t.successfulReturns===1&&t.stage!=='practice'){
      // The former shooter now gets to catch. No health gate or invulnerability.
      t.catcherId=hero;t.receiverId=1-hero;
      t.swapRemaining=TUTORIAL_TUNING.swapPause;
      t.nextShotAt=world.time+TUTORIAL_TUNING.swapPause;
      tutorialSetStage(world,'swap');
    }
  }else if(event.t==='enemyDie'&&event.enemy===t.enemyId){
    t.lessonComplete=true;t.loadedHeroId=world.heroes.find(h=>h.slot)?.id??null;t.returnInFlight=false;
    t.waitReason=null;
    tutorialSetStage(world,'practice');
  }else if(event.t==='enemyDie'&&t.practiceEnemyIds.includes(event.enemy)){
    t.practiceKills++;
  }else if(event.t==='encounterComplete'&&event.room===world.room){
    t.completed=true;t.loadedHeroId=null;t.returnInFlight=false;
    tutorialSetStage(world,'done');
  }
}

function tutorialLineClear(world,e,h){
  if(!world.losClear(e.x,e.z,h.x,h.z,CFG.proj.orbR))return false;
  // The lesson aims at a person, never at the reactor behind that person.
  // If a player walks behind the reactor, ask them to return to a clear lane.
  const coreHit=segCircle(e.x,e.z,h.x-e.x,h.z-e.z,CFG.proj.orbR,
    world.core.x,world.core.z,world.core.radius);
  return coreHit===null||coreHit>=1;
}

function tutorialWaitReason(world,e,h){
  if(h.stun>0)return 'stun';
  if(h.cooldown>0)return 'cooldown';
  if(h.needsRelease)return 'release';
  // Budget enough for a hold from the telegraph through the front capture
  // sector, plus the same orb price used by combat. Ignoring the muzzle offset
  // is conservative. At very long range a full battery always permits the
  // lesson to continue; the player must open closer to the incoming shot.
  const c=CFG.hero,travel=Math.max(0,len(e.x-h.x,e.z-h.z)-c.deviceOff-c.catchRange-CFG.proj.orbR);
  const required=Math.min(1,Math.max(c.minActivation,c.catchCosts.orb+c.portalDrain*(TUTORIAL_TUNING.telegraph+travel/TUTORIAL_TUNING.orbSpeed)+TUTORIAL_TUNING.energyReserve));
  if(h.charge+1e-8<required)return 'energy';
  if(!tutorialLineClear(world,e,h))return 'line';
  return null;
}

function tutorialPlantEnemy(e,dt){
  e.px=e.x;e.pz=e.z;
  e.flash=Math.max(0,e.flash-dt*4);e.fireFlash=Math.max(0,e.fireFlash-dt*6);
  e.kx=e.kz=e.navSpeed=0;e.relocating=false;
  if(e.path)e.path.length=0;
  stopDrive(e.drive,dt);
  e.telegraphDuration=TUTORIAL_TUNING.telegraph;
}

function tutorialFire(world,e){
  const before=world.projectiles.length;
  world.fireOrb(e,e.x+e.dx*10,e.z+e.dz*10,TUTORIAL_TUNING.orbSpeed);
  if(world.projectiles.length>before){
    world.projectiles.at(-1).tutorialEnemyId=e.id;
    world.tutorial.shotsFired++;
  }
  e.state='recover';e.t=0;
}

// Return true when this encounter owns the enemy update. A false result lets
// ordinary combat AI run unchanged, including this sector's reinforcements.
export function updateTutorialEnemy(world,e,dt){
  const t=world.tutorial;
  if(!t?.active||t.lessonComplete||e.type!=='shooter')return false;
  if(t.enemyId===null)t.enemyId=e.id;
  if(e.id!==t.enemyId)return false;
  tutorialPlantEnemy(e,dt);
  t.waitReason=null;
  if(e.dead||t.stage==='done'||world.phase!=='combat'||world.heroes.some(h=>h.downed)){
    e.state='idle';e.t=0;return true;
  }
  if(e.state==='aim'){
    e.t+=dt;
    if(e.t>=TUTORIAL_TUNING.telegraph){
      tutorialFire(world,e);
      t.nextShotAt=world.time+TUTORIAL_TUNING.exchangePause;
    }
    return true;
  }
  const h=world.heroes[t.catcherId];
  if(t.stage==='swap'){
    // The role announcement gives the planted teacher time to visibly turn.
    // It cannot start a new attack during the swap pause; an already announced
    // attack above retains its original direction and firing time.
    world.faceToward(e,h.x,h.z,CFG.enemy.shooter.turnRate,dt);
    e.targetKey=h.id;e.state='idle';e.t=0;return true;
  }
  e.state='recover';e.t+=dt;
  if(tutorialBusy(world))return true;
  world.faceToward(e,h.x,h.z,CFG.enemy.shooter.turnRate,dt);
  e.targetKey=h.id;
  t.waitReason=tutorialWaitReason(world,e,h);
  if(world.time<t.nextShotAt||t.waitReason)return true;
  const d=norm(h.x-e.x,h.z-e.z);
  if(len(d.x,d.z)<.5)return true;
  e.state='idle';
  world.beginAim(e,{x:h.x,z:h.z,kind:'hero',ref:h,key:h.id});
  return true;
}
