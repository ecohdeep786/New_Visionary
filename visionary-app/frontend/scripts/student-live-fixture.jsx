// Local browser harness. The only simulated layer is the lesson's response.
// The microphone worklet, speech worker, captions and audio are production UI.
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { StudentLiveProvider, StudentLiveBar, StudentHomeLive, useStudentLive } from '../src/components/student/StudentLive.jsx';
import '../src/styles/student-experience.css';

function Lesson() {
  const [area, setArea] = useState('Learn');
  const live = useStudentLive({
    contextKey: area,
    onTurn(text) {
      window.heard.push({ area, text });
      return window.lessonReply;
    },
  });
  return <section className="workspace-surface">
    {area === 'Home' && <header className="sp-home-header"><h1>Home</h1><StudentHomeLive /></header>}
    <button onClick={() => setArea(area === 'Learn' ? 'Practice' : 'Home')}>Switch section</button>
    <button onClick={() => live.speak(window.lessonReply)}>Explain</button>
  </section>;
}

createRoot(document.getElementById('main')).render(
  <StudentLiveProvider locale="en">
    <StudentLiveBar />
    <Lesson />
  </StudentLiveProvider>,
);
