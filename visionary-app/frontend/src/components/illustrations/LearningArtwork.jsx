import { useId } from 'react';
import './learning-artwork.css';

function NumberNode({ x, y, value, prime = false, root = false }) {
  return <g className={root ? 'v-art-number-root' : 'v-art-number-node'} transform={`translate(${x} ${y})`}>
    {root ? <>
      <rect className="v-art-depth" x="-42" y="-35" width="84" height="84" rx="25" />
      <rect className="v-art-paper" x="-42" y="-42" width="84" height="84" rx="25" />
      <rect className="v-art-edge" x="-42" y="-42" width="84" height="84" rx="25" />
      <path className="v-art-paper-highlight" d="M-20-42h40" />
    </> : <>
      <circle className="v-art-depth" cy="6" r={prime ? 28 : 32} />
      <circle className={prime ? 'v-art-accent' : 'v-art-paper'} r={prime ? 28 : 32} />
      {prime ? <path className="v-art-accent-highlight" d="M-19-17a26 26 0 0 1 24-7" />
        : <>
          <circle className="v-art-edge" r="32" />
          <path className="v-art-paper-highlight" d="M-21-19a29 29 0 0 1 25-9" />
        </>}
    </>}
    <text className={prime ? 'v-art-on-accent' : 'v-art-ink'} textAnchor="middle" dominantBaseline="central">{value}</text>
  </g>;
}

function ArithmeticScene() {
  return <>
    <g className="v-art-branches">
      <path d="M160 96 121 130M200 96l19 34M220 180l-19 32M246 180l9 32" />
    </g>
    <NumberNode x="180" y="66" value="12" root />
    <NumberNode x="106" y="154" value="2" prime />
    <NumberNode x="234" y="154" value="6" />
    <NumberNode x="197" y="240" value="2" prime />
    <NumberNode x="257" y="240" value="3" prime />
  </>;
}

function ElectricFieldScene() {
  const id = useId();
  const warm = id + '-positive';
  const cool = id + '-negative';
  const flux = id + '-field';
  const charges = [[110, warm, 'var(--field-warm)'], [250, cool, 'var(--field-cool)']];
  // Mirrored field lines leave the positive charge and enter the negative
  // charge. Each arrow lies at the horizontal tangent of its curve.
  const lines = [[156, 132], [140, 100], [112, 64], [72, 30], [8, -8], [-96, -52]];
  return <g transform="rotate(-12 180 160)">
    <defs>
      <linearGradient id={flux}>
        <stop stopColor="var(--field-warm)" /><stop offset=".5" stopColor="var(--art-accent)" />
        <stop offset="1" stopColor="var(--field-cool)" />
      </linearGradient>
      {charges.map(([, key, color]) => <radialGradient key={key} id={key} cx=".34" cy=".24" r=".8">
        <stop stopColor="color-mix(in srgb, white 52%, var(--charge))" style={{ '--charge': color }} />
        <stop offset=".46" stopColor={color} />
        <stop offset="1" stopColor="color-mix(in srgb, black 28%, var(--charge))" style={{ '--charge': color }} />
      </radialGradient>)}
    </defs>
    <g fill="none" stroke={'url(#' + flux + ')'} strokeWidth={1.75} strokeLinecap="round">
      {[-1, 1].map(side => <g key={side} transform={'translate(0 160) scale(1 ' + side + ') translate(0 -160)'}>
        {lines.map(([x, y], index) => <g key={x} opacity={1 - index * .115}>
          <path d={'M110 160C' + x + ' ' + y + ' ' + (360 - x) + ' ' + y + ' 250 160'} />
          <path d="M-4 -3 1 0-4 3" stroke="var(--art-accent)" strokeLinejoin="round"
            transform={'translate(180 ' + (40 + .75 * y) + ')'} />
        </g>)}
      </g>)}
      <path d="M110 160H250m-140 0H-20m270 0h130" stroke="var(--art-accent)" opacity=".66" />
      <path d="M176 157l5 3-5 3" stroke="var(--art-accent)" />
    </g>
    <g data-crop-essential="charges">
      {charges.map(([x, key, color]) => <g key={key} transform={'translate(' + x + ' 160)'}>
        <circle r="36" fill={color} opacity=".09" />
        <circle r="28" fill={color} opacity=".15" />
        <circle r="22" fill={'url(#' + key + ')'} />
        <path d={key === warm ? 'M-8 0H8M0-8V8' : 'M-8 0H8'} stroke="var(--art-on-accent-color)" strokeWidth="3" strokeLinecap="round" />
      </g>)}
    </g>
  </g>;
}

