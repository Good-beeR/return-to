import assert from 'node:assert/strict';
import { Input } from '../src/input.js';
import { Simulation } from '../src/simulation.js';
import { CFG } from '../src/config.js';

// Use the real constructor and registered handlers. The render and fixed-step
// clocks are driven separately so fast taps cannot disappear between them.
const inputCases = [];
const inputTest = (name, fn) => inputCases.push({ name, fn });

class InputEventSurface {
  constructor() { this.listeners = new Map(); this.hidden = false; }
  addEventListener(type, fn) {
    if (!this.listeners.has(type)) this.listeners.set(type, []);
    this.listeners.get(type).push(fn);
  }
  emit(type, extra = {}) {
    const event = { preventDefault() { this.prevented = true; }, repeat: false, ...extra };
    for (const listener of this.listeners.get(type) ?? []) listener(event);
    return event;
  }
}

function withInput(fn) {
  const originals = ['window', 'document', 'navigator']
    .map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]);
  const window = new InputEventSurface(), document = new InputEventSurface();
  let pads = [];
  Object.defineProperties(globalThis, {
    window: { value: window, configurable: true },
    document: { value: document, configurable: true },
    navigator: { value: { getGamepads: () => pads }, configurable: true }
  });
  try {
    const input = new Input();
    input.active = true;
    return fn({
      input, window, document, setPads: value => { pads = value; },
      down: (code, repeat = false) => window.emit('keydown', { code, repeat }),
      up: code => window.emit('keyup', { code })
    });
  } finally {
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  }
}

function inputPad(index, axes = [0, 0, 0, 0]) {
  return {
    index, connected: true, axes,
    buttons: Array.from({ length: 16 }, () => ({ pressed: false, value: 0 }))
  };
}
function inputButton(pad, index, pressed) {
  pad.buttons[index].pressed = pressed;
  pad.buttons[index].value = pressed ? 1 : 0;
}

inputTest('Keyboard action edges survive render-only frames and are consumed once', () => withInput(({ input, down }) => {
  down('KeyF'); down('ShiftRight');
  for (let frame = 0; frame < 5; frame++) input.endFrame();
  assert.ok(!input.consume('KeyF'), 'Presentation key edges have already been cleared');
  let commands = input.commands();
  assert.ok(commands.every(command => command.catchPressed && command.catch));
  commands = input.commands();
  assert.ok(commands.every(command => !command.catchPressed && command.catch));
}));

inputTest('A complete keyboard tap between physics steps still reaches exactly one step', () => withInput(({ input, down, up }) => {
  down('KeyF'); up('KeyF'); input.endFrame();
  let command = input.commands()[0];
  assert.equal(command.catchPressed, true);
  assert.equal(command.catch, false);
  command = input.commands()[0];
  assert.equal(command.catchPressed, false);
  assert.equal(command.catch, false);
}));

inputTest('Both players turn independently for every fixed step while their direction key is held', () => withInput(({ input, down, up }) => {
  for (const [code, id, sign] of [['KeyQ', 0, -1], ['KeyE', 0, 1], ['Comma', 1, -1], ['Period', 1, 1]]) {
    down(code); input.endFrame(); input.endFrame();
    for (let step = 0; step < 3; step++) {
      const commands = input.commands();
      assert.equal(commands[id].turn, sign);
      assert.equal(commands[1 - id].turn, 0);
      assert.ok(!('cycle' in commands[id]), 'Manual aim has no target-selection command');
    }
    up(code); assert.equal(input.commands()[id].turn, 0);
  }
}));

inputTest('Keyboard auto-repeat cannot create another action edge or accelerate manual turn', () => withInput(({ input, down }) => {
  down('KeyF'); down('KeyE'); input.commands();
  for (let i = 0; i < 8; i++) { down('KeyF', true); down('KeyE', true); input.endFrame(); }
  const command = input.commands()[0];
  assert.equal(command.catch, true);
  assert.equal(command.catchPressed, false);
  assert.equal(command.turn, 1);
}));

inputTest('Releasing keys removes held state; a later physical press creates a new edge', () => withInput(({ input, down, up }) => {
  down('KeyF'); down('KeyW'); input.commands();
  up('KeyF'); up('KeyW');
  let command = input.commands()[0];
  assert.equal(command.catch, false); assert.equal(command.catchPressed, false); assert.equal(command.mz, 0);
  down('KeyF');
  command = input.commands()[0];
  assert.equal(command.catchPressed, true); assert.equal(command.catch, true);
}));

