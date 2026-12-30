// School-level visual models. Dimensions, colours and animation clocks are
// illustrative. Every inspection anchor uses the same coordinates as the part.
import { TAU, mix, path, blue, red, gold, teal, ink } from './lessonProjection.js';

const green = '#418d4f', lime = '#99bf43', pink = '#eb818d', violet = '#8d60bd';
const orange = '#df772e', white = '#f1f5fa', carbonGrey = '#485464';
const { sin, cos, PI, sqrt } = Math;
const turn = (angle, radius, y) => [radius * cos(angle), y, radius * sin(angle)];
const offset = (p, x, y, z) => [p[0] + x, p[1] + y, p[2] + z];

// Short segments let the depth queue sort a curved vessel or a stalk around
// the structures it passes. The same curve carries its moving tracers.
function tube(s, curve, radius, colour, n = 16) {
  let prev = curve(0);
  for (let j = 1; j <= n; j++) {
    const next = curve(j / n);
    s.rod(prev, next, radius, colour);
    prev = next;
  }
}

// A curved blade with two halves meeting at the central vein.
function blade(s, point, colour, vein) {
  for (const side of [-1, 1]) {
    for (let j = 0; j < 8; j++) {
      const a = j / 8, b = (j + 1) / 8;
      s.face([point(a, 0), point(a, side), point(b, side), point(b, 0)], colour);
    }
    for (const f of [.18, .34, .5, .66]) s.line(path(8, u => point(f + .21 * u, side * .91 * u)),
      vein, .016, { bias: .045, opacity: .8 });
  }
  s.line(path(14, u => point(u, 0)), vein, .028, { bias: .05 });
}

function flower(s, i, t) {
  const open = i === 0, scale = open ? 1 : 1.45;
  const base = [0, -.45, 0], stigma = [0, -.45 + 1.66 * scale, 0];
  s.shadow([0, -2.21, 0], 3.04, .41);
  tube(s, u => [.21 * sin(u * PI), -2.15 + 1.7 * u, 0], .124, green);
  for (const side of [-1, 1]) {
    blade(s, (u, v) => [.17 + side * u * 1.87, -1.82 + u * .68 + .19 * sin(PI * u) + .28 * v * sin(PI * u),
      side * (.28 - .19 * v) * sin(PI * u)], green, lime);
  }
  for (let k = 0; k < 7; k++) {
    const a = TAU * k / 7;
    if (!open && sin(a) > .01) continue;
    blade(s, (u, v) => {
      const w = .47 * sin(PI * u) ** .61, r = u * 2;
      return [cos(a) * r - v * w * sin(a), -.54 - .11 * sin(PI * u) + .34 * u, sin(a) * r + v * w * cos(a)];
    }, '#66a14a', lime);
    const petal = (u, v) => {
      const w = .96 * sin(PI * u) ** .56, r = u * 2.73;
      return [cos(a) * r - sin(a) * w * v, -.39 + u * 1.03 + .3 * w * v * v + .13 * sin(t + a) * u,
        sin(a) * r + cos(a) * w * v];
    };
    blade(s, petal, k % 2 ? '#e14d75' : '#f77492', '#ffc3c9');
    if (open && k === 0) s.mark('Petal', petal(.76, 0));
  }
  s.oval(base, [.39 * scale, .48 * scale, .39 * scale], '#6db75a', .13);
  s.rod(base, stigma, .11 * scale, '#99c843');
  s.oval(stigma, [.28 * scale, .14 * scale, .22 * scale], '#79ac2d', .14);
  const anther = k => turn(TAU * k / 8, 1.03 * scale, -.45 + 1.34 * scale);
  for (let k = 0; k < 8; k++) {
    const p = anther(k);
    if (!open && sin(TAU * k / 8) > .01) continue;
    tube(s, u => turn(TAU * k / 8, 1.03 * scale * sqrt(u), -.39 + u * (p[1] + .39)), .046, '#e7b63a', 10);
    s.oval(p, [.16 * scale, .23 * scale, .13 * scale], orange, .15, -.43);
    for (let n = 0; n < 9; n++) s.ball(offset(p, .13 * scale * cos(n * 2.4), .05 * n - .2, .12 * scale), .047, gold, 1, .22);
  }
  if (i === 2) {
    const travel = u => offset(mix(anther(0), stigma, u), 0, .18 + .49 * sin(PI * u), .19);
    s.line(path(24, travel), gold, .026, { dash: true });
    s.ball(travel((t * .32) % 1), .1, gold, 1, .29);
    s.mark('Pollen grain', travel((t * .32) % 1));
  }
  s.mark('Anther', anther(i === 2 ? 4 : 0));
  s.mark('Stigma', stigma);
  if (i === 1) s.mark('Ovary', base);
}

