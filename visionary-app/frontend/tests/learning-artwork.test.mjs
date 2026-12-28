import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { learningArtworkProfile } from '../src/lib/learningArtwork.js';

const read = path => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const lesson = read('components/dashboard/LessonArtwork.jsx');
const artwork = read('components/illustrations/LearningArtwork.jsx');
const styles = read('components/illustrations/learning-artwork.css');
const spot = read('components/landing/SpotIllustration/index.jsx');
const spotPrimary = read('components/landing/SpotIllustration/scenes-primary.jsx');
const spotWide = read('components/landing/SpotIllustration/scenes-wide.jsx');
const spotStyles = read('components/landing/SpotIllustration/spot-illustration.css');

test('lesson artwork recognizes subjects without changing the source title', () => {
  for (const title of ['Mathematics', 'Fundamental Theorem of Arithmetic',
    'Standard Form of a Quadratic Equation ax² + bx + c = 0 (a ≠ 0)', 'गणित', 'দ্বিঘাত সমীকরণ', 'পাটিগণিত']) {
    assert.deepEqual(learningArtworkProfile(title), { id: 'mathematics', color: 'violet' });
  }
  for (const title of ['Science', 'Physics', 'Electric charges and fields', 'विज्ञान', 'वैद्युत आवेश', 'রসায়ন', 'তড়িৎ আধান']) {
    assert.deepEqual(learningArtworkProfile(title), { id: 'science', color: 'teal' });
  }
  for (const title of ['Social Science', 'History', 'सामाजिक विज्ञान', 'भूगोल', 'সামাজিক বিজ্ঞান']) {
    assert.deepEqual(learningArtworkProfile(title), { id: 'social-science', color: 'ochre' });
  }
  assert.deepEqual(learningArtworkProfile('Design studio'), { id: 'learning', color: 'neutral' });
  assert.deepEqual(learningArtworkProfile('workspace:mathematics'), { id: 'mathematics', color: 'violet' });
  assert.deepEqual(learningArtworkProfile('workspace:social-science'), { id: 'social-science', color: 'ochre' });
});

test('subject covers retain the established compact recognizable metaphors', () => {
  const covers = read('components/dashboard/SubjectCover.jsx');
  assert.match(covers, /\['mathematics', \{ icon: Sigma, color: 'violet' \}\]/);
  assert.match(covers, /\['science', \{ icon: FlaskConical, color: 'teal' \}\]/);
  assert.match(covers, /\['social-science', \{ icon: Globe2, color: 'ochre' \}\]/);
  assert.match(covers, /<Icon size=\{24\} strokeWidth=\{1\.75\} \/>/);
  assert.doesNotMatch(covers, /LearningArtwork|v-learning-subject/);
});

test('commerce subjects keep distinct original artwork instead of one shared figure', () => {
  const covers = read('components/dashboard/SubjectCover.jsx');
  assert.match(covers, /\[\/\^accountancy\\b\/, 'ledger', 'ochre'\]/);
  assert.match(covers, /\[\/\^\(business\|commerce\)\\b\/, 'storefront', 'rose'\]/);
  assert.match(covers, /\[\/\^economics\\b\/, 'exchange', 'ochre'\]/);
  for (const scene of ['ledger', 'storefront', 'exchange']) {
    assert.match(covers, new RegExp(`scene === '${scene}'`), `${scene} has its own original drawing`);
  }
});

test('arithmetic continuation keeps a truthful factor tree and decorative accessibility treatment', () => {
  assert.match(lesson, /arithmetic \? 'arithmetic' : profile\.id/);
  assert.match(lesson, /aria-hidden="true"/);
  assert.match(artwork, /value="12" root/);
  assert.match(artwork, /value="6"/);
  assert.equal((artwork.match(/value="2" prime/g) ?? []).length, 2);
  assert.match(artwork, /value="3" prime/);
  assert.match(artwork, /className="v-art-branches"/);
  assert.match(artwork, /className="v-art-essential"/);
  assert.doesNotMatch(artwork, /v-art-construction/);
});

test('every scene has one truthful subject story and keeps titles outside the SVG', () => {
  for (const scene of ['arithmetic: ArithmeticScene', 'mathematics: MathematicsScene', 'quadratic: QuadraticScene',
    "'electric-field': ElectricFieldScene", 'science: ScienceScene', "'social-science': SocialScene", 'learning: LearningScene']) {
    assert.ok(artwork.includes(scene));
  }
  assert.equal((artwork.match(/>O<\/text>/g) ?? []).length, 1);
  assert.equal((artwork.match(/>H<\/text>/g) ?? []).length, 2);
  assert.match(artwork, /d="M180 140 108 196M180 140l72 56"/);
  assert.match(artwork, /v-art-terrain-back/);
  assert.match(artwork, /v-art-route/);
  assert.match(artwork, /v-art-book-lines/);
  assert.doesNotMatch(artwork, /<title|<animate|apple\.com|SF Symbols|iPhone|MacBook|Memoji/i);
  assert.match(artwork, /Reference basis: Apple HIG Images and Icons/);
});