function QuadraticScene() {
  const fill = useId();
  return <g stroke="var(--art-accent)" strokeWidth={1.75} strokeLinecap="round" fill="none">
    <defs>
      <linearGradient id={fill} x1="0" x2="0" y1="0" y2="1">
        <stop stopColor="var(--art-accent)" stopOpacity=".02" />
        <stop offset="1" stopColor="var(--art-accent)" stopOpacity=".28" />
      </linearGradient>
    </defs>
    <g strokeWidth="1" opacity=".15">
      {Array.from({ length: 9 }, (_, i) => <path key={i} d={'M' + (52 + i * 32) + ' 48v224'} />)}
      {Array.from({ length: 8 }, (_, i) => <path key={i} d={'M52 ' + (48 + i * 32) + 'h256'} />)}
    </g>
    <path d="M42 176h276m-6-6 6 6-6 6M180 284V36l-6 6m6-6 6 6" stroke="var(--art-ink-color)" opacity=".6" />
    <path d="M68 44Q180 436 292 44" fill={'url(#' + fill + ')'} strokeWidth="4" />
    {[116, 244].map(x => <circle key={x} cx={x} cy="176" r="6" strokeWidth="3" fill="var(--v-surface)" />)}
    <circle cx="180" cy="240" r="7" fill="var(--art-accent)" />
  </g>;
}

function MathematicsScene() {
  return <>
    <g className="v-art-paper-group">
      <rect className="v-art-depth" x="80" y="58" width="200" height="216" rx="30" />
      <rect className="v-art-paper" x="80" y="50" width="200" height="216" rx="30" />
      <rect className="v-art-edge" x="80" y="50" width="200" height="216" rx="30" />
      <path className="v-art-paper-highlight" d="M110 50h90" />
    </g>
    <path className="v-art-geometry-fill" d="M116 218V100l128 118Z" />
    <path className="v-art-geometry" d="M116 218V100l128 118ZM116 194h24v24" />
    <path className="v-art-angle" d="M216 218a28 28 0 0 0-8-19" />
    <g className="v-art-points"><circle cx="116" cy="100" r="5.5" /><circle cx="116" cy="218" r="5.5" /><circle cx="244" cy="218" r="5.5" /></g>
    <g className="v-art-labels"><text x="94" y="158">a</text><text x="176" y="244">b</text><text x="188" y="151">c</text></g>
  </>;
}

function ScienceScene() {
  return <>
    <g className="v-art-bonds"><path d="M180 140 108 196M180 140l72 56" /></g>
    <g className="v-art-molecule">
      <circle className="v-art-depth" cx="180" cy="148" r="56" />
      <circle className="v-art-accent" cx="180" cy="140" r="56" />
      <ellipse className="v-art-highlight" cx="160" cy="117" rx="17" ry="12" transform="rotate(-35 160 117)" />
      <text className="v-art-on-accent v-art-molecule-label" x="180" y="142" textAnchor="middle" dominantBaseline="central">O</text>
      <circle className="v-art-depth" cx="108" cy="204" r="32" />
      <circle className="v-art-paper" cx="108" cy="196" r="32" />
      <circle className="v-art-edge" cx="108" cy="196" r="32" />
      <path className="v-art-paper-highlight" d="M87 177a29 29 0 0 1 25-9" />
      <text className="v-art-ink v-art-hydrogen" x="108" y="198" textAnchor="middle" dominantBaseline="central">H</text>
      <circle className="v-art-depth" cx="252" cy="204" r="32" />
      <circle className="v-art-paper" cx="252" cy="196" r="32" />
      <circle className="v-art-edge" cx="252" cy="196" r="32" />
      <path className="v-art-paper-highlight" d="M231 177a29 29 0 0 1 25-9" />
      <text className="v-art-ink v-art-hydrogen" x="252" y="198" textAnchor="middle" dominantBaseline="central">H</text>
    </g>
  </>;
}

