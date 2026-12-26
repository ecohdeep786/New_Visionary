import { path, mix, red, blue, gold, teal } from './lessonProjection.js';

export function matter(s,i,t) {
  const extent=[1.95,1.64,1.95];
  s.mark('Container',[1.95,1.64,1.95]);
  for(const a of [-1,1]) for(const b of [-1,1]) for(let axis=0;axis<3;axis++) {
    const points=[-1,1].map(c=> {
      const p=[a,b];
      p.splice(axis,0,c);
      return p.map((k,j)=>k*extent[j]);
    });
    s.line(points,s.guide,.022,{opacity:.64});
  }
  s.shadow([0,-2.03,0],2.98,.49);
  s.box([0,-1.67,0],[3.97,.1,3.97],'silver',{alpha:.55});
  const bounce=n=>2*Math.abs(n%2-1)-1;
  for(let k=0;k<48;k++) {
    const a=k%4-1.5, b=Math.floor(k/16), c=Math.floor(k/4)%4-1.5;
    const center=i===0 ? [a*.63,-1.31+b*.63,c*.63].map((n,j)=>n+.031*Math.sin(t*12+j*2+k))
      : i===1 ? [a*.86+.21*Math.sin(k+t),-1.33+b*.622+.093*Math.sin(t*2+k),c*.86+.19*Math.cos(k+t)]
        : extent.map((d,j)=>(d-.244)*bounce(k*[.73,.388,.261][j]+t*(.4+(k%5)*.081)*(j+.74)));
    s.ball(center,i===2?.164:.292,[blue,teal,'#985ad4'][i]);
    if(k===45) s.mark('Particle',center);
  }
}