inputTest('Keyboard movement and actions do not overwrite the other player', () => withInput(({ input, down }) => {
  down('KeyD'); down('KeyW'); down('ArrowLeft'); down('ArrowDown'); down('ShiftRight');
  const [first, second] = input.commands();
  assert.equal(first.mx, 1); assert.equal(first.mz, -1); assert.equal(first.catchPressed, false);
  assert.equal(second.mx, -1); assert.equal(second.mz, 1); assert.equal(second.catchPressed, true);
}));

inputTest('Blur clears held input and buffered physics edges before its callback', () => withInput(({ input, window, down }) => {
  down('KeyF'); down('ShiftRight'); down('KeyE'); down('Comma'); down('KeyW');
  let calls = 0;
  input.onBlur = () => {
    calls++;
    assert.equal(input.keys.size, 0); assert.equal(input.pressed.size, 0);
    assert.deepEqual(input.pendingActions, [false, false]);
    assert.ok(!('pendingCycles' in input));
  };
  window.emit('blur');
  assert.equal(calls, 1);
  assert.ok(input.commands().every(command => !command.catch && !command.catchPressed && command.turn === 0));
  assert.deepEqual(input.blockedPads, [true, true]);
}));

inputTest('Hiding the document clears input, while returning visibility does not synthesize a press', () => withInput(({ input, document, down }) => {
  let calls = 0; input.onBlur = () => { calls++; };
  down('KeyF'); document.hidden = true; document.emit('visibilitychange');
  document.hidden = false; document.emit('visibilitychange');
  assert.equal(calls, 1);
  assert.equal(input.commands()[0].catchPressed, false);
}));

inputTest('Paused keyboard actions do not queue and held keys require a fresh press after resume', () => withInput(({ input, down, up }) => {
  input.clear(); input.active = false;
  down('KeyF'); down('KeyE'); down('ShiftRight'); down('Period');
  assert.deepEqual(input.pendingActions, [false, false]);
  assert.ok(!('pendingCycles' in input));
  input.endFrame();
  // Game.resume clears input before setting active=true.
  input.clear(); input.active = true;
  down('KeyF', true);
  assert.ok(input.commands().every(command => !command.catch && !command.catchPressed && command.turn === 0));
  up('KeyF'); down('KeyF');
  assert.equal(input.commands()[0].catchPressed, true);
}));

inputTest('An action already held when a gamepad connects is blocked until released', () => withInput(({ input, setPads }) => {
  const pad = inputPad(0); inputButton(pad, 0, true); setPads([pad]);
  input.pollGamepads();
  assert.equal(input.commands()[0].catchPressed, false);
  assert.equal(input.commands()[0].catch, false);
  inputButton(pad, 0, false); input.pollGamepads();
  inputButton(pad, 0, true); input.pollGamepads();
  const command = input.commands()[0];
  assert.equal(command.catchPressed, true); assert.equal(command.catch, true);
}));

inputTest('A gamepad action tap is queued once, while released D-pad direction does not linger', () => withInput(({ input, setPads }) => {
  const pad = inputPad(0); setPads([pad]); input.pollGamepads();
  inputButton(pad, 7, true); inputButton(pad, 15, true); input.pollGamepads();
  inputButton(pad, 7, false); inputButton(pad, 15, false); input.pollGamepads();
  for (let frame = 0; frame < 4; frame++) input.endFrame();
  let command = input.commands()[0];
  assert.equal(command.catchPressed, true); assert.equal(command.catch, false); assert.equal(command.turn, 0);
  command = input.commands()[0];
  assert.equal(command.catchPressed, false); assert.equal(command.turn, 0);
}));

inputTest('Holding any supported gamepad action cannot retrigger it on later render polls', () => withInput(({ input, setPads }) => {
  const pad = inputPad(0); setPads([pad]); input.pollGamepads();
  for (const button of [0, 5, 7]) {
    inputButton(pad, button, true); input.pollGamepads();
    assert.equal(input.commands()[0].catchPressed, true);
    for (let frame = 0; frame < 4; frame++) {
      input.pollGamepads(); input.endFrame();
      const command = input.commands()[0];
      assert.equal(command.catchPressed, false); assert.equal(command.catch, true);
    }
    inputButton(pad, button, false); input.pollGamepads();
    assert.equal(input.commands()[0].catch, false);
  }
}));

