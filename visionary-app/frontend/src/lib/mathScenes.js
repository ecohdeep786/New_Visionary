import { TAU, mix, path, red, blue, teal, gold, copper } from './lessonProjection.js';

// All coordinates are world coordinates. Each animated point follows the same
// function or construction as the static model shown with motion reduced.
const swing = t => (1 - Math.cos(1.55 * t)) / 2;
const point = (s, at, color = gold, r = .126) => s.ball(at, r, color, 1, .46);
const trace = (s, t, a, b) => point(s, mix(a, b, swing(t)), gold, .084);
const circlePoint = (c, r, a) => [c[0] + r * Math.cos(a), c[1] + r * Math.sin(a), c[2]];
function arc(s, c, r, a, b, color, size = .045) {
  s.line(path(56, u => circlePoint(c, r, a + u * (b - a))), color, size, { bias: .2 });
}

// A unit grid, with positive axes in front of the back plate. Scales stay
// fixed across all three settings of the same experiment.
function grid(s, x0, x1, y0, y1, xLabel = 'x', yLabel = 'y') {
  const p = (x, y, z = 0) => [(x - x0) * 6.4 / (x1 - x0) - 3.2, (y - y0) * 3.66 / (y1 - y0) - 1.83, z];
  s.face([p(x0,y0,-.19), p(x1,y0,-.19), p(x1,y1,-.19), p(x0,y1,-.19)], blue, { alpha: .055 });
  const rule = (a, b) => s.line([a,b], s.guide, .014, { opacity: .43 });
  for (let x = Math.ceil(x0); x <= x1; x++) rule(p(x,y0,-.12), p(x,y1,-.12));
  for (let y = Math.ceil(y0); y <= y1; y++) rule(p(x0,y,-.12), p(x1,y,-.12));
  s.arrow(p(x0,0), p(x1,0), s.text, .023);
  s.arrow(p(0,y0), p(0,y1), s.text, .023);
  s.label(p(x1 + .28,0), xLabel, .27);
  s.label(p(0,y1 + (y1-y0)*.082), yLabel, .27);
  return p;
}

function continuity(s, i, t) {
  const p = grid(s, -2.4, 2.4, -.7, 4.4);
  const f = x => p(x, i === 1 ? Math.abs(x) : x * x);
  const edge = i === 1 ? 2.3 : 2;
  for (const side of [-1,1]) {
    const curve = u => f(side * (edge * (1 - u) + (i ? 0 : .108) * u));
    s.line(path(60, curve), blue, .065);
    point(s, curve(.92 * swing(t + .8)), teal, .096);
  }
  const origin = p(0,0);
  if (!i) {
    s.ring(.143, origin, blue, .04, 'xy');
    point(s, p(0,1), red);
    s.mark('Missing point', origin);
    s.mark('Function value', p(0,1));
    s.line([p(0,1),p(.52,2.02)],red,.018,{dash:true});
    s.label(p(.72,2.38), 'f(0) = 1', .25);
  } else {
    for (const side of [-1,1]) {
      const tip = p(side * 1.66, i === 1 ? 1.66 : 0);
      s.rod(origin, tip, .035, copper, .24);
      s.mark(side < 0 ? 'Left slope' : 'Right slope', tip);
      s.label(p(side * 1.65, i === 1 ? 2.16 : .46), i === 1 ? side : 0, .32);
    }
    point(s, origin);
  }
}

function integral(s, i, t) {
  const p = grid(s, -.25, 2.35, -.52, 4.48);
  const n = 2 ** i, dx = 2 / n;
  for (let k = 0; k < n; k++) {
    const x = (k + .5) * dx, height = x * x;
    const center = p(x, height / 2, -.24);
    s.box(center, [p(dx,0)[0] - p(0,0)[0] - .018, p(0,height)[1] - p(0,0)[1], .42],
      k % 2 ? blue : teal, { alpha: .65, edge: s.guide });
    point(s, p(x,height), gold, .093);
  }
  const curve = u => p(2 * u, 4 * u * u);
  s.line(path(80, curve), copper, .056, { bias: .9 });
  point(s, curve(swing(t)), red, .091);
  s.mark('Midpoint height', p(2 - dx / 2, (2 - dx / 2) ** 2));
  s.mark('Strip width', p(dx / 2,0));
  s.label(p(2,-.43), '2');
  s.label(p(.45,3.65), 'y = x²', .32);
}

