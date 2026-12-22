import React, { lazy, Suspense } from 'react'
import { NavigationRouter } from '@/hooks/useWorkspaceDestination'
import { useHydrated } from '@/hooks/useHydrated'
import { authLink } from '@/lib/authReturnTo'
import AuthAction from '@/pages/AuthAction'
import { createRoutesFromElements, Route, Outlet, Navigate, useLocation } from 'react-router-dom'
import PageNotFound from '@/lib/PageNotFound'
import ScrollToTop from '@/components/ScrollToTop'
import { MetaManager } from '@/lib/PageMeta'
import { RoutePrefetcher } from '@/lib/RoutePrefetcher'
import { AuthProvider, useAuth } from '@/lib/AuthContext'
import ProtectedRoute from '@/components/ProtectedRoute'
import OnboardingGate from '@/components/OnboardingGate'
import { needsAssetReload, recoverRouteAssets } from '@/lib/assetRecovery'
import { fontSurfaceForPath } from '@/lib/fontSurface'

class AppErrorBoundary extends React.Component {
  state = { error: null, errorInfo: null }

  static getDerivedStateFromError(error) {
    return { error }
  }

  componentDidCatch(error, errorInfo) {
    this.setState({ errorInfo })
    if (import.meta.env.PROD && recoverRouteAssets(error)) return;
    console.error('[Visionary Resilience Diagnostic]:', error, errorInfo)
  }

  handleReset = () => {
    this.setState({ error: null, errorInfo: null })
    window.location.href = '/dashboard/home'
  }

  render() {
    if (this.state.error) {
      const internal = window.location.pathname.startsWith('/dashboard');
      const reloadAssets = needsAssetReload(this.state.error);
      return (
        <main data-font-surface={fontSurfaceForPath(window.location.pathname)} className="flex min-h-screen items-center justify-center bg-[var(--product-canvas)] px-6 py-12 text-center text-[var(--product-text)]">
          <div className="w-full max-w-md rounded-2xl border border-[var(--product-border)] bg-[var(--product-surface)] p-8 shadow-sm">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[var(--product-error-soft)] text-[var(--product-error)]">
              <svg className="h-7 w-7" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z" />
              </svg>
            </div>
            <h1 className="mt-5 text-xl font-medium tracking-tight">Something went wrong</h1>
            <p className="mt-2 text-sm text-[var(--product-muted)] leading-relaxed">
              {reloadAssets ? 'This page could not load its files. Check your connection and reload.' : internal ? 'This page could not open. Try again or return Home. Check your last saved work when you reopen it.' : 'Visionary encountered an unexpected state. Your session and data remain safe.'}
            </p>
            <div className="mt-6 flex flex-col sm:flex-row gap-3">
              <button
                type="button"
                onClick={() => reloadAssets ? window.location.reload() : this.setState({ error: null })}
                className="min-h-11 flex-1 rounded-full bg-[var(--product-action)] px-5 py-2.5 text-sm font-medium text-[var(--product-on-action)] transition-colors hover:bg-[var(--product-action-hover)]"
              >
                {reloadAssets ? 'Reload page' : 'Try again'}
              </button>
              <button
                type="button"
                onClick={this.handleReset}
                className="min-h-11 flex-1 rounded-full border border-[var(--product-border)] bg-[var(--product-surface)] px-5 py-2.5 text-sm font-medium text-[var(--product-action)] transition-colors hover:bg-[var(--product-selection)]"
              >
                Go to home
              </button>
            </div>
            {process.env.NODE_ENV !== 'production' && this.state.error && (
              <details className="mt-6 text-left">
                <summary className="text-xs text-[var(--product-muted)] cursor-pointer hover:underline">Diagnostic details</summary>
                <pre className="mt-2 max-h-40 overflow-auto rounded bg-[var(--product-surface)] p-2 text-[11px] text-[var(--product-muted)]">
                  {this.state.error.toString()}
                </pre>
              </details>
            )}
          </div>
        </main>
      )
    }

    return this.props.children
  }
}

