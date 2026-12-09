import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { practiceOrder, practiceQuestion, type PracticeBank, type PracticeProgress } from './learning-example-practice';

export function practiceEvidence(rows: unknown, bank: PracticeBank, progress: PracticeProgress = { round: 0 }) {
  const incorrect = () => new ServiceUnavailableException('Your earlier practice answers could not be confirmed.');
  if (!Array.isArray(rows) || rows.length !== progress.round + Number(progress.passed !== undefined)) throw incorrect();
  return rows.map((row, round) => {
    const question = practiceQuestion(bank, { round, order: progress.order });
    if (!question?.id || row?.round !== round || row.questionId !== undefined && row.questionId !== question.id ||
        !Number.isInteger(row.selection) || row.selection < 0 || row.selection >= question.options.length ||
        row.passed !== (row.selection === question.key) || typeof row.assessedAt !== 'string' ||
        !Number.isFinite(Date.parse(row.assessedAt))) throw incorrect();
    return { questionId: question.id, passed: row.passed as boolean, assessedAt: row.assessedAt as string };
  });
}

export function practiceReviewDueAt(rows: unknown, total: number) {
  if (!Array.isArray(rows) || rows.length !== total || rows.some((row, index) =>
    row?.round !== index || typeof row.passed !== 'boolean' || typeof row.assessedAt !== 'string' || !Number.isFinite(Date.parse(row.assessedAt)))) {
    throw new ServiceUnavailableException('Your practice review date could not be confirmed.');
  }
  const last = Date.parse(rows.at(-1).assessedAt);
  const delay = rows.every(row => row.passed) ? 7 * 24 * 60 * 60 * 1000 : 0;
  return new Date(last + delay).toISOString();
}

export function beginPracticeReview(bank: PracticeBank, progress: PracticeProgress | undefined, round: number, results: unknown): PracticeProgress {
  if (!progress || round !== bank.length || progress.round !== round ||
      Date.parse(practiceReviewDueAt(results, bank.length)) > Date.now()) {
    throw new ConflictException('This practice review is not due. Load your saved lesson for the current status.');
  }
  const evidence = practiceEvidence(results, bank, progress);
  const order = practiceOrder(bank, progress).map((index, round) => ({ index, passed: evidence[round].passed }))
    .sort((a, b) => Number(a.passed) - Number(b.passed)).map(item => item.index);
  return { round: 0, order };
}

export function selectPracticeQuestion(bank: PracticeBank, progress: PracticeProgress, index: number) {
  const order = [...practiceOrder(bank, progress)];
  const from = order.indexOf(index);
  const to = progress.round;
  if (from < to || !bank[index] || to >= order.length) throw new ServiceUnavailableException('This practice question could not be confirmed.');
  [order[to], order[from]] = [order[from], order[to]];
  return { ...progress, order };
}

export function revealPracticeHint(bank: PracticeBank, progress: PracticeProgress, ladder: number): PracticeProgress {
  const question = practiceQuestion(bank, progress);
  const steps = question?.hintLadders?.[ladder]?.steps;
  const revealed = (progress.hint?.revealed ?? 0) + 1;
  if (progress.passed !== undefined || !steps || revealed > steps.length ||
      progress.hint && progress.hint.ladder !== ladder) throw new BadRequestException('A further hint is unavailable for this question.');
  return { ...progress, hint: { ladder, revealed } };
}
