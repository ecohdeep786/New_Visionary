// Small stage properties shared by the literature and social science scenes.
// All parts are built in local 3D coordinates, including the hinged and rolling parts.
import { TAU, path, ink, copper, red, blue, teal, gold } from './lessonProjection.js';

const oak='#ae7143', clay='#ce7048', ivory='#fff5db', moss='#639957', lilac='#8a76c5', ice='#b0e0fc';
const dots=(n,fn)=>{for(let i=0;i<n;i++) fn(i);};
const sides=[-1,1];
export function property(s,name,x,y,z,scale,phase,t) {
  const p=(a,b,c)=>[x+a*scale,y+b*scale,z+c*scale];
  const block=(a,b,c,w,h,d,color,alpha=1)=>s.box(p(a,b,c),[w,h,d].map(n=>n*scale),color,{radius:.043*scale,alpha});
  const orb=(a,b,c,r,color)=>s.ball(p(a,b,c),r*scale,color);
  const stick=(a,b,c,u,v,w,r,color='steel')=>s.rod(p(a,b,c),p(u,v,w),r*scale,color);
  const hoop=(a,b,c,r,color,plane='xy',width=.05)=>s.ring(r*scale,p(a,b,c),color,width*scale,plane);
  const oval=(a,b,c,u,v,w,color,tilt=0)=>s.oval(p(a,b,c),[u*scale,v*scale,w*scale],color,0,tilt);
  const sway=Math.sin(t*1.7), spin=t*1.5;
  function legs(width,height,depth) {
    for(const a of sides) for(const b of sides) stick(a*width,0,b*depth,a*width,height,b*depth,.055,oak);
  }
  function sheet(h,c,color) {
    block(0,h,c,1.22,.15,.86,ivory);
    for(const d of sides) block(0,h+d*.087,c,1.29,.034,.91,color);
    block(-.61,h,c,.072,.17,.91,color);
  }
  function hut(w,wall,roof) {
    block(0,.51,0,w,1,.95,wall);
    for(const d of sides) s.face([p(0,1.54,-.61),p(0,1.54,.61),p(d*w*.6,.94,.61),p(d*w*.6,.94,-.61)],roof);
    for(const d of sides) s.face([p(0,1.54,d*.49),p(w*.5,1,d*.49),p(-w*.5,1,d*.49)],wall);
    block(-.21,.38,.5,.33,.74,.06,oak);
    block(.28,.6,.51,.29,.3,.08,ice);
    orb(-.135,.39,.55,.028,gold);
  }
  switch(name) {
    case 'clock':
      block(0,.1,0,1,.16,.53,oak);
      stick(0,.1,0,0,1,0,.1,'brass');
      oval(0,1.08,0,.81,.81,.17,ivory);
      hoop(0,1.08,.13,.79,copper,'xy',.085);
      dots(12,k=>orb(.65*Math.sin(k*TAU/12),1.08+.65*Math.cos(k*TAU/12),.175,.034,ink));
      stick(0,1.08,.191,-.34,1.3,.191,.04,ink);
      stick(0,1.08,.193,.54*Math.sin(spin),1.08+.54*Math.cos(spin),.193,.023,red);
      orb(0,1.08,.2,.066,gold);
      break;
    case 'board':
      for(const d of sides) stick(d*.66,0,0,d*.51,1.85,0,.062,oak);
      block(0,1.24,0,1.96,1.32,.153,oak);
      block(0,1.24,.091,1.8,1.17,.04,'#265950');
      block(0,.58,.155,1.91,.095,.27,oak);
      s.label(p(0,1.32,.14),'Aa',.56*scale,ivory);
      stick(-.55,.681,.25,-.3,.681,.25,.045,ivory);
      break;
    case 'bench': case 'desk': case 'chair': {
      const chair=name==='chair', h=name==='desk'?.84:.54;
      legs(chair?.42:.72,h,.33);
      block(0,h,0,chair?1.03:1.7,.13,.87,oak);
      if(name==='desk') {block(0,.71,-.21,1.6,.34,.36,oak);sheet(.99,0,teal);}
      else {
        for(const d of sides) stick(d*(chair?.4:.67),h,-.34,d*(chair?.4:.67),1.47,-.48,.05,oak);
        for(const j of [1,1.31]) block(0,j,-.415,chair?1.04:1.74,.23,.122,oak);
      }
      break;
    }
    case 'books': case 'notebook':
      dots(name==='books'?4:2,k=>sheet(k*.227+.127,(k%2)*.083,[teal,red,blue,gold][k]));
      stick(.27,.2,.66,.79,1.41,.2,.053,'brass');
      break;
    case 'glass':
      for(const d of sides) {
        stick(d*.61,.32,0,d*.61,1.48,0,.062,'brass');
        stick(d*.78,.1,0,d*.42,.1,0,.092,'brass');
      }
      oval(0,1.23,0,.615,.806,.091,ice);
      stick(-.19,1.36,.1,.16,1.72,.1,.036,ivory);
      stick(-.23,1.18,.1,.09,1.51,.1,.023,ivory);
      break;
    case 'sack':
      oval(0,.67,0,.68,.71,.56,'#c89964');
      stick(0,1.12,0,0,1.46,0,.24,oak);
      hoop(0,1.26,0,.251,ink,'xz');
      orb(.12,1.56,0,.17,teal);orb(-.14,1.53,0,.14,ivory);
      break;
    case 'bangles':
      stick(0,.13,0,0,1.62,0,.25,oak);
      dots(10,j=>hoop(0,.125+j*.14,0,.455,[red,gold,blue,teal][j%4],'xz',.085));
      break;
    case 'ring':
      hoop(0,.75,0,.66,gold,'xy',.17);
      orb(0,1.47,0,.236,ice);
      break;
    case 'rope': case 'braid':
      dots(3,j=>{
        const strand=u=>p(Math.sin(9*u+j*TAU/3)*.161,1.95-u*1.7,Math.cos(9*u+j*TAU/3)*.156);
        dots(21,k=>s.rod(strand(k/21),strand((k+1)/21),.088*scale,name==='braid'?['#523929',oak,'#775036'][j]:[red,ivory,blue][j]));
      });
      hoop(0,.31,0,.242,red,'xz',.07);
      break;
    case 'needle':
      stick(-.28,.13,0,.287,1.81,0,.036,'silver');
      hoop(.318,1.884,0,.085,ink,'xy',.031);
      s.line(path(29,u=>p(.318+.646*Math.sin(u*6),1.884-1.66*u,.38*Math.cos(u*6))),red,.026);
      break;
    case 'scissors':
      for(const d of sides) {
        hoop(d*.31,.32,0,.226,red,'xy',.082);
        stick(d*.23,.45,0,0,.91,0,.066);
        s.rod(p(0,.91,0),p(-d*(.3+.08*sway),1.93,0),.126*scale,'silver',0,.016);
      }
      orb(0,.91,.062,.12,gold);
      break;
    case 'door': case 'gate': {
      for(const d of sides) {
        stick(d*.75,.05,0,d*.75,1.85,0,.076,oak);
        orb(d*.75,1.95,0,.108,gold);
      }
      const angle=.32+phase*.49+.085*sway;
      const hinge=(u,v)=>p(-.735+u*Math.cos(angle),v,u*Math.sin(angle));
      for(const h of [.37,1.29]) s.rod(hinge(0,h),hinge(1.43,h),.066*scale,oak);
      dots(7,k=>s.rod(hinge(k*.227,.16),hinge(k*.227,1.64),.062*scale,teal));
      break;
    }
    case 'latch':
      block(0,.14,0,1.72,.24,1.18,oak);
      for(const d of sides) {
        stick(-.72,.34,d*.43,-.72,1.34,d*.43,.057);
        stick(.72,.34,d*.43,.72,1.34,d*.43,.057);
        stick(-.72,1.34,d*.43,.72,1.34,d*.43,.055);
        dots(4,j=>stick(-.45+j*.3,.25,d*.43,-.45+j*.3,1.34,d*.43,.021));
      }
      stick(-.72,1.34,.43,-.72,1.34,-.43,.055);stick(.72,1.34,.43,.72,1.34,-.43,.055);
      stick(-.67,1.42,0,.6,1.42,0,.054,'brass');
      break;
    case 'fruit': case 'bait':
      block(0,.173,0,1.48,.34,.94,oak);
      dots(8,k=>orb((k%4-1.5)*.328,.45+Math.floor(k/4)*.206,k%2?.14:-.11,.216,[red,gold,moss][k%3]));
      break;
    case 'field':
      block(0,.146,0,1.67,.29,1.38,oak);
      dots(9,k=>{
        const a=(k%3-1)*.45,c=(Math.floor(k/3)-1)*.45;
        stick(a,.24,c,a,1.16+.1*Math.sin(k),c,.025,moss);
        for(const d of sides) oval(a+d*.124,.78,c,.254,.088,.119,moss,d*.71);
        orb(a,1.19+.1*Math.sin(k),c,.15,lilac);
      });
      break;
    case 'scales':
      block(0,.13,0,1.12,.24,.71,ink);
      stick(0,.27,0,0,1.87,0,.061,'brass');
      for(const d of sides) {
        const h=1.69+d*(.17*(1-phase)+.049*sway);
        stick(0,1.69,0,d*.68,h,0,.046,'brass');
        for(const b of sides) stick(d*.68,h,0,d*.68,h-.65,b*.35,.016,oak);
        oval(d*.68,h-.65,0,.41,.105,.41,gold);
      }
      break;
    case 'lamp': case 'mic':
      oval(0,.08,0,.51,.1,.51,ink);
      stick(0,.1,0,0,1.4,0,.061);
      if(name==='lamp'){
        stick(-.48,1.54,-.23,.26,1.4,.29,.348,ink);
        orb(.31,1.39,.31,.306,gold);
        s.ball(p(.31,1.39,.31),.49*scale,gold,.17);
      } else {
        oval(0,1.54,0,.355,.55,.32,ink);
        dots(5,j=>stick(-.249,1.33+j*.114,.272,.249,1.33+j*.114,.272,.019,'silver'));
      }
      break;
    case 'building': case 'factory':
      hut(1.46,ivory,name==='factory'?ink:clay);
      if(name==='factory') block(.48,1.35,-.25,.33,1.39,.34,clay);
      break;
    case 'stall':
      legs(.69,.73,.35);block(0,.71,0,1.7,.13,.87,oak);
      for(const d of sides) stick(d*.75,.71,-.2,d*.75,1.72,-.2,.053,oak);
      dots(7,k=>{block((k-3)*.26,1.8,0,.266,.12,1.21,k%2?red:ivory);block((k-3)*.26,1.67,.56,.266,.27,.1,k%2?red:ivory);});
      dots(4,j=>orb((j-1.5)*.34,.96,.15,.17,[gold,moss,red,gold][j]));
      break;
    case 'football':
      orb(0,.78,0,.705,ivory);orb(0,.78,.621,.202,ink);
      dots(5,k=>orb(.521*Math.sin(k*TAU/5),.78+.521*Math.cos(k*TAU/5),.351,.163,ink));
      break;
    case 'car':
      block(0,.555,0,1.91,.545,1,red);
      block(-.092,.95,0,1.14,.48,.9,ice);
      block(-.092,1.22,0,1.23,.128,.94,red);
      for(const d of sides) for(const b of sides){
        oval(d*.63,.34,b*.478,.329,.329,.1,ink);
        oval(d*.63,.34,b*.554,.16,.16,.06,ivory);
      }
      break;
    case 'tree': case 'sprout':
      stick(0,0,0,0,1.08,0,.121,oak);
      if(name==='tree'){
        for(const d of sides) oval(.31*d,1.345,0,.46,.671,.48,moss,-d*.4);
        oval(0,1.671,0,.53,.699,.515,'#729f46');
      } else for(const d of sides) oval(.32*d,1.01,0,.55,.213,.2,moss,d*.57);
      break;
    case 'sun':
      orb(0,1.1,0,.59,gold);
      dots(10,k=>{const a=TAU*k/10+spin*.19;stick(.76*Math.cos(a),1.1+.76*Math.sin(a),0,.988*Math.cos(a),1.1+.988*Math.sin(a),0,.037,gold);});
      break;
    case 'fountain':
      oval(0,.188,0,.83,.22,.83,blue);
      stick(0,.24,0,0,.93,0,.134,'silver');
      dots(6,j=>{
        const a=j*TAU/6;
        const jet=u=>p(.687*u*Math.cos(a),.92+3.4*u-4.03*u*u,.687*u*Math.sin(a));
        s.line(path(20,jet),ice,.041);s.ball(jet((t*.8)%1),.078*scale,blue);
      });
      break;
    case 'stripe': case 'toy':
      if(name==='stripe') hoop(0,.99,0,1.01,oak,'xy',.091);
      oval(0,.86,0,.691,.29,.284,gold);
      for(const d of sides) {
        stick(.44*d,.74,.029,.49*d,.336,.068,.111,gold);
        orb(.597+.161*d,1.31,0,.11,oak);
      }
      orb(.588,1.104,0,.296,gold);orb(.688,1.14,.239,.034,ink);
      dots(4,j=>stick(-.365+j*.2,1.081,.18,-.285+j*.2,.86,.266,.041,ink));
      stick(-.61,.84,0,-.847,1.26,0,.039,gold);
      break;
    case 'tunnel':
      for(const d of sides) stick(d*.681,.113,0,d*.681,1.12,0,.142,clay);
      dots(12,j=>{
        const arch=a=>p(.686*Math.cos(a),1.118+.686*Math.sin(a),0);
        s.rod(arch(j*Math.PI/12),arch((j+1)*Math.PI/12),.14*scale,clay);
      });
      dots(5,j=>block(0,.059,(j-2)*.391,1.21,.078,.134,oak));
      for(const d of sides) stick(d*.37,.1,-.96,d*.37,.1,.96,.043);
      break;
    case 'ticket':
      block(0,.8,0,1.81,.995,.13,'#eec889');
      dots(6,k=>orb(.37,.41+.159*k,.077,.035,ivory));
      s.label(p(-.186,.801,.08),'1894',.342*scale,ink);
      break;
    case 'crown':
      hoop(0,.33,0,.642,gold,'xz',.165);
      dots(8,k=>{
        const tip=u=>p(.847*Math.cos(u),1.45,.847*Math.sin(u));
        const low=u=>p(.646*Math.cos(u),.34,.646*Math.sin(u));
        const a=k*TAU/8, b=a+TAU/8;
        s.face([low(a),low(b),tip((a+b)/2)],gold);s.ball(tip((a+b)/2),.076,red);
      });
      break;
    case 'tally':
      dots(5,k=>stick(-.61+k*.294,.38,0,-.61+k*.294,1.54,0,.064,oak));
      stick(-.82,.56,.086,.788,1.34,.086,.052,copper);
      break;
    case 'ice':
      dots(5,k=>block(0,k*.25+.14,0,1.8-.19*k,.237,1.42-.115*k,k%2?ice:ivory));
      break;
    case 'boat':
      oval(0,.31,0,.963,.31,.38,copper);
      stick(0,.34,0,0,1.99,0,.038,oak);
      s.face([p(.05,1.9,0),p(.05,.66,0),p(.823,.66,0)],ivory);
      s.face([p(-.06,1.58,0),p(-.84,.641,0),p(-.06,.641,0)],teal);
      break;
    case 'plankton':
      dots(8,k=>{
        const a=(k-3.5)*.181,b=1.03+.39*Math.sin(2*k+spin);
        oval(a,b,.28*Math.cos(k),.118,.217,.092,teal,k);
      });
      break;
    case 'ladder':
      for(const d of sides) stick(d*.47,.05,.45,d*.47,2.23,-.25,.054,oak);
      dots(6,j=>stick(-.45,.25+j*.339,.39-j*.108,.45,.25+j*.339,.39-j*.108,.039,oak));
      break;
    case 'parcel':
      block(0,.47,0,1.01,.891,.87,'#d8a66b');
      block(0,.47,0,.132,.92,.902,red);
      block(0,.47,0,1.02,.937,.126,red);
      for(const d of sides) hoop(d*.17,1.05,0,.168,red,'xy',.031);
      break;
    case 'pool': case 'sea': case 'lane': case 'shore':
      block(0,.126,0,1.98,.242,1.74,name==='shore'?'#dfc086':ice);
      dots(5,j=>s.line(path(17,u=>p(-.91+u*1.813,.28+.055*Math.sin(spin+j+u*6),j*.319-.59)),j%2?blue:ivory,.041));
      if(name==='pool') for(const d of sides) stick(d*.338,.229,-.68,d*.338,1.03,-.68,.044);
      if(name==='lane') for(const d of sides) dots(7,k=>orb(k*.285-.842,.365,d*.564,.074,k%2?red:ivory));
      break;
    default: throw Error('Unknown scene component '+name);
  }
}