/* The four measured front-door routes render eagerly (T13 2026-11-15): behind
 * a lazy boundary their LCP element painted ~1.2s after the first paint — the
 * Suspense fallback won FCP, then the route chunk (plus its shared-section
 * chunks) had to cross the wire before the hero/text could render, and the
 * mount-time chunk flood starved the /student hero for ~1s (observed LCP
 * 3.2-3.8s against the 2.5s target under the Lighthouse mobile throttle
 * profile). Eager imports put the pages in the entry graph: the hero/text
 * paints in the first commit and the mount window carries the hero image
 * alone. Measured against three lazy+modulepreload variants — eager won LCP
 * on every route; the ~0.3s FCP cost is the accepted trade (FCP is a
 * diagnostic, LCP is the vital). The remaining public pages stay lazy and
 * keep their idle prefetch warm-up. */
import Landing from '@/pages/Landing'
import CoachingPage from '@/pages/landing/CoachingPage'
import AILearningPage from '@/pages/landing/AILearningPage'
import StudentPage from '@/pages/landing/StudentPage'
// Vite records each routed module in the client manifest. The server uses its
// matched modules to send the styles needed before client hydration.
function page(modules) {
  const [[path, load]] = Object.entries(modules);
  const LazyPage = lazy(load);
  let initialPage;
  function RoutePage(props) {
    const Screen = initialPage ?? LazyPage;
    return <Screen {...props} />;
  }
  // main.jsx awaits the matched module and its styles before hydration.
  // Reusing that component avoids another suspend after controls appear.
  // Later navigations and failed preloads still use the lazy route boundary.
  RoutePage.preload = async () => {
    const loaded = await load();
    initialPage = loaded.default;
    return loaded;
  };
  if (import.meta.env.SSR) RoutePage.modulePath = path.slice(1);
  return RoutePage;
}
const Login = page(import.meta.glob('/src/pages/Login.jsx'))
// toaster exports Toaster as a NAMED export — map it to default for lazy()
const LazyToaster = lazy(() => import('@/components/ui/toaster').then((m) => ({ default: m.Toaster })))
const Register = page(import.meta.glob('/src/pages/Register.jsx'))
const ForgotPassword = page(import.meta.glob('/src/pages/ForgotPassword.jsx'))
const ForgotUserId = page(import.meta.glob('/src/pages/ForgotUserId.jsx'))
const ResetPassword = page(import.meta.glob('/src/pages/ResetPassword.jsx'))
const Onboarding = page(import.meta.glob('/src/pages/Onboarding.jsx'))
const AdmissionVerification = page(import.meta.glob('/src/pages/AdmissionVerification.jsx'))
const DashboardLayout = page(import.meta.glob('/src/components/dashboard/DashboardLayout.jsx'))
const RoleHome = page(import.meta.glob('/src/components/dashboard/AccountRoleHome.jsx'))
const AccountLearning = page(import.meta.glob('/src/pages/dashboard/AccountLearning.jsx'))
const LearningLibrary = page(import.meta.glob('/src/components/dashboard/LearningLibrary.jsx'))
const AccountProjects = page(import.meta.glob('/src/pages/dashboard/AccountProjects.jsx'))
const AccountBuildRelease = page(import.meta.glob('/src/pages/dashboard/AccountBuildRelease.jsx'))
const AccountGuide = page(import.meta.glob('/src/pages/dashboard/AccountGuide.jsx'))
const WorkspaceFiles = page(import.meta.glob('/src/pages/dashboard/WorkspaceFiles.jsx'))
const WorkspaceDocuments = page(import.meta.glob('/src/pages/dashboard/WorkspaceDocuments.jsx'))
const WorkspaceNotes = page(import.meta.glob('/src/pages/dashboard/WorkspaceNotes.jsx'))
const WorkspaceSheets = page(import.meta.glob('/src/pages/dashboard/WorkspaceSheets.jsx'))
const WorkspaceSlides = page(import.meta.glob('/src/pages/dashboard/WorkspaceSlides.jsx'))
const WorkspaceCalendar = page(import.meta.glob('/src/pages/dashboard/WorkspaceCalendar.jsx'))
const WorkspaceTasks = page(import.meta.glob('/src/pages/dashboard/WorkspaceTasks.jsx'))
const WorkspaceForms = page(import.meta.glob('/src/pages/dashboard/WorkspaceForms.jsx'))
const WorkspaceCanvas = page(import.meta.glob('/src/pages/dashboard/WorkspaceCanvas.jsx'))
const WorkspaceMessages = page(import.meta.glob('/src/pages/dashboard/WorkspaceMessages.jsx'))
const WorkspaceMeetings = page(import.meta.glob('/src/pages/dashboard/WorkspaceMeetings.jsx'))
const WorkspaceProjects = page(import.meta.glob('/src/pages/dashboard/WorkspaceProjects.jsx'))
const Support = page(import.meta.glob('/src/pages/dashboard/Support.jsx'))
const Explore = page(import.meta.glob('/src/pages/dashboard/Explore.jsx'))
const Relationships = page(import.meta.glob('/src/pages/dashboard/AccountRelationships.jsx'))
const Career = page(import.meta.glob('/src/pages/dashboard/AccountCareer.jsx'))
const AccountPortfolio = page(import.meta.glob('/src/pages/dashboard/AccountPortfolio.jsx'))
const AccountLearners = page(import.meta.glob('/src/pages/dashboard/AccountLearners.jsx'))
const AccountClassroom = page(import.meta.glob('/src/pages/dashboard/AccountClassroom.jsx'))
const OrganizationRooms = page(import.meta.glob('/src/pages/dashboard/OrganizationRooms.jsx'))
const ServiceRoom = page(import.meta.glob('/src/pages/dashboard/WorkspaceServiceRoom.jsx'))
const Profile = page(import.meta.glob('/src/components/dashboard/ConnectedProfile.jsx'))
const Workspaces = page(import.meta.glob('/src/components/dashboard/ConnectedWorkspaces.jsx'))
const Privacy = page(import.meta.glob('/src/components/dashboard/AccountPrivacy.jsx'))
const Settings = page(import.meta.glob('/src/pages/dashboard/Settings.jsx'))
const Preferences = page(import.meta.glob('/src/pages/dashboard/AccountPreferences.jsx'))
const WorkspaceUpdates = page(import.meta.glob('/src/pages/dashboard/AccountWorkspaceUpdates.jsx'))
const Subscription = page(import.meta.glob('/src/pages/dashboard/AccountPlans.jsx'))
const TeacherPage = page(import.meta.glob('/src/pages/landing/TeacherPage.jsx'))
const ParentPage = page(import.meta.glob('/src/pages/landing/ParentPage.jsx'))
const SchoolPage = page(import.meta.glob('/src/pages/landing/SchoolPage.jsx'))
const CollegePage = page(import.meta.glob('/src/pages/landing/CollegePage.jsx'))
const OrganizationPage = page(import.meta.glob('/src/pages/landing/OrganizationPage.jsx'))
const CompetitiveExamsPage = page(import.meta.glob('/src/pages/landing/AboutUsPage.jsx'))
const AboutPage = page(import.meta.glob('/src/pages/landing/AboutUsPage.jsx'))
const DownloadPage = page(import.meta.glob('/src/pages/landing/DownloadPage.jsx'))

