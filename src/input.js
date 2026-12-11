export class Input{
  constructor(){
    this.keys=new Set();this.pressed=new Set();this.onBlur=null;this.gpPrev=[{},{}];
    this.pendingActions=[false,false];this.padAssignments=new Map();this.blockedPads=[true,true];
    this._kd=e=>{
      const gk=['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','Comma','Period','KeyF','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftRight','Space','KeyR','KeyP','KeyM','Slash'];
      if(this.active&&gk.includes(e.code))e.preventDefault();
      if(e.repeat)return;
      this.keys.add(e.code);this.pressed.add(e.code);
      if(!this.active)return;
      if(e.code==='KeyF')this.pendingActions[0]=true;
      if(e.code==='ShiftRight')this.pendingActions[1]=true;
    };
    this._ku=e=>this.keys.delete(e.code);
    this._blur=()=>{this.clear();if(this.onBlur)this.onBlur();};
    window.addEventListener('keydown',this._kd);window.addEventListener('keyup',this._ku);
    window.addEventListener('blur',this._blur);
    document.addEventListener('visibilitychange',()=>{if(document.hidden)this._blur();});
    window.addEventListener('gamepadconnected',e=>{if(this.onPad)this.onPad(e.gamepad.index,true);});
    window.addEventListener('gamepaddisconnected',e=>{if(this.onPad)this.onPad(e.gamepad.index,false);});
    this.active=false;
  }
  clear(){
    this.keys.clear();this.pressed?.clear();
    this.pendingActions=[false,false];this.blockedPads=[true,true];
  }
  consume(c){if(this.pressed.has(c)){this.pressed.delete(c);return true;}return false;}
  endFrame(){this.pressed.clear();}
  _assignedPads(pads){
    this.padAssignments??=new Map();
    this.gpPrev??=[{},{}];this.blockedPads??=[true,true];
    const connectedIndices=new Set();
    for(let i=0;i<pads.length;i++)if(pads[i]?.connected)connectedIndices.add(pads[i].index??i);
    // Keep every connected player's slot. A disconnected device must not
    // reserve it forever and prevent a replacement with a new browser index.
    for(const [index,slot] of this.padAssignments)if(!connectedIndices.has(index)){
      this.padAssignments.delete(index);this.gpPrev[slot]={};this.blockedPads[slot]=true;
    }
    const assigned=[];
    for(let i=0;i<pads.length;i++){
      const gp=pads[i];if(!gp||!gp.connected)continue;
      const index=gp.index??i;
      if(!this.padAssignments.has(index)){
        const occupied=new Set(this.padAssignments.values());
        const slot=[0,1].find(id=>!occupied.has(id));if(slot===undefined)continue;
        this.padAssignments.set(index,slot);this.gpPrev[slot]={};this.blockedPads[slot]=true;
      }
      assigned.push({gp,slot:this.padAssignments.get(index)});
    }
    return assigned;
  }
  pollGamepads(){
    const pads=navigator.getGamepads?navigator.getGamepads():[];
    this.pendingActions??=[false,false];this.blockedPads??=[false,false];
    let startPressed=false;const connected=new Set();
    for(const {gp,slot} of this._assignedPads(pads)){
      connected.add(slot);
      const btn=n=>!!gp.buttons[n]&&(gp.buttons[n].pressed||gp.buttons[n].value>.5);
      const prev=this.gpPrev[slot],start=btn(9),action=btn(7)||btn(5)||btn(0);
      if(start&&!prev.start)startPressed=true;
      if(!action)this.blockedPads[slot]=false;
      if(this.active){
        if(action&&!prev.action&&!this.blockedPads[slot])this.pendingActions[slot]=true;
      }
      Object.assign(prev,{start,action});
    }
    for(let i=0;i<2;i++)if(!connected.has(i)){
      this.gpPrev[i]={};this.blockedPads[i]=true;
    }
    if(startPressed&&this.onPadStart)this.onPadStart();
    return pads;
  }
  commands(pads=navigator.getGamepads?navigator.getGamepads():[]){
    const actions=this.pendingActions??[false,false];
    const cmds=[
      {mx:(this.keys.has('KeyD')?1:0)-(this.keys.has('KeyA')?1:0),mz:(this.keys.has('KeyS')?1:0)-(this.keys.has('KeyW')?1:0),turn:(this.keys.has('KeyE')?1:0)-(this.keys.has('KeyQ')?1:0),catch:this.keys.has('KeyF'),catchPressed:!!actions[0],aim:null},
      {mx:(this.keys.has('ArrowRight')?1:0)-(this.keys.has('ArrowLeft')?1:0),mz:(this.keys.has('ArrowDown')?1:0)-(this.keys.has('ArrowUp')?1:0),turn:(this.keys.has('Period')?1:0)-(this.keys.has('Comma')?1:0),catch:this.keys.has('ShiftRight'),catchPressed:!!actions[1],aim:null}
    ];
    // Edges survive render-only frames and are consumed by exactly one fixed step.
    this.pendingActions=[false,false];
    for(const {gp,slot} of this._assignedPads(pads)){
      const dz=v=>Math.abs(v)<.22?0:v,btn=n=>!!gp.buttons[n]&&(gp.buttons[n].pressed||gp.buttons[n].value>.5);
      const mx=dz(gp.axes[0]||0),mz=dz(gp.axes[1]||0),ax=dz(gp.axes[2]||0),az=dz(gp.axes[3]||0),c=cmds[slot];
      if(Math.hypot(mx,mz)>.01){c.mx=mx;c.mz=mz;}
      if(Math.hypot(ax,az)>.35)c.aim={x:ax,z:az};
      c.turn=Math.max(-1,Math.min(1,c.turn+(btn(15)?1:0)-(btn(14)?1:0)));
      c.catch=c.catch||(!this.blockedPads?.[slot]&&(btn(7)||btn(5)||btn(0)));
    }
    return cmds;
  }
}

