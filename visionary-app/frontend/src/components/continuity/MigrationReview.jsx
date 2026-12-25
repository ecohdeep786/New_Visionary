import { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createAuthTransport } from '@/api/firebase/authTransport';
import { firebaseAuth } from '@/api/firebase/authAdapter';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import { deviceTransferCopy } from '@/lib/deviceTransferCopy';
import { curriculumDraftLink, earlierClassroomStudyLink, earlierClassroomSubmissionLink, localMigrationClient, mentorHistoryLink, prepareDeviceTransfer,
  reconcileDeviceLessons } from '@/services/localMigrationClient';
import { currentDeviceClassworkReview, currentDeviceClassworkStudyReview, currentDeviceGuideReview, currentDeviceLessonReview, currentDeviceProjectReview,
  currentDevicePlanDeferralReview, currentDevicePreparationReview, currentDeviceSeatReview, currentDeviceStageReview, currentDeviceTeacherReview, exportEarlierDeviceClasswork, exportEarlierDeviceClassworkStudies,
  currentDeviceMentorReview, exportEarlierMentorHistory, removeConfirmedMentorRecords, reviewDeviceMentorHistory,
  currentDeviceCurriculumReview, exportEarlierCurriculumBackup, removeConfirmedCurriculumDrafts, reviewDeviceCurriculumDrafts,
  currentDeviceCareerDirectionReview, exportEarlierCareerDirections, removeConfirmedCareerDirections, reviewDeviceCareerDirections,
  currentDeviceClassroomSubmissions, exportDeviceClassroomSubmissions, removeConfirmedDeviceClassroomSubmissions, reviewDeviceClassroomSubmissions,
  exportDeviceStageBackup, exportEarlierDeviceGuide, exportEarlierDeviceLessons, exportEarlierDeviceProjects, exportEarlierPreparationDrafts, exportEarlierSeatRequests, exportEarlierTeacherReviews,
  removeConfirmedDeviceClasswork, removeConfirmedDeviceClassworkStudies, removeConfirmedDeviceGuide,
  removeConfirmedDeviceLessons, removeConfirmedDeviceProjects, reviewDeviceClasswork, reviewDeviceClassworkStudies,
  removeConfirmedDeviceSeatRequests, removeConfirmedTeacherReviews, reviewDeviceGuide, reviewDeviceLessons, reviewDeviceProjects,
  removeConfirmedDevicePlanDeferrals, removeConfirmedDeviceStages, removeConfirmedPreparationDrafts, reviewDevicePlanDeferrals, reviewDeviceStageRecords,
  reviewDevicePreparationDrafts, reviewDeviceSeatRequests, reviewDeviceTeacherDrafts } from '@/services/localMigrationService';
import { deviceCopyQuarantined, quarantineDeviceCopy, quarantineDeviceGuide, quarantineDeviceLessons,
  quarantineDeviceProjects } from '@/services/legacyStorageGuard';
import { classroomClient, classroomLink, preparationLink } from '@/services/classroomClient';
import { guideClient } from '@/services/guideClient';
import { organizationCopy } from '@/lib/organizationCopy';
import { downloadText } from '@/lib/downloadText';
import { learningResumeClient } from '@/services/learningResumeClient';
import { careerDirectionURL } from '@/services/careerClient';
import { privateProjects } from '@/services/privateProjects';
import ProductAction from '@/components/ui/ProductAction';
import ProductPanel from '@/components/ui/ProductPanel';

const request = createAuthTransport({ basePath: '/api/account/migration/local' });
const currentAccount = () => firebaseAuth.currentProfile()?.id;