// Early cleavage is represented by spheres inside one fixed translucent
// boundary. The views count cells without depicting a person or anatomy.
function human(s, i, t) {
  const r = [1.67, .92, .785][i], cells = [1, 2, 8][i];
  s.shadow([0, -2.15, 0], 3.03, .47);
  s.ball([0, 0, 0], 2.24, '#ebb4a6', .27, -2.5);
  s.ring(2.24, [0, 0, 0], '#d58177', .056, 'xy');
  s.ring(2.24, [0, 0, 0], '#eda699', .024, 'xz');
  const spin = .38 + .22 * sin(t * .7);
  for (let k = 0; k < cells; k++) {
    const p = i === 2 ? turn((k + .5) * PI / 2 + spin, 1.08, k < 4 ? -.76 : .76)
      : i ? turn(k * PI + spin, .92, 0) : [0, 0, 0];
    s.ball(p, r, '#ed9779', .84);
    const core = offset(p, r * .15, r * .15, r * .44);
    s.ball(core, r * .32, violet, 1, .15);
    for (let n = 0; n < 10; n++) {
      const a = n * TAU / 10 + t * .25;
      s.ball(offset(p, .71 * r * cos(a), .7 * r * sin(a), r * .63), r * .045, '#fae2ce', .88);
    }
    if (k === (i === 2 ? 4 : 0)) {
      s.mark(i ? 'Daughter cell' : 'Zygote', offset(p, -.48 * r, -.23 * r, .76 * r));
      s.mark('Cell nucleus', core);
    }
  }
  s.mark('Outer coat', [-2.24, 0, 0]);
}

function person(s, p, colour) {
  s.ball(offset(p, 0, .42, 0), .16, colour);
  s.rod(offset(p, 0, .12, 0), offset(p, 0, -.19, 0), .155, colour, 0, .13);
  for (const d of [-1, 1]) {
    s.rod(offset(p, d * .07, -.17, 0), offset(p, d * .115, -.52, 0), .068, colour);
    s.rod(offset(p, d * .13, .15, 0), offset(p, d * .225, -.11, 0), .053, colour);
  }
}

// Fictional reach of a reproductive-health information programme.
// The same 20 people are shown at each setting.
function health(s, i, t) {
  const reached = [5, 12, 18][i];
  for (let k = 0; k < 20; k++) {
    const p = [(k % 5 - 2) * .95, 1.59 - Math.floor(k / 5) * 1.1, (Math.floor(k / 5) - 1.5) * .92];
    const start = offset(p, 0, -.6, 0);
    s.box(start, [.94, .105, .88], k < reached ? '#68bba9' : '#adb6c3', { radius: .036 });
    person(s, p, k < reached ? teal : '#98a3b4');
    if (k < reached) {
      s.ball(offset(p, .18, .04 + .03 * sin(t * 2 + k), .27), .066, gold);
      s.box(offset(p, 0, -.07, .22), [.31, .19, .039], '#eaf9ef', { radius: .021 });
    }
    if (k === 0) s.mark('Reached', p);
    if (k === 19) s.mark('Still to reach', p);
  }
}

function inheritance(s, i, t) {
  const columns = ['AA', 'Aa', 'Aa'][i], rows = ['aa', 'Aa', 'aa'][i];
  s.shadow([0, -2.16, 0], 3.03, .39);
  for (let k = 0; k < 2; k++) {
    const x = -.53 + k * 1.94, y = .51 - k * 1.86;
    const top = [x, 1.86, 0], side = [-2.06, y, 0];
    for (const [p, value] of [[top, columns[k]], [side, rows[k]]]) {
      s.ball(p, .32, value === 'A' ? violet : teal);
      s.label(p, value, .35, white, .34);
    }
    if (!k) s.mark('Parent allele', top);
    for (let j = 0; j < 2; j++) {
      const centre = [x, .51 - j * 1.86, 0];
      const pair = [columns[k], rows[j]].sort().join('');
      const hue = pair === 'aa' ? green : gold;
      s.box(centre, [1.85, 1.78, .22], hue, { radius: .18, alpha: .21, edge: hue });
      const seed = offset(centre, 0, .14, .42 + .046 * sin(t * 1.74 + k + j));
      s.oval(seed, [.48, .46, .4], hue, 0, .35);
      s.oval(offset(seed, .29, .14, .29), [.077, .184, .092], '#efe3c1', .13, .46);
      s.label(offset(centre, 0, -.57, .23), pair, .32);
      if (k === j) s.mark(k ? 'Fourth outcome' : 'First outcome', seed);
    }
  }
}

function dna(s, i, t) {
  const active = [4, 5, 7][i];
  const point = (n, side) => {
    const a = (n - active) * TAU / 10.5 + .18 * sin(t * .69);
    return [(n - 5) * .6, side * 1.35 * cos(a), side * 1.35 * sin(a)];
  };
  s.shadow([0, -1.93, 0], 4.02, .44);
  for (let n = 0; n <= 10; n++) {
    const pair = n % 2 ? ['G', 'C'] : ['A', 'T'];
    const colours = n % 2 ? [violet, gold] : [teal, red];
    const a = point(n, 1), b = point(n, -1);
    for (const d of [-1, 1]) {
      const p = point(n, d);
      if (n) tube(s, f => point(n - 1 + f, d), .106, d > 0 ? '#4e75be' : '#5da4df', 4);
      s.ball(p, .164, '#649cda');
      const idx = d === 1 ? 0 : 1;
      s.rod(mix(p, point(n, -d), .06), mix(p, point(n, -d), .398),
        n === active && i < 2 ? .194 : .119, colours[idx]);
      if (n === active && i < 2) {
        const base = mix(p, point(n, -d), .226);
        s.label(base, pair[idx], .29, white, .24);
        s.mark(['Adenine', 'Thymine', 'Guanine', 'Cytosine'][2 * i + idx], base);
      }
    }
    const count = n % 2 ? 3 : 2;
    for (let k = 0; k < count; k++) {
      const dx = .119 * (k - (count - 1) / 2);
      s.line([offset(mix(a, b, .4), dx, 0, 0), offset(mix(a, b, .6), dx, 0, 0)],
        s.text, .021, { dash: true });
    }
  }
  if (i === 2) {
    s.mark('Sugar–phosphate backbone', point(2, -1));
    s.mark('Base pair', point(active, .42));
  } else s.mark('Hydrogen bonds', point(active, 0));
}