const CareersPage = page(import.meta.glob('/src/pages/landing/CareersPage.jsx'))
const ResearchNewsPage = page(import.meta.glob('/src/pages/landing/ResearchNewsPage.jsx'))
const CommunityPage = page(import.meta.glob('/src/pages/landing/CommunityPage.jsx'))
const ContactPage = page(import.meta.glob('/src/pages/landing/ContactPage.jsx'))
const PartnersPage = page(import.meta.glob('/src/pages/landing/PartnersPage.jsx'))
const UpdatesPage = page(import.meta.glob('/src/pages/landing/UpdatesPage.jsx'))
const ReferralPage = page(import.meta.glob('/src/pages/landing/ReferralPage.jsx'))
const SafetyPage = page(import.meta.glob('/src/pages/landing/SafetyPage.jsx'))
const PrivacyPage = page(import.meta.glob('/src/pages/landing/PrivacyPage.jsx'))
const TermsPage = page(import.meta.glob('/src/pages/landing/TermsPage.jsx'))
const SecurityPage = page(import.meta.glob('/src/pages/landing/SecurityPage.jsx'))
const AccessibilityPage = page(import.meta.glob('/src/pages/landing/AccessibilityPage.jsx'))
const CookiesPage = page(import.meta.glob('/src/pages/landing/CookiesPage.jsx'))

