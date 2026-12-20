import { Navigate } from 'react-router-dom';

/* Explore is merged into Learn › Library. Keep the declared route so existing
   links resolve, and redirect to the canonical Learning library surface. */
export default function Explore() {
  return <Navigate to="/dashboard/learn/sources" replace />;
}
