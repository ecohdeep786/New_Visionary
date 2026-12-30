import { useNavigate } from 'react-router-dom';
import { useStudentLive } from '@/components/student/StudentLive';
import { useTopicFinder } from '@/components/student/TopicFinder';
import { examplePath } from '@/lib/curriculumLinks';
import { attemptSummary } from '@/lib/topicAttempts';
import { topicPracticeCopy } from '@/lib/topicPracticeCopy';

export function usePracticeVoice({ accountId, workspaceId, locale, enabled, rows, start, saved }) {
  const navigate = useNavigate();
  const t = topicPracticeCopy(locale);
  const finder = useTopicFinder({ accountId, workspaceId, locale, saved });
  const latest = enabled ? rows.find(row => !row.completedAt) ?? rows[0] : null;
  const summary = () => {
    if (!latest) return t('Choose a topic to practice.');
    const { first, attempted, total } = attemptSummary(latest);
    return latest.topic + '. ' + (latest.completedAt
      ? t('{count} of {total} correct on the first try',{ count:first, total:attempted })
      : t('Question {n} of {total}',{ n:latest.cursor+1, total }));
  };
  function resume(results = false) {
    if (!enabled) return;
    if (latest && (results || start?.kind === 'resume' || start?.kind === 'results')) {
      navigate(examplePath('practice',latest.nodeId,{ teach:latest.locale, lab:latest.model === 'trolley' ? 'trolley' : '' }));
      return summary();
    }
    if (start?.kind === 'session' || start?.kind === 'due') {
      const review = start.item;
      const step = start.kind === 'session' || review.practice || review.phase === 'check_passed' ? 'practice' : 'review';
      navigate('/dashboard/learn?' + new URLSearchParams({ session:review.id, step }));
      return t('Resume practice');
    }
    if (start?.kind === 'chapter' && saved) {
      navigate(examplePath('practice',saved.nodeId,{ teach:locale }));
      return saved.title;
    }
    return t('Choose a topic to practice.');
  }
  return useStudentLive({
    contextKey:enabled ? 'practice-index:'+workspaceId : '', locale,
    onTurn(text,{signal}) {
      if (signal.aborted || !enabled) return;
      if (/\b(?:view results|last attempt)\b/iu.test(text)) return resume(true);
      if (/\b(?:score|result|accuracy|progress|marks|how did i do)\b|नतीज|परिणाम|ফলাফল/iu.test(text)) return summary();
      if (/\b(?:resume|continue|pick up|last chapter|where i left off|next question)\b|जारी|চালিয়ে/iu.test(text) ||
          /^(?:start|start practice|let'?s practice|practice|begin|go ahead)[.!? ]*$/iu.test(text.trim())) return resume();
      const request = text.replace(/^(?:(?:i want to|let'?s|can we|can i|start|practice|practise|quiz me|questions|on|about|for|in)\s+)+/iu,'');
      return finder.find(request,signal,'practice');
    },
  });
}
