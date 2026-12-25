// Each view shares the 420 × 224 drawing area and adaptive palette of ExampleDiagram.
const blue = 'var(--demo-blue)';
const amber = 'var(--demo-orange)';
const line = 'currentColor';

function Segment({ x, y, to, end, color = line, dashed = false, weight = 3 }) {
  return <line x1={x} x2={to} y1={y} y2={end} stroke={color} strokeWidth={weight} strokeLinecap="round"
    strokeDasharray={dashed ? '6 7' : undefined}/>;
}

function Wave({ cycles, centre = 112, height = 55, phase = 0, color = blue }) {
  const points = Array.from({ length: 241 }, (_, i) =>
    [(48 + 1.35 * i).toFixed(2), (centre - height * Math.sin(Math.PI * 2 * cycles * i / 240 + phase)).toFixed(3)].join(','));
  return <polyline points={points.join(' ')} stroke={color} strokeWidth="3.5" strokeLinejoin="round" fill="none"/>;
}

function Orbit({ radius, tracks }) {
  return <>
    {tracks.map(r => <circle key={r} cx="210" cy="112" r={r} fill="none" stroke={blue}
      opacity={r === radius ? 1 : .22} strokeWidth={r === radius ? 4 : 1.5}/>)}
    <Segment x={210} y={112} to={210 + radius} end={112} color={amber}/>
    <circle cx="210" cy="112" r="4"/>
    <circle cx={210 + radius} cy="112" r="7" fill={amber}/>
  </>;
}

function Axes() {
  return <path d="M76 22V180H365" fill="none" stroke={line} strokeWidth="2"/>;
}

function Physics({ model, value }) {
  const n = value + 1;
  switch (model) {
    case 'tracks': return <Orbit radius={n * 30} tracks={[30,60,90]}/>;
    case 'atom': return <Orbit radius={n * n * 10} tracks={[10,40,90]}/>;
    case 'torque': return <>
      {[52,112,172].map(y => <path key={y} d={`M42 ${y}h336m-12 -7 12 7 -12 7`} stroke={blue} fill="none" strokeWidth="3"/>)}
      <g transform={`rotate(${-[0,30,90][value]} 210 112)`}>
        <rect x="126" y="90" width="168" height="44" rx="7" fill={blue}/>
        <path d="M210 90H287q7 0 7 7v30q0 7 -7 7H210Z" fill={amber}/>
        <g fill="var(--demo-contrast)"><text x="151" y="119">S</text><text x="269" y="119">N</text></g>
      </g>
    </>;
    case 'flux': return <>
      <Axes/><text x="34" y="40">6 Wb</text><text x="55" y="185">0</text>
      {[1,2,3].map(i => <g key={i}>
        <Segment x={76} y={180} to={76 + i * 88} end={34} weight={i === n ? 5 : 1.25} color={i === n ? blue : line} dashed={i !== n}/>
        <text x={76 + i * 88} y="206">{i} s</text>
      </g>)}
      <circle cx={76 + 88*n} cy="34" r="7" fill={amber}/>
    </>;
    case 'ac': return <>
      <Segment x={35} y={112} to={385} end={112} weight={2}/><Wave cycles={1} height={74}/>
      <Segment x={48 + 81*value} y={112} to={48 + 81*value} end={[112,38,112,186][value]} dashed color={amber}/>
      <circle cx={48 + 81*value} cy={[112,38,112,186][value]} r="8" fill={amber}/>
      <text x="60" y="38">+4 V</text><text x="358" y="187">−4 V</text>
    </>;
    case 'spectrum': return <>
      <Wave cycles={6/n}/><path d="M48 184v10m0 -5h324m0 -5v10" stroke={line} strokeWidth="2"/>
      <text x="210" y="214">6 m</text>
    </>;
    case 'photon': return <>
      <Wave cycles={n} centre={83} height={45}/>
      <rect x="48" y="162" width="324" height="17" rx="8" opacity=".09"/>
      <rect x="48" y="162" width={108*n} height="17" rx="8" fill={amber}/>
    </>;
    case 'mirror': return <>
      <path d="M34 175H386" stroke={line} strokeWidth="6"/>
      <Segment x={210} y={175} to={210} end={15} weight={2} dashed/>
      {[-1,1].map(side => <g key={side} transform={`rotate(${side * [15,30,60][value]} 210 175)`}
        stroke={side === 1 ? amber : blue} strokeWidth="4" fill="none">
        <path d="M210 175V18"/><path d={side === 1 ? 'M202 86L210 74L218 86' : 'M202 74L210 86L218 74'}/>
      </g>)}
    </>;
    case 'waves': return <>
      <Wave cycles={2} height={31} centre={57}/>
      <Wave cycles={2} height={31} centre={57} phase={value*Math.PI} color={amber}/>
      <path d="M36 100H384" stroke={line} opacity=".25"/><Wave cycles={2} centre={161} height={value === 1 ? 0 : 51}/>
      <text x="22" y="167">Σ</text>
    </>;
    case 'decay': return Array.from({ length:80 }, (_, i) =>
      <circle key={i} cx={75 + (i%10)*30} cy={27 + Math.floor(i/10)*24} r="8" fill={blue} opacity={i < 80 / 2**value ? 1 : .12}/>);
    case 'gate': return <>
      {[value >> 1, value % 2].map((on,i) => <g key={i} transform={`translate(0 ${i*60})`}>
        <Segment x={78} y={82} to={158} end={82} color={on ? blue : line}/>
        <text x="55" y="89">{on}</text></g>)}
      <path d="M158 46H206A66 66 0 0 1 206 178H158Z" strokeWidth="4" stroke={blue} fill="none"/>
      <text x="206" y="120" fontSize="25">&amp;</text>
      <Segment x={272} y={112} to={342} end={112} color={value === 3 ? amber : line}/>
      <circle cx="355" cy="112" r="14" fill={value === 3 ? amber : line} opacity={value === 3 ? 1 : .22}/>
    </>;
    default: return null;
  }
}

