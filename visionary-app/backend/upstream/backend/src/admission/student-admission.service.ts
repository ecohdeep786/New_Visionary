import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WorkspaceRuntimeConnection } from '../overview/workspace-runtime-connection';
import { AdmissionRepository } from './admission.repository';
import { admissionFailure, admissionRequired, admissionReviewers, admissionUnavailable } from './admission.contract';

@Injectable()
export class StudentAdmissionService {
  constructor(private readonly runtime: WorkspaceRuntimeConnection, private readonly config: ConfigService) {}

  enabled() { return this.config.get('DATA_ADMISSION_ENABLED') === 'true'; }

  isReviewer(uid: string) { return this.enabled() && admissionReviewers(this.config).has(uid); }

  private repository() {
    if (!this.enabled()) throw admissionUnavailable();
    let connection: ReturnType<WorkspaceRuntimeConnection['connect']>;
    try { connection = this.runtime.connect(); }
    catch { throw admissionUnavailable(); }
    return new AdmissionRepository(connection.client, connection.identity, admissionReviewers(this.config));
  }

  async inspect(actorUid: string, subjectUid?: string, offer = false) {
    try { return await this.repository().inspect(actorUid, subjectUid, offer); }
    catch (error) { return admissionFailure(error); }
  }

  async register(verifiedUid: string) {
    try { await this.repository().register(verifiedUid); }
    catch (error) { return admissionFailure(error); }
  }

  async guardianConnections(uid: string, after?: string) {
    try { return await this.repository().guardianConnections(uid, after); }
    catch (error) { return admissionFailure(error); }
  }

  async execute(actorUid: string, input: unknown) {
    try { return await this.repository().execute(actorUid, input); }
    catch (error) { return admissionFailure(error); }
  }

  async require(uid: string, classification?: string) {
    const state = await this.inspect(uid);
    if (state.status !== 'admitted' || !state.classification || (classification && classification !== state.classification)) throw admissionRequired();
    return { ...state, classification: state.classification };
  }
}
