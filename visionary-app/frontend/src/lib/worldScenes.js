import { TAU, mix, blue, teal, gold, red, copper, ink } from './lessonProjection.js';

const paper = '#f1eee3', moss = '#66a76a', timber = '#b97b52', sea = '#4c9cd5', violet = '#9270df', clay = '#e2ba7c';
const sides = [-1,1];

// All coordinates, including the inspection anchors, are in model space.
// A common ground plane helps show the scale of these tabletop scenes.
function base(s, x, y, z, width, depth, color = paper) {
  s.shadow([x,y-.22,z],width*.65,depth*.21);
  // A wide ground face must not cover the feet of residents in the back
  // row when the depth queue compares the centre of each surface.
  const above=s.project([x,y+1,z]).z>=s.project([x,y,z]).z;
  s.box([x,y-.11,z],[width,.22,depth],color,{radius:.09,bias:(above?-1:1)*depth*.61});
}

function tree(s,x,y,z,h) {
  s.rod([x,y,z],[x,y+h*.68,z],h*.066,timber);
  s.oval([x,y+h*.65,z],[h*.28,h*.37,h*.28],moss);
  s.oval([x+h*.18,y+h*.5,z+h*.05],[h*.17,h*.19,h*.17],'#a5bc58');
}

function building(s,x,y,z,w,h,roof) {
  const r=w*.5, d=w*.35, e=y+h;
  s.box([x,y+h/2,z],[w,h,w*.7],paper,{radius:.035});
  for(const side of sides) {
    const front=z+side*d;
    s.face([[x-r,e,front],[x,e+w*.29,front],[x+r,e,front]],paper,{edge:timber});
    const edge=x+side*(r+.07);
    s.face([[edge,e,z-d-.09],[edge,e,z+d+.09],[x,e+w*.3,z+d+.09],[x,e+w*.3,z-d-.09]],roof,{edge:ink});
    s.box([x+w*side*.32,y+h*.59,z+d+.016],[w*.16,w*.18,.035],sea);
  }
  s.box([x,y+h*.32,z+d+.025],[w*.24,h*.64,.048],timber,{bias:.16});
  s.ball([x+w*.061,y+h*.31,z+d+.06],w*.022,gold,1,.18);
}

function person(s,x,y,z,color,scale=1) {
  s.rod([x,y+scale*.12,z],[x,y+scale*.58,z],scale*.296,color,0,scale*.218);
  s.ball([x,y+scale*.9,z],scale*.235,'#dfac78');
}

function field(s,x,z) {
  s.box([x,-1.01,z],[1.86,.15,1.6],timber);
  for(let j=0;j<4;j++) for(let k=0;k<3;k++) {
    const a=x+(j-1.5)*.45,b=z+(k-1)*.48;
    s.rod([a,-.97,b],[a+.1,-.49,b],.024,moss);
    s.oval([a,-.68,b],[.078,.22,.066],moss,.01,.55);
    s.oval([a+.1,-.45,b],[.081,.18,.087],gold,.01,-.2);
  }
}

function tower(s,x,z) {
  for(let k=0;k<4;k++) {
    const y=-.86+k*.47;
    s.box([x,y,z],[1.6-k*.24,.43,1.08-k*.15],clay,{radius:.033});
    s.box([x,y+.26,z],[1.79-k*.24,.1,1.18-k*.15],copper);
  }
  s.box([x,-.66,z+.57],[.52,.82,.08],ink);
  s.oval([x,1.04,z],[.44,.24,.32],gold);
}

function move(s,a,b,t,hue) {
  s.arrow(a,b,hue,.041,.24);
  s.ball(mix(a,b,(.48+t*.36)%1),.116,hue,1,.42);
}

function focus(s,x,z,t) {
  const y=1.51+.08*Math.cos(3*t);
  s.arrow([x,y+.46,z],[x,y-.22,z],gold,.072);
}

