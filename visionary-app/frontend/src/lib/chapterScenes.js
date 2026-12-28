import { chapters } from './chapterPanels.js';
import { property } from './lessonProps.js';
import { TAU, path, mix, copper, blue, ink, gold, teal, red } from './lessonProjection.js';

const snow='#eff6fa', green='#86ae66', purple='#896ac2';
const times=(n,f)=>{for(let k=0;k<n;k++) f(k);};
const stages={
  lastlesson:['clock','board','desk'], lostspring:['sack','bangles','books'],
  deepwater:['pool','rope','lane'], rattrap:['bait','latch','door'],
  indigo:['field','notebook','scales'], studio:['glass','chair','lamp'],
  interview:['mic','board','notebook'], places:['factory','football','bench'],
  sixtysix:['car','tree','sun'], quiet:['clock','sea','sprout'], beauty:['sun','tree','fountain'],
  stand:['stall','car','fruit'], tigers:['needle','ring','stripe'],
  thirdlevel:['clock','tunnel','ticket'], tigerking:['crown','tally','toy'],
  antarctic:['ice','boat','plankton'], enemy:['shore','building','boat'],
  face:['gate','tree','ladder'], memories:['building','stall','books'],
  longhair:['chair','braid','scissors'], humanbeings:['stall','parcel','books'],
  planned:['scales','field','factory'], security:['gate','building','bridge'],
  commons:['tree','sea','notebook'], global:['parcel','mic','factory'],
  regional:['books','mic','building'], institutions:['building','bridge','car'],
  projectwork:['notebook','tally','books'], structural:['field','tunnel','factory'],
  rural:['field','pool','car'], industrial:['desk','factory','mechanism'],
  career:['notebook','scales','ladder'], nutrition:['fruit','pot','parcel'],
  self:['glass','desk','tally'], patterns:['glass','clock','notebook'],
  approaches:['chair','notebook','chair'], attitude:['tree','sun','sprout'],
};

// The raised stage and its three camera-independent anchors tie each detail
// to its step in the transcript. The selected object sits closer to the viewer.
function stage(s,i,t,key) {
  const props=stages[key];
  const coast=['antarctic','enemy','deepwater'].includes(key);
  const nature=['beauty','face','indigo','commons','rural','attitude'].includes(key);
  const road=['stand','sixtysix','memories','humanbeings'].includes(key);
  const deck=coast?'#82c8db':nature?'#b8cc87':road?'#a7b3bc':'#e0bf93';
  s.box([0,-1.215,0],[7.67,.38,2.68],deck,{trim:coast?'silver':'#8b684f',radius:.144});
  s.box([0,-1.461,0],[7.35,.16,2.42],ink,{radius:.076});
  if(road) times(9,k=>s.box([(k-4)*.826,-.997,1.012],[.42,.05,.062],snow));
  if(coast) for(const z of [-1,.85]) s.line(path(76,u=>[7.6*u-3.8,-.977+.064*Math.sin(u*33+t*1.8),z]),snow,.036);
  const anchors=[];
  props.forEach((name,k)=>{
    const active=k===i, size=active?1.31:.894;
    const x=(k-1)*2.46+(name==='car'?.194*Math.sin(t):0);
    const y=-.967+(name==='boat'?.066*Math.sin(2*t):0), z=active?.224:-.211;
    if(active) {
      s.oval([x,y-.022,z],[1.23,.072,1.07],snow);
      s.ring(1.134,[x,y+.034,z],blue,.042);
    }
    if(name==='bridge') bridge(s,x,y,z,size);
    else if(name==='pot'){
      s.oval([x,y+.726,z],[.86,.534,.76],'#7695b1');
      s.ring(.784,[x,y+.91,z],ink,.069);
      times(5,j=>s.ball([x+.41*Math.cos(j*2),y+1.05+(t*.57+j*.234)%1,z+.19*Math.sin(j*2)],.09,snow,.78));
    } else if(name==='mechanism') {
      for(const d of [-1,1]) {
        const p=[x+d*.563,y+.87,z];
        s.ring(.422,p,'#6488aa',.18,'xy');s.ball(p,.215,ink);
        times(8,j=>{const a=j*TAU/8+d*t+(d===1?.38:0);
          s.rod(p,[p[0]+.623*Math.cos(a),p[1]+.623*Math.sin(a),z],.084,'steel');});
      }
    } else property(s,name,x,y,z,size,i,t);
    const height=({sea:.283,pool:.361,lane:.36,shore:.225,boat:.66,books:.67,notebook:.344,fruit:.5,bait:.5,car:.59,bench:.619,parcel:.64})[name]??1;
    anchors.push([x,y+height*size,z+.25]);
  });
  return anchors;
}