function bounded(s, i, t) {
  const p = grid(s, -.2, 2.3, -.5, 4.4);
  const end = [.5,1,2][i];
  const upper = x => p(x,2 * x);
  const lower = x => p(x,x * x);
  for (let k = 0; k < 40; k++) {
    const a = end * k / 40, b = end * (k + 1) / 40;
    s.face([lower(a), lower(b), upper(b), upper(a)], teal, { alpha: .56 });
  }
  s.line([upper(0), upper(2)], blue, .06, { bias: .25 });
  s.line(path(68, u => lower(2 * u)), copper, .06, { bias: .25 });
  const cut = end * (.22 + .58 * swing(t));
  s.rod(lower(cut), upper(cut), .043, gold, .34);
  s.line([p(end,0), upper(end)], s.text, .023, { dash: true });
  s.label(p(end,-.42), end);
  for (const x of [0,2]) point(s, upper(x), blue, .095);
  s.mark('Upper boundary', upper(1.35));
  s.mark('Lower boundary', lower(1.07));
  s.mark('Area slice', mix(upper(cut), lower(cut), .5));
}

function growth(s, i, t) {
  const p = grid(s, -.25, 1.25, -.35, 3.4);
  const k = i - 1;
  const segment = (x, y, dx, color, size) =>
    s.line([p(x - dx, y - k * y * dx), p(x + dx, y + k * y * dx)], color, size, { bias: .19 });
  for (let col = 0; col <= 6; col++) {
    for (let row = 1; row <= 6; row++) segment(col / 6,row / 2,.046,s.guide,.022);
  }
  const at = x => p(x, Math.exp(k * x));
  s.line(path(66, at), blue, .066);
  const x = .12 + .76 * swing(t + 1);
  segment(x, Math.exp(k*x), .13, copper, .052);
  point(s, at(0), teal);
  point(s, at(x));
  point(s, at(1), blue);
  s.line([p(1,0), at(1)], blue, .024, { dash: true });
  s.label(p(1,-.32), '1');
  s.label(p(.34,3.71), 'y′ = ky', .32);
  s.mark('Initial value', at(0));
  s.mark('Local slope', at(x));
  s.mark('Solution at one', at(1));
}

function space(s, i, t) {
  const p = (x,y,z) => [(x - 2) * .87, (z - 1) * .87, (2 - y) * .87];
  const o = p(0,0,0), a = p(4,0,0), b = p(4,4,0), c = p(4,4,2);
  const end = [a,b,c][i];
  s.shadow(p(2,2,-.18),3.4,.6);
  for (let k = 0; k <= 4; k++) {
    s.line([p(k,0,0),p(k,4,0)], s.guide, .016);
    s.line([p(0,k,0),p(4,k,0)], s.guide, .016);
  }
  for (const [axis, label] of [[p(4.95,0,0),'x'],[p(0,4.95,0),'y'],[p(0,0,3.1),'z']]) {
    s.arrow(o,axis,s.text,.026);
    s.label(mix(o,axis,1.09),label,.31);
  }
  if (i > 0) {
    s.face([o,a,b], teal, { alpha: .24 });
    s.rod(a,b,.042,teal);
    s.label(p(4.29,2,0),'4');
  }
  if (i === 2) {
    s.face([o,b,c], blue, { alpha: .32 });
    s.line([o,b], s.text, .025, { dash:true });
    s.rod(b,c,.044,copper);
    s.label(p(4.32,4,1),'2');
    s.line([c,p(0,4,2),p(0,0,2)], s.guide, .025, { dash:true });
  }
  s.label(p(2,0,-.36),'4');
  s.arrow(o,end,blue,.062,.12);
  point(s, o, teal, .11);
  point(s, end, gold, .15);
  trace(s,t,o,end);
  s.mark('Starting point',o);
  s.mark('Point in space',end);
  if (i === 2) s.mark('Base diagonal', mix(o,b,.54));
}

function euclid(s, i, t) {
  // Each row has its own scale. Within a row, the blocks represent exact lengths.
  const [a,b] = [[84,30],[30,24],[24,6]][i];
  const q = Math.floor(a / b), r = a % b, scale = 6.6 / a;
  const left = -3.3, y = .38;
  s.shadow([0,-1.75,0],3.89,.36);
  s.rod([left,1.41,0],[-left,1.41,0],.034,'steel');
  for (const x of [left,-left]) s.ball([x,1.41,0],.079,blue);
  s.label([0,1.82,0],a,.36);
  for (let k = 0; k < q + Number(r !== 0); k++) {
    const size = k < q ? b : r, x = left + (b*k + size/2)*scale;
    s.box([x,y,0],[scale*size-.035,1.18,.98],k < q ? (k%2 ? teal : blue) : copper,{radius:.06});
    s.label([x,y,.53],size,.39,'#ffffff');
  }
  const from = [left,-.47,.42], to = [-left,-.47,.42];
  s.line([from,to],s.guide,.025,{ dash:true });
  trace(s,t,from,to);
  s.label([0,-1.14,0],a+' = '+q+' × '+b+' + '+r,.373);
  s.mark('Divisor block',[left + b * scale/2,y,.5]);
  if (r) s.mark('Remainder',[-left - r*scale/2,y,.5]);
  else s.mark('Exact division',[0,1.41,0]);
}

