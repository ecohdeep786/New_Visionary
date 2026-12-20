import { Navigate, useLocation } from 'react-router-dom';

/* Settings is merged into the canonical Personalization surface. The route
   stays declared behind the same auth/onboarding gates and redirects so old
   links and bookmarks keep working. */
export default function Settings() {
  const { search, hash } = useLocation();
  if (search || hash) return <Navigate to={{ pathname: '/dashboard/personalization', search, hash }} replace />;
  return <Navigate to="/dashboard/personalization" replace />;
}
