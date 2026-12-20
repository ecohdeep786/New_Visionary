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

const scenes = { students: Students, grades: Grades, project: Project, practice: Practice,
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
