type WrittenQuestion = { id: string; prompt: string };
export type WrittenResponse = { questionId: string; text: string };

const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;
const documentEncoder = new TextEncoder();
const record = (value: unknown): value is Record<string, unknown> => Boolean(value && typeof value === 'object' && !Array.isArray(value));

export function validWrittenQuestions(input: unknown, draft = false): input is WrittenQuestion[] {
  return Array.isArray(input) && input.length <= 10 && input.every(row =>
    record(row) && Object.keys(row).sort().join(',') === 'id,prompt' && typeof row.id === 'string' && uuid.test(row.id) &&
    typeof row.prompt === 'string' && row.prompt.length <= 500 && (draft || Boolean(row.prompt.trim())) &&
    !/[\x00-\x1f\x7f\p{Surrogate}]/u.test(row.prompt)) && new Set(input.map(row => row.id)).size === input.length;
}

export function validWrittenResponses(input: unknown, checks: WrittenQuestion[], submitted = false): input is WrittenResponse[] {
  return Array.isArray(input) && input.length <= checks.length && (!submitted || input.length === checks.length) && input.every(row =>
    record(row) && Object.keys(row).sort().join(',') === 'questionId,text' && checks.some(check => check.id === row.questionId) &&
    typeof row.text === 'string' && (!submitted || Boolean(row.text.trim())) && !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\p{Surrogate}]/u.test(row.text)) &&
    new Set(input.map(row => row.questionId)).size === input.length && documentEncoder.encode(JSON.stringify(input)).length <= 12000;
}

export const writtenQuestionValues = (rows: WrittenQuestion[] = []) => rows.map(({ id, prompt }) => ({ id, prompt }));
export const writtenResponseValues = (rows: WrittenResponse[] = []) => rows.map(({ questionId, text }) => ({ questionId, text }));
