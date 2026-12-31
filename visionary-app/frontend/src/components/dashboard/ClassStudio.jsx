import {useEffect,useRef,useState} from 'react';
import {Link,useSearchParams} from 'react-router-dom';
import {Check,ChevronRight,ChevronDown,MonitorPlay,MonitorOff,LockKeyhole,LockOpen,Volume2,VolumeX,UsersRound,
  FolderOpen,FileText,ArrowUpFromLine,Download,Trash2,Send,Eye,Maximize2,Presentation,X,UserMinus,Radio,Square,
  ChartNoAxesColumn,RotateCw,Monitor,Laptop,Smartphone,Tablet,ChevronUp,LayoutGrid,Rows3} from 'lucide-react';
import {AvatarFace} from '@/components/ProfileAvatar';
import {classroomAvatarHue,classroomDeviceName} from '@/lib/classroomDevice';
import {classroomLink} from '@/services/classroomClient';
import {useStudentLive} from '@/components/student/StudentLive';
import {refreshClassMembership} from './classJoinRequests';
import {useQueryClient} from '@tanstack/react-query';
import './class-studio.css';

export function Sheet({title,onClose,children,wide=false,t}) {
  const ref=useRef(null);
  useEffect(()=>{
    const dialog=ref.current;
    dialog.showModal();
    return ()=>dialog.close();
  },[]);
  return <dialog ref={ref} className="cs-sheet" data-wide={wide} aria-label={title} onCancel={onClose}
    onClick={e=>{if(e.target===e.currentTarget) onClose();}}>
    <div className="cs-sheet-body">
      <header><h2>{title}</h2><button type="button" aria-label={t('Close')} onClick={onClose}><X size={20}/></button></header>
      {children}
    </div>
  </dialog>;
}

function Screen({stream,title,large=false}) {
  const ref=useRef(null);
  useEffect(()=>{
    const el=ref.current;
    el.srcObject=stream;
    return ()=>{el.srcObject=null;};
  },[stream]);
  return <video ref={ref} className="cs-screen" aria-label={title} autoPlay muted playsInline controls={large} disablePictureInPicture/>;
}

export function ClassPortrait({person,stream,t,active=false}) {
  const Device=person.device==='phone'?Smartphone:person.device==='tablet'?Tablet:person.device==='laptop'?Laptop:Monitor;
  return <span className="cs-portrait" data-screen={Boolean(stream)} data-online={person.online}
    style={{'--v-avatar-hue':classroomAvatarHue(person.name)}}>
    {stream?<Screen stream={stream} title={person.name}/>:<AvatarFace name={person.name} photo={person.photo}/>}
    <span className="cs-badge" data-selected={active} title={t(classroomDeviceName(person.device))}>
      {active?<Check size={15}/>:person.paused?<LockKeyhole size={13}/>:person.muted?<VolumeX size={14}/>:<Device size={14}/>}
    </span>
  </span>;
}

