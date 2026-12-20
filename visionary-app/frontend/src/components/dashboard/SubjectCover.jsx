import { useId } from 'react';
import {
  BookOpen, Brain, CodeXml, Dumbbell, FlaskConical, Globe2, Landmark, Languages,
  Music2, Palette, Scale, Sigma, Sprout, UsersRound,
} from 'lucide-react';

const subjects = new Map([
  ['mathematics', { icon: Sigma, color: 'violet' }],
  ['science', { icon: FlaskConical, color: 'teal' }],
  ['social-science', { icon: Globe2, color: 'ochre' }],
]);

// Home and Learn share the same subject artwork at shelf and list sizes.
const families = [
  [/^mathematics|^applied-mathematics|quadratic|algebra|geometry|trigonometry/, 'curve', 'violet'],
  [/^(physics|physical-science)\b|electric|electrostatic|magnetism|optics|mechanics/, 'orbit', 'indigo'],
  [/^(biology|biological-science|botany|agriculture|biotechnology|environmental|life-science)\b/, 'leaf', 'green'],
  [/^accountancy\b/, 'ledger', 'ochre'],
  [/^(business|commerce)\b/, 'storefront', 'rose'],
  [/^economics\b/, 'exchange', 'ochre'],
  [/^(social-science|social-studies|geography)\b/, 'globe', 'ochre'],
  [/^(science|chemistry|general-science)\b/, 'flask', 'teal'],
  [/^(computer|informatics|artificial-intelligence|information-technology)\b/, CodeXml, 'indigo'],
  [/^(english|hindi|sanskrit|bengali|urdu|tamil|telugu|marathi|gujarati|assamese|punjabi|odia|malayalam|kannada)\b/, Languages, 'rose'],
  [/^history\b/, Landmark, 'ochre'],
  [/^(political-science|civics|legal)\b/, Scale, 'violet'],
  [/^psychology\b/, Brain, 'rose'],
  [/^sociology\b/, UsersRound, 'teal'],
  [/^(music|dance)\b/, Music2, 'rose'],
  [/^(fashion|art|painting)\b/, Palette, 'violet'],
  [/^(physical-education|yoga)\b/, Dumbbell, 'green'],
  [/^home-science\b/, Sprout, 'teal'],
];

