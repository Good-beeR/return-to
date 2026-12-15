// Small, self-contained prints for the fitting bench. They show the direction
// of the effect, leaving exact numbers and conditions to the module text.
const MODULE_DIAGRAMS=(()=>{
  const ink='#17111f',dark='#393247',iron='#80758c',paper='#fff1cd',gold='#ffb437',sun='#ffda74';
  const blue='#4fdae5',ice='#ccfffc',deep='#257d97',red='#f3593d',hot='#ff9a65';
  const p=(d,fill,w=2.6)=>`<path d="${d}" fill="${fill}" stroke-width="${w}"/>`;
  const l=(d,color,width=2)=>`<path d="${d}" stroke="${color}" stroke-width="${width}" fill="none"/>`;
  const c=(x,y,r,fill,w=2)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}" stroke-width="${w}"/>`;
  const at=(x,y,art,transform='')=>`<g transform="translate(${x} ${y}) ${transform}">${art}</g>`;
  const flash=art=>`<g class="module-flare">${art}</g>`;
  const star=(x,y,scale=1)=>at(x,y,p('M0-9 2-2 8 0 2 2 0 9-2 2-8 0-2-2Z',paper,0),'scale('+scale+')');
  const floor='<ellipse cy="21" rx="22" ry="3.7" fill="#17111f" stroke="none"/>';
  const pilot=vector=>{
    const color=vector?blue:gold,shade=vector?deep:'#b86935',gloss=vector?ice:paper;
    return floor+
      p('M-12 0H10L12 17 2 21H-10L-14 14Z',shade)+
      p('M-13 9H11V16H-13Z',color,2)+
      p('M-13 13H-7V20H-15ZM6 14H12L14 20H6Z',iron,2)+
      l('M-6-12-10-24',ink,3)+c(-11,-25,3.8,color)+
      p(vector?'M-10-17H12Q18-17 18-11V2Q18 8 12 8H-10Q-17 8-17 2V-10Q-17-17-10-17Z':
        'M-16 0Q-16-17 0-17T17 0Q17 10 1 10T-16 0Z',color,3)+
      p('M-11 0Q-9 6 10 4Q6 10-10 6Z',shade,0)+
      l(vector?'M-12-9Q-12-13-8-13H-2':'M-9-9Q-7-13-2-13',gloss,2.6)+
      p('M-2-6H15Q19-6 19-1V1Q19 6 14 6H-2Q-8 6-8 0Q-8-6-2-6Z',ink,1.8)+
      l('M2-2V2M13-2V2',paper,3.5)+
      p('M-18-4H-11V5H-18Z',iron,2)+
      (vector?p('M0 13 3 8H9L12 13 9 18H3Z',color,2):c(6,13,5.7,color,2))+
      c(6,13,3,ink,0);
  };
  const atlas=pilot(false),vector=pilot(true);
  const scavenger=floor+
    p('M-11 8 0 2 13 8 11 18 2 21-10 17Z',iron)+
    p('M-15 0Q-14-17 0-18Q15-18 17 0L12 7-8 10-17 6Z',red,3)+
    p('M6-15Q18-7 14 2L8 4Z','#ac3040',0)+
    p('M-15-6 5-1-2 10H-16Z',ink,2)+
    p('M-17 2-8 6-16 14-22 8Z',gold,2.2)+
    l('M-9-8-6-12M-4-1-10 2',paper,2.3)+
    p('M8 3 19 1 14 14 5 10Z',red,2)+l('M10 6 14 5',hot);
  const muzzle=l('M11 13 21 9',ink,8)+c(22,9,7,dark,2.8)+c(24,8,4,sun,1.8)+
    flash(p('M29 9 34 6 36 0 39 7 50 9 39 11 36 18 34 12Z',paper,0));
  const returned=(x,y,angle=0)=>at(x,y,
    p('M-32 0-3-7Q8-8 8 0T-3 7Z',gold,2)+c(0,0,4.6,paper,0),'rotate('+angle+')');
  const incoming=(x,y,angle=0)=>at(x,y,
    l('M14-3H39M15 3H28',red,2.6)+c(0,0,7.6,red,2.3)+c(-1,-1,3.7,paper,0),'rotate('+angle+')');
  const impact=p('M-26-20-10-14-6-33 3-20 21-30 14-9 33-5 17 6 24 22 5 17-6 34-11 16-28 25-18 4-33-2-18-8Z',gold,2.6)+
    p('M-15-12-3-8-3-21 6-9 14-18 9 0 18 10 4 9-6 20-8 6-20 4Z',paper,0);
  const piercer=at(33,34,atlas+muzzle)+
    l('M70 43H226',sun,2.5)+l('M85 37H103M175 49H218',gold,1.8)+
    at(138,42,impact+at(2,-3,scavenger,'rotate(14)'))+
    l('M119 43H206',paper,2.4)+returned(234,43)+
    flash(star(163,19,.78)+star(109,61,.64))+
    l('M248 35 257 43 248 51',sun,3);
  const splitter=at(33,34,atlas+muzzle)+
    l('M66 43 211 22M66 43 211 64',sun,2.6)+
    l('M109 31 152 25M121 57 152 61',gold,1.5)+
    returned(205,23,-8)+returned(205,63,8)+
    at(245,20,scavenger,'scale(.83)')+at(245,61,scavenger,'scale(.83)')+
    flash(star(99,43,.66));

  const battery=p('M-22-12H22V-6H28V6H22V12H-22Z',iron,2.8)+
    p('M-18-8H18V8H-18Z',ink,1)+
    l('M-14-5V5M-5-5V5',blue,6)+
    flash(l('M4-5V5M13-5V5',ice,6)+star(19,-13,.88));
  const bolt=p('M0-21H12L3-6H14L-7 21-3 5H-15Z',gold,2.8)+l('M1-16-7-1',paper,2.6);
  const radiator=at(29,43,atlas)+at(250,43,vector,'scale(-1 1)')+
    at(85,43,battery)+at(191,43,battery)+at(139,42,bolt)+
    l('M94 21 89 16H76M185 21 190 16H203M95 64 89 69H76M185 64 191 69H203',sun,2.6);

  const collector=p('M-29 12-36-1-31-13H25L32-4V15L24 21H-23Z','#b48d74',3.3)+
    p('M-33-9-21-19H21L29-10 23 4H-29Z',paper,2.8)+
    p('M-22-6-17-17H5L11-7 6-1H-18Z',dark,2.4)+
    p('M-14-14H0L-8-5H-16Z',blue,0)+
    p('M9-20 15-26H24L27-16H10Z',gold)+
    p('M-21 6H27Q37 6 35 16Q33 24 23 24H-22Q-33 23-32 15Q-31 6-21 6Z',dark)+
    c(-20,15,6,iron)+c(1,15,6,iron)+c(22,15,6,iron)+
    l('M-22 5H25',gold,3.3)+l('M15-8H22',gold,4);
  const armor_plate=at(64,46,collector)+at(238,42,scavenger)+
    l('M153 43H210',red,2)+incoming(157,43)+
    at(141,43,impact,'scale(.65 .85)')+
    p('M100 18 111 14 128 23 128 58 110 69 100 63Z',deep,3)+
    p('M108 19 123 26V54L108 63Z',blue,2.1)+
    l('M109 23V50',ice,2.6)+l('M128 35 118 39 123 45 116 51',ink,2.8)+
    flash(star(161,23,.85)+star(136,70,.7));

  // Both projections use the same reach. Dashed rays on the wide diagram
  // show the stock sector. The timer belongs to slowed rounds, not the hero.
  const brake=at(54,44,atlas+
    p('M11 9 20 2 26 6V16L17 19Z',iron,2.3)+l('M25 5V15',blue,3.4));
  const cone=wide=>{
    const d=wide?'M80 44 102 8A85 37 0 0 1 102 80Z':'M80 44 135 16A85 37 0 0 1 135 72Z';
    return p(d,'#ffa72028',0)+l(d,sun,2.4)+
      l('M91 33Q108 44 91 55M101 27Q128 44 101 61',gold,3.4);
  };
  const slowed=(x,y)=>at(x,y,
    c(0,0,10,'#ffc24038',0)+c(0,0,6.6,red,2.2)+c(-1,-1,3,hot,0)+
    l('M9-8Q3-15-6-10M-8 9Q0 15 7 11',sun,2.4));
  const atlas_wide=cone(true)+
    '<g stroke-dasharray="3 5">'+l('M135 16 80 44 135 72','#ccb191',1.8)+'</g>'+
    brake+slowed(120,20)+slowed(142,44)+slowed(120,67)+
    incoming(188,18,-7)+incoming(202,44)+incoming(188,67,7)+
    flash(star(150,13,.63)+star(150,73,.56));
  const timer=p('M-5-29H5V-20H-5Z',iron)+l('M-7-29H7',sun,4)+
    c(0,0,22,iron,3)+c(0,0,17,dark,2.5)+
    p('M0 0V-16A16 16 0 0 1 16 0Z',gold,0)+
    l('M0-13V0L-9 6',paper,3.2)+c(0,0,3,sun,1.4);
  const atlas_long=cone(false)+brake+slowed(135,44)+
    l('M152 39H181M154 45H174M152 51H164',hot,2.6)+
    at(212,45,timer)+flash(star(235,23,.81));

  const dash=(x,y,length,angle)=>at(x,y,
    p(`M0 0 ${length}-10V10Z`,'#56e7eb42',0)+
    l(`M0 0H${length-19}M${length*.24}-7H${length-26}M${length*.55} 8H${length-17}`,blue,2.4)+
    at(length-16,0,l('M-3-7 4 0-3 7M7-7 14 0 7 7',ice,3.4)),'rotate('+angle+')');
  const vector_double='<g opacity=".43">'+at(35,58,vector)+'</g>'+
    dash(58,54,60,-15)+'<g opacity=".83">'+at(137,32,vector)+'</g>'+
    dash(160,39,60,15)+at(239,58,vector)+flash(star(105,23,.75)+star(213,28,.76));
  const vector_long='<g opacity=".43">'+at(32,43,vector)+'</g>'+
    dash(56,43,165,0)+l('M95 27H185M121 60H205',deep,2.4)+
    at(245,43,vector,'skewX(-11)')+flash(star(72,29,.72)+star(213,19,.89)+star(193,62,.6));

  return new Map(Object.entries({
    piercer,splitter,radiator,armor_plate,atlas_wide,atlas_long,vector_double,vector_long
  }).map(([id,drawing])=>[id,`<svg xmlns="http://www.w3.org/2000/svg" class="module-diagram" viewBox="0 0 280 84" aria-hidden="true" focusable="false" stroke="${ink}" stroke-linecap="round" stroke-linejoin="round">${drawing}</svg>`]));
})();

export function moduleDiagram(id){
  return MODULE_DIAGRAMS.get(id)??'';
}
