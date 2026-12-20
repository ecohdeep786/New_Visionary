import { FileQuestion } from 'lucide-react';
import { useLocation } from 'react-router-dom';
import RecoveryScreen from '@/components/ui/RecoveryScreen';
import { fontSurfaceForPath } from './fontSurface';

export default function PageNotFound() {
  const { pathname } = useLocation();

  return (
    <RecoveryScreen surface={fontSurfaceForPath(pathname)} icon={FileQuestion} title="Page not found" action="Go home">
      <p>Check the link or return to Visionary.</p>
    </RecoveryScreen>
  );
}