function evolution(s, i, t) {
  // The same sequence of bones is retained as the proportions change.
  const upper = [-3.16, .42, 0], elbow = [-1.66, -.12, .25], wrist = [[.04, .23, 0], [-.62, -.06, .14], [.29, .82, .17]][i];
  const palm = offset(wrist, .52, 0, 0);
  s.shadow([0, -2.05, 0], 3.92, .41);
  const bone = (a, b, r, c) => {
    s.rod(a, b, r, c);
    for (const p of [a, b]) s.ball(p, r * 1.34, c);
  };
  bone(upper, elbow, .22, '#e3a255');
  for (const d of [-1, 1]) bone(offset(elbow, 0, d * .17, d * .07), offset(wrist, 0, .157 * d, .083 * d), .104, blue);
  for (let k = 0; k < 6; k++) s.ball(offset(wrist, .12 + (k % 2) * .2, (Math.floor(k / 2) - 1) * .19, 0), .12, violet);
  const ends = [];
  for (let k = 0; k < 5; k++) {
    const root = offset(palm, 0, (2 - k) * .16, .08 * k - .16);
    const target = [
      [[1.39, 1.39], [2.67, .96], [2.94, .39], [2.69, -.23], [2.2, -.79]],
      [[1.3, .89], [2.83, .71], [3.29, -.1], [2.77, -.72], [1.39, -1]],
      [[.89, 1.72], [3.33, 1.06], [3.18, -.23], [2.09, -1.18], [.64, -1.73]],
    ][i][k];
    const tip = [...target, .131 * sin(t * 1.1 + k * .33)];
    const joints = i === 1 ? 6 : k === 0 ? 2 : 3;
    const curve = u => offset(mix(root, tip, u), .093 * sin(PI * u), .046 * sin(PI * u), .19 * sin(PI * u));
    if (k && i && (i === 1 || k > 1)) s.face([palm, ends[k - 1], tip], '#6fc4c3', { alpha: .35 });
    for (let j = 0; j < joints; j++) bone(curve(j / joints), curve((j + 1) / joints), .07, teal);
    ends.push(tip);
  }
  s.mark('Upper arm bone', mix(upper, elbow, .47));
  s.mark('Forearm bones', mix(elbow, wrist, .5));
  s.mark('Digits', ends[2]);
}

function immunity(s, i, t) {
  s.shadow([0, -1.99, 0], 3.43, .53);
  if (i === 0) {
    for (let j = 0; j < 3; j++) for (let k = 0; k < 5; k++) {
      const p = [(k - 2) * 1.01, -.77, (j - 1) * 1.03];
      s.box(p, [.98, 1.01, 1], '#e6a889', { radius: .18 });
      s.oval(offset(p, 0, .51, 0), [.44, .14, .41], '#cc7e7b');
    }
    for (let j = 0; j < 9; j++) s.ball([(j - 4) * .55, .13 + 1.43 * (.5 + .5 * sin(t * 1.24 + j)), .42 * cos(j)], .16, violet);
    s.mark('Skin barrier', [-.96, -.37, .93]);
    s.mark('Outside particles', [1.65, .13 + 1.43 * (.5 + .5 * sin(t * 1.24 + 7)), .42 * cos(7)]);
  } else if (i === 1) {
    const gap = .5 + .5 * sin(.94 * t);
    for (let j = 0; j < 20; j++) {
      const a = j * TAU / 20;
      const radius = 1.19 + .24 * cos(3 * a + t);
      s.ball([radius * cos(a), radius * sin(a), .12 * cos(2 * a)], .43, '#c68aca');
    }
    s.ball([0, 0, 0], 1.39, '#ac84c3', .85);
    s.oval([-.62, -.23, .82], [.45, .69, .25], violet, 0, .54);
    const particle = [.44 + gap * 2.31, .22, .88];
    s.ball(particle, .25, orange);
    s.mark('White blood cell', [-.61, -.12, 1.04]);
    s.mark('Particle', particle);
  } else {
    const p = [0, -.13, 0], a = [.81, .94, 0], b = [-.81, .94, 0];
    for (const side of [-1, 1]) {
      const end = side < 0 ? b : a;
      s.rod([side * .12, -1.44, 0], offset(p, side * .12, 0, 0), .14, blue);
      s.rod(p, end, .17, blue);
      s.rod([side * .56, .11, .12], offset(end, side * .22, -.12, .12), .104, teal);
      s.ball(end, .175, gold);
    }
    const marker = offset(a, 0, .39 + .41 * (.5 + .5 * sin(t * 1.68)), 0);
    s.ball(marker, .29, violet);
    s.mark('Antibody', [0, -.87, 0]);
    s.mark('Binding site', b);
    s.mark('Antigen', marker);
  }
}