const RouteFallback = () => (
  <main data-font-surface={fontSurfaceForPath(useLocation().pathname)} className="route-opening" aria-busy="true">
    <div role="status">
      <span className="sr-only">Loading…</span>
      <div aria-hidden="true"><span /><span /><span /><span /></div>
    </div>
  </main>
)

function LandingEntry() {
  const { isAuthenticated, authChecked, user } = useAuth();
  // The landing page is always publicly accessible. A market visitor must
  // never sit on the route fallback while the auth probe resolves — the
  // front door renders immediately, and the authenticated redirect is a
  // follow-up navigation once the probe lands (a signed-in user may see the
  // landing for a beat on a slow network; that is standard public-site
  // behaviour, not a blocker). Authenticated users who have completed
  // onboarding are sent straight to their dashboard; everyone else
  // (anonymous visitors and users mid-onboarding) sees the landing page.
  if (authChecked && isAuthenticated && user?.onboarding_complete) {
    return <Navigate to="/dashboard/home" replace />;
  }
  return <Landing />;
}
function SignInRedirect() {
  return <Navigate to={authLink('/login', useLocation())} replace />;
}

export const productRoutes = createRoutesFromElements(
  <Route element={<ApplicationFrame />}>
    <Route path="/" element={<LandingEntry />} />
    <Route path="/signin" element={<SignInRedirect />} />
    <Route path="/login" element={<Login />} />
    <Route path="/register" element={<Register />} />
    <Route path="/forgot-password" element={<ForgotPassword />} />
    <Route path="/forgot-user-id" element={<ForgotUserId />} />
    <Route path="/reset-password" element={<ResetPassword />} />
    <Route path="/auth/action" element={<AuthAction />} />
    <Route path="/student" element={<StudentPage />} />
    <Route path="/teacher" element={<TeacherPage />} />
    <Route path="/parent" element={<ParentPage />} />
    <Route path="/help" element={<SchoolPage />} />
    <Route path="/professional" element={<CollegePage />} />
    <Route path="/how-it-works" element={<CoachingPage />} />
    <Route path="/organization" element={<OrganizationPage />} />
    <Route path="/download" element={<DownloadPage />} />
    <Route path="/about" element={<AboutPage />} />
    <Route path="/pricing" element={<AILearningPage />} />
    <Route path="/career" element={<Navigate to="/careers" replace />} />
    <Route path="/careers" element={<CareersPage />} />
    <Route path="/research" element={<ResearchNewsPage />} />
    <Route path="/community" element={<CommunityPage />} />
    <Route path="/contact" element={<ContactPage />} />
    <Route path="/partners" element={<PartnersPage />} />
    <Route path="/updates" element={<UpdatesPage />} />
    <Route path="/referral" element={<ReferralPage />} />
    <Route path="/safety" element={<SafetyPage />} />
    <Route path="/privacy" element={<PrivacyPage />} />
    <Route path="/terms" element={<TermsPage />} />
    <Route path="/security" element={<SecurityPage />} />
    <Route path="/accessibility" element={<AccessibilityPage />} />
    <Route path="/cookies" element={<CookiesPage />} />
    <Route element={<ProtectedRoute />}>
      <Route path="/onboarding" element={<Onboarding />} />
      <Route path="/onboarding/verification" element={<AdmissionVerification />} />
      <Route element={<OnboardingGate />}>
        <Route path="/dashboard" element={<DashboardLayout />}>
          <Route index element={<RoleHome />} />
          <Route path="home" element={<RoleHome />} />
          <Route path="learn" element={<AccountLearning />} />
          <Route path="learn/sources" element={<LearningLibrary />} />
          <Route path="learn/:topicId" element={<AccountLearning />} />
          <Route path="practice" element={<AccountLearning practice />} />
          <Route path="build" element={<AccountProjects />} />
          <Route path="build/release" element={<AccountBuildRelease />} />
          <Route path="ask" element={<AccountGuide />} />
          <Route path="files" element={<WorkspaceFiles />} />
          <Route path="documents" element={<WorkspaceDocuments />} />
          <Route path="notes" element={<WorkspaceNotes />} />
          <Route path="sheets" element={<WorkspaceSheets />} />
          <Route path="slides" element={<WorkspaceSlides />} />
          <Route path="calendar" element={<WorkspaceCalendar />} />
          <Route path="tasks" element={<WorkspaceTasks />} />
          <Route path="forms" element={<WorkspaceForms />} />
          <Route path="canvas" element={<WorkspaceCanvas />} />
          <Route path="messages" element={<WorkspaceMessages />} />
          <Route path="meetings" element={<WorkspaceMeetings />} />
          <Route path="projects" element={<WorkspaceProjects />} />
          <Route path="subscription" element={<Subscription />} />
          <Route path="class/:classId" element={<AccountClassroom />} />
          <Route path="profile" element={<Profile />} />
          <Route path="settings" element={<Settings />} />
          <Route path="connections" element={<Relationships />} />
          <Route path="workspaces" element={<Workspaces />} />
          <Route path="privacy" element={<Privacy />} />
          <Route path="support" element={<Support />} />
          <Route path="child" element={<Relationships childrenView />} />
          <Route path="reports" element={<Relationships reports />} />
          <Route path="people" element={<Relationships people />} />
          <Route path="explore" element={<Explore />} />
          <Route path="career" element={<Career />} />
          <Route path="portfolio/:shareId" element={<AccountPortfolio />} />
          <Route path="classes" element={<AccountClassroom />} />
          <Route path="prepare" element={<AccountClassroom prepare />} />
          <Route path="learners" element={<AccountLearners />} />
          {['curriculum', 'insights', 'analytics', 'cohorts'].map(area => <Route key={area} path={area} element={<OrganizationRooms area={area} />} />)}
          <Route path="notifications" element={<WorkspaceUpdates />} />
          <Route path="audit" element={<WorkspaceUpdates audit />} />
          <Route path="personalization" element={<Preferences />} />
          {['library', 'growth', 'progress'].map(area =>
            <Route key={area} path={area} element={<ServiceRoom area={area} />} />)}
        </Route>
      </Route>
    </Route>
    <Route path="*" element={<PageNotFound />} />
  </Route>
)

