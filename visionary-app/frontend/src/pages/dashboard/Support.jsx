import {Link} from 'react-router-dom';
import {useWorkspace} from '@/hooks/useWorkspace';
import {supportCopy} from '@/lib/supportCopy';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import {ArrowUpRight} from 'lucide-react';
import StudyArt from '@/components/ui/StudyArt';
const starts={student:'/dashboard/learn',professional:'/dashboard/career',teacher:'/dashboard/prepare',parent:'/dashboard/reports',organization:'/dashboard/curriculum'};
const commonPaths=['/dashboard/connections','/dashboard/personalization?section=language#settings-language','/dashboard/ask','/dashboard/privacy','/dashboard/privacy','/dashboard/subscription'];
export default function Support(){
 const {ctx,data,error}=useWorkspace();const locale=data?.preferences.interfaceLocale||'en';const t=supportCopy(locale);
 if(error)return <div className="v-page" role="alert" lang="en">{error}</div>;
 if(!ctx)return <div className="v-page" role="status">{t.loading}</div>;
 const first=t.roles[ctx.role]||t.roles.student;
 const cards=[[...first,starts[ctx.role]||starts.student],...t.common.map((card,index)=>[...card,commonPaths[index]])];
 return <div className="v-page v-support-page" lang={locale}>
  <WorkspaceIntro title={t.title} description={t.intro}/>
  <section className="v-card v-support-start">
    <StudyArt activity={ctx.role==='teacher'?'prepare':'library'} />
    <h2 className="text-lg font-medium">{cards[0][0]}</h2><p className="v-muted mt-3">{cards[0][1]}</p><Link className="v-button mt-4" to={cards[0][3]}>{cards[0][2]}<ArrowUpRight size={16} aria-hidden="true"/></Link></section>
  <div className="v-support-topics">{cards.slice(1).map(([title,description,label,to])=><WorkspaceDetails title={title} key={to+title}><p className="v-muted">{description}</p><Link className="v-button mt-4" to={to}>{label}<ArrowUpRight size={16} aria-hidden="true"/></Link></WorkspaceDetails>)}</div>
 </div>;
}