function microbes(s, i, t) {
  s.shadow([0, -1.92, 0], 3.07, .48);
  if (i === 0) {
    s.oval([0, -.58, 0], [2.09, 1.08, 1.68], '#5b92b7');
    s.oval([0, .15, 0], [1.84, .34, 1.56], '#faf1db', .48);
    s.ring(1.85, [0, .15, 0], '#b6d4e6', .066);
    for (let j = 0; j < 7; j++) {
      const a = j * 2.4 + t * .34, x = 1.52 * cos(a), y = 1.16 + .41 * sin(a);
      s.rod([x, y, sin(a)], [x + .39, y + .15 * sin(j + t), sin(a)], .116, teal);
    }
    s.mark('Milk bacteria', [1.52 * cos(t * .34), 1.16 + .41 * sin(t * .34), sin(t * .34)]);
    s.mark('Curd', [0, .36, 0]);
  } else if (i === 1) {
    s.box([0, -.53, 0], [3.82, 1.53, 2.06], '#c77635', { radius: .28 });
    s.oval([0, .11, 0], [2.09, 1.23, 1.19], '#d69045');
    s.oval([0, .08, 1.01], [1.84, 1.09, .17], '#f6cd80', .29);
    for (let j = 0; j < 28; j++) {
      const r = sqrt(j / 28), p = [1.68 * r * cos(j * 2.4), .07 + .91 * r * sin(j * 2.4), 1.17];
      s.ball(p, .074 + .045 * (.5 + .5 * sin(t * 1.43 + j)), '#bc7839', .92, .2);
    }
    s.mark('Gas pocket', [0, .07, 1.17]);
    s.mark('Bread', [-1.22, .62, .97]);
  } else {
    s.oval([0, -.73, 0], [2.19, .97, 1.47], '#835237');
    for (let k = 0; k < 26; k++) s.oval([1.79 * cos(k * 2.4), -.54 + .33 * sin(k), 1.18 * sin(2.4 * k)],
      [.38, .19, .27], k % 2 ? green : '#ae763b', .22, k);
    for (let j = 0; j < 11; j++) {
      const f = (t * .33 + j * .19) % 1;
      s.ball([1.04 * cos(4 * j), -.11 + 1.97 * f, .64 * sin(3 * j)], .081 + f * .14, teal, 1 - f * .48);
    }
    s.mark('Organic waste', [0, -.71, .96]);
    s.mark('Biogas', [1.04, -.11 + 1.97 * ((t * .33) % 1), 0]);
  }
}

function sprout(s, x, y, z, h, t) {
  for (let j = 0; j < 5; j++) {
    const a = j * TAU / 5;
    const point = (u, v) => {
      const r = h * (.18 * u + .5 * u * u);
      const w = h * .121 * sin(PI * u) * v;
      return [x + r * cos(a) - w * sin(a) + .09 * u * sin(t + x),
        y + h * (1 - .104 * j) * sin(u * PI * .67), z + r * sin(a) + w * cos(a)];
    };
    s.face([...path(5, u => point(u, 1)), ...path(5, u => point(1 - u, -1))], j % 2 ? green : lime);
    s.line(path(5, u => point(u, 0)), green, .016, { bias: .05 });
  }
}

function stream(s, p, colour, t) {
  for (let n = 0; n < 7; n++) {
    const z = n * .31 - .93;
    const water = u => offset(p, (u - .5) * 5.31, .09 * sin(4 * PI * u - t * 1.9 + n * .44), z);
    s.line(path(34, water), colour, .09);
    s.ball(water((t * .25 + n * .14) % 1), .077, '#a9e0ed');
  }
}

// Three viewpoints on the same idea. No procedural or clinical controls.
function biotech(s, i, t) {
  s.shadow([0, -1.91, 0], 3.54, .55);
  const c = [-2.37, .46, 0], wheel = [0, .46, 0], product = [2.37, .46, 0];
  s.ball(c, .87, teal, .59);
  s.ball(offset(c, .17, .12, .28), .32, violet);
  for (let j = 0; j < 13; j++) s.ball(offset(c, .61 * cos(j), .59 * sin(j), .4 * cos(j + t * .55)), .069, lime);
  for (let j = 0; j < 12; j++) {
    const a = TAU * j / 12 + t * .4;
    s.rod([.52 * cos(a), .46 + .52 * sin(a), 0], [.81 * cos(a), .46 + .81 * sin(a), 0], .117, 'steel');
  }
  s.ring(.5, wheel, '#8297aa', .31, 'xy');
  s.ball(wheel, .29, blue);
  s.box(product, [1.24, 1.38, 1.16], '#f1b954', { radius: .06 });
  s.box(product, [.21, 1.41, 1.19], '#d17b31');
  s.box(product, [1.27, .21, 1.2], '#d17b31');
  for (const [j, p] of [c, wheel, product].entries()) {
    const h = j === i ? 1.27 : .37;
    s.box([p[0], -1.71 + h / 2, p[2]], [1.69, h, 1.39], j === i ? teal : '#9eabbe', { radius: .09 });
    if (i === j) s.ring(.97 + .055 * sin(t * 2), p, teal, .043, 'xy');
  }
  s.mark('Living system', c);
  s.mark('Engineering', wheel);
  s.mark('Useful product', product);
}

