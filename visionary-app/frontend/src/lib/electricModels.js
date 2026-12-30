import { TAU, path, mix, red, gold, blue, ink, copper, teal } from './lessonProjection.js';

const white = '#ffffff';
const sides = [-1, 1];

function plates(s, i, t) {
  const gap = .81 * (i + 1);
  for (const sign of sides) {
    const x = sign * (gap + .095), positive = sign < 0;
    const metal = positive ? 'copper' : 'steel';
    const trim = positive ? '#884426' : '#506480';
    s.shadow([x, -1.99, 0], 1.35, .32, .22);
    s.box([x,0,0],[.19,3.3,2.8],trim,{radius:.035, trim:metal, edge:trim});
    for (const z of sides) {
      s.rod([x,-1.59,z*1.396],[x,1.59,z*1.396],.046,metal);
      for (let k=-2;k<=2;k++) {
        const loc = [x,k*.61,z*1.425];
        s.ball(loc,.112,positive ? copper : '#4a648a',1,.05);
        s.label(loc,positive ? '+' : '−',.192,white,.15);
      }
    }
    const at = d => [x+sign*d,0,0];
    s.mark(positive?'Positive plate':'Negative plate',[x,.72,1]);
    s.rod(at(.09),at(1.52),.084,'silver',sign*-.06);
    s.rod(at(.14),at(.27),.295,metal);
    s.rod(at(.29),at(.46),.179,'brass');
    s.rod(at(1.21),at(1.38),.144,'steel');
    s.ball(at(1.57),.29,positive ? red : blue);
    s.label(at(1.57),positive ? '+' : '−',.32,white,.4);
    s.line([[sign*gap,-1.86,1],[sign*gap,-2.1,1]],s.text);
  }
  for (const z of [-.81,0,.81]) for (const y of [-1.13,-.57,0,.57,1.13]) {
    const a = [-gap+.085,y,z], b = [gap-.07,y,z];
    // Keep the arrowhead between the plates, including at small gaps.
    const end=mix(a,b,.65);
    const bias=z<0 ? -.6 : 0;
    s.arrow(a,end,gold,.031,bias);
    s.line([end,b],gold,.024,{bias});
    s.ball(mix(a,b,(t*.38)%1),.045,'#ffe488',1,bias+.055);
  }
  s.line([[-gap,-1.98,1],[gap,-1.98,1]],s.text,.016);
  s.label([0,-2.2,1],['d','2d','3d'][i],.239);
  s.mark('Plate separation',[0,-1.98,1]);
}

function field(s, i, t) {
  const radius = .82;
  for (const sign of sides) {
    const x = sign * 2.84, negative = sign > 0 && i === 1;
    const color = negative ? blue : red;
    s.shadow([x,-1.61,0],1.17,.22);
    s.ball([x,0,0],radius,color);
    s.label([x,0,0], negative ? '−' : '+',.76,white);
    for(let k=0;k<16;k++) {
      const a = TAU*k/16;
      const point = d => [x+d*Math.cos(a),d*Math.sin(a),d*.32*Math.cos(a*3)];
      s.line([point(.8),point(1.65)],color,.018,{opacity:.4});
      s.ball(point(.9+.72*(negative ? 1-t%1 : t%1)),.038,color,.75);
    }
  }
  s.line([[-1.92,0,0],[1.92,0,0]],s.guide,.02,{dash:true});
  s.ball([0,0,0],.123,'#abb2bc');
  s.arrow([0,.23,0],[1.68,.23,0],copper,.066);
  s.arrow([0,-.23,0],[i ? 1.68 : -1.68,-.23,0],blue,.066);
  s.label([0,-1.19,0],i ? 'E →' : 'E = 0',.32);
  s.mark('Left charge',[-2.84,0,0]);
  s.mark('Midpoint',[0,0,0]);
  s.mark('Right charge',[2.84,0,0]);
}

