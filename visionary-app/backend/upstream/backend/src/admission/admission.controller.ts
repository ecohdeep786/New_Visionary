import { Body, Controller, Get, Header, HttpCode, Post, Query, Req } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { admissionCommand, admissionPurpose, admissionReference, caseUnavailable } from './admission.contract';
import { StudentAdmissionService } from './student-admission.service';

@Controller('auth/admission')
export class AdmissionController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly admission: StudentAdmissionService) { super(accounts, config); }

  private async actor(req: Request, budget: number) {
    if (!this.admission.enabled()) throw caseUnavailable();
    this.csrf(req);
    const actor = await this.commandAccount(req, false, 'account');
    await this.service.rateLimit('admission', actor.uid, budget);
    return actor;
  }

  @Post('request')
  @Header('Cache-Control', 'private, no-store')
  async request(@Req() req: Request, @Body() body: unknown) {
    const actor = await this.actor(req, 30);
    return this.service.requestAdmission(actor.uid, admissionPurpose(body), actor.authSessionVersion);
  }

  @Get('connections')
  @Header('Cache-Control', 'private, no-store')
  async connections(@Req() req: Request, @Query('after') after?: string) {
    if (!this.admission.enabled()) throw caseUnavailable();
    const { uid } = await this.commandAccount(req, false, 'account');
    await this.service.rateLimit('admission-reads', uid, 60);
    const account = await this.service.me(uid);
    if (!account.admission?.reference) return { items: [], next: null };
    const cursor = after === undefined ? undefined : await this.service.admissionSubject(admissionReference(after));
    const rows = await this.admission.guardianConnections(uid, cursor?.uid);
    const page = rows.slice(0, 20);
    const references = await this.service.admissionReferences(page.map(row => row.minorUid));
    const items = page.flatMap((row, index) => references[index] ? [{ reference: references[index], state: row.state }] : []);
    return { items, next: rows.length > 20 ? references.at(-1) ?? null : null };
  }

  @Post('case')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  async open(@Req() req: Request, @Body() input: { reference?: unknown }) {
    const { uid } = await this.actor(req, 30);
    if (!input || Object.keys(input).join(',') !== 'reference') throw caseUnavailable();
    const subject = await this.service.admissionSubject(admissionReference(input.reference));
    const reviewer = this.admission.isReviewer(uid);
    if (reviewer) await this.admission.register(uid);
    const result = await this.admission.inspect(uid, subject.uid, subject.purpose === 'learner');
    const scope = uid === subject.uid ? 'self' : reviewer ? 'reviewer' : 'guardian';
    const visible = { purpose: subject.purpose, scope, status: result.status,
      relationship: result.relationship, linkState: result.linkState, linkRevision: result.linkRevision };
    return scope === 'guardian' ? visible : { ...visible, classification: result.classification, ageRevision: result.ageRevision };
  }

  @Post('command')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  async command(@Req() req: Request, @Body() input: unknown) {
    const { uid } = await this.actor(req, 30);
    const { reference, review, ...command } = admissionCommand(input);
    const reviewer = this.admission.isReviewer(uid);
    if (review && !reviewer) throw caseUnavailable();
    const subject = await this.service.admissionSubject(reference);
    if (command.operation.startsWith('link.') && subject.purpose !== 'learner') throw caseUnavailable();
    if (reviewer) await this.admission.register(uid);
    return this.admission.execute(uid, { ...command, subjectUid: subject.uid });
  }
}