function primes(s, i, t) {
  const root = [0,1.63,-.46], white = '#ffffff';
  const node = (value, p, prime = false) => {
    s.ball(p,.425,prime ? teal : blue);
    s.label([p[0],p[1]-.02,p[2]+.43],value,.335,white);
  };
  const branch = (a,b,active) => {
    s.rod(a,b,.039,'steel',-.48);
    if (active) trace(s,t,a,b);
  };
  node(60,root);
  for (const side of [-1,1]) {
    const middle = [1.88 * side,.24,0];
    branch(root,middle,i === 0);
    node(side < 0 ? 6 : 10,middle);
    if (i) for (const sign of [-1,1]) {
      const leaf = [middle[0] + sign * .87,-1.05,.36];
      const value = sign < 0 ? 2 : side < 0 ? 3 : 5;
      branch(middle,leaf,true);
      node(value,leaf,true);
      if (i === 2 && value === 2) s.ring(.522,leaf,gold,.044,'xy');
    }
  }
  s.mark('Composite number',root);
  s.mark(i ? 'Prime factor' : 'Factor pair',i ? [-2.75,-1.05,.36] : [1.88,.24,0]);
  s.label([0,-1.95,0],['60 = 6 × 10','60 = 2 × 3 × 2 × 5','60 = 2² × 3 × 5'][i],.31);
}

function polynomial(s, i, t) {
  const p = grid(s, -2,3,-3,4.5);
  const f = x => (x + 1)*(x - 2);
  const curve = u => { const x = -2 + 5*u; return p(x,f(x)); };
  s.line(path(80,curve), blue, .069);
  const x = [-1,0,2][i], pt = p(x,f(x));
  s.line([p(x,0),pt], copper, .046,{dash:true,bias:.1});
  for (const root of [-1,2]) {
    point(s,p(root,0),teal,.108);
    s.label(p(root,-.64),root);
  }
  point(s,pt,gold,.165);
  point(s,curve(swing(t)),red,.073);
  s.mark('Selected value',pt);
  s.mark('Polynomial curve',p(-1.72,f(-1.72)));
  s.label(p(1.38,5.11),'(x + 1)(x − 2)',.32);
}

function quadratic(s, i, t) {
  const p = grid(s,-2.7,2.7,-1.66,4.5);
  const c = 1 - i, edge = Math.sqrt(4 - c);
  const curve = u => { const x = (2*u - 1)*edge; return p(x,x*x + c); };
  s.line(path(80,curve), blue, .068);
  point(s, curve(swing(t)), gold, .099);
  point(s, p(0,c), copper, .127);
  if (i === 2) for (const x of [-1,1]) {
    point(s,p(x,0),teal);
    s.label(p(x,-.57),x);
  }
  s.label(p(1.43,5.01),['x² + 1','x²','x² − 1'][i],.297);
  s.mark('Vertex',p(0,c));
  s.mark('Horizontal axis',p(-2,0));
}

function pair(s, i, t) {
  const p = grid(s,-2,3,-2,4);
  const a = p(-2,-1), b = p(3,4);
  const [c,d] = [[p(-1,4),p(3,0)],[p(-1,-2),p(3,2)],[a,b]][i];
  s.line([a,b],blue,i === 2 ? .118 : .071);
  s.line([c,d],copper,.061,{bias:.12,dash:i === 2});
  if (!i) point(s,p(1,2),gold,.147);
  trace(s,t,c,d);
  s.mark('First equation',mix(a,b,.17));
  s.mark('Second equation',mix(c,d,.76));
  if (!i) s.mark('Common solution',p(1,2));
}

