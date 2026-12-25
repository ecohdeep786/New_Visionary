// Original spot illustrations. State, counts and actions live in the adjacent HTML.
// Shared ink, paper and a single wash keep the drawings quiet beside course covers.
function Finch({ transform, resting = false }) {
  return <g transform={transform}>
    <path d="M31 38v7m-4 0h7m6-7v7m-3 0h7" />
    <path className="ink" d="M51 15l9 4-9 3z" />
    <path className="paper" d="M5 17c6 5 11 5 16-4C27 2 34 0 42 3c9 3 13 11 11 21-2 11-10 17-21 17C19 41 11 32 5 17Z" />
    <path className="wash" d="M34 21C26 15 19 24 2 18c5 11 17 17 27 14 7-2 9-8 5-11Z" />
    <path d="M17 25q4 2 9 1" strokeWidth="1.6" />
    {resting ? <path d="M41 15q2 3 5 0" /> : <circle className="ink" cx="44" cy="15" r="1.25" />}
  </g>;
}

function Sprig({ transform }) {
  return <g transform={transform} stroke="none" className="mist">
    <path d="M7 49Q6 30 18 9C19 25 9 32 10 49ZM15 19Q9 6 22 0q3 11-7 19ZM10 29Q-2 26 1 12q11 4 9 17ZM10 38q1-14 17-14-4 13-17 14Z" />
  </g>;
}

function Book({ transform, ribbon = false }) {
  return <g transform={transform}>
    <path className="ink" d="M12 0h102l-5 8 5 9H12A8.5 8.5 0 0 1 12 0Z" />
    <path className="paper" d="M19 2h94q-4 6 0 13H19a6.5 6.5 0 1 1 0-13Z" />
    <path className="rule" d="M44 8h65" />
    {ribbon && <path className="wash" d="M71 8h12v18l-6-4-6 4Z" />}
  </g>;
}

function Students() {
  return <>
    <Sprig transform="translate(23 69) rotate(-22 9 43) scale(.92)" />
    <Sprig transform="translate(162 73) scale(.85)" />
    <Finch transform="translate(34 15) scale(1.12)" />
    <Finch transform="translate(157 24) scale(-.94 .94)" resting />
    <path className="mist" d="M26 69q41-10 74 5 27-16 74-5l-8 52q-37-6-66 5-28-10-66-5Z" />
    <path className="paper" d="M35 60q37-4 65 13 28-17 65-13l-6 51q-32-3-59 14-28-17-59-14ZM100 73v51" />
    <path className="rule" d="M49 75q22 0 37 8M50 84q16 0 35 7M51 93q12 0 24 4M114 83q16-7 36-8m-36 16q16-7 34-8m-34 17q9-5 21-6" />
    <path className="wash" d="M132 62l12-2-1 30-6-5-7 7Z" />
  </>;
}

function Grades() {
  return <>
    <Sprig transform="translate(153 68) scale(1.08)" />
    <Book transform="translate(48 105)" ribbon />
    <Book transform="translate(53 86)" />
    <Finch transform="translate(151 39) scale(-1 1)" />
    <g transform="translate(44 22) rotate(9)">
      <rect className="ink" width="62" height="91" x="-4" y="4" rx="9" />
      <rect className="paper" width="62" height="91" rx="9" />
      <rect className="wash" x="8" y="9" width="46" height="21" rx="4" />
      <path className="glint" d="M14 24l10-10m-1 10 10-10" />
      {[42,59,76].map(y => <g key={y} transform={'translate(15 '+y+')'}>
        <circle r="4.8" className="ink" /><circle cx="16" r="4.8" className="ink" />
      </g>)}
      <circle cx="47" cy="42" r="4.8" className="ink" />
      <rect className="wash" x="42" y="54" width="10" height="27" rx="5" />
    </g>
  </>;
}

function Reading() {
  return <>
    <Sprig transform="translate(154 57) scale(1.28)" />
    <g transform="translate(29 31) rotate(-10 40 40)">
      <path className="wash" d="M6 0h68v84H6q-6 0-6-6V6q0-6 6-6Z" />
      <path d="M10 0v84" />
      <rect x="21" y="14" width="41" height="19" rx="2" className="paper" />
      <path d="M30 24h23" />
    </g>
    <Book transform="translate(54 104)" />
    <Book transform="translate(44 85)" ribbon />
    <Book transform="translate(51 66)" />
    <g transform="translate(82 39)">
      <path d="M-3 9 13-5q5-4 8 1M67 9 53-5q-5-4-8 1M26 12q6-7 12 0M-4 7h5m62 0h5" />
      <circle className="paper" cx="13" cy="13" r="13" />
      <circle className="paper" cx="51" cy="13" r="13" />
      <path className="rule" d="m7 15 8-8m30 8 8-8" />
    </g>
  </>;
}

