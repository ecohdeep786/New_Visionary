import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { practiceHintLimit, practiceLadderLimit, studyPracticeLimit } from './published-study.content';

export type AuthoredExample = 'fractions' | 'cube';
export type PracticeProgress = {
  round: number;
  selection?: number;
  passed?: boolean;
  order?: number[];
  hint?: { ladder: number; revealed: number };
};
export type PracticeCommand =
  | { kind: 'draft'; round: number; selection: number | null }
  | { kind: 'submit'; round: number; selection: number }
  | { kind: 'next'; round: number }
  | { kind: 'review'; round: number };

// Version 2 of the authored examples. Options keep the same ordering in each locale.
export const examplePractice = {
  cube: [
    {
      prompt: { en: 'A cube has a side length of 5 units. What is its volume in cubic units?',
        hi: 'एक घन की भुजा 5 इकाई है। उसका आयतन कितनी घन इकाई है?', bn: 'একটি ঘনকের বাহু ৫ একক। তার আয়তন কত ঘন একক?' },
      options: ['25', '125', '15'], key: 1,
      explanation: { en: 'Volume is side × side × side. 5 × 5 × 5 = 125 cubic units.',
        hi: 'आयतन = भुजा × भुजा × भुजा। 5 × 5 × 5 = 125 घन इकाई।', bn: 'আয়তন = বাহু × বাহু × বাহু। ৫ × ৫ × ৫ = ১২৫ ঘন একক।' },
    },
    {
      prompt: { en: 'A cube has a volume of 216 cubic units. What is its side length?',
        hi: 'एक घन का आयतन 216 घन इकाई है। उसकी भुजा की लंबाई कितनी है?', bn: 'একটি ঘনকের আয়তন ২১৬ ঘন একক। তার বাহুর দৈর্ঘ্য কত?' },
      options: ['6', '18', '36'], key: 0,
      explanation: { en: '6 × 6 × 6 = 216, so each side is 6 units long.',
        hi: '6 × 6 × 6 = 216, इसलिए हर भुजा 6 इकाई लंबी है।', bn: '৬ × ৬ × ৬ = ২১৬, তাই প্রতিটি বাহু ৬ একক লম্বা।' },
    },
  ],
  fractions: [
    {
      prompt: { en: 'Which fraction is equal to three quarters?',
        hi: 'कौन-सा भिन्न तीन चौथाई के बराबर है?', bn: 'কোন ভগ্নাংশটি তিন চতুর্থাংশের সমান?' },
      options: ['3/8', '5/8', '6/8'], key: 2,
      explanation: { en: 'Multiply the numerator and denominator by 2. 3/4 = 6/8.',
        hi: 'अंश और हर दोनों को 2 से गुणा करें। 3/4 = 6/8।', bn: 'লব ও হর দুটিকেই ২ দিয়ে গুণ করুন। ৩/৪ = ৬/৮।' },
    },
    {
      prompt: { en: 'Three quarters of 12 equal portions is how many portions?',
        hi: '12 बराबर हिस्सों के तीन चौथाई में कितने हिस्से हैं?', bn: '১২টি সমান ভাগের তিন চতুর্থাংশে কতটি ভাগ আছে?' },
      options: ['3', '9', '4'], key: 1,
      explanation: { en: 'One quarter of 12 is 3. Three quarters is 3 × 3 = 9.',
        hi: '12 का एक चौथाई 3 है। तीन चौथाई 3 × 3 = 9 है।', bn: '১২-এর এক চতুর্থাংশ ৩। তিন চতুর্থাংশ ৩ × ৩ = ৯।' },
    },
  ],
} as const;

type LocalizedText = { en: string; hi: string; bn: string };
type PracticeText = string | LocalizedText;
export type PracticeBank = readonly {
  id?: string;
  prompt: PracticeText;
  options: readonly string[];
  key: number;
  explanation: PracticeText;
  hintLadders?: readonly { approach: string; steps: readonly string[] }[];
}[];
const choice = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 8;
const roundNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= studyPracticeLimit;
const boundedInteger = (value: unknown, min: number, max: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;

export function isPracticeProgress(value: unknown): value is PracticeProgress {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => !['round', 'selection', 'passed', 'order', 'hint'].includes(key))) return false;
  const { round, selection, passed, order, hint } = value as PracticeProgress;
  return roundNumber(round) && (selection === undefined || choice(selection)) &&
    (passed === undefined || choice(selection) && typeof passed === 'boolean') &&
    (order === undefined || Array.isArray(order) && boundedInteger(order.length, 1, studyPracticeLimit) &&
      new Set(order).size === order.length && order.every(index => boundedInteger(index, 0, order.length - 1))) &&
    (hint === undefined || Boolean(hint && Object.keys(hint).length === 2 && boundedInteger(hint.ladder, 0, practiceLadderLimit - 1) &&
      boundedInteger(hint.revealed, 1, practiceHintLimit)));
}

