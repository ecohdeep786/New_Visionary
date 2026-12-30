import { projection, TAU, path, mix, copper, blue, ink, gold, teal, red } from './lessonProjection.js';
import { electricModels } from './electricModels.js';
import { frog, matter } from './livingModels.js';
import { mathScenes } from './mathScenes.js';
import { scienceScenes } from './scienceScenes.js';
import { worldScenes } from './worldScenes.js';
import { chapterScenes } from './chapterScenes.js';

const origin = [0,0,0];
const white = '#ffffff';
const bone = '#e2e6eb';

function atom(s,i,t) {
  s.mark('Nucleus',origin);
  s.shadow([0,-1.8,0],3,.42);
  for (const n of [1,2,3]) {
    const r = n*n*.38;
    s.ring(r,origin,i+1===n ? blue : s.guide,i+1===n?.04:.017,'xz',i+1!==n);
    if(n!==i+1) continue;
    const a=t*1.67/n;
    const e=[r*Math.cos(a),0,r*Math.sin(a)];
    s.mark('Electron',e);
    s.line([origin,e],blue,.019,{dash:true});
    s.ball(e,.19,blue,.24);
    s.ball(e,.128,blue);
  }
  s.ball(origin,.204,red);
}

function decay(s,i) {
  s.mark('Undecayed isotope',[-2.925,-1.02,-.5]);
  if(i) s.mark('Decay product',[2.925,1.02,.5]);
  s.shadow([0,-2.03,0],3.72,.35);
  for (let k=0;k<80;k++) {
    const active=(k*17)%80<80/(2**i);
    s.ball([(k%10-4.5)*.65,(Math.floor(k/10)%4-1.5)*.68,Math.floor(k/40)-.5],.274,active?teal:'#bec5cc',active?1:.22);
  }
}

function mirror(s,i,t) {
  const a=[15,30,60][i]*Math.PI/180;
  const mid=[0,-1.56,0], at=(d,r=3.76)=>[d*Math.sin(a)*r,mid[1]+Math.cos(a)*r,0];
  s.mark('Incident ray',at(-1,3.15));
  s.mark('Normal',[0,.22,0]);
  s.mark('Reflected ray',at(1,3.15));
  s.shadow([0,-2,0],3.91,.36);
  s.box([0,-1.7,0],[7.46,.24,1.7],'steel',{trim:'silver',edge:'#8594a7'});
  s.line([mid,[0,2.26,0]],s.text,.02,{dash:true});
  for(const d of [-1,1]) {
    const ends=d<0?[at(d),mid]:[mid,at(d)];
    const color=d<0?copper:blue;
    s.arrow(...ends,color,.051);
    s.line(path(24,u=>[d*Math.sin(u*a)*1.09,mid[1]+Math.cos(u*a)*1.09,0]),color);
    const angle=a/2;
    s.label([d*Math.sin(angle)*1.81,mid[1]+Math.cos(angle)*1.81,0],[15,30,60][i]+'°',.204);
    s.ball(mix(...ends,t%1),.087,gold,1,.25);
  }
}

function chance(s,i) {
  s.shadow([0,-2,0],3.81,.48);
  const center=[[0,0]], pair=[[-1,1],[1,-1]], four=[...pair,[-1,-1],[1,1]];
  const patterns = [center,pair,[...pair,...center],four,[...four,...center],[...four,[-1,0],[1,0]]];
  patterns.forEach((dots,k)=>{
    const selected=[k%2===1,k>=4,k===5][i];
    const x=(k%3-1)*1.97, y=k<3?.947:-.947, z=selected?.37:0;
    if(k===0 || k===5) s.mark(selected?'Favourable outcome':'Other outcome',[x,y,z+.663]);
    s.box([x,y,z],[1.43,1.43,1.29],selected?blue:bone,{radius:.17,edge:'#ffffff'});
    dots.forEach(([u,v])=>s.ball([x+u*.382,y+v*.382,z+.663],.095,selected?white:ink,1,.075));
  });
}

function matrix(s,i) {
  s.shadow([0,-1.96,0],3.84,.38);
  for (const d of [-1,1]) {
    const x=2.38*d;
    for(const k of [0,1,2,3]) {
      const loc=[x+(k%2-.5)*1.324,(.5-Math.floor(k/2))*1.43,0];
      if(k===2) s.mark(d<0?'Original entry':'Scaled entry',loc);
      s.box(loc,[1.2,1.28,.32],k===2?blue:bone,{radius:.12});
      s.label(loc,(k+1)*(d>0?i+1:1),.58,k===2?white:ink);
    }
  }
  s.arrow([-.72,0,0],[.72,0,0],teal,.062);
  s.label([0,.58,0],'× '+(i+1),.4);
}