function applications(s, i, t) {
  s.shadow([0, -1.86, 0], 3.71, .5);
  if (i === 0) {
    s.box([0, -1.54, 0], [3.94, .41, 1.52], '#b38258', { radius: .13 });
    for (let j = -2; j <= 2; j++) {
      const x = j * .71, z = (j % 2) * .38, sway = .11 * sin(t + j);
      sprout(s, x, -1.34, z, 1.82, t);
      s.rod([x, -1.34, z], [x + sway, .96, z], .043, green);
      for (let k = 0; k < 9; k++) {
        const d = k % 2 ? -1 : 1;
        s.oval([x + sway + .092 * d, .67 + .126 * k, z], [.099, .191, .086], gold, 0, -.49 * d);
      }
    }
    s.mark('Crop', [-1.41, -.38, 0]);
    s.mark('Grain', [.11 * sin(t), 1.23, 0]);
  } else if (i === 1) {
    s.box([0, -.09, 0], [3.6, 2.65, 1.56], '#e4ecf3', { radius: .21 });
    for (const x of [-.62, .62]) s.rod([x, 1.2, 0], [x, 1.83, 0], .109, 'steel');
    s.rod([-.62, 1.83, 0], [.62, 1.83, 0], .132, 'steel');
    for (const dims of [[1.51, .49, .24], [.49, 1.51, .24]]) s.box([0, -.08, .81], dims, teal, { radius: .052 });
    const p = [2.37, -.11 + .081 * sin(t * 2), .32];
    s.rod(offset(p, 0, -.56, 0), offset(p, 0, .42, 0), .36, '#9bc4eb');
    s.rod(offset(p, 0, .56, 0), offset(p, 0, .8, 0), .22, '#bdd4eb');
    s.rod(offset(p, 0, .81, 0), offset(p, 0, .94, 0), .31, 'steel');
    s.box(offset(p, 0, -.06, .36), [.44, .34, .04], '#f6f6f1');
    s.mark('Health services', [0, -.08, .94]);
    s.mark('Medicine', p);
  } else {
    stream(s, [0, -1.17, .03], '#318dbd', t);
    for (const d of [-1, 1]) {
      s.box([d * 2.14, -.91, -1.13], [1.26, .69, 1.33], '#997456', { radius: .25 });
      sprout(s, d * 2.14, -.57, -1.13, 2.13, t);
    }
    s.ball([0, .81, 0], .71, '#5ec1cf', .8);
    s.rod([0, .76, 0], [0, 2.01, 0], .64, '#5ec1cf', 0, 0);
    s.mark('Water quality', [0, .76, 0]);
    s.mark('River', [-.9, -1.17, .38]);
  }
}

function population(s, i, t) {
  const count = [6, 12, 18][i];
  s.shadow([0, -2.01, 0], 4.01, .66);
  s.box([0, -.13, 0], [6.67, 3.3, 2.56], '#5ca6b9', { alpha: .085, edge: s.guide });
  s.box([0, -1.84, 0], [6.7, .114, 2.58], '#c3b095');
  for (let k = 0; k < count; k++) {
    const d = k % 2 === 0 ? 1 : -1;
    const y = k % 3 - 1 + .125 * sin(t + k);
    const x = (Math.floor(k / 3) - Math.ceil(count / 3) / 2 + .5) * 1.04 + .12 * cos(t + k);
    const p = [x, y, .66 * sin(t * .52 + 2.8 * k)];
    s.oval(p, [.35, .184, .12], k % 2 ? '#ec9446' : '#f2ad48');
    s.ball(offset(p, d * .23, .043, .091), .039, ink);
    const tip = -.49 * d, sway = .105 * sin(t * 5 + k);
    s.face([offset(p, d * -.24, 0, 0), offset(p, tip, .162, sway), offset(p, tip, -.162, sway)], orange);
    if (k === 2) s.mark('One fish', p);
  }
  s.mark('Survey area', [-3.3, -.91, 1.27]);
}

// The mouse and owl share a simple food chain with the grass. The disks
// below them identify the selected level regardless of viewing angle.
function ecosystem(s, i, t) {
  for (let k = 0; k < 3; k++) {
    const x = (k - 1) * 2.84;
    s.shadow([x, -1.49, 0], 1.56, .41);
    s.oval([x, -1.24, 0], [1.14, .22, 1.01], k === i ? gold : '#8d9fac');
    s.label([x, -1.84, .83], ['1000', '100', '10'][k], .33);
    if (k < 2) {
      const a = [x + .42, 1.47, 0], b = [x + 2.21, 1.47, 0];
      s.arrow(a, b, green, .073);
      s.ball(mix(a, b, (t * .47) % 1), .098, gold, 1, .2);
    }
  }
  for (const x of [-3.24, -2.84, -2.44]) sprout(s, x, -1.04, .1 * cos(x * 7), 1.78, t);
  s.oval([-.16, -.53, 0], [.72, .52 + .022 * sin(3 * t), .48], '#ae8e7c');
  s.oval([.46, -.49, .03], [.52, .41, .43], '#c4a997');
  tube(s, u => [-.81 - .47 * sin(PI * u), -.56 - .44 * u, .74 * u], .041, pink);
  for (const d of [-1, 1]) {
    s.oval([.29, -.13, d * .27], [.22, .211, .104], pink);
    s.ball([.69, -.43, d * .33], .066, '#241c1e');
    s.oval([d * .37, -.96, .19], [.19, .09, .12], pink);
  }
  s.ball([.96, -.56, .02], .078, '#43332c');
  s.oval([2.84, -.19, 0], [.61, .89, .52], '#9f6646');
  s.oval([2.84, -.18, .27], [.42, .66, .36], '#e6ca9b');
  s.oval([2.84, .61, .04], [.71, .58, .57], '#ac7650');
  for (const d of [-1, 1]) {
    s.oval([2.84 + d * .27, .61, .47], [.28, .29, .16], '#f4e6c5');
    s.ball([2.84 + d * .27, .62, .61], .14, '#352a24');
    s.oval([2.84 + d * .56, -.17, 0], [.19, .71, .43], '#87583a', 0, .18 * d);
  }
  s.rod([2.84, .48, .61], [2.84, .26, .74], .108, gold, .12, .006);
  s.mark('Producer', [-2.84, -.03, 0]);
  s.mark('Primary consumer', [0, -.47, 0]);
  s.mark('Secondary consumer', [2.84, .22, 0]);
}