const fileSize=n=>n>=1048576?'1 MB':Math.max(1,Math.round(n/1024))+' KB';
function Files({studio,teacher,ids,who,t,dialog=false}) {
  const {data,act,busy}=studio;
  const [pending,setPending]=useState(null);
  const file=pending?.file;
  const [reading,setReading]=useState(false);
  const [remove,setRemove]=useState(null);
  const [notice,message]=useState('');
  const ref=useRef(null);
  const files=data.files||[];
  async function share() {
    if (!file || reading) return;
    if (file.size>1048576 || !file.size || !/\.(txt|md|pdf|png|jpe?g|webp|csv|docx|pptx|xlsx)$/i.test(file.name)) {
      message(t('Choose a document or image up to 1 MB.'));return;
    }
    try {
      setReading(true);
      const data=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result.split(',')[1]);
        reader.onerror=reject;
        reader.readAsDataURL(file);
      });
      const result=await act({action:'share',name:file.name,id:pending.id,data,ids:pending.ids});
      if (result) {setPending(null);message(t('File shared.'));}
    } catch {message(t('The file could not be read.'));} finally {setReading(false);}
  }
  async function download(id) {
    const reply=await act({action:'download',id});
    if (!reply?.file) return;
    const bytes=Uint8Array.from(atob(reply.file.data),s=>s.charCodeAt(0));
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    const anchor=document.createElement('a');
    anchor.href=url; anchor.download=reply.file.name;anchor.click();
    setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  const [expanded,setExpanded]=useState(dialog);
  return <section className="cs-files">
    <div className="cs-line">
      {!dialog && <button type="button" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        <FolderOpen size={21}/><strong>{t('Files')}</strong><span>{files.length}</span>{expanded?<ChevronUp size={16}/>:<ChevronDown size={16}/>}
      </button>}
      <button type="button" disabled={busy || reading || (teacher && !ids.length)} onClick={()=>{message('');ref.current.click();}}>
        <ArrowUpFromLine size={17}/>{teacher?t('Share file'):t('Send to teacher')}
      </button>
      <input ref={ref} hidden type="file" accept=".pdf,.txt,.md,.csv,.docx,.pptx,.xlsx,.jpg,.jpeg,.png,.webp"
        onChange={e=>{if(e.target.files[0]) {setPending({file:e.target.files[0],ids,who,id:crypto.randomUUID()});setExpanded(true);}e.target.value='';}}/>
    </div>
    {expanded && <>
      {file && <div className="cs-confirm">
        <strong dir="auto">{file.name} · {fileSize(file.size)}</strong>
        <p>{t('Share with')} {teacher?pending.who:t('Teacher')} · {t('Downloaded copies cannot be recalled.')}</p>
        <div className="cs-line">
          <button type="button" disabled={busy || reading} onClick={()=>{setPending(null);message('');}}>{t('Cancel')}</button>
          <button type="button" disabled={busy || reading} onClick={share}><Send size={16}/>{t('Share')}</button>
        </div>
      </div>}
      {notice && <p role="status">{notice}</p>}
      {!files.length && !file && <p>{t('No files shared yet.')}</p>}
      {files.map(item=><div className="cs-file-row" key={item.id}>
        <FileText size={21}/><div><strong dir="auto">{item.name}</strong>
          <p>{item.mine?t('You'):teacher?data.students.find(s=>s.id===item.sender)?.name:t('Teacher')} · {fileSize(item.size)}
            {teacher && item.mine && ' · '+item.recipients+' '+t('Students')}</p></div>
        <button type="button" aria-label={t('Download')+' '+item.name} disabled={busy} onClick={()=>download(item.id)}><Download size={17}/></button>
        {item.mine && (remove===item.id?<><button type="button" onClick={()=>setRemove(null)}>{t('Cancel')}</button>
          <button type="button" className="cs-danger" disabled={busy} onClick={async()=>{
            if (await act({action:'unshare',id:item.id})) {setRemove(null);message(t('File unshared.'));}
          }}>{t('Unshare')}</button></>:<button type="button" aria-label={t('Unshare')+' '+item.name} onClick={()=>setRemove(item.id)}><Trash2 size={17}/></button>)}
      </div>)}
    </>}
  </section>;
}

