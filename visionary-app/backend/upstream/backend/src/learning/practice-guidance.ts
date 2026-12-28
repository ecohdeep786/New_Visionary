import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { CloudRunIntelligenceClient } from '../guide/cloud-run-intelligence-client';
import { modelCapability } from '../guide/ask-adapter.contract';
import { learningId } from './learning.contract';
import { learningCheckpoint } from './learning-resume.contract';
import { publishedStudyCriteria } from './published-lesson.source';

export type PracticeOperation = 'next' | 'hint';

export function practiceGuidanceCommand(topicId: string, operation: PracticeOperation, input: unknown) {
  const invalid = () => new BadRequestException('Choose a practice action for this published topic.');
  if (!/^[A-Za-z0-9_:.~-]{1,600}$/.test(topicId) || !input || typeof input !== 'object' || Array.isArray(input) ||
      Object.keys(input).length !== 2 || !Object.hasOwn(input, 'checkpoint')) throw invalid();
  const { sessionId, checkpoint } = input as Record<string, unknown>;
  if (typeof sessionId !== 'string' || !learningId.test(sessionId)) throw invalid();
  const command = learningCheckpoint(checkpoint);
  if (command.criteriaVersion !== publishedStudyCriteria || command.step !== 'practice' ||
      command.representation || command.answerDraft !== undefined || command.position.representationOpen !== undefined ||
      !command.practice || (operation === 'next' ? !['next', 'review'].includes(command.practice.kind) : command.practice.kind !== 'draft')) throw invalid();
  return { sessionId, command, guidance: { topicId, operation } };
}

export type PracticeModelInput = {
  version: 1;
  requestId: string;
  uid: string;
  workspaceId: string;
  category: string;
  subcategory: string | null;
  locale: string;
  sourceRevision: string;
  topic: { id: string; title: string; section: string };
  operation: PracticeOperation;
  candidates: { index: number; text: string }[];
  evidence: { questionId: string; passed: boolean }[];
  question?: { id: string; prompt: string };
};

export function practiceModelChoice(value: unknown, input: PracticeModelInput, adapterVersion: string) {
  if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).length !== 6) {
    throw new Error('Invalid practice model response.');
  }
  const reply = value as Record<string, unknown>;
  const index = input.candidates.find(item => item.index === reply.index)?.index;
  if (reply.version !== 1 || reply.requestId !== input.requestId || reply.sourceRevision !== input.sourceRevision ||
      reply.operation !== input.operation || reply.adapterVersion !== adapterVersion || index === undefined) {
    throw new Error('Invalid practice model response.');
  }
  return index;
}

type PracticeReadiness =
  | { state: 'ready'; adapterVersion: string }
  | { state: 'awaiting_model_runtime' | 'degraded'; adapterVersion: null };

@Injectable()
export class PracticeIntelligence {
  private readonly enabled: boolean;
  private readonly client?: CloudRunIntelligenceClient;
  private probe?: { expiresAt: number; status: Promise<PracticeReadiness> };

  constructor(config: ConfigService) {
    this.enabled = config.get('DATA_PERSONAL_CURRICULUM_ENABLED') === 'true' && config.get('DATA_ADAPTIVE_PRACTICE_ENABLED') === 'true';
    if (this.enabled) {
      try { this.client = new CloudRunIntelligenceClient(config.get('PRACTICE_MODEL_ORIGIN', '')); }
      catch { /* Deterministic practice remains available if the origin is unavailable. */ }
    }
  }

  async status(): Promise<PracticeReadiness> {
    if (!this.enabled) return { state: 'awaiting_model_runtime', adapterVersion: null };
    if (!this.client) return { state: 'degraded', adapterVersion: null };
    if (!this.probe || this.probe.expiresAt <= Date.now()) {
      const status = this.client.exchange('/ml/capabilities', 2000).then(value => {
        const adapterVersion = modelCapability(value, 'practice');
        return adapterVersion ? { state: 'ready' as const, adapterVersion }
          : { state: 'awaiting_model_runtime' as const, adapterVersion: null };
      }).catch(() => ({ state: 'degraded' as const, adapterVersion: null }));
      this.probe = { expiresAt: Date.now() + 20_000, status };
    }
    return this.probe.status;
  }

  async choose(input: PracticeModelInput): Promise<number | undefined> {
    const status = await this.status();
    if (!this.client || status.state !== 'ready') return undefined;
    try {
      const reply = await this.client.exchange('/ml/practice', 4500, { key: input.requestId, body: input });
      return practiceModelChoice(reply, input, status.adapterVersion);
    } catch {
      // Recheck readiness after a failed request. A retry may reach a different revision.
      this.probe = undefined;
      return undefined;
    }
  }
}
