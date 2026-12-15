import { ART_PALETTE } from './render/palette.js';

// Each silhouette is drawn on the same 160 × 120 sheet. The contact patch is
// centred on (80, 88), regardless of the height of the building or its props.
// No document IDs, so several copies can share a page (lobby, map, details).
const MAP_LANDMARK_SCENES=(()=>{
  const paint=name=>'#'+ART_PALETTE[name].toString(16).padStart(6,'0');
  const ink=paint('ink'),paper=paint('cream'),sun=paint('gold'),honey=paint('amber');
  const carbon=paint('panel'),iron=paint('iron'),steel=paint('steel'),slate=paint('steelDk');
  const sand='#d3b59b',clay='#a0746c',oak='#7e4c47',rust='#c8653f',orange='#f48640';
  const red='#e34c3c',wine='#893643',pool='#28536a',aqua='#56dae3',ice='#ddffef',mint='#99e7af';
  const shape=(d,fill,width=2.7)=>`<path d="${d}" fill="${fill}" stroke-width="${width}"/>`;
  const facet=(d,color)=>shape(d,color,0);
  const line=(d,width=1.8,color=ink)=>`<path d="${d}" fill="none" stroke="${color}" stroke-width="${width}"/>`;
  const oval=(cx,cy,rx,ry,fill,width=2.3)=>`<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${fill}" stroke-width="${width}"/>`;
  const dot=(x,y,r,fill)=>oval(x,y,r,r,fill,0);
  const place=(transform,art)=>`<g transform="${transform}">${art}</g>`;
  const animate=(kind,art)=>`<g class="landmark-${kind}">${art}</g>`;
  const pulse=art=>animate('pulse',art);
  const glint=(x,y,r=1)=>place(`translate(${x} ${y}) scale(${r})`,
    facet('M0-9 2-2 8 0 2 2 0 9-2 2-8 0-2-2Z',paper));
  const lamp=(x,y)=>oval(x,y,4.2,4.2,red)+pulse(dot(x-1,y-1,2.4,sun));
  const pipe=(d,w=7,fill=steel)=>line(d,w+4.4)+line(d,w,fill);
  const stone=(x,y,scale=1)=>place(`translate(${x} ${y}) scale(${scale})`,
    shape('M-8 1-4-5 3-6 8 0 5 4-5 3Z',iron,2)+facet('M-6 0-3-4 3-5 1-1Z',clay));
  const smoke=(x,y,scale=1)=>place(`translate(${x} ${y}) scale(${scale})`,animate('smoke',
    shape('M-4 1Q-9-1-8-6C-16-5-20-10-19-15Q-29-14-31-22C-32-31-20-32-17-26Q-11-30-7-23C2-23 6-16 2-11Q9-6 4 1Z','#86768d',2.1)+
    facet('M-29-22Q-27-33-18-24Q-12-27-9-22Q-16-23-18-20Q-21-26-29-22','#c2abb0')+
    facet('M-14-13Q-7-15-9-19Q3-19-1-10L4-6Q6-2 2 1H-3Q-4-4-2-6Q-10-6-14-13','#625675')));

  // Broken rims and scattered stone unify the two wrecks, but leave the
  // foreground open so their leading edges can bury the bottom of the prop.
  const crater=shape('M11 86 30 77 30 70 58 67 72 61 113 68 123 75 147 80 136 89 144 95 109 98 97 108 66 103 45 108 37 99 14 98 24 92Z',oak)+
    facet('M16 86 34 78 34 72 58 69 67 66 70 74 40 85 29 85 26 89ZM99 70 118 75 122 80 104 82Z',clay)+
    shape('M28 89 51 77 80 73 111 76 129 87 108 94 76 99 50 95Z',carbon,2)+
    line('M32 89 57 81 102 81 123 87',3,ink);

  const crash=crater+
    stone(12,75,.62)+stone(136,103,.73)+stone(55,111,.5)+
    shape('M92 78 109 51 139 45 131 68 116 71 108 84Z',rust)+
    facet('M110 53 136 47 128 55 105 60Z',orange)+
    line('M117 66 127 63 130 57M118 52 114 60')+
    line('M127 72 Q136 72 135 81T145 88',3.5)+
    smoke(53,50,1.22)+
    place('rotate(28 78 62)',
      line('M89 28 90 8',3)+lamp(90,8)+
      shape('M54 77 45 86 44 66 54 57M102 57 114 69 111 85 102 78',clay)+
      shape('M50 75 54 38Q55 21 73 20L87 20Q104 21 105 40L108 77 99 93H57Z',orange,3.2)+
      facet('M87 22Q102 27 100 41L96 71 84 91H98L106 77 103 39Q102 24 87 22Z',rust)+
      shape('M53 40Q58 29 79 29T106 40L107 64Q78 54 51 66Z',paper,2.4)+
      facet('M96 34 104 40 106 62 93 58Z',sand)+
      shape('M59 47Q60 37 78 37T97 47Q96 56 85 55H68Q58 56 59 47Z',pool,3.2)+
      facet('M61 47Q61 38 79 39L68 53 64 53Z',aqua)+
      line('M65 44 70 42',2.3,ice)+line('M88 37 81 44 85 48 78 54M81 44 75 43')+
      line('M62 30Q65 26 74 25M58 70 70 68',3,paper)+
      line('M95 71 95 76M88 70 88 75M81 70 81 75',3.5)+
      shape('M51 79Q78 73 106 79L101 90 56 89Z',iron)+
      dot(55,56,1.5,ink)+dot(101,52,1.5,ink))+
    shape('M22 86 30 60 41 65 50 91 40 98Z',orange)+
    facet('M27 78 31 64 39 67 42 74Z',paper)+
    line('M35 86 44 93M136 74 143 71M16 105 27 103',2.4)+
    shape('M32 96 53 84 65 91 76 87 86 96 107 84 124 94 106 101 92 110 67 105 53 99Z',clay)+
    facet('M37 95 53 86 51 93 60 98ZM90 97 106 87 103 95Z',sand)+
    facet('M54 87 65 93 76 89 68 99ZM87 99 106 95 119 94 106 99 92 107Z',oak)+
    line('M72 99 82 101M25 51 18 42M18 57 10 54',2.4,sun)+stone(121,98,.78);

  // Heavy cast footings share one cut and a few exposed seams.
  const deck=shape('M13 78 82 61 146 77V90L90 111 14 94Z',iron)+
    facet('M90 95 144 79 144 89 90 109Z',carbon)+
    shape('M13 78 76 59 146 77 90 98Z',slate)+
    line('M19 79 87 95',2,steel)+
    line('M28 83V93M71 94V104M101 95V105M136 82V92')+
    line('M33 88 41 90M46 91 54 93',2.7,sun);
  const cell=(x,y,scale,color,light)=>place(`translate(${x} ${y}) scale(${scale})`,
    shape('M-21 0V50C-21 64 21 64 21 50V0Z',color,3.2)+
    facet('M9 4V42Q19 40 19 36V0Z',pool)+
    facet('M-18 2V40L-13 43V4Z',light)+
    shape('M-21 37Q0 47 21 37V51Q17 62 0 62Q-18 62-21 51Z',iron)+
    line('M-17 43-7 46M-17 49-7 52',2.1,steel)+
    shape('M-22-1V6C-22 19 22 19 22 6V-1Z',oak)+
    oval(0,-1,22,8,sun,2.8)+oval(0,-1,14,4,iron,1.6)+
    shape('M-7-1V-9Q0-13 7-9V-1Q0 3-7-1Z',steel,2)+line('M-4-8H3',2,paper)+
    shape('M-2 17 9 17 2 26 8 26-7 40-3 30-10 30Z',sun,2));
  const power_yard=deck+
    line('M37 55V35Q39 23 62 27L81 12 118 28Q128 32 131 52',4)+
    cell(83,19,.98,'#3b889b',ice)+
    shape('M91 46 122 36 137 42V78L111 86 91 83Z',rust)+
    facet('M122 38 133 42 110 50 99 45Z',honey)+
    line('M125 52V67M131 49V64',3)+
    cell(48,33,.98,'#3b889b',aqua)+
    pipe('M30 61C14 54 10 69 17 76L29 78',5,rust)+
    cell(94,35,1.1,aqua,ice)+
    shape('M114 75 128 70 135 73V87L116 94 111 92Z',steel)+
    shape('M115 80 135 73V87L115 94Z',carbon,2)+
    pulse(line('M120 83V87M125 81V85M130 79V83',3,aqua)+glint(119,20,.78))+
    line('M11 87 5 90M62 99 65 106M70 100 73 107',2.4,ink);

  const chimney=(x,y,s)=>place(`translate(${x} ${y}) scale(${s})`,
    smoke(0,-4,.71)+
    shape('M-8 0H8L12 57Q2 64-12 57Z',rust)+
    shape('M-9 12Q0 15 9 12L10 22Q0 25-10 22ZM-11 34Q0 38 11 34L12 44Q0 48-12 44Z',paper,1.6)+
    facet('M3 0H7L11 56 3 59Z','#39213466')+
    shape('M-11-3H11V4Q0 9-11 4Z',iron,2.5)+oval(0,-3,11,4,ink,2.2)+line('M-7-4 1-5',1.8,slate));
  const power_foundry=deck+chimney(51,30,.97)+chimney(83,43,.78)+
    shape('M23 58 57 65 64 88 57 96 23 87Z',rust)+
    shape('M23 58 36 54 65 61 57 67Z',orange,2.3)+
    pipe('M13 84V75Q13 68 22 70L47 76V91',6,steel)+
    line('M29 68 27 75M36 70 34 77',2.6)+
    shape('M113 61 115 45 127 42 129 54 140 57 136 84 119 91Z',clay)+
    line('M123 49 122 57M133 61 132 72',3)+lamp(120,39)+
    shape('M56 93V66L65 56 77 49 96 46 112 50 123 65V90L87 105Z',rust,3)+
    facet('M58 66 67 56 92 49 77 57 76 69Z',orange)+
    facet('M58 68 74 72 74 98 58 92Z',oak)+
    shape('M75 100V74L82 60 94 54 109 53 122 64V91L87 105Z',clay)+
    shape('M82 97V75Q85 63 99 60Q111 57 115 69V91Z',carbon)+
    facet('M84 94V85L90 88 94 78 98 84 105 73 108 79 113 71V89Z',red)+
    pulse(facet('M84 94 93 88 97 91 104 83 105 87 113 81V89Z',sun))+
    line('M91 68V94M103 62V92',3.9)+
    line('M63 75 69 77M63 81 69 83M63 87 69 89',2.5)+
    shape('M79 99 116 88 124 92 85 104Z',steel,2.3)+
    stone(137,95,.65)+stone(147,92,.42);

  // The workshop sign follows the roof, with a second, offset cut for its
  // thick bevel. It remains an open-ended spanner at the smallest scale.
  const spanner='M48 30 81 30Q92 17 106 26L94 31 94 40 106 46Q92 55 81 42H48Q42 51 31 45C21 40 26 24 37 24Q45 24 48 30Z';
  const service_depot=deck+
    shape('M104 79V37L118 33 126 36V78Z',slate)+
    pipe('M115 53V31L126 28',6,steel)+
    shape('M24 86V62Q27 34 57 29L73 31 108 41 130 72 76 101Z','#45868d',3.2)+
    facet('M27 57Q31 34 58 31L98 41 78 50 66 66Z','#74c1b6')+
    facet('M26 70 70 83 70 96 26 85Z',pool)+
    line('M32 65V79M42 67V83M52 70V86M33 53Q41 35 56 34M50 58Q59 42 74 40',2,pool)+
    shape('M67 99V74Q67 49 90 43Q119 34 128 57Q132 65 131 86L78 103Z',sand,3.2)+
    shape('M74 98V76Q75 55 93 50Q118 43 124 64V89Z',iron)+
    shape('M83 96V73L115 65V91Z',carbon)+
    line('M84 79 113 72M84 84 113 77',2.4,slate)+
    line('M80 79 78 98M119 69V88',3,honey)+
    shape('M82 97 117 86 136 92 99 106Z',steel,2.2)+
    line('M93 97 118 90M100 100 126 92',1.8,iron)+
    shape('M84 63 113 56V65L84 72Z',pool,2)+
    pulse(line('M88 66 108 61',3.8,mint))+
    place('rotate(-27 67 36)',
      place('translate(0 5)',shape(spanner,slate,3.1))+
      shape(spanner,paper,3.1)+oval(37,36,5,5,iron,2)+
      line('M52 37H79',3,sand)+line('M90 29 85 34',2,'#fff'))+
    shape('M12 73 26 69 44 73V91L29 96 12 91Z',sand)+
    shape('M12 73 29 77 44 73 26 69Z',paper,2)+
    facet('M30 78 42 75 43 90 30 94Z',clay)+
    line('M20 79V89M15 83 25 85',3.5,pool)+
    line('M139 60V80L143 83V93',3.3)+lamp(139,59)+
    stone(145,99,.58);

  const scrap_exchange=crater+
    shape('M11 75 20 57 36 65 48 74 41 94 15 89Z',rust)+
    oval(28,78,11,11,iron)+oval(28,78,5,5,ink)+
    shape('M82 86 96 70 110 86 126 75 147 84 135 97 107 102Z',iron)+
    shape('M100 101 109 86 119 93 122 86 136 90 130 103Z',rust)+
    line('M117 97 126 98M135 86 141 75',2.5)+
    shape('M37 74 44 70 84 78Q94 82 90 94L81 102 37 93Q29 88 37 74Z',carbon)+
    shape('M34 79 78 88Q88 91 80 102L38 94Q29 91 34 79Z',iron)+
    oval(43,87,5,5,steel)+oval(73,94,5,5,steel)+line('M52 89 64 92',3)+
    line('M46 47 45 21 115 13M44 21 64 43',2.6)+
    lamp(45,21)+
    shape('M41 58 102 11 117 10 126 17 121 26 107 26 61 66Z',honey,3.2)+
    line('M61 46 105 13 116 13',2.2,paper)+
    shape('M70 46 103 20 74 50Z',oak,2)+
    oval(116,18,4,4,iron,2.3)+
    shape('M29 70 31 45 45 36 69 40 81 60 81 83 65 88 27 79Z',honey,3)+
    shape('M31 45 51 49 69 40 45 36Z',sun,2.6)+
    facet('M33 48 50 51 58 83 29 78Z',rust)+
    shape('M58 52 68 47 76 63 62 68Z',pool)+
    facet('M60 53 67 49 64 65Z',aqua)+
    shape('M36 50 47 53 50 63 36 59Z',pool,2)+
    line('M36 68 51 72M36 73 51 77',2.5)+
    shape('M60 74 81 67V82L63 88Z',orange)+
    line('M68 73 65 81M76 71 72 80',3.2)+
    animate('sway',
      line('M117 22 107 52M117 22 127 52',2.5)+
      shape('M105 64 116 60 122 77 109 81Z',steel)+
      oval(124,68,8,8,iron)+oval(124,68,3,3,ink,1.3)+
      shape('M98 54Q100 44 117 44T136 54L135 62Q116 71 99 62Z',red,2.9)+
      shape('M98 54Q117 48 136 54L135 62Q116 70 99 62Z',slate,2.5)+
      line('M103 57 109 56M126 56 131 57',2.4,paper))+
    pulse(line('M95 48 90 45M94 61 88 64M142 49 148 45M142 59 150 61',2.8,sun))+
    stone(21,101,.66)+stone(98,106,.67);

  const nav_wreck=crater+
    shape('M15 76 17 53 38 59 46 83 31 90Z',slate)+
    shape('M19 58 33 63 36 77 21 73Z',pool,1.8)+
    line('M20 65 34 70M25 62 28 75',1.5,aqua)+
    pipe('M41 77Q35 53 20 48',5,iron)+
    shape('M58 82 81 74 109 79 120 90 94 104 56 93Z',iron)+
    shape('M64 85 74 59 88 44 101 54 99 84 84 92Z',slate)+
    line('M67 80 78 58',3,steel)+oval(84,71,12,12,iron)+oval(84,71,6,6,honey)+
    line('M96 69Q120 71 116 87T139 101',4)+
    place('rotate(-29 78 45)',
      shape('M32 43Q43 73 72 77H92L117 59 124 42Z',steel,3.2)+
      facet('M75 75 92 75 116 57 119 48 96 53Z',iron)+
      line('M55 56 69 74M83 61V75M108 53 94 71',2,slate)+
      shape('M31 43C31 23 98 16 119 34L106 39 115 43 108 49 123 49C110 72 32 70 31 43Z',paper,3.1)+
      shape('M39 43C40 29 88 24 106 34L97 40 104 44 98 51 109 52C91 64 39 59 39 43Z',slate,1.9)+
      facet('M42 45Q60 30 98 40L103 44 96 52 104 53Q60 65 42 45Z',steel)+
      line('M42 44 77 46 96 52M80 30 77 46 60 57',1.8,iron)+
      oval(76,45,10,5,iron)+
      line('M46 53 65 14 95 56M65 14 76 43',2.9)+
      shape('M57 16 55 6 67 3 73 11 69 17Z',honey)+
      pulse(line('M58 7 65 6',2.6,paper)))+
    shape('M125 14 135 23 121 30 126 22 117 20Z',paper,2.3)+
    line('M126 40 142 34M134 46 145 44',2.4,steel)+
    pulse(glint(141,16,.68)+glint(27,24,.87)+glint(18,34,.43))+
    shape('M40 89 58 82 81 93 62 103 39 97Z',slate)+
    shape('M42 89 58 82 81 93 62 98Z',steel,2)+
    line('M54 88 66 93M52 91 58 94',1.9,iron)+
    stone(89,101,.88)+stone(137,75,.73)+stone(125,94,.85);

  const launch=shape('M11 82 25 71 63 65 127 70 147 81V91L130 102 65 110 19 99 11 92Z',iron)+
    facet('M67 101 144 81V90L129 100 67 108Z',carbon)+
    shape('M11 82 25 71 63 65 127 70 147 81 128 93 65 102 20 91Z',slate)+
    oval(83,83,48,13,iron,2.4)+oval(84,84,38,10,carbon,2)+
    line('M31 91 64 98M112 92 126 90M135 86 141 82',2.2,sun)+
    line('M20 93V98M37 96V102M82 102V107M126 95V101')+
    pipe('M36 82V29H66M54 82V57H78',5,slate)+
    line('M36 39 54 55 36 68 54 82M36 55 54 68 36 82',3)+
    line('M39 26V15',3.2)+lamp(39,14)+
    shape('M29 24H62V32H29ZM30 50H67V58H30Z',rust,2.4)+
    line('M34 27H55M34 53H60',2.1,sun)+
    // Broad swept fins and circular glass echo the much smaller wreck.
    shape('M70 50Q47 67 51 92L68 78 80 77ZM104 49Q126 61 125 90L109 78 92 77Z',red,3)+
    facet('M108 56 120 82 108 76Z',wine)+
    shape('M76 69H99L104 86Q88 94 71 87Z',iron)+
    line('M81 79 79 86M90 80V87M98 79 99 85',2.4,steel)+
    shape('M66 68Q57 31 87 5Q115 27 107 68Q104 81 86 80Q68 79 66 68Z',paper,3.4)+
    facet('M90 12Q112 32 105 68Q104 76 90 78Q100 46 90 12Z',sand)+
    shape('M87 5Q99 14 105 30Q87 24 68 30Q74 15 87 5Z',red,2.8)+
    facet('M88 9Q97 16 102 28L94 26Z',wine)+
    line('M77 21 84 13',2.8,paper)+
    oval(83,43,13,13,iron,2.7)+oval(83,43,8,8,pool,2.1)+
    facet('M77 46Q74 37 84 36L87 38 80 48Z',aqua)+
    line('M79 41 82 39',2.7,ice)+
    shape('M65 59Q85 69 108 59L106 69Q85 78 68 69Z',red,2.5)+
    shape('M83 64Q88 61 91 67L90 91 85 96 81 90Z',orange)+
    line('M70 51 70 57M99 35 100 42',1.6,clay)+
    line('M19 84V75M140 85V76',3)+
    oval(19,74,3.7,3.7,aqua)+oval(140,75,3.7,3.7,aqua)+
    pulse(glint(122,18,.85)+glint(132,28,.46)+dot(19,73,2,ice)+dot(140,74,2,ice));

  const scenes=new Map();
  for(const [id,drawing] of Object.entries({crash,power_yard,power_foundry,service_depot,scrap_exchange,nav_wreck,launch})){
    scenes.set(id,`<svg viewBox="0 0 160 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true" focusable="false" stroke="${ink}" stroke-linejoin="round" stroke-linecap="round">`+
      '<ellipse cx="82" cy="93" rx="72" ry="17" fill="#17111f" opacity=".53" stroke="none"/>'+drawing+'</svg>');
  }
  return scenes;
})();

export function mapLandmark(id){
  return MAP_LANDMARK_SCENES.get(id)??'';
}
