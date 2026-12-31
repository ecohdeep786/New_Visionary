import { LessonSyncStatus, useTeacherHistory } from '@/hooks/useTeacherHistory';
import { useId } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, Blocks, ChevronRight, FileText, LockKeyhole, MessageCircle, NotebookPen } from 'lucide-react';
import { askHistory } from '@/lib/askThreads';
import { teacherText } from '@/lib/teacherTools';
import { useHydrated } from '@/hooks/useHydrated';
import { useWorkspace } from '@/hooks/useWorkspace';
import '@/styles/teacher-studio.css';

// A paper version of the geometry and orbit motifs on Visionary course covers.
function LessonArtwork() {
  const id = useId();
  return <svg className="ts-art" viewBox="0 0 400 250" fill="none" aria-hidden="true">
    <defs>
      <linearGradient id={id+'paper'} x1="0" y1="0" x2=".88" y2="1">
        <stop stopColor="#fff"/><stop offset="1" stopColor="#eef5ff"/>
      </linearGradient>
      <linearGradient id={id+'cover'} x1="0" y1="0" x2="1" y2=".9">
        <stop stopColor="#71b9ff"/><stop offset=".53" stopColor="#287af0"/><stop offset="1" stopColor="#453fcb"/>
      </linearGradient>
      <radialGradient id={id+'sun'} cx=".32" cy=".2" r=".85">
        <stop stopColor="#fffac0"/><stop offset=".58" stopColor="#ffd36c"/><stop offset="1" stopColor="#ffa735"/>
      </radialGradient>
      <pattern width="14" height="14" patternUnits="userSpaceOnUse" id={id+'grid'}>
        <path d="M14 0H0V14" stroke="#588ae1" strokeOpacity=".25"/>
      </pattern>
    </defs>
    <g transform="rotate(12 242 130)" className="ts-paper">
      <rect x="168" y="35" width="171" height="204" rx="17" fill={`url(#${id}cover)`}/>
      {Array.from({length:15},(_,i)=><ellipse key={i} cx="256" cy="132" rx="76" ry="37" transform={`rotate(${i*11} 256 132)`} stroke="white" strokeOpacity=".44" strokeWidth=".8"/>)}
      <circle cx="302" cy="82" r="9" fill="#83ecff"/>
    </g>
    <g transform="rotate(-10 173 124)" className="ts-paper">
      <rect x="75" y="21" width="176" height="213" rx="17" fill="#ccdaf4"/>
      <rect x="75" y="18" width="176" height="212" rx="17" fill={`url(#${id}paper)`}/>
      <rect x="75" y="18" width="176" height="212" rx="17" fill={`url(#${id}grid)`} stroke="white"/>
      <path d="M99 18V230" stroke="#feb3ae"/>
      {Array.from({length:10},(_,i)=><path key={i} d={`M69 ${41+i*18}h14`} stroke="#93aaca" strokeWidth="4" strokeLinecap="round"/>)}
      <g transform="translate(173 110) rotate(-24)">
        {[0,60,120].map(deg=><ellipse key={deg} rx="60" ry="23" transform={`rotate(${deg})`} stroke="#3377df" strokeWidth="1.8"/>)}
        <circle r="16" fill={`url(#${id}sun)`}/><circle cx="55" cy="-9" r="5" fill="#4269e1"/>
        <circle cx="-43" cy="-16" r="4.5" fill="#09bcb7"/>
      </g>
      <path d="M122 187H216M122 200H187" stroke="#7394cc" strokeLinecap="round" strokeWidth="4"/>
    </g>
    <g transform="translate(311 110) rotate(35)" className="ts-paper">
      <rect width="15" height="126" rx="7" fill="#fff"/><path d="M0 120H15L9 141H6Z" fill="#e4eaf9"/>
      <path d="M6 141H9L8 145H7Z" fill="#405882"/><path d="M1 10H14" stroke="#afbed8" strokeWidth="3"/>
    </g>
  </svg>;
}

export function usePersonalTeacher() {
  const {active,status,selectionLost,stale,ctx}=useWorkspace();
  return Boolean(ctx?.role==='teacher' && ctx.personId && status==='ready' && !selectionLost && !stale &&
    active?.isPersonal && active.role==='OWNER' && active.id===ctx.workspaceId);
}