function SocialScene() {
  return <>
    <g className="v-art-paper-group">
      <rect className="v-art-depth" x="80" y="58" width="200" height="216" rx="30" />
      <rect className="v-art-paper" x="80" y="50" width="200" height="216" rx="30" />
      <path className="v-art-terrain-back" d="M80 166c28-36 58-52 88-35 27 15 43 6 68-13 17-13 31-13 44-5v125c0 16-12 28-28 28H108c-16 0-28-12-28-28Z" />
      <path className="v-art-terrain-front" d="M80 202c32-30 60-29 88-8 29 22 58 13 112-25v69c0 16-12 28-28 28H108c-16 0-28-12-28-28Z" />
      <path className="v-art-contour" d="M96 171c26-26 49-33 72-20 26 15 47 2 70-14M96 205c28-20 51-17 76 1 25 18 50 8 80-12" />
      <path className="v-art-route" d="M112 211c13-54 45-80 82-60 26 14 24 39 56 45" />
      <g className="v-art-map-points"><circle cx="112" cy="211" r="8.5" /><circle cx="194" cy="151" r="8.5" /><circle cx="250" cy="196" r="8.5" /></g>
      <g className="v-art-map-centers"><circle cx="112" cy="211" r="2.5" /><circle cx="194" cy="151" r="2.5" /><circle cx="250" cy="196" r="2.5" /></g>
      <rect className="v-art-edge" x="80" y="50" width="200" height="216" rx="30" />
      <path className="v-art-paper-highlight" d="M110 50h90" />
    </g>
  </>;
}

function LearningScene() {
  return <>
    <path className="v-art-route" d="M100 104c32-42 111-46 160-5" />
    <g className="v-art-journey-points"><circle cx="100" cy="104" r="11" /><circle cx="180" cy="68" r="11" /><circle cx="260" cy="99" r="11" /></g>
    <g className="v-art-book">
      <path className="v-art-depth" d="M80 138c36-15 68-8 100 17 32-25 64-32 100-17v106c-36-15-68-8-100 17-32-25-64-32-100-17Z" />
      <path className="v-art-paper" d="M80 130c36-15 68-8 100 17 32-25 64-32 100-17v106c-36-15-68-8-100 17-32-25-64-32-100-17Z" />
      <path className="v-art-edge" d="M80 130c36-15 68-8 100 17 32-25 64-32 100-17v106c-36-15-68-8-100 17-32-25-64-32-100-17Z" />
      <path className="v-art-book-lines" d="M180 147v106M102 160c25-6 43 0 58 11M102 184c25-6 43 0 58 11M200 171c15-11 33-17 58-11M200 195c15-11 33-17 58-11" />
    </g>
  </>;
}

const scenes = {
  'electric-field': ElectricFieldScene,
  quadratic: QuadraticScene,
  arithmetic: ArithmeticScene,
  mathematics: MathematicsScene,
  science: ScienceScene,
  'social-science': SocialScene,
  learning: LearningScene,
};

/**
 * Reference basis: Apple HIG Images and Icons — original vector artwork, one
 * recognizable metaphor, logical layers, subtle depth, and safe crop zones;
 * nothing copied. The adjacent title carries the meaning for assistive tech.
 */
export default function LearningArtwork({ kind = 'learning' }) {
  const Scene = scenes[kind] ?? LearningScene;
  return <svg className="v-learning-art shrink-0" data-art={kind} viewBox="0 0 360 320"
    preserveAspectRatio="xMidYMid slice" focusable="false">
    <rect className="v-art-canvas" width="360" height="320" />
    <g className="v-art-essential"><Scene /></g>
  </svg>;
}