function Matrix({ x, scale }) {
  return <g transform={`translate(${x} 112)`} fontSize="25">
    <path d="M-51 -60h-14v120h14M51 -60h14v120H51" stroke={line} fill="none" strokeWidth="3"/>
    <circle cx="-27" cy="27" r="23" fill={blue}/>
    {[1,2,3,4].map(i => <text key={i} x={i%2 ? -27 : 27} y={i > 2 ? 35 : -19}
      fill={i === 3 ? 'var(--demo-contrast)' : line}>{i * scale}</text>)}
  </g>;
}

export default function LabDiagram({ model, value }) {
  const n = value + 1;
  switch (model) {
    case 'map': return <>
      {[1,2,3].map(i => <g key={i} transform={`translate(0 ${i*61-10})`} opacity={i === n ? 1 : .42}>
        <circle cx="86" r="23" fill={blue}/><circle cx="334" r="23" fill={amber}/>
        <g fill="var(--demo-contrast)" fontSize="22"><text x="86" y="8">{i}</text><text x="334" y="8">{i*2+1}</text></g>
        <path d="M120 0h179m-9 -7 10 7 -10 7" stroke={blue} fill="none" strokeWidth="3"/>
        {i === n && <text x="210" y="-9">2x + 1</text>}
      </g>)}
    </>;
    case 'balance': return <g transform={`translate(${210 - (n+2)*30} 0)`}>
      {[0,1,2].map(i => <g key={i} transform={`translate(${i*(n+1)*30} 0)`}>
        <rect y="47" width={i < 2 ? (n+1)*30-3 : 57} height="54" rx="6" fill={i < 2 ? blue : amber}/>
        <text x={i < 2 ? (n+1)*15 : 30} y="80" fill="var(--demo-contrast)">{i < 2 ? 'x' : 2}</text>
      </g>)}
      {Array.from({length:2*n+4},(_,i) => <rect key={i} x={i*30} y="123" width="27" height="40" rx="4" opacity=".24"/>)}
      <text x={(n+2)*30} y="190">{2*n+4}</text>
    </g>;
    case 'vector': {
      const x = value === 1 ? 76 : 184;
      const y = value === 0 ? 180 : 36;
      return <>
        <Axes/>
        <path d={`M76 180H${x}V${y}`} fill="none" stroke={amber} strokeWidth="3" strokeDasharray="5 5"/>
        <Segment x={76} y={180} to={x} end={y} color={blue} weight={5}/>
        <path d="M0 0l-16 -7v14Z" transform={`translate(${x} ${y}) rotate(${[0,-90,-53.13][value]})`} fill={blue}/>
        <text x="184" y="205">3</text><text x="54" y="41">4</text>
        <text x="285" y="97" fontSize="22">{['(3, 0)','(0, 4)','(3, 4)'][value]}</text>
      </>;
    }
    case 'region': return <>
      <path d="M76 180H228L76 28Z" fill={blue} fillOpacity=".16" stroke={blue} strokeWidth="3"/>
      <Axes/><circle cx={value === 1 ? 228 : 76} cy={value === 2 ? 28 : 180} r="8" fill={amber}/>
      <text x="51" y="34">4</text><text x="228" y="204">4</text><text x="55" y="201">0</text>
      <text x="285" y="86">x + y ≤ 4</text>
    </>;
    case 'arcsin': {
      const x = [297,285.34,210][value];
      const y = [112,68.5,25][value];
      return <>
        <circle cx="210" cy="112" r="87" fill="none" stroke={line} strokeWidth="2" opacity=".32"/>
        <path d="M90 112H330M210 10V214" stroke={line} strokeWidth="2"/>
        <Segment x={x} y={112} to={x} end={y} color={amber} weight={5}/>
        <Segment x={210} y={112} to={x} end={y} color={blue} weight={4}/>
        <circle cx={x} cy={y} r="7" fill={blue}/>
        <text x="350" y="88">{['0','½','1'][value]}</text>
      </>;
    }
    case 'matrix': return <>
      <Matrix x={102} scale={1}/><text x="102" y="32">A</text>
      <text x="210" y="119" fontSize="22">× {n}</text>
      <Matrix x={318} scale={n}/><text x="318" y="32">{n}A</text>
    </>;
    case 'area': return <g transform={`translate(${210-35*n} 42)`}>
      {Array.from({length:n*2},(_,i) => <rect key={i} x={i%n*70} y={Math.floor(i/n)*70} width="67" height="67" rx="4"
        fill={blue} opacity={i < n ? .64 : 1}/>)}
      <text x="-24" y="77">2</text><text x={35*n} y="165">{n}</text>
    </g>;
    default: return <Physics model={model} value={value}/>;
  }
}
