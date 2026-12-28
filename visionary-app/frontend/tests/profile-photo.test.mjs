import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const read = path => readFileSync(join(root, path), 'utf8');
const photo = read('src/lib/profilePhoto.js');
const avatar = read('src/components/ProfileAvatar.jsx');
const editor = read('src/components/dashboard/ProfilePhotoEditor.jsx');
const topbar = read('src/components/dashboard/DashboardTopbar.jsx');
const classroom = read('src/pages/dashboard/AccountClassroom.jsx');
const learners = read('src/pages/dashboard/AccountLearners.jsx');
const invite = read('src/components/dashboard/WorkspaceInvite.jsx');
const approval = read('src/components/dashboard/ClassJoinApproval.jsx');
const review = read('src/components/dashboard/ClassroomReviewQueue.jsx');
const gradebook = read('src/components/dashboard/ClassroomGradebook.jsx');
const work = read('src/components/dashboard/ClassroomWorkPanels.jsx');
const studentHome = read('src/components/student/StudentHome.jsx');
const teacherHome = read('src/components/dashboard/ConnectedTeacherHome.jsx');
const workspace = read('src/styles/classroom-workspace.css');
const css = read('src/styles/workspace-premium.css');
const design = read('src/components/dashboard/workspace-design.css');

test('Profile photos stay inside one bounded, self-contained square data URL', () => {
  assert.match(photo, /export const profilePhotoLimit = 16000/);
  assert.match(photo, /data:image\\\/\(\?:jpeg\|png\|webp\);base64/);
  assert.match(photo, /value\.length <= profilePhotoLimit/);
  assert.match(photo, /const sizes = \[256, 224, 192, 160\]/);
  assert.match(photo, /const maximumSourceBytes = 25 \* 1024 \* 1024/);
  assert.match(photo, /photo\.length <= profilePhotoLimit/);
});

test('The portrait is the control: choosing a photo saves it in one gesture', () => {
  assert.match(editor, /const next = await readProfilePhoto\(file\)/);
  assert.match(editor, /updateUser\(\{ photo_url: next \}/);
  assert.match(editor, /updateUser\(\{ photo_url: '' \}/);
  assert.doesNotMatch(editor, /Save photo/);
  assert.match(editor, /className="profile-photo-trigger"/);
  assert.match(editor, /className="profile-photo-edit"/);
  assert.match(editor, /setConfirmRemove\(true\)/);
  assert.match(editor, /Choose a JPG, PNG or WebP photo\./);
  assert.match(editor, /larger than 25 MB/);
  assert.match(editor, /role=\{notice\.error \? 'alert' : 'status'\}/);
});

test('The join sheet empty state uses the secondary grey', () => {
  assert.match(design, /\.v-invite-empty-title \{[^}]*color: var\(--v-muted\)/s);
});

test('One face renders every identity surface, with initials only as fallback', () => {
  assert.match(avatar, /validProfilePhoto\(photo\)/);
  assert.match(avatar, /className="v-avatar-image"/);
  assert.match(avatar, /profileInitials\(name\)/);
  assert.match(avatar, /aria-hidden="true"/);
  assert.match(topbar, /ProfileAvatar/);
});

test('Classroom people carry their photo through teacher, learner and work surfaces', () => {
  assert.match(classroom, /classroom\.teacherPhoto/);
  assert.match(classroom, /row\.photo/);
  assert.match(classroom, /photo=\{row\.teacherPhoto\}/);
  assert.match(learners, /row\.photo/);
  assert.match(invite, /<ClassJoinApproval\b/);
  assert.match(classroom, /<ClassJoinApproval\b/);
  assert.match(approval, /<AvatarFace\b[^>]*photo=\{row\.photo\}/);
  assert.match(review, /item\.learnerPhoto/);
  assert.match(gradebook, /row\.learnerPhoto/);
  assert.match(work, /photo=\{view\.learnerPhoto\}/);
  assert.match(studentHome, /photo=\{row\.teacherPhoto\}/);
  assert.match(studentHome, /className="class-banner-person"/);
  assert.match(teacherHome, /rosterPreviewQuery\(scope, row\.classId, client\)/);
  const roster = read('src/hooks/useClassroomHome.js');
  assert.match(roster, /rosterKey\(personId, workspaceId\), classId/);
  assert.match(roster, /privateRead\(restricted, \(\{ signal \}\) => client\.roster\(classId, null, signal\)\)/);
  assert.match(teacherHome, /photo=\{item\.photo\}/);
  assert.match(workspace, /span\.class-banner-person-avatar/);
  assert.match(css, /\.profile-photo-editor/);
  assert.match(css, /\.profile-photo-remove/);
  assert.match(css, /\.profile-photo-trigger/);
  assert.match(css, /\.profile-photo-edit/);
});