inputTest('Clearing input rearms the gamepad release barrier even if its action is still held', () => withInput(({ input, setPads }) => {
  const pad = inputPad(0); setPads([pad]); input.pollGamepads();
  inputButton(pad, 0, true); input.pollGamepads(); input.commands();
  input.clear(); input.pollGamepads();
  let command = input.commands()[0];
  assert.equal(command.catch, false); assert.equal(command.catchPressed, false);
  inputButton(pad, 0, false); input.pollGamepads();
  inputButton(pad, 0, true); input.pollGamepads();
  command = input.commands()[0];
  assert.equal(command.catch, true); assert.equal(command.catchPressed, true);
}));

inputTest('Paused gamepad actions and released directions do not queue across resume', () => withInput(({ input, setPads }) => {
  const pad = inputPad(0); setPads([pad]); input.pollGamepads();
  input.active = false; input.clear();
  inputButton(pad, 0, true); inputButton(pad, 14, true); input.pollGamepads();
  assert.deepEqual(input.pendingActions, [false, false]);
  inputButton(pad, 14, false);
  input.clear(); input.active = true; input.pollGamepads();
  const command = input.commands()[0];
  assert.equal(command.catch, false); assert.equal(command.catchPressed, false); assert.equal(command.turn, 0);
}));

inputTest('D-pad turns continuously and combines with keyboard turn without exceeding one', () => withInput(({ input, setPads, down, up }) => {
  const first = inputPad(0), second = inputPad(1);
  setPads([first, second]); input.pollGamepads();
  inputButton(first, 14, true); inputButton(second, 15, true);
  input.pollGamepads(); input.endFrame();
  for (let step = 0; step < 4; step++) {
    const commands = input.commands();
    assert.equal(commands[0].turn, -1); assert.equal(commands[1].turn, 1);
  }
  down('KeyQ'); assert.equal(input.commands()[0].turn, -1);
  up('KeyQ'); down('KeyE'); assert.equal(input.commands()[0].turn, 0);
  up('KeyE'); inputButton(first, 14, false); inputButton(second, 15, false);
  assert.ok(input.commands().every(command => command.turn === 0));
}));

inputTest('Opposite keyboard directions cancel and releasing one immediately restores the other', () => withInput(({ input, down, up }) => {
  down('KeyQ'); down('KeyE'); down('Comma'); down('Period');
  assert.ok(input.commands().every(command => command.turn === 0));
  up('KeyQ'); up('Period');
  const commands = input.commands();
  assert.equal(commands[0].turn, 1); assert.equal(commands[1].turn, -1);
}));

inputTest('Start remains available while paused, fires once per edge and never from commands()', () => withInput(({ input, setPads }) => {
  const pads = [inputPad(0), inputPad(1)]; setPads(pads);
  input.active = false; input.pollGamepads();
  let starts = 0; input.onPadStart = () => { starts++; };
  for (const pad of pads) inputButton(pad, 9, true);
  input.commands(); assert.equal(starts, 0);
  input.pollGamepads(); input.pollGamepads(); assert.equal(starts, 1);
  for (const pad of pads) inputButton(pad, 9, false);
  input.pollGamepads();
  inputButton(pads[1], 9, true); input.pollGamepads(); assert.equal(starts, 2);
}));

inputTest('Gamepad slots follow persistent device indices rather than array ordering', () => withInput(({ input, setPads }) => {
  const first = inputPad(3, [1, 0, 0, 1]), second = inputPad(7, [-1, 0, 0, -1]);
  setPads([first, second]); input.pollGamepads();
  setPads([second, first]); input.pollGamepads();
  inputButton(first, 0, true); input.pollGamepads();
  const commands = input.commands();
  assert.equal(commands[0].mx, 1); assert.deepEqual(commands[0].aim, { x: 0, z: 1 });
  assert.equal(commands[1].mx, -1); assert.deepEqual(commands[1].aim, { x: 0, z: -1 });
  assert.equal(commands[0].catchPressed, true); assert.equal(commands[1].catchPressed, false);
}));

inputTest('Disconnecting player one leaves player two on player two', () => withInput(({ input, setPads }) => {
  const first = inputPad(0, [1, 0, 0, 0]), second = inputPad(1, [-1, 0, 0, 0]);
  setPads([first, second]); input.pollGamepads();
  first.connected = false; setPads([null, second]); input.pollGamepads();
  const commands = input.commands();
  assert.equal(commands[0].mx, 0); assert.equal(commands[1].mx, -1);
  assert.equal(input.padAssignments.get(1), 1);
}));

