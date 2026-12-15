export class Input{
  constructor(){
    this.keys=new Set();this.pressed=new Set();this.onBlur=null;this.gpPrev=[{},{}];
    this.pendingActions=[false,false];this.padAssignments=new Map();this.blockedPads=[true,true];
    this.clearAbilityActions();
    this.clearWorldActions();
    this._kd=e=>{
      // Enter is also player two's shield key. A focused DOM control owns its
      // native Enter/Space activation; movement still works after a mouse click.
      if((e.code==='Enter'||e.code==='Space')&&e.target?.closest?.('button,[role="button"],a[href],input,select,textarea,[contenteditable="true"]'))return;
      const gk=['KeyW','KeyA','KeyS','KeyD','KeyQ','KeyE','Comma','Period','KeyF','ArrowUp','ArrowDown','ArrowLeft','ArrowRight','ShiftRight','Space','ControlRight','KeyR','KeyP','KeyM','Slash','Digit1','Digit2','KeyG','Enter'];
      if(this.active&&gk.includes(e.code))e.preventDefault();
      if(e.repeat)return;
      this.keys.add(e.code);this.pressed.add(e.code);
      if(!this.active)return;
      if(e.code==='KeyF')this.pendingActions[0]=true;
      if(e.code==='ShiftRight')this.pendingActions[1]=true;
      if(e.code==='Space')this.queueAbilityAction(0);
      if(e.code==='ControlRight')this.queueAbilityAction(1);
      if(e.code==='Digit1')this.queueWorldAction(0,'interact');
      if(e.code==='Digit2')this.queueWorldAction(1,'interact');
      if(e.code==='KeyG')this.queueWorldAction(0,'support');
      if(e.code==='Enter')this.queueWorldAction(1,'support');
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
    this.clearAbilityActions();
    this.clearWorldActions();
  }
  clearAbilityActions(){
    this.abilityActions=[[],[]];this.abilityNeutral=[false,false];this.blockedAbilities=[true,true];
  }
  abilityInputSnapshot(seat){
    const keys=this.keys;
    const states=[
      {mx:Number(keys.has('KeyD'))-Number(keys.has('KeyA')),mz:Number(keys.has('KeyS'))-Number(keys.has('KeyW')),aim:null},
      {mx:Number(keys.has('ArrowRight'))-Number(keys.has('ArrowLeft')),mz:Number(keys.has('ArrowDown'))-Number(keys.has('ArrowUp')),aim:null}
    ];
    // This observes controls without consuming any edge. A HUD click and a
    // keyboard press see the same movement/device priority as commands().
    const pads=navigator.getGamepads?navigator.getGamepads():[];
    for(const {gp,slot} of this._assignedPads(pads)){
      const deadzone=v=>Math.abs(v)<.22?0:v,mx=deadzone(gp.axes[0]||0),mz=deadzone(gp.axes[1]||0);
      const ax=deadzone(gp.axes[2]||0),az=deadzone(gp.axes[3]||0);
      if(Math.hypot(mx,mz)>.01){states[slot].mx=mx;states[slot].mz=mz;}
      if(Math.hypot(ax,az)>.35)states[slot].aim={x:ax,z:az};
    }
    const current=this.isOnline?.()?{
      mx:Math.max(-1,Math.min(1,states[0].mx+states[1].mx)),
      mz:Math.max(-1,Math.min(1,states[0].mz+states[1].mz)),aim:states[0].aim||states[1].aim
    }:states[seat];
    return {movement:{mx:current.mx,mz:current.mz},aim:current.aim};
  }
  queueAbilityAction(seat,aim=null,movement=null){
    if(!this.active||(seat!==0&&seat!==1))return false;
    this.abilityActions??=[[],[]];
    if(this.abilityActions[seat].length>=16)return false;
    const snapshot=movement===null?this.abilityInputSnapshot(seat):null;
    const direction=movement??snapshot.movement,look=aim??snapshot?.aim;
    this.abilityActions[seat].push({aim:look?{...look}:null,movement:{...direction}});
    return true;
  }
  clearWorldActions(){
    this.pendingInteractions=[false,false];this.pendingSupports=[false,false];
    this.worldActions=[[],[]];this.worldNeutral=[false,false];
    this.blockedWorld=[{interact:true,support:true},{interact:true,support:true}];
    for(const code of ['Digit1','Digit2','KeyG','Enter'])this.pressed?.delete(code);
  }
  queueWorldAction(seat,kind,aim=null){
    if(!this.active||(seat!==0&&seat!==1))return false;
    if(kind!=='interact'&&kind!=='support')return false;
    this.worldActions??=[[],[]];this.worldNeutral??=[false,false];
    this.pendingInteractions??=[false,false];this.pendingSupports??=[false,false];
    const queue=this.worldActions[seat],field=kind==='interact'?'interactPressed':'supportPressed',last=queue.at(-1);
    // Different buttons observed before the same fixed step are one atomic
    // action. Two actual taps of the same button retain their order.
    if(last&&!last[field]){last[field]=true;if(aim)last.aim={...aim};}
    else if(queue.length<16)queue.push({interactPressed:kind==='interact',supportPressed:kind==='support',aim:aim?{...aim}:null});
    else return false;
    this.pendingInteractions[seat]=queue.some(action=>action.interactPressed);
    this.pendingSupports[seat]=queue.some(action=>action.supportPressed);return true;
  }
  consume(c){if(this.pressed.has(c)){this.pressed.delete(c);return true;}return false;}
  endFrame(){this.pressed.clear();}
  _assignedPads(pads){
    this.padAssignments??=new Map();
    this.gpPrev??=[{},{}];this.blockedPads??=[true,true];
    this.blockedAbilities??=[true,true];
    this.blockedWorld??=[{interact:true,support:true},{interact:true,support:true}];
    const connectedIndices=new Set();
    for(let i=0;i<pads.length;i++)if(pads[i]?.connected)connectedIndices.add(pads[i].index??i);
    // Keep every connected player's slot. A disconnected device must not
    // reserve it forever and prevent a replacement with a new browser index.
    for(const [index,slot] of this.padAssignments)if(!connectedIndices.has(index)){
      this.padAssignments.delete(index);this.gpPrev[slot]={};this.blockedPads[slot]=true;this.blockedAbilities[slot]=true;this.blockedWorld[slot]={interact:true,support:true};
    }
    const assigned=[];
    for(let i=0;i<pads.length;i++){
      const gp=pads[i];if(!gp||!gp.connected)continue;
      const index=gp.index??i;
      if(!this.padAssignments.has(index)){
        const occupied=new Set(this.padAssignments.values());
        const slot=[0,1].find(id=>!occupied.has(id));if(slot===undefined)continue;
        this.padAssignments.set(index,slot);this.gpPrev[slot]={};this.blockedPads[slot]=true;this.blockedAbilities[slot]=true;this.blockedWorld[slot]={interact:true,support:true};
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
      const prev=this.gpPrev[slot],start=btn(9),action=btn(7)||btn(5)||btn(0),interact=btn(2),support=btn(1),ability=btn(3),blocked=this.blockedWorld[slot];
      if(start&&!prev.start)startPressed=true;
      if(!action)this.blockedPads[slot]=false;
      if(!ability)this.blockedAbilities[slot]=false;
      if(!interact)blocked.interact=false;if(!support)blocked.support=false;
      if(this.active){
        const ax=gp.axes[2]||0,az=gp.axes[3]||0,worldAim=Math.hypot(ax,az)>.35?{x:ax,z:az}:null;
        if(action&&!prev.action&&!this.blockedPads[slot])this.pendingActions[slot]=true;
        if(ability&&!prev.ability&&!this.blockedAbilities[slot]){
          const deadzone=v=>Math.abs(v)<.22?0:v;
          this.queueAbilityAction(slot,worldAim,{mx:deadzone(gp.axes[0]||0),mz:deadzone(gp.axes[1]||0)});
        }
        if(interact&&!prev.interact&&!blocked.interact)this.queueWorldAction(slot,'interact',worldAim);
        if(support&&!prev.support&&!blocked.support)this.queueWorldAction(slot,'support',worldAim);
      }
      Object.assign(prev,{start,action,interact,support,ability});
    }
    for(let i=0;i<2;i++)if(!connected.has(i)){
      this.gpPrev[i]={};this.blockedPads[i]=true;this.blockedAbilities[i]=true;this.blockedWorld[i]={interact:true,support:true};
    }
    if(startPressed&&this.onPadStart)this.onPadStart();
    return pads;
  }
  commands(pads=navigator.getGamepads?navigator.getGamepads():[]){
    const actions=this.pendingActions??[false,false];
    this.abilityActions??=[[],[]];this.abilityNeutral??=[false,false];
    const abilities=this.abilityActions.map((queue,seat)=>{
      // The gameplay latch needs a neutral step between distinct physical taps.
      if(this.abilityNeutral[seat]){this.abilityNeutral[seat]=false;return null;}
      const action=queue.shift()??null;if(action)this.abilityNeutral[seat]=true;return action;
    });
    this.worldActions??=[[],[]];this.worldNeutral??=[false,false];
    const world=this.worldActions.map((queue,seat)=>{
      // Simulation requires a neutral world-action command between presses.
      // Preserve that separator even when two taps arrive in one render frame.
      if(this.worldNeutral[seat]){this.worldNeutral[seat]=false;return null;}
      const action=queue.shift()??null;if(action)this.worldNeutral[seat]=true;return action;
    });
    const cmds=[
      {mx:(this.keys.has('KeyD')?1:0)-(this.keys.has('KeyA')?1:0),mz:(this.keys.has('KeyS')?1:0)-(this.keys.has('KeyW')?1:0),turn:(this.keys.has('KeyE')?1:0)-(this.keys.has('KeyQ')?1:0),catch:this.keys.has('KeyF'),catchPressed:!!actions[0],aim:null},
      {mx:(this.keys.has('ArrowRight')?1:0)-(this.keys.has('ArrowLeft')?1:0),mz:(this.keys.has('ArrowDown')?1:0)-(this.keys.has('ArrowUp')?1:0),turn:(this.keys.has('Period')?1:0)-(this.keys.has('Comma')?1:0),catch:this.keys.has('ShiftRight'),catchPressed:!!actions[1],aim:null}
    ];
    for(let i=0;i<2;i++){cmds[i].abilityPressed=!!abilities[i];cmds[i].interactPressed=!!world[i]?.interactPressed;cmds[i].supportPressed=!!world[i]?.supportPressed;}
    // Edges survive render-only frames and are consumed by exactly one fixed step.
    this.pendingActions=[false,false];
    this.pendingInteractions=this.worldActions.map(queue=>queue.some(action=>action.interactPressed));
    this.pendingSupports=this.worldActions.map(queue=>queue.some(action=>action.supportPressed));
    for(const {gp,slot} of this._assignedPads(pads)){
      const dz=v=>Math.abs(v)<.22?0:v,btn=n=>!!gp.buttons[n]&&(gp.buttons[n].pressed||gp.buttons[n].value>.5);
      const mx=dz(gp.axes[0]||0),mz=dz(gp.axes[1]||0),ax=dz(gp.axes[2]||0),az=dz(gp.axes[3]||0),c=cmds[slot];
      if(Math.hypot(mx,mz)>.01){c.mx=mx;c.mz=mz;}
      if(Math.hypot(ax,az)>.35)c.aim={x:ax,z:az};
      c.turn=Math.max(-1,Math.min(1,c.turn+(btn(15)?1:0)-(btn(14)?1:0)));
      c.catch=c.catch||(!this.blockedPads?.[slot]&&(btn(7)||btn(5)||btn(0)));
    }
    for(let seat=0;seat<2;seat++)if(world[seat]?.aim)cmds[seat].aim={...world[seat].aim};
    for(let seat=0;seat<2;seat++)if(abilities[seat]){
      const action=abilities[seat];
      if(action.aim)cmds[seat].aim={...action.aim};
      if(action.movement){
        Object.assign(cmds[seat],action.movement);
        // In-process context only. onlineCommand consumes it before protocol
        // normalization, so late input from the other layout cannot replace
        // this press's direction (including an intentional zero axis).
        cmds[seat].abilityMovement={...action.movement};
      }
    }
    return cmds;
  }
}