// Three outings through the same valley. The chosen topic controls what
// changes, so increasing road access is distinct from changing land use.
function valley(s,i,t,kind) {
  base(s,0,-1.12,0,7.51,3.18,'#a8bf77');
  tree(s,-3.15,-1.1,-.97,1.35);
  tree(s,3.28,-1.1,1.04,1.04);
  const city=kind==='capitalcity',region=kind==='regions',travel=kind==='journeys';
  if(city) {
    s.oval([-2.41,-1,.32],[1.19,.19,1.09],sea);
    for(let k=0;k<5;k++) s.oval([-3.08+k*.47,-.84,-.93],[.47,.68-k*.06,.45],'#978c7f');
    field(s,-.01,-.18);
    tower(s,2.46,-.37);
    s.mark('Water tank',[-2.38,-.91,.43]);
    s.mark('Fields',[0,-.64,.12]);
    s.mark('Royal centre',[2.46,.45,-.17]);
    if(i>0) move(s,[-1.84,-.78,1.06],[.02,-.78,1.06],t,blue);
    if(i>1) move(s,[.03,-.78,1.06],[2.51,-.78,1.06],t,blue);
    focus(s,(i-1)*2.42,0,t);
    return;
  }
  field(s,-2.23,.35);
  s.mark('Fields',[-2.25,-.56,.34]);
  const water=kind==='landscape';
  if(water) {
    s.box([0,-1.04,0],[.92,.16,3.22],sea);
    s.mark('River',[0,-.96,1.18]);
  }
  const historic=kind==='kingdoms'||kind==='agrarian';
  if(kind==='agrarian') tower(s,2.38,-.37);
  else if(kind==='kingdoms') {
    building(s,2.86,-1.07,-.13,1.12,1.03,copper);
    building(s,1.59,-1.07,-.42,1.17,1.43,timber);
    s.oval([2.3,-.71,.76],[.25,.33,.23],copper);
    s.ring(.16,[2.3,-.43,.76],timber,.053);
  }
  else if(!water || i>0) {
    building(s,2.39,-1.07,-.16,1.48,1.35,copper);
    if(region || travel) {
      for(let k=0;k<5;k++) s.box([1.74+k*.329,.07,.7],[.33,.17,.96],k%2?paper:red);
      for(const side of sides) s.rod([2.4+side*.72,-1.08,1.08],[2.4+side*.72,.09,1.08],.038,timber);
    }
  } else tree(s,2.38,-1.12,-.41,1.63);
  if(kind==='kingdoms') s.mark('Craft workshop',[1.59,.35,-.42]);
  else if(!water || i>0) s.mark(historic?'Royal centre':region||travel?'Market stall':'Dwelling',[2.4,.05,0]);
  if(water) {
    if(i===2) {
      for(let j=-5;j<=5;j++) s.box([j*.205,-.78,.26],[.19,.13,.85],timber);
      move(s,[-1.37,-.41,.19],[1.37,-.41,.19],t,gold);
    }
  } else {
    const road=!region || i>0;
    if(road) s.box([.26,-1.054,.64],[3.04,.11,1.04],'#c7b7a0');
    if(travel) {
      person(s,[-.89,.91,.03][i],-.94,.64,blue);
      if(i===2) book(s,0,.49,.71);
    } else if(historic) {
      for(let k=0;k<(i===0?1:3);k++) {
        const x=i===2&&k===2 ? 1.32 : k*.47-.81;
        s.oval([x,-.74,.73],[.201,.274,.2],clay);
        s.ring(.102,[x,-.54,.73],timber);
        if(k===2) s.mark(kind==='kingdoms'?'Surplus':'Assessed produce',[x,-.74,.78]);
      }
      if(i===2) move(s,[-.59,-.13,.63],[1.44,-.13,.63],t,copper);
      if(i===1 && kind==='agrarian') book(s,.03,.05,.61);
    } else if(road) move(s,[-1.29,-.71,.67],[1.54,-.71,.67],t,copper);
  }
  focus(s,water||travel?[-2.22,2.39,0][i]:(i-1)*2.23,.02,t);
}

