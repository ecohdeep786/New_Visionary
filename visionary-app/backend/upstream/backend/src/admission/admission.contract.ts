import { BadRequestException, ConflictException, ForbiddenException, HttpException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { AdmissionError } from './admission.repository';

const purposes = ['learner', 'guardian', 'adult'] as const;
export type AdmissionPurpose = typeof purposes[number];
const isPurpose = (value: unknown): value is AdmissionPurpose => purposes.some(purpose => value === purpose);
export type AdmissionCase = Readonly<{ reference: string; purpose: AdmissionPurpose }>;
export const admissionUnavailable = () => new ServiceUnavailableException({
  code: 'admission_unavailable', message: 'Account verification is temporarily unavailable.',
});
export const admissionRequired = () => new ForbiddenException({
  code: 'admission_required', message: 'Complete account verification before opening the workspace.',
});
export const caseUnavailable = () => new NotFoundException({
  code: 'admission_case_unavailable', message: 'This verification case is unavailable.',
});
const invalid = () => new BadRequestException({
  code: 'invalid_admission_request', message: 'Check the verification reference and the details you entered.',
});

export function admissionReviewers(config: ConfigService) {
  const list = (config.get<string>('DATA_ADMISSION_REVIEWER_UIDS') || '').split(',');
  if (list.length > 100 || new Set(list).size !== list.length ||
      list.some(uid => !/^[A-Za-z0-9_-]{1,128}$/.test(uid) || /^__.*__$/.test(uid))) throw admissionUnavailable();
  return new Set(list);
}

export function admissionFailure(error: unknown): never {
  if (error instanceof HttpException) throw error;
  if (error instanceof AdmissionError) {
    if (error.code === 'invalid_command') throw invalid();
    if (error.code === 'unauthorized') throw caseUnavailable();
    if (error.code === 'stale_revision' || error.code === 'conflict') throw new ConflictException({
      code: 'admission_changed', message: 'Verification changed. Load the saved case and try again.',
    });
  }
  throw admissionUnavailable();
}

export function admissionCaseOf(data: unknown): AdmissionCase | null {
  if (!data || typeof data !== 'object') return null;
  const record = data as Record<string, unknown>;
  return typeof record.reference === 'string' && /^admission_[A-Za-z0-9_-]{24}$/.test(record.reference) &&
    isPurpose(record.purpose)
    ? { reference: record.reference, purpose: record.purpose } : null;
}

export function admissionPurpose(input: unknown): AdmissionPurpose {
  if (!input || typeof input !== 'object' || Object.keys(input).join(',') !== 'purpose') throw invalid();
  const result = (input as Record<string, unknown>).purpose;
  if (!isPurpose(result)) throw invalid();
  return result;
}

export function admissionReference(value: unknown): string {
  if (typeof value !== 'string' || !/^admission_[A-Za-z0-9_-]{24}$/.test(value)) throw invalid();
  return value;
}

export function admissionCommand(input: unknown) {
  if (!input || typeof input !== 'object' || Object.keys(input).sort().join(',') !== 'commandId,expectedRevision,operation,payload,reference') throw invalid();
  const { reference, commandId, expectedRevision, operation, payload } = input as Record<string, unknown>;
  if (typeof operation !== 'string') throw invalid();
  const review = operation === 'age.assure' || operation === 'age.revoke' || operation === 'link.review';
  if (!review && !['link.request', 'link.confirm', 'link.revoke'].includes(operation)) throw invalid();
  return { reference: admissionReference(reference), commandId, expectedRevision, operation, payload, review };
}
