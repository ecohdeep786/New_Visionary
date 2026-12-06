import React, { lazy, Suspense } from 'react'
import { authLink } from '@/lib/authReturnTo'
import AuthAction from '@/pages/AuthAction'
import { createBrowserRouter, createRoutesFromElements, RouterProvider, Route, Outlet, Navigate } from 'react-router-dom'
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
const Login = lazy(() => import('@/pages/Login'))
// toaster exports Toaster as a NAMED export — map it to default for lazy()
const LazyToaster = lazy(() => import('@/components/ui/toaster').then((m) => ({ default: m.Toaster })))
const Register = lazy(() => import('@/pages/Register'))
const ForgotPassword = lazy(() => import('@/pages/ForgotPassword'))
const ForgotUserId = lazy(() => import('@/pages/ForgotUserId'))
const ResetPassword = lazy(() => import('@/pages/ResetPassword'))
const Onboarding = lazy(() => import('@/pages/Onboarding'))
const DashboardLayout = lazy(() => import('@/components/dashboard/DashboardLayout'))
const RoleHome = lazy(() => import('@/components/dashboard/AccountRoleHome'))
const AccountLearning = lazy(() => import('@/pages/dashboard/AccountLearning'))
const LearningLibrary = lazy(() => import('@/components/dashboard/LearningLibrary'))
const AccountProjects = lazy(() => import('@/pages/dashboard/AccountProjects'))
const AccountGuide = lazy(() => import('@/pages/dashboard/AccountGuide'))
const Support = lazy(() => import('@/pages/dashboard/Support'))
const Relationships = lazy(() => import('@/pages/dashboard/AccountRelationships'))
const Explore = lazy(() => import('@/pages/dashboard/Explore'))
const Career = lazy(() => import('@/pages/dashboard/AccountCareer'))
const TeachingRooms = lazy(() => import('@/pages/dashboard/TeachingRooms'))
const OrganizationRooms = lazy(() => import('@/pages/dashboard/OrganizationRooms'))
const ServiceRoom = lazy(() => import('@/pages/dashboard/WorkspaceServiceRoom'))
const Profile = lazy(() => import('@/components/dashboard/ConnectedProfile'))
const Workspaces = lazy(() => import('@/components/dashboard/ConnectedWorkspaces'))
const Privacy = lazy(() => import('@/components/dashboard/AccountPrivacy'))
const Settings = lazy(() => import('@/pages/dashboard/Settings'))
const Preferences = lazy(() => import('@/pages/dashboard/AccountPreferences'))
const WorkspaceUpdates = lazy(() => import('@/pages/dashboard/AccountWorkspaceUpdates'))
const Subscription = lazy(() => import('@/pages/dashboard/AccountPlans'))
const TeacherPage = lazy(() => import('@/pages/landing/TeacherPage'))
const ParentPage = lazy(() => import('@/pages/landing/ParentPage'))
const SchoolPage = lazy(() => import('@/pages/landing/SchoolPage'))
const CollegePage = lazy(() => import('@/pages/landing/CollegePage'))
const OrganizationPage = lazy(() => import('@/pages/landing/OrganizationPage'))
const CompetitiveExamsPage = lazy(() => import('@/pages/landing/AboutUsPage'))
const AboutPage = lazy(() => import('@/pages/landing/AboutUsPage'))
const DownloadPage = lazy(() => import('@/pages/landing/DownloadPage'))

const CareersPage = lazy(() => import('@/pages/landing/CareersPage'))
const ResearchNewsPage = lazy(() => import('@/pages/landing/ResearchNewsPage'))
const CommunityPage = lazy(() => import('@/pages/landing/CommunityPage'))
const ContactPage = lazy(() => import('@/pages/landing/ContactPage'))
const PartnersPage = lazy(() => import('@/pages/landing/PartnersPage'))
const UpdatesPage = lazy(() => import('@/pages/landing/UpdatesPage'))
const ReferralPage = lazy(() => import('@/pages/landing/ReferralPage'))
const SafetyPage = lazy(() => import('@/pages/landing/SafetyPage'))
const PrivacyPage = lazy(() => import('@/pages/landing/PrivacyPage'))
const TermsPage = lazy(() => import('@/pages/landing/TermsPage'))
const SecurityPage = lazy(() => import('@/pages/landing/SecurityPage'))
const AccessibilityPage = lazy(() => import('@/pages/landing/AccessibilityPage'))
const CookiesPage = lazy(() => import('@/pages/landing/CookiesPage'))

const RouteFallback = () => (
  <main data-font-surface={fontSurfaceForPath(window.location.pathname)} className="flex min-h-screen items-center justify-center bg-[var(--product-canvas)]" aria-busy="true">
    <span className="text-sm text-[var(--product-muted)]">Loading...</span>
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
const router = createBrowserRouter(createRoutesFromElements(
  <Route element={<ApplicationFrame />}>
    <Route path="/" element={<LandingEntry />} />
    <Route path="/signin" element={<Navigate to={authLink("/login")} replace />} />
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
      <Route element={<OnboardingGate />}>
        <Route path="/dashboard" element={<DashboardLayout />}>
          <Route index element={<RoleHome />} />
          <Route path="home" element={<RoleHome />} />
          <Route path="learn" element={<AccountLearning />} />
          <Route path="learn/sources" element={<LearningLibrary />} />
          <Route path="learn/:topicId" element={<ServiceRoom area="learn" />} />
          <Route path="practice" element={<AccountLearning practice />} />
          <Route path="build" element={<AccountProjects />} />
          <Route path="ask" element={<AccountGuide />} />
          <Route path="subscription" element={<Subscription />} />
          <Route path="class/:classId" element={<ServiceRoom area="class" />} />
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
          {['classes', 'prepare', 'learners'].map(area => <Route key={area} path={area} element={<TeachingRooms area={area} />} />)}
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
))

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

function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
      {/* Toaster is not needed for first paint: toast state lives at module
          scope in use-toast, so a toast fired before the chunk loads still
          renders once the Toaster mounts. Keeps the shadcn ui chain (and
          tailwind-merge) out of the entry graph. */}
      <Suspense fallback={null}>
        <LazyToaster />
      </Suspense>
    </AuthProvider>
  )
}

export default App