function progression(s, i, t) {
  const n = [1,3,5][i];
  const pos = k => [-2.72+1.36*k, -1.8+.263*(2+3*k),0];
  s.shadow([0,-1.91,0],3.9,.44);
  for (let k=0; k<5; k++) {
    const [x,y] = pos(k), value = 2+3*k;
    for (let j=0; j<value; j++) {
      s.box([x,-1.8+.263*(j+.5),0],[.86,.237,.8],k===n-1 ? teal : blue,{alpha:k<n ? 1 : .14,radius:.026});
    }
    s.label([x,y+.24,0],value,.29);
    if (k > 1 && k < n) s.line([pos(k-1),pos(k)],teal,.025,{dash:true,bias:.55});
  }
  const end = pos(n-1);
  const bottom = [-2.035,pos(0)[1],.48], top = [-2.035,pos(1)[1],.48];
  s.line([pos(0),bottom,top,pos(1)],copper,.039,{bias:.61});
  s.label([-2.035,top[1]+.25,.48],'+3',.29);
  trace(s,t,[end[0],-1.8,.48],[end[0],end[1],.48]);
  s.mark('First term',pos(0));
  s.mark('Common difference',mix(bottom,top,.5));
  if (i) s.mark('Selected term',end);
}
function similar(s, i, t) {
  const scale = 1 + i/2;
  const triangle = (x,unit,color) => {
    const a = [x,-1.62,0], b=[x+4*unit,-1.62,0], c=[x,-1.62+3*unit,0];
    s.face([a,b,c],color,{alpha:.22});
    s.line([a,b,c,a],color,.054);
    s.line([[x,-1.37,0],[x+.25,-1.37,0],[x+.25,-1.62,0]],s.text,.022);
    s.label([x+unit*2,-1.91,0],Number((unit*8).toFixed(1)));
    s.label([x-.27,-1.62+unit*1.5,0],Number((unit*6).toFixed(1)));
    const mid=mix(b,c,.5);
    s.label([mid[0]+.2,mid[1]+.24,0],Number((unit*10).toFixed(1)));
    trace(s,t,b,c);
    return mid;
  };
  s.shadow([0,-1.82,0],3.9,.29);
  const a=triangle(-3.54,.5,blue), b=triangle(-.65,.5*scale,teal);
  s.mark('Original triangle',a);
  s.mark('Similar triangle',b);
  s.label([-2.15,1.27,0],'× '+scale,.417);
}

function distance(s, i, t) {
  const p=grid(s,-2,8,-1,4.72);
  const a=p(1,1), b=p(5,4), right=p(5,1);
  s.face([a,b,right],blue,{alpha:.16});
  s.line([a,right,b],teal,.057);
  s.rod(a,b,.036,blue,.11);
  for (const [at,text] of [[a,'A'],[b,'B']]) {
    point(s,at,blue);
    s.label([at[0]-.26,at[1]+.22,0],text,.291);
  }
  s.label(p(3,.47),'4');
  s.label(p(5.42,2.5),'3');
  const pos=[mix(a,right,.5),mix(right,b,.5),mix(a,b,.5)][i];
  const [from,to]=[[a,right],[right,b],[a,b]][i];
  s.rod(from,to,.051,copper,.18);
  trace(s,t,from,to);
  if (i===2) s.label(p(2.65,3),'5',.338);
  s.mark('Selected length',pos);
  s.mark('Right angle',right);
}

function ratios(s, i, t) {
  const a = [-2,-1.67,0], angle = (i+2)*TAU/24;
  const c = circlePoint(a,4,angle), b = [c[0],a[1],0];
  s.face([a,b,c],teal,{alpha:.19});
  s.line([a,b],teal,.077);
  s.line([b,c],copper,.077);
  s.line([a,c],blue,.077);
  s.line([[b[0]-.29,a[1],0],[b[0]-.29,a[1]+.29,0],[b[0],a[1]+.29,0]],s.text,.021);
  arc(s,a,.68,0,angle,blue,.035);
  s.label(circlePoint(a,1.18,angle/2),(30+15*i)+'°',.27);
  const mid=mix(a,c,.5);
  s.label([mid[0]-.21,mid[1]+.26,0],'2',.285);
  s.label([(a[0]+b[0])/2,a[1]-.28,0],['√3','√2','1'][i],.303);
  s.label([b[0]+.33,(b[1]+c[1])/2,0],['1','√2','√3'][i],.303);
  point(s,c);
  trace(s,t,b,c);
  s.mark('Opposite side',mix(b,c,.55));
  s.mark('Adjacent side',mix(a,b,.63));
  s.mark('Hypotenuse',mid);
}

function elevation(s, i, t) {
  const angle=(30+15*i)*TAU/360, h=3.09;
  const foot=[2.58,-1.61,0], top=[foot[0],foot[1]+h,0], eye=[foot[0]-h/Math.tan(angle),foot[1],0];
  s.shadow([0,-1.86,0],4,.48);
  s.box([0,-1.81,0],[7.44,.23,1.7],'silver',{radius:.05});
  s.box([foot[0]+.38,foot[1]+h/2,0],[.76,h,.81],blue,{radius:.04});
  for (let row=0; row<5; row++) s.box([2.96,-1.25+row*.58,.41],[.39,.25,.047],'#b8e1fa',{radius:.025});
  s.rod(eye,foot,.031,teal);
  s.rod(foot,top,.038,copper,.12);
  s.line([eye,top],blue,.045,{dash:true});
  point(s,eye,teal,.156);
  point(s,top,gold);
  arc(s,eye,.674,0,angle,copper,.033);
  s.label(circlePoint(eye,1.137,angle/2),(30+15*i)+'°',.272);
  s.label([3.56,.03,0],'6',.34);
  trace(s,t,eye,top);
  s.mark('Angle of elevation',eye);
  s.mark('Line of sight',mix(eye,top,.55));
  s.mark('Tower height',mix(foot,top,.57));
}

