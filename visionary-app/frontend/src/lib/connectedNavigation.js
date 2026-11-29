import { BookOpen, CreditCard, Home, LockKeyhole, ShieldCheck, UserRound, Users } from 'lucide-react';
import { connectedSurfaceCopy } from './connectedSurfaceCopy.js';

const pages = {
  home: [Home, 'Home'], learn: [BookOpen, 'Learning history'], connections: [Users, 'Workspaces'],
  profile: [UserRound, 'Profile'], privacy: [ShieldCheck, 'Privacy'], settings: [LockKeyhole, 'Account security'],
  subscription: [CreditCard, 'Plans & usage'],
};
const firstPages = {
  student: ['learn', 'connections'], teacher: ['connections', 'learn'], parent: ['privacy', 'connections'],
  professional: ['profile', 'learn'], organization: ['connections', 'profile'],
};

export function connectedNavigation(role, locale) {
  const t = connectedSurfaceCopy(locale);
  const primary = ['home', ...(firstPages[role] || firstPages.student)];
  const item = key => ({ key, icon: pages[key][0], label: t(pages[key][1]), to: '/dashboard/' + key });
  return { primary: primary.map(item), secondary: Object.keys(pages).filter(key => !primary.includes(key)).map(item) };
}