function bridge(s,x,y,z,size) {
  const p=(a,b,c)=>[x+a*size,y+b*size,z+c*size];
  s.box(p(0,.53,0),[1.89*size,.138,.71*size],copper);
  for(const d of [-1,1]){
    s.line(path(24,u=>p(1.8*u-.9,.5+.69*Math.sin(Math.PI*u),d*.31)),ink,.057);
    times(5,j=>s.rod(p(j*.3-.6,.5,d*.31),p(j*.3-.6,.5+.69*Math.sin(Math.PI*(j+1)/6),d*.31),.024,'brass'));
    s.box(p(d*.772,.23,0),[.191*size,.552*size,.84*size],snow);
  }
}

function loom(s,i,t) {
  const top=.445;
  for(const d of [-1,1]){
    s.rod([-2.92,top,d*1.84],[2.92,top,d*1.84],.185,'copper');
    s.rod([d*2.813,top,-1.84],[d*2.813,top,1.84],.153,'copper');
    for(const f of [-1,1]) s.rod([d*2.8,-.916,f*1.84],[d*2.8,top,f*1.84],.095,'brass');
  }
  const rows=[0,4,9][i], dx=.36;
  times(15,k=>{
    const x=(k-7)*dx;
    times(20,j=>{
      const p=n=>[x,top+.078*Math.cos(Math.PI*(n*.5+k)),(n*.5-5)*dx];
      s.rod(p(j),p(j+1),.054,i===0&&k===7?gold:teal);
    });
  });
  const thread=(j,width)=>times(28,k=>{
    const p=n=>[(n*.5-7)*dx,top-.077*Math.cos(Math.PI*(n*.5+j)),(j-5)*dx];
    if(k<width) s.rod(p(k),p(k+1),.084,j%3?gold:red);
  });
  times(rows,j=>thread(j+1,28));
  const progress=(1-Math.cos(t*1.8))/2;
  if(i===1) thread(5,progress*28);
  const shuttle=[i===1?progress*5.04-2.52:1.94,.8,i===1?0:1.06];
  s.oval(shuttle,[.49,.139,.225],ink);
  s.rod([shuttle[0]-.213,.91,shuttle[2]],[shuttle[0]+.213,.91,shuttle[2]],.067,'brass');
  return [[-.72,top,1.08],shuttle,[.72,top,rows?-.72:-1.8]];
}

function parallels(s,i,t,key) {
  // Coloured delegations on two arcs. Counts illustrate a voting rule and
  // are intentionally independent of historical election totals.
  const split=key==='coalition', vote=key==='dominance', divide=key==='restoration';
  const seats=split?[5,4,3]:vote?[8,3,1]:divide?[[6,4,2],[4,4,4],[8,2,2]][i]:[4,4,4];
  const colors=[blue,copper,teal];
  const pp=(k,r,h)=>[Math.sin((k-5.5)*.288)*r,h,-Math.cos((k-5.5)*.288)*r+1.34];
  let n=0;
  for(const [j,count] of seats.entries()){
    const lit=split?(i===2?j<=1:j===i):vote?(i===2?j>0:i===1?j===0:true):true;

    times(count,()=>{
      const a=pp(n,3.286,0), color=lit?colors[j]:'#bfced8';
      s.box([a[0],-.57,a[2]],[.786,1.098,.801],color,{radius:.087});
      s.rod(a,[a[0],.431,a[2]],.163,color);
      s.ball([a[0],.667+.035*Math.sin(t*2+n),a[2]],.193,colors[j]);
      n++;
    });
  }
  s.box([0,-.683,1.04],[2.26,1.013,1.04],ink,{radius:.085});
  s.box([0,-.134,1.04],[2.49,.18,1.23],copper);
  if(vote||split) s.label([0,.438,1.06],split&&i===2?'5 + 4 = 9':seats.join('  ·  '),.314);
  if(key==='forum'){
    property(s,'notebook',0,-.03,1.01,.895,i,t);
    return [pp(1,3.29,.69),pp(6,3.29,.139),[0,.28,1.03]];
  }
  if(key==='crisis'&&i===1) s.rod([-2.91,.44,.5],[2.91,.44,.5],.091,red);
  if(divide||key==='crisis') {
    const dates=divide?['1967','1969','1971']:['1974','1975–77','1977'];
    times(3,k=>s.label([(k-1)*2.318,-1.46,1.186],dates[k],.35,i===k?blue:s.text));
    return dates.map((_,k)=>[(k-1)*2.319,-1.461,1.186]);
  }
  if(vote||split) return [[0,-.195,1.1],pp(3,3.28,.58),pp(9.87,3.28,.58)];
  return [pp(1,3.2,.2),pp(6,3.2,.2),pp(10,3.2,.2)];
}