function current(s,i,t) {
  s.mark('Resistor',[0,1.37,0]);
  s.mark('Battery',[0,-1.37,0]);
  s.mark('Wire',[3,0,0]);
  const corners=[[-3,1.37,0],[3,1.37,0],[3,-1.37,0],[-3,-1.37,0]];
  s.shadow([0,-2,0],4,.4);
  corners.forEach((p,k)=>{
    const next=corners[(k+1)%4];
    s.rod(p,next,.089,'copper');
    s.ball(p,.15,copper);
    const count=k%2 ? 4 : 9;
    for(let j=0;j<count;j++) {
      const u=((i+1)*t*.9+j)%count/count;
      if (k%2 || Math.abs(.5-u)>.21) s.ball(mix(p,next,u),.087,gold,1,.15);
    }
  });
  const band=(x,w,r,color,bias=0)=>s.rod([x-w/2,1.37,0],[x+w/2,1.37,0],r,color,bias);
  band(0,1.65,.344,'#ded2b8',.37);
  sides.forEach(d=>band(.9*d,.3,.403,'#e4d5b9',.43));
  ['#e47724',ink,'#e0b651','brass'].forEach((c,k)=>band(-.58+k*.39,.073,.35,c,.65));
  s.label([0,2.04,0],'3 Ω',.27);
  const cell=(a,b,r,color,bias)=>s.rod([a,-1.37,0],[b,-1.37,0],r,color,bias);
  cell(-.94,.94,.425,ink,.4);
  cell(-1.035,-.61,.43,'copper',.64);
  cell(-1.27,-1.125,.196,'silver',.7);
  cell(.86,.97,.437,'silver',.64);
  s.label([0,-1.37,0],(i+1)*3+' V',.31,white);
  s.label([-1.46,-.94,0],'+',.35);
  s.label([1.46,-.94,0],'−',.35);
  s.arrow([-.78,0,0],[.78,0,0],teal,.065);
  s.label([0,.45,0],(i+1)+' A',.33);
}

function torque(s,i) {
  const a=[0,Math.PI/6,Math.PI/2][i];
  for(let y=-2;y<=2;y++) s.arrow([-3.77,y*.81,-.7],[3.77,y*.81,-.7],blue,.038,-2);
  s.label([3.58,2,-.7],'B',.3,blue);
  s.shadow([0,-2.15,0],2.8,.31);
  const p=d=>[Math.cos(a)*d,Math.sin(a)*d,0];
  s.mark('North pole',p(1.43));
  s.mark('South pole',p(-1.43));
  s.mark('Magnetic field',[3,.81,-.7]);
  sides.forEach(sign=>{
    s.rod(p(0),p(1.48*sign),.395,sign>0?red:'#385a8f');
    s.label(p(1.43*sign),sign>0?'N':'S',.35,white);
  });
  s.ball([0,0,.3],.189,'#dfb14a');
}

function tracks(s,i,t) {
  for(let x=-3;x<=3;x++) for(let y=-2;y<=2;y++) {
    s.ring(.085,[x,y,-.8],s.guide,.014,'xy');
    s.ball([x,y,-.8],.024,s.guide);
  }
  const r=.635*(i+1),a=-t*1.35;
  const p=[r*Math.cos(a),r*Math.sin(a),0];
  s.mark('Particle',p);
  s.mark('Centre',[0,0,0]);
  s.ring(r,[0,0,0],blue,.038,'xy');
  s.line([[0,0,0],p],s.text,.021,{dash:true});
  s.arrow(p,[p[0]+.43*(i+1)*Math.sin(a),p[1]-.43*(i+1)*Math.cos(a),0],teal,.048);
  s.ball(p,.171,red,1,.28);
  s.label(p,'+',.215,white);
  s.label(mix(p,[0,0,0],.45),['r','2r','3r'][i],.29);
}

function gate(s,i,t) {
  s.mark('Input A',[-2.56,.32,-.885]);
  s.mark('Input B',[-2.56,.32,.885]);
  s.mark('Output',[2.4,.74,0]);
  s.shadow([0,-1.54,0],3.65,.44);
  s.box([0,-.22,0],[7.15,.24,3.22],'#244537',{radius:.059,edge:'#2e765c'});
  const powered=i===3;
  for(const k of [0,1]) {
    const active=Boolean(i & (2-k)),z=(k-.5)*1.77;
    s.rod([-2.43,0,z],[0,0,z],.062,active ? 'brass':'steel');
    s.box([-2.56,.1,z],[.98,.36,.91],'steel',{radius:.079});
    s.box([-2.56,.32,z],[.62,.21,.61],active?teal:ink,{radius:.06});
    s.label([-2.56,.63,z],active?'1':'0',.26);
  }
  s.box([0,.2,0],[1.61,.62,2.35],ink,{radius:.081});
  s.label([0,.56,0],'AND',.32,white);
  s.rod([.82,0,0],[2.44,0,0],.086,'brass');
  s.rod([2.4,.03,0],[2.4,.27,0],.38,'steel');
  if(powered) s.ball([2.4,.74,0],.93+.06*Math.sin(4*t),gold,.21);
  s.ball([2.4,.74,0],.53,powered?gold:'#b0bac2');
  s.label([2.4,1.64,0], powered?'1':'0',.31);
}

