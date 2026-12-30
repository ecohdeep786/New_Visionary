import { homeActivityCopy } from './homeActivityCopy.js';
import { localizedNavigation, workspaceText } from './workspaceStrings.js';
import { MessageCircle } from 'lucide-react';
import { Home,BookOpen,ClipboardCheck,Blocks,CreditCard,GraduationCap,BarChart3,Users,HeartHandshake,LibraryBig,NotebookPen,Briefcase,FolderClock,Shield,Bell,SlidersHorizontal,FilePenLine } from 'lucide-react';
const item=(key,label,icon)=>({key,label,icon,to:'/dashboard/'+key});
function primaryNavigation(role){switch(role){
 case 'teacher':return [item('home','Home',Home),item('prepare','Prepare',NotebookPen),item('classes','Classes',GraduationCap),item('learners','Students',Users),item('insights','Insights',BarChart3)];
 case 'parent':return [item('home','Home',Home),item('child','Children',HeartHandshake),item('reports','Reports',BarChart3),item('connections','Connections',Users),item('ask','Ask',FilePenLine)];
 case 'organization':return [item('home','Home',Home),item('people','People',Users),item('cohorts','Cohorts',GraduationCap),item('curriculum','Curriculum',LibraryBig),item('analytics','Insights',BarChart3)];
 case 'professional':return [item('home','Home',Home),item('learn','Learn',BookOpen),item('ask','Ask',FilePenLine),item('practice','Practice',ClipboardCheck),item('build','Build',Blocks),item('career','Career',Briefcase)];
 default:return [item('home','Home',Home),item('learn','Learn',BookOpen),item('ask','Ask',FilePenLine),item('practice','Practice',ClipboardCheck),item('build','Build',Blocks)];}}
function secondaryItems(role){const common=[item('progress','Progress',BarChart3),item('notifications','Notifications',Bell),item('personalization','Personalization',SlidersHorizontal),item('privacy','Privacy',Shield),item('subscription','Plans & usage',CreditCard)];if(role==='teacher')return [item('ask','Ask',FilePenLine),item('growth','Teacher Growth',BookOpen),item('library','Library',LibraryBig),item('build','Build',Blocks),...common];if(role==='organization')return [item('ask','Ask',FilePenLine),item('build','Build',Blocks),item('library','Content',LibraryBig),item('audit','Audit',FolderClock),...common.filter(i=>i.key!=='progress').map(i=>i.key==='subscription'?{...i,label:'Seats & billing'}:i)];if(role==='student'||role==='professional')return [item('classes','Classes',GraduationCap),item('connections','Connections',Users),...common];return role==='parent'?[item('build','Build',Blocks),...common.filter(i=>i.key!=='progress')]:common;}
export function canAccessDashboardPath(role, path) {
  const section = path.split('/')[2] || 'home';
  if (['profile','settings','support','workspaces','ask','guide','connections','learn','practice','build','portfolio',
    'explore','privacy','personalization','notifications','progress','subscription','files',
    'documents','notes','sheets','slides','calendar','tasks','forms','canvas','messages','meetings','projects'].includes(section)) return true;
  if (section === 'class') return ['student','professional','teacher'].includes(role);
  if (section === 'growth') return role === 'professional' || role === 'teacher';
  return [...navigationFor(role), ...secondaryNavigation(role)].some(item => item.key === section);
}

/* FAP-75: routes whose experience is an organization workspace (People, Cohorts,
 * Curriculum, Analytics). When another identity deep-links one of them, the
 * workspace explains itself and offers its own working paths instead of
 * silently rewriting the address bar to /dashboard/home. */
export function isOrganizationArea(section){return ['people','cohorts','curriculum','analytics'].includes(section);}

/* FAP-87: the role that owns each remaining restricted workspace section, so a
 * deep link from an identity without access keeps its URL and explains itself
 * (the FAP-75 law) instead of silently rewriting the address bar to
 * /dashboard/home. Sections outside this map and outside isOrganizationArea
 * keep the existing fallback. `class` detail routes belong to connected
 * classrooms (student/professional/teacher access). FAP-90: the plural
 * Classes list is a teaching-workspace area too — without a mapping,
 * organization and family identities deep-linking /dashboard/classes fell
 * back to the Navigate-to-home rewrite. */
const areaOwners={prepare:'teacher',learners:'teacher',insights:'teacher',growth:'teacher',library:'teacher',classes:'teacher',child:'parent',reports:'parent',career:'professional',audit:'organization',class:'teacher'};
export function dashboardAreaOwner(section){return areaOwners[section]||null;}

export function navigationFor(role, locale = 'en') {
  return localizedNavigation(primaryNavigation(role), locale).map(item =>
    role === 'student' && item.key === 'ask'
      ? {...item, label: workspaceText(locale, 'ask'), icon: MessageCircle}
      : item);
}
export function secondaryNavigation(role, locale = "en") {
  const items = localizedNavigation(secondaryItems(role), locale);
  if (role !== 'teacher') return items;
  return items.map(item => item.key === 'ask'
    ? { ...item, label: homeActivityCopy(locale)('askVisionary') }
    : item);
}
