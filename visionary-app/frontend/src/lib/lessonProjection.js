// A small retained 3D scene for the lesson player. Every point is specified in
// model space. A perspective camera and a depth queue work without a GPU.
export const TAU = Math.PI * 2;
export const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
export const path = (n, fn) => Array.from({ length: n + 1 }, (_, i) => fn(i / n));
const unit = v => { const m = Math.hypot(...v) || 1; return v.map(x => x / m); };
const cross = ([x,y,z], [a,b,c]) => [y*c-z*b, z*a-x*c, x*b-y*a];
const tint = (hex, f) => {
  const num = parseInt(hex.slice(1), 16);
  return 'rgb(' + [16, 8, 0].map(shift => {
    const v = num >> shift & 255;
    return Math.round(f > 0 ? v + (255-v)*f : v*(1+f));
  }).join(',') + ')';
};
export const copper = '#c96b37', blue = '#347ce5', ink = '#344255', gold = '#ecab3b', teal = '#169d98', red = '#e9554a';

// Put the numbered controls beside the projected points so they don't cover
// the objects. A short leader keeps small or overlapping parts selectable.
export function placeLessonPins(parts,width,height) {
  const pins=[];
  for(const {label,x,y} of parts) {
    const above=y<height/2?-1:1, side=x<width/2?-1:1;
    let best, score=Infinity;
    for(const radius of [44,68,96]) {
      for(const [u,v] of [[0,above],[side,0],[-side,0],[0,-above],[side,above],[-side,above],[side,-above],[-side,-above]]) {
        const top=Math.max(Math.min(76,height/2),Math.min(height-24,y+v*radius));
        // Leave room for the vertical zoom toolbar on compact screens.
        const right=width<450 && top<164?74:24;
        const left=Math.max(24,Math.min(width-right,x+u*radius));
        const overlap=pins.some(p=>Math.abs(left-p.left)<44 && Math.abs(top-p.top)<44);
        const covers=parts.some(p=>Math.hypot(left-p.x,top-p.y)<27);
        const distance=Math.hypot(x-left,y-top)+(overlap?1000:0)+(covers?200:0);
        if(distance<score) { score=distance; best={label,x,y,left,top}; }
      }
    }
    pins.push(best);
  }
  return pins;
}

const finishes = {
  copper: ['#7c361e','#dc8860','#ffdec0','#da8759','#b5532b','#f5b88a','#9c4426'],
  steel: ['#32475c','#899eb5','#f2f8ff','#98adc3','#506782','#bccede','#4d6176'],
  silver: ['#7a8898','#dce4e9','#ffffff','#bdc6cf','#909ca9','#f9fbfd','#818d9a'],
  brass: ['#975013','#fec064','#fff7d3','#cb8127','#fbc465','#b97023'],
};
function gradient(fill, colors) {
  colors.forEach((color, index) => fill.addColorStop(index/(colors.length-1), color));
  return fill;
}