inputTest('Reconnecting the same gamepad keeps its slot and blocks its held action', () => withInput(({ input, setPads }) => {
  const first = inputPad(0), second = inputPad(1);
  setPads([first, second]); input.pollGamepads();
  setPads([null, second]); input.pollGamepads();
  inputButton(first, 0, true); setPads([first, second]); input.pollGamepads();
  const command = input.commands()[0];
  assert.equal(input.padAssignments.get(0), 0);
  assert.equal(command.catch, false); assert.equal(command.catchPressed, false);
  inputButton(first, 0, false); input.pollGamepads();
  inputButton(first, 0, true); input.pollGamepads();
  assert.equal(input.commands()[0].catchPressed, true);
}));

inputTest('A replacement gamepad with a new index can use the vacated slot without moving the survivor', () => withInput(({ input, setPads }) => {
  const first = inputPad(0), second = inputPad(1, [-1, 0, 0, 0]);
  setPads([first, second]); input.pollGamepads();
  setPads([null, second]); input.pollGamepads();
  const replacement = inputPad(2, [1, 0, 0, 0]);
  setPads([null, second, replacement]); input.pollGamepads();
  const commands = input.commands();
  assert.equal(input.padAssignments.get(1), 1);
  assert.equal(input.padAssignments.get(2), 0);
  assert.equal(commands[0].mx, 1); assert.equal(commands[1].mx, -1);
}));

inputTest('Interaction and support taps survive render frames, preserve seats and fire once',()=>withInput(({input,down,up})=>{
  for(const key of ['Digit1','Digit2','KeyG','Enter']){down(key);up(key);}
  for(let i=0;i<5;i++)input.endFrame();
  const first=input.commands();assert(first.every(c=>c.interactPressed&&c.supportPressed&&!c.catchPressed));
  assert(input.commands().every(c=>!c.interactPressed&&!c.supportPressed));
  down('Digit2');down('KeyG');const [a,b]=input.commands();
  assert.equal(a.interactPressed,false);assert.equal(a.supportPressed,true);assert.equal(b.interactPressed,true);assert.equal(b.supportPressed,false);
  down('Digit2',true);down('KeyG',true);assert(input.commands().every(c=>!c.interactPressed&&!c.supportPressed));
}));

inputTest('A live boarding boundary clears only world-action edges and preserves portal and movement',()=>withInput(({input,down})=>{
  for(const key of ['KeyW','KeyE','KeyF','Digit1','KeyG'])down(key);
  input.clearWorldActions();
  const command=input.commands()[0];
  assert.equal(command.mz,-1);assert.equal(command.turn,1);assert.equal(command.catch,true);assert.equal(command.catchPressed,true);
  assert.equal(command.interactPressed,false);assert.equal(command.supportPressed,false);
  assert.equal(input.consume('Digit1'),false);assert.equal(input.consume('KeyG'),false);assert.equal(input.consume('KeyF'),true);
}));

inputTest('Gamepad X and B have independent release barriers and do not steal portal input',()=>withInput(({input,setPads})=>{
  const pad=inputPad(0);inputButton(pad,2,true);inputButton(pad,1,true);setPads([pad]);input.pollGamepads();
  assert(input.commands().every(c=>!c.interactPressed&&!c.supportPressed));
  inputButton(pad,2,false);inputButton(pad,1,false);input.pollGamepads();
  inputButton(pad,2,true);inputButton(pad,1,true);inputButton(pad,7,true);input.pollGamepads();
  let command=input.commands()[0];assert(command.interactPressed&&command.supportPressed&&command.catchPressed&&command.catch);
  input.clearWorldActions();input.pollGamepads();command=input.commands()[0];
  assert.equal(command.catch,true);assert.equal(command.interactPressed,false);assert.equal(command.supportPressed,false);
  inputButton(pad,2,false);input.pollGamepads();inputButton(pad,2,true);input.pollGamepads();
  command=input.commands()[0];assert.equal(command.interactPressed,true);assert.equal(command.supportPressed,false);assert.equal(command.catchPressed,false);
}));