function StudentSession({studio,classId,t}) {
  const {data,media,busy,present,stop}=studio;
  const [hide,setHide]=useState('');
  const [large,setLarge]=useState(false);
  const live=useStudentLive();
  const {session,control,me}=data;
  const incoming=media.streams.get(me);
  useEffect(()=>{if (!incoming) setLarge(false);},[incoming]);
  const muted=control.muted;
  useEffect(()=>{
    if (muted && (live.speaking || live.active)) {live.interrupt();live.pause();}
  },[muted,live.active,live.speaking,live.interrupt,live.pause]);
  useEffect(()=>{
    if (!muted) return;
    const block=event=>{
      if (event.target instanceof HTMLMediaElement && event.target.closest('main')) event.target.muted=true;
    };
    const elements=[...document.querySelectorAll('main audio, main video')].filter(node=>!node.muted);
    elements.forEach(el=>{el.muted=true;});
    document.addEventListener('volumechange',block,true);
    document.addEventListener('play',block,true);
    return ()=>{
      document.removeEventListener('volumechange',block,true);
      document.removeEventListener('play',block,true);
      elements.forEach(el=>{if (el.isConnected) el.muted=false;});
    };
  },[muted]);
  const cue=control.destination;
  const path=cue==='library'?{tab:'library'}:cue==='assignments'?{tab:'assignments'}:{assignment:cue};
  return <>
    {session>0 && <section className="cs-participant">
      <div className="cs-line">
        <strong><Radio size={17}/>{t('Class in session')}</strong>
        {muted && <span><VolumeX size={16}/>{t('Class audio muted')}</span>}
        {media.source?<button type="button" className="cs-danger" onClick={()=>stop()}><MonitorOff size={17}/>{t('Stop sharing')}</button>:
          !incoming && !control.request && <button type="button" disabled={busy||media.starting} onClick={()=>present([me])}><MonitorPlay size={18}/>{t('Share with teacher')}</button>}
      </div>
      {media.source && <p role="status">{media.outgoing?t('You’re sharing your screen with your teacher.'):t('Connecting to your teacher…')}</p>}
      {control.request && !media.source && !incoming && <div className="cs-confirm cs-request">
        <p>{t('Your teacher would like to see your screen. Choose what to share, or decline.')}</p>
        <button type="button" disabled={busy||media.starting} onClick={()=>present([me])}><MonitorPlay size={18}/>{t('Share with teacher')}</button>
        <button type="button" disabled={busy} onClick={()=>{stop();void studio.act({action:'decline',request:control.request,session});}}>{t('Decline')}</button>
      </div>}
      {incoming && <><button type="button" className="cs-stage" onClick={()=>setLarge(true)}><Screen stream={incoming} title={t('Teacher screen')}/><Maximize2 size={20}/></button>
        {large && <Sheet title={t('Teacher screen')} t={t} wide onClose={()=>setLarge(false)}><Screen stream={incoming} title={t('Teacher screen')} large/></Sheet>}</>}
      {control.paused?<div className="cs-confirm" role="status"><LockKeyhole size={19}/> {t('Your teacher paused classwork. You can still leave the class view.')}</div>:
        cue && hide!==control.cue && <div className="cs-line">
          <Link to={classroomLink(classId,path)} onClick={()=>setHide(control.cue)}>{t('Open teacher’s selection')}<ChevronRight size={16}/></Link>
          <button type="button" onClick={()=>setHide(control.cue)}>{t('Dismiss')}</button>
        </div>}
    </section>}
    {!control.paused && <Files studio={studio} teacher={false} ids={[]} t={t}/>}
  </>;
}

export function ClassSessionButton({studio,t}) {
  const {data,busy,act}=studio;
  const [confirm,setConfirm]=useState(false);
  const active=Boolean(data?.session);
  if (!data?.students) return null;
  return <>
    <button type="button" className="cs-session" data-active={active} disabled={busy}
      onClick={()=>active?setConfirm(data.session):act({action:'start'})}>
      {active?<Square size={15} fill="currentColor"/>:<Radio size={18}/>}
      {t(active?'End class':'Start class')}
    </button>
    {active && confirm===data.session && <Sheet title={t('End class')} t={t} onClose={()=>setConfirm(false)}>
      <p>{t('Stop sharing and release all classroom controls?')}</p>
      {studio.issue && <p role="alert">{t(studio.issue)}</p>}
      <div className="cs-line">
        <button type="button" onClick={()=>setConfirm(false)}>{t('Cancel')}</button>
        <button type="button" className="cs-danger" disabled={busy} onClick={async()=>{
          if (await act({action:'end',session:data.session})) setConfirm(false);
        }}>{t('End class')}</button>
      </div>
    </Sheet>}
  </>;
}

const hasActivity=student=>Object.values(student.usage).some(ms=>ms>0);

function Attendance({students,session,t}) {
  const [area,setArea]=useState('');
  const totals=new Map();
  const joined=students.filter(s=>(session>0 && s.online)||hasActivity(s));
  for (const s of students) for (const [key,ms] of Object.entries(s.usage)) {
    if (ms>0) totals.set(key,(totals.get(key)||0)+ms);
  }
  const sorted=[...totals.entries()].sort((a,b)=>b[1]-a[1]);
  const largest=sorted[0]?.[1] || 1;
  const time=ms=>Math.floor(ms/60000)+'m '+Math.floor(ms/1000)%60+'s';
  return <div className="cs-usage">
    <h3>{t('Students')} <small>{joined.length} / {students.length}</small></h3>
    <div className="cs-attended">
      {joined.filter(s=>!area||s.usage[area]>0).map(s=><div key={s.id}>
        <ClassPortrait person={s} t={t}/>
        <strong dir="auto">{s.name}</strong>
        {area && <small>{time(s.usage[area])}</small>}
      </div>)}
    </div>
    {!totals.size && <p>{t('No activity yet.')}</p>}
    {sorted.map(([key,ms])=><button type="button" key={key} aria-pressed={area===key}
        onClick={()=>setArea(area===key?'':key)}>
      <strong>{t(key)}</strong>
      <progress aria-label={t(key)} aria-valuetext={time(ms)} value={ms} max={largest}/>
      <span>{time(ms)}</span>
    </button>)}
    <p>{t('Time in this class while Visionary was visible. Other apps and tabs are private.')}</p>
  </div>;
}