function settlement(s,i,t) {
  base(s,0,-1.1,0,7.5,3.44,moss);
  const sites=[
    [[-3,-.58],[-1.8,1],[0,-.87],[1.55,.6],[3.05,-.57]],
    [[-1.12,-.48],[0,-.48],[1.12,-.48],[-.56,.53],[.56,.53]],
    [[-2.54,-.51],[-1.27,-.51],[0,-.51],[1.27,-.51],[2.54,-.51]],
  ][i];
  if(i===2) {
    s.box([0,-1.038,.72],[7.52,.12,.83],'#9ba2a8');
    move(s,[-3.24,-.93,.72],[3.24,-.93,.72],t,gold);
    s.mark('Road',[1.37,-.95,.72]);
  } else {
    tree(s,2.92,-1.1,.89,1.04);
    tree(s,-2.76,-1.1,.64,1.4);
  }
  for(const [x,z] of sites) building(s,x,-1.09,z,.96,.91,copper);
  for(const [k,label] of [[0,'First house'],[4,'Fifth house']]) {
    const [x,z]=sites[k];
    s.mark(label,[x,.04,z]);
  }
}

function residents(s,i,t,kind) {
  const density=kind==='density',area=density&&i===1?1:2;
  const count=density?[4,4,8][i]:[6,8,8][i];
  for(let k=0;k<area;k++) {
    const x=area===1?0:(k-.5)*3.18;
    base(s,x,-1.03,0,3.09,2.84,k?'#a6c8bb':'#b6cbd7');
    s.label([x,-1.21,1.77],'1 km²',.23);
  }
  const per=count/area;
  for(let k=0;k<count;k++) {
    const neighbours=per===2?[-.76,.76]:per===3?[-.97,0,.97]:[-1.13,-.37,.37,1.13];
    const x=(area===1?0:(Math.floor(k/per)-.5)*3.18)+neighbours[k%per];
    const z=per===2?0:(k%per%2-.5)*1.48;
    const group=!density && i===2 && k>=5;
    person(s,x,-.94+.033*Math.cos(t*2+k),z,group?copper:blue,1.04);
    if(k===0) s.mark(density?'Resident':i<2?'Residents':'Group A',[x,.08,z]);
    if(k===7 && group) s.mark('Group B',[x,.08,z]);
  }
  s.mark('Land area',[-.24,-.96,1.36]);
  s.label([0,1.44,0],density?count+' ÷ '+area+' = '+count/area:i===2?'5 + 3 = 8':String(count),.46);
}

function wellbeing(s,i,t) {
  for(const [k,label] of ['Education','Health','Income'].entries()) {
    const x=(k-1)*2.46,y=k===i?-.84:-1.26;
    base(s,x,y,0,2.14,1.95,k===i?'#a3cdea':paper);
    building(s,x,y,0,1.54,1.26,[blue,teal,copper][k]);
    if(k===0) book(s,x,y+1,.81);
    if(k===1) {
      for(const d of [[.51,.14,.05],[.14,.51,.05]]) s.box([x,y+1.26,.64],d,teal);
    }
    if(k===2) for(let j=0;j<4;j++) s.oval([x+.38,y+.064+j*.13,.78],[.3,.078,.23],gold);
    s.mark(label,[x,y+1,.58]);
  }
  focus(s,(i-1)*2.46,0,t);
}

function harvest(s,i,t) {
  base(s,0,-1.1,0,7.4,2.8,'#bfd8a1');
  field(s,-2.46,0);
  for(const z of [-.61,.22,.8]) tree(s,.42*z,-1.1,z,1.62-z*.32);
  s.oval([2.45,-.98,0],[1.18,.26,1.21],sea);
  const fish=[2.31+.31*Math.sin(t*2),-.69,.18];
  s.oval(fish,[.41,.19,.16],gold);
  s.face([[fish[0]-.31,-.68,.18],[fish[0]-.65,-.43,.18],[fish[0]-.65,-.91,.18]],copper);
  s.mark('Crops',[-2.51,-.59,.15]);
  s.mark('Forest',[.17,.28,.21]);
  s.mark('Fish',fish);
  focus(s,(i-1)*2.44,0,t);
}