test('quadratic and electric-field specializations preserve truthful geometry and safe essential crops', () => {
  assert.match(lesson, /electric \? 'electric-field' : quadratic \? 'quadratic' : arithmetic/);
  assert.match(artwork, /d="M68 44Q180 436 292 44"/);
  assert.match(artwork, /\{\[116, 244\]\.map\(x => <circle key=\{x\} cx=\{x\} cy="176"/);
  assert.match(artwork, /<circle cx="180" cy="240"/);
  assert.match(artwork, /charges = \[\[110, warm, 'var\(--field-warm\)'\], \[250, cool, 'var\(--field-cool\)'\]\]/);
  assert.match(artwork, /d=\{key === warm \? 'M-8 0H8M0-8V8' : 'M-8 0H8'\}/);
  assert.match(artwork, /d="M-4 -3 1 0-4 3"/);
  assert.match(artwork, /data-crop-essential="charges"/);
  assert.match(artwork, /stroke="var\(--art-on-accent-color\)"/);
  assert.match(styles, /--field-warm: #8a602b/);
  assert.match(styles, /--field-cool: #25766d/);
  assert.match(styles, /--field-warm: #d5aa6b/);
  assert.match(styles, /--field-cool: #78c5b9/);
});

test('artwork preserves vector scaling, safe-crop review hooks, and non-color subject cues', () => {
  assert.match(artwork, /viewBox="0 0 360 320"/);
  assert.match(artwork, /preserveAspectRatio="xMidYMid slice"/);
  assert.match(artwork, /focusable="false"/);
  assert.match(styles, /\.v-art-map-centers/);
  assert.match(styles, /\.v-art-geometry /);
  assert.match(styles, /\.v-art-book-lines/);
  assert.doesNotMatch(styles, /backdrop-filter|filter:\s*blur/);
});

test('appearance variants and static motion behavior are explicit', () => {
  assert.match(styles, /\.visionary-workspace\[data-dark="true"\] \.v-learning-artwork/);
  assert.match(styles, /@media \(prefers-contrast: more\)/);
  assert.match(styles, /@media \(forced-colors: active\)/);
  assert.match(styles, /\.v-learning-artwork\[data-color\] \{\r?\n    --art-accent: CanvasText !important/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(styles, /animation: none !important; transition: none !important/);
  assert.match(styles, /@media print/);
  assert.doesNotMatch(styles, /@keyframes/);
  for (const declaration of styles.matchAll(/(?:animation|transition):\s*([^;}]+)/g)) {
    assert.match(declaration[1], /^none\b/);
  }
});

test('spot illustrations preserve scene and accessibility contracts with related appearance variants', () => {
  assert.match(spot, /Reference basis: Apple HIG Images and Icons/);
  assert.match(spot, /viewBox=\{scene\.vb\}/);
  assert.match(spot, /role=\{title \? "img" : "presentation"\}/);
  assert.match(spot, /aria-hidden=\{title \? undefined : true\}/);
  assert.match(spot, /\{title \? <title>\{title\}<\/title> : null\}/);
  assert.match(spot, /focusable="false"/);
  assert.match(spot, /preserveAspectRatio="xMidYMid slice"/);
  assert.match(spot, /v-spot-illustration/);
  assert.match(spotStyles, /\.visionary-workspace\[data-dark="true"\] \.v-spot-illustration/);
  assert.match(spotStyles, /@media \(prefers-contrast: more\)/);
  assert.match(spotStyles, /@media \(forced-colors: active\)/);
  assert.match(spotStyles, /--spot-violet: CanvasText/);
  assert.match(spotStyles, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(spotStyles, /@media print/);
  assert.doesNotMatch(spotStyles, /@keyframes|backdrop-filter|filter:\s*blur/);
  assert.doesNotMatch(`${spot}\n${spotPrimary}\n${spotWide}`, /Memoji|SF Symbols|iPhone|MacBook/i);
});

test('refined spot scenes retain one recognizable subject story and original geometry', () => {
  assert.match(spotPrimary, /<text x="48" y="49"[^>]*>\?<\/text>/);
  assert.match(spotPrimary, /m39 46 6 6 13-14/);
  assert.match(spotPrimary, /M54 20v12h12/);
  assert.match(spotPrimary, /m38 50 8 8c3 3 7 3 10 0l8-8/);
  const teamwork = spotWide.slice(spotWide.indexOf('S.teamwork'));
  assert.match(teamwork, /vb: "0 0 800 450"/);
  assert.match(spotWide, /three original faceless figures around one shared document/);
  assert.equal((teamwork.match(/headShaded\(/g) ?? []).length, 3);
  assert.doesNotMatch(teamwork, /laptop|g-tw-table|g-tw-screen/);
});

test('artwork appears only for genuine first-use and confirmed-empty explanations', () => {
  const emptyState = read('components/dashboard/WorkspaceEmptyState.jsx');
  assert.match(emptyState, /\{illustration && <SpotIllustration/);
  for (const file of ['pages/dashboard/TeachingRooms.jsx', 'pages/dashboard/OrganizationRooms.jsx']) {
    assert.match(read(file), /illustration=\{null\}/);
  }
  const relationships = read('pages/dashboard/AccountRelationships.jsx');
  assert.match(relationships, /<RoleSetup area=\{reports/);
  assert.doesNotMatch(relationships, /SpotIllustration|<StudyArt|>—</);
  assert.match(read('components/dashboard/RoleSetup.jsx'), /<StateMessage illustration=\{role === 'parent' \? 'students' : 'organization'\} icon=/);
  const projects = read('components/dashboard/PrivateProjectList.jsx');
  assert.doesNotMatch(projects, /SpotIllustration|Search projects/);
  assert.match(projects, /const empty = page && !hasProjects && !filtered && !fromLesson && !showForm/);
  assert.match(projects, /empty && online && <ProductState/);
  assert.doesNotMatch(read('pages/dashboard/AccountProjects.jsx'), /SpotIllustration/);
});