export function projection(ctx, width, height, camera, dark = false) {
  const { yaw, pitch, zoom } = camera;
  const ca = Math.cos(yaw), sa = Math.sin(yaw), cb = Math.cos(pitch), sb = Math.sin(pitch);
  const scale = Math.min(width / 10, height / 5.55) * zoom;
  const queue = [];
  // Annotation anchors use the exact projection used for the geometry.
  const parts = [];
  function mark(label,point) {
    const {x,y}=project(point);
    parts.push({label,x,y});
  }
  const text = dark ? '#e6eefb' : '#354152';
  const guide = dark ? '#99a9c1' : '#92a0b4';
  const transform = ([x, y, z]) => {
    const u = ca*x + sa*z, v = ca*z - sa*x;
    return [u, cb*y-sb*v, sb*y+cb*v];
  };
  function project(p) {
    const [x,y,z] = transform(p);
    const s = scale * 21 / (21-z);
    return { x: width/2 + x*s, y: height/2 - y*s, z, s };
  }
  const put = (z, draw) => queue.push({ z, draw });
  function line(points, color = guide, size = .025, { dash, opacity = 1, bias = 0 } = {}) {
    const pts = points.map(project);
    const mid = pts[Math.floor((pts.length-1)/2)];
    put((pts[0].z+pts.at(-1).z+mid.z)/3 + bias, () => {
      ctx.strokeStyle = color;
      ctx.globalAlpha = opacity;
      ctx.lineWidth = Math.max(.8, mid.s*size);
      if (dash) ctx.setLineDash([4,5]);
      ctx.beginPath();
      pts.forEach(({ x,y }, i) => i ? ctx.lineTo(x,y) : ctx.moveTo(x,y));
      ctx.stroke();
      if (dash) ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    });
  }
  function face(vertices, color, { alpha = 1, radius = 0, edge, bias = 0 } = {}) {
    const pts = vertices.map(project);
    const depth = pts.reduce((sum,p) => sum + p.z,0) / pts.length;
    const u = vertices[1].map((n,i) => n-vertices[0][i]);
    const v = vertices.at(-1).map((n,i) => n-vertices[0][i]);
    const normal = transform(unit(cross(u,v)));
    const intensity = (normal[1]*.22-normal[0]*.14+normal[2]*.09) * (normal[2] < 0 ? -1 : 1);
    const xs = pts.map(p => p.x), ys = pts.map(p => p.y);
    const x = Math.min(...xs), y = Math.min(...ys), dx = Math.max(...xs)-x, dy = Math.max(...ys)-y;
    put(depth+bias, () => {
      ctx.beginPath();
      const start = pts.at(-1);
      ctx.moveTo((start.x+pts[0].x)/2,(start.y+pts[0].y)/2);
      pts.forEach((p,i) => {
        if (!radius) return ctx.lineTo(p.x,p.y);
        // Keep both tangents on their edges. A fixed-radius arc can extend
        // far outside the face when rotation projects it almost edge-on.
        const a = pts.at(i-1), b = pts[(i+1)%pts.length];
        const before = Math.hypot(a.x-p.x,a.y-p.y), after = Math.hypot(b.x-p.x,b.y-p.y);
        const cut = Math.min(radius*p.s, before*.45, after*.45);
        if (cut < .01) return ctx.lineTo(p.x,p.y);
        ctx.lineTo(p.x+(a.x-p.x)*cut/before,p.y+(a.y-p.y)*cut/before);
        ctx.quadraticCurveTo(p.x,p.y,p.x+(b.x-p.x)*cut/after,p.y+(b.y-p.y)*cut/after);
      });
      ctx.closePath();
      const finish = finishes[color];
      const material = finish || [tint(color,.26+intensity), tint(color,intensity), tint(color,intensity-.17)];
      const sheen = ctx.createLinearGradient(x,y,x+dx*.71,y+dy);
      ctx.fillStyle = gradient(sheen,material);
      ctx.globalAlpha = alpha;
      ctx.fill();
      if (edge) { ctx.strokeStyle = edge; ctx.lineWidth = .9; ctx.stroke(); }
      ctx.globalAlpha = 1;
    });
  }
  function box(center, sizes, color, options = {}) {
    const corners = Array.from({length:8},(_,i) =>
      center.map((s,j) => s + sizes[j] * ((i & (1<<j)) ? .5 : -.5)));
    const sides = [[0,1,3,2],[4,5,7,6],[0,2,6,4],[1,3,7,5],[0,4,5,1],[2,6,7,3]];
    for (let i=0;i<6;i+=2) {
      const z = indexes => indexes.reduce((sum,k) => sum+transform(corners[k])[2],0);
      const which = Number(z(sides[i]) < z(sides[i+1]));
      face(sides[i+which].map(k => corners[k]), options.trim && i !== 0 ? options.trim : color, options);
    }
  }
  function ball(center, r, color, opacity = 1, bias = 0) {
    const p = project(center);
    const d = p.s*r;
    put(p.z + bias, () => {
      const g = ctx.createRadialGradient(p.x-d*.33,p.y-d*.45,d*.02,p.x,p.y,d);
      gradient(g,[tint(color,.91),tint(color,.45),color,tint(color,-.19),tint(color,-.49),tint(color,-.2)]);
      ctx.beginPath();
      ctx.arc(p.x,p.y,d,0,TAU);
      ctx.fillStyle = g;
      ctx.globalAlpha = opacity;
      ctx.fill();
      ctx.globalAlpha = 1;
    });
  }
  function rod(a,b,r,color, bias = 0, taper = r) {
    const p = project(a), q = project(b);
    const length = Math.hypot(p.x-q.x,p.y-q.y);
    if (length < .1) return ball(a,r,finishes[color]?.[1] ?? color,1,bias);
    const w = p.s*r, h = q.s*taper;
    put((p.z+q.z)/2 + bias, () => {
      ctx.save();
      ctx.translate(p.x,p.y);
      ctx.rotate(Math.atan2(q.y-p.y,q.x-p.x));
      ctx.beginPath();
      ctx.moveTo(0,-w); ctx.lineTo(length,-h);
      ctx.arc(length,0,h,-Math.PI/2,Math.PI/2);
      ctx.lineTo(0,w);
      ctx.arc(0,0,w,Math.PI/2,1.5*Math.PI);
      const g = ctx.createLinearGradient(0,-Math.max(w,h),0,Math.max(w,h));
      ctx.fillStyle = gradient(g,finishes[color] || [tint(color,-.37),tint(color,.44),color,tint(color,-.5)]);
      ctx.fill();
      ctx.restore();
    });
  }
  // Project the three half-axes of an ellipsoid. The eigenvectors of their
  // image covariance give the rotation and radii of its screen-space ellipse.
  function oval(center,radii,color,bias=0,tilt=0) {
    const p=project(center), c=Math.cos(tilt), sn=Math.sin(tilt);
    const [rx,ry,rz]=radii;
    const axes=[[rx*c,rx*sn,0],[-ry*sn,ry*c,0],[0,0,rz]].map(transform);
    let xx=0,xy=0,yy=0;
    for(const [x,y] of axes){xx+=x*x;xy-=x*y;yy+=y*y;}
    const d=Math.hypot(xx-yy,2*xy);
    const angle=.5*Math.atan2(2*xy,xx-yy);
    const w=Math.sqrt((xx+yy+d)/2)*p.s, h=Math.sqrt(Math.max(.00001,(xx+yy-d)/2))*p.s;
    put(p.z+bias,()=>{
      ctx.save();
      ctx.translate(p.x,p.y);ctx.rotate(angle);ctx.scale(w,h);
      const x=-.23*Math.cos(angle)-.48*Math.sin(angle), y=.23*Math.sin(angle)-.48*Math.cos(angle);
      const g=ctx.createRadialGradient(x,y,0,0,0,1);
      gradient(g,[tint(color,.5),tint(color,.22),color,tint(color,-.12),tint(color,-.36),tint(color,-.23)]);
      ctx.beginPath();ctx.arc(0,0,1,0,TAU);ctx.fillStyle=g;ctx.fill();
      ctx.restore();
    });
  }
  function arrow(a,b,color = blue,r=.044, bias=0) {
    const len = Math.hypot(...b.map((x,i)=>x-a[i]));
    if (len < .01) return;
    const mid=mix(a,b,1-Math.min(.43,r*6/len));
    rod(a,mid,r,color,bias);
    rod(mid,b,r*2.9,color,bias+.01,0);
  }
  function label(point, value, size=.25, color=text, bias=5) {
    const p = project(point);
    put(p.z+bias, () => {
      ctx.fillStyle=color;
      ctx.textAlign='center';
      ctx.textBaseline='middle';
      ctx.font='550 '+Math.min(48,Math.max(11, p.s*size))+'px "Google Sans", system-ui, sans-serif';
      ctx.fillText(String(value),p.x,p.y);
    });
  }
  function ring(radius, center, color, size = .022, plane = 'xz', dash=false) {
    for (let i=0;i<12;i++) line(path(8,t=>{
      const a = (t+i)*TAU/12;
      const p = [radius*Math.cos(a), radius*Math.sin(a),0];
      if (plane === 'xz') [p[1],p[2]]=[p[2],p[1]];
      if (plane === 'yz') [p[0],p[2]]=[p[2],p[0]];
      return p.map((x,k)=> x+center[k]);
    }),color,size,{dash});
  }
  function shadow(p,w,h,opacity=.14) {
    const q=project(p);
    put(-16, () => {
      ctx.save(); ctx.translate(q.x,q.y); ctx.scale(q.s*w,q.s*h);
      const g=ctx.createRadialGradient(0,0,0,0,0,1);
      g.addColorStop(0,'rgba(30,42,61,'+opacity+')'); g.addColorStop(1,'rgba(30,42,61,0)');
      ctx.fillStyle=g;ctx.fillRect(-1,-1,2,2);ctx.restore();
    });
  }
  function paint() {
    ctx.clearRect(0,0,width,height);
    ctx.lineCap='round';
    ctx.lineJoin='round';
    queue.sort((a,b)=>a.z-b.z);
    for(const item of queue) item.draw();
  }
  return { line, face, box, ball, rod, oval, arrow, label, ring, shadow, paint, text, guide, scale, project, dark, mark, parts };
}