function book(s,x,y,z) {
  for(const d of sides) {
    const p=[x,y,z],q=[x+.65*d,y+.16,z];
    s.face([p,q,[q[0],q[1]+.72,z],[x,y+.72,z]],paper,{edge:timber,bias:.15});
    for(let k=0;k<4;k++) s.line([[x+.09*d,y+.18+k*.13,z+.04],[x+.55*d,y+.3+k*.13,z+.04]],ink,.018,{bias:.17});
  }
}

function cargo(s,i,t,kind) {
  const trade=kind==='trade';
  base(s,0,-1.12,0,7.68,2.73,trade?sea:'#a7bbbd');
  for(const d of sides) {
    const x=d*3.03;
    s.box([x,-.93,0],[1.64,.37,2.72],clay);
    building(s,x,-.73,-.14,1.31,1.24,d<0?teal:copper);
    s.mark(trade?(d<0?'Port A':'Port B'):(d<0?'Supplier':'Customer'),[x,.41,-.03]);
  }
  const x=(i-1)*1.13+.21*Math.sin(t*1.3);
  if(trade) {
    const y=.059*Math.cos(t*2);
    s.box([x,-.65+y,.05],[2,.72,1.02],ink,{trim:copper,radius:.14});
    for(const d of sides) {
      s.face([[x+d,-.96+y,.56],[x+d,-.29+y,.56],[x+d*1.32,-.29+y,.56]],ink);
      for(let j=0;j<4;j++) {
        const anchor=d*(.38+j*1.02)+.064*Math.cos(2*t+j);
        s.line([[anchor-.21,-1.04,1.08],[anchor+.21,-1.04,1.08]],paper,.04);
      }
    }
    for(let k=0;k<3;k++) {
      const cx=x+(k-1)*.58;
      s.box([cx,-.05+y,0],[.56,.48,.84],[red,gold,teal][k]);
      for(let j=-1;j<=1;j++) s.rod([cx+j*.13,-.23+y,.43],[cx+j*.13,.13+y,.43],.019,paper);
    }
    s.mark('Cargo',[x,-.02+y,.47]);
  } else {
    s.box([x,-.51,0],[1.77,.33,1.02],ink,{radius:.05});
    s.box([x+.54,-.14,0],[.61,.71,.97],teal,{radius:.12});
    s.box([x-.31,.02,0],[1.01,.89,.94],clay);
    for(const d of sides) for(const z of sides) {
      s.rod([x+d*.52,-.79,z*.47],[x+d*.52,-.79,z*.61],.255,ink);
      s.ball([x+d*.52,-.79,z*.63],.11,paper);
    }
    if(kind==='services' && i===2) for(let k=0;k<4;k++) {
      s.box([k*.39-.91,.43+k*.13,0],[.31,.28+k*.26,.27],blue);
    }
    s.mark('Carrier',[x,-.15,.51]);
  }
  // The customer sends the order and payment back to the supplier.
  const reverse=(kind==='transport' && i===1) || (kind==='services' && i===0);
  const dir=reverse?-1:1;
  move(s,[-2.1*dir,1.59,0],[2.1*dir,1.59,0],t,dir===1?blue:gold);
  if(kind==='transport' && i===2) move(s,[2.1,1.07,0],[-2.1,1.07,0],t,teal);
  if(i!==1) focus(s,(i-1)*2.98,0,t);
}