function diversity(s, i, t) {
  s.shadow([0, -1.53, 0], 4.39, .64);
  s.box([0, -1.29, 0], [6.74, .36, 3.11], '#af835f', { radius: .09 });
  for (const d of [-1, 1]) s.box([d * 2.33, -1.013, 0], [2.08, .2, 3.06], green);
  if (i !== 1) s.box([0, -1.013, 0], [2.63, .2, i === 0 ? 3.06 : .84], lime);
  for (let j = 0; j < 15; j++) {
    const x = (j % 5 - 2) * 1.35, z = Math.floor(j / 5) - 1;
    if (i && !x) continue;
    const h = 1.19 + .59 * (.5 + .5 * sin(j * 1.73));
    s.rod([x, -.93, z], [x, h - 1, z], .114, '#96653f', 0, .063);
    const p = [x + .039 * sin(t + j), h - 1, z];
    if (j % 2) s.oval(p, [.59, .65, .57], '#6c9e46');
    else for (let n = 0; n < 3; n++) s.rod(offset(p, 0, n * .29 - .51, 0), offset(p, 0, n * .29 + .31, 0),
      .61 - .094 * n, '#2e8461', 0, .033);
  }
  const x = i === 1 ? -1.77 + .4 * sin(t) : 2.32 * sin(t * .63);
  const p = [x, -.69, .086 * sin(t * 3)];
  s.oval(p, [.32, .19, .19], orange);
  s.ball(offset(p, .249, .17, 0), .164, orange);
  s.mark('Forest patch', [-2.61, .47, 0]);
  s.mark(i === 0 ? 'Continuous habitat' : i === 1 ? 'Habitat gap' : 'Wildlife corridor', [0, -.91, .37]);
  s.mark('Animal', p);
}

// Liquid volume and solute count are independent. The tracer positions span
// only the liquid portion of the vessel, even as its level changes.
function solution(s, i, t) {
  const volume = i === 2 ? 2 : 1, count = i === 0 ? 8 : 16;
  const bottom = -1.78, level = bottom + volume * 1.64;
  const radius = 1.59;
  s.shadow([0, -1.93, 0], 2.55, .48);
  for (let n = 0; n < 24; n++) {
    const a = turn(TAU * n / 24, radius, bottom), b = turn(TAU * (n + 1) / 24, radius, bottom);
    s.face([a, b, offset(b, 0, level - bottom, 0), offset(a, 0, level - bottom, 0)], '#5bb5db', { alpha: .24 });
    if (n % 6 === 0) s.line([a, offset(a, 0, 3.76, 0)], '#85accc', .034);
  }
  for (const y of [bottom, 1.98, level]) s.ring(radius, [0, y, 0], y === level ? teal : '#82a4c1', .046);
  for (let n = 1; n <= 4; n++) {
    const y = bottom + n * .82;
    s.rod([1.54, y, .1], [1.89, y, .1], .027, ink);
    if (n % 2 === 0) s.label([2.37, y, .1], n / 2 + ' L', .28);
  }
  for (let k = 0; k < count; k++) {
    const a = TAU * (k % 4) / 4 + .33 * sin(k + t) + .28 * t;
    const h = (.5 + Math.floor(k / 4) + .11 * sin(k + t * 1.65)) / (count / 4);
    const p = turn(a, .91 + .29 * sin(t + k), bottom + h * (level - bottom));
    s.ball(p, .154, orange);
    if (k === 3) s.mark('Solute particle', p);
  }
  s.mark('Liquid level', [-radius, level, 0]);
}

function electrochem(s, i, t) {
  s.shadow([0, -1.82, 0], 3.98, .63);
  const wire = u => {
    const angle = PI * u;
    return [-2.24 * cos(angle), .47 + 1.44 * sin(angle), -.29];
  };
  const bridge = u => [-1.44 * cos(PI * u), -.65 + 1.47 * sin(PI * u), .42];
  tube(s, wire, .069, 'copper', 32);
  tube(s, bridge, .176, '#bddae1', 32);
  for (const d of [-1, 1]) {
    const x = 2.24 * d;
    s.box([x, -1, 0], [2.31, 1.39, 1.99], d < 0 ? '#8ec4de' : '#73c0bc', { alpha: .26, edge: s.guide });
    s.box([x, -.42, -.29], [.54, 2.07, .38], d < 0 ? 'steel' : 'copper', { radius: .059 });
    s.label([x + d * .51, .63, .03], d < 0 ? '−' : '+', .46);
    for (let k = 0; k < 6; k++) {
      const a = k * 2.39 + t * .43;
      s.ball([x + .73 * cos(a), -1 + .38 * sin(k + t * .51), .74 * sin(a)], .082, k % 2 ? blue : red);
    }
    if (i === 0) s.mark(d < 0 ? 'Anode' : 'Cathode', [x, .07, -.29]);
    if (i === 2) {
      const u = (t * .23) % 1;
      const ion = offset(bridge(d < 0 ? 1 - u : u), 0, 0, .17);
      s.ball(ion, .144, d < 0 ? blue : red, 1, .14);
      s.label(ion, d < 0 ? '−' : '+', .24, white, .29);
    }
  }
  for (let k = 0; k < 6; k++) {
    const p = wire((t * .26 + k / 6) % 1);
    s.ball(p, i === 1 ? .136 : .084, blue, 1, .13);
    if (i === 1 && k === 0) s.mark('Electron', p);
  }
  s.arrow([-.59, 2.22, 0], [.69, 2.22, 0], blue, .054);
  if (i === 1) s.mark('External wire', wire(.23));
  else s.mark('Salt bridge', bridge(.5));
  if (i === 2) s.mark('Electrolyte', [2.79, -1.27, .92]);
}

