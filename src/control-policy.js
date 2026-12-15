// Commands have the same meaning in the local simulation and both transports.
// Aiming is independent of firing: setup permits facing the working area while
// the portal and shield remain unavailable.
export function createNeutralControlCommand(){
  return {mx:0,mz:0,turn:0,catch:false,catchPressed:false,abilityPressed:false,interactPressed:false,supportPressed:false,aim:null};
}

export function normalizeControlCommand(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return null;
  const command=createNeutralControlCommand();
  for(const key of ['mx','mz','turn']){
    const n=value[key]??0;
    if(typeof n!=='number'||!Number.isFinite(n))return null;
    command[key]=Math.max(-1,Math.min(1,n));
  }
  for(const key of ['catch','catchPressed','abilityPressed','interactPressed','supportPressed']){
    if(value[key]!==undefined&&typeof value[key]!=='boolean')return null;
    command[key]=value[key]===true;
  }
  if(value.aim!=null){
    if(typeof value.aim!=='object'||Array.isArray(value.aim)||!Number.isFinite(value.aim.x)||!Number.isFinite(value.aim.z))return null;
    command.aim={x:Math.max(-1,Math.min(1,value.aim.x)),z:Math.max(-1,Math.min(1,value.aim.z))};
  }
  return command;
}

export function filterControlCommand(value,policy){
  const command=normalizeControlCommand(value)??createNeutralControlCommand();
  if(!policy.move){command.mx=0;command.mz=0;}
  if(!policy.aim){command.turn=0;command.aim=null;}
  if(!policy.combat){command.catch=false;command.catchPressed=false;command.abilityPressed=false;}
  if(!policy.interact)command.interactPressed=false;
  if(!policy.support)command.supportPressed=false;
  return command;
}
