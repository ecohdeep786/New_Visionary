import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowUp, ChevronRight, LoaderCircle } from 'lucide-react';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { createPersonalCurriculum } from '@/services/personalCurriculum';
import { findReleasedTopic } from '@/lib/topicFinder';
import { examplePath, exampleParams } from '@/lib/curriculumLinks';
import { useStudentLive } from './StudentLive';
import './topic-finder.css';

const client = createPersonalCurriculum(() => firebaseAuth.currentProfile()?.id);
const labels = {
  prompt:['What would you like to learn?', 'आप क्या सीखना चाहते हैं?', 'কী শিখতে চাও?'],
  action:['Find lesson','पाठ खोजें','পাঠ খোঁজো'],
  busy:['Looking through your subjects…','आपके विषयों में खोज रहे हैं…','তোমার বিষয়গুলিতে খুঁজছি…'],
  missing:['I couldn’t find a matching chapter. Try a different title or choose a subject.', 'यह अध्याय नहीं मिला। दूसरा नाम या विषय चुनें।', 'অধ্যায়টি পাওয়া যায়নি। অন্য নাম বা বিষয় বেছে নাও।'],
  clarify:['Which one did you mean?', 'आप किसके बारे में जानना चाहते हैं?', 'কোনটির কথা বলছ?'],
  opening:['Opening','खोल रहे हैं','খুলছি'],
  error:['I couldn’t check your syllabus. Check your connection and try again.', 'पाठ्यक्रम नहीं खुला। कनेक्शन जाँचकर फिर कोशिश करें।','পাঠ্যক্রম খোলা যায়নি। সংযোগ দেখে আবার চেষ্টা করো।'],
};
const copy = locale => key => labels[key][locale === 'bn' ? 2 : locale === 'hi' ? 1 : 0];

export function useTopicFinder({ accountId, workspaceId, locale, saved, outline }) {
  const navigate = useNavigate();
  const current = useRef(null);
  const [state,setState] = useState({ busy:false, choices:[], message:'' });
  const t = copy(locale);
  useEffect(() => {
    setState({ busy:false, choices:[], message:'' });
    return () => current.current?.abort();
  },[accountId,workspaceId,locale,outline?.release?.manifestDigest]);

  async function find(text, signal, destination = 'learn') {
    if (!text?.trim() || signal?.aborted || !accountId || !workspaceId) return '';
    current.current?.abort();
    const controller = current.current = new AbortController();
    const cancel = () => controller.abort();
    signal?.addEventListener('abort', cancel, { once:true });
    setState({ busy:true, choices:[], message:t('busy') });
    try {
      const overview = outline || await client.overview(accountId,workspaceId,controller.signal);
      const { selected, choices, uncertain } = await findReleasedTopic({
        request:text.trim().slice(0,300), locale, saved, overview, signal:controller.signal,
        readNode: id => client.node(accountId,workspaceId,id,controller.signal),
      });
      if (controller.signal.aborted || current.current !== controller) return '';
      if (selected) {
        setState({ busy:false, choices:[], message:'' });
        const params = new URLSearchParams(selected.to.split('?')[1]);
        navigate(destination === 'practice' && params.get('explore') === '1'
          ? examplePath('practice',params.get('node'),exampleParams(params))
          : selected.to);
        return t('opening')+' '+selected.title+'.';
      }
      const message = t(uncertain || !choices.length ? 'missing' : 'clarify');
      setState({ busy:false, choices, message });
      return [message,choices.map(row=>row.title).join(', ')].filter(Boolean).join(' ');
    } catch {
      if (controller.signal.aborted) return '';
      setState({ busy:false, choices:[], message:t('error') });
      return t('error');
    } finally {
      signal?.removeEventListener('abort',cancel);
      if (current.current === controller && controller.signal.aborted) setState({ busy:false,choices:[],message:'' });
    }
  }
  return { ...state, find };
}

export default function TopicFinder(props) {
  const { locale, workspaceId } = props;
  const { busy, message, choices, find } = useTopicFinder(props);
  const t = copy(locale);
  const [draft,setDraft] = useState('');
  const live = useStudentLive({ contextKey:'syllabus:'+workspaceId, locale,
    onTurn:(text,{signal}) => { setDraft(text); return find(text,signal); } });
  return <form className="topic-finder" onSubmit={event => {
    event.preventDefault();
    if (busy || !draft.trim()) return;
    live.interrupt();
    void find(draft);
  }}>
    <div className="topic-finder-entry">
      <input aria-label={t('prompt')} placeholder={t('prompt')} value={draft} autoComplete="off"
        maxLength={300} onChange={event => { live.interrupt(); setDraft(event.target.value); }}/>
      <button type="submit" aria-label={t('action')} title={t('action')} disabled={busy || !draft.trim()}>
        {busy ? <LoaderCircle size={19} aria-hidden="true"/> : <ArrowUp size={20} aria-hidden="true"/>}
      </button>
    </div>
    {message && <p role="status">{message}</p>}
    {choices.length > 0 && <ul>{choices.map(item => <li key={item.to}>
      <Link to={item.to}><span>{item.title}{item.title !== item.subject && <small>{item.subject}</small>}</span>
        <ChevronRight size={16} aria-hidden="true"/></Link>
    </li>)}</ul>}
  </form>;
}