function map(s,i,t) {
  s.shadow([0,-2.26,0],3.99,.3);
  for(const k of [0,1,2]) {
    const color=i===k?blue:'#b6c1cc';
    const y=(1-k)*1.56;
    const start=[-2.35,y,0],end=[2.35,y,0];
    if(i===k) {
      s.mark('Input',[-3,y,0]);
      s.mark('Output',[3,y,0]);
    }
    s.ball([-3,y,0],.566,color);
    s.label([-3,y,0],k+1,.46,white);
    s.arrow(start,end,color,.06);
    if(i===k) s.ball(mix(start,end,t*.57%1),.13,gold,1,.2);
    s.ball([3,y,0],.566,i===k?teal:color);
    s.label([3,y,0],2*k+3,.46,white);
  }
}

function balance(s,i) {
  const width=.73;
  for(let k=0;k<2*i+6;k++) {
    const x=(k-i-2.5)*width;
    s.box([x,-.82,0],[width-.02,1,.81],bone,{radius:.039});
    s.label([x,-.82,0],1,.32,ink);
  }
  let start=-(i+3)*width;
  s.mark('Unknown length',[start+(i+2)*width/2,.78,0]);
  s.mark('Fixed units',[-start-width,.78,0]);
  for (const [index,len] of [i+2,i+2,1,1].entries()) {
    const x=start+len*width/2;
    s.box([x,.78,0],[len*width-.027,1,.81],index<2?blue:copper,{radius:.04});
    s.label([x,.78,0],index<2?'x':1,.38,white);
    start+=width*len;
  }
  s.shadow([0,-1.77,0],4,.44);
}

function graph(s,i,t,kind) {
  const slope=kind==='slope', arc=kind==='arcsin';
  const unit=arc?1.8:slope?.74:.89;
  const point=(x,y)=>[x*unit+(arc || slope ? 0 : kind==='area'?-1.34:-1.78),y*unit+(arc ? 0 : kind==='area'?-.89:-1.72),0];
  const zero=point(0,0);
  const range=arc?[-1.2,1.2,-1.2,1.2]:slope?[-4.7,4.7,-.66,5.55]:[-.41,4.86,-.38,4.6];
  const [l,r,b,h]=range;
  for(let x=Math.ceil(l);x<r;x++) s.line([point(x,b),point(x,h)],s.guide,.012,{opacity:.34});
  for(let y=Math.ceil(b);y<h;y++) s.line([point(l,y),point(r,y)],s.guide,.012,{opacity:.34});
  s.arrow(point(l,0),point(r,0),s.text,.027);
  s.arrow(point(0,b),point(0,h),s.text,.027);
  if (slope) {
    const x=i-1, half=x===0?2.29:1.36/Math.abs(x);
    const tangent=u=>point(x+u,x*x+2*x*u);
    s.mark('Point of contact',tangent(0));
    s.mark('Tangent',tangent(x>0?-half:half));
    const curve=path(64,u=>point(4.5*(u-.5),Math.pow(4.5*(u-.5),2)));
    s.line(curve,blue,.075);
    s.rod(tangent(-half),tangent(half),.04,copper,.15);
    s.ball(tangent(0),.143,gold,1,.3);
  } else if (arc) {
    const a=[0,Math.PI/6,Math.PI/2][i], p=point(Math.cos(a),Math.sin(a));
    s.mark('Centre',zero);
    s.mark('Point on circle',p);
    s.ring(unit,zero,s.guide,.036,'xy');
    s.line([p,point(0,Math.sin(a))],teal,.035,{dash:true});
    s.rod(zero,p,.045,blue,.1);
    s.rod(point(Math.cos(a),0),p,.037,copper,.2);
    s.ball(p,.142,gold,1,.3);
  } else if(kind==='region') {
    const corners=[zero,point(4,0),point(0,4)];
    s.mark('Selected corner',corners[i]);
    s.mark('Feasible region',point(1.2,1.2));
    s.face(corners,blue,{alpha:.26,edge:blue});
    corners.forEach((p,k)=>s.ball(p,i===k?.174:.088,i===k?gold:blue,1,.33));
  } else {
    const area=kind==='area';
    const x=area?i+1:i===1?0:3, y=area?2:i===0?0:4;
    if(area) {
      s.mark('Width',point(x/2,0));
      s.mark('Height',point(0,y/2));
    } else {
      s.mark('Origin',zero);
      s.mark('Vector tip',point(x,y));
    }
    if(area) for(let col=0;col<x;col++) for(let row=0;row<y;row++) {
      s.box(point(col+.5,row+.5),[unit-.025,unit-.025,.22],blue,{radius:.038});
    }
    s.line([point(x,0),point(x,y),point(0,y)],s.guide,.027,{dash:true});
    if(x) s.arrow(zero,point(x,0),teal,.049,.32);
    if(y) s.arrow(zero,point(0,y),copper,.049,.32);
    if(!area) s.arrow(zero,point(x,y),blue,.06,.48);
    if(x) s.label(point(x/2,-.32),x);
    if(y) s.label(point(-.32,y/2),y);
  }
}