function tangent(s, i, t) {
  const o=[-1.03,0,0], r=1.76, d=r*[2,3,5][i]/3, a=[o[0]+d,0,0];
  s.ring(r,o,blue,.061,'xy');
  s.line([o,a],s.text,.028,{dash:true});
  for (const sign of i===1 ? [1] : i ? [-1,1] : []) {
    const hit=circlePoint(o,r,sign*Math.acos(r/d));
    const n = mix(o,hit,1/r).map((v,k)=>v-o[k]);
    const v = [-n[1],n[0],0];
    const extend = u => hit.map((p,k)=>p+u*v[k]);
    const near = extend(i===1?-2.07:-sign*2.9);
    const far = extend(i===1?2.07:sign*.59);
    s.line([near,far],copper,.05);
    s.rod(o,hit,.029,teal);
    const right=(j,k)=>hit.map((p,l)=>p-.24*(j*n[l]+k*sign*v[l]));
    s.line([right(1,0),right(1,1),right(0,1)],s.text,.022);
    point(s,hit,teal,.122);
    if (i===2 && sign>0) s.mark('Radius at contact',mix(o,hit,.55));
  }
  point(s,o,blue);
  point(s,a,gold,.147);
  point(s,circlePoint(o,r,t*.72+.63),teal,.072);
  s.label([o[0]-.24,.26,0],'O');
  s.label([a[0]+.46,.12,0],'P');
  s.mark('Given point',a);
  s.mark('Circle centre',o);
}

function compass(s, i, t) {
  const a=[-2.07,0,0], b=[2.07,0,0], r=2.76, h=Math.sqrt(r*r-2.07**2);
  s.rod(a,b,.037,'steel');
  for (const [side,c] of [[-1,a],[1,b]]) {
    point(s,c,blue);
    s.label([c[0],-.34,0],side===-1?'A':'B',.305);
    if (side>0 && !i) continue;
    const start=side===-1?0:Math.PI;
    arc(s,c,r,start-.952,start+.952,side===-1?teal:copper);
    if (i===Number(side===1)) {
      const tip=circlePoint(c,r,start+(2*swing(t+.47)-1)*.952);
      const hinge=mix(c,tip,.5);
      hinge[2]=1.14;
      s.rod(c,hinge,.052,'steel');
      s.rod(hinge,tip,.052,'silver');
      point(s,hinge,blue,.138);
      point(s,tip,gold,.113);
      s.mark('Compass opening',tip);
    }
  }
  if (i) {
    point(s,[0,h,0]);
    point(s,[0,-h,0]);
    s.mark('Arc intersection',[0,h,0]);
  }
  if (i===2) {
    s.line([[0,-2.23,0],[0,2.23,0]],blue,.059);
    s.line([[0,.24,0],[.24,.24,0],[.24,0,0]],s.text,.025);
    trace(s,t,[0,h,0],[0,-h,0]);
    point(s,[0,0,0],copper);
    s.mark('Perpendicular bisector',[0,-.95,0]);
  }
  s.mark('Line segment',mix(a,b,.2));
}

function sector(s, i, t) {
  const c=[0,0,.21], r=1.95, angle=(i+1)*TAU/4;
  s.shadow([0,-2.08,0],2.29,.32);
  s.ring(r,c,s.guide,.04,'xy',true);
  const at = u => circlePoint(c,r,angle*u);
  for (let k=0; k<48; k++) {
    const a=at(k/48), b=at((k+1)/48);
    s.face([c,a,b],teal,{alpha:.62});
    s.face([[a[0],a[1],-.19],[b[0],b[1],-.19],b,a],blue);
  }
  for (const end of [at(0),at(1)]) s.line([c,end],blue,.048,{bias:.32});
  arc(s,c,r,0,angle,blue,.044);
  s.line([c,at(swing(t))],gold,.055,{bias:.46});
  point(s,c);
  s.label([.97,-.29,.24],'2',.31);
  s.label(circlePoint(c,1.02,angle/2),90*(i+1)+'°',.302);
  s.mark('Circular arc',at(.61));
  s.mark('Sector area',circlePoint(c,1.48,angle*.29));
}

