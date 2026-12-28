import { studyArt } from '@/lib/studyArt';
import { chapterDiagram } from '@/lib/courseOutline';
import './course-artwork.css';

// Original printed plates. No remote images, text in paths or ids shared by multiple covers.
const sequence = (size, draw) => Array.from({ length: size }, (_, index) => draw(index));
// Field lines diverge from a positive charge. The second plate shows
// two like charges, with a zero-field point halfway between them.
function ElectricField({ pair }) {
  const charge = <g>
    <circle r="14" fill="#ffda86" />
    <path d="M-6 0H6M0-6V6" stroke="#103d78" strokeWidth="2.7" strokeLinecap="round" />
  </g>;
  if (pair) return <g transform="translate(120 75)">
    {[-1,1].map(sign => <g key={sign} transform={'scale(' + sign + ' 1) translate(-35 0)'}>
      <path d="M-100 0H32" fill="none" stroke="#b5eaff" strokeWidth="1.2" />
      {[-1,1].map(side => <g key={side} transform={'scale(1 ' + side + ')'} fill="none">
        <path d="M0 0L-100 41M0 0Q-32 46-84 91M0 0Q-3 50-24 90M0 0Q26 30 12 92M0 0C31 12 32 23 30 95"
          stroke="#abebff" strokeWidth="1.15" />
        <path d="M-47 16L-54 22L-45 22ZM-4 43L-10 50L-11 41ZM25 37L30 46L33 36Z" fill="white" />
      </g>)}
      {charge}
    </g>)}
  </g>;
  return <g transform="translate(120 75)">
    {[30,52,74].map(r => <circle key={r} r={r} fill="none" stroke="#a0f4ff" opacity=".34" strokeWidth=".85" />)}
    {sequence(16,i => <g key={i} transform={'rotate(' + i * 22.5 + ')'}>
      <path d="M0-14V-145" stroke="#baf1ff" strokeWidth={i%2 ? 1 : 1.4} opacity={i%2 ? .67 : .95}/>
      {i%2 === 0 && <path d="M0-49L-3.6-39L0-41L3.6-39Z" fill="white" />}
    </g>)}
    {charge}
  </g>;
}