function ApplicationFrame() {
  return (
    <>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-full focus:bg-white focus:px-6 focus:py-3 focus:text-[14px] focus:text-[#1d1d1f]"
      >
        Skip to content
      </a>
      <ScrollToTop />
      <MetaManager />
      <RoutePrefetcher />
      <AppErrorBoundary>
        <Suspense fallback={<RouteFallback />}>
          <Outlet />
        </Suspense>
      </AppErrorBoundary>
    </>
  )
}

function AppNotifications() {
  // Toasts are client events. Keep their lazy boundary out of the server
  // document so opening a sign-in step can't interrupt its hydration.
  // The toast store retains messages raised while the chunk is loading.
  const hydrated = useHydrated();
  if (!hydrated) return null;
  return <Suspense fallback={null}><LazyToaster /></Suspense>;
}

function App({ children, initialSession, router }) {
  const [documentSession, setDocumentSession] = React.useState(initialSession);
  React.useEffect(() => {
    if (!router || !initialSession) return;
    const locationKey = router.state.location.key;
    return router.subscribe(state => {
      if (state.location.key !== locationKey) setDocumentSession(undefined);
    });
  }, [router, initialSession]);
  return (
    <AuthProvider initialSession={documentSession}>
      <NavigationRouter.Provider value={router}>{children}</NavigationRouter.Provider>
      <AppNotifications />
    </AuthProvider>
  )
}

export default App
