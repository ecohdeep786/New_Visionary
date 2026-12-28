import WorkspaceEmptyState from '@/components/dashboard/WorkspaceEmptyState';
import WorkspaceIntro from '@/components/dashboard/WorkspaceIntro';
import SpotIllustration from '@/components/landing/SpotIllustration';
import { primaryWorkspaceCopy } from '@/lib/primaryWorkspaceCopy';
import OrganizationCurriculum from './OrganizationCurriculum';
import { useCallback, useEffect, useState, useRef } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, BarChart3, BookOpen, CheckCircle2, GraduationCap, Send, UserPlus, Users } from "lucide-react";
import { base44 } from "../../api/base44Client";
import { useAuth } from "@/lib/AuthContext";
import { useThemeColor } from "@/hooks/useThemeColor";
import FamilyProgress from "../../components/dashboard/FamilyProgress";
import Connections from "./Connections";
import OrganizationEvidencePanel from "../../components/dashboard/OrganizationEvidencePanel";
import {useWorkspace} from '@/hooks/useWorkspace';
import {organizationAccess} from '../../services/workspaceService';

const inputClass = "mt-2 h-11 w-full rounded-xl border border-[#6e6e73] bg-white px-3 text-sm font-normal text-[#1d1d1f] outline-none focus:border-[var(--v-action)] focus:ring-1 focus:ring-[var(--v-action)]";
const primaryClass = "inline-flex min-h-10 items-center justify-center gap-2 rounded-full px-5 py-2.5 text-sm font-medium text-white disabled:cursor-not-allowed disabled:opacity-60";
const pageClass = "v-page";
const announceChange = () => window.dispatchEvent(new CustomEvent("visionary:workspace-change"));
const normalize = (value) => value?.trim().toLowerCase() || "";

function WorkspaceHeader({ eyebrow, title, description, action }) {
 const {data}=useWorkspace();const copy=primaryWorkspaceCopy(data?.preferences.interfaceLocale||'en');
  return <WorkspaceIntro icon={eyebrow === 'Family' ? Users : eyebrow === 'Teaching' ? BookOpen : GraduationCap} eyebrow={copy(eyebrow)} title={copy(title)} description={copy(description)}>{action}</WorkspaceIntro>;
}

function EmptyWorkspace({ icon: Icon, title, description, action }) {
 const {data}=useWorkspace();const copy=primaryWorkspaceCopy(data?.preferences.interfaceLocale||'en');
  return <section className="v-card"><WorkspaceEmptyState illustration={Icon === BarChart3 ? "research" : "handshake"} title={copy(title)} description={copy(description)}>{action}</WorkspaceEmptyState></section>;
}

function LoadState({ loading, error, retry }) {
 const {data}=useWorkspace();const copy=primaryWorkspaceCopy(data?.preferences.interfaceLocale||'en');
  if (loading) return <p className="py-6 text-sm text-[#6e6e73]" role="status">{copy("Loading your workspace…")}</p>;
  if (error) return <div className="rounded-xl border border-[#6e6e73] bg-[#fce8e6] p-4 text-sm text-[#b3261e]" role="alert">{copy(error)}<button type="button" onClick={retry} className="ml-3 font-medium underline">{copy("Try again")}</button></div>;
  return null;
}

