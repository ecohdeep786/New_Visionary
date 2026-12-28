import ClassBanner from '@/components/ui/ClassBanner';

export default function ClassCreationPreview({ name, subject, t }) {
  const title = name.trim();
  const topic = subject.trim();
  return <div className="desk-class-preview">
    <div className="class-creation-preview">
      <ClassBanner room={{ name: title, subject: topic }} />
      <div>
        <h2 dir="auto">{title || t('Create a class')}</h2>
        {topic && <p dir="auto">{topic}</p>}
      </div>
    </div>
    <p className="v-muted">{t('Students use a class code to request access. You approve requests before they join.')}</p>
  </div>;
}