export function practiceCommand(value: unknown): PracticeCommand | undefined {
  if (value === undefined) return undefined;
  const invalid = () => new BadRequestException('Choose a valid practice action.');
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => key !== 'kind' && key !== 'round' && key !== 'selection')) throw invalid();
  const { kind, round, selection } = value as Record<string, unknown>;
  if (!roundNumber(round)) throw invalid();
  if (kind === 'review' && round > 0 && selection === undefined) return { kind, round };
  if (round === studyPracticeLimit) throw invalid();
  if (kind === 'next' && selection === undefined) return { kind, round };
  if (kind === 'draft' && selection === null) return { kind, round, selection: null };
  if ((kind === 'draft' || kind === 'submit') && choice(selection)) return { kind, round, selection };
  throw invalid();
}

export function practiceView(bank: PracticeBank | undefined, saved: PracticeProgress | undefined) {
  if (!bank) {
    if (saved) throw new ServiceUnavailableException('Your practice position could not be checked.');
    return undefined;
  }
  const progress = saved ?? { round: 0 };
  const question = practiceQuestion(bank, progress);
  const ladders = question?.hintLadders;
  const shown = progress.hint && ladders?.[progress.hint.ladder]?.steps;
  const revealed = progress.hint?.revealed ?? 0;
  if (progress.round > bank.length || (progress.selection !== undefined && (!question || progress.selection >= question.options.length)) ||
      progress.order && (progress.order.length !== bank.length || !bank.every(item => item.id)) ||
      progress.hint && (!shown || progress.hint.revealed > shown.length) ||
      progress.passed !== undefined && (!question || progress.passed !== (progress.selection === question.key))) {
    throw new ServiceUnavailableException('Your practice result could not be checked.');
  }
  const { round, selection, passed } = progress;
  return { round, ...(selection !== undefined && { selection }), ...(passed !== undefined && { passed }),
    total: bank.length, question: question ? { prompt: question.prompt, options: question.options } : null,
    ...(ladders && { guidance: { steps: shown?.slice(0, revealed) ?? [],
      more: passed === undefined && (!shown || revealed < shown.length) } }),
    ...(question && progress.passed !== undefined ? { explanation: question.explanation } : {}) };
}

export function practiceOrder(bank: PracticeBank, progress: PracticeProgress) {
  return progress.order ?? bank.map((_, index) => index);
}

export function practiceQuestion(bank: PracticeBank, progress: PracticeProgress) {
  return bank[progress.order ? progress.order[progress.round] : progress.round];
}

export function changePractice(bank: PracticeBank | undefined, current: PracticeProgress | undefined, command: PracticeCommand | undefined): PracticeProgress | undefined {
  if (!command) return current;
  if (command.kind === 'review') throw new BadRequestException('Open the review from the published practice track.');
  if (!bank) throw new BadRequestException('Practice questions are unavailable for this lesson.');
  const progress = current ?? { round: 0 };
  const question = practiceQuestion(bank, progress);
  if (!question || command.round !== progress.round || (command.kind === 'next') !== (progress.passed !== undefined)) {
    throw new ConflictException('This practice round changed. Load the saved lesson before continuing.');
  }
  const order = progress.order ? { order: progress.order } : {};
  if (command.kind === 'next') return { ...order, round: progress.round + 1 };
  if (command.selection !== null && command.selection >= question.options.length) {
    throw new BadRequestException('Choose one of the available practice answers.');
  }
  const next = { ...order, round: progress.round, ...(progress.hint && { hint: progress.hint }),
    ...(command.selection === null ? {} : { selection: command.selection }) };
  return command.kind === 'submit' ? { ...next, passed: command.selection === question.key } : next;
}