function strata(s,i,t) {
  const soil=['#ae7458','#d59a66','#dbbc86'];
  for(let j=0;j<3;j++) s.box([0,-1.65+j*.29,0],[6.03,.28,2.48],soil[j],{radius:.04});
  s.shadow([0,-1.87,0],3.87,.61);
  if(i===0) {
    for(let row=0;row<4;row++) for(let k=0;k<(row%2?4:5);k++)
      s.box([(k-(row%2?1.5:2))*.98,-.74+row*.48,0],[.95,.462,1.03],(k+row)%3?copper:timber,{radius:.043});
    s.mark('Fired brick',[-.49,.71,.5]);
    s.mark('Joint',[.48,.22,.52]);
  } else if(i===1) {
    const bead=u=>[2.23*Math.cos(u*TAU),.21+.86*Math.sin(u*TAU),.59*Math.cos(u*TAU)];
    const hues=[gold,teal,'#b84736',paper];
    for(let k=0;k<24;k++) s.ball(bead(k/24),.235,hues[k%4]);
    s.mark('Bead',bead(.25));
    s.mark('String',bead(.6875));
    for(let k=0;k<24;k++) s.line([bead(k/24),bead((k+1)/24)],timber,.048,{bias:-.15});
  } else {
    for(const d of sides) {
      const a=[-1.85,-d*.69,.26*d],b=[1.85,d*.69,.26*d];
      s.rod(a,b,.196,paper);
      for(const p of [a,b]) for(const q of sides) s.ball([p[0],p[1]+q*.14,p[2]],.214,paper);
      s.mark(d<0?'First bone':'Second bone',a);
    }
  }
  focus(s,0,0,t);
}

function roles(s,i,t) {
  const elders=[[-1.1,1.08,-.4],[1.1,1.08,-.4]];
  const children=[[-2.26,-1.11,.55],[0,-1.11,.55],[2.26,-1.11,.55]];
  const joint=[0,.65,0];
  for(const p of [...elders,...children]) {
    const high=i===0?elders.includes(p):p===children[i-1];
    person(s,p[0],p[1]-.38,p[2],high?gold:blue);
    s.line([p,joint],high?gold:s.guide,.048);
    s.shadow([p[0],p[1]-.59,p[2]],.79,.18);
  }
  if(i>0) move(s,elders[0],children[i-1],t,gold);
  s.mark('Older generation',elders[1]);
  s.mark('Younger generation',children[2]);
}

function stupa(s,i,t) {
  base(s,0,-1.25,0,6.34,4.26,clay);
  for(let j=0;j<28;j++) {
    const a=j*TAU/28, b=(j+1)*TAU/28;
    const point=(q,h)=>[Math.cos(q)*Math.cos(h)*1.58,1.47*Math.sin(h)-.79,Math.sin(q)*Math.cos(h)*1.58];
    const edge=(q,y)=>[Math.cos(q)*1.71,y,Math.sin(q)*1.71];
    s.face([edge(a,-1.22),edge(b,-1.22),edge(b,-.78),edge(a,-.78)],timber);
    for(let k=0;k<6;k++) {
      const r=k*TAU/24, h=(k+1)*TAU/24;
      s.face([point(a,r),point(b,r),point(b,h),point(a,h)],i===0?gold:clay,{edge:i===0?'#da9938':'#c89d69'});
    }
  }
  s.box([0,.79,0],[.74,.26,.74],copper);
  s.rod([0,.84,0],[0,1.94,0],.046,timber);
  for(let j=0;j<3;j++) s.oval([0,1.11+j*.29,0],[.49-j*.102,.06,.49-j*.102],gold);
  for(const d of sides) s.box([2.08+d*.63,-.29,.65],[.21,1.87,.19],i===1?gold:timber);
  for(let j=0;j<3;j++) s.box([2.08,.67+j*.24,.65],[2.15,.16,.21],i===1?gold:timber);
  s.ring(2.08,[0,-1.15,0],i===2?gold:paper,.111);
  const a=t*.88;
  if(i===2) person(s,2.08*Math.cos(a),-1.06,2.08*Math.sin(a),teal,.74);
  s.mark('Dome',[0,.29,.99]);
  s.mark('Gateway',[2.08,.92,.65]);
  s.mark('Circular path',[-1.37,-1.09,1.56]);
}

function traditions(s,i,t) {
  base(s,0,-1.07,0,6.05,2.41,clay);
  book(s,0,.22,-.18);
  person(s,-1.97,-.97,.01,teal,1.35);
  for(let k=0;k<=i;k++) person(s,1.23+k*.68,-.93,.5-.37*k,violet,.97);
  move(s,[-1.28,-.34,.31],[.96,-.34,.31],t,blue);
  if(i===2) move(s,[1.76,1.16,0],[-1.57,1.16,0],t,gold);
  s.mark('Speaker',[-1.97,.12,.01]);
  s.mark('Listeners',[1.23,-.27,.58]);
  s.mark('Verse',[0,.78,-.18]);
}