function signal(s,i,t,kind) {
  const ac=kind==='ac', pair=kind==='waves', photon=kind==='photon';
  const frequency=ac ? 1 : photon ? i+1 : pair ? 2 : 6/(i+1);
  const x=u=>(photon?-4:-3.61)+u*(photon?6.1:7.22);
  const angle=u=>TAU*(frequency*u-(ac ? 0 : t*.23*frequency));
  const wave=(y,amp,phase,color)=>{
    const point=u=>[x(u),y+amp*Math.sin(angle(u)+phase),0];
    s.line([[x(0),y,0],[x(1),y,0]],s.guide,.017,{dash:true});
    for(let k=0;k<64;k++) {
      const a=point(k/64), b=point((k+1)/64);
      s.face([a,b,[b[0],b[1],-.71],[a[0],a[1],-.71]],color,{alpha:.53});
      s.rod(a,b,.044,color,.23);
    }
    return point;
  };
  s.shadow([0,-2.12,0],4,.32);
  if(pair) {
    s.mark('First wave',wave(1.57,.47,0,blue)(.18));
    s.mark('Second wave',wave(.14,.47,i*Math.PI,copper)(.54));
    s.mark('Combined wave',wave(-1.41,i===1?0:.94,0,teal)(.85));
    s.label([-4.05,-1.41,0],'Σ',.34);
  } else {
    const point=wave(0,1.44,0,blue);
    if(ac) {
      s.mark('Positive peak',point(.25));
      s.mark('Negative peak',point(.75));
      s.arrow([x(0),-1.89,0],[x(0),2.04,0],s.text,.033);
      s.line([[x(i/4),0,0],point(i/4)],gold,.044);
      s.ball(point(i/4),.18,copper,1,.5);
      s.label([x(i/4),point(i/4)[1]+.44,0],i*90+'°');
    } else if(photon) {
      const h=(i+1)*1.02;
      s.mark('Wave',point(.38));
      s.mark('Photon energy',[3.26,h/2-1.71,0]);
      s.box([3.26,h/2-1.71,0],[.88,h,.88],'brass');
      s.label([3.26,h-1.23,0],['E','2E','3E'][i],.33);
    } else {
      const left=x(0), right=x(1/frequency);
      const shift=(t*.23*frequency)%1;
      s.mark('Crest',point(((shift+.25)%1)/frequency));
      s.mark('Trough',point((frequency-1+(shift+.75)%1)/frequency));
      s.line([[left,1.79,0],[left,1.99,0],[right,1.99,0],[right,1.79,0]],s.text);
      s.label([(left+right)/2,2.23,0],i+1+' m');
    }
  }
}

export const electricModels={plates,field,current,tracks,torque,gate,ac:signal,spectrum:signal,waves:signal,photon:signal,
  flux(s,i,t) {
    const start=[-2.95,-1.66,0],end=[start[0]+1.9*(i+1),1.55,0];
    s.mark('Initial flux',start);
    s.mark('Final flux',end);
    for(let k=0;k<=3;k++) {
      const x=start[0]+k*1.9;
      s.line([[x,-1.66,0],[x,1.55,0]],s.guide,.016,{dash:true});
      s.label([x,-2.01,0],k+' s');
    }
    s.arrow(start,[-2.95,2.04,0],s.text,.036);
    s.arrow(start,[3.51,-1.66,0],s.text,.036);
    s.label([-3.58,1.55,0],'6 Wb');
    s.face([start,[end[0],-1.66,0],end],blue,{alpha:.16});
    s.line([[-2.95,1.55,0],end],s.guide,.018,{dash:true});
    s.rod(start,end,.058,blue);
    s.ball(end,.12,copper,1,.2);
    s.ball(mix(start,end,(t*.37/(i+1))%1),.11,gold,1,.4);
  },
};
