import { ArrowRight, ChevronRight, Users } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useConnectedWorkspace } from '@/hooks/ConnectedWorkspaceProvider';
import { connectedNavigation } from '@/lib/connectedNavigation';
import { connectedSurfaceCopy } from '@/lib/connectedSurfaceCopy';
import GettingStarted from '@/components/onboarding/GettingStarted';
import learnerArt from '@/assets/hero-cutouts/student-480w.webp';
import teacherArt from '@/assets/hero-cutouts/teacher-480w.webp';
import parentArt from '@/assets/hero-cutouts/parent-480w.webp';
import professionalArt from '@/assets/hero-cutouts/professional-480w.webp';
import organizationArt from '@/assets/hero-cutouts/organization-480w.webp';
import './connected-home.css';

const features = {
  student: [learnerArt, 'Your learning history', 'Revisit sessions saved to your account.', 'View history'],
  teacher: [teacherArt, 'Your teaching workspaces', 'See the workspaces you belong to.', 'View workspaces'],
  parent: [parentArt, 'Your privacy choices', 'Review the privacy choices for your own account.', 'Review privacy'],
  professional: [professionalArt, 'Your learning profile', 'Review your display name and interface language.', 'View profile'],
  organization: [organizationArt, 'Your workspaces', 'See your organization memberships and the role you hold in each.', 'View workspaces'],
};
const roles = { OWNER: 'Owner', ADMIN: 'Administrator', MEMBER: 'Member', GUEST: 'Guest' };

export default function ConnectedHome({ identity, locale }) {
  const { active } = useConnectedWorkspace();
  const t = connectedSurfaceCopy(locale);
  const { primary, secondary } = connectedNavigation(identity, locale);
  const shared = active && !active.isPersonal;
  const [art, title, description, action] = features[identity] || features.student;
  const featured = shared ? 'connections' : primary[1].key;
  const links = [...primary, ...secondary].filter(item => ['learn','connections','profile','privacy'].includes(item.key) && item.key !== featured);
  return <section className="connected-home" lang={locale}>
    <h1>{t('Home')}</h1>
    <section className="connected-feature">
      <div className="connected-feature-copy">
        <h2>{shared ? active.name : t(title)}</h2>
        <p>{shared ? t('Your membership role is {role}.', { role: t(roles[active.role]) }) : t(description)}</p>
        <Link className="connected-primary" to={'/dashboard/' + featured}>{t(shared ? 'View workspaces' : action)} <ArrowRight size={17} aria-hidden="true" /></Link>
      </div>
      {shared ? <div className="connected-shared-art" aria-hidden="true"><Users strokeWidth={1.1} /></div>
        : <img className="connected-feature-art" src={art} alt="" width="480" height="440" />}
    </section>
    <h2 className="connected-account-title">{t('Your account')}</h2>
    <nav className="connected-shortcuts" aria-label={t('Your account')}>{links.map(({ icon: Icon, to, label }) =>
      <Link key={to} to={to}><Icon size={23} strokeWidth={1.6} aria-hidden="true" /><span>{label}</span><ChevronRight size={16} aria-hidden="true" /></Link>)}</nav>
    <GettingStarted />
  </section>;
}
