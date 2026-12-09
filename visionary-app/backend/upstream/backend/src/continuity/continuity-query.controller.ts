import { BadRequestException, Controller, Get, Header, HttpException, Param, Query, Req, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Request } from 'express';
import { FirebaseProductService } from '../auth/firebase-product/firebase-product.service';
import { ProductRequestAuthority } from '../auth/firebase-product/request-authority';
import { resumeWorkspaceId } from '../learning/learning-resume.contract';
import { activeProjectAccount } from '../projects/project-types';
import { classroomActor } from '../classroom/classroom-contract';
import { careerKindForProfile } from '../career/career-contract';
import { ContinuityQueryService } from './continuity-query.service';

@Controller('workspaces/:workspaceId/continuity')
export class ContinuityQueryController extends ProductRequestAuthority {
  constructor(accounts: FirebaseProductService, config: ConfigService, private readonly continuity: ContinuityQueryService) {
    super(accounts, config);
  }

  @Get('next')
  @Header('Cache-Control', 'no-store')
  async next(@Req() req: Request, @Param('workspaceId') workspaceId: string, @Query() query: Record<string, unknown>) {
    if (!resumeWorkspaceId.test(workspaceId) || Object.keys(query).length) {
      throw new BadRequestException('Use the current learning workspace.');
    }
    const { uid } = await this.commandAccount(req, false);
    await this.service.rateLimit('continuity-next-read', uid, 90);
    try {
      const profile = await this.service.me(uid);
      const includeProjects = this.config.get('DATA_CONTINUITY_ENABLED') === 'true' &&
        this.config.get('DATA_BUILD_PROJECTS_ENABLED') === 'true' && activeProjectAccount(profile);
      return await this.continuity.next(uid, workspaceId, {
        includeProjects, identity: profile.identity,
        careerKind: this.config.get('DATA_CAREER_ENABLED') === 'true' ? careerKindForProfile(profile) : null,
        classroom: this.config.get('DATA_CLASSROOM_ENABLED') === 'true' ? classroomActor(uid, workspaceId, profile) : null,
        includeGuardian: profile.account_features.guardian,
        includeOrganization: profile.account_features.organization,
      });
    } catch (error) {
      if (error instanceof HttpException) throw error;
      throw new ServiceUnavailableException('Your saved activities could not be checked.');
    }
  }
}
