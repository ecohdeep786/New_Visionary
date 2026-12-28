import { AdmissionController } from '../../admission/admission.controller';
import { StudentAdmissionService } from '../../admission/student-admission.service';
import { ActivityController } from '../../continuity/activity.controller';
import { ActivityService } from '../../continuity/activity.service';
import { ContinuityQueryController } from '../../continuity/continuity-query.controller';
import { ContinuityQueryService } from '../../continuity/continuity-query.service';
import { PlanDeferralsService } from '../../continuity/plan-deferrals.service';
import { ProjectsController } from '../../projects/projects.controller';
import { ClassroomController } from '../../classroom/classroom.controller';
import { ClassroomLiveSocket } from '../../classroom/classroom-live.socket';
import { CareerController } from '../../career/career.controller';
import { PortfolioController } from '../../career/portfolio.controller';
import { CareerDatabase } from '../../career/career-database';
import { CareerService } from '../../career/career.service';
import { PortfolioService } from '../../career/portfolio.service';
import { AccountUpdatesStore } from '../../notifications/account-updates.store';
import { NotificationController } from '../../notifications/notification.controller';
import { NotificationService } from '../../notifications/notification.service';
import { SupportController } from '../../notifications/support.controller';
import { SupportService } from '../../notifications/support.service';
import { ClassroomDatabase } from '../../classroom/classroom-database';
import { ClassroomPreparationService } from '../../classroom/classroom-preparation.service';
import { ClassroomService } from '../../classroom/classroom.service';
import { ClassworkService } from '../../classroom/classwork.service';
import { ClassroomHomeService } from '../../classroom/classroom-home.service';
import { ClassroomGradebookService } from '../../classroom/classroom-gradebook.service';
import { ClassroomCurriculumService } from '../../classroom/classroom-curriculum';
import { ClassroomTeachingService } from '../../classroom/classroom-teaching.service';
import { ClassworkStudyService } from '../../classroom/classwork-study.service';
import { ProductProjects } from '../../projects/product-projects';
import { PrivacyPolicyController } from '../../privacycore/privacy-policy.controller';
import { PrivacyPolicyService } from '../../privacycore/privacy-policy.service';
import { OrganizationController } from '../../organization/organization.controller';
import { OrganizationService } from '../../organization/organization.service';
import { OrganizationHomeService } from '../../organization/organization-home.service';
import { SeatRequestController } from '../../organization/seat-request.controller';
import { SeatRequestService } from '../../organization/seat-request.service';
import { CohortController } from '../../organization/cohort.controller';
import { MemberCohortController } from '../../organization/member-cohort.controller';
import { CohortService } from '../../organization/cohort.service';
import { OrganizationCurriculumController } from '../../organization/organization-curriculum.controller';
import { OrganizationCurriculumService } from '../../organization/organization-curriculum.service';
import { OrganizationAnalyticsController } from '../../organization/organization-analytics.controller';
import { OrganizationAnalyticsService } from '../../organization/organization-analytics.service';
import { OrganizationNotificationsController } from '../../organization/organization-notifications.controller';
import { OrganizationNotificationsService } from '../../organization/organization-notifications.service';
import { OrganizationExportController } from '../../organization/organization-export.controller';
import { OrganizationExportService } from '../../organization/organization-export.service';
import { GuardianController } from '../../guardian/guardian.controller';
import { GuardianDatabase } from '../../guardian/guardian.database';
import { GuardianService } from '../../guardian/guardian.service';
import { PrivacyJobsController } from '../../privacycore/privacy-jobs.controller';
import { PrivacyJobsService } from '../../privacycore/privacy-jobs.service';
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { EmailModule } from '../../email/email.module';
import { FirebaseAdminModule } from '../firebase/firebase-admin.module';
import { FirebaseProductController } from './firebase-product.controller';
import { FirebaseProductService } from './firebase-product.service';
import { BillingController } from '../../billing/billing.controller';
import { BillingService } from '../../billing/billing.service';
import { BillingRepository } from '../../billing/billing.repository';
import { RazorpayProvider } from '../../billing/razorpay.provider';
import { AccountController } from './account.controller';
import { FeedbackController } from '../../feedback/feedback.controller';
import { FeedbackService } from '../../feedback/feedback.service';
import { LearningLibraryController } from '../../learning/library.controller';
import { LearningResumeController } from '../../learning/learning-resume.controller';
import { LearningPracticeController } from '../../learning/learning-practice.controller';
import { LearningHistoryController } from '../../learning/learning-history.controller';
import { LearningExamplesController } from '../../learning/learning-examples.controller';
import { LearningWorkspaceAccess } from '../../learning/learning-workspace-access';
import { LocalMigrationController } from '../../migration/local-migration.controller';
import { LocalMigrationService } from '../../migration/local-migration.service';
import { DeviceProjectTransfer } from '../../migration/device-project-transfer';
import { GuideController } from '../../guide/guide.controller';
import { GuideService } from '../../guide/guide.service';
import { IntelligenceGateway } from '../../guide/intelligence-gateway';
import { IntelligenceStatusController } from '../../guide/intelligence-status.controller';
import { LearningController } from '../../learning/learning.controller';
import { LearningService } from '../../learning/learning.service';
import { PersonalCurriculumController } from '../../learning/personal-curriculum.controller';
import { PersonalCurriculumService } from '../../learning/personal-curriculum.service';
import { PublishedLessonSource } from '../../learning/published-lesson.source';
import { PublishedLessonController } from '../../learning/published-lesson.controller';
import { TutorController } from '../../learning/tutor.controller';
import { TutorService } from '../../learning/tutor.service';
import { PracticeIntelligence } from '../../learning/practice-guidance';
import { VoiceIntelligence } from '../../voice/voice-intelligence';
import { VoiceController } from '../../voice/voice.controller';
import { VoiceState } from '../../voice/voice-state';
import { VoiceTopics } from '../../voice/voice-topics';
import { VoiceSocket } from '../../voice/voice-socket';
import { KnowledgeProjectionController } from '../../learning/knowledge-projection.controller';
import { KnowledgeProjectionService } from '../../learning/knowledge-projection.service';
import { WorkspaceRuntimeConnection } from '../../overview/workspace-runtime-connection';
import { AccountPreferenceController } from '../../preferences/account-preference.controller';
import { WorkspacePreferenceController } from '../../preferences/workspace-preference.controller';
import { AccountPreferenceService } from '../../preferences/account-preference.service';
import { WorkspaceMembershipController } from '../../workspaces/workspace-membership.controller';
import { WorkspaceMembershipService } from '../../workspaces/workspace-membership.service';
import { PersonalWorkspaceController } from '../../workspaces/personal-workspace.controller';
import { PersonalWorkspaceService } from '../../workspaces/personal-workspace.service';