function cylinder(s, i, t) {
  const r=1.73, h=.865*(i+1), base=[0,-1.32,0], top=[0,base[1]+h,0];
  const rim=(y,u)=>[r*Math.cos(TAU*u),y,r*Math.sin(TAU*u)];
  s.shadow([0,-1.53,0],2.44,.59);
  for (let k=0; k<48; k++) {
    const a=k/48,b=(k+1)/48;
    s.face([rim(base[1],a),rim(base[1],b),rim(top[1],b),rim(top[1],a)],blue,{alpha:.35});
  }
  for (const c of [base,top]) {
    s.face(path(48,u=>rim(c[1],u)).slice(1),teal,{alpha:.42});
    s.ring(r,c,blue,.04);
  }
  s.ring(r,mix(base,top,swing(t)),gold,.04);
  s.rod(top,rim(top[1],.5),.037,teal,.21);
  s.label([-.85,top[1]+.43,0],'2',.306);
  s.rod([2.07,base[1],0],[2.07,top[1],0],.033,copper);
  s.label([2.36,base[1]+h/2,0],i+1,.31);
  s.mark('Base radius',[-.87,top[1],0]);
  s.mark('Cylinder height',[2.07,base[1]+h/2,0]);
  s.mark('Curved surface',rim(base[1]+.27*h,.29));
}

function mean(s, i, t) {
  const values=[2,4,6,4+4*i], average=4+i;
  s.shadow([0,-1.73,0],3.7,.47);
  values.forEach((v,k)=>column(s,(k-1.5)*1.49,v,.276,k===3?copper:blue));
  const y=average*.276-1.5;
  s.face([[-3.03,y,-.69],[3.03,y,-.69],[3.03,y,.69],[-3.03,y,.69]],teal,{alpha:.23});
  const a=[-3.03,y,.69], b=[3.03,y,.69];
  s.line([a,b],teal,.061,{bias:.52});
  trace(s,t,a,b);
  s.label([-3.36,y,.67],average,.32);
  s.mark('Mean level',a);
  s.mark('Changed observation',[2.235,values[3]*.276-1.5,0]);
}

// Fictional classroom data in units. Values never depend on a user's accounts.
function column(s, x, value, unit, color, text = value, width = 1.17, base = -1.5) {
  const h = value * unit, top = [x,base+h,0];
  if (h > 0) s.box([x,base+h/2,0],[width,h,1],color,{ radius:.047 });
  else s.line([[x-width/2,base,0],[x+width/2,base,0]],color,.032);
  s.label([x,base+h+.26,0],text,.316);
  return top;
}

function partnership(s, i, t) {
  const count = [6,8,9][i];
  s.shadow([0,-1.78,0],4,.47);
  for (const side of [-1,1]) {
    const x = 1.95*side, n = side < 0 ? count : 12-count, color = side < 0 ? blue : teal;
    s.box([x,-1.41,0],[3.16,.16,1.4],'silver',{radius:.06});
    for (let k=0; k<n; k++) {
      const row = Math.floor(k/3), col = k%3;
      s.box([x+(col-1)*.91,-.91+row*.83,0],[.849,.765,.87],color,{radius:.085});
    }
    s.label([x,1.77,0],(side<0?'A = ':'B = ')+n*10,.36);
    s.mark(side<0?'Partner A':'Partner B',[x,-.91,0]);
  }
  const a = [-1.95,-1.41,0], b = [1.95,-1.41,0];
  s.rod(a,b,.035,'steel');
  trace(s,t,a,b);
  s.label([0,-1.95,0],'120',.317);
}

function shares(s, i, t) {
  const premium = [0,2,5][i];
  s.shadow([0,-1.71,0],4,.44);
  for (let k=0; k<10; k++) {
    const x = (k-4.5)*.634;
    s.box([x,-.43,0],[.566,1.96,.85],blue,{radius:.039});
    if (premium) s.box([x,.55+.098*premium,0],[.566,.196*premium,.85],gold,{radius:.04});
  }
  s.line([[-3.26,.55,.46],[3.26,.55,.46]],s.text,.022,{dash:true,bias:.2});
  trace(s,t,[-3.1,.55,.46],[3.1,.55,.46]);
  s.label([0,1.97,0],'10 × '+(10+premium)+' = '+10*(10+premium),.37);
  s.mark('Face value',[-2.214,-.42,.41]);
  s.mark(premium?'Issue premium':'Issue price',[2.214,.55+.098*premium,.41]);
}

function liquidity(s, i, t) {
  const assets = 60+30*i;
  s.shadow([0,-1.66,0],3.72,.48);
  const a = column(s,-1.51,assets,.026,blue,assets,1.92);
  const b = column(s,1.51,60,.026,copper,60,1.92);
  s.line([[-2.72,b[1],.56],[2.72,b[1],.56]],s.text,.022,{dash:true,bias:.3});
  trace(s,t,[-2.45,b[1],.56],[2.45,b[1],.56]);
  s.mark('Current assets',a);
  s.mark('Current liabilities',b);
  s.label([0,-1.99,0],['1 ∶ 1','1.5 ∶ 1','2 ∶ 1'][i],.34);
}

