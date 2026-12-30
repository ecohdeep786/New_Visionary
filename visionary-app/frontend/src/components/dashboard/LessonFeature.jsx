import { useEffect, useState } from 'react';
import { HomeReadingArtwork } from '@/components/student/HomeArtwork';
import ProductAction from '@/components/ui/ProductAction';
import './lesson-feature.css';

// Draw the authored scene only when its identity is confirmed. A slow or
// unavailable renderer must leave the same chapter link usable.
function LessonPreview({ reading, model, setting }) {
  const [Canvas, setCanvas] = useState(null);
  useEffect(() => {
    if (!model || model === 'reading') return;
    let active = true;
    void import('./LessonCanvas').then(module => {
      if (active) setCanvas(() => module.default);
    }).catch(() => { /* Keep the matching chapter artwork. */ });
    return () => { active = false; };
  }, [model]);
  return Canvas
    ? <Canvas preview model={model} setting={setting} onUnavailable={() => setCanvas(null)} />
    : <HomeReadingArtwork reading={reading} />;
}

export default function LessonFeature({ id, reading, model, setting, label, title, lang, to, children }) {
  const contextId = id + '-context';
  return <section className="lesson-feature" aria-labelledby={id}>
    <div className="sp-reading">
      <div className="sp-reading-copy">
        <p className="sp-reading-location" id={contextId}>{label}</p>
        <h2 id={id} dir="auto" lang={lang}>{title}</h2>
        <ProductAction variant="primary" to={to} aria-describedby={id + ' ' + contextId}>
          {children}
        </ProductAction>
      </div>
      <div className="sp-reading-preview" aria-hidden="true">
        <LessonPreview key={model || 'cover'} reading={reading} model={model} setting={setting} />
      </div>
    </div>
  </section>;
}