function kinetics(s, i, t) {
  // In this idealised A + BC collision the coloured centres keep their
  // identity. Only the third approach permits the B–C link to be replaced.
  const u = (t * (i === 0 ? .15 : .25)) % 1;
  const hit = .46, after = Math.max(0, (u - hit) / (1 - hit));
  const gap = u < hit ? 1 - u / hit : after;
  const rebound = i < 2 ? gap * 2.49 : Math.max(0, 1 - u / hit) * 2.49;
  const a = [-1.05 - rebound + .88 * after, 0, .1];
  const b = [i === 1 ? 1.1 + after : .88 * after, 0, .1];
  const c = [i === 1 ? after : 1.1 + (i === 2 ? 2.46 : .88) * after, 0, .1];
  const formed = i === 2 && u >= hit;
  s.shadow([0, -.91, 0], 4.26, .44);
  s.rod(b, formed ? a : c, .112, 'steel', -.31);
  for (const [atom, label, hue] of [[a, 'A', teal], [b, 'B', red], [c, 'C', gold]]) {
    s.ball(atom, .468, hue);
    s.label(atom, label, .35, white, .48);
  }
  const x = i === 0 ? .73 : 1.76;
  s.arrow([-3.32, 1.43, 0], [-3.32 + x, 1.43, 0], teal, .061);
  s.label([0, -1.59, 0], ['A + BC → A + BC', 'A + CB → A + CB', 'A + BC → AB + C'][i], .37);
  s.mark('Incoming A', a);
  s.mark('Reactive end B', b);
  s.mark('Other end C', c);
}

function blocks(s, i, t) {
  // The central transition block, then two separate fourteen-place strips.
  // Only example element symbols are printed so the full layout fits phones.
  const pos = (column, row, lifted = false) => [(column - 8.5) * .46,
    1.94 - row * .436 - (row >= 7 ? .32 : 0), lifted ? .48 + .063 * sin(1.9 * t) : 0];
  const samples = [[7, 3, 'Fe'], [8, 7, 'Eu'], [8, 8, 'Am']];
  const [col, row, symbol] = samples[i];
  for (let r = 0; r < 9; r++) {
    for (let c = 0; c < 18; c++) {
      if (r === 0 && c !== 0 && c !== 17 || r > 0 && r < 3 && c > 1 && c < 12 ||
          r >= 7 && (c < 3 || c > 16)) continue;
      const group = r >= 7 ? r - 6 : c >= 2 && c < 12 ? 0 : -1;
      const active = group === i, sample = r === row && c === col;
      s.box(pos(c, r, active), [.411, .386, active ? .48 : .184],
        sample ? gold : active ? [blue, teal, violet][i] : '#bac5d1', { radius: .036, alpha: active ? 1 : .63 });
    }
  }
  const selected = pos(col, row, true);
  s.label(selected, symbol, .24, ink, .32);
  s.mark(['Iron', 'Europium', 'Americium'][i], selected);
  s.mark(['d block', '4f row', '5f row'][i], pos(i === 0 ? 3 : 13, row, true));
}

function complex(s, i, t) {
  const centre = [0, 0, 0], n = 2 + i * 2;
  const sites = [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]];
  const ends = sites.slice(0, n).map(([x, y, z]) => {
    const a = .57 + .12 * sin(.81 * t);
    const v = y * cos(.49) - z * sin(.49), w = y * sin(.49) + z * cos(.49);
    return [2.03 * (x * cos(a) + w * sin(a)), 2.03 * v, 2.03 * (w * cos(a) - x * sin(a))];
  });
  s.shadow([0, -2.24, 0], 3.02, .42);
  for (let j = 0; j < n; j++) {
    const p = ends[j];
    for (let k = j + 1; k < n; k++) {
      if (j + 1 === k && j % 2 === 0) continue;
      s.line([p, ends[k]], s.guide, .016, { dash: true, opacity: .62 });
    }
    s.rod(mix(centre, p, .24), mix(centre, p, .84), .091, 'silver', -.12);
    s.ball(p, .369, teal);
  }
  s.ball(centre, .54, violet);
  s.mark('Metal centre', centre);
  s.mark('Ligand', ends[0]);
  if (n === 6) s.mark('Axial ligand', ends[4]);
}

// Organic structures use a skeletal convention with carbon-bound H omitted.
// An O–H or N–H bond is shown explicitly. The camera can turn every model.
const colours = { C: carbonGrey, O: '#dd433f', H: '#ebf0f5', Cl: '#54a844', N: blue };
function structure(s, t) {
  const angle = .17 * sin(t * .83);
  const view = ([x, y, z]) => [x * cos(angle) + z * sin(angle), y, z * cos(angle) - x * sin(angle)];
  function atom(p, element, label) {
    const r = element === 'H' ? .269 : element === 'Cl' ? .494 : .43;
    const centre = view(p);
    s.ball(centre, r, colours[element]);
    s.label(centre, element, .315, element === 'H' ? ink : white, r + .03);
    if (label) s.mark(label, centre);
  }
  function bond(a, b, double = false) {
    const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
    for (const gap of double ? [-.126, .126] : [0]) {
      s.rod(view(offset(mix(a, b, .21), -gap * dy / len, gap * dx / len, 0)),
        view(offset(mix(a, b, .79), -gap * dy / len, gap * dx / len, 0)), .09, 'steel', -.23);
    }
  }
  function phenyl() {
    const points = path(6, u => [-.83 + 1.2 * cos(TAU * u), 1.2 * sin(TAU * u), 0]);
    for (let k = 0; k < 6; k++) {
      bond(points[k], points[k + 1]);
      atom(points[k], 'C', k === 3 ? 'Aromatic ring' : undefined);
    }
    s.line(path(40, u => view([-.83 + .71 * cos(TAU * u), .71 * sin(TAU * u), 0])), s.guide, .056);
    return points[0];
  }
  s.shadow([0, -1.93, 0], 3.51, .47);
  return { atom, bond, phenyl, view };
}