function centuries(s,i,t) {
  for(let k=0;k<3;k++) {
    const x=(k-1)*2.49;
    const left=1301+k*100;
    const y=k===i?.29:-.56;
    base(s,x,-1.37,0,2.33,1.28);
    for(let j=0;j<10;j++) {
      const a=x+(j-4.5)*.218;
      s.box([a,(y-1.31)/2,0],[.196,y+1.31,.87],i===k?blue:'#90aab5',{radius:.028});
    }
    s.label([x,y+.38,0],left+'–'+(left+99),.267);
    if(i===k) {
      focus(s,x,0,t);
      s.mark('First decade',[x-.97,y,.31]);
      s.mark('Last decade',[x+.97,y,.31]);
    }
  }
}

function crate(s,x,y,z,color=clay,d=.64) {
  s.box([x,y,z],[d,d,d],color,{radius:.043});
  s.box([x,y,z],[d*.16,d+.02,d+.024],paper);
  s.box([x,y+d*.5,z],[d+.017,d*.03,d*.17],paper);
}

// A workshop changes from inputs to final goods. The grain, mill and
// finished parcels stay side by side for comparisons between steps.
function workshop(s,i,t,kind) {
  base(s,0,-1.17,0,7.83,2.86);
  field(s,-2.61,.06);
  building(s,-.11,-1.14,-.52,1.94,1.61,'#8b8d97');
  for(const d of sides) {
    s.box([d*.56,.78,-.84],[.32,1.31,.36],copper);
    s.box([d*.56,1.41,-.84],[.42,.15,.45],ink);
  }
  s.box([1.29,-.8,.59],[3.66,.14,.87],ink,{radius:.04});
  for(let k=0;k<8;k++) {
    const x=-.27+k*.45;
    s.rod([x,-.66,.21],[x,-.66,1.02],.093,'steel');
  }
  const active=kind==='factory'||i===2;
  const count=kind==='factory'?i+1:i===2?3:1;
  for(let k=0;k<count;k++) {
    const x=.51+k*.82+(active?.26*Math.sin(2*t):0);
    crate(s,x,-.26,.61,teal,.59);
    if(k===0) s.mark('Finished goods',[x,-.26,.93]);
  }
  if(kind!=='factory'&&i>0) {
    person(s,-1.27,-1.08,.91,blue);
    person(s,3.37,-1.08,.15,copper);
  }
  if(kind==='managing') s.label([2.47,.91,.63],count+' / 3',.42);
  s.mark('Raw material',[-2.63,-.51,.62]);
  s.mark('Mill',[-.03,.37,-.32]);
  focus(s,kind==='managing'?[2.51,-1.24,1.36][i]:(i-1)*2.57,0,t);
}