function Pencil({ transform }) {
  return <g transform={transform}>
    <rect className="paper" width="12" height="79" y="15" rx="2" />
    <path className="wash" d="M0 15 6 0l6 15v65H0Z" />
    <path d="M0 15h12M6 16v64M0 86h12M4 6h4" />
  </g>;
}

function Practice() {
  return <>
    <Pencil transform="translate(25 28) rotate(-19)" />
    <g transform="translate(73 12) rotate(12)">
      <rect width="23" height="90" rx="2" className="paper" />
      {[9,16,23,30,37,44,51].map(y => <path key={y} d={'M23 '+y+(y%2 ? 'h-10' : 'h-5')} />)}
    </g>
    <Pencil transform="translate(53 19) rotate(-6)" />
    <path className="mist" d="M33 60h62l-5 52q-1 8-8 8H47q-8 0-9-8Z" />
    <path className="paper" d="M33 60h46l-4 52q0 6-5 8H47q-8 0-9-8Z" stroke="none" />
    <path d="M33 60h62l-5 52q-1 8-8 8H47q-8 0-9-8Z" />
    <path className="ink" d="M80 102h85l8 19H72Z" />
    <path className="paper" d="M77 114h94l2 7H73ZM81 107h86l3 7H77Z" />
    <g transform="rotate(-8 125 78)">
      <rect x="84" y="50" width="83" height="54" rx="6" className="paper" />
      <path className="rule" d="M98 63h54M98 91h54" />
      <path className="wash" d="M112 76l8 8 17-18 5 5-22 22-13-13z" />
    </g>
  </>;
}

function Roadmap() {
  return <>
    <Sprig transform="translate(153 72)" />
    <g transform="rotate(-5 96 76)">
      <rect className="mist" x="30" y="37" width="126" height="78" rx="8" />
      <rect className="paper" x="36" y="32" width="126" height="78" rx="8" />
      <path className="rule" d="M51 45h32m7 0h13" />
      <path className="trail" d="M73 57v20h30v17h28" />
      <rect className="wash" x="50" y="53" width="36" height="10" rx="5" />
      <rect className="mist" x="76" y="71" width="42" height="10" rx="5" />
      <rect className="wash" x="109" y="89" width="36" height="10" rx="5" />
      <path d="M130 64V15" />
      <path className="wash" d="M130 18h34l-8 11 8 11h-34Z" />
      <circle className="ink" cx="130" cy="64" r="2" />
    </g>
    <Pencil transform="translate(135 112) rotate(90) scale(.88)" />
  </>;
}

function Project() {
  return <>
    <path className="ink" d="M26 47q0-6 6-6h35l12 11h76q6 0 6 6v61H31Z" />
    <Pencil transform="translate(29 28) rotate(-18)" />
    <g transform="rotate(9 110 66)">
      <path className="paper" d="M62 19h62l20 20v69H62Z" />
      <path className="mist" d="M124 19v20h20" />
      <path d="M76 33h27M76 42h15" />
      <path className="wash" d="M82 69l16-19 13 14 8-8 16 20H82Z" />
    </g>
    <path className="wash" d="M31 116q1 5 8 5h118q7 0 8-7l12-39q2-7-5-7H57q-5 0-7 6Z" />
    <path className="paper" d="M34 119q3-3 6-9l14-33q2-5 8-5h107l-12 42q-1 7-8 7H40Z" stroke="none" />
    <path className="rule" d="M87 91h39m-39 9h24" />
  </>;
}

function Classwork({ reviewed }) {
  return <>
    {reviewed ? <Finch transform="translate(138 17) scale(-1.14 1.14)" resting /> :
      <g transform="rotate(-9 106 48)">
        <path className="paper" d="M50 27 163 18l-46 56-22-25Z" />
        <path className="mist" d="m95 49-3 23 12-13 59-41Z" />
        <path className="wash" d="m92 72 3-23 68-31-61 37Z" />
        <path className="trail" d="M69 52C22 28 8 66 44 63c21-3 1-26-11 8" />
      </g>}
    <path className="mist" d="M26 96 42 74h115l17 22v19q0 6-6 6H32q-6 0-6-6Z" />
    <path className="paper" d="m41 100 8-17h101l9 17ZM50 90h99" />
    <path className="paper" d="M26 96h51q4 13 14 13h18q11 0 14-13h51v19q0 6-6 6H32q-6 0-6-6Z" />
  </>;
}

