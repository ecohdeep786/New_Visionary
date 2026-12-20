import SubjectCover from './SubjectCover';

// A decorative preview of the same covers used for real classes.
export default function ClassBooks({ student = false }) {
  return <span className="class-books" aria-hidden="true">
    <SubjectCover subject={student ? "Physics" : "Biology"} />
    <SubjectCover subject="Mathematics" />
    <SubjectCover subject={student ? "Reading" : "Physics"} />
  </span>;
}
