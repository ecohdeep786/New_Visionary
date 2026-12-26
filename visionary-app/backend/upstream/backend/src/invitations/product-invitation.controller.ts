import { BadRequestException, Body, Controller, Get, Header, HttpCode, HttpException, Post, Query, Req, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { record } from '../privacycore/privacy-policy';
import { PrivacyError } from '../privacycore/privacy-core-types';
import { InvitationPolicyError } from './invitation-types';
import { ProductInvitationService } from './product-invitation.service';

@Controller('account/invitations')
export class ProductInvitationController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly invitations: ProductInvitationService) {
    super(accounts, config);
  }

  private body(input: unknown, fields: string[]) {
    try {
      record(input, fields);
      return input as Record<string, unknown>;
    } catch {
      throw new BadRequestException('Invalid invitation request.');
    }
  }

  private async command<T>(action: () => Promise<T>) {
    try { return await action(); }
    catch (error) {
      if (error instanceof HttpException) throw error;
      if (error instanceof InvitationPolicyError) {
        const status = { invalid_command: 400, unauthorized: 403, organization_profile_required: 403, invalid_token: 404, not_found: 404,
          expired: 410, revoked: 410, already_accepted: 409, conflict: 409, unavailable: 503 }[error.code];
        const message = error.code === 'organization_profile_required'
          ? 'Administrator access requires an organization profile. Ask the sender for a member invitation for this account.'
          : 'Invitation request could not be completed.';
        throw new HttpException({ code: error.code, message }, status);
      }
      if (error instanceof PrivacyError) {
        const status = error.code === 'conflict' ? 409 : error.code === 'access_denied' ? 403 : 503;
        throw new HttpException({ code: error.code, message: 'Invitation policy review could not be completed.' }, status);
      }
      throw new ServiceUnavailableException('Institution invitations are unavailable.');
    }
  }

  @Get()
  @Header('Cache-Control', 'private, no-store')
  async activePage(@Req() req: Request, @Query('workspaceId') workspaceId: unknown, @Query('after') after?: unknown) {
    const { uid } = await this.commandAccount(req, false);
    return this.command(() => this.invitations.activePage(uid, workspaceId, after));
  }

  @Post('issue')
  @Header('Cache-Control', 'no-store')
  async issue(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const { workspaceId, email, role, expiresInSeconds } = this.body(input, ['workspaceId', 'email', 'role', 'expiresInSeconds']);
    if (typeof workspaceId !== 'string') throw new BadRequestException('Workspace is required.');
    return this.command(() => this.invitations.issue(uid, workspaceId, { email, role, expiresInSeconds }));
  }

  @Post('policy-acknowledgement')
  @Header('Cache-Control', 'private, no-store')
  @HttpCode(200)
  async acknowledgePolicy(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid, authSessionVersion } = await this.commandAccount(req, false);
    const { commandId, expectedRevision, policyVersion, policyDigest } =
      this.body(input, ['commandId', 'expectedRevision', 'policyVersion', 'policyDigest']);
    if (typeof commandId !== 'string' || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(commandId) ||
        typeof expectedRevision !== 'number' || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0 || expectedRevision >= 2147483647 ||
        typeof policyVersion !== 'string' || !/^[A-Za-z0-9._:-]{1,64}$/.test(policyVersion) ||
        typeof policyDigest !== 'string' || !/^[a-f0-9]{64}$/.test(policyDigest)) {
      throw new BadRequestException('Invalid invitation policy acknowledgement.');
    }
    return this.command(() => this.invitations.acknowledgePolicy(uid, authSessionVersion, { commandId, expectedRevision, policyVersion, policyDigest }));
  }

  @Post('accept')
  @Header('Cache-Control', 'no-store')
  async accept(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const { token } = this.body(input, ['token']);
    return this.command(() => this.invitations.accept(uid, token));
  }

  @Post('pending')
  @Header('Cache-Control', 'no-store')
  async pending(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const { workspaceId, email } = this.body(input, ['workspaceId', 'email']);
    return this.command(() => this.invitations.pending(uid, workspaceId, email));
  }

  @Post('revoke')
  @Header('Cache-Control', 'no-store')
  async revokeInvitation(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const { workspaceId, invitationId } = this.body(input, ['workspaceId', 'invitationId']);
    return this.command(() => this.invitations.revokeInvitation(uid, workspaceId, invitationId));
  }

  @Post('membership')
  @Header('Cache-Control', 'no-store')
  async membership(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const { workspaceId, invitationId } = this.body(input, ['workspaceId', 'invitationId']);
    return this.command(() => this.invitations.membership(uid, workspaceId, invitationId));
  }

  @Post('history')
  @Header('Cache-Control', 'no-store')
  async history(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const { workspaceId, invitationId } = this.body(input, ['workspaceId', 'invitationId']);
    return this.command(() => this.invitations.history(uid, workspaceId, invitationId));
  }

  @Post('institution/approve')
  @Header('Cache-Control', 'no-store')
  async approve(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const { workspaceId, administratorUid, evidenceRef, expiresAt } = this.body(input, ['workspaceId', 'administratorUid', 'evidenceRef', 'expiresAt']);
    if (typeof workspaceId !== 'string' || typeof administratorUid !== 'string' || typeof evidenceRef !== 'string' ||
        typeof expiresAt !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(expiresAt)) {
      throw new BadRequestException('Invalid institution approval request.');
    }
    const expiry = new Date(expiresAt);
    if (!Number.isFinite(expiry.getTime()) || expiry.toISOString() !== expiresAt) throw new BadRequestException('Invalid approval expiry.');
    return this.command(() => this.invitations.approve(uid, { workspaceId, administratorUid, evidenceRef, expiresAt: expiry }));
  }

  @Post('institution/revoke')
  @Header('Cache-Control', 'no-store')
  async revoke(@Req() req: Request, @Body() input: unknown) {
    this.csrf(req);
    const { uid } = await this.commandAccount(req, false);
    const { workspaceId, approvalId } = this.body(input, ['workspaceId', 'approvalId']);
    if (typeof workspaceId !== 'string' || typeof approvalId !== 'string') throw new BadRequestException('Invalid institution revocation request.');
    return this.command(() => this.invitations.revokeApproval(uid, workspaceId, approvalId));
  }
}
