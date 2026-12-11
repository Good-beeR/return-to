export class Input{
  constructor(){
    this.keys=new Set();this.pressed=new Set();this.onBlur=null;this.gpPrev=[{},{}];
    this._kd=e=>{const gk=['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','Comma','Period','KeyF','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftRight','Space','KeyR','KeyP','KeyM','Slash'];
      if(this.active&&gk.includes(e.code))e.preventDefault();
      if(!e.repeat){this.keys.add(e.code);this.pressed.add(e.code)}};
    this._ku=e=>{this.keys.delete(e.code)};
    this._blur=()=>{this.clear();if(this.onBlur)this.onBlur()};
    window.addEventListener('keydown',this._kd);window.addEventListener('keyup',this._ku);
    window.addEventListener('blur',this._blur);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this._blur()});
    window.addEventListener('gamepadconnected',e=>{if(this.onPad)this.onPad(e.gamepad.index,true)});
    window.addEventListener('gamepaddisconnected',e=>{if(this.onPad)this.onPad(e.gamepad.index,false)});
    this.active=false;
  }
  clear(){this.keys.clear();this.pressed.clear()}
  consume(c){if(this.pressed.has(c)){this.pressed.delete(c);return true}return false}
  endFrame(){this.pressed.clear()}
  pollGamepads(){
    const pads=navigator.getGamepads?navigator.getGamepads():[];let slot=0,startPressed=false;
    for(let i=0;i<pads.length&&slot<2;i++){
      const gp=pads[i];if(!gp||!gp.connected)continue;
      const button=gp.buttons[9],start=!!button&&(button.pressed||button.value>.5);
      if(start&&!this.gpPrev[slot].start)startPressed=true;
      this.gpPrev[slot].start=start;slot++;
    }
    for(let i=slot;i<2;i++)this.gpPrev[i].start=false;
    // Service buttons are polled even while gameplay commands are suspended.
    // Two simultaneous Start presses still represent one pause transition.
    if(startPressed&&this.onPadStart)this.onPadStart();
    return pads;
  }
  commands(pads=navigator.getGamepads?navigator.getGamepads():[]){
    const cmds=[
      {mx:(this.keys.has('KeyD')?1:0)-(this.keys.has('KeyA')?1:0),mz:(this.keys.has('KeyS')?1:0)-(this.keys.has('KeyW')?1:0),turn:(this.keys.has('KeyE')?1:0)-(this.keys.has('KeyQ')?1:0),catch:this.keys.has('KeyF'),aim:null},
      {mx:(this.keys.has('ArrowRight')?1:0)-(this.keys.has('ArrowLeft')?1:0),mz:(this.keys.has('ArrowDown')?1:0)-(this.keys.has('ArrowUp')?1:0),turn:(this.keys.has('Period')?1:0)-(this.keys.has('Comma')?1:0),catch:this.keys.has('ShiftRight'),aim:null}];
    let slot=0;
    for(let i=0;i<pads.length&&slot<2;i++){
      const gp=pads[i];if(!gp||!gp.connected)continue;
      const dz=v=>Math.abs(v)<.22?0:v;
      const mx=dz(gp.axes[0]||0),mz=dz(gp.axes[1]||0),ax=dz(gp.axes[2]||0),az=dz(gp.axes[3]||0);
      const btn=n=>gp.buttons[n]&&(gp.buttons[n].pressed||gp.buttons[n].value>.5);
      const c=cmds[slot];
      if(Math.hypot(mx,mz)>.01){c.mx=mx;c.mz=mz}
      if(Math.hypot(ax,az)>.35)c.aim={x:ax,z:az};
      c.catch=c.catch||btn(7)||btn(5)||btn(0);
      slot++;
    }
    return cmds;
  }
}
