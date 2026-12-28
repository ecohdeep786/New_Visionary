import LearningArtwork from '@/components/illustrations/LearningArtwork';
import { learningArtworkProfile } from '@/lib/learningArtwork';

export default function LessonArtwork({ title = '', subject = '' }) {
  const context = learningArtworkProfile(subject);
  const profile = context.id === 'learning' ? learningArtworkProfile(title) : context;
  const arithmetic = /arithmetic|अंकगणित|পাটীগণিত|পাটিগণিত/i.test(title);
  const electric = /electric (?:charges?|fields?)|electrostatics|वैद्युत आवेश|विद्युत आवेश|তড়িৎ আধান/iu.test(title);
  const quadratic = /quadratic|द्विघात|দ্বিঘাত/iu.test(title);
  const kind = electric ? 'electric-field' : quadratic ? 'quadratic' : arithmetic ? 'arithmetic' : profile.id;

  return <div className="v-home-lesson-art v-learning-artwork" data-color={profile.color}
    data-subject={profile.id} data-lesson={kind} aria-hidden="true">
    <LearningArtwork kind={kind} />
  </div>;
}