function SubjectFigure({ scene }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const id = name => `${uid}-${name}`;
  const url = name => `url(#${id(name)})`;

  if (scene === 'curve') {
    return <svg className="v-subject-art" viewBox="0 0 160 200" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#1b124a" /><stop offset=".55" stopColor="#3a2a8f" /><stop offset="1" stopColor="#6d53d6" />
        </linearGradient>
        <radialGradient id={id('glow')} cx=".78" cy=".18" r=".72">
          <stop stopColor="#c9b8ff" stopOpacity=".78" /><stop offset=".55" stopColor="#8d78ff" stopOpacity=".22" /><stop offset="1" stopColor="#8d78ff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id('area')} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#c8b8ff" stopOpacity=".62" /><stop offset="1" stopColor="#9a86ff" stopOpacity=".04" />
        </linearGradient>
        <linearGradient id={id('curve')} x1="0" y1="0" x2="1" y2="0">
          <stop stopColor="#ffe2ad" /><stop offset="1" stopColor="#cfc2ff" />
        </linearGradient>
        <radialGradient id={id('orb')} cx=".35" cy=".28" r=".85">
          <stop stopColor="#fff3d6" /><stop offset=".5" stopColor="#ffbe78" /><stop offset="1" stopColor="#d87345" />
        </radialGradient>
      </defs>
      <rect width="160" height="200" fill={url('bg')} />
      <rect width="160" height="200" fill={url('glow')} />
      <g opacity=".55" stroke="#efe8ff" strokeWidth=".8">
        <path d="M22 40h116M22 66h116M22 92h116M22 118h116M22 144h116M22 170h116M44 26v150M68 26v150M92 26v150M116 26v150M140 26v150" opacity=".16" />
      </g>
      <circle cx="126" cy="40" r="32" stroke="#efe8ff" strokeOpacity=".18" strokeWidth="1" />
      <circle cx="126" cy="40" r="20" stroke="#ffe2ad" strokeOpacity=".24" strokeWidth=".8" />
      <path d="M96 28 134 92H74L96 28Z" fill="#ffffff" fillOpacity=".05" stroke="#ffffff" strokeOpacity=".14" strokeWidth=".8" />
      <circle cx="118" cy="56" r="17" fill={url('orb')} opacity=".9" />
      <circle cx="112" cy="49" r="4.5" fill="#fff8e8" opacity=".7" />
      <path d="M22 164C38 162 44 134 58 122C70 112 78 132 92 128C110 122 118 82 138 52L138 164H22Z" fill={url('area')} />
      <path d="M22 164C38 162 44 134 58 122C70 112 78 132 92 128C110 122 118 82 138 52" stroke="#b7a2ff" strokeOpacity=".35" strokeWidth="6" strokeLinecap="round" />
      <path d="M22 164C38 162 44 134 58 122C70 112 78 132 92 128C110 122 118 82 138 52" stroke={url('curve')} strokeWidth="3" strokeLinecap="round" />
      <path d="M26 44v122h114" stroke="#efe8ff" strokeOpacity=".55" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M64 146 144 42" stroke="#ffe2ad" strokeOpacity=".45" strokeWidth="1.2" strokeDasharray="3 4" />
      <circle cx="92" cy="128" r="5" fill="#fff6e4" />
      <circle cx="92" cy="128" r="8.5" stroke="#ffe2ad" strokeOpacity=".5" strokeWidth="1" />
      <circle cx="138" cy="52" r="4.5" fill="#ffe2ad" />
      <circle cx="30" cy="158" r="3" fill="#9fe8d4" />
      <g fill="#fff" opacity=".55"><circle cx="46" cy="46" r="1.2" /><circle cx="84" cy="48" r=".9" /><circle cx="140" cy="112" r="1.1" /><circle cx="64" cy="84" r=".8" /></g>
    </svg>;
  }

  if (scene === 'orbit') {
    return <svg className="v-subject-art" viewBox="0 0 160 200" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#07142f" /><stop offset=".55" stopColor="#123568" /><stop offset="1" stopColor="#1f62a3" />
        </linearGradient>
        <radialGradient id={id('glow')} cx=".78" cy=".22" r=".66">
          <stop stopColor="#8fe8ff" stopOpacity=".55" /><stop offset="1" stopColor="#8fe8ff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id('warm')} cx=".28" cy=".72" r=".5">
          <stop stopColor="#ffb072" stopOpacity=".5" /><stop offset="1" stopColor="#ffb072" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id('nucleus')} cx=".34" cy=".26" r=".85">
          <stop stopColor="#ffffff" /><stop offset=".42" stopColor="#a9e4ff" /><stop offset="1" stopColor="#2c6fc9" />
        </radialGradient>
        <radialGradient id={id('pos')} cx=".32" cy=".26" r=".85">
          <stop stopColor="#fff4dc" /><stop offset=".42" stopColor="#ff9d5c" /><stop offset="1" stopColor="#c64d20" />
        </radialGradient>
        <radialGradient id={id('neg')} cx=".32" cy=".26" r=".85">
          <stop stopColor="#effaff" /><stop offset=".42" stopColor="#61baff" /><stop offset="1" stopColor="#1e5cb5" />
        </radialGradient>
      </defs>
      <rect width="160" height="200" fill={url('bg')} />
      <rect width="160" height="200" fill={url('glow')} />
      <rect width="160" height="200" fill={url('warm')} />
      <ellipse cx="80" cy="98" rx="64" ry="62" stroke="#8fe8ff" strokeOpacity=".14" strokeWidth="1" strokeDasharray="2 6" />
      <g stroke="#c8b8ff" strokeOpacity=".32" strokeWidth="1.1">
        <path d="M34 92C48 70 92 62 118 78" /><path d="M38 112C58 134 102 136 126 108" />
      </g>
      <g transform="rotate(-24 80 98)">
        <ellipse cx="80" cy="98" rx="57" ry="18" stroke="#bfe4ff" strokeOpacity=".28" strokeWidth="4" />
        <ellipse cx="80" cy="98" rx="57" ry="18" stroke="#d7efff" strokeOpacity=".88" strokeWidth="1.7" />
      </g>
      <g transform="rotate(34 80 98)">
        <ellipse cx="80" cy="98" rx="55" ry="17" stroke="#ffb680" strokeOpacity=".25" strokeWidth="4" />
        <ellipse cx="80" cy="98" rx="55" ry="17" stroke="#ffd2ad" strokeOpacity=".8" strokeWidth="1.6" />
      </g>
      <ellipse cx="80" cy="98" rx="18" ry="56" stroke="#9fe7ff" strokeOpacity=".58" strokeWidth="1.5" />
      <circle cx="80" cy="98" r="32" fill="#7fe3ff" opacity=".12" />
      <circle cx="80" cy="98" r="21" fill={url('nucleus')} />
      <ellipse cx="73" cy="89" rx="6" ry="4.2" fill="#fff" opacity=".65" transform="rotate(-30 73 89)" />
      <circle cx="26" cy="70" r="18" fill="#ff9d5c" opacity=".14" />
      <circle cx="26" cy="70" r="12" fill={url('pos')} />
      <path d="M21 70h10M26 65v10" stroke="#fff8ec" strokeWidth="2.2" strokeLinecap="round" />
      <circle cx="136" cy="132" r="17" fill="#61baff" opacity=".15" />
      <circle cx="136" cy="132" r="11" fill={url('neg')} />
      <path d="M131 132h10" stroke="#f4fbff" strokeWidth="2.2" strokeLinecap="round" />
      <g fill="#fff"><circle cx="132" cy="40" r="1.4" opacity=".7" /><circle cx="112" cy="146" r="1.1" opacity=".6" /><circle cx="44" cy="154" r="1" opacity=".55" /><circle cx="54" cy="42" r=".9" opacity=".5" /><circle cx="146" cy="78" r="1" opacity=".45" /></g>
      <circle cx="108" cy="60" r="3.4" fill="#bfe4ff" /><circle cx="107" cy="59" r="1.2" fill="#fff" />
      <circle cx="112" cy="64" r="2.6" fill="#ffd2ad" /><circle cx="52" cy="136" r="3" fill="#ffd2ad" />
    </svg>;
  }

  if (scene === 'leaf') {
    return <svg className="v-subject-art" viewBox="0 0 160 200" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#0b2a20" /><stop offset=".55" stopColor="#1a5a3d" /><stop offset="1" stopColor="#2f8157" />
        </linearGradient>
        <radialGradient id={id('sun')} cx=".2" cy=".12" r=".7">
          <stop stopColor="#f8f3b0" stopOpacity=".5" /><stop offset="1" stopColor="#f8f3b0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id('leafA')} x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="#1f6d49" /><stop offset=".55" stopColor="#5cbc7a" /><stop offset="1" stopColor="#dcf7b2" />
        </linearGradient>
        <linearGradient id={id('leafB')} x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="#17593e" /><stop offset=".5" stopColor="#3f9966" /><stop offset="1" stopColor="#b9efa2" />
        </linearGradient>
        <radialGradient id={id('dew')} cx=".35" cy=".28" r=".8">
          <stop stopColor="#ffffff" /><stop offset=".5" stopColor="#d9fff1" stopOpacity=".8" /><stop offset="1" stopColor="#7fd8c2" stopOpacity=".35" />
        </radialGradient>
      </defs>
      <rect width="160" height="200" fill={url('bg')} />
      <rect width="160" height="200" fill={url('sun')} />
      <g stroke="#efffe0" strokeOpacity=".1" strokeWidth="1">
        <circle cx="132" cy="44" r="30" /><circle cx="132" cy="44" r="18" />
        <path d="M18 168c30-8 60-8 124-4M24 180c32-6 58-5 108-2" />
      </g>
      <path d="M80 176C46 166 28 130 28 78C66 86 92 122 80 176Z" fill="#ffffff" fillOpacity=".06" />
      <path d="M89 148C89 106 108 60 148 38C152 82 134 126 89 148Z" fill="#ffffff" fillOpacity=".05" />
      <path d="M78 172C40 160 20 118 26 66C64 76 92 112 78 172Z" fill={url('leafA')} />
      <path d="M78 172C64 134 52 98 30 72C40 114 54 146 78 172Z" fill="#0a2d20" fillOpacity=".16" />
      <path d="M78 170C66 134 50 98 28 68" stroke="#f1ffd8" strokeOpacity=".85" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M66 138 46 128M64 122 48 104M68 150 88 134M70 132 90 114M52 102 38 98" stroke="#efffd4" strokeOpacity=".65" strokeWidth=".9" strokeLinecap="round" />
      <path d="M86 146C84 102 104 58 144 36C148 80 130 124 86 146Z" fill={url('leafB')} />
      <path d="M86 146C100 112 118 80 142 42C122 86 102 118 86 146Z" fill="#08261b" fillOpacity=".17" />
      <path d="M87 144C92 108 112 70 142 38" stroke="#f4ffe2" strokeOpacity=".85" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M100 116l22-14M106 100l20-14M114 86l18-12M96 130l-14-10" stroke="#efffd4" strokeOpacity=".6" strokeWidth=".9" strokeLinecap="round" />
      <path d="M79 176c0-16 6-30 16-42" stroke="#eaffcf" strokeOpacity=".8" strokeWidth="1.8" strokeLinecap="round" />
      <circle cx="118" cy="102" r="4.2" fill={url('dew')} />
      <circle cx="116.6" cy="100.4" r="1.2" fill="#fff" />
      <circle cx="58" cy="128" r="2.8" fill={url('dew')} />
      <g fill="#f5ffd9" opacity=".55"><circle cx="42" cy="52" r="1.4" /><circle cx="122" cy="34" r="1" /><circle cx="138" cy="142" r="1.2" /><circle cx="46" cy="156" r=".9" /></g>
    </svg>;
  }

  if (scene === 'ledger') {
    return <svg className="v-subject-art" viewBox="0 0 160 200" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#2a1709" /><stop offset=".55" stopColor="#5d3816" /><stop offset="1" stopColor="#a56a28" />
        </linearGradient>
        <radialGradient id={id('glow')} cx=".8" cy=".14" r=".7">
          <stop stopColor="#ffe4b0" stopOpacity=".55" /><stop offset="1" stopColor="#ffe4b0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id('paper')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff6e0" /><stop offset="1" stopColor="#e6c893" />
        </linearGradient>
        <linearGradient id={id('cover')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#4b2b12" /><stop offset="1" stopColor="#1e1107" />
        </linearGradient>
        <linearGradient id={id('ribbon')} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#e06a48" /><stop offset="1" stopColor="#9f3520" />
        </linearGradient>
        <radialGradient id={id('gold')} cx=".35" cy=".28" r=".85">
          <stop stopColor="#fff4d2" /><stop offset=".5" stopColor="#e9b25c" /><stop offset="1" stopColor="#9c6a22" />
        </radialGradient>
      </defs>
      <rect width="160" height="200" fill={url('bg')} />
      <rect width="160" height="200" fill={url('glow')} />
      <path d="M0 154 160 86v114H0V154Z" fill="#fff" fillOpacity=".04" />
      <g opacity=".24" stroke="#ffe9c2" strokeWidth=".8"><path d="M22 28h116M22 44h116M22 60h116M22 76h116M22 92h116M22 108h116M22 124h116M22 140h116" /></g>
      <ellipse cx="88" cy="170" rx="52" ry="8" fill="#120903" opacity=".4" />
      <rect x="28" y="24" width="104" height="146" rx="10" fill={url('cover')} />
      <rect x="32" y="20" width="100" height="144" rx="8" fill="#d9b983" />
      <rect x="29" y="21" width="100" height="144" rx="8" fill={url('paper')} />
      <path d="M97 18h12v42l-6-6-6 6V18Z" fill={url('ribbon')} />
      <path d="M29 46h100" stroke="#b57a33" strokeOpacity=".35" />
      <path d="M29 58h100" stroke="#b57a33" strokeOpacity=".45" />
      <path d="M58 58v107" stroke="#8b5a22" strokeOpacity=".38" />
      <path d="M38 46h8M61 46h34" stroke="#6f4517" strokeOpacity=".7" strokeWidth="1.6" strokeLinecap="round" />
      <g stroke="#6f4517" strokeOpacity=".58" strokeWidth="1.4" strokeLinecap="round">
        <path d="M40 76h6M40 92h6M40 108h6M40 124h6M40 140h6" />
        <path d="M68 76h34M68 92h34M68 108h22M68 124h28M68 140h16" />
      </g>
      <path d="M68 84h34" stroke="#c58a3f" strokeOpacity=".28" strokeWidth="7" />
      <g transform="translate(124 154)">
        <circle r="19" fill="#1a0f07" opacity=".3" transform="translate(1 2)" />
        <circle r="18" fill={url('gold')} />
        <circle r="14" stroke="#fff3cf" strokeOpacity=".55" strokeWidth="1" />
        <path d="M-7 0l5 5 9-10" stroke="#5a3810" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </g>
      <g transform="translate(38 40)">
        <circle r="12" fill="#1a0f07" opacity=".3" transform="translate(1 2)" />
        <circle r="11" fill={url('gold')} />
        <circle r="7.5" stroke="#fff3cf" strokeOpacity=".5" strokeWidth=".9" />
        <path d="M0-4v8M-3.5-1.5h7M-3.5 2h7" stroke="#6b4517" strokeOpacity=".75" strokeWidth="1.2" strokeLinecap="round" />
      </g>
      <g fill="#ffe9c2" opacity=".45"><circle cx="142" cy="52" r="1.2" /><circle cx="24" cy="124" r="1" /><circle cx="142" cy="106" r=".9" /></g>
    </svg>;
  }

  if (scene === 'storefront') {
    return <svg className="v-subject-art" viewBox="0 0 160 200" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#331023" /><stop offset=".55" stopColor="#7c244a" /><stop offset="1" stopColor="#c95a81" />
        </linearGradient>
        <radialGradient id={id('glow')} cx=".5" cy=".24" r=".65">
          <stop stopColor="#ffe2c2" stopOpacity=".6" /><stop offset="1" stopColor="#ffe2c2" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id('wall')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#fff1e2" /><stop offset="1" stopColor="#efbea7" />
        </linearGradient>
        <linearGradient id={id('awning')} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#fff3e2" /><stop offset="1" stopColor="#f3c9b4" />
        </linearGradient>
        <linearGradient id={id('window')} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#fff0b8" /><stop offset="1" stopColor="#ffb25e" />
        </linearGradient>
        <radialGradient id={id('coin')} cx=".35" cy=".28" r=".85">
          <stop stopColor="#fff4d2" /><stop offset=".55" stopColor="#e9b25c" /><stop offset="1" stopColor="#9a661f" />
        </radialGradient>
      </defs>
      <rect width="160" height="200" fill={url('bg')} />
      <rect width="160" height="200" fill={url('glow')} />
      <circle cx="126" cy="42" r="26" fill="#ffd9b8" opacity=".14" />
      <g fill="#2a0c1d" opacity=".25"><rect x="8" y="110" width="18" height="60" /><rect x="134" y="98" width="20" height="72" /><rect x="24" y="122" width="10" height="48" /></g>
      <ellipse cx="80" cy="170" rx="56" ry="8" fill="#240817" opacity=".45" />
      <rect x="30" y="84" width="100" height="84" rx="4" fill={url('wall')} />
      <path d="M116 84h14v84h-14Z" fill="#c76d6b" opacity=".35" />
      <rect x="42" y="60" width="76" height="22" rx="5" fill="#3b1329" />
      <path d="M52 75l11-8 9 5 15-11" stroke="#ffe2bf" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M81 61l6-2-2 6" stroke="#ffe2bf" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M27 86 38 62h84l11 24H27Z" fill="#9e3154" />
      <path d="M27 86 38 62h11l-6 24H27ZM60 62h13l-2 24H55L60 62ZM93 62h13l4 24H95L93 62ZM124 86l-11-24h9l11 24h-9Z" fill={url('awning')} />
      <path d="M27 86c0 7 6 10 11 7 4 5 11 5 15 0 5 5 12 5 16 0 5 5 12 5 16 0 5 5 12 5 16 0 5 5 12 5 15 0 6 3 11 0 11-7H27Z" fill={url('awning')} />
      <rect x="26" y="92" width="108" height="5" fill="#60203c" opacity=".35" />
      <rect x="41" y="106" width="21" height="30" rx="3" fill={url('window')} />
      <rect x="98" y="106" width="21" height="30" rx="3" fill={url('window')} />
      <path d="M51.5 106v30M41 120h21M108.5 106v30M98 120h21" stroke="#b56443" strokeOpacity=".65" strokeWidth="1.2" />
      <rect x="70" y="110" width="24" height="58" rx="3" fill="#4f1b33" />
      <rect x="74" y="116" width="16" height="22" rx="2" fill={url('window')} opacity=".85" />
      <circle cx="90" cy="142" r="1.8" fill="#ffe2bf" />
      <rect x="62" y="156" width="46" height="5" rx="2" fill="#8e3a54" opacity=".5" />
      <g transform="translate(34 158)">
        <circle r="9" cx="0" cy="0" fill={url('coin')} /><circle r="9" cx="11" cy="-1" fill={url('coin')} />
        <circle r="8" cx="5" cy="-9" fill={url('coin')} />
      </g>
      <g fill="#ffe7c4" opacity=".6"><circle cx="140" cy="42" r="1.3" /><circle cx="24" cy="54" r="1" /><circle cx="134" cy="128" r=".9" /></g>
    </svg>;
  }

  if (scene === 'exchange') {
    return <svg className="v-subject-art" viewBox="0 0 160 200" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#281806" /><stop offset=".55" stopColor="#6d4514" /><stop offset="1" stopColor="#c38d39" />
        </linearGradient>
        <radialGradient id={id('glow')} cx=".78" cy=".2" r=".7">
          <stop stopColor="#fff0c2" stopOpacity=".55" /><stop offset="1" stopColor="#fff0c2" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id('coin')} cx=".34" cy=".26" r=".85">
          <stop stopColor="#fff4d4" /><stop offset=".48" stopColor="#e7b25b" /><stop offset="1" stopColor="#99641d" />
        </radialGradient>
        <linearGradient id={id('teal')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#d7fff4" /><stop offset="1" stopColor="#6fd4c2" />
        </linearGradient>
        <linearGradient id={id('bar')} x1="0" y1="1" x2="0" y2="0">
          <stop stopColor="#ffe3af" stopOpacity=".15" /><stop offset="1" stopColor="#ffe3af" stopOpacity=".55" />
        </linearGradient>
      </defs>
      <rect width="160" height="200" fill={url('bg')} />
      <rect width="160" height="200" fill={url('glow')} />
      <g fill={url('bar')}>
        <rect x="24" y="144" width="14" height="28" rx="3" /><rect x="44" y="132" width="14" height="40" rx="3" />
        <rect x="102" y="138" width="14" height="34" rx="3" /><rect x="122" y="122" width="14" height="50" rx="3" />
      </g>
      <path d="M18 150 52 116M142 150 108 116" stroke="#fff0cf" strokeOpacity=".18" strokeWidth="1.2" />
      <path d="M22 68C54 50 102 50 138 72" stroke={url('teal')} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M138 72l-10-1 4-9" stroke={url('teal')} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M138 132C106 150 58 150 22 128" stroke="#ffe1b0" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M22 128l10 1-4 9" stroke="#ffe1b0" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="80" cy="100" r="48" fill="#1a0e04" opacity=".25" />
      <circle cx="80" cy="98" r="40" fill={url('coin')} />
      <circle cx="80" cy="98" r="33" stroke="#fff2cb" strokeOpacity=".55" strokeWidth="1.2" />
      <circle cx="80" cy="98" r="28" stroke="#7d5116" strokeOpacity=".35" strokeWidth="1" />
      <path d="M64 88h32M64 98h32M64 108h20" stroke="#6b4517" strokeOpacity=".78" strokeWidth="2.8" strokeLinecap="round" />
      <path d="M57 74c8-10 20-15 32-15" stroke="#fff8e6" strokeOpacity=".7" strokeWidth="2.4" strokeLinecap="round" />
      <g transform="translate(116 146)"><circle r="12" fill="#1a0e04" opacity=".25" /><circle r="11" fill={url('coin')} /><circle r="7.5" stroke="#fff2cb" strokeOpacity=".5" strokeWidth="1" /></g>
      <g transform="translate(40 148)"><circle r="9" fill="#1a0e04" opacity=".25" /><circle r="8" fill={url('coin')} /></g>
      <g fill="#fff0c2" opacity=".5"><circle cx="32" cy="42" r="1.2" /><circle cx="132" cy="44" r="1" /><circle cx="138" cy="106" r=".9" /></g>
    </svg>;
  }

  if (scene === 'globe') {
    return <svg className="v-subject-art" viewBox="0 0 160 200" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#3a1b0e" /><stop offset=".55" stopColor="#8d4723" /><stop offset="1" stopColor="#d6884e" />
        </linearGradient>
        <radialGradient id={id('glow')} cx=".8" cy=".18" r=".7">
          <stop stopColor="#ffe6c0" stopOpacity=".62" /><stop offset="1" stopColor="#ffe6c0" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={id('globe')} cx=".35" cy=".28" r=".85">
          <stop stopColor="#fff0d2" /><stop offset=".48" stopColor="#e8a96e" /><stop offset="1" stopColor="#9a4b24" />
        </radialGradient>
        <linearGradient id={id('shade')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#3c1b0b" stopOpacity="0" /><stop offset="1" stopColor="#3c1b0b" stopOpacity=".5" />
        </linearGradient>
        <linearGradient id={id('teal')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#d5fff7" /><stop offset="1" stopColor="#71d3c4" />
        </linearGradient>
      </defs>
      <rect width="160" height="200" fill={url('bg')} />
      <rect width="160" height="200" fill={url('glow')} />
      <g stroke="#ffedcf" strokeOpacity=".14" strokeWidth="1">
        <path d="M10 46c26 22 52 22 78 4M6 70c34 26 68 24 104 2M12 164c30-20 58-20 88-4M74 180c28-12 52-12 76 0" />
        <circle cx="126" cy="48" r="22" /><circle cx="126" cy="48" r="34" />
      </g>
      <ellipse cx="80" cy="158" rx="44" ry="8" fill="#2a1207" opacity=".35" />
      <circle cx="80" cy="98" r="48" fill={url('globe')} />
      <circle cx="80" cy="98" r="48" fill={url('shade')} />
      <ellipse cx="80" cy="98" rx="22" ry="48" stroke="#fff4e0" strokeOpacity=".5" strokeWidth="1.1" />
      <path d="M32 98h96M41 72c24 10 54 10 78 0M41 124c24-10 54-10 78 0" stroke="#fff4e0" strokeOpacity=".45" strokeWidth="1.1" />
      <path d="M54 70c10-8 20-10 30-6 8 4 17 3 24 8 5 4 4 10-2 13-8 5-11 12-20 12-10 0-14-8-22-10-8-2-16-10-10-17ZM94 112c9-2 15 4 14 12-1 7-8 12-15 10-7-2-9-9-5-15 2-3 4-6 6-7Z" fill="#fff7e8" fillOpacity=".28" />
      <path d="M48 72c22 4 52 30 76 2" stroke={url('teal')} strokeWidth="1.8" strokeDasharray="3 4" strokeLinecap="round" />
      <path d="M44 130c26-16 56-14 84-42" stroke="#ffe0b8" strokeWidth="1.6" strokeDasharray="3 4" strokeLinecap="round" opacity=".8" />
      <g fill="#fff6e8"><circle cx="48" cy="72" r="3.4" /><circle cx="124" cy="74" r="3.4" /><circle cx="44" cy="130" r="3" /></g>
      <g fill="#ffd9aa"><circle cx="48" cy="72" r="1.3" /><circle cx="124" cy="74" r="1.3" /><circle cx="44" cy="130" r="1.2" /></g>
      <g transform="translate(126 42)" stroke="#fff0d4" strokeWidth="1.2" strokeLinecap="round"><path d="M0-10v20M-10 0h20M-5-5l10 10M5-5l-10 10" opacity=".55" /></g>
    </svg>;
  }

  if (scene === 'flask') {
    return <svg className="v-subject-art" viewBox="0 0 160 200" preserveAspectRatio="xMidYMid slice" fill="none" focusable="false" aria-hidden="true">
      <defs>
        <linearGradient id={id('bg')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#062a2e" /><stop offset=".55" stopColor="#0f5a5c" /><stop offset="1" stopColor="#1f8d89" />
        </linearGradient>
        <radialGradient id={id('glow')} cx=".24" cy=".16" r=".7">
          <stop stopColor="#b4fff6" stopOpacity=".55" /><stop offset="1" stopColor="#b4fff6" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={id('liquid')} x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#c8fff4" stopOpacity=".92" /><stop offset=".55" stopColor="#3fc4b9" stopOpacity=".92" /><stop offset="1" stopColor="#0b6a6c" />
        </linearGradient>
        <linearGradient id={id('glass')} x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#ffffff" stopOpacity=".22" /><stop offset=".6" stopColor="#ffffff" stopOpacity=".06" />
        </linearGradient>
        <radialGradient id={id('atom')} cx=".34" cy=".28" r=".85">
          <stop stopColor="#ffffff" /><stop offset=".5" stopColor="#a8f1e8" /><stop offset="1" stopColor="#2a8f8a" />
        </radialGradient>
        <radialGradient id={id('bubble')} cx=".34" cy=".28" r=".8">
          <stop stopColor="#ffffff" stopOpacity=".95" /><stop offset=".55" stopColor="#bdf8f0" stopOpacity=".65" /><stop offset="1" stopColor="#5bd4c8" stopOpacity=".25" />
        </radialGradient>
      </defs>
      <rect width="160" height="200" fill={url('bg')} />
      <rect width="160" height="200" fill={url('glow')} />
      <g transform="translate(122 50)" opacity=".8">
        <path d="M0 0 17 10v20L0 40-17 30V10L0 0Z" stroke="#c7fff7" strokeOpacity=".5" strokeWidth="1.2" />
        <path d="M0 0v20M-17 10 0 20l17-10M0 20v20" stroke="#c7fff7" strokeOpacity=".35" strokeWidth="1" />
        <circle cx="0" cy="0" r="5.5" fill={url('atom')} /><circle cx="17" cy="10" r="4.5" fill={url('atom')} /><circle cx="-17" cy="10" r="4" fill={url('atom')} />
        <circle cx="0" cy="40" r="5" fill={url('atom')} /><circle cx="17" cy="30" r="3.5" fill={url('atom')} />
      </g>
      <ellipse cx="80" cy="164" rx="46" ry="8" fill="#032022" opacity=".45" />
      <path d="M66 38h28M71 38v42L41 150c-4 8 1 13 9 13h60c8 0 13-5 9-13L89 80V38" fill={url('glass')} stroke="#e8fffb" strokeOpacity=".85" strokeWidth="2.2" strokeLinejoin="round" />
      <path d="M53 122c11-10 22 7 35 0 12-7 21 1 30 8l8 20c3 8-1 13-9 13H50c-8 0-12-5-9-13l12-28Z" fill={url('liquid')} />
      <path d="M53 122c11-10 22 7 35 0 12-7 21 1 30 8" stroke="#eafffb" strokeOpacity=".8" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M76 98v14M80 114v8" stroke="#e8fffb" strokeOpacity=".55" strokeWidth="1.2" strokeLinecap="round" />
      <path d="M68 50c0 22-8 44-20 72" stroke="#fff" strokeOpacity=".38" strokeWidth="3" strokeLinecap="round" />
      <circle cx="68" cy="142" r="6" fill={url('bubble')} /><circle cx="66.2" cy="140" r="1.6" fill="#fff" />
      <circle cx="92" cy="148" r="4.2" fill={url('bubble')} /><circle cx="90.8" cy="146.6" r="1.1" fill="#fff" />
      <circle cx="102" cy="136" r="3.4" fill={url('bubble')} /><circle cx="78" cy="126" r="2.4" fill={url('bubble')} />
      <path d="M70 26c4-4 12-4 16 0M76 20v14" stroke="#d9fff9" strokeOpacity=".35" strokeWidth="1.2" strokeLinecap="round" />
      <g fill="#d9fff9" opacity=".55"><circle cx="34" cy="54" r="1.3" /><circle cx="46" cy="76" r=".9" /><circle cx="126" cy="118" r="1.1" /><circle cx="120" cy="152" r="1" /></g>
    </svg>;
  }

  // Any other subject family keeps its own Lucide glyph inside a frosted medallion.
  return null;
}

export default function SubjectCover({ subjectId, illustrated = false, title = '', meta = '', showLabel = false }) {
  const id = subjectId.split(':').at(-1);
  const subject = subjects.get(id);
  const Icon = subject?.icon ?? BookOpen;
  if (illustrated) {
    const [, Figure, tone] = families.find(([pattern]) => pattern.test(id.toLowerCase())) ?? [null, Icon, 'neutral'];
    const art = typeof Figure === 'string' ? <SubjectFigure scene={Figure} />
      : <span className="v-subject-cover-emblem" aria-hidden="true"><Figure className="shrink-0" size={32} strokeWidth={1.75} /></span>;
    return <span className="v-subject-cover" data-color={tone} data-subject={id} data-illustrated="true"
      data-labelled={showLabel || undefined} aria-hidden={showLabel ? undefined : 'true'}>
      <span className="v-subject-cover-art" aria-hidden="true">{art}</span>
      {showLabel && <span className="v-subject-cover-caption">
        <strong>{title}</strong>
        {meta && <span>{meta}</span>}
      </span>}
    </span>;
  }
  return <span className="v-subject-cover" data-color={subject?.color} data-subject={id} aria-hidden="true">
    <Icon size={24} strokeWidth={1.75} />
  </span>;
}