function cashflow(s, i, t) {
  const at = k => [-2.76+1.84*k,-1.58+.04*[50,80,60,50][k],0];
  s.shadow([0,-1.71,0],4,.53);
  column(s,-2.76,50,.04,blue,50,1.1,-1.58);
  for (let k=1; k<=i+1; k++) {
    const a = at(k-1), b = at(k), rising = b[1]>a[1];
    const foot = [b[0],a[1],0];
    s.line([a,foot],s.guide,.026,{dash:true});
    s.box(mix(foot,b,.5),[1.09,Math.abs(b[1]-a[1]),.81],rising?teal:copper,{radius:.04});
    s.label([b[0],(b[1]+a[1])/2,.442],['+30','−20','−10'][k-1],.239,'#ffffff');
    if (k===i+1) {
      trace(s,t,[b[0]-.64,a[1],.04],[b[0]-.64,b[1],.04]);
      s.label([b[0],b[1]+(rising?.29:-.29),0],[80,60,50][i],.32);
      s.mark('Closing cash',b);
    }
  }
  s.mark('Opening cash',at(0));
}

function ledger(s, i, t) {
  const entry = [0,1.52,0];
  s.shadow([0,-1.82,0],3.77,.38);
  s.box(entry,[1.84,.86,.32],blue,{radius:.117});
  s.label([0,1.52,.17],'120',.36,'#ffffff');
  s.mark('Sales voucher',entry);
  for (const side of [-1,1]) {
    const x = 1.91*side, color = side<0?teal:copper, dest = [x,.04,0];
    s.arrow([.8*side,1.2,0],[x,.48,0],color,.041);
    if (i) trace(s,t,[.8*side,1.2,0],[x,.48,0]);
    s.box(dest,[2.46,.85,.38],color,{radius:.075,alpha:i?1:.25});
    s.label([x,.04,.24],i ? '120' : '—',.362,i?'#ffffff':s.text);
    s.mark(side<0?'Cash debit':'Sales credit',dest);
    if (i===2) {
      s.rod([x,-.42,0],[x,-1.29,0],.044,'steel');
      s.box([x,-1.32,0],[2.51,.135,.68],color,{radius:.039});
    }
  }
  if (i===2) {
    s.rod([-1.92,-1.03,0],[1.92,-1.03,0],.056,'steel');
    s.label([0,-1.55,0],'=',.406);
  } else trace(s,t,[-.68,1.12,.16],[.68,1.12,.16]);
}

function income(s, i, t) {
  const amounts = [20,30,30], totals = [20,50,80];
  s.shadow([0,-1.73,0],3.87,.39);
  for (let k=0; k<=i; k++) {
    const x=(k-1)*2.3;
    let bottom=-1.54;
    for (let j=0; j<=k; j++) {
      const h=amounts[j]*.041;
      s.box([x,bottom+h/2,0],[1.48,h-.024,1.14],[blue,teal,copper][j],{radius:.045});
      s.label([x,bottom+h/2,.59],'+'+amounts[j],.264,'#ffffff');
      if (j===i) s.mark('Value added',[x,bottom+h/2,.59]);
      bottom+=h;
    }
    s.label([x,bottom+.25,0],totals[k],.315);
    if (k<i) s.arrow([x+.81,bottom-.32,0],[x+1.46,bottom-.32,0],s.text,.037);
  }
  const end = [(i-1)*2.3,-1.54+totals[i]*.041,0];
  trace(s,t,[end[0]-.75,end[1],0],[end[0]+.75,end[1],0]);
  s.mark('Output value',end);
}

function banking(s, i, t) {
  const kept = [2,4,5][i];
  s.shadow([0,-1.67,0],3.84,.35);
  for (let k=0; k<20; k++) {
    const locked = k<kept;
    const x = (Math.floor(k/2)-4.5)*.645 + (locked?-.22:.22);
    s.box([x,k%2===0?.572:-.572,0],[.57,1.06,1.01],locked?copper:teal,{radius:.07});
  }
  const split = -.645*(5 - kept/2);
  s.label([(-3.4+split)/2,1.62,0],5*kept,.36);
  s.label([(3.4+split)/2,1.62,0],100-5*kept,.36);
  const from = [-3.12,-1.31,0], to = [3.12,-1.31,0];
  s.rod(from,to,.028,'steel');
  trace(s,t,from,to);
  s.mark('Bank reserve',[-3.12,.57,.5]);
  s.mark('Available to lend',[2.48,-.57,.5]);
}

function employment(s, i, t) {
  const p = grid(s,-.6,10,-1,10,'Y','E');
  const autonomous=2+i, eq=2*autonomous;
  const spending = y => p(y,autonomous+.5*y);
  s.line([p(0,0),p(9.8,9.8)],s.text,.043,{dash:true});
  s.line([spending(0),spending(9.8)],blue,.067);
  const hit=spending(eq);
  s.line([p(eq,0),hit,p(0,eq)],teal,.029,{dash:true});
  trace(s,t,spending(0),hit);
  point(s,hit);
  s.label(p(eq,-.94),eq*10,.3);
  s.label(p(-.38,eq),eq*10,.264);
  s.mark('Planned spending',spending(.94));
  s.mark('Income equilibrium',hit);
}