import { ProductInvitationController } from '../../invitations/product-invitation.controller';
import { ProductInvitationService } from '../../invitations/product-invitation.service';
import { ProductConsentController } from '../../consent/product-consent.controller';
import { ProductConsentService } from '../../consent/product-consent.service';
import { OverviewController } from '../../overview/overview.controller';
import { OverviewService } from '../../overview/overview.service';
import { ProductOverviewStore } from '../../overview/product-overview.store';
import { WorkspaceFilesController } from '../../workspace-files/workspace-files.controller';
import { WorkspaceFilesService } from '../../workspace-files/workspace-files.service';
import { WorkspaceFileStorage } from '../../workspace-files/workspace-files.storage';
import { WorkspaceAppsAuthority } from '../../workspace-apps/workspace-apps.authority';
import { WorkspaceAppsController } from '../../workspace-apps/workspace-apps.controller';
import { WorkspaceCollabHub } from '../../workspace-apps/workspace-collab.hub';
import { DocumentCollabSocket } from '../../workspace-apps/document-collab.socket';
import { WorkspaceCalendarService } from '../../workspace-apps/workspace-calendar.service';
import { WorkspaceMeetingsService } from '../../workspace-apps/workspace-meetings.service';
import { WorkspaceMessagesService } from '../../workspace-apps/workspace-messages.service';
import { WorkspaceNativeService } from '../../workspace-apps/workspace-native.service';
import { WorkspaceTasksService } from '../../workspace-apps/workspace-tasks.service';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), FirebaseAdminModule, EmailModule],
  controllers: [
    AdmissionController, AccountPreferenceController, WorkspacePreferenceController, ActivityController, ContinuityQueryController, ProjectsController, WorkspaceMembershipController, OverviewController,
    ProductConsentController, ProductInvitationController, PrivacyPolicyController, PrivacyJobsController, FirebaseProductController, BillingController,
    AccountController, FeedbackController, KnowledgeProjectionController, LearningController, LearningResumeController, LearningPracticeController, LearningExamplesController, VoiceController,
    LearningLibraryController, LearningHistoryController, LocalMigrationController, PersonalCurriculumController, PersonalWorkspaceController, PublishedLessonController, TutorController,
    GuideController, IntelligenceStatusController, ClassroomController, CareerController, PortfolioController, NotificationController, SupportController, OrganizationController, SeatRequestController, CohortController, MemberCohortController, OrganizationCurriculumController, OrganizationAnalyticsController, OrganizationNotificationsController, OrganizationExportController, GuardianController, WorkspaceFilesController, WorkspaceAppsController,
  ],
  providers: [
    StudentAdmissionService, AccountPreferenceService, ActivityService, ContinuityQueryService, PlanDeferralsService, ProductProjects, WorkspaceRuntimeConnection, WorkspaceMembershipService, ProductOverviewStore,
    { provide: OverviewService, useFactory: (store: ProductOverviewStore) => new OverviewService(store), inject: [ProductOverviewStore] },
    ProductConsentService, ProductInvitationService, PrivacyPolicyService, PrivacyJobsService, FirebaseProductService, BillingService, BillingRepository,
    RazorpayProvider, FeedbackService, KnowledgeProjectionService, LearningService, LearningWorkspaceAccess, PersonalCurriculumService, PublishedLessonSource, TutorService,
    PracticeIntelligence, VoiceIntelligence, VoiceState, VoiceTopics, VoiceSocket,
    LocalMigrationService, DeviceProjectTransfer, PersonalWorkspaceService, GuideService, IntelligenceGateway, ClassroomDatabase, ClassroomService, ClassroomPreparationService, ClassworkService, ClassroomHomeService,
    ClassroomGradebookService, ClassworkStudyService, ClassroomCurriculumService, ClassroomTeachingService, ClassroomLiveSocket,
    CareerDatabase, CareerService, PortfolioService, AccountUpdatesStore, NotificationService, SupportService, OrganizationService, OrganizationHomeService, SeatRequestService, CohortService, OrganizationCurriculumService, OrganizationAnalyticsService, OrganizationNotificationsService, OrganizationExportService, GuardianDatabase, GuardianService, WorkspaceFileStorage, WorkspaceFilesService,
    WorkspaceAppsAuthority, WorkspaceNativeService, WorkspaceCalendarService, WorkspaceTasksService,
    WorkspaceMessagesService, WorkspaceMeetingsService, WorkspaceCollabHub, DocumentCollabSocket,
  ],
})
export class FirebaseProductModule {}