inputTest('Two fast interaction taps retain a neutral separator without interrupting movement',()=>withInput(({input,down,up})=>{
  down('KeyW');down('Digit1');up('Digit1');down('Digit1');up('Digit1');input.endFrame();
  const first=input.commands(),neutral=input.commands(),second=input.commands(),empty=input.commands();
  assert.equal(first[0].interactPressed,true);assert.equal(neutral[0].interactPressed,false);assert.equal(second[0].interactPressed,true);assert.equal(empty[0].interactPressed,false);
  for(const command of [first,neutral,second,empty])assert.equal(command[0].mz,-1);
}));

inputTest('A gamepad support tap keeps its original aim across later render-only polls',()=>withInput(({input,setPads})=>{
  const pad=inputPad(0,[0,0,1,0]);setPads([pad]);input.pollGamepads();
  inputButton(pad,1,true);input.pollGamepads();inputButton(pad,1,false);pad.axes=[0,0,0,-1];input.pollGamepads();
  assert.deepEqual(input.commands()[0].aim,{x:1,z:0});assert.deepEqual(input.commands()[0].aim,{x:0,z:-1});
}));

inputTest('Enter and Space activate focused controls without accidentally using player two support',()=>withInput(({input,window})=>{
  const button={closest(){return this;}};
  for(const code of ['Enter','Space']){
    const event=window.emit('keydown',{code,target:button});assert.equal(event.prevented,undefined);
    assert(input.commands().every(c=>!c.supportPressed&&!c.interactPressed));
  }
  const move=window.emit('keydown',{code:'KeyW',target:button});assert.equal(move.prevented,true);assert.equal(input.commands()[0].mz,-1);
  window.emit('keydown',{code:'Enter',target:{closest(){return null;}}});assert.equal(input.commands()[1].supportPressed,true);
}));

inputTest('Blur and inactive controls cannot retain or inject operation actions',()=>withInput(({input,window,down})=>{
  down('Digit1');down('Enter');window.emit('blur');assert(input.commands().every(c=>!c.interactPressed&&!c.supportPressed));
  input.active=false;down('Digit2');down('KeyG');
  assert.equal(input.queueWorldAction(0,'interact'),false);assert(input.commands().every(c=>!c.interactPressed&&!c.supportPressed));
  input.active=true;assert.equal(input.queueWorldAction(2,'support'),false);assert.equal(input.queueWorldAction(0,'unknown'),false);
  assert.equal(input.queueWorldAction(1,'support'),true);assert.equal(input.commands()[1].supportPressed,true);
}));

inputTest('Personal abilities keep independent keyboard edges through render-only frames',()=>withInput(({input,down,up})=>{
  down('KeyW');down('KeyF');down('Space');up('Space');down('ControlRight');up('ControlRight');
  for(let i=0;i<5;i++)input.endFrame();
  const [a,b]=input.commands();
  assert.equal(a.abilityPressed,true);assert.equal(b.abilityPressed,true);
  assert.equal(a.mz,-1);assert.equal(a.catch,true);assert.equal(b.catch,false);
  assert(input.commands().every(c=>!c.abilityPressed));
  down('Space',true);assert(input.commands().every(c=>!c.abilityPressed));
}));

inputTest('Two ability taps keep a neutral separator; live boarding does not drop a pending ability',()=>withInput(({input,down,up})=>{
  down('Space');up('Space');down('Space');up('Space');down('Digit1');
  input.clearWorldActions();
  const first=input.commands(),neutral=input.commands(),second=input.commands();
  assert.equal(first[0].abilityPressed,true);assert.equal(first[0].interactPressed,false);
  assert.equal(neutral[0].abilityPressed,false);assert.equal(second[0].abilityPressed,true);
}));

inputTest('Gamepad Y requires a fresh press and preserves the boost direction observed at that press',()=>withInput(({input,setPads})=>{
  const pad=inputPad(4,[1,0,0,-1]);inputButton(pad,3,true);setPads([pad]);input.pollGamepads();
  assert.equal(input.commands()[0].abilityPressed,false);
  inputButton(pad,3,false);input.pollGamepads();inputButton(pad,3,true);input.pollGamepads();
  inputButton(pad,3,false);pad.axes=[-1,0,0,1];input.pollGamepads();
  const action=input.commands()[0];assert.equal(action.abilityPressed,true);assert.equal(action.mx,1);assert.deepEqual(action.aim,{x:0,z:-1});
  assert.equal(input.commands()[0].mx,-1);assert.equal(input.commands()[0].abilityPressed,false);
}));