function TeacherSession({studio,scope,client,classId,t,assignments,work,reload,overview,roster}) {
  const {data,busy,act,media,present,stop}=studio;
  const {students,session,groups}=data;
  const cache=useQueryClient();
  const [filter,setFilter]=useState('all');
  const [picked,select]=useState([]);
  const [choosing,choose]=useState(false);
  const [params]=useSearchParams();
  const direct=roster && students.find(s=>s.id===params.get('student'));
  const [mode,setMode]=useState(direct?'person':'');
  const [focus,setFocus]=useState(direct?.id);
  const [revision,setRevision]=useState(data.revision);
  const [name,setName]=useState('');
  const [editing,setEditing]=useState(null);
  const [working,setWorking]=useState(false);
  const [reviewError,setReviewError]=useState(false);
  const [opened,setOpened]=useState(false);
  const [list,setList]=useState(false);
  const group=groups.find(item=>item.id===filter);
  const active=students.filter(row=>row.online);
  const filterMenu=useRef(null);
  useEffect(()=>{
    const dismiss=e=>{
      const menu=filterMenu.current;
      if (!menu?.open || menu.contains(e.target)) return;
      menu.open=false;
    };
    document.addEventListener('pointerdown',dismiss);
    document.addEventListener('focusin',dismiss);
    return ()=>{
      document.removeEventListener('pointerdown',dismiss);
      document.removeEventListener('focusin',dismiss);
    };
  },[]);
  const shown=students.filter(s=>group?group.members.includes(s.id):filter==='online'?s.online:filter==='offline'?!s.online:
    filter==='screens'?media.streams.has(s.id):filter.startsWith('device:')?s.device===filter.slice(7):filter==='all');
  const selected=students.filter(s=>picked.includes(s.id));
  const person=students.find(s=>s.id===focus);
  const audience=focus?(person?[person]:[]):choosing?selected:shown;
  const ids=audience.map(s=>s.id);
  const connected=audience.filter(s=>s.online);
  const onlineIds=connected.map(row=>row.id);
  const incomingIds=onlineIds.filter(id=>media.streams.has(id));
  const inCall=new Set(data.calls?.map(row=>row.id));
  const requestIds=connected.filter(s=>!s.request && !inCall.has(s.id) && !media.streams.has(s.id)).map(s=>s.id);
  const who=person?.name || (audience.length===1?audience[0].name:
    group && !choosing?group.name+' · '+ids.length:ids.length+' '+t('Students'));
  const scoped=overview && filter==='all' && !choosing && !opened && !session;
  const visible=scoped?shown.slice(0,10):shown;
  const close=()=>{setMode('');setFocus(null);setReviewError(false);};
  const clear=()=>{choose(false);select([]);};
  function edit(g) {
    setRevision(data.revision);setEditing(g??null);
    setName(g?.name??'');
    select(g?.members??(person?[person.id]:picked));choose(true);setFocus(null);setMode('group');
  }
  function toggle(id) {select(old=>old.includes(id)?old.filter(item=>item!==id):[...old,id]);}
  async function saveGroup(remove=false) {
    const id=editing?.id??crypto.randomUUID();
    const result=await act({action:remove?'ungroup':'group',name,id,ids:selected.map(s=>s.id),revision});
    if (result) {setFilter(remove?'all':id);clear();close();}
  }
  async function control(command,destination) {
    const targets=command==='hide'?incomingIds:command==='request'?requestIds:onlineIds;
    if (targets.length && await act({action:'control',command,destination,session,ids:targets})) close();
  }
  async function removePerson() {
    if (!person || working) return;
    setWorking(true);
    try {
      const result=await client.revoke(classId,person.id,{commandId:crypto.randomUUID()});
      if (result.state!=='revoked') throw Error();
      await act({action:'pulse'});
      refreshClassMembership(scope,classId,cache);
      close();clear();reload();
    } catch {setReviewError(true);}
    finally {setWorking(false);}
  }
  const paused=connected.length>0 && connected.every(s=>s.paused);
  const muted=connected.length>0 && connected.every(s=>s.muted);
  const locked=busy || working;
  const noTarget=locked || !connected.length;
  function tool(Icon,label,run,disabled=locked,danger=false,caption=label) {
    return <button type="button" key={label} className={danger?'cs-danger':''} aria-label={t(label)} title={t(label)} disabled={disabled} onClick={run}>
      <Icon size={19} strokeWidth={1.8}/><span>{t(caption)}</span>
    </button>;
  }
  function controls(compact=false) {
    const action=(Icon,label,caption,run,disabled=noTarget,danger=false)=>
      tool(Icon,label,run,disabled,danger,compact?caption:label);
    const receiving=incomingIds.length;
    return <>
      {session>0 && <>
        {media.source?action(MonitorOff,'Stop sharing','Stop',()=>stop(),false,true):
          action(Eye,'Share screen','Share',()=>{close();void present(onlineIds);},noTarget||media.starting||receiving>0)}
        {action(paused?LockOpen:LockKeyhole,paused?'Resume classwork':'Pause classwork',paused?'Resume':'Pause',
          ()=>control(paused?'resume':'pause'))}
        {action(muted?Volume2:VolumeX,muted?'Restore class audio':'Mute class audio',muted?'Unmute':'Mute',
          ()=>control(muted?'unmute':'mute'))}
        {action(Presentation,'Open content','Open',()=>setMode('content'))}
        {(!connected.length || receiving<connected.length) && action(MonitorPlay,'Request screen','Request',
          ()=>control('request'),noTarget||!requestIds.length||media.starting)}
        {receiving>0 && action(MonitorOff,'Hide screen','Hide',()=>control('hide'))}
      </>}
      {(!session || person) && tool(UsersRound,'New group',()=>edit(),!students.length||locked)}
    </>;
  }
  function grid(rows,pick=false) {
    return <div className="cs-people" data-list={list && !pick && filter!=='screens'}>
      {rows.map(s=>{
        const selected=pick&&picked.includes(s.id);
        const stream=media.streams.get(s.id);
        return <button type="button" key={s.id} aria-pressed={pick?selected:undefined}
          onClick={()=>{if(pick) toggle(s.id);else {setFocus(s.id);setMode(stream?'screen':'person');}}}>
          <ClassPortrait person={s} active={selected} stream={!pick && stream} t={t}/>
          <strong dir="auto">{s.name}</strong>
          <small data-online={s.online}>{!s.online?t('Offline'):stream?t('Sharing'):s.paused?t('Paused'):s.muted?t('Muted'):s.declined?t('Declined'):s.request?t('Requested'):t(s.area||'Connected')}</small>
        </button>;
      })}
    </div>;
  }
  const groupEditor=mode==='group'||mode==='ungroup';
  const expanded=overview || roster || opened;
  const total=students.length;
  const filters=[
    ['all',t('All students'),total],['online',t('Connected'),active.length],
    ['offline',t('Offline'),total-active.length],
    ...(session?[['screens',t('Screens'),media.streams.size]]:[]),
    ...(roster?[...new Set(students.map(s=>s.device))].map(device=>['device:'+device,t(classroomDeviceName(device)),students.filter(s=>s.device===device).length]):[]),
    ...groups.map(g=>[g.id,g.name,g.members.length])
  ];
  const subject=filters.find(([id])=>id===filter)?.[1] || t('All students');
  const summary=session>0 || students.some(hasActivity);
  const collapseMenu=()=>{
    if (!filterMenu.current) return;
    filterMenu.current.open=false;
    filterMenu.current.querySelector('summary').focus();
  };
  useEffect(()=>{
    if ((!session && filter==='screens') || (!group && !['all','online','offline','screens'].includes(filter) && !filter.startsWith('device:'))) {
      setFilter('all');
    }
  },[filter,session,group]);
  const activeScreen=person && media.streams.get(person.id);
  const personView=mode==='person' || (mode==='screen' && !activeScreen);
  return <>
    <section className="cs-dashboard" aria-label={t('Class controls')}>
      {!overview && !roster && (session>0 || work || opened) && <div className="cs-line cs-compact">
        <button type="button" aria-expanded={opened} onClick={()=>setOpened(!opened)}>
          <UsersRound size={19}/>{t('Class controls')}{opened?<ChevronUp size={16}/>:<ChevronDown size={16}/>}
        </button>
        {work && <ClassSessionButton studio={studio} t={t}/>}
      </div>}
      {media.source && <div className="cs-line cs-broadcast" role="status">
        <strong>{media.outgoing?t('Sharing screen')+' · '+media.outgoing:t('Connecting…')}</strong>
        {!expanded && tool(MonitorOff,'Stop sharing',()=>stop(),false,true)}
      </div>}
      {expanded && <>
        <div className="cs-line cs-bar">
          {choosing ? <h2>{selected.length} {t('selected')}</h2> : total ? <details ref={filterMenu} className="cs-audience"
            onKeyDown={e=>{if (e.key==='Escape') collapseMenu();}}>
            <summary><h2 dir="auto">{subject}</h2><ChevronDown aria-hidden="true" size={17}/></summary>
            <div className="cs-menu">
              {filters.map(([id,label,count])=><button type="button" key={id} aria-pressed={filter===id} onClick={()=>{
                collapseMenu();setFilter(id);clear();
              }}>
                <span dir="auto">{label}</span><small>{count}</small>{filter===id && <Check size={16}/>}
              </button>)}
              {filter!=='screens' && tool(list?LayoutGrid:Rows3,list?'Grid view':'List view',()=>{collapseMenu();setList(!list);})}
              {summary && tool(ChartNoAxesColumn,'Class summary',()=>{collapseMenu();setMode('summary');})}
              {tool(UsersRound,'New group',()=>{collapseMenu();edit();})}
              {group && <button type="button" onClick={()=>{collapseMenu();edit(group);}}>{t('Edit group')}</button>}
            </div>
          </details> : <h2>{t('Students')}</h2>}
          {session>0 && total>0 && <div className="cs-live-tools" role="group" aria-label={t('Class controls')}>{controls(true)}</div>}
          <div className="cs-tools cs-actions">
            <button type="button" className="cs-files-open" onClick={()=>setMode('files')}>
              <FolderOpen size={19}/>{t('Files')}{data.files.length>0 && <small>{data.files.length}</small>}
            </button>
            {total>0 && <button type="button" onClick={()=>choosing?clear():choose(true)}>{t(choosing?'Done':'Select')}</button>}
          </div>
        </div>
        {choosing && <div className="cs-tools cs-pick">
          {tool(UsersRound,'New group',()=>edit(),!selected.length||locked)}
          <button type="button" onClick={()=>select(shown.map(s=>s.id))}>{t('Select all')}</button>
          <button type="button" disabled={!picked.length} onClick={()=>select([])}>{t('Clear')}</button>
        </div>}
        {visible.length?grid(visible,choosing):<p>{students.length?t('No matching students.'):t('No students yet')}</p>}
        {scoped && shown.length>visible.length && <button type="button" onClick={()=>setOpened(true)}>{t('Show all students')}</button>}
        {overview && !students.length && <Link to={classroomLink(classId,{tab:'roster'})}>{t('Invite students')}<ChevronRight size={16}/></Link>}
      </>}
    </section>
    {mode && <Sheet t={t} title={mode==='summary'?t('Class summary'):groupEditor?t(editing?'Edit group':'New group'):
      mode==='files'?t('Files'):mode==='content'?t('Open content'):mode==='remove'?t('Remove student'):person?.name||t('Students')}
      wide={Boolean(mode==='screen' && activeScreen)||groupEditor||mode==='summary'} onClose={()=>{if(!working){if(groupEditor) clear();close();}}}>
      {focus && !person && <p>{t('Student unavailable.')}</p>}
      {studio.issue && <p role="alert">{t(studio.issue)}</p>}
      {personView && person && <>
        {media.streams.has(person.id)?<button type="button" className="cs-stage" onClick={()=>setMode('screen')}>
          <Screen stream={media.streams.get(person.id)} title={person.name}/><Maximize2 size={18}/></button>:
          <ClassPortrait person={person} t={t}/>}
        <p>{t(person.online?'Connected':'Offline')} · {t(classroomDeviceName(person.device))}</p>
        <div className="cs-options">
          {controls()}
          {tool(FolderOpen,'Share file',()=>setMode('file'))}
          <Link to={classroomLink(classId,{tab:'review',learner:person.id})}><Check size={18}/>{t('Review submissions')}</Link>
          {tool(UserMinus,'Remove student',()=>setMode('remove'),locked,true)}
        </div>
      </>}
      {(mode==='files'||(mode==='file' && person)) && <Files dialog studio={studio} teacher ids={ids} who={who} t={t}/>}
      {mode==='screen' && activeScreen && <>
        <Screen stream={activeScreen} title={person.name} large/>
        <div className="cs-line">
          {tool(UsersRound,'Class controls',()=>setMode('person'))}
          {tool(MonitorOff,'Hide screen',()=>control('hide'),noTarget)}
        </div>
      </>}
      {mode==='remove' && person && <>
        <p>{person.name} · {t('Remove student')}</p>
        {reviewError && <p role="alert">{t('Could not update the classroom. Try again.')}</p>}
        {tool(UserMinus,'Confirm removal',removePerson,locked,true)}
      </>}
      {mode==='summary' && <Attendance students={students} session={session} t={t}/>}
      {mode==='content' && <div className="cs-choices">
        <p>{who} · {t('Students choose when to open the content.')}</p>
        {[['library',t('Library')],['assignments',t('Assignments')],...assignments.filter(a=>a.version && a.lifecycle?.released!==false && a.lifecycle?.state!=='archived').map(a=>[a.assignmentId,a.title])].map(([id,label])=>
          <button type="button" key={id} onClick={()=>control('open',id)} disabled={noTarget}>{label}<ChevronRight size={17}/></button>)}
      </div>}
      {mode==='group' && <>
        <input className="v-field" aria-label={t('Group name')} placeholder={t('Group name')} maxLength={54} value={name} onChange={e=>setName(e.target.value)}/>
        <div className="cs-line">
          <button type="button" onClick={()=>select(students.map(s=>s.id))}>{t('Select all')}</button>
          <span>{selected.length} {t('selected')}</span>
          <button type="button" onClick={()=>select([])}>{t('Clear')}</button>
        </div>
        {grid(students,true)}
        <div className="cs-line">
          {editing && tool(Trash2,'Delete group',()=>setMode('ungroup'),locked,true)}
          {tool(Check,'Save group',()=>saveGroup(),locked||!selected.length||!name.trim())}
        </div>
      </>}
      {mode==='ungroup' && <><p>{editing?.name} · {t('Students remain in this class.')}</p>
        {tool(Trash2,'Delete group',()=>saveGroup(true),locked,true)}</>}
    </Sheet>}
  </>;
}