// Small scenes use the same 200 × 144 drawing area, ink and paper as the
// classroom artwork. The empty item itself is the subject, never the action.
function Pad({ children, tilt = -6, bound = false }) {
  return <g transform={`rotate(${tilt} 98 73)`}>
    <rect className="mist" x="54" y="24" width="82" height="96" rx="9" />
    <rect className="paper" x="59" y="20" width="81" height="96" rx="7" />
    {bound && [33, 51, 69, 87, 104].map(y => <path key={y} d={`M54 ${y}h10`} />)}
    {children}
  </g>;
}

function Writing({ bound }) {
  return <>
    <Sprig transform="translate(35 70) rotate(-23 15 44)" />
    <Pad bound={bound}>
      {bound
        ? <><path className="wash" d="M111 20h15v37l-7.5-6-7.5 6Z" /><path d="M76 45h24m-24 9h16" /></>
        : <><rect className="wash" x="73" y="33" width="51" height="27" rx="3" />
          <path className="paper" d="m79 54 12-13 9 9 6-6 12 10Z" /><circle className="paper" cx="115" cy="40" r="3" /></>}
      <path className="rule" d="M75 71h48M75 80h44M75 89h34M75 98h17" />
      <path d="M96 98q8-15 7-3t8-2l4 3" />
    </Pad>
    <Pencil transform="translate(123 109) rotate(-153) scale(.93)" />
  </>;
}

function Checklist({ form }) {
  return <>
    <Sprig transform="translate(142 71)" />
    <Pad tilt={5}>
      <path className="wash" d="M82 28v-9h10a8 8 0 0 1 16 0h9v9Z" />
      {[45, 69, 93].map((y, i) => <g key={y} transform={`translate(71 ${y})`}>
        {form ? <circle cx="6" cy="6" r="6" className={i === 1 ? 'wash' : 'paper'} />
          : <rect width="12" height="12" rx="3" className={i === 0 ? 'wash' : 'paper'} />}
        {!i && !form && <path d="m2 5 4 4 9-12" />}
        <path d="M21 3h32" /><path className="rule" d="M21 10h23" />
      </g>)}
    </Pad>
    <Pencil transform="translate(46 116) rotate(166) scale(.7)" />
  </>;
}

function Spreadsheet() {
  return <>
    <Sprig transform="translate(147 63) rotate(14 14 44)" />
    <g transform="rotate(-4 95 76)">
      <rect className="paper" x="36" y="32" width="118" height="83" rx="7" />
      <path className="mist" d="M36 40q0-8 8-8h102q8 0 8 8v9H36Z" />
      <path className="rule" d="M37 65h116M37 81h116M37 97h116M55 49v65m33-65v65m33-65v65" />
      <path d="M46 41h15m8 0h8" />
      <path className="wash" d="M55 65h33v16H55Z" />
      <circle className="ink" cx="88" cy="81" r="2" />
    </g>
    <g transform="translate(105 62)">
      <rect className="paper" width="64" height="58" rx="7" />
      <path d="M10 48h44" />
      <path className="wash" d="M14 48V32h8v16m6 0V20h8v28m6 0V10h8v38" />
    </g>
  </>;
}

function Board({ slides }) {
  return <>
    {slides && <path d="M96 86 69 122m27-36 28 36M96 88v22" />}
    <rect className="mist" x="35" y={slides ? 24 : 37} width="124" height="79" rx="8" />
    <rect className="paper" x="42" y={slides ? 20 : 33} width="124" height="79" rx="8" />
    {slides ? <>
      <path className="rule" d="M56 39h45M56 47h29" />
      <path className="wash" d="M56 85 85 55l15 15 12-10 21 25Z" />
      <circle className="mist" cx="132" cy="44" r="10" />
      <path d="m129 88 41-37" /><circle className="ink" cx="129" cy="88" r="2" />
    </> : <>
      <path className="trail" d="M62 85q30-50 51-8t35-13" />
      <g transform="translate(57 47) rotate(-7)"><path className="wash" d="M0 0h36v26l-8 8H0Z" /><path d="M28 34v-8h8M8 10h19M8 17h12" /></g>
      <path className="mist" d="m100 55 14-14 14 14-14 14Z" />
      <circle className="wash" cx="134" cy="86" r="13" />
      <Pencil transform="translate(62 111) rotate(-90) scale(.84)" />
    </>}
  </>;
}

function Messages() {
  return <>
    <Sprig transform="translate(28 73) rotate(-14 14 44)" />
    <path className="wash" d="M68 62h78q20 0 20 20v5q0 17-14 20l5 13-25-12H88q-20 0-20-18Z" />
    <path d="M111 84h36m-28 9h24" />
    <path className="paper" d="M60 24h46q25 0 25 25v5q0 23-25 23H80L54 91l5-15q-22-3-22-24v-4q0-24 23-24Z" />
    {[67,84,101].map(x => <circle key={x} className="ink" cx={x} cy="51" r="3" />)}
  </>;
}