function societies(s,i,t,key) {
  const colors=[blue,copper,teal];
  const group=(x,z,amount,color,r=.78)=>{
    times(amount,k=>{
      const a=TAU*k/amount,u=x+Math.sin(a)*r,v=z+Math.cos(a)*r;
      s.rod([u,-1.04,v],[u,-.345,v],.133,color,0,.15);
      s.ball([u,-.112+.042*Math.sin(t+k),v],.183,color);
    });
    s.ring(r+.36,[x,-1.07,z],color,.026);
  };
  const connect=(a,b,color,planned=false)=>{
    const route=u=>{const p=mix(a,b,u);p[1]+=1.42*Math.sin(u*Math.PI);return p;};
    s.line(path(23,route),planned?s.guide:color,.033,{dash:planned});
    if(!planned) s.ball(route(t*.34%1),.126,color);
  };
  const anchors=[[-2.449,.12,.37],[0,.12,-.939],[2.449,.12,.37]];
  if(key==='southasia') {
    for(const d of [-1,1]) s.box([d*2,-1.01,0],[3.16,.4,3.3],green,{radius:.193});
    s.box([0,-1.12,0],[1.61,.16,3.3],blue);
    times(6,j=>s.ball([Math.sin(j*2)*.47,-.97,((j*.592+t*.58)%3.25)-1.627],.083,snow));
    for(const d of [-1,1]) property(s,'building',2.345*d,-.81,-.334,.91,i,t);
    s.line([[0,-.821,-2.02],[0,-.821,2.08]],i===1?red:snow,.052,{dash:true});
    if(i===2) bridge(s,0,-.73,.184,1.347);
    else s.line(path(24,u=>[2.425*(u-.5),-.057+.93*Math.sin(Math.PI*u),.184]),s.guide,.032,{dash:true});
    return [[-.365,-1.017,1.2],[0,-.82,-1.42],[0,.87,.19]];
  }
  if(key==='inequality'){
    group(-2.66,.08,4,copper);
    group(2.63,.08,5,blue);
    property(s,'books',0,-.92,-.22,1.098,i,t);
    if(i!==2) s.box([-1.38,.06,0],[.138,2.199,2.6],red,{alpha:.7});
    for(const d of [-1,1]) if(d===1||i) s.arrow([d*2.447,.032,0],[d*(d===-1&&i!==2?1.52:.64),.033,0],teal);
    return [[-1.38,i===2?.032:.68,0],[0,-.27,-.22],[2.63,.131,.04]];
  }
  if(key==='nation'){
    times(9,k=>{
      const x=k%3-1,z=Math.floor(k/3)-1;
      const a=x*2+(i===0?x*.59:0),b=z*1.15+(i===0?z*.33:0);
      s.box([a,-.365,b],[1.928,.69,1.096],colors[i===0?k%3:i===1?0:Math.floor(k/3)],{radius:.111});
      property(s,'building',a,.04,b,.451,i,t);
    });
    if(i===0) s.arrow([-2.872,.99,0],[1.87,.99,0],red);
    return [[-2.53,.193,.19],[0,.42,0],[2.091,.17,1.16]];
  }
  if(key==='influence'){
    times(7,j=>{
      const x=(j-3)*1.039;
      const d=(i===0&&j===2)||(i===2&&j>=2&&j<=3)?-1:1;
      group(x,.063,1,colors[d===1?0:1],0);
      s.arrow([x,.348,0],[x+.394*d,1.35,.23],d===1?blue:copper,.074);
    });
    return [[-1.04,.764,.118],[2.08,.782,.118],[0,1.038,.118]];
  }
  if(key==='bipolar'||key==='centres'||key==='external'){
    const parts=key==='bipolar'?[[-2.21,.26,0],[2.21,.26,0],[0,1.18,-.62]]:
      [[-2.29,.32,.382],[2.29,.32,.382],[0,1.12,-.784]];
    const broken=key==='bipolar'&&i>0;
    const count=key==='external'||i===2?3:2;
    for(let j=0;j<count;j++){
      const a=parts[j],color=colors[j];
      s.ring(1.096,a,color,.028);
      if(!(broken&&j===1)) s.ball(a,.523,color);
      times(6,k=>{
        const angle=TAU*k/6+t*.119;
        const u=[a[0]+1.119*Math.cos(angle),a[1]+(broken&&j===1?.788*Math.sin(2*angle):0),a[2]+1.119*Math.sin(angle)];
        if(!broken||j!==1) s.line([a,u],color);
        s.ball(u,.17,broken&&j===1?[gold,teal,purple][k%3]:color);
      });
    }
    if(count===2) s.ring(.36,parts[2],s.guide,.026,'xy',true);
    if(key==='external' && i<2) s.arrow(mix(parts[i],parts[2],.25),mix(parts[i],parts[2],.74),colors[i]);
    if(count===3 && key!=='external') for(const j of [0,1]) s.line([parts[2],parts[j]],teal,.04,{dash:true});
    return [parts[0],broken?[parts[1][0]+1.1,.26,0]:parts[1],parts[2]];
  }
  if(key==='outreach'){
    for(const d of [-1,1]) property(s,d===1?'building':'mic',d*2.52,-.98,.05,1.136,i,t);
    const sender=[-2.16,.821,0],audience=[2.19,.856,0];
    connect(sender,audience,blue,i===0);
    if(i===2) s.arrow([2.13,-.39,0],[-2.21,-.39,0],teal);
    return [sender,[.015,2.259,0],audience];
  }
  const single=key==='society'||key==='movements';
  anchors.forEach(([x,,z],j)=>{
    const people=single&&j===0?1:[4,5,6][j];
    group(x,z,people,colors[j],people===1?0:.687);
    if(j===i) s.oval([x,-1.132,z],[1.091,.101,1.091],colors[j]);
  });
  if(i>0) connect(anchors[0],anchors[1],key==='cultural'?gold:blue);
  if(i===2) {
    connect(anchors[1],anchors[2],teal);
    if(key==='plurality') s.ring(3.61,[0,-1.063,0],teal,.043);
    if(key==='society') property(s,'building',2.452,.31,.369,.821,i,t);
    if(key==='movements') for(const [x,,z] of anchors) s.arrow([x,.28,z],[x,1.56,z],teal);
  }
  return anchors;
}

