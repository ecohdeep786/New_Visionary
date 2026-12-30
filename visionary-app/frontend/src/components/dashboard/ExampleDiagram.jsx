import { exampleModels, exampleSettings } from '@/lib/chapterExamples';
import LabDiagram from './LabDiagram';
import LessonCanvas from './LessonCanvas';
import { useId } from 'react';

function Arrow({ from, to, y, color = 'var(--demo-blue)' }) {
  return <g transform={`translate(${from} ${y}) scale(${Math.sign(to - from)} 1)`} fill={color}>
    <path d={`M0 -2 H${Math.abs(to - from) - 11} v-5 l12 7 -12 7 v-5 H0 Z`} />
  </g>;
}

function Midpoint({ value }) {
  return <>
    <path d="M60 106H360 M210 49V163" stroke="currentColor" strokeDasharray="4 6" opacity=".33"/>
    {[66,354].map((x, i) => <g key={x} transform={`translate(${x} 106)`}>
      <circle r="43" fill={i ? 'var(--demo-orange)' : 'var(--demo-blue)'} opacity=".09"/>
      <circle r="29" fill={i ? 'var(--demo-orange)' : 'var(--demo-blue)'}/>
      <path d={i && value ? 'M-11 0H11' : 'M-11 0H11M0 -11V11'} stroke="var(--demo-contrast)" strokeWidth="4" strokeLinecap="round"/>
      <text y="76">{i && value ? '−q' : '+q'}</text>
    </g>)}
    <circle cx="210" cy="106" r="5" fill="currentColor"/>
    <Arrow from={210} to={282} y={88} />
    <Arrow from={210} to={value ? 282 : 138} y={124} color="var(--demo-orange)" />
    <text x="210" y="181">E = {value ? '2E₁ →' : '0'}</text>
  </>;
}

function Circuit({ value }) {
  return <>
    <g stroke="currentColor" strokeWidth="3" fill="none" strokeLinejoin="round">
      <path d="M199 162H73Q56 162 56 145V73Q56 56 73 56H146 M274 56H347Q364 56 364 73V145Q364 162 347 162H220"/>
      <path d="M146 56H154L162 42L178 70L194 42L210 70L226 42L242 70L258 42L266 56H274" stroke="var(--demo-orange)" strokeWidth="4"/>
      <path d="M199 139V185 M220 149V175" strokeWidth="5" stroke="var(--demo-blue)"/>
    </g>
    <text x="210" y="27">3 Ω</text>
    <text x="178" y="152">+</text><text x="242" y="152">−</text>
    <text x="209" y="211">{(value + 1) * 3} V</text>
    <Arrow from={90} to={125} y={56}/>
    <text x="210" y="116" fill="var(--demo-blue)" fontSize="30">{value + 1} A</text>
  </>;
}

function Plates({ value }) {
  const gap = 40 * (value + 1);
  return <>
    {[1,2,3,4].map(n => <Arrow key={n} from={220-gap} to={200+gap} y={n*35+17}/>)}
    {[-1,1].map(sign => <g key={sign} transform={`translate(${210+sign*gap} 0)`}>
      <rect x="-7" y="25" width="14" height="159" rx="5" fill={sign<0 ? 'var(--demo-orange)' : 'var(--demo-blue)'}/>
      {[42,73,104,135,166].map(y => <text key={y} x={sign*26} y={y+6}>{sign<0 ? '+' : '−'}</text>)}
    </g>)}
    <path d={`M${210-gap} 198v9h${2*gap}v-9`} stroke="currentColor" strokeWidth="1.5" opacity=".45" fill="none"/>
    <rect x="183" y="195" width="54" height="23" fill="var(--demo-paper)"/>
    <text x="210" y="213">{value ? value+1 : ''}d</text>
  </>;
}

function Tangent({ value }) {
  const x = value - 1;
  const point = n => `${210 + 61*n} ${178 - 29*(x*x + 2*x*(n-x))}`;
  return <>
    <path d="M26 178H390M210 204V16" stroke="currentColor" strokeWidth="1.8" opacity=".5"/>
    <text x="400" y="181">x</text><text x="228" y="25">y</text>
    <path d="M27 -83Q210 439 393 -83" fill="none" strokeWidth="4" stroke="var(--demo-blue)"/>
    <path d={`M${point(-3)} L${point(3)}`} stroke="var(--demo-orange)" strokeWidth="3.5" />
    <path d={`M${point(x)} V178`} stroke="currentColor" strokeDasharray="4 5" opacity=".55"/>
    <circle cx={210 + 61*x} cy={178 - 29*x*x} r="8" fill="var(--demo-blue)" stroke="var(--demo-paper)" strokeWidth="3"/>
    <text x={210 + 61*x} y="204">{x}</text>
  </>;
}

const pips = [[4],[0,8],[0,4,8],[0,2,6,8],[0,2,4,6,8],[0,2,3,5,6,8]];
function Outcomes({ value }) {
  return pips.map((dots,i) => {
    const match = value === 0 ? i%2===1 : i>=value+3;
    return <g key={i} transform={`translate(${110+(i%3)*100} ${i<3 ? 61 : 160})`}>
      <rect x="-38" y="-38" width="76" height="76" rx="17" strokeWidth="2" stroke={match?'var(--demo-blue)':'currentColor'} strokeOpacity={match?1:.25} fill={match?'var(--demo-blue)':'var(--demo-paper)'}/>
      {dots.map(dot => <circle key={dot} cx={dot%3*19-19} cy={Math.floor(dot/3)*19-19} r="5.75" fill={match?'var(--demo-contrast)':'currentColor'}/>)}
      {match && <path d="M30 -38 l6 6 13 -15" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round"/>}
    </g>;
  });
}

const diagrams = { field: Midpoint, current: Circuit, plates: Plates, slope: Tangent, chance: Outcomes };

export default function ExampleDiagram({ model, value }) {
  const Diagram = diagrams[model];
  const id = useId();
  return <svg className="demo-drawing" viewBox="0 0 420 224" aria-hidden="true" textAnchor="middle" fontWeight="550" fontSize="18" fill="currentColor">
    <defs><pattern id={id} width="20" height="20" patternUnits="userSpaceOnUse">
      <circle cx="10" cy="10" r="1" opacity=".12" />
    </pattern></defs>
    <rect width="420" height="224" fill={`url(#${id})`}/>
    {Diagram ? <Diagram value={value}/> : <LabDiagram model={model} value={value}/>}
  </svg>;
}

export function ExamplePrint({ model, setting = exampleSettings(model) }) {
  return <span className="example-print" data-tone={exampleModels.indexOf(model) % 4} aria-hidden="true">
    <LessonCanvas model={model} setting={setting} preview/>
  </span>;
}