inputTest('Focus, pause and blur never synthesize or retain ability presses',()=>withInput(({input,window,down})=>{
  window.emit('keydown',{code:'Space',target:{closest(){return this;}}});
  assert.equal(input.commands()[0].abilityPressed,false);
  down('ControlRight');window.emit('blur');assert(input.commands().every(c=>!c.abilityPressed));
  input.active=false;down('Space');assert.equal(input.queueAbilityAction(0),false);
  input.clear();input.active=true;assert(input.commands().every(c=>!c.abilityPressed));
}));

inputTest('A quick keyboard maneuver retains its press-time direction after both keys are released',()=>withInput(({input,down,up})=>{
  for(const [seat,move,ability] of [[0,'KeyD','Space'],[1,'ArrowRight','ControlRight']]){
    input.clear();input.active=true;down(move);down(ability);up(ability);up(move);input.endFrame();
    const action=input.commands()[seat];assert.equal(action.abilityPressed,true);assert.equal(action.mx,1);assert.equal(action.mz,0);
    assert.equal(input.commands()[seat].mx,0);
  }
}));
inputTest('A zero keyboard direction at the ability press cannot borrow a later movement key',()=>withInput(({input,down,up})=>{
  down('ControlRight');up('ControlRight');down('ArrowRight');
  const action=input.commands()[1];assert.equal(action.abilityPressed,true);assert.equal(action.mx,0);assert.equal(action.mz,0);
  assert.equal(input.commands()[1].mx,1);
}));
inputTest('Queued keyboard maneuvers each retain their own direction across one neutral step',()=>withInput(({input,down,up})=>{
  down('ArrowRight');down('ControlRight');up('ControlRight');up('ArrowRight');
  down('ArrowLeft');down('ControlRight');up('ControlRight');up('ArrowLeft');
  const first=input.commands()[1],neutral=input.commands()[1],second=input.commands()[1];
  assert.equal(first.mx,1);assert.equal(neutral.abilityPressed,false);assert.equal(second.mx,-1);
}));
inputTest('A HUD ability action captures current keyboard movement before the next step',()=>withInput(({input,down,up})=>{
  down('ArrowUp');assert.equal(input.queueAbilityAction(1),true);up('ArrowUp');down('ArrowDown');
  const action=input.commands()[1];assert.equal(action.abilityPressed,true);assert.equal(action.mz,-1);
  assert.equal(input.commands()[1].mz,1);
}));
inputTest('Gamepad zero movement is a captured direction, not permission to use a later axis',()=>withInput(({input,setPads})=>{
  const pad=inputPad(4);setPads([pad]);input.pollGamepads();inputButton(pad,3,true);input.pollGamepads();
  inputButton(pad,3,false);pad.axes=[1,0,0,0];input.pollGamepads();
  const action=input.commands()[0];assert.equal(action.abilityPressed,true);assert.equal(action.mx,0);assert.equal(action.mz,0);
  assert.equal(input.commands()[0].mx,1);
}));
inputTest('A queued keyboard snapshot drives the actual Vector boost, including its facing fallback',()=>withInput(({input,down,up})=>{
  for(const movingAtPress of [true,false]){
    input.clear();input.active=true;
    const sim=new Simulation(2505,{operations:false});sim.walls=[];sim.enemies=[];sim.spawnQueue=[];sim.barrel=null;sim.emitter=null;sim.waveT=999;
    sim.core.x=9;sim.core.z=7;Object.assign(sim.heroes[0],{x:-6,z:5});
    const hero=sim.heroes[1];Object.assign(hero,{x:-2,z:0,dx:0,dz:-1});
    if(movingAtPress)down('ArrowRight');down('ControlRight');up('ControlRight');up('ArrowRight');
    if(!movingAtPress)down('ArrowRight');
    sim.step(CFG.dt,input.commands([]));
    assert.equal(hero.ability.activation,1);assert.equal(hero.ability.dx,movingAtPress?1:0);assert.equal(hero.ability.dz,movingAtPress?0:-1);
    assert.equal(hero.portalSuppressed,true);
  }
}));

let inputFailures = 0;
for (const { name, fn } of inputCases) {
  try { fn(); console.log('PASS ' + name); }
  catch (error) { inputFailures++; console.error('FAIL ' + name + '\n' + error.stack); }
}
console.log('\nInput: ' + (inputCases.length - inputFailures) + '/' + inputCases.length + ' passed');
if (inputFailures) process.exitCode = 1;