function budget(s, i, t) {
  const outlay = [50,70,90][i];
  s.shadow([0,-1.85,0],3.62,.5);
  const receipts = column(s,-1.56,60,.035,teal,60,1.74);
  const spending = column(s,1.56,outlay,.035,copper,outlay,1.74);
  const a = [0,receipts[1],0], b = [0,spending[1],0];
  s.line([receipts,a,b,spending],s.text,.026,{ dash:true });
  s.rod(a,b,.058,blue);
  trace(s,t,a,b);
  s.mark('Non-borrowed receipts',receipts);
  s.mark('Public spending',spending);
  s.label([0,-1.98,0],'60 − '+outlay+' = '+(60-outlay),.319);
}

function payments(s, i, t) {
  const imports = [80,100,120][i];
  s.shadow([0,-1.64,0],3.84,.51);
  for (const side of [-1,1]) {
    const x=side*2.98;
    s.box([x,-1.16,0],[1.36,.32,1.54],'steel',{ radius:.057 });
    for (let k=0; k<4; k++) s.box([x+(k%2-.5)*.54,-.73+Math.floor(k/2)*.59,0],
      [.48,.51,.76],side<0?blue:teal,{radius:.045});
  }
  const flow = (y,n,sign,color) => {
    const a = [-2.1*sign,y,0], b = [2.1*sign,y,0];
    s.arrow(a,b,color,.077);
    for (let k=0; k<n/20; k++) point(s,mix(a,b,(k/(n/20)+t*.23)%1),gold,.113);
    s.label([0,y+.37,0],n,.327);
  };
  flow(1.23,100,-1,teal);
  flow(-.55,imports,1,copper);
  s.mark('Export receipts',[-1.54,1.23,0]);
  s.mark('Import payments',[1.54,-.55,0]);
}

function scarcity(s, i, t) {
  const p=grid(s,-.6,6.8,-.9,13.5,'A','B');
  const at=x=>p(x,12-2*x);
  s.face([p(0,0),at(0),at(6)],teal,{alpha:.18});
  s.rod(at(0),at(6),.035,blue,.19);
  for (let k=0; k<=6; k++) point(s,at(k),k===i*3?gold:blue,k===i*3?.156:.066);
  const a=3*i;
  s.line([p(0,12-2*a),at(a),p(a,0)],copper,.025,{dash:true});
  trace(s,t,at(0),at(6));
  s.label(p(6,-1.2),'6');
  s.label(p(-.39,12),'12');
  s.mark('Production frontier',at(i===0?4:1));
  s.mark('Selected bundle',at(a));
}

function priceDiagram(s, i, t, mode) {
  const p = grid(s,-.75,10.8,-1.1,8.75,'Q','P');
  const showD = mode!=='supply', showS = mode!=='demand', cap = mode==='ceiling';
  const price=cap?Math.min(4,5-i):2+2*i;
  if (showD) {
    s.line([p(2,8),p(10,0)],blue,.073);
    s.mark('Demand curve',p(3,7));
  }
  if (showS) {
    s.line([p(2,0),p(10,8)],teal,.073);
    s.mark('Supply curve',p(9,7));
  }
  if (cap) s.line([p(0,5-i),p(10,5-i)],copper,.044,{dash:true});
  const qs = [showD && 10-price,showS && 2+price].filter(Boolean);
  const q = Math.max(...qs);
  s.line([p(0,price),p(q,price)],s.text,.024,{dash:true});
  s.label(p(-.39,price),price,.283);
  for (const x of new Set(qs)) {
    s.line([p(x,price),p(x,0)],s.text,.022,{dash:true});
    point(s,p(x,price));
    s.label(p(x,-.87),x,.27);
  }
  trace(s,t,p(0,price),p(q,price));
  if (showD && showS) {
    s.mark('Market clearing',p(6,4));
    if (qs[0]!==qs[1]) s.rod(p(qs[0],price),p(qs[1],price),.036,copper,.2);
  } else s.mark('Quantity at this price',p(q,price));
}

export const mathScenes = {
  continuity, integral, bounded, growth, space, euclid, primes, polynomial, quadratic, pair, progression,
  similar, distance, ratios, elevation, tangent, compass, sector, cylinder, mean,
  partnership, shares, liquidity, cashflow, ledger, income, banking, employment, budget, payments, scarcity,
  demand: (s,i,t) => priceDiagram(s,i,t,'demand'),
  supply: (s,i,t) => priceDiagram(s,i,t,'supply'),
  market: (s,i,t) => priceDiagram(s,i,t,'market'),
  ceiling: (s,i,t) => priceDiagram(s,i,t,'ceiling'),
};
