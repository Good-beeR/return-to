function borderWalls(hx,hz){const t=.6,h=1.5;return[
  {x:0,z:-hz-t/2,hw:hx+t,hd:t/2,h},{x:0,z:hz+t/2,hw:hx+t,hd:t/2,h},
  {x:-hx-t/2,z:0,hw:t/2,hd:hz,h},{x:hx+t/2,z:0,hw:t/2,hd:hz,h}]}
export const LEVELS=[
{ name:'ПЕРИМЕТР',sub:'Перехватите вражеский огонь и защитите реактор',hx:12,hz:8,
  core:{x:0,z:0},heroSpawns:[{x:-3,z:3.4},{x:3,z:3.4}],
  walls:[...borderWalls(12,8),
    {x:-9.6,z:-5.9,hw:1.1,hd:.9,h:1.1,crate:true},{x:9.7,z:-5.8,hw:1,hd:1,h:1.3,crate:true},
    {x:9.9,z:5.9,hw:.9,hd:.8,h:.9,crate:true}],
  decor:{gears:[{x:-11.2,z:-7.2},{x:11.2,z:-7.2}],pipes:'north',signs:['ПЕРИМЕТР','КОНТРОЛЬ']},
  waves:[
    [{type:'shooter',x:-6,z:-5.6,delay:0},{type:'shooter',x:6,z:-5.6,delay:1.2}],
    [{type:'shooter',x:-9,z:-2,delay:0},{type:'shooter',x:9,z:-2,delay:.9},{type:'shooter',x:0,z:-6.2,delay:1.8}]]},
{ name:'РАСПРЕДЕЛИТЕЛЬНЫЙ УЗЕЛ',sub:'Обходите щит с фланга или используйте окно уязвимости',hx:12,hz:8,
  core:{x:0,z:3.2},heroSpawns:[{x:-4,z:5.4},{x:4,z:5.4}],
  walls:[...borderWalls(12,8),
    {x:0,z:-.4,hw:3.1,hd:1.35,h:1.9,machine:true},
    {x:-8.4,z:1.4,hw:.8,hd:.8,h:1.6},{x:8.4,z:1.4,hw:.8,hd:.8,h:1.6},
    {x:-10.2,z:-6.2,hw:.9,hd:.8,h:1,crate:true},{x:10.2,z:6.2,hw:.9,hd:.8,h:1,crate:true}],
  decor:{gears:[{x:0,z:-.4,big:true}],pipes:'both',signs:['РАСПРЕД.','ДОСТУП']},
  waves:[
    [{type:'shooter',x:-8,z:-5.5,delay:0},{type:'shooter',x:8,z:-5.5,delay:1},{type:'shield',x:0,z:-3.4,delay:1.8}],
    [{type:'shield',x:-6.5,z:0,delay:0},{type:'shield',x:6.5,z:0,delay:1.2},{type:'shooter',x:0,z:-6.4,delay:2}]]},
{ name:'РЕАКТОРНЫЙ ЗАЛ',sub:'Контролируйте дистанцию и используйте тяжёлые снаряды',hx:12,hz:8,
  core:{x:0,z:4.4},emitter:{x:-9,z:4.6},heroSpawns:[{x:-2.6,z:6.4},{x:2.6,z:6.4}],
  walls:[...borderWalls(12,8),
    {x:-9,z:4.6,hw:.39,hd:.39,h:.8,emitterBase:true},
    {x:-5.4,z:-1.6,hw:.85,hd:2.6,h:1.7},{x:5.4,z:-1.6,hw:.85,hd:2.6,h:1.7},
    {x:0,z:-4.6,hw:2.2,hd:.7,h:1.4,machine:true},
    {x:-2.9,z:1.9,hw:.7,hd:.55,h:.9,crate:true},{x:2.9,z:1.9,hw:.7,hd:.55,h:.9,crate:true},
    {x:9.2,z:1.6,hw:.55,hd:1.7,h:1.2,breakable:true}],
  barrel:{x:8.2,z:-4.6},
  decor:{gears:[{x:-11.2,z:-7.2},{x:11.2,z:-7.2}],pipes:'both',signs:['ОПАСНО','СЕКТОР-7']},
  waves:[
    [{type:'bomber',x:-8.6,z:-5.6,delay:0},{type:'bomber',x:8.6,z:-5.8,delay:1.1},{type:'shooter',x:0,z:-6.6,delay:2}],
    // One charging lane + a regular orb source preserve cooperative counterplay.
    [{type:'rammer',x:-8.8,z:-1,delay:0},{type:'shooter',x:8.8,z:-1,delay:1.2},
     {type:'shield',x:0,z:-2.4,delay:2},{type:'bomber',x:0,z:-6.6,delay:3}]]}
];