// The route shell outlives the individual classroom tabs. Keep control of a
// pending picker or active presentation even when the next tab fails to load.
export function ScreenShareNotice({studio,hasRoom,t}) {
  const {media}=studio;
  if (!media.source && !media.starting || hasRoom && media.source) return null;
  return <div className="cs">
    <div className="cs-line cs-broadcast" role="status">
      <strong>{t(media.source?'Sharing screen':'Choose a screen to share')}</strong>
      <button type="button" className="cs-danger" onClick={()=>studio.stop()}>
        <MonitorOff size={18}/>{t(media.source?'Stop sharing':'Cancel')}
      </button>
    </div>
  </div>;
}

export default function ClassStudio({studio,teacher,t,...props}) {
  const {data,issue,act,busy}=studio;
  return <div className="cs" aria-label={t('Classroom')}>
    {issue && <div role="alert" className="cs-line"><span>{t(issue)}</span><button type="button" disabled={busy}
      onClick={async()=>{if (await act({action:'pulse'})) studio.setIssue('');}}><RotateCw size={16}/>{t('Retry')}</button></div>}
    {!issue && studio.screenIssue && <div role="alert" className="cs-line"><span>{t(studio.screenIssue)}</span>
      <button type="button" aria-label={t('Close')} onClick={studio.dismissScreenIssue}><X size={17}/></button>
    </div>}
    {data?.elsewhere?<div className="cs-line"><p>{t('Class controls are open on another device.')}</p>
      <button type="button" onClick={()=>act({action:'take'})}>{t('Use this device')}</button></div>
      :data && (teacher?<TeacherSession {...props} studio={studio} t={t}/>:<StudentSession {...props} studio={studio} t={t}/>)}
  </div>;
}