export default function MigrationReview({ accountId, accountEmail, role, workspace, locale, onAvailabilityChange }) {
  const workspaceId = workspace.id;
  const t = (key, replacements) => deviceTransferCopy(locale, key, replacements);
  const common = connectedSurfaceCopy(locale);
  const [review, setReview] = useState(null);
  const [notice, setNotice] = useState(null);
  const [done, setDone] = useState(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(null);
  const [retry, setRetry] = useState(false);
  const active = useRef(null);
  const client = localMigrationClient(accountId, workspaceId, currentAccount, request);
  const status = useQuery({
    queryKey: ['account', accountId, 'device-transfer', workspaceId],
    queryFn: ({ signal }) => client.status(signal),
    retry: false, gcTime: 0, staleTime: 0, refetchOnWindowFocus: 'always',
  });
  const projectCapable = status.data?.projectDrafts === true;
  const guideCapable = status.data?.guideConversations === true;
  const classworkCapable = status.data?.classworkDrafts === true;
  const studyCapable = status.data?.classworkStudies === true;
  const submissionCapable = status.data?.classworkSubmissions === true;
  const reviewCapable = status.data?.reviewDrafts === true;
  const seatCapable = status.data?.seatRequests === true;
  const preparationCapable = status.data?.preparationDrafts === true;
  const deferralCapable = status.data?.planDeferrals === true;
  const curriculumCapable = status.data?.curriculumDrafts === true;
  const directionCapable = status.data?.careerDirections === true;
  const mentorSettings = status.data?.mentorSettings;
  const recordsCapable = status.data?.savedProjects === true || guideCapable || classworkCapable || studyCapable || submissionCapable || reviewCapable || seatCapable || preparationCapable ||
    deferralCapable || curriculumCapable || directionCapable || status.data?.stageRecords === true || Boolean(mentorSettings);
  const transfer = status.data?.current;
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (transfer?.status !== 'complete' || currentAccount() !== accountId) return;
    if (transfer.lessons) quarantineDeviceLessons(accountId);
    if (transfer.projects) quarantineDeviceProjects(accountId);
    if (transfer.conversations) quarantineDeviceGuide(accountId);
  }, [accountId, transfer]);

  const hidden = status.error?.status === 404 ||
    (role === 'teacher' && status.isSuccess && !reviewCapable && !preparationCapable && !mentorSettings && !curriculumCapable && !directionCapable) ||
    (role === 'organization' && status.isSuccess && !seatCapable);
  useEffect(() => {
    onAvailabilityChange?.(hidden || status.isPending ? null : workspaceId);
  }, [hidden, status.isPending, onAvailabilityChange, workspaceId]);
  if (hidden) return null;
  const confirmed = copied ?? (transfer?.status === 'complete' ? transfer : null);
  const conversationId = confirmed?.conversationId ?? (copied?.copiedConversations.length === 1 ? copied.copiedConversations[0] : null);
  const openedClasswork = copied?.copiedClasswork.length === 1 ? copied.copiedClasswork[0] : null;

  async function inspect() {
    if (busy || active.current || !status.isSuccess || currentAccount() !== accountId) return;
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setNotice(null);
    setCopied(null);
    setDone(null);
    setRetry(false);
    try {
      const latest = await client.status(controller.signal);
      if (controller.signal.aborted || currentAccount() !== accountId) return;
      const deviceLessons = role === 'teacher' || role === 'organization' ? null : reviewDeviceLessons(accountId, role);
      const studyClassrooms = latest.classworkDrafts
        ? classroomClient({ personId: accountId, workspaceId, role }, () => !controller.signal.aborted, currentAccount)
        : null;
      const source = deviceLessons && await reconcileDeviceLessons(deviceLessons, (sessionId, signal) =>
        learningResumeClient({ accountId, workspaceId, sessionId }, currentAccount).read(signal), controller.signal,
        studyClassrooms ? async (classId, signal) => (await studyClassrooms.detail(classId, null, signal)).classroom : undefined);
      const earlierProjects = latest.projectDrafts ? reviewDeviceProjects(accountId, role, latest.savedProjects) : undefined;
      const projectSource = earlierProjects && latest.savedProjects
        ? await client.reconcileProjects(earlierProjects, controller.signal) : earlierProjects;
      const guideSource = latest.guideConversations ? reviewDeviceGuide(accountId, role) : undefined;
      const classworkSource = latest.classworkDrafts ? reviewDeviceClasswork(accountId, role) : undefined;
      const classworkMatches = classworkSource ? await client.reconcileClasswork(classworkSource, controller.signal) : undefined;
      const studySource = latest.classworkStudies ? await reviewDeviceClassworkStudies(accountId, role) : undefined;
      const submissionSource = latest.classworkSubmissions ? reviewDeviceClassroomSubmissions(accountId, role) : undefined;
      const submissionMatches = submissionSource ? await client.reconcileClassroomSubmissions(submissionSource, controller.signal) : undefined;
      const teacherSource = latest.reviewDrafts ? reviewDeviceTeacherDrafts(accountId) : undefined;
      const teacherMatches = teacherSource ? await client.reconcileTeacherReviews(teacherSource, controller.signal) : undefined;
      const seatSource = latest.seatRequests ? reviewDeviceSeatRequests(accountId, accountEmail) : undefined;
      const seatMatches = seatSource ? await client.reconcileSeatRequests(seatSource, controller.signal) : undefined;
      const preparationSource = latest.preparationDrafts ? reviewDevicePreparationDrafts(accountId) : undefined;
      const deferralSource = latest.planDeferrals && latest.currentPlanDay
        ? reviewDevicePlanDeferrals(accountId, role, latest.currentPlanDay) : undefined;
      const earlierStages = latest.stageRecords ? reviewDeviceStageRecords(accountId, role) : undefined;
      const stageSource = earlierStages
        ? await client.reconcileStageClassrooms(earlierStages, role === 'student' && latest.classworkDrafts, controller.signal) : undefined;
      const earlierMentor = latest.mentorSettings
        ? reviewDeviceMentorHistory(accountId, role, latest.mentorSettings.memoryClearedAt) : undefined;
      const mentorSource = earlierMentor
        ? await client.reconcileMentorClassrooms(earlierMentor, latest.mentorClassroomEvidence, controller.signal) : undefined;
      const curriculumSource = latest.curriculumDrafts ? reviewDeviceCurriculumDrafts(accountId, role) : undefined;
      const directionSource = latest.careerDirections ? reviewDeviceCareerDirections(accountId, role) : undefined;
      const plan = await prepareDeviceTransfer(source, accountId, workspaceId, role, projectSource, guideSource,
        classworkMatches, studySource, teacherMatches, seatMatches, preparationSource, deferralSource, stageSource,
        latest.mentorSettings?.restoreEnabled ? mentorSource : undefined, curriculumSource, directionSource, submissionMatches);
      if (!controller.signal.aborted && currentAccount() === accountId) {
        const kinds = role === 'teacher' ? ['reviewDrafts', 'preparationDrafts', 'mentorRecords', 'curriculumDrafts', 'careerDirections']
          : role === 'organization' ? ['seatRequests']
            : ['learningUnits', 'projectDrafts', 'guideConversations', 'classworkDrafts', 'classworkStudies', 'classworkSubmissions',
              'planDeferrals', 'stageRecords', 'mentorRecords', 'curriculumDrafts', 'careerDirections'];
        const sourceWorkspaceId = source?.sourceWorkspaceId ?? teacherSource?.sourceWorkspaceId ?? preparationSource?.sourceWorkspaceId ??
          seatSource?.sourceWorkspaceId ?? mentorSource?.sourceWorkspaceId ?? curriculumSource?.sourceWorkspaceId ?? directionSource?.sourceWorkspaceId;
        const closedCopies = sourceWorkspaceId && kinds.some(kind => deviceCopyQuarantined(sourceWorkspaceId, kind));
        setReview({ source, projectSource, guideSource, classworkSource, classworkMatches, studySource, submissionSource, submissionMatches,
          teacherSource, teacherMatches,
          seatSource, seatMatches, preparationSource, deferralSource, stageSource, mentorSource, curriculumSource, directionSource,
          mentorRestoreEnabled: latest.mentorSettings?.restoreEnabled, plan, closedCopies });
      }
    } catch {
      if (!controller.signal.aborted) {
        setReview(null);
        setNotice('These device records could not be reviewed. They are still on this device.');
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function downloadStageBackup() {
    if (!review?.stageSource || busy || currentAccount() !== accountId) return;
    try {
      const archive = exportDeviceStageBackup(review.stageSource);
      downloadText('visionary-earlier-learning-stage.json', JSON.stringify(archive, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadCurriculumBackup() {
    if (!review?.curriculumSource || busy || currentAccount() !== accountId) return;
    try {
      const backup = exportEarlierCurriculumBackup(review.curriculumSource);
      downloadText('visionary-earlier-curriculum.json', JSON.stringify(backup, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function clearReviewedCurriculumCache() {
    const source = review?.curriculumSource;
    if (!source?.caches.length || busy || active.current || currentAccount() !== accountId) return;
    if (removeConfirmedCurriculumDrafts(source, [])) {
      setReview(null);
      setNotice('Reviewed curriculum cache removed.');
      return;
    }
    setNotice('The device copy changed. Review it again before removing cached outlines.');
  }

  function downloadMentorBackup() {
    if (!review?.mentorSource || busy || currentAccount() !== accountId) return;
    try {
      const backup = exportEarlierMentorHistory(review.mentorSource);
      downloadText('visionary-earlier-guide-history.json', JSON.stringify(backup, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadGuideDetails() {
    if (!review?.guideSource?.archived || busy || currentAccount() !== accountId) return;
    try {
      const archive = exportEarlierDeviceGuide(review.guideSource);
      downloadText('visionary-earlier-ask-conversations.json', JSON.stringify(archive, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadProjectBackup() {
    if (!review?.projectSource || busy || currentAccount() !== accountId) return;
    try {
      const archive = exportEarlierDeviceProjects(review.projectSource);
      downloadText('visionary-earlier-build-projects.json', JSON.stringify(archive, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadLessonBackup() {
    if (!review?.source || busy || currentAccount() !== accountId) return;
    try {
      const archive = exportEarlierDeviceLessons(review.source);
      downloadText('visionary-earlier-lessons.json', JSON.stringify(archive, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadClassworkBackup() {
    if (!review?.classworkSource?.classworkBytes || busy || currentAccount() !== accountId) return;
    try {
      downloadText('visionary-classwork-drafts-backup.txt', exportEarlierDeviceClasswork(review.classworkSource));
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadStudyBackup() {
    if (!review?.studySource?.studyBytes || busy || currentAccount() !== accountId) return;
    try {
      downloadText('visionary-earlier-private-study-backup.txt', exportEarlierDeviceClassworkStudies(review.studySource));
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadReviewBackup() {
    if (!review?.teacherSource?.copies.size || busy || currentAccount() !== accountId) return;
    try {
      const backup = exportEarlierTeacherReviews(review.teacherSource);
      downloadText('visionary-teacher-review-drafts.json', JSON.stringify(backup, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadSeatBackup() {
    if (!review?.seatSource?.archive.length || busy || currentAccount() !== accountId) return;
    try {
      const backup = exportEarlierSeatRequests(review.seatSource);
      downloadText('visionary-earlier-seat-requests.json', JSON.stringify(backup, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadPreparationBackup() {
    if (!hasPreparationBackup || busy || currentAccount() !== accountId) return;
    try {
      const backup = exportEarlierPreparationDrafts(review.preparationSource);
      downloadText('visionary-earlier-lesson-preparation.json', JSON.stringify(backup, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadDirectionBackup() {
    if (!review?.directionSource || busy || currentAccount() !== accountId) return;
    try {
      const backup = exportEarlierCareerDirections(review.directionSource);
      downloadText('visionary-earlier-goal-drafts.json', JSON.stringify(backup, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  function downloadSubmissionBackup() {
    if (!review?.submissionSource || busy || currentAccount() !== accountId) return;
    try {
      const backup = exportDeviceClassroomSubmissions(review.submissionSource);
      downloadText('visionary-earlier-classroom-submissions.json', JSON.stringify(backup, null, 2), 'application/json');
    } catch {
      setNotice('Review this device again before downloading.');
    }
  }

  async function move() {
    if (!review?.plan || busy || active.current || currentAccount() !== accountId) return;
    const { plan, source, projectSource, guideSource, classworkSource, studySource, submissionSource, teacherSource, seatSource,
      preparationSource, deferralSource, stageSource, mentorSource, curriculumSource, directionSource } = review;
    if (plan.lessons.length && !currentDeviceLessonReview(source) ||
        plan.projects.length && !currentDeviceProjectReview(projectSource) ||
        plan.conversations.length && !currentDeviceGuideReview(guideSource) ||
        plan.classwork.length && !currentDeviceClassworkReview(classworkSource) ||
        plan.studies.length && !currentDeviceClassworkStudyReview(studySource) ||
        plan.submissions.length && !currentDeviceClassroomSubmissions(submissionSource) ||
        plan.reviews.length && !currentDeviceTeacherReview(teacherSource) ||
        plan.seats.length && !currentDeviceSeatReview(seatSource) ||
        plan.preparations.length && !currentDevicePreparationReview(preparationSource) ||
        plan.deferrals.length && !currentDevicePlanDeferralReview(deferralSource) ||
        plan.stages.length && !currentDeviceStageReview(stageSource) ||
        plan.mentor.length && !currentDeviceMentorReview(mentorSource) ||
        plan.curriculum.length && !currentDeviceCurriculumReview(curriculumSource) ||
        plan.directions.length && !currentDeviceCareerDirectionReview(directionSource)) {
      setReview(null);
      setNotice('The drafts on this device changed. Review them again before moving.');
      return;
    }
    const controller = new AbortController();
    active.current = controller;
    setBusy(true);
    setDone(0);
    setNotice(null);
    try {
      const projects = privateProjects({ personId: accountId, workspaceId }, currentAccount,
        () => !controller.signal.aborted, undefined, { private_project_continuity: plan.projects.length > 0 });
      const guide = guideClient(accountId, workspaceId, currentAccount);
      const classwork = classroomClient({ personId: accountId, workspaceId, role },
        () => !controller.signal.aborted, currentAccount);
      const receipt = await client.move(plan, {
        classwork: (id, signal) => classwork.submission(id, signal),
        preparation: (id, signal) => classwork.preparation(id, signal),
        guide: (id, signal, before) => guide.detail(id, signal, before),
        lesson: (sessionId, signal) => learningResumeClient({ accountId, workspaceId, sessionId }, currentAccount).read(signal),
        project: async (id, signal, through) => {
          const [record, position] = await Promise.all([projects.current(id), projects.position.read(id, undefined, signal)]);
          const versions = [];
          let after = 0;
          while (through && after < through) {
            signal?.throwIfAborted();
            const page = await projects.history(id, after, signal);
            versions.push(...page.items);
            if (page.items.at(-1)?.revisionNo >= through || !page.next || page.next <= after) break;
            after = page.next;
          }
          return { baseRevision: record.project.currentRevision, base: record.head?.payload ?? null,
            draft: position?.draft ?? null, versions };
        },
      }, setDone, controller.signal);
      if (controller.signal.aborted || currentAccount() !== accountId) return;
      if (receipt.lessons) quarantineDeviceLessons(accountId);
      if (receipt.projects) quarantineDeviceProjects(accountId);
      if (receipt.conversations) quarantineDeviceGuide(accountId);
      const classworkRemoved = !receipt.classwork || removeConfirmedDeviceClasswork(classworkSource, plan.classwork.map(draft => draft.id));
      const studiesRemoved = !receipt.studies || removeConfirmedDeviceClassworkStudies(studySource, plan.studies.map(study => study.id));
      const submissionsRemoved = !receipt.submissions || removeConfirmedDeviceClassroomSubmissions(submissionSource, plan.submissions.map(row => row.id));
      const reviewsRemoved = !receipt.reviews || removeConfirmedTeacherReviews(teacherSource, plan.reviews.map(draft => draft.id));
      const seatsRemoved = !receipt.seats || removeConfirmedDeviceSeatRequests(seatSource, plan.seats.map(request => request.id));
      const deferralsRemoved = !receipt.deferrals || removeConfirmedDevicePlanDeferrals(deferralSource, plan.deferrals.map(row => row.id));
      const stagesRemoved = !receipt.stages || removeConfirmedDeviceStages(stageSource, plan.stages.map(row => row.id));
      const mentorRemoved = !receipt.mentor || removeConfirmedMentorRecords(mentorSource, plan.mentor.map(row => row.id));
      const curriculumRemoved = !receipt.curriculum ||
        removeConfirmedCurriculumDrafts(curriculumSource, plan.curriculum.map(row => row.id));
      const lessonsRemoved = !receipt.lessons || removeConfirmedDeviceLessons(source, plan.lessons.map(lesson => lesson.id));
      const guideCleanup = receipt.conversations ? { source: guideSource, ids: plan.conversations.map(row => row.id) } : undefined;
      const projectsRemoved = !receipt.projects ||
        removeConfirmedDeviceProjects(projectSource, plan.projects.map(row => row.id), guideCleanup);
      const conversationsRemoved = !guideCleanup || (receipt.projects
        ? projectsRemoved : removeConfirmedDeviceGuide(guideCleanup.source, guideCleanup.ids));
      const preparationsRemoved = !receipt.preparations || removeConfirmedPreparationDrafts(preparationSource, plan.preparations.map(draft => draft.id));
      const directionsRemoved = !receipt.directions || removeConfirmedCareerDirections(directionSource, plan.directions.map(draft => draft.id));
      if (!lessonsRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'learningUnits');
      if (!projectsRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'projectDrafts');
      if (!conversationsRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'guideConversations');
      if (!classworkRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'classworkDrafts');
      if (!studiesRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'classworkStudies');
      if (!submissionsRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'classworkSubmissions');
      if (!reviewsRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'reviewDrafts');
      if (!seatsRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'seatRequests');
      if (!preparationsRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'preparationDrafts');
      if (!deferralsRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'planDeferrals');
      if (!stagesRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'stageRecords');
      if (!mentorRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'mentorRecords');
      if (!curriculumRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'curriculumDrafts');
      if (!directionsRemoved) quarantineDeviceCopy(plan.target.sourceWorkspaceId, 'careerDirections');
      setCopied(receipt);
      setReview(null);
      setRetry(false);
      if (!lessonsRemoved || !projectsRemoved || !conversationsRemoved || !classworkRemoved || !studiesRemoved || !submissionsRemoved ||
          !reviewsRemoved || !seatsRemoved || !preparationsRemoved || !deferralsRemoved || !stagesRemoved || !mentorRemoved || !curriculumRemoved || !directionsRemoved) {
        setNotice('The confirmed drafts are saved to your account. Their earlier copies are quarantined in this tab.');
      }
      void status.refetch();
    } catch (error) {
      if (!controller.signal.aborted && currentAccount() === accountId) {
        const conflict = error?.status === 409;
        if (conflict) setReview(null);
        setRetry(!conflict);
        setNotice(error?.code === 'classroom_transfer_scope_changed'
          ? 'The classroom match changed. Your device copy is still here.'
          : conflict ? 'The server found a different transfer for this draft. Your device copy is still here.'
            : 'The transfer was interrupted. Retry to continue. Your device copy is still here.');
      }
    } finally {
      active.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function keep() {
    active.current?.abort();
    setBusy(false);
    setReview(null);
    setDone(null);
    setNotice(null);
  }

  const plan = review?.plan;
  const completedLessons = plan?.lessons.some(lesson => lesson.stage === 'completed');
  const hasLessonBackup = review?.source?.learningBytes && (completedLessons || review.source.blocked ||
    review.source.backupCount || plan?.lessons.some(lesson => lesson.connected || lesson.classroom));
  const projectCopies = plan?.projects ?? [];
  const hasProjectBackup = Boolean(review?.projectSource &&
    (review.projectSource.artifacts.length || Object.keys(review.projectSource.editors).length));
  const guideCopies = plan?.conversations ?? [];
  const classworkCopies = plan?.classwork ?? [];
  const classworkBlocked = review?.classworkMatches?.blocked ?? 0;
  const studyCopies = plan?.studies ?? [];
  const studyBlocked = review?.studySource?.blocked ?? 0;
  const submissionCopies = plan?.submissions ?? [];
  const submissionBlocked = review?.submissionMatches?.blocked ?? 0;
  const submissionBackup = submissionBlocked > 0 || Boolean(review?.submissionSource?.rows.some(row => row.retain));
  const reviewCopies = plan?.reviews ?? [];
  const reviewBlocked = review?.teacherMatches?.blocked ?? 0;
  const seatCopies = plan?.seats ?? [];
  const seatBlocked = review?.seatMatches?.blocked ?? 0;
  const preparationCopies = plan?.preparations ?? [];
  const preparationBlocked = review?.preparationSource?.blocked ?? 0;
  const hasPreparationBackup = Boolean(review?.preparationSource?.archive.size || review?.preparationSource?.savedCopies.length);
  const deferralCount = plan?.deferrals.length ?? 0;
  const deferralBlocked = review?.deferralSource?.blocked ?? 0;
  const stageCount = plan?.stages.length ?? 0;
  const stageBlocked = review?.stageSource?.blocked ?? 0;
  const promotionClassNames = [...new Set(plan?.stages.flatMap(row => row.kind === 'transition' && row.promotion
    ? [review.stageSource.classrooms.get(row.id)] : []) ?? [])];
  const mentorCount = plan?.mentor.length ?? 0;
  const mentorClassNames = [...new Set(plan?.mentor.flatMap(row => row.kind === 'evidence' && row.classId
    ? [review.mentorSource.classrooms.get(row.classId)] : []) ?? [])];
  const mentorRetained = review?.mentorSource?.retained ?? 0;
  const curriculumCount = plan?.curriculum.length ?? 0;
  const curriculumBlocked = review?.curriculumSource?.blocked ?? 0;
  const curriculumCache = review?.curriculumSource?.caches.length ?? 0;
  const directions = plan?.directions ?? [];
  const directionsBlocked = review?.directionSource?.blocked ?? 0;
  const directionPath = role === 'teacher' ? '/dashboard/growth' : '/dashboard/career';
  const mentorPermissionNeeded = Boolean(review?.mentorSource?.rows.length && !review.mentorRestoreEnabled);
  const includesRecords = guideCopies.length > 0 || classworkCopies.length > 0 || studyCopies.length > 0 || submissionCopies.length > 0 ||
    reviewCopies.length > 0 || seatCopies.length > 0 || preparationCopies.length > 0 ||
    deferralCount > 0 || stageCount > 0 || mentorCount > 0 || curriculumCount > 0 || directions.length > 0 ||
    projectCopies.some(project => project.history !== undefined) || completedLessons;
  const recordLabel = includesRecords ? 'Move reviewed records' : projectCopies.length ? 'Move reviewed drafts' : 'Move reviewed lessons';
  const transferTotal = (plan?.lessons.length ?? 0) + projectCopies.length + guideCopies.length + classworkCopies.length +
    studyCopies.length + submissionCopies.length + reviewCopies.length + seatCopies.length + preparationCopies.length +
    deferralCount + stageCount + mentorCount + curriculumCount + directions.length;
  return <ProductPanel id="settings-device-transfer" tabIndex={-1} aria-labelledby="device-transfer-title">
    <h2 id="device-transfer-title" className="text-lg font-medium">{t(role === 'organization' ? 'Move earlier seat requests' : role === 'teacher' ? (preparationCapable ? 'Move earlier teaching drafts' : reviewCapable ? 'Move earlier review drafts' : 'Move earlier goal drafts') : recordsCapable ? 'Move saved work from this device'
      : projectCapable ? 'Move drafts from this device' : 'Move lessons from this device')}</h2>
    <p className="mt-2 v-muted">{t(role === 'organization'
      ? 'Move earlier seat requests into this organization’s request history. You can reuse a pending copy in a new draft.'
      : role === 'teacher' && preparationCapable
      ? 'Restore lesson drafts in Prepare and move review drafts that match current submissions in your classes.'
      : role === 'teacher' && reviewCapable
      ? 'Move drafts that match a current submission in your classes. The saved review stays private until you release it.'
      : role === 'teacher'
      ? 'Restore earlier teaching goals as private drafts in Growth.'
      : studyCapable
      ? 'Classwork drafts must match a published assignment. Saved questions and rehearsal results open under Earlier private study.'
      : classworkCapable
      ? 'Review older work before moving it to your account. Classwork drafts must match a published assignment in your classes.'
      : guideCapable && projectCapable
      ? 'Review older lessons, Build projects and Ask conversations before moving them to your personal workspace.'
      : guideCapable ? 'Review older lessons and Ask conversations before moving them to your personal workspace.'
      : projectCapable ? 'Review older lessons and Build projects before moving them to your personal workspace.'
      : 'Review older lessons saved on this device before moving them to your account.')}</p>
    {status.isPending && <p className="mt-3 v-muted" role="status">{t('Checking device transfer…')}</p>}
    {status.isError && <div className="mt-3">
      <p className="v-muted" role="alert">{t(status.error?.code === 'seat_transfer_ambiguous'
        ? 'Earlier requests need a single approved organization. Your device copies were kept.' : 'Device transfer could not be checked. Try again.')}</p>
      <ProductAction className="mt-3" busy={status.isFetching} onClick={() => status.refetch()}>{common('Try again')}</ProductAction>
    </div>}
    {status.isSuccess && !review && <>
      {mentorSettings && <ProductAction className="mt-3" to={mentorHistoryLink()}>{t('Earlier Ask history')}</ProductAction>}
      {confirmed?.directions > 0 && <p className="mt-3" role="status">
        {t(confirmed.directions === 1 ? 'Saved one earlier goal draft to your account.' : 'Saved {count} earlier goal drafts to your account.',
          { count: confirmed.directions })}
      </p>}
      {confirmed?.mentor > 0 && <p className="mt-3" role="status">
        {t(confirmed.mentor === 1 ? 'Saved one earlier Ask record to your account.'
          : 'Saved {count} earlier Ask records to your account.', { count: confirmed.mentor })}
      </p>}
      {confirmed?.curriculum > 0 && <p className="mt-3" role="status">
        {t(confirmed.curriculum === 1 ? 'Saved one earlier curriculum draft to your account.'
          : 'Saved {count} earlier curriculum drafts to your account.', { count: confirmed.curriculum })}
      </p>}
      {!copied && transfer?.status === 'in_progress' && <p className="mt-3 v-muted">{t('A transfer was started. Review this device to continue.')}</p>}
      {confirmed?.lessons > 0 && <p className="mt-3" role="status">{t(confirmed.lessons === 1
        ? 'Moved one lesson to your account.' : 'Moved {count} lessons to your account.', { count: confirmed.lessons })}</p>}
      {confirmed?.projects > 0 && <p className="mt-3" role="status">{t(confirmed.projects === 1
        ? 'Moved one Build project to your account.' : 'Moved {count} Build projects to your account.', { count: confirmed.projects })}</p>}
      {confirmed?.conversations > 0 && <p className="mt-3" role="status">{t(confirmed.conversations === 1
        ? 'Moved one Ask conversation to your account.' : 'Moved {count} Ask conversations to your account.', { count: confirmed.conversations })}</p>}
      {confirmed?.classwork > 0 && <p className="mt-3" role="status">{t(confirmed.classwork === 1
        ? 'Moved one classwork draft to your account.' : 'Moved {count} classwork drafts to your account.', { count: confirmed.classwork })}</p>}
      {confirmed?.submissions > 0 && <p className="mt-3" role="status">{t(confirmed.submissions === 1
        ? 'Saved one earlier classroom submission to your account.' : 'Saved {count} earlier classroom submissions to your account.',
        { count: confirmed.submissions })}</p>}
      {confirmed?.studies > 0 && <p className="mt-3" role="status">{t(confirmed.studies === 1
        ? 'Saved one earlier study to your account.' : 'Saved {count} earlier studies to your account.', { count: confirmed.studies })}</p>}
      {confirmed?.reviews > 0 && <p className="mt-3" role="status">{t(confirmed.reviews === 1
        ? 'Moved one teacher review draft to your account.' : 'Moved {count} teacher review drafts to your account.', { count: confirmed.reviews })}</p>}
      {confirmed?.preparations > 0 && <p className="mt-3" role="status">{t(confirmed.preparations === 1
        ? 'Moved one preparation draft to your account.' : 'Moved {count} preparation drafts to your account.', { count: confirmed.preparations })}</p>}
      {confirmed?.deferrals > 0 && <p className="mt-3" role="status">{t('Saved plan deferrals to your account.', { count: confirmed.deferrals })}</p>}
      {confirmed?.stages > 0 && <p className="mt-3" role="status">{t(confirmed.stages === 1
        ? 'Saved one learning-stage record to your account.' : 'Saved {count} learning-stage records to your account.', { count: confirmed.stages })}</p>}
      {confirmed?.seats > 0 && <p className="mt-3" role="status">{t(confirmed.seats === 1
        ? 'Moved one earlier seat request to your organization.' : 'Moved {count} earlier seat requests to your organization.', { count: confirmed.seats })}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        <ProductAction busy={busy} onClick={inspect}>{t(recordsCapable ? 'Review device records'
          : projectCapable ? 'Review device drafts' : 'Review device lessons')}</ProductAction>
        {directionCapable && confirmed?.directions > 0 && <ProductAction to={careerDirectionURL(directionPath,
          copied?.copiedCareerDirections.length === 1 ? copied.copiedCareerDirections[0] : undefined)}>{t('Open earlier goal drafts')}</ProductAction>}
        {confirmed?.lessons > 0 && <ProductAction to="/dashboard/learn?view=history">{t('Saved learning')}</ProductAction>}
        {confirmed?.projects > 0 && <ProductAction to={copied?.copiedProjects.length === 1
          ? '/dashboard/build?artifact=' + encodeURIComponent(copied.copiedProjects[0]) : '/dashboard/build'}>
          {t(copied?.copiedProjects.length === 1 ? 'Open the copied project' : 'Open Build')}
        </ProductAction>}
        {confirmed?.conversations > 0 && <ProductAction to={conversationId
          ? '/dashboard/ask?conversation=' + encodeURIComponent(conversationId) : '/dashboard/ask'}>
          {t(conversationId ? 'Open the copied conversation' : 'Open Ask')}
        </ProductAction>}
        {seatCapable && confirmed?.seats > 0 && <ProductAction to="/dashboard/subscription?section=seats#plan-seat-history">
          {t('Open seat request history')}
        </ProductAction>}
        {classworkCapable && confirmed?.classwork > 0 && <ProductAction to={openedClasswork
          ? classroomLink(openedClasswork.classId, { assignment: openedClasswork.assignmentId, submission: openedClasswork.submissionId })
          : '/dashboard/classes'}>
          {t(openedClasswork ? 'Open the copied classwork draft' : 'Open Classroom')}
        </ProductAction>}
        {confirmed?.stages > 0 && <ProductAction to="/dashboard/profile?view=learning-stage">{t('Open learning-stage records')}</ProductAction>}
        {confirmed?.curriculum > 0 && <ProductAction to={curriculumDraftLink(copied?.copiedCurriculumDrafts.length === 1
          ? { draft: copied.copiedCurriculumDrafts[0] } : {})}>{t('Open earlier curriculum drafts')}</ProductAction>}
        {preparationCapable && confirmed?.preparations > 0 && <ProductAction to={preparationLink(confirmed.preparationId)}>
          {t(confirmed.preparationId ? 'Open the saved preparation draft' : 'Open Prepare')}
        </ProductAction>}
        {reviewCapable && confirmed?.reviews > 0 && <ProductAction to={confirmed.review
          ? classroomLink(confirmed.review.classId, { tab: 'review', assignment: confirmed.review.assignmentId, submission: confirmed.review.submissionId, step: 'review' })
          : '/dashboard/classes'}>
          {t(confirmed.review ? 'Open the saved review draft' : 'Open Classroom')}
        </ProductAction>}
        {submissionCapable && confirmed?.submissions > 0 && <ProductAction to={earlierClassroomSubmissionLink({
          record: copied?.copiedClassroomSubmissions.length === 1 ? copied.copiedClassroomSubmissions[0] : undefined,
        })}>{t('Open earlier submissions')}</ProductAction>}
        {studyCapable && confirmed?.studies > 0 && <ProductAction to={earlierClassroomStudyLink({ study: confirmed.studyId })}>
          {t('Open earlier private study')}
        </ProductAction>}
      </div>
    </>}
    {review && <div className="mt-4">
      {plan ? <>
        <p>{t(includesRecords ? 'These records will be saved to {workspace}.' : 'These drafts will be saved to {workspace}.', { workspace: workspace.name })}</p>
        <p className="mt-2 v-muted">{t(includesRecords
          ? 'Your account confirms the transfer before the reviewed device copies are cleared.'
          : 'The moved drafts are removed from this device after your account confirms the transfer.')}</p>
        {plan.lessons.length > 0 && <ol aria-label={t(completedLessons ? 'Earlier lessons' : 'Lesson drafts')} className="mt-2 list-decimal space-y-1 pl-6">
          {plan.lessons.map(lesson => <li key={lesson.id} className="break-words">
            <span lang={lesson.locale}>{lesson.title}</span>
            {lesson.stage === 'completed' && <p className="text-sm v-muted">{t('Earlier completed lesson')}</p>}
            {lesson.classroom && <p className="text-sm v-muted">{review.source.classrooms.get(lesson.classroom.id)}</p>}
          </li>)}
        </ol>}
        {directions.length > 0 && <ul aria-label={t('Earlier goal drafts')} className="mt-3 space-y-2">
          {directions.map(direction => <li key={direction.id} className="break-words">
            {direction.draft.title.trim() || direction.base?.title || t('Untitled goal draft')}
          </li>)}
        </ul>}
        {projectCopies.length > 0 && <ul aria-label={t('Build projects')} className="mt-3 space-y-2">
          {projectCopies.map(project => <li key={project.id} className="grid gap-1 break-words rounded-xl border border-[var(--v-border)] p-3">
            <p className="font-medium">{project.draft.title.trim() || project.originalTitle}</p>
            <p className="text-sm v-muted">{new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(project.savedAt))}</p>
            <p className="text-sm v-muted">{t(project.base ? 'Includes the original saved version.' : 'This draft has no recorded original version.')}</p>
            {project.history?.length > 0 && <p className="text-sm v-muted">{t(project.history.length === 1
              ? 'Includes one earlier saved text version.' : 'Includes {count} earlier saved text versions.',
            { count: project.history.length })}</p>}
            {review.projectSource.retained.includes(project.id) && <p className="text-sm v-muted">{t('Earlier project details stay on this device.')}</p>}
          </li>)}
        </ul>}
        {guideCopies.length > 0 && <ul aria-label={t('Ask conversations')} className="mt-3 space-y-2">
          {guideCopies.map(conversation => <li key={conversation.id} className="grid gap-1 break-words rounded-xl border border-[var(--v-border)] p-3">
            <p className="font-medium">{conversation.title}</p>
            <p className="text-sm v-muted">{t(conversation.turns.length === 1 ? 'One saved message' : '{count} saved messages',
              { count: conversation.turns.length })}{conversation.draft && ' · ' + t('Unsent question saved')}</p>
            {review.guideSource.retained.includes(conversation.id) && <p className="text-sm v-muted">{t('Earlier conversation details are kept on this device.')}</p>}
          </li>)}
        </ul>}
        {classworkCopies.length > 0 && <ul aria-label={t('Classwork drafts')} className="mt-3 space-y-2">
          {classworkCopies.map(draft => <li key={draft.id} className="grid gap-1 break-words rounded-xl border border-[var(--v-border)] p-3">
            <p className="font-medium">{review.classworkMatches.matches.get(draft.id).title}</p>
            <p className="text-sm v-muted">{t('Assignment version {version}', { version: draft.assignmentVersion })}</p>
            {draft.responses?.length > 0 && <p className="text-sm v-muted">
              {t(draft.responses.length === 1 ? 'One written answer' : '{count} written answers', { count: draft.responses.length })}
            </p>}
          </li>)}
        </ul>}
        {submissionCopies.length > 0 && <ul aria-label={t('Earlier classroom submissions')} className="mt-3 space-y-2">
          {submissionCopies.map(row => <li key={row.id} className="break-words">
            <p className="font-medium">{review.submissionMatches.matches.get(row.id)}</p>
            <p className="text-sm v-muted">{t('Published assignment version {version}', { version: row.assignmentVersion })}</p>
          </li>)}
        </ul>}
        {studyCopies.length > 0 && <ul aria-label={t('Earlier private study')} className="mt-3 space-y-2">
          {studyCopies.map(study => <li key={study.id} className="grid gap-1 break-words rounded-xl border border-[var(--v-border)] p-3">
            <p className="font-medium">{study.title}</p>
            <p className="text-sm v-muted">{t(study.attempts.length === 1 ? 'One rehearsal attempt' : '{count} rehearsal attempts',
              { count: study.attempts.length })}{study.question && ' · ' + t('Unsent question saved')}</p>
          </li>)}
        </ul>}
        {reviewCopies.length > 0 && <ul aria-label={t('Teacher review drafts')} className="mt-3 space-y-2">
          {reviewCopies.map(draft => <li key={draft.id} className="grid gap-1 break-words rounded-xl border border-[var(--v-border)] p-3">
            <p className="font-medium">{review.teacherMatches.titles.get(draft.id)}</p>
            <p className="text-sm v-muted">{t('Submission attempt {attempt}', { attempt: draft.submissionRevision })}</p>
            {draft.points !== null && <p className="text-sm v-muted">{t('{points} draft points', { points: draft.points })}</p>}
          </li>)}
        </ul>}
        {preparationCopies.length > 0 && <ul aria-label={t('Preparation drafts')} className="mt-3 space-y-2">
          {preparationCopies.map(draft => <li key={draft.id} className="break-words">{draft.title}</li>)}
        </ul>}
        {seatCopies.length > 0 && <ul aria-label={t('Earlier seat requests')} className="mt-3 space-y-2">
          {seatCopies.map(request => <li key={request.id} className="grid gap-1 break-words rounded-xl border border-[var(--v-border)] p-3">
            <p className="font-medium">{organizationCopy(locale, '{count} requested seats', { count: request.seats })}</p>
            <p className="text-sm v-muted whitespace-pre-wrap">{request.purpose}</p>
          </li>)}
        </ul>}
        {plan.remainingSeats > 0 && <p className="mt-3 v-muted">{t('More seat requests can be reviewed in the next transfer.')}</p>}
        {deferralCount > 0 && <p className="mt-3">{t('Reviewed plan deferrals: {count}', { count: deferralCount })}</p>}
        {stageCount > 0 && <p className="mt-3">{t('Reviewed learning-stage records: {count}', { count: stageCount })}</p>}
        {promotionClassNames.length > 0 && <p className="mt-2 v-muted">
          {t('Earlier classroom promotions')}{' · '}{promotionClassNames.join(', ')}
        </p>}
        {mentorCount > 0 && <p className="mt-3">{t('Reviewed earlier Ask records: {count}', { count: mentorCount })}</p>}
        {curriculumCount > 0 && <div className="mt-3">
          <p>{t('Reviewed curriculum drafts: {count}', { count: curriculumCount })}</p>
          <ul className="grid gap-2 mt-2">
            {plan.curriculum.map(row => <li key={row.id} className="break-words">{row.labels.chapter} · {row.selection.subject}</li>)}
          </ul>
        </div>}
        {plan.remainingCurriculumDrafts > 0 && <p className="mt-3 v-muted">{t('More curriculum drafts can be reviewed in the next transfer.')}</p>}
        {mentorClassNames.length > 0 && <p className="mt-2 v-muted">
          {t('Earlier classroom evidence')}{' · '}{mentorClassNames.join(', ')}
        </p>}
        {plan.remainingMentorRecords > 0 && <p className="mt-3 v-muted">{t('More Ask records can be reviewed in the next transfer.')}</p>}
        {plan.remainingStages > 0 && <p className="mt-3 v-muted">{t('More learning-stage records can be reviewed in the next transfer.')}</p>}
        {plan.remainingDeferrals > 0 && <p className="mt-3 v-muted">{t('More plan deferrals can be reviewed in the next transfer.')}</p>}
        {plan.remainingDirections > 0 && <p className="mt-3 v-muted">{t('More goal drafts can be reviewed in the next transfer.')}</p>}
        {plan.remainingPreparations > 0 && <p className="mt-3 v-muted">{t('More preparation drafts can be reviewed in the next transfer.')}</p>}
        {plan.remainingReviews > 0 && <p className="mt-3 v-muted">{t('More teacher drafts can be reviewed in the next transfer.')}</p>}
        {plan.remainingLessons > 0 && <p className="mt-3 v-muted">{t(plan.remainingLessons === 1
          ? 'One more lesson can be reviewed in the next transfer.'
          : '{count} more lessons can be reviewed in the next transfer.', { count: plan.remainingLessons })}</p>}
        {plan.remainingProjects > 0 && <p className="mt-3 v-muted">{t('{count} more Build projects can be reviewed in the next transfer.', { count: plan.remainingProjects })}</p>}
        {plan.remainingConversations > 0 && <p className="mt-3 v-muted">{t('More Ask conversations can be reviewed in the next transfer.')}</p>}
        {plan.remainingClasswork > 0 && <p className="mt-3 v-muted">{t('More classwork drafts can be reviewed in the next transfer.')}</p>}
        {plan.remainingSubmissions > 0 && <p className="mt-3 v-muted">{t('More earlier submissions can be reviewed in the next transfer.')}</p>}
        {plan.remainingStudies > 0 && <p className="mt-3 v-muted">{t('More studies can be reviewed in the next transfer.')}</p>}
      </> : !review.source?.blocked && !review.projectSource?.blocked && !review.guideSource?.blocked && !classworkBlocked && !studyBlocked && !submissionBackup &&
        !reviewBlocked && !seatBlocked && !preparationBlocked && !deferralBlocked && !stageBlocked && !mentorRetained &&
        !mentorPermissionNeeded && !curriculumBlocked && !curriculumCache && !directionsBlocked &&
        <p role="status">{t(review.closedCopies ? 'Earlier copies from a completed transfer are quarantined in this tab.'
          : recordsCapable ? 'There are no older records to move for this account on this device.'
          : projectCapable ? 'There are no older drafts to move for this account on this device.'
          : 'There are no older lessons to move for this account on this device.')}</p>}
      {review.source?.blocked > 0 && <p className="mt-3 v-muted">{t(review.source.blocked === 1
        ? 'One lesson needs a separate review and will stay on this device.'
        : '{count} lessons need a separate review and will stay on this device.', { count: review.source.blocked })}</p>}
      {review.projectSource?.blocked > 0 && <p className="mt-3 v-muted">{t(review.projectSource.blocked === 1
        ? 'One Build project needs a separate review and will stay on this device.'
        : '{count} Build projects need a separate review and will stay on this device.', { count: review.projectSource.blocked })}</p>}
      {review.guideSource?.blocked > 0 && <p className="mt-3 v-muted">{t(review.guideSource.blocked === 1
        ? 'One Ask conversation needs a separate review and will stay on this device.'
        : '{count} Ask conversations need a separate review and will stay on this device.', { count: review.guideSource.blocked })}</p>}
      {classworkBlocked > 0 && <p className="mt-3 v-muted">{t(classworkBlocked === 1
        ? 'One classwork draft stays on this device.' : '{count} classwork drafts stay on this device.', { count: classworkBlocked })}</p>}
      {submissionBlocked > 0 && <p className="mt-3 v-muted">{t('Earlier submissions without a verified assignment stay on this device.')}</p>}
      {submissionCopies.length > 0 && review.submissionSource.rows.some(row => row.retain) && <p className="mt-3 v-muted">
        {t('Earlier grades and teacher feedback stay in the device backup.')}
      </p>}
      {studyBlocked > 0 && <p className="mt-3 v-muted">{t('Some earlier study is still in its original copy.')}</p>}
      {reviewBlocked > 0 && <p className="mt-3 v-muted">{t(reviewBlocked === 1
        ? 'One teacher draft stays on this device.' : '{count} teacher drafts stay on this device.', { count: reviewBlocked })}</p>}
      {stageBlocked > 0 && <p className="mt-3 v-muted">{t('Unconfirmed learning-stage records stay on this device.')}</p>}
      {mentorRetained > 0 && <p className="mt-3 v-muted">{t('Some earlier Ask records need a separate review and stay on this device.')}</p>}
      {curriculumBlocked > 0 && <p className="mt-3 v-muted">{t('Curriculum copies that need review stay on this device.')}</p>}
      {directionsBlocked > 0 && <p className="mt-3 v-muted">{t('Goal drafts that need review stay on this device.')}</p>}
      {curriculumCache > 0 && <p className="mt-3 v-muted">
        {t(curriculumCount ? 'Reviewed curriculum cache will be removed after confirmation.' : 'Reviewed curriculum cache can be removed from this device.')}
      </p>}
      {mentorPermissionNeeded && <div className="mt-3">
        <p className="v-muted">{t('Allow restoration to include the earlier Ask records from this device.')}</p>
        <ProductAction to={mentorHistoryLink()}>{t('Earlier Ask history')}</ProductAction>
      </div>}
      {deferralBlocked > 0 && <p className="mt-3 v-muted">{t('Unmatched plan deferrals stay on this device.', { count: deferralBlocked })}</p>}
      {preparationBlocked > 0 && <p className="mt-3 v-muted">{t(preparationBlocked === 1
        ? 'One preparation draft stays on this device.' : '{count} preparation drafts stay on this device.', { count: preparationBlocked })}</p>}
      {seatBlocked > 0 && <p className="mt-3 v-muted">{t(seatBlocked === 1
        ? 'One earlier seat request stays on this device.' : '{count} earlier seat requests stay on this device.', { count: seatBlocked })}</p>}
      <div className="mt-4 flex flex-wrap gap-3">
        {plan && <ProductAction variant="primary" busy={busy} onClick={move}>{retry ? common('Try again') : t(recordLabel)}</ProductAction>}
        <ProductAction onClick={keep}>{t(busy ? 'Stop transfer' : 'Keep on this device')}</ProductAction>
        {directionsBlocked > 0 && <ProductAction disabled={busy} onClick={downloadDirectionBackup}>
          {t('Download earlier goal draft backup')}
        </ProductAction>}
        {review.guideSource?.archived > 0 && <ProductAction disabled={busy} onClick={downloadGuideDetails}>
          {t('Download earlier conversation details')}
        </ProductAction>}
        {hasProjectBackup && <ProductAction disabled={busy} onClick={downloadProjectBackup}>
          {t('Download earlier Build backup')}
        </ProductAction>}
        {Boolean(hasLessonBackup) && <ProductAction disabled={busy} onClick={downloadLessonBackup}>
          {t('Download earlier lesson backup')}
        </ProductAction>}
        {classworkBlocked > 0 && review.classworkSource?.classworkBytes && <ProductAction disabled={busy} onClick={downloadClassworkBackup}>
          {t('Download classwork draft backup')}
        </ProductAction>}
        {reviewBlocked > 0 && review.teacherSource?.copies.size > 0 && <ProductAction disabled={busy} onClick={downloadReviewBackup}>
          {t('Download teacher review draft backup')}
        </ProductAction>}
        {preparationBlocked > 0 && hasPreparationBackup && <ProductAction disabled={busy} onClick={downloadPreparationBackup}>
          {t('Download preparation draft backup')}
        </ProductAction>}
        {stageBlocked > 0 && <ProductAction disabled={busy} onClick={downloadStageBackup}>{t('Download earlier learning-stage records')}</ProductAction>}
        {curriculumBlocked > 0 && review.curriculumSource?.sourceBytes && <ProductAction disabled={busy} onClick={downloadCurriculumBackup}>
          {t('Download earlier curriculum backup')}
        </ProductAction>}
        {!plan && curriculumCache > 0 && <ProductAction disabled={busy} onClick={clearReviewedCurriculumCache}>
          {t('Remove reviewed curriculum cache')}
        </ProductAction>}
        {mentorRetained > 0 && review.mentorSource?.mentorBytes && <ProductAction disabled={busy} onClick={downloadMentorBackup}>
          {t('Download earlier Ask history backup')}
        </ProductAction>}
        {review.seatSource?.archive.length > 0 && <ProductAction disabled={busy} onClick={downloadSeatBackup}>
          {t('Download earlier seat request backup')}
        </ProductAction>}
        {submissionBackup && review.submissionSource?.originals.length > 0 && <ProductAction disabled={busy} onClick={downloadSubmissionBackup}>
          {t('Download earlier classroom submission backup')}
        </ProductAction>}
        {(studyBlocked > 0 || studyCopies.length > 0) && review.studySource?.studyBytes && <ProductAction disabled={busy} onClick={downloadStudyBackup}>
          {t('Download earlier study backup')}
        </ProductAction>}
      </div>
      {done !== null && plan && <p className="mt-3" role="status">{t(transferTotal === 1 ? 'Confirmed {count} of 1 record.'
        : includesRecords ? 'Confirmed {count} of {total} records.'
          : projectCopies.length ? 'Confirmed {count} of {total} drafts.' : 'Confirmed {count} of {total} lesson drafts.',
      { count: done, total: transferTotal })}</p>}
    </div>}
    {notice && <p className="mt-3 v-muted" role="alert">{t(notice)}</p>}
  </ProductPanel>;
}