// Unknown source titles are never assigned an unrelated experiment. A learner
// can build and rotate a three-node map using the published outline or their
// own short labels. The orbiting dot follows the selected relationship.
function reading(s,i,t,model,words) {
  const nodes=[[-2.71,-.42,.31],[0,1.09,-.618],[2.71,-.42,.31]];
  const labels=['Key idea','Evidence','Connection'], palette=[teal,blue,copper];
  s.shadow([0,-1.65,0],3.91,.47);
  const pivot=[0,-.67,1.12];
  nodes.forEach((node,k)=>{
    const color=palette[k],active=k===i;
    const end=nodes[(k+1)%nodes.length];
    s.rod(pivot,node,.045,'silver');
    s.line([node,end],color,.032,{dash:true});
    s.ball(node,active?.631:.448,color);
    if(active) {
      s.ring(.835,node,color,.046,'xz');
      s.ball(mix(node,end,t*.41%1),.117,gold);
    }
    s.label([node[0],node[1],node[2]+.64],k+1,.325,white);
    const word=words?.[k];
    if(word) {
      const letters=Array.from(word);
      const length=Math.min(letters.length,13);
      s.label([node[0],node[1]+(k===1?.991:-.992),node[2]],letters.slice(0,length).join('')+(letters.length>length?'…':''),Math.min(.334,3.38/length));
    }
    s.mark(labels[k],node);
  });
  s.ball(pivot,.225,ink);
}

// One metre per scene unit. The cart starts at rest and travels for a
// second under a constant net force. Hold the final position between runs.
function trolley(s, i, seconds) {
  const time = Math.min(seconds % 2.5, 1);
  const x = -1.5 + 3 * time * time / (i + 1);
  s.box([0,-1.13,0],[7.9,.15,2.3],'steel',{trim:'silver'});
  for (let n=0; n<=6; n++) {
    const at = -1.5 + n/2;
    s.line([[at,-1.04,.75],[at,-1.04,1.11]], s.text, .016);
    if (n%2===0) s.label([at,-1.35,1.1], n/2+' m',.2);
  }
  s.shadow([x,-1.035,0],1.32,.56);
  for (const side of [-1,1]) for (const axle of [-.64,.64]) {
    const hub=[x+axle,-.794,.5*side];
    s.rod(hub,[hub[0],hub[1],.7*side],.25,ink);
    s.rod([hub[0],hub[1],.7*side],[hub[0],hub[1],.72*side],.143,'silver');
    const angle=(x+1.5)/.25;
    s.line([[hub[0],hub[1],.735*side],[hub[0]+.13*Math.sin(angle),hub[1]+.13*Math.cos(angle),.735*side]],ink,.023);
  }
  s.box([x,-.48,0],[2.02,.29,1.48],blue,{edge:'#265493'});
  s.mark('Trolley',[x,-.48,.74]);
  for (let n=0; n<=i; n++) s.box([x,-.135+.41*n,0],[1.35,.4,1.03],n?copper:gold,{edge:'#845332'});
  s.mark('Load',[x,.41*i,.52]);
  s.label([x,.36+.41*i,0],(i+1)+' kg',.26);
  s.arrow([x-2.4,-.35,0],[x-1,-.35,0],teal,.065);
  s.mark('Net force',[x-1.6,-.35,0]);
  s.label([x-1.7,.02,0],'6 N',.26);
}
const models={trolley,...mathScenes,...scienceScenes,...worldScenes,...chapterScenes,
  ...electricModels,atom,decay,mirror,chance,matrix,map,balance,area:graph,region:graph,
  vector:graph,arcsin:graph,slope:graph,frog,matter,reading};
export function initialCamera(model) {
  const [yaw,pitch]=({trolley:[-.19,.24],plates:[-.38,.2],atom:[.28,.56],frog:[.66,.21],gate:[-.29,.6],
    matter:[.36,.28],decay:[-.33,.33],chance:[.23,.24],mirror:[-.14,.15],reading:[-.18,.11],
    current:[-.25,.25],field:[-.18,.21],space:[-.55,.33],cylinder:[-.15,.3],flower:[-.22,.46],
    amine:[-.12,.36],halogen:[-.12,.24],alcohol:[-.12,.24],ecosystem:[-.18,.3],population:[-.18,.3],
    diversity:[-.18,.3],fabric:[-.32,.63],southasia:[-.24,.5],nation:[-.26,.58]})[model] ??
    (Object.hasOwn(worldScenes,model)||Object.hasOwn(chapterScenes,model)?[-.19,.28]:[-.13,.136]);
  return {yaw,pitch,zoom:model==='frog'?.92:1};
}
export function drawLesson(ctx,width,height,model,value,seconds,camera,dark,words) {
  const s=projection(ctx,width,height,camera,dark);
  models[model](s,value,seconds,model,words);
  s.paint();
  return s.parts;
}