// A schematic cutaway. Coordinates are shared by the skin and skeleton so
// rotating the view or peeling back a layer preserves every joint position.
export function frog(s,i,t) {
  if(i===0) {
    s.mark('Eye',[-1.989,1.167,.996]);
    s.mark('Moist skin',[.04,.88,.72]);
    s.mark('Webbed foot',[2.378,-1.435,2.167]);
  } else if(i===1) {
    s.mark('Forelimb',[-.65,-.48,1.29]);
    s.mark('Spine',[.03,.503,0]);
    s.mark('Hind limb',[1.4,-.79,1.32]);
  } else {
    s.mark('Heart',[-.59,.218,0]);
    s.mark('Lung',[.198,.135,.655]);
  }
  const skin=i===0, organs=i===2, bone='#e8ddc5', olive='#869253', dark='#4d5524';
  const breath=.027*Math.sin(t*2.94);
  s.shadow([0,-1.58,0],4.02,.59,.24);
  function limb(points,radii) {
    points.forEach((p,k)=>{
      const r=skin?radii[k]:Math.min(.093,radii[k]*.66);
      if(k) {
        const prev=points[k-1];
        s.rod(prev,p,skin?radii[k-1]:r*.7,skin?olive:bone,0,r);
        if(!skin && points.length>2) {
          s.rod(prev.map((v,j)=>j===1?v+.092:v),p,.015,'brass',.04);
          s.rod(prev,mix(prev,p,.19),r,bone,.023,r*.63);
          s.rod(mix(prev,p,.8),p,r*.63,bone,.023,r);
        }
      }
      s.oval(p,[r*1.08,r,r*1.09],skin?olive:bone,.027);
    });
  }
  for(const d of [-1,1]) {
    const shoulder=[-1.09,.37,d*.71], hip=[1.27,-.18,d*.55];
    const wrist=[-1.61,-1.33,d*1.83], ankle=[1.83,-1.37,d*1.8];
    limb([shoulder,[-.65,-.48,d*1.29],wrist],[.246,.133,.093]);
    limb([hip,[.22,-.62,d*1.42],[2.41,-.94,d*1.25],ankle],[.322,.225,.13,.09]);
    if(skin) {
      s.oval([.89,-.32,d*1.06],[.935,.394,.546],olive,.22,.41);
      s.oval([1.29,-.76,d*1.349],[1.127,.21,.247],'#9a9e6c',.16,-.13);
    }
    for(const front of [true,false]) {
      const count=front?4:5;
      const foot=front?wrist:ankle;
      const ends=[];
      for(let n=0;n<count;n++) {
        const spread=n/(count-1)-.5;
        const tip=[foot[0]+(front?-1:1)*(.91-spread**2*1.77),-1.51,foot[2]+d*(.39+spread*1.63)];
        const knuckle=mix(foot,tip,.52);
        knuckle[1]+=.053;
        if(!front && n && skin) s.face([foot,ends.at(-1),tip],'#a9ad62',{alpha:.69});
        ends.push(tip);
        limb([foot,knuckle,tip],[.067,.041,.023]);
      }
    }
    if(!skin) {
      limb([[0,.41,0],hip,[1.71,-.09,0]],[.131,.177,.12]);
      limb([[-1.04,.56,0],shoulder,[-1.09,-.12,0]],[.12,.163,.15]);
      if(organs) {
        s.oval([.05,.165,d*.565],[.851,.4+breath,.341+breath],'#cd7169',.17,-.226);
        for(let n=0;n<4;n++) {
          const x=.192*n-.19, y=.112-.056*n;
          s.line([[-.538,.29,d*.76],[x,y,d*.885],[x+.17,y+.217,d*.852]],'#a34c47',.017,{bias:.19});
          s.line([[x,y,d*.885],[x+.134,y-.137,d*.857]],'#a34c47',.012,{bias:.19});
        }
      }
    }
  }
  if(skin) {
    s.oval([-.22,-.022,0],[1.562,.697+breath,.864],'#dccf93',.01,-.18);
    s.oval([-.032,.33,0],[1.861,.822+breath,.96],olive,.074,-.229);
    for(const d of [-1,1]) {
      s.line(path(18,u=>[-1.19+u*2.418,.75-u*.604+.117*Math.sin(3.14*u),d*(.778+.109*Math.sin(4*u))]),'#e5ce87',.05,{bias:.16});
      for(let k=0;k<49;k++) {
        const x=-1.056+(k%13)*.173, a=k*2.093;
        const radius=Math.sqrt(1-(x/1.86)**2);
        const y=.33-.23*x+.81*radius*Math.sin(a), z=.928*radius*Math.cos(a);
        const r=.059+.034*Math.sin(k*7);
        if(y>.175 && z>0) s.oval([x,y,d*z],[r*1.42,r*.574,r],dark,.061);
      }
    }
  } else {
    for(let k=0;k<=9;k++) {
      const x=-1.21+.248*k, y=.72-.023*k-.004*k*k;
      s.rod([x,y,.27],[x,y,-.27],.071,bone);
      s.ball([x,y,0],.156,bone);
      s.rod([x,y,0],[x+.249,y-.05,0],.091,bone);
    }
    if(organs) {
      const beat=.02*Math.sin(t*7);
      s.rod([-.599,.226,0],[-.492,-.119,0],.244+beat,'#c84843',1.08,.089);
      for(const d of [-1,1]) {
        s.oval([-.615,.35,d*.126],[.191,.138+beat,.153],red,1.18);
        s.line(path(25,u=>[-.63+.62*u,.38+.16*Math.sin(Math.PI*u),d*(.14+.491*u)]),d>0?red:blue,.051,{bias:1.11});
      }
    }
  }
  const head=skin?olive:bone;
  s.oval([-1.648,.39,0],[.969,.389,.893],skin?'#ded29d':bone,.026,.104);
  s.oval([-1.619,.784,0],[1.09,.501,.941],head,.084,.143);
  s.oval([-2.17,.67,0],[.625,.254,.667],head,.091,.142);
  for(const d of [-1,1]) {
    s.oval([-1.721,1.047,d*.584],[.471,.391,.37],head,.089);
    s.ball([-1.798,1.138,d*.759],.298,'#5d4325',1,.132);
    s.ball([-1.88,1.15,d*.855],.253,gold,1,.17);
    s.oval([-1.989,1.167,d*.996],[.193,.107,.132],'#171b19',.217);
    s.ball([-2.048,1.242,d*1.045],.038,'#f6f4ec',1,.296);
    s.oval([-1.144,.841,d*.871],[.205,.191,.046],skin?'#756538':'#b8ad94',.105);
    s.oval([-1.149,.841,d*.89],[.145,.138,.042],skin?'#a99f5b':bone,.138);
    s.oval([-2.561,.79,d*.248],[.069,.045,.04],dark,.135);
    s.line(path(32,u=>[-2.694+1.655*u,.496-.124*Math.sin(Math.PI*u),d*.889*Math.sin(1.96*u)]),'#834537',.03,{bias:.307});
    if(!skin) {
      s.line(path(40,u=>[-1.57+2.684*u,.634-.647*u+.23*Math.sin(3.13*u),d*(.81-.184*u)]),'#bd802f',.023,{bias:.262});
      s.line([[-1.188,.574,d*.725],[-.89,.07,d*1.037],[-.663,-.437,d*1.361],[-1.554,-1.327,d*1.863]],'#d69736',.02,{bias:.134});
    }
  }
}