function Meetings() {
  return <>
    <rect className="mist" x="32" y="31" width="136" height="86" rx="8" />
    <rect className="paper" x="39" y="38" width="122" height="71" rx="4" />
    <path className="wash" d="M22 113h156q-4 10-15 10H37q-11 0-15-10Z" />
    <path className="rule" d="M100 45v56" />
    <Finch transform="translate(47 55) scale(.76)" />
    <Finch transform="translate(154 55) scale(-.76 .76)" />
    <path d="M82 54l-2-8m9 11 4-7m22 7 4-7" />
  </>;
}

function Calendar() {
  return <>
    <path className="mist" d="m62 41 5 75h111l-27-75Z" />
    <path className="paper" d="M54 34h94l-13 84H28Z" />
    <path className="wash" d="M54 34h94l-3 18H49Z" />
    <path d="m73 25-4 17m56-17-3 17" />
    <path className="rule" d="M53 67h78M49 83h80M44 99h82M74 60l-12 50m32-50-10 50m30-50-9 50" />
    <circle className="wash" cx="100" cy="83" r="9" />
    <path d="m95 82 4 4 7-8" />
  </>;
}

function Classroom() {
  return <>
    <path d="M72 89 51 123m73-34 21 34M99 88v21" />
    <rect className="mist" x="39" y="22" width="122" height="75" rx="6" />
    <rect className="paper" x="46" y="29" width="108" height="61" rx="3" />
    <path d="M57 42h40m-40 8h25" />
    <path className="wash" d="m61 78 13-21 14 21Z" />
    <circle className="mist" cx="97" cy="69" r="10" />
    <path className="rule" d="M116 43h24m-19 9h19m-9 9h9" />
    <Finch transform="translate(171 83) scale(-.88 .88)" />
  </>;
}

function Career() {
  return <>
    <Sprig transform="translate(144 61) scale(1.2)" />
    <g transform="rotate(4 96 73)">
      <rect className="mist" x="44" y="42" width="110" height="74" rx="9" />
      <path className="paper" d="M78 42v-8q0-9 9-9h24q9 0 9 9v8h-7v-8q0-2-2-2H87q-2 0-2 2v8Z" />
      <path className="wash" d="M44 60v-9q0-9 9-9h92q9 0 9 9v11q0 13-14 13H58q-14 0-14-15Z" />
      <rect className="paper" x="92" y="69" width="14" height="14" rx="3" />
    </g>
    <Book transform="translate(29 107) scale(.88)" />
    <Book transform="translate(24 92) scale(.88)" ribbon />
  </>;
}

function Organization() {
  return <>
    <Sprig transform="translate(26 73) rotate(-18 8 43)" />
    <Sprig transform="translate(147 75) rotate(15 8 43)" />
    <path className="mist" d="M49 62h102v56H49Z" />
    <path className="paper" d="M71 45h58v73H71Z" />
    <path className="wash" d="m57 48 43-29 43 29Z" />
    <path d="M100 19v-9h20l-4 5 4 4h-20" />
    <circle className="paper" cx="100" cy="67" r="11" />
    <path d="M100 60v7l5 3M41 118h118M60 73v9m0 10v10m80-29v9m0 10v10" />
    <path className="wash" d="M88 118V97a12 12 0 0 1 24 0v21Zm12-33v33" />
  </>;
}

function Question() {
  return <>
    <Book transform="translate(43 103)" ribbon />
    <Book transform="translate(48 85)" />
    <Finch transform="translate(31 38)" />
    <path className="paper" d="M112 15h28q24 0 24 24t-24 25h-19l-19 11 4-12q-17-5-17-24 0-24 23-24Z" />
    <path className="wash" d="m127 25 4 11 11 4-11 4-4 11-4-11-11-4 11-4Z" />
  </>;
}

const scenes = {
  teacher: Classroom, career: Career, organization: Organization, ask: Question,
  notes: () => <Writing bound />, documents: Writing, sheets: Spreadsheet,
  projects: Roadmap, slides: () => <Board slides />, canvas: Board, forms: () => <Checklist form />,
  messages: Messages, meetings: Meetings, calendar: Calendar, tasks: Checklist,
  students: Students, grades: Grades, project: Project, practice: Practice,
  reading: Reading, assignments: Classwork, reviewed: Classwork };

export default function EmptyArtwork({ kind }) {
  const Scene = scenes[kind];
  if (!Scene) return null;
  return <svg className="empty-artwork" data-kind={kind} viewBox="0 0 200 144" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.25" aria-hidden="true" focusable="false">
    <ellipse cx="101" cy="122" rx="87" ry="6" stroke="none" className="shadow-ground" />
    <Scene reviewed={kind === 'reviewed'} />
  </svg>;
}