function Plate({ kind, title }) {
  const diagram = chapterDiagram(title || '', kind);
  if (diagram === 'charge') return <ElectricField pair={/midpoint|superposition|like charges|मध्यबिंदु|মধ্যবিন্দু/iu.test(title)} />;
  if (diagram === 'circuit') return <g fill="none" strokeLinecap="round" strokeLinejoin="round">
    <path d="M114 121H84Q70 121 70 107V49Q70 35 84 35H94M146 35H156Q170 35 170 49V107Q170 121 156 121H126" stroke="#c4ecff" strokeWidth="3"/>
    <path d="M94 35l6 -10 10 20 10 -20 10 20 10 -20 6 10M114 103v36M126 112v18" stroke="#ffda8a" strokeWidth="4"/>
    <path d="M95 90a29 29 0 1 1 50 0" stroke="white" strokeWidth="2"/>
    <path d="M93 93a33 33 0 0 1 54 0M90 96a37 37 0 0 1 60 0" stroke="#a2dbff" strokeWidth="1" opacity=".56"/>
    <path d="M120 81l17 -21" stroke="#ffda8a" strokeWidth="3"/>
    <circle cx="120" cy="81" r="5" fill="white"/>
  </g>;
  if (diagram === 'capacitor') return <g transform="translate(120 75) rotate(-18)">
    {[-1,1].map(k => <rect key={k} x={k * 36 - 5} y="-58" width="10" height="116" rx="3" fill={k > 0 ? '#a0edff' : '#ffda8a'}/>)}
    {sequence(6,i => <g key={i} transform={'translate(0 '+(i*18-45)+')'} stroke="white" fill="none" strokeWidth="1.7">
      <path d="M-27 0H26M19 -4l7 4 -7 4M-53 0h8m-4 -4v8M45 0h8"/>
    </g>)}
  </g>;
  if (diagram === 'probability') return <g transform="translate(120 75) rotate(-18)">
    <rect x="-49" y="-49" width="98" height="98" rx="18" fill="#eeeaff" stroke="white" strokeWidth="2"/>
    {[-26,26].map(x => [-26,26].map(y => <circle key={x+','+y} cx={x} cy={y} r="9" fill="#4938a6"/>))}
    <circle r="9" fill="#986116"/>
  </g>;
  if (diagram === 'integral') return <g transform="translate(120 75)" fill="none">
    <path d="M-80 48H84M-55 60V-65" stroke="#efeaff" strokeWidth="1.4" />
    {sequence(11, i => <rect key={i} x={i*10-54} y={29-i*i*.78} width="8.5" height={19+i*i*.78}
      fill={i===8 ? '#ffdc8c' : '#eee7ff'} opacity={i===8 ? 1 : .36+i*.047} />)}
    <path d="M-74 25.88Q-6 47.10 62-75.96" stroke="white" strokeWidth="2.5" />
  </g>;
  switch (kind) {
    case 'mathematics':
      return <g transform="translate(120 75) rotate(-22)" fill="none">
        {sequence(25, i => <ellipse key={i} rx="104" ry="36" transform={'rotate(' + (i - 12) * 4 + ')'}
          stroke={i < 10 ? '#bdaeff' : '#eeeaff'} opacity={0.46 + i / 55} strokeWidth=".95" />)}
        <ellipse rx="104" ry="36" stroke="white" strokeWidth="1.7" />
        <circle cx="0" cy="-36" r="6.7" fill="#ffdb90" /><circle cx="-104" cy="0" r="4.5" fill="white"/>
      </g>;
    case 'physics':
      return <g transform="translate(120 75) rotate(-19)" fill="none">
        {[0,60,120].map((angle,i) => <g key={angle} transform={'rotate(' + angle + ')'}>
          <ellipse rx="86" ry="29" stroke="#9ddcff" strokeWidth="1.25" />
          <ellipse rx="79" ry="23" stroke="white" strokeWidth=".7" opacity=".54" />
          <circle cx={i === 2 ? -86 : 86} r="5.5" fill={i === 1 ? '#83f4eb' : 'white'} />
        </g>)}
        <circle r="22" fill="#b2eaff" opacity=".22"/><circle r="14" fill="#ffda8a"/>
      </g>;
    case 'home':
      return <g transform="translate(120 74) rotate(-15)" fill="none" stroke="#fff">
        <circle r="63" strokeWidth="2"/><circle r="53" strokeWidth="1.25" opacity=".54"/>
        <path d="M0 0V-51A51 51 0 0 1 51 0Z" fill="#ffd190" stroke="none"/>
        <path d="M0 4V51A51 51 0 0 1 -51 4Z" fill="#b7e495" stroke="none"/>
        <path d="M-4 0H-51A51 51 0 0 1 -4 -51Z" fill="#f7f3c7" stroke="none"/>
        <path d="M4 4H51A51 51 0 0 1 4 51Z" fill="#f59567" stroke="none"/>
        <path d="M-77 -45V48M-86 -45V-21Q-77 -8 -68 -21V-45M80 -43Q65 -21 80 7V47Z" strokeWidth="3" strokeLinecap="round"/>
      </g>;
    case 'biology':
      return <g transform="translate(120 75) rotate(48)">
        <path d="M0 122V-71" fill="none" stroke="#d8ffcd" strokeWidth="2"/>
        {sequence(11, i => <g key={i} transform={'translate(0 '+(76-i*14)+') scale('+(1.08-i*i*.007)+')'}>
          <path d="M0 0Q-53 8 -60 -30Q-19 -27 0 0" fill={i%2 ? '#b6efbe' : '#64d5b6'}/>
          <path d="M0 -6Q49 4 58 -40Q16 -34 0 -6" fill={i%2 ? '#73daba' : '#ecffc1'}/>
        </g>)}
        <path d="M0 -63Q-20 -88 0 -112Q20 -85 0 -63" fill="#cffee1"/>
      </g>;
    case 'accountancy':
    case 'business':
      return <g transform="translate(120 76)">
        {kind === 'accountancy' ? <>
          <circle r="72" stroke="#ffe6bf" fill="none" opacity=".5"/>
          <path d="M-4 -60A60 60 0 1 0 56 0H-4Z" fill="#ffe2a2"/>
          <path d="M3 -68A61 61 0 0 1 64 -7H3Z" fill="#fff5e7"/>
          <path d="M-4 0 41 40A60 60 0 0 1 -64 0Z" fill="#ffac57"/>
          <path d="M-89 0H86M0 -84V79" stroke="#fff" opacity=".72" />
        </> : <>
          {sequence(6, i => <rect key={i} x={i * 28 - 80} y={43-i*16} width="20" height={36+i*16} rx="4" fill="white" opacity={.23+i*.12}/>)}
          <path d="M-96 14 -45 -13 -12 -7 62 -61" stroke="#ffde87" strokeWidth="3" fill="none"/>
          <circle cx="62" cy="-61" r="6" fill="#ffde87"/>
        </>}
      </g>;
    case 'economics':
      return <g transform="translate(120 75)" fill="none">
        {sequence(7,i=><path key={i} d={'M-95 '+(i*18-54)+'H95M'+(i*30-90)+' -65V65'} stroke="#cadbff" opacity=".35"/>)}
        <path d="M-89 -55Q-24 24 89 48" stroke="#f5d578" strokeWidth="4"/>
        <path d="M-89 52Q25 30 89 -63" stroke="#e7fff8" strokeWidth="4"/>
        <circle cx="5" cy="20" r="7" fill="#fff"/>
      </g>;
    case 'chemistry':
      return <g transform="translate(120 75)" fill="#99f3ef">
        <path d="M-40 6 -4 -16 34 5 -4 30 -40 6 -73 -13M-4 -16V-55M34 5 67 -14 98 3M67 -14V-51M-4 30V66M34 5V45M-73 -13 -94 -42" stroke="white" strokeWidth="2.5" fill="none"/>
        {[[0,30],[-40,6],[-4,-16],[34,5],[-73,-13],[67,-14],[98,3],[-94,-42],[-4,-55],[67,-51],[34,45],[-4,66]].map(([x,y],i)=>
          <circle key={x+','+y} cx={x} cy={y} r={i<6?11:6} fill={i===3 || i===4 ? '#ffcd8e' : i>5?'white':undefined}/>)}
      </g>;
    case 'sociology':
      return <g transform="translate(120 76)" fill="#f6edff" stroke="#eddfff">
        {sequence(8,i=><g key={i} transform={'rotate('+i*45+')'}>
          <path d="M0 -62 44 44 -62 0 0 -62V0" opacity=".55" fill="none" strokeWidth="1.5"/>
          <circle r="7" cy="-62"/>
        </g>)}
        <circle r="14" fill="#ffcd8e" stroke="none"/>
      </g>;
    case 'geography':
      return <g transform="translate(120 75) rotate(24)" stroke="#b4ffed" fill="none" strokeWidth="1.2">
        <circle r="67" fill="#194963" opacity=".52"/>
        {sequence(5,i=><ellipse key={i} rx={i*14+9} ry="67"/>)}
        {sequence(4,i=><ellipse key={i} ry={i*16+6} rx="67" opacity=".86"/>)}
        <ellipse rx="103" ry="24" transform="rotate(-37)" stroke="#fff" strokeWidth="2"/><circle cx="0" cy="-29" r="5" fill="#ffc77d"/>
      </g>;
    case 'civics':
      return <g transform="translate(120 73)" fill="none" stroke="#e2edff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
        <path d="M-29 55H29M-18 48H18M0 -49V47M-58 -25 0 -35 58 -25"/>
        <circle cy="-39" r="7" fill="#ffc987" stroke="none"/>
        {[-1,1].map(sign=><g key={sign} transform={'scale('+sign+' 1)'}>
          <path d="M28 20 58 -25 88 20" strokeWidth="1.6"/>
          <path d="M28 20H88A32 32 0 0 1 28 20" fill="#fff"/>
        </g>)}
      </g>;
    case 'history':
      return <g transform="translate(120 77)" fill="#ffebcf">
        <path d="M-85 -21 0 -63 85 -21ZM-76 -15H76V-7H-76ZM-81 54H81V60H-81ZM-89 65H89V72H-89Z"/>
        {sequence(6, i => <path key={i} d="M-9 -2H9L7 5V42L9 49H-9L-7 42V5Z" transform={'translate('+(i*26-65)+' 0)'} opacity={.68+i*.06}/>)}
      </g>;
    case 'computer':
      return <g transform="translate(120 75)" strokeLinecap="round" strokeLinejoin="round">
        <g stroke="#c8edff" fill="none" strokeWidth="2">
          {sequence(4, i => <g key={i} transform={'rotate(' + i * 90 + ')'}>
            <path d="M-21 -38V-54H-33M0 -38V-62M21 -38V-54H33" />
            <circle cx="-36" cy="-54" r="3" /><circle cy="-62" r="3" /><circle cx="36" cy="-54" r="3" />
          </g>)}
          <path d="M-38 0H-91M38 0H91" /><circle cx="-95" r="4" /><circle cx="95" r="4" />
        </g>
        <rect x="-38" y="-38" width="76" height="76" rx="9" fill="#163d66" stroke="#fff" strokeWidth="3" />
        {sequence(4, i => <rect key={i} x={i % 2 * 26 - 23} y={i < 2 ? -23 : 3}
          width="20" height="20" rx="3" fill={i === 1 ? '#ffda8a' : '#a2edff'} />)}
      </g>;
    case 'music':
      return <g transform="translate(120 75) rotate(-8)" fill="#fff">
        {sequence(5, i => <path key={i} d={'M-101 ' + (i * 15 - 25) + 'q50-22 101 0t101 0'}
          fill="none" stroke="#c5edff" strokeWidth="1.6" opacity=".68" />)}
        <path d="M-22 35V-42L56-52V25H50V-31L-16-23V35Z" />
        <ellipse cx="-35" cy="35" rx="19" ry="14" transform="rotate(-20 -35 35)" fill="#ffda8a" />
        <ellipse cx="37" cy="25" rx="19" ry="14" transform="rotate(-20 37 25)" />
      </g>;
    case 'sports':
      return <g transform="translate(121 75) rotate(-22)" stroke="#14446c" fill="none" strokeWidth="3">
        <circle r="58" fill="#ffcf85" stroke="#fff" />
        <path d="M-58 0H58M0-58V58M-43-39Q5 0-43 39M43-39Q-5 0 43 39" />
        <path d="M-72-13H-93M-70 0H-107M-72 13H-92" stroke="#c5edff" strokeLinecap="round" />
      </g>;
    case 'arts':
      return <g transform="translate(120 75) rotate(-18)">
        <path d="M-77 7C-77-44-24-61 12-54C72-43 80-8 57 8C40 19 17 3 14 21C12 37 25 57-12 56C-43 56-77 38-77 7Z" fill="#fff3d7" />
        <ellipse cx="-11" cy="25" rx="12" ry="9" fill="#205475" />
        <circle cx="-52" cy="5" r="11" fill="#ed946c" />
        <circle cx="-33" cy="-21" r="11" fill="#e1ae43" />
        <circle cy="-31" r="11" fill="#27a692" />
        <circle cx="33" cy="-20" r="11" fill="#6956ae" />
        <g transform="translate(53 30) rotate(55)">
          <path d="M-5-14Q-4-73 0-76Q4-73 5-14Z" fill="#fff" />
          <path d="M-6-15H6V2H-6Z" fill="#b5eaff" />
          <path d="M-6 2H6C16 16 0 26-12 29Q-5 20-8 14Q-10 8-6 2Z" fill="#ffcb80" />
        </g>
      </g>;
    case 'psychology':
      return <g transform="translate(120 75)" fill="none">
        {sequence(13,i=><circle key={i} cx={-51+i*8.5} r={35+16*Math.sin(i*Math.PI/12)} stroke={i===6?'#ffde9e':'#f2e5ff'} opacity=".84" strokeWidth={i===6?3:1.15}/>)}
      </g>;
    default:
      return <g transform="translate(120 73)">
        <path d="M-81 -30Q-47 -34 0 -11Q51 -36 81 -30V53Q43 44 0 66Q-43 44 -81 53Z" fill="#fff" opacity=".6"/>
        {[-1,1].map(side=><g key={side} transform={'scale('+side+' 1)'}>
          <path d="M0 -18Q32 -47 71 -47V36Q33 36 0 58" fill="#ffebc6"/>
          <path d="M0 -18Q14 -45 55 -58V24Q21 34 0 58" fill="#fff"/>
          {sequence(5,i=><path key={i} d="M10 -13Q23 -29 44 -36" transform={'translate(0 '+i*11+')'} stroke="#916a62" opacity=".52" strokeWidth="1.4" fill="none"/>)}
        </g>)}
      </g>;
  }
}

export default function CourseArtwork({ subject, title }) {
  const kind = studyArt({ subject, title });
  return <span className="course-plate" data-subject={kind} aria-hidden="true">
    <svg viewBox="0 0 240 150" focusable="false" preserveAspectRatio="xMidYMid slice">
      <Plate kind={kind} title={title} />
    </svg>
  </span>;
}