function halogen(s, i, t) {
  const { atom, bond, phenyl } = structure(s, t);
  const c = i === 2 ? phenyl() : [0, .22, 0];
  if (i !== 2) {
    atom(c, 'C', 'Carbon bonded to chlorine');
    const left = [-1.33, -.29, -.32];
    atom(left, 'C');
    bond(c, left);
    if (i === 1) {
      const front = [-.26, 1.29, 1.02];
      atom(front, 'C');
      bond(c, front);
    }
  }
  const chlorine = offset(c, 1.47, i === 2 ? 0 : -.61, .07);
  bond(c, chlorine);
  atom(chlorine, 'Cl', 'Chlorine');
}

function alcohol(s, i, t) {
  const { atom, bond, phenyl } = structure(s, t);
  const o = i === 1 ? [1.68, 0, 0] : [.51, .37, 0];
  const start = i === 1 ? phenyl() : [-.78, -.21, -.32];
  atom(o, 'O', 'Oxygen atom');
  if (i !== 1) atom(start, 'C', 'Carbon atom');
  bond(start, o);
  if (!i) {
    const end = [-1.97, .49, .11];
    atom(end, 'C');
    bond(start, end);
  }
  const p = offset(o, i === 2 ? 1.25 : .71, i === 1 ? .87 : -.82, .44);
  atom(p, i === 2 ? 'C' : 'H', i === 2 ? 'Second carbon' : 'Hydroxyl hydrogen');
  bond(o, p);
}

function carbonyl(s, i, t) {
  const { atom, bond } = structure(s, t);
  const c = [0, -.22, 0], o = [0, 1.28, 0], methyl = [-1.36, -.98, 0];
  atom(c, 'C', 'Carbonyl carbon');
  atom(o, 'O', 'Carbonyl oxygen');
  atom(methyl, 'C');
  bond(c, o, true);
  bond(c, methyl);
  const next = [i === 0 ? .99 : 1.36, i === 0 ? -.78 : -.98, 0];
  atom(next, ['H', 'C', 'O'][i], ['Aldehyde hydrogen', 'Second carbon', 'Hydroxyl group'][i]);
  bond(c, next);
  if (i === 2) {
    const h = [2.16, -.33, .02];
    bond(next, h);
    atom(h, 'H');
  }
}

function amine(s, i, t) {
  const { atom, bond, view } = structure(s, t);
  const n = [0, .45, 0];
  atom(n, 'N', 'Nitrogen atom');
  for (const d of [-1, 1]) s.ball(view([d * .135, 1.14, 0]), .086, violet);
  s.mark('Lone pair', view([0, 1.14, 0]));
  for (let j = 0; j < 3; j++) {
    const methyl = j <= i, a = TAU * j / 3 - PI / 6;
    const p = turn(a, methyl ? 1.58 : 1.22, methyl ? -.21 : -.08);
    bond(n, p);
    atom(p, methyl ? 'C' : 'H', j === 0 ? 'Methyl group' : undefined);
  }
}

function biomolecule(s, i, t) {
  const units = [1, 2, 6][i];
  const scale = i === 2 ? .49 : i === 1 ? 1.06 : 1.49;
  s.shadow([0, -1.94, 0], 3.94, .47);
  let previous;
  for (let j = 0; j < units; j++) {
    const x = (j - (units - 1) / 2) * scale * 2.54;
    const y = i === 2 ? .52 * sin(j * 1.04 + t * .52) : .21 * sin(j + t * .61);
    const z = i === 2 ? .84 * cos(j * 1.04 + t * .52) : .22 * cos(t * .6 + j);
    const hue = j % 2 ? teal : blue;
    const vertices = path(6, u => [x + scale * cos(TAU * u), y + scale * sin(TAU * u), z]);
    for (const side of [-1, 1]) s.face(vertices.slice(0, 6).map(v => offset(v, 0, 0, .182 * side)), hue, { alpha: .75 });
    for (let k = 0; k < 6; k++) {
      s.rod(vertices[k], vertices[k + 1], .065, hue);
      s.ball(vertices[k], .087, hue);
    }
    s.label([x, y, z], j + 1, .31, white, .24);
    if (previous) {
      const p = mix(previous, vertices[3], .5);
      s.rod(previous, vertices[3], .068, 'steel');
      s.ball(p, .102, red);
      if (j === 1) s.mark('Sugar linkage', p);
    }
    previous = vertices[0];
    if (!j) s.mark('Glucose unit', [x, y, z]);
  }
}

export const scienceScenes = {
  flower, human, health, inheritance, dna, evolution, immunity, microbes,
  biotech, applications, population, ecosystem, diversity, solution, electrochem,
  kinetics, blocks, complex, halogen, alcohol, carbonyl, amine, biomolecule,
};
