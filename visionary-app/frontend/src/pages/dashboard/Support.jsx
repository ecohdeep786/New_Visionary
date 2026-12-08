import {Link,useSearchParams} from 'react-router-dom';
import {useWorkspace} from '@/hooks/useWorkspace';
import {supportCopy} from '@/lib/supportCopy';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import WorkspaceDetails from '@/components/dashboard/WorkspaceDetails';
import {CircleHelp, ArrowUpRight} from 'lucide-react';
import {useAuth} from '@/lib/AuthContext';
import SupportCases from '@/components/dashboard/SupportCases';
import {accountUpdatesCopy} from '@/lib/accountUpdatesCopy';
const starts={student:'/dashboard/learn',professional:'/dashboard/career',teacher:'/dashboard/prepare',parent:'/dashboard/reports',organization:'/dashboard/curriculum'};
const commonPaths=['/dashboard/connections','/dashboard/settings','/dashboard/ask','/dashboard/privacy','/dashboard/privacy','/dashboard/subscription'];
export default function Support(){
 const {user}=useAuth();
 const [search]=useSearchParams();
 const cases=user?.account_features?.support_cases===true;
 if(cases&&search.get('topics')!=='1')return <SupportCases/>;
 return <SupportTopics cases={cases}/>;
}
function SupportTopics({cases}){
 const {ctx,data,error}=useWorkspace();const locale=data?.preferences.interfaceLocale||'en';const t=supportCopy(locale);
 if(error)return <div className="v-page" role="alert" lang="en">{error}</div>;
 if(!ctx)return <div className="v-page" role="status">{t.loading}</div>;
 const allowed=path=>ctx.role!=='organization'||path!=='/dashboard/ask';
 const first=t.roles[ctx.role]||t.roles.student;
 const cards=[[...first,starts[ctx.role]||starts.student],...t.common.map((card,index)=>[...card,commonPaths[index]])];
 return <div className="v-page v-support-page" lang={locale}>
  <WorkspaceIntro title={t.title} description={t.intro} icon={CircleHelp}/>
  {cases&&<Link className="v-button justify-self-start" to="/dashboard/support">{accountUpdatesCopy(locale)('Support cases')}</Link>}
  <section className="v-card v-support-start"><h2 className="text-lg font-medium">{cards[0][0]}</h2><p className="v-muted mt-3">{cards[0][1]}</p>{allowed(cards[0][3])?<Link className="v-button mt-4" to={cards[0][3]}>{cards[0][2]}<ArrowUpRight size={16} aria-hidden="true"/></Link>:<p className="v-muted mt-4">{t.restricted}</p>}</section>
  <div className="v-support-topics">{cards.slice(1).map(([title,description,label,to])=><WorkspaceDetails title={title} key={to+title}><p className="v-muted">{description}</p>{allowed(to)?<Link className="v-button mt-4" to={to}>{label}<ArrowUpRight size={16} aria-hidden="true"/></Link>:<p className="v-muted mt-4">{t.restricted}</p>}</WorkspaceDetails>)}</div>
 </div>;
}