function team(s,i,t,kind) {
  const choosing=kind==='staffing',groups=kind==='organising',giving=kind==='directing';
  const leader=[0,1.02,-.52];
  const members=[[-2.51,-.99,.52],[-.81,-.99,.52],[.81,-.99,.52],[2.51,-.99,.52]];
  if(groups || giving) {
    base(s,0,.87,-.52,1.49,1.21);
    person(s,...leader,violet,.86);
    s.mark('Supervisor',[0,1.68,-.52]);
  } else if(!choosing) for(const d of sides) crate(s,d*1.71,1.32,-.49,i===0?clay:d<0?gold:teal);
  for(const [k,p] of members.entries()) {
    const pair=k<2;
    const selected=choosing && i>0 && k===2;
    const color=choosing ? selected?teal:'#9cafbb':i===0||giving?blue:pair?gold:teal;
    base(s,p[0],p[1],p[2],1.48,1.31,selected?gold:paper);
    person(s,...p,color,1.05);
    const head=[p[0],.25,p[2]];
    if(choosing) {
      if(i===0 || selected) focus(s,p[0],p[2],t);
      if(selected && i===2) book(s,p[0],-.64,1.14);
    } else if(giving) {
      if(i===0) move(s,leader,head,t,blue);
      if(i===1) move(s,head,leader,t,teal);
      if(i===2) s.ball([p[0],.58+.063*Math.cos(t*2+k),p[2]],.216,gold);
    } else if(groups) {
      if(i===0) crate(s,p[0],-.71,1.08,clay,.44);
      const mid=[pair?-1.68:1.68,.86,-.13];
      if(i>0) s.line([head,mid],color,.067);
      if(i===2 && k%2===0) move(s,mid,leader,t,teal);
    } else {
      if(i===0) for(const d of sides) s.line([head,[d*1.71,1.22,-.49]],s.guide,.025);
      else move(s,head,[pair?-1.71:1.71,1.05,-.49],t,color);
      if(i===2 && k===1) move(s,[-1.22,1.31,-.48],[1.22,1.31,-.48],t,copper);
    }
  }
  if(choosing) {
    s.mark('Applicant',members[0]);
    s.mark(i===0?'Candidate':i===1?'New hire':'Training',[.81,-.36,.71]);
  } else {
    s.mark('Team member',[-2.51,-.46,.52]);
    if(!groups && !giving) s.mark('Work station',[1.71,1.32,-.48]);
  }
}

function planning(s,i,t) {
  const start=[-3.18,-.93,0],finish=[3.11,-.93,0];
  base(s,start[0],-.97,0,1.43,1.56);
  base(s,finish[0],-.97,0,1.52,1.56);
  crate(s,start[0],-.61,0);
  building(s,finish[0],-.94,0,1.21,1.13,teal);
  for(const side of sides) {
    const active=i>0 && (side===1 || i===1);
    const a=[start[0]+.52,-.41,0],b=[0,side*1.41,-side*.84],c=[finish[0]-.64,-.41,0];
    const color=active?(side>0?teal:copper):s.guide;
    s.line([a,b,c],color,.089,{opacity:active?1:.33});
    if(i>0) s.label([0,b[1]+side*.39,b[2]],side===1?'2 h':'4 h',.32);
    if(i===2 && active) {
      const k=(t*.47+.3)%1;
      crate(s,...(k<.5?mix(a,b,k*2):mix(b,c,2*k-1)),gold,.47);
    }
  }
  s.mark('Dispatch',start);
  s.mark('Destination',finish);
  if(i>0) s.mark('Faster route',[0,1.41,-.84]);
}

function controlling(s,i,t) {
  for(const side of sides) {
    const count=side<0?5:[5,3,5][i],x=side*1.67;
    base(s,x,-1.73,0,2.28,1.46);
    for(let k=0;k<count;k++) {
      const y=-1.39+k*.603;
      const color=side<0?blue:i===1?copper:i===2&&k>=3?gold:teal;
      crate(s,x,y,0,color,.576);
    }
    s.label([x,1.79,0],count,.41);
    s.mark(side<0?'Target':'Actual output',[x,-.61,.32]);
  }
  if(i===1) {
    s.line([[-.96,1.34,0],[2.59,1.34,0]],s.guide,.036,{dash:true});
    move(s,[1.67,.24,.11],[1.67,1.31,.11],t,copper);
    s.mark('Shortfall',[1.67,.79,.11]);
  } else move(s,[-1.21,.14,0],[1.22,.14,0],t,teal);
}

