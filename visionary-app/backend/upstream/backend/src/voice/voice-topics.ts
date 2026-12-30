import { Injectable, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { GuideService } from '../guide/guide.service';
import { guideAskEnabled, IntelligenceGateway, lessonTutorEnabled } from '../guide/intelligence-gateway';
import { LearningWorkspaceAccess } from '../learning/learning-workspace-access';
import { LearningService } from '../learning/learning.service';
import { PublishedSourceChanged } from '../learning/published-lesson.source';
import { TutorService } from '../learning/tutor.service';
import { voiceReplySegments, type VoiceActor, type VoiceTarget } from './voice.contract';
import type { VoiceLease, VoiceTurn } from './voice-state';
import type { VoiceIntelligence } from './voice-intelligence';

const unavailable = () => new NotFoundException('Live voice is unavailable in this conversation or lesson.');

@Injectable()
export class VoiceTopics {
  constructor(private readonly config: ConfigService, private readonly accounts: FirebaseProductService,
    private readonly guide: GuideService, private readonly tutor: TutorService, private readonly learning: LearningService,
    private readonly workspaces: LearningWorkspaceAccess, private readonly gateway: IntelligenceGateway) {}

  private async lesson(actor: VoiceActor, id: string) {
    return this.workspaces.withOwner(actor.uid, actor.workspaceId, async () => {
      const lesson = await this.learning.readResume(actor.uid, actor.workspaceId, id);
      if (lesson.session.status !== 'active' || !lesson.publishedLesson) throw unavailable();
      return lesson;
    });
  }

  async source(actor: VoiceActor, target: VoiceTarget) {
    if (target.kind === 'guide') {
      if (this.config.get('DATA_GUIDE_ENABLED') !== 'true') throw unavailable();
      return this.guide.voiceContext(actor, target.id);
    }
    return (await this.lesson(actor, target.id)).session.concept.sourceVersion as string;
  }

  async runtime(target: VoiceTarget) {
    if (target.kind === 'guide') return guideAskEnabled(this.config) ? this.gateway.askStatus() : null;
    return lessonTutorEnabled(this.config) ? this.gateway.tutorStatus() : null;
  }

  // Polling can use cached speech health. Both admission boundaries need a
  // fresh result, since a worker can disappear while a ticket is in flight.
  async readiness(target: VoiceTarget, voice: VoiceIntelligence, refresh = false) {
    try {
      const speech = await voice.status(refresh);
      if (speech.state !== 'ready') return speech.state;
      const worker = await this.runtime(target);
      return worker?.state ?? 'awaiting_model_runtime';
    } catch {
      return 'degraded' as const;
    }
  }

  async requireReady(target: VoiceTarget, voice: VoiceIntelligence) {
    const status = await this.readiness(target, voice, true);
    if (status !== 'ready') this.gateway.unavailable('voice', status);
  }

  async send(lease: VoiceLease, turn: VoiceTurn) {
    const question = turn.input;
    if (!question) throw new ServiceUnavailableException('This spoken question could not be confirmed.');
    const { actor, target, sourceRevision } = lease;
    if (await this.source(actor, target) !== sourceRevision) throw new PublishedSourceChanged();
    if (target.kind === 'guide') {
      if (!guideAskEnabled(this.config)) this.gateway.unavailable('ask');
      await this.guide.submitVoiceTurn(actor, target.id, turn.id, question, sourceRevision, async () => {
        const status = await this.gateway.askStatus();
        if (status.state !== 'ready') this.gateway.unavailable('ask', status.state);
        if (!status.adapterVersion) this.gateway.unavailable('ask', 'degraded');
        return { adapterVersion: status.adapterVersion, profile: await this.accounts.me(actor.uid) };
      }, turn.retryCommandId);
      return;
    }
    if (!sourceRevision || !lessonTutorEnabled(this.config)) this.gateway.unavailable('tutor');
    const version = sourceRevision;
    await this.workspaces.withOwner(actor.uid, actor.workspaceId, () =>
      this.tutor.speakDoubt(actor.uid, actor.workspaceId, target.id, version, turn.id, question, turn.retryCommandId));
  }

  async answer(lease: VoiceLease, id: string, segment: number):
    Promise<{ status: 'waiting' } | { status: 'failed' } | { status: 'ready'; segments: string[] }> {
    const { actor, target, sourceRevision } = lease;
    if (target.kind === 'guide') {
      if (await this.source(actor, target) !== sourceRevision) throw new PublishedSourceChanged();
      const answer = await this.guide.voiceAnswer(actor, target.id, id);
      if (answer?.status === 'completed' && answer.text) {
        const characters = [...answer.text];
        const length = Math.max(450, Math.ceil(characters.length / voiceReplySegments));
        const segments: string[] = [];
        for (let offset = 0; offset < characters.length; offset += length) {
          segments.push(characters.slice(offset, offset + length).join(''));
        }
        return { status: 'ready', segments };
      }
      return { status: !answer || ['failed', 'cancelled'].includes(answer.status) ? 'failed' : 'waiting' };
    }
    const lesson = await this.lesson(actor, target.id);
    if (lesson.session.concept.sourceVersion !== sourceRevision) throw new PublishedSourceChanged();
    const run = lesson.tutor?.doubt.run;
    if (!lesson.tutor?.doubt.open || run?.id !== id || run.status === 'failed') return { status: 'failed' };
    if (run.status === 'ready' && run.sequence) {
      const step = run.sequence.steps[segment];
      if (step && run.cursor.step !== segment && lesson.resume && sourceRevision) {
        await this.workspaces.withOwner(actor.uid, actor.workspaceId, () =>
          this.tutor.command(actor.uid, target.id, { workspaceId: actor.workspaceId, commandId: randomUUID(),
            sourceVersion: sourceRevision, expectedRevision: lesson.tutor!.revision, expectedTeachingRevision: lesson.session.revision,
            expectedPositionRevision: lesson.resume!.revision,
            action: { kind: 'position', track: 'doubt', cursor: { step: segment, mode: step.scene ? run.cursor.mode : 'text',
              camera: null, hotspot: null } } }));
      }
      return { status: 'ready', segments: run.sequence.steps.map(item => item.title + '. ' + item.text) };
    }
    return { status: 'waiting' };
  }
}
