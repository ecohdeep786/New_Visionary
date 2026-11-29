import { useState } from 'react';
import { ArrowRight, BookOpen } from 'lucide-react';
import SpotIllustration from '@/components/landing/SpotIllustration';
import { sample, sampleLibrary } from '@/lib/authoredExamples';
import { learningCopy } from '@/lib/learningCopy';
import { learningCatalogueCopy } from '@/lib/learningCatalogueCopy';
import LearningRepresentation from './LearningRepresentation';

function Chapter({ concept, locale }) {
  const [view, setView] = useState(null);
  return <div className="v-details-body"><p className="v-muted">{concept.explanation}</p>
    <LearningRepresentation descriptors={concept.representations} contentLocale={locale} value={view} temporary
      onChange={patch => setView(current => ({ ...current, ...patch }))} />
  </div>;
}

export default function AuthoredOutline({ locale, professional, library = false }) {
  const copy = learningCopy(locale);
  const catalogue = learningCatalogueCopy(locale);
  const { syllabus, concepts } = library ? sampleLibrary(locale) : sample(locale, professional);
  return <>
    <section className="v-subject-shelf" aria-labelledby="subject-shelf-title">
      <h2 id="subject-shelf-title" className="text-xl font-medium">{catalogue(professional ? 'Skill areas' : 'Your subjects')}</h2>
      <p className="v-muted">{syllabus.board} · {syllabus.classLevel}</p>
      <a className="v-subject-card" href="#example-books"><span className="v-subject-symbol"><BookOpen size={24} aria-hidden="true" /></span><strong>{syllabus.subject}</strong><ArrowRight size={18} aria-hidden="true" /></a>
    </section>
    <section className="v-outline-summary"><div className="v-outline-summary-copy">
      <h2 className="text-xl font-medium">{syllabus.subject}</h2><p className="v-outline-context">{syllabus.board} · {syllabus.classLevel}</p>
      <p className="v-muted mt-2">{copy('{count} authored sample activities · not official content coverage.', { count: syllabus.chapters.length })}</p>
    </div><SpotIllustration subject="learn" className="v-home-priority-art" /></section>
    <section id="example-books" className="v-card"><h2 className="text-lg font-medium">{catalogue('Books')} · {syllabus.textbooks.length}</h2>
      {syllabus.textbooks.map(book => <details className="v-details" key={book.id} open={syllabus.textbooks.length === 1}>
        <summary>{catalogue(book.title)}</summary><div className="v-details-body">
          <h3 className="font-medium">{catalogue('Book chapters')}</h3>
          {syllabus.chapters.filter(chapter => chapter.textbookId === book.id).map(chapter => <details key={chapter.id} className="v-details">
            <summary>{chapter.title}</summary>
            {concepts.filter(concept => chapter.topicIds.includes(concept.topicId)).map(concept => <Chapter key={concept.id} concept={concept} locale={locale} />)}
          </details>)}
        </div>
      </details>)}
    </section>
  </>;
}
