import ClassBanner from '@/components/ui/ClassBanner';
import CourseArtwork from '@/components/ui/CourseArtwork';
import './home-artwork.css';

// The class directory and individual classroom refresh independently. Never
// let an older response undo a teacher's newer photo, design or tint.
export function HomeClassArtwork({ room, banner = false }) {
  const detail = room.detail?.classroom;
  const newer = detail?.classId === room.classId && detail?.cover?.revision > (room.cover?.revision ?? -1);
  const artwork = <ClassBanner room={newer ? detail : room} />;
  return banner ? artwork : <span className="home-thumbnail class-thumbnail" aria-hidden="true">{artwork}</span>;
}

export function HomeReadingArtwork({ reading }) {
  return <span className="home-thumbnail" aria-hidden="true">
    <CourseArtwork title={reading.title} subject={reading.trail?.[0]?.title} />
  </span>;
}

export function HomeSubjectArtwork({ subject }) {
  return <span className="home-thumbnail" aria-hidden="true">
    <CourseArtwork subject={subject.id} title={subject.title} />
  </span>;
}