function inventory(s,i,key) {
  const colors=[teal,gold,blue];
  if(key==='demography'){
    const levels=[9,7,4];
    return levels.map((n,j)=>{
      const y=-1.19+j*1.056;
      times(n,k=>s.box([(k-(n-1)/2)*.751,y,0],[.68,.88,1.46],j===i?colors[j]:'#abbaca',{radius:.091}));
      s.label([0,y,.8],n,.416,ink);
      return [(n-1)*.376,y,.705];
    });
  }
  if(key==='variation'){
    const sample=i===2?[2,5,4]:[4,2,5];
    return sample.map((n,j)=>{
      const x=(j-1)*2.02;
      for(let k=0;k<n;k++) s.box([x,-1.252+.613*k,0],[1.296,.566,1.196],!i&&j?'#b8c9d4':colors[j],{radius:.084});
      s.label([x,-1.329+.613*n,0],n,.356);
      return [x,-1.256+.613*(n-1),.55];
    });
  }
  const blocks=key==='resources'?[[9,0,0],[4,5,0],[2,5,2]]:key==='family'?[[2,2,2],[1,3,2],[0,0,6]]:[[8,0,0],[6,2,0],[3,2,3]];
  const arr=blocks[i];
  return arr.map((n,j)=>{
    const x=(j-1)*2.351;
    s.box([x,-1.295,0],[1.988,.171,1.432],colors[j],{radius:.073});
    if(key==='family'){
      times(n,k=>s.box([x,-.953+k*.507,0],[.806,.476,.784],colors[(k+j)%3],{radius:.06}));
    } else {
      times(n,k=>s.box([x+(k%2-.5)*.817,-.957+Math.floor(k/2)*.567,0],[.763,.517,.981],colors[j],{radius:.044}));
      s.label([x,-.766+Math.ceil(n/2)*.567,0],n,.379);
    }
    return [x,-1.235+(key==='family'?n*.49:Math.ceil(n/2)*.524),.464];
  });
}

function illustrate(s,i,t,key) {
  s.shadow([0,-1.66,0],4.03,.46,.22);
  let pins;
  if(Object.hasOwn(stages,key)) pins=stage(s,i,t,key);
  else if(key==='fabric') pins=loom(s,i,t);
  else if(['forum','dominance','coalition','restoration','crisis'].includes(key)) pins=parallels(s,i,t,key);
  else if(['demography','family','resources','variation','challenges'].includes(key)) pins=inventory(s,i,key);
  else pins=societies(s,i,t,key);
  if(!Object.hasOwn(stages,key)) {
    const pos=pins[i];
    s.ring(.291+.026*Math.cos(t*2),pos,blue,.041,'xy');
  }
  pins.forEach((point,n)=>s.mark(chapters[key].panels[n][0],point));
}

export const chapterScenes=Object.fromEntries(Object.keys(chapters).map(key=>[key,illustrate]));