function market(s,i,t,kind) {
  const outside=kind==='environment';
  base(s,0,-1.26,0,7.78,2.62);
  building(s,-2.29,-1.24,-.12,2.22,1.94,copper);
  for(let k=0;k<7;k++) s.box([-3.37+.36*k,.27,.91],[.36,.16,.85],k%2?paper:teal);
  s.box([-2.29,-.68,1.09],[2.17,.46,.45],timber);
  person(s,2.49,-1.19,.13,blue,1.42);
  if(outside && i===1) person(s,3.26,-1.19,-.19,teal);
  const item=[.22,.1+.065*Math.sin(t*2),.3];
  if(kind==='marketing' && i===0) {
    s.ball(item,.48,gold);
    s.oval([.46,item[1]+.42,.3],[.24,.12,.11],moss,.019,.48);
  } else crate(s,...item,kind==='protection'&&i===0?copper:teal,1.04);
  if(outside) {
    if(i===2) {
      s.rod([-.37,-.92,.26],[1.21,-.92,.26],.13,'steel');
      for(let k=0;k<4;k++) s.rod([k*.36-.13,-1.04,-.24],[k*.36-.13,-1.04,.71],.076,'steel');
    }
    s.label([.24,1.51,.21],['₹20','2 ×','⚙'][i],.46);
  } else if(kind==='protection') {
    if(i===0) s.line([[-.24,.53,.86],[.24,.14,.86],[.037,.04,.86],[.56,-.41,.86]],ink,.072);
    if(i===1) book(s,.16,1.04,.05);
    if(i===2) s.label([.21,1.31,.21],'✓',.77,teal);
  } else if(i>0) s.label([.19,1.4,.12],i===1?'₹20':'₹20 →',.48);
  const incoming=i===0&&kind==='marketing' || i===1&&kind==='protection';
  move(s,[incoming?1.8:-1.02,-.78,.86],[incoming?-1.02:1.8,-.78,.86],t,blue);
  s.mark('Shop',[-2.3,.11,.68]);
  s.mark('Product',item);
  s.mark('Customer',[2.49,.017,.13]);
}

function funds(s,i,t,kind) {
  const market=kind==='markets';
  const n=[6,4,2][i];
  for(let k=0;k<3;k++) {
    const x=(k-1)*2.65;
    base(s,x,-1.25,0,2.21,1.89);
    if(k===0) building(s,x,-1.23,-.17,1.61,1.5,blue);
    else if(market) person(s,x,-1.16,0,k===1?teal:violet,1.11);
    else if(k===1) {
      if(i>0) {
        s.box([x,-.71,0],[1.52,.96,.89],ink,{radius:.07});
        s.rod([x,-.63,0],[x,.43,0],.13,'steel');
        s.box([x,.5,0],[1.08,.21,.84],teal);
      }
    } else if(i>1) for(const d of sides) crate(s,x+.37*d,-.91,0);
    if(!market) {
      const count=k===0?n:i>=k?2:0;
      for(let j=0;j<count;j++) s.oval([x+.71,-1.15+j*.161,.77],[.32,.104,.216],gold,.43);
      s.label([x,1.12,0],count,.39);
    }
  }
  if(market) {
    const x=[-2.65,0,2.65][i];
    s.box([x,1.15,.18],[1.17,.69,.21],teal,{radius:.058});
    s.label([x,1.15,.32],'1',.34,paper);
    if(i>0) move(s,[x-.41,.42,0],[x-2.03,.42,0],t,gold);
    s.mark('Share',[x,1.15,.31]);
    s.mark('Investor',[0,-.37,0]);
  } else {
    s.mark('Cash',[-1.93,-1.06,.77]);
    if(i>0) s.mark('Equipment',[0,-.43,.22]);
    if(i===2) s.mark('Stock on hand',[2.26,-.93,0]);
    if(i===0) focus(s,-2.62,0,t);
    else move(s,[-2.43,1.74,0],[i===2?2.62:-.13,1.74,0],t,gold);
  }
  if(market || i===0) s.mark('Firm',[-2.66,-.22,.42]);
}

const scenes = {
  landscape:valley,density:residents,wellbeing,harvest,factory:workshop,
  services:cargo,transport:cargo,trade:cargo,regions:valley,composition:residents,settlement,
  strata,kingdoms:valley,roles,stupa,journeys:valley,traditions,centuries,capitalcity:valley,agrarian:valley,
  managing:workshop,principles:team,environment:market,planning,organising:team,staffing:team,
  directing:team,controlling,financing:funds,markets:funds,marketing:market,protection:market,
};

export const worldScenes = Object.fromEntries(Object.entries(scenes)
  .map(([key,render])=>[key,(s,i,t)=>render(s,i,t,key)]));