function ParentChildWorkspace({ user, accent }) {
  const [links, setLinks] = useState([]);
  const [childName, setChildName] = useState(user?.child_name || "");
  const [childEmail, setChildEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [changingId, setChangingId] = useState(null);
  const load = useCallback(async () => {
    if (!user?.email) return;
    setError("");
    try { setLinks(await base44.entities.FamilyLink.filter({ parent_email: user.email })); }
    catch { setError("Your connections couldn’t be loaded."); }
    finally { setLoading(false); }
  }, [user?.email]);

  useEffect(() => {
    load();
    window.addEventListener("visionary:workspace-change", load);
    window.addEventListener("storage", load);
    return () => { window.removeEventListener("visionary:workspace-change", load); window.removeEventListener("storage", load); };
  }, [load]);

  const requestConnection = async (event) => {
    event.preventDefault();
    if (saving || !childName.trim() || !childEmail.trim()) return;
    const email = normalize(childEmail);
    setNotice("");
    if (email === normalize(user.email)) { setNotice("Use your child’s account email, which must be different from your own."); return; }
    setSaving(true);
    try {
      const existing = await base44.entities.FamilyLink.filter({ parent_email: user.email, child_email: email });
      if (existing.some((link) => ["pending", "active"].includes(link.status))) { setNotice("You already have an active connection or pending request for this email."); return; }
      await base44.entities.FamilyLink.create({ parent_email: user.email, parent_name: user.full_name || "Parent", child_name: childName.trim(), child_email: email, status: "pending" });
      setChildEmail("");
      setNotice("Request saved. Your child can accept in Connections when signed in on this browser. No email has been sent.");
      announceChange();
    } catch { setNotice("We couldn’t save this request. Please try again."); }
    finally { setSaving(false); }
  };

  const removeConnection = async (link) => {
    setChangingId(link.id);
    setNotice("");
    try {
      await base44.entities.FamilyLink.update(link.id, { status: link.status === "active" ? "revoked" : "cancelled" });
      setNotice(link.status === "active" ? "Connection removed. Shared progress is no longer available." : "Request cancelled.");
      announceChange();
    } catch { setNotice("We couldn’t update this connection. Please try again."); }
    finally { setChangingId(null); }
  };

  const visibleLinks = links.filter((link) => !["cancelled", "revoked"].includes(link.status));
  return <div className={pageClass}>
    <WorkspaceHeader eyebrow="Family" title="Your children" description="Connect a child’s account and follow the learning progress they choose to share." />
    <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
      <form onSubmit={requestConnection} className="rounded-2xl border border-[var(--v-border)] bg-white p-6">
        <div className="flex items-center gap-3"><UserPlus className="h-5 w-5" style={{ color: accent }} /><h2 className="text-base font-medium text-[#1d1d1f]">Request a connection</h2></div>
        <div className="mt-6 grid gap-4"><label className="text-sm font-medium text-[#1d1d1f]">Child’s name<input required maxLength={80} autoComplete="off" value={childName} onChange={(event) => setChildName(event.target.value)} placeholder="First name" className={inputClass} /></label><label className="text-sm font-medium text-[#1d1d1f]">Child’s Visionary email<input required type="email" maxLength={254} autoComplete="off" value={childEmail} onChange={(event) => setChildEmail(event.target.value)} placeholder="student@example.com" className={inputClass} /></label></div>
        <button type="submit" disabled={saving || loading || !!error || !childName.trim() || !childEmail.trim()} className={"mt-6 " + primaryClass} style={{ backgroundColor: accent }}><Send className="h-4 w-4" />{saving ? "Saving…" : "Request connection"}</button>
        {notice && <p className="mt-3 text-sm leading-relaxed text-[#6e6e73]" role="status">{notice}</p>}
      </form>
      <aside className="v-role-permission rounded-2xl border border-[var(--v-border)] bg-[#ffffff] p-6"><div className="flex items-center gap-4"><SpotIllustration subject="handshake" className="v-role-permission-art" /><h2 className="text-base font-medium text-[#1d1d1f]">Their learning. Their permission.</h2></div><ol className="mt-5 space-y-4 text-sm leading-relaxed text-[#6e6e73]"><li className="flex gap-3"><span className="font-medium text-[#1d1d1f]">1.</span> Request a connection with their Visionary email.</li><li className="flex gap-3"><span className="font-medium text-[#1d1d1f]">2.</span> Your child accepts or declines in Connections.</li><li className="flex gap-3"><span className="font-medium text-[#1d1d1f]">3.</span> An accepted connection shares subjects and study activity. Private questions and conversations stay private.</li></ol><p className="mt-5 border-t border-[var(--v-border)] pt-4 text-xs leading-relaxed text-[#6e6e73]">Connections currently work between accounts saved in this browser. Cross-device requests will be available when account sync is connected.</p></aside>
    </div>
    <section><h2 className="mb-4 text-lg font-medium text-[#1d1d1f]">Connections</h2><LoadState loading={loading} error={error} retry={load} />{!loading && !error && (visibleLinks.length === 0 ? <EmptyWorkspace icon={GraduationCap} title="No child connected yet" description="Start with a connection request. Progress appears only after your child accepts." /> : <div className="overflow-hidden rounded-2xl border border-[var(--v-border)] bg-white">{visibleLinks.map((link) => <div key={link.id} className="flex flex-wrap items-center gap-3 border-b border-[var(--v-border)] px-5 py-5 last:border-b-0"><div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#eef5ff] text-sm font-medium text-[#0071e3]">{link.child_name?.charAt(0)?.toUpperCase() || "C"}</div><div className="min-w-0 flex-1"><p className="text-sm font-medium text-[#1d1d1f]">{link.child_name}</p><p className="truncate text-xs text-[#6e6e73]">{link.child_email}</p></div><span className={"rounded-full px-3 py-1 text-xs font-medium " + (link.status === "active" ? "bg-[#e6f4ea] text-[#137333]" : "bg-[var(--v-border)] text-[#6e6e73]")}>{link.status === "active" ? "Connected" : link.status === "declined" ? "Declined" : "Awaiting acceptance"}</span>{["active", "pending"].includes(link.status) && <button type="button" disabled={changingId === link.id} onClick={() => removeConnection(link)} className="rounded-xl px-2 py-2 text-xs font-medium text-[#6e6e73] hover:bg-[var(--v-border)] disabled:opacity-50" aria-label={(link.status === "active" ? "Disconnect " : "Cancel request for ") + link.child_name}>{changingId === link.id ? "Saving…" : link.status === "active" ? "Disconnect" : "Cancel"}</button>}</div>)}</div>)}</section>
    {!loading && !error && <FamilyProgress links={links} accent={accent} />}
  </div>;
}


function MetricsWorkspace({ user, area, accent }) {
  const {ctx,revision,data:workspaceData}=useWorkspace();const copy=primaryWorkspaceCopy(workspaceData?.preferences.interfaceLocale||'en');const sequenceRef=useRef(0);
  const [data, setData] = useState({ classes: [], people: [], assignments: [], enrollments: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const teaching = area === "insights";
  const load = useCallback(async () => {
    const sequence=++sequenceRef.current;setLoading(true);setData({classes:[],people:[],assignments:[],enrollments:[]});setError("");
    try {
      const classes = await base44.entities.Classroom.filter(teaching ? { teacher_email: user.email } : { organization_email: user.email });
      if(sequence!==sequenceRef.current)return;
      const [assignmentsByClass, enrollmentsByClass, people] = await Promise.all([
        Promise.all(classes.map((classroom) => base44.entities.Assignment.filter({ class_id: classroom.id }))),
        Promise.all(classes.map((classroom) => base44.entities.Enrollment.filter({ class_id: classroom.id }))),
        teaching ? Promise.resolve([]) : base44.entities.OrganizationInvite.filter({ organization_email: user.email }),
      ]);
      if(sequence!==sequenceRef.current)return;
      setData({ classes, assignments: assignmentsByClass.flat(), enrollments: enrollmentsByClass.flat().filter((entry) => entry.status === "active"), people: people.filter((person) => person.status === "active") });
    } catch { if(sequence!==sequenceRef.current)return;setError("Your report couldn’t be loaded. Please try again."); }
    finally { if(sequence===sequenceRef.current)setLoading(false); }
  }, [teaching, user.email,ctx?.personId,ctx?.workspaceId,revision]);
  useEffect(() => {
    load();
    window.addEventListener("visionary:workspace-change", load);
    return () => {sequenceRef.current++;window.removeEventListener("visionary:workspace-change", load);};
  }, [load]);
  const studentCount = new Set(data.enrollments.map((entry) => entry.student_email).filter(Boolean)).size;
  const metrics = [{ label: teaching ? "Your classes" : "Linked classes", value: data.classes.length, icon: BookOpen }, { label: teaching ? "Connected students" : "Connected people", value: teaching ? studentCount : data.people.length, icon: Users }, { label: "Class assignments", value: data.assignments.length, icon: CheckCircle2 }];
  return <div className={pageClass}>
    <WorkspaceHeader eyebrow={teaching ? "Teaching" : "Organization"} title={teaching ? "Teaching insights" : "Institution analytics"} description={teaching ? "An overview of your classes, connected learners, and teaching workload." : "A focused view of your institution’s roster and explicitly linked classrooms."} />
    <LoadState loading={loading} error={error} retry={load} />
    {!loading && !error && <><dl className="v-role-metrics grid gap-4 sm:grid-cols-3">{metrics.map((metric) => { const Icon = metric.icon; return <div key={metric.label} className="v-card"><dt className="flex items-center gap-3 text-sm text-[#6e6e73]"><Icon className="h-5 w-5 shrink-0" style={{ color: accent }} aria-hidden="true" />{copy(metric.label)}</dt><dd className="mt-4 text-3xl font-medium tabular-nums text-[#1d1d1f]">{metric.value}</dd></div>; })}</dl>{!teaching && <OrganizationEvidencePanel/>}{data.classes.length > 0 ? <section><h2 className="mb-4 text-lg font-medium text-[#1d1d1f]">{copy("Class overview")}</h2><div tabIndex={0} role="region" aria-label={copy("Class overview")} className="overflow-x-auto rounded-2xl border border-[var(--v-border)]"><table className="w-full min-w-[480px] text-left text-sm"><thead className="bg-[#ffffff] text-[#6e6e73]"><tr><th scope="col" className="px-5 py-4 font-medium">{copy("Class")}</th><th scope="col" className="px-5 py-4 font-medium">{copy("Students")}</th><th scope="col" className="px-5 py-4 font-medium">{copy("Assignments")}</th></tr></thead><tbody>{data.classes.map((classroom) => <tr key={classroom.id} className="border-t border-[var(--v-border)]"><th scope="row" className="px-5 py-4 font-medium text-[#1d1d1f]">{teaching ? <Link className="v-role-class-link inline-flex items-center gap-2" to={`/dashboard/class/${encodeURIComponent(classroom.id)}`}>{classroom.name || classroom.title || copy("Untitled class")}<ArrowRight size={16} aria-hidden="true" className="shrink-0" /></Link> : classroom.name || classroom.title || copy("Untitled class")}</th><td className="px-5 py-4 text-[#6e6e73]">{new Set(data.enrollments.filter((entry) => entry.class_id === classroom.id).map(entry=>entry.student_email).filter(Boolean)).size}</td><td className="px-5 py-4 text-[#6e6e73]">{data.assignments.filter((item) => item.class_id === classroom.id).length}</td></tr>)}</tbody></table></div></section> : <EmptyWorkspace icon={BarChart3} title={teaching ? "Insights start with a class" : "No linked classrooms yet"} description={teaching ? "Create a class and share its join code. Learner and assignment totals appear here as you teach." : "Roster drafts do not create classroom access. Only classes explicitly linked to your institution will contribute to this report."} action={<Link to={teaching ? "/dashboard/classes" : "/dashboard/people"} className={primaryClass} style={{ backgroundColor: accent }}>{copy(teaching ? "Go to classes" : "Manage people")}<ArrowRight className="h-4 w-4" aria-hidden="true" /></Link>} />}</>}
  </div>;
}

export default function RoleWorkspace({ area }) {
  const { user } = useAuth();
  const {ctx}=useWorkspace();
  const themeColor = useThemeColor();
  const role = user?.identity;
  if (area === "child" && role === "parent") return <ParentChildWorkspace user={user} accent={themeColor.accent} />;
  if (area === "people" && role === "organization") return <Connections />;
  const policy=role==='organization'&&ctx?organizationAccess(ctx):null;
  const organizationUser=policy?{...user,email:policy.organizationEmail}:user;
  if (area === "curriculum" && role === "organization") return <OrganizationCurriculum key={ctx?.personId+':'+ctx?.workspaceId}/>;
  if (area === "analytics" && role === "organization") return policy.permissions.includes('academic')?<MetricsWorkspace key={ctx?.personId+':'+ctx?.workspaceId} user={organizationUser} area={area} accent={themeColor.accent} />:<div className="v-page"><h1 className="v-title">Aggregate insights</h1><OrganizationEvidencePanel/></div>;
  if (area === "insights" && role === "teacher") return <MetricsWorkspace user={user} area={area} accent={themeColor.accent} />;
  return <div className={pageClass}><EmptyWorkspace icon={BookOpen} title="This workspace is not available" description="Choose a section that matches your Visionary role." action={<Link to="/dashboard/home" className="text-sm font-medium text-[var(--v-action)] hover:underline">Return to dashboard</Link>} /></div>;
}