export function TeacherStudio({scope}) {
  const {locale,personId,workspaceId}=scope;
  const t=(...args)=>teacherText(locale,...args);
  useTeacherHistory();
  const latest=useHydrated() && askHistory({accountId:personId,workspaceId}).rows.find(row=>row.lesson==='plan=1');
  return <section className="ts-start" aria-labelledby="ts-heading">
    <div className="ts-hero">
      <div className="ts-intro">
        <h2 id="ts-heading" data-type="hero">{t('Prepare a lesson','पाठ तैयार करें','পাঠ তৈরি করুন')}</h2>
        <p>{t('Start with a topic. Add an activity and a quick check for understanding.',
          'किसी विषय से शुरू करें। एक गतिविधि और छोटे सवाल जोड़ें।','একটি বিষয় দিয়ে শুরু করুন। একটি কাজ ও কয়েকটি প্রশ্ন যোগ করুন।')}</p>
        <Link className="ts-primary" to="/dashboard/ask?plan=1">
          <NotebookPen size={18} aria-hidden="true"/>{t('New lesson plan','नई पाठ योजना','নতুন পাঠ পরিকল্পনা')}
        </Link>
      </div>
      <LessonArtwork/>
    </div>
    <div className="ts-links">
      {latest && <Link className="ts-recent" to={'/dashboard/ask?plan=1&thread='+latest.id}>
        <FileText size={18} aria-hidden="true"/><span dir="auto">{latest.title}</span><ChevronRight size={16} aria-hidden="true"/>
      </Link>}
      <Link to="/dashboard/ask"><MessageCircle size={18} aria-hidden="true"/>{t('Ask Visionary','Visionary से पूछें','Visionary-কে জিজ্ঞাসা করুন')}</Link>
      <Link to="/dashboard/build"><Blocks size={18} aria-hidden="true"/>{t('Build an activity','गतिविधि बनाएँ','একটি কাজ তৈরি করুন')}</Link>
    </div>
  </section>;
}

export function TeacherPlanLibrary({locale,onRetry}) {
  const {ctx}=useWorkspace();
  useTeacherHistory();
  const hydrated=useHydrated();
  const t=(...args)=>teacherText(locale,...args);
  const {rows,issue}=hydrated ? askHistory({accountId:ctx.personId,workspaceId:ctx.workspaceId}) : {rows:[]};
  const plans=rows.filter(row=>row.lesson==='plan=1');
  return <>
    <section className="ts-library-list">
      <h2>{t('Private lesson plans','निजी पाठ योजनाएँ','ব্যক্তিগত পাঠ পরিকল্পনা')}</h2>
      <LessonSyncStatus locale={locale}/>
      {issue && <p role="alert">{t('Some plans could not be opened.','कुछ योजनाएँ नहीं खुल सकीं।','কিছু পরিকল্পনা খোলা যায়নি।')}</p>}
      <Link to="/dashboard/ask?plan=1"><NotebookPen size={18} aria-hidden="true"/>
        {t('New lesson plan','नई पाठ योजना','নতুন পাঠ পরিকল্পনা')}</Link>
      {plans.map(row=><Link key={row.id} to={'/dashboard/ask?plan=1&thread='+row.id}>
        <FileText size={18} aria-hidden="true"/>
        <span dir="auto">{row.title}</span><time dateTime={new Date(row.updatedAt).toISOString()}>
          {new Intl.DateTimeFormat(locale,{dateStyle:'medium'}).format(row.updatedAt)}
        </time><ChevronRight size={16} aria-hidden="true"/>
      </Link>)}
    </section>
    {onRetry && <TeacherAccess locale={locale} compact onRetry={onRetry}/>}
  </>;
}

export function TeacherAccess({locale,compact=false,onRetry}) {
  const t=(...args)=>teacherText(locale,...args);
  const heading=t('Class access requires approval','कक्षा के लिए स्वीकृति आवश्यक है','ক্লাসের জন্য অনুমোদন প্রয়োজন');
  return <section className="ts-access" data-compact={compact} aria-label={heading}>
    <LockKeyhole size={compact?17:26} strokeWidth={1.7} aria-hidden="true"/>
    <div>
      {compact?<span>{heading}</span>:<><h2>{heading}</h2>
        <p>{t('You can prepare lessons privately while class records stay locked.',
          'कक्षा के रिकॉर्ड बंद हैं। आप निजी पाठ तैयार कर सकते हैं।','ক্লাসের তথ্য সুরক্ষিত আছে। আপনি ব্যক্তিগত পাঠ তৈরি করতে পারেন।')}</p></>}
      <div className="ts-actions">
        {!compact && <Link to="/dashboard/ask?plan=1">{t('Prepare a lesson','पाठ तैयार करें','পাঠ তৈরি করুন')} <ChevronRight size={16} aria-hidden="true"/></Link>}
        <Link to="/dashboard/support">{t('Get help','सहायता लें','সহায়তা নিন')}<ArrowUpRight size={15} aria-hidden="true"/></Link>
        {onRetry && <button type="button" onClick={onRetry}>{t('Check access','पहुँच जाँचें','অনুমোদন দেখুন')}</button>}
      </div>
    </div>
  </section>;
}
