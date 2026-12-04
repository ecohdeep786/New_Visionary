import { useState } from 'react';
import { ArrowRight, BookOpen } from 'lucide-react';
import SpotIllustration from '@/components/landing/SpotIllustration';
import { sample, sampleLibrary } from '@/lib/authoredExamples';
import { learningCopy } from '@/lib/learningCopy';
import { learningCatalogueCopy } from '@/lib/learningCatalogueCopy';
import { getJourney } from '@/services/journeys';
import LearningRepresentation from './LearningRepresentation';

function Chapter({ concept, locale, instruction = concept.explanation }) {
  const [view, setView] = useState(null);
  return <div className="v-details-body"><p className="v-muted">{instruction}</p>
    <LearningRepresentation descriptors={concept.representations} contentLocale={locale} value={view} temporary
      onChange={patch => setView(current => ({ ...current, ...patch }))} />
  </div>;
}

export function StudentExampleLesson({ locale, open, onOpen, onClose, focusTarget }) {
  const catalogue = learningCatalogueCopy(locale);
  const lesson = getJourney('fractions', locale);
  return <section className="space-y-4" aria-labelledby="student-example-title">
    <div className="v-outline-summary">
      <div className="v-outline-summary-copy">
        <p className="v-section-label">{catalogue('Visionary example')} · {catalogue('Mathematics')}</p>
        <h2 id="student-example-title" className="w-fit rounded" ref={open ? focusTarget : undefined} tabIndex={open ? -1 : undefined}>{lesson.title}</h2>
        {!open && <>
          <p className="v-muted mt-2">{lesson.objective}</p>
          <p className="v-muted mt-2 text-sm">{catalogue('An example lesson from Visionary. It is not your personal outline or official curriculum.')}</p>
          <button ref={focusTarget} type="button" className="v-button primary mt-4" onClick={onOpen}>
            {catalogue('Open example lesson')}<ArrowRight size={16} aria-hidden="true" />
          </button>
        </>}
      </div>
      {!open && <SpotIllustration subject="learn" className="v-home-priority-art" />}
    </div>
    {open && <>
      <Chapter concept={sample(locale).concepts.find(concept => concept.id === 'sample:fractions:concept')} locale={locale} instruction={lesson.exploration} />
      <button type="button" className="v-button mt-4" onClick={onClose}>{catalogue('Back to Learn')}</button>
    </>}
  </section>;
}

export default function AuthoredOutline({ locale, professional, library = false, focusTarget }) {
  const copy = learningCopy(locale);
  const catalogue = learningCatalogueCopy(locale);
  const { syllabus, concepts } = library ? sampleLibrary(locale) : sample(locale, professional);
  return <>
    <section className="v-subject-shelf" aria-labelledby="subject-shelf-title">
      <p className="v-section-label">{catalogue('Visionary example')}</p>
      <h2 id="subject-shelf-title" className="text-xl font-medium">{catalogue(professional ? 'Skill areas' : library ? 'Sample library' : 'Example subjects')}</h2>
      <p className="v-muted">{catalogue(syllabus.board)} · {syllabus.classLevel}</p>
      <a className="v-subject-card" href="#example-books"><span className="v-subject-symbol"><BookOpen size={24} aria-hidden="true" /></span><strong>{catalogue(syllabus.subject)}</strong><ArrowRight size={18} aria-hidden="true" /></a>
    </section>
    <section className="v-outline-summary"><div className="v-outline-summary-copy">
      <h2 className="text-xl font-medium">{catalogue(syllabus.subject)}</h2><p className="v-outline-context">{catalogue(syllabus.board)} · {syllabus.classLevel}</p>
      <p className="v-muted mt-2">{copy('{count} authored sample activities · not official content coverage.', { count: syllabus.chapters.length })}</p>
    </div><SpotIllustration subject="learn" className="v-home-priority-art" /></section>
    <section id="example-books" className="v-card"><h2 ref={focusTarget} tabIndex={focusTarget ? -1 : undefined} className="text-lg font-medium">{catalogue('Books')} · {syllabus.textbooks.length}</h2>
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
