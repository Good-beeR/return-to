// The planet is drawn once, behind the actual expedition graph. All marks use
// map coordinates and a local sequence, independent of the run's random seed.
export function mapTerrain(){
  let seed=9321;
  const roll=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  const scatter=(n,draw)=>Array.from({length:n},draw).join('');
  const shelf=(d,face,top,edge,drop)=>`
    <path d="${d}" fill="#24192c" transform="translate(0 ${drop+8})" opacity=".52"/>
    <path d="${d}" fill="${face}" stroke="#271e32" stroke-width="4" transform="translate(0 ${drop})"/>
    <path d="${d}" fill="${top}" stroke="#302336" stroke-width="4"/>
    <path d="${d}" fill="none" stroke="${edge}" stroke-width="3" transform="translate(0 -3)"/>`;
  const rock=(x,y,k)=>`<g transform="translate(${x} ${y}) scale(${k})" stroke-width="1.8" stroke-linejoin="round" stroke="#38293d">
    <path fill="#39273e" stroke="none" opacity=".65" d="m-12 1 4-6L18-1 23 5 5 9-10 6Z"/>
    <path fill="#594051" d="m-11 0 4-9 10-1 8 6 1 7-12 4-11-3Z"/><path fill="#95645e" d="m-11 0 4-9 10-1 7 6-10 4Z"/>
    <path d="M-8-7 3-9" stroke="#c38b72"/><path d="M0 0v5"/></g>`;
  const pipe=(d,joints)=>`<g fill="none" stroke-linejoin="round">
    <path d="${d}" stroke="#271d30" stroke-width="15"/>
    <path d="${d}" stroke="#614755" stroke-width="10"/>
    <path d="${d}" stroke="#9e776b" stroke-width="2.4" transform="translate(0 -3)"/>
    <path d="${joints}" stroke="#271d30" stroke-width="9"/>
    <path d="${joints}" stroke="#846064" stroke-width="5"/>
  </g>`;
  const basin=(x,y,k)=>`<g transform="translate(${x} ${y}) scale(${k})">
    <path fill="#423043" stroke="#563b4e" stroke-width="7" d="M-52 -3-34-18 2-23 42-16 51-6 44 12 23 19-16 22-48 12Z"/>
    <path fill="#36283f" d="M-48 1-30-13 9-18 40-12 48 0 29-5-7-8-30-5Z"/>
    <path d="M-54-4-36-20 1-25M20 20 44 12" stroke="#a36c67" stroke-width="2.5" fill="none"/>
    ${rock(-41,13,.75)}${rock(26,21,.58)}</g>`;
  const tower=(x,y,s)=>`<g transform="translate(${x} ${y}) scale(${s})" fill="none" stroke="#261e31" stroke-linejoin="round">
    <path d="M-8-1 6-4 38 3 62 13 40 14Z" fill="#39283c" stroke="none"/>
    <path stroke-width="4" d="M-10 0-5-68 5-68 10 0M-13 0h8M5 0h9M-21-60h42M-16-45h32"/>
    <path stroke-width="2" d="M-8-1 7-25-6-44 4-62M9-1-8-25 7-44-4-62M-19-60-6-50M18-60 6-50"/>
    <path stroke="#b48178" stroke-width="2" d="M-12-5-7-62M-21-62H8"/>
    <circle cy="-72" r="3.5" fill="#ffb663" stroke-width="1.5"/></g>`;
  return `<svg viewBox="0 0 1000 520" class="navigator-terrain" preserveAspectRatio="none" aria-hidden="true" fill="none" stroke-linejoin="round">
    <path fill="#604354" d="M0 0H1000V520H0Z"/>
    <path fill="#674858" d="M0 127Q102 193 141 153L287 67 409 92 511 29 822 0 1000 147V383L870 329 605 419 454 404 390 433 92 346 0 394Z"/>
    <path fill="#79545c" opacity=".61" d="M-5 177 82 206 174 180 242 123Q364 84 411 132L497 97 686 102 781 146 955 100 862 169 750 197 676 164 515 174 444 162 300 189 219 218 143 308 0 319Z"/>
    <path fill="#76505a" opacity=".75" d="M134 333 250 246 397 217 541 250 637 209 746 229 898 203 1000 238V301L955 274 854 279 699 346 571 374 469 330 288 385 206 382Z"/>
    <path fill="#51374d" d="M0 412 117 371 198 411 271 427 502 395 624 406 728 341 813 365 1000 299V520H0Z"/>
    <g stroke="#c09283" stroke-width="1.7" opacity=".27">
      <path d="M-15 145Q92 192 155 140T266 79Q315 63 355 78T484 34 636 17L690-7M-10 137Q97 178 143 137T254 74Q310 52 351 67T468 25 631 7"/>
      <path d="M594-8Q602 60 678 93T835 77 1003 143M624-8Q625 60 693 88T844 65 1003 117"/>
      <path d="M1 435Q91 366 164 410T418 434 746 366Q831 410 1000 333M0 454Q88 384 154 422T428 447 750 380Q826 422 1000 348"/>
      <path d="M153 353Q214 251 362 250T511 267 721 237M159 364Q225 259 363 259T513 276 721 245"/>
      <path d="M838 520Q804 430 876 411T1020 394M810 519Q792 419 868 403T1020 383"/>
    </g>
    ${scatter(380,()=>{const x=Math.round(roll()*1000),y=Math.round(roll()*520);return `<path stroke="${roll()<.43?'#ecaa80':'#302036'}" opacity=".${1+Math.floor(roll()*3)}" stroke-width="${roll()<.22?2.5:1.4}" d="M${x} ${y}l${2+Math.floor(roll()*10)} -1"/>`;})}
    ${basin(143,123,.69)}${basin(378,327,.43)}${basin(635,183,.55)}${basin(817,382,1.22)}
    ${shelf('M-28-30H315L276 15 212 29 179 59 109 52 76 86 13 90-18 129Z','#4a3041','#89595d','#ac7366',22)}
    ${shelf('M-20-20H195L156 9 99 10 47 43-14 40Z','#422b42','#a16761','#c68770',14)}
    ${shelf('M617-22H1032V120L965 91 919 89 853 49 767 68 715 29 686 39Z','#442e42','#825863','#b8796c',22)}
    ${shelf('M824-20H1020V64L960 45 909 43 893 21Z','#533646','#a66c63','#c58267',14)}
    <path stroke="#352339" stroke-width="3" d="m73 86 1 21M109 51v24l13-10M180 58l-6 21M218 29l-1 11M764 68v21m6-20v9m78-29v20m114 22v18m-44-20v18"/>
    <path fill="#523446" stroke="#312235" stroke-width="2" d="m321 528 108-48 105 3 58-44 73 4 34-32 78 46 99-26 90 12 59-48v135Z"/>
    ${shelf('M342 537 427 476 498 474 547 449 584 471 647 448 673 456 723 430 796 449 768 478 710 492 653 503 631 546Z','#241e30','#805459','#b27969',22)}
    ${shelf('M548 536 613 481 635 486 687 461 746 477 794 443 862 466 945 407 1022 401V533Z','#37243b','#694452','#a2726a',22)}
    ${shelf('M806 550 892 472 975 457 1028 441V544Z','#302139','#91585b','#b17d69',16)}
    ${shelf('M-28 432 35 405 78 431 130 424 190 459 256 470 293 543H-20Z','#39243d','#895258','#c17b62',15)}
    <path stroke="#372339" stroke-width="4" d="M401 515 439 499 448 509 457 492M602 494 596 520M809 451l-13 19 11 10-25 15m149-69-8 28 12 8"/>
    ${pipe('M-6 383 61 390 92 416 165 422 236 477 306 488 361 530','M31 379l-2 17m65 11-2 17m49-15-2 20m90 32-12 15m69 0-2 18')}
    ${pipe('M728 -8 770 30 845 32 918 70 994 73 1011 83','M765 18l-7 13m68-8v18m67 7-8 17m64-3v18')}
    <g stroke="#342437" stroke-width="2"><path d="M-10 58Q23 93 86 65T224-10M-14 53Q25 86 86 59T210-16M658 433Q744 484 795 422T937 320 1009 333M658 438Q743 498 795 427T936 325 1009 341"/></g>
    ${tower(88,119,.85)}${tower(657,474,.63)}${tower(795,482,.95)}${tower(937,362,.74)}
    ${scatter(78,()=>rock(Math.floor(roll()*1000),Math.floor(roll()*520),(.21+roll()*.52).toFixed(2)))}
    ${[[28,139],[41,145],[152,415],[311,26],[395,466],[567,499],[855,53],[887,440],[965,147],[968,382],[340,250],[623,370]].map(([x,y])=>rock(x,y,1.2)+rock(x+18,y+6,.68)).join('')}
  </svg>`;
}
