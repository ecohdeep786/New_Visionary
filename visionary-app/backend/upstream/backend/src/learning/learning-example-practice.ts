import { BadRequestException, ConflictException, ServiceUnavailableException } from '@nestjs/common';
import { studyPracticeLimit } from './published-study.content';

export type AuthoredExample = 'fractions' | 'cube';
export type PracticeProgress = { round: number; selection?: number; passed?: boolean };
export type PracticeCommand =
  | { kind: 'draft'; round: number; selection: number | null }
  | { kind: 'submit'; round: number; selection: number }
  | { kind: 'next'; round: number };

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
export type PracticeBank = readonly { prompt: PracticeText; options: readonly string[]; key: number; explanation: PracticeText }[];
const choice = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < 8;
const roundNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= studyPracticeLimit;

export function isPracticeProgress(value: unknown): value is PracticeProgress {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => key !== 'round' && key !== 'selection' && key !== 'passed')) return false;
  const { round, selection, passed } = value as PracticeProgress;
  return roundNumber(round) && (selection === undefined || choice(selection)) &&
    (passed === undefined || choice(selection) && typeof passed === 'boolean');
}

export function practiceCommand(value: unknown): PracticeCommand | undefined {
  if (value === undefined) return undefined;
  const invalid = () => new BadRequestException('Choose a valid practice action.');
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).some(key => key !== 'kind' && key !== 'round' && key !== 'selection')) throw invalid();
  const { kind, round, selection } = value as Record<string, unknown>;
  if (!roundNumber(round) || round === studyPracticeLimit) throw invalid();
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
  const question = bank[progress.round];
  if (progress.round > bank.length || (progress.selection !== undefined && (!question || progress.selection >= question.options.length)) ||
      progress.passed !== undefined && (!question || progress.passed !== (progress.selection === question.key))) {
    throw new ServiceUnavailableException('Your practice result could not be checked.');
  }
  return { ...progress, total: bank.length, question: question ? { prompt: question.prompt, options: question.options } : null,
    ...(question && progress.passed !== undefined ? { explanation: question.explanation } : {}) };
}

export function changePractice(bank: PracticeBank | undefined, current: PracticeProgress | undefined, command: PracticeCommand | undefined) {
  if (!command) return current;
  if (!bank) throw new BadRequestException('Practice questions are unavailable for this lesson.');
  const progress = current ?? { round: 0 };
  const question = bank[progress.round];
  if (!question || command.round !== progress.round || (command.kind === 'next') !== (progress.passed !== undefined)) {
    throw new ConflictException('This practice round changed. Load the saved lesson before continuing.');
  }
  if (command.kind === 'next') return { round: progress.round + 1 };
  if (command.selection !== null && command.selection >= question.options.length) {
    throw new BadRequestException('Choose one of the available practice answers.');
  }
  if (command.kind === 'submit') return { round: progress.round, selection: command.selection, passed: command.selection === question.key };
  return { round: progress.round, ...(command.selection === null ? {} : { selection: command.selection }) };
}
