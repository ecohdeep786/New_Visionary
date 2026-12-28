import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const draw = (component, props) => renderToStaticMarkup(createElement(component, props));

test('teacher cover choices, Student Home and Learn use matching rendered artwork', async t => {
  const server = await createServer({
    configFile: false, root: fileURLToPath(new URL('../', import.meta.url)), appType: 'custom',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null }, optimizeDeps: { noDiscovery: true },
    resolve: { alias: { '@': fileURLToPath(new URL('../src', import.meta.url)) } },
    esbuild: { jsx: 'automatic' }, ssr: { external: ['lucide-react'] },
  });
  t.after(() => server.close());
  const { default: SubjectCover, ClassQuill } = await server.ssrLoadModule('/src/components/ui/SubjectCover.jsx');
  const { default: ClassBanner } = await server.ssrLoadModule('/src/components/ui/ClassBanner.jsx');
  const { default: CourseArtwork } = await server.ssrLoadModule('/src/components/ui/CourseArtwork.jsx');
  const { HomeClassArtwork, HomeReadingArtwork, HomeSubjectArtwork } = await server.ssrLoadModule('/src/components/student/HomeArtwork.jsx');
  const room = { classId: 'r', subject: 'Physics', name: 'Class XII', cover: { design: 'language', tint: 'purple', revision: 3 } };
  const teacher = draw(ClassBanner, { room });
  const quill = draw(ClassQuill);
  assert.ok(quill.includes('<path'));
  assert.ok(draw(SubjectCover, room).includes(quill));
  assert.ok(teacher.includes(quill));
  assert.match(teacher, /data-kind="language" data-tint="purple"/);
  assert.equal(draw(HomeClassArtwork, { room, banner: true }), teacher);
  assert.ok(draw(HomeClassArtwork, { room }).includes(teacher));
  const photo = { ...room, cover: { design: 'auto', tint: 'green', photo: 'data:image/jpeg;base64,AA==', revision: 4 } };
  const withDetail = (row, classroom) => draw(HomeClassArtwork, { room: { ...row, detail: { classroom } }, banner: true });
  assert.equal(withDetail(room, photo), draw(ClassBanner, { room: photo }));
  assert.equal(withDetail(photo, room), draw(ClassBanner, { room: photo }));
  assert.equal(withDetail(room, { ...photo, classId: 'other' }), teacher);
  const subject = { id: 'class12:subject:physics', title: 'Physics' };
  assert.ok(draw(HomeSubjectArtwork, { subject }).includes(draw(CourseArtwork, { subject: subject.id, title: subject.title })));
  for (const title of ['Electric Charges and Fields', 'Current Electricity', 'Capacitance']) {
    const reading = { title, trail: [subject] };
    const saved = draw(CourseArtwork, { subject: subject.title, title });
    assert.ok(draw(HomeReadingArtwork, { reading }).includes(saved));
  }
});
