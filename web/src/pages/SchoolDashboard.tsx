import { motion } from "framer-motion";
import { Activity, ArrowRight, BookOpenCheck, Check, CircleAlert, Copy, CreditCard, KeyRound, LoaderCircle, Power, School, ShieldCheck, Trash2, UserPlus, Users, X } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { NavLink } from "react-router-dom";
import { ApiError, apiRequest, postJson } from "../api/client";
import { useAuth } from "../context/AuthContext";
import { BillingLayout } from "../layouts/BillingLayout";
import "./SchoolDashboard.css";

interface SchoolSubscription { status: string; amountMinor: number; currency: string; startedAt: string | null; expiresAt: string | null; cancelAtPeriodEnd: number }
interface Workspace { id: string; schoolName: string; status: string; createdAt: string; subscription: SchoolSubscription | null; activeStudents: number; studentLimit: number; annualPriceNgn: number }
interface StudentSchool { workspaceId: string; schoolName: string; workspaceStatus: string; memberStatus: string }
interface SchoolStatus { role: "admin" | "student" | null; workspace?: Workspace | null; school?: StudentSchool }
interface Student { id: string; name: string; email: string; status: "active" | "inactive"; joinedAt: string; deactivatedAt: string | null; activityCount: number; lastActiveAt: string | null; progress: { activeDays: number; quiz: { answered: number; correct: number }; completedLessons: number } }
interface StudentsResponse { students: Student[]; workspace: Workspace }
interface SchoolActivity { id: string; activityType: string; details: Record<string, unknown>; createdAt: string; studentName: string; studentEmail: string }
interface ActivityResponse { activity: SchoolActivity[] }
interface CreatedStudent { name: string; email: string; temporaryPassword: string }

function formatDate(value: string | null | undefined): string {
  if (!value || !Number.isFinite(Date.parse(value))) return "Not set";
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium" }).format(new Date(value));
}

function formatMoney(value: number): string {
  return new Intl.NumberFormat("en-NG", { style: "currency", currency: "NGN", maximumFractionDigits: 0 }).format(value);
}

function activityTitle(type: string): string {
  const labels: Record<string, string> = {
    tutor: "Asked the AI tutor for help",
    practice: "Practised with a quiz",
    flashcards: "Reviewed flashcards",
    "study-progress-updated": "Updated study progress",
    "study-activity-recorded": "Studied today",
    "lesson-completed": "Completed a lesson",
  };
  return labels[type] || type.replaceAll("-", " ").replace(/^./, (letter) => letter.toUpperCase());
}

function activityDetail(details: Record<string, unknown>): string {
  const parts: string[] = [];
  for (const key of ["subject", "topic", "answered", "correct", "quizAnswered", "quizCorrect", "activeDayCount", "completedLessons", "day"]) {
    const value = details[key];
    if (typeof value === "string" && value.length && value.length <= 80) parts.push(key === "completedLessons" ? `${value} lessons` : value);
    else if (typeof value === "number" && Number.isFinite(value)) {
      if (key === "answered" || key === "quizAnswered") parts.push(`${value} questions`);
      else if (key === "correct" || key === "quizCorrect") parts.push(`${value} correct`);
      else if (key === "activeDayCount") parts.push(`${value} active days`);
      else if (key === "completedLessons") parts.push(`${value} lessons completed`);
      else parts.push(`${value} ${key}`);
    }
  }
  return parts.join(" · ");
}

function when(value: string): string {
  if (!Number.isFinite(Date.parse(value))) return "Recently";
  return new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

export function SchoolDashboard() {
  const { profile } = useAuth();
  const [status, setStatus] = useState<SchoolStatus | null>(null);
  const [students, setStudents] = useState<Student[]>([]);
  const [activity, setActivity] = useState<SchoolActivity[]>([]);
  const [schoolName, setSchoolName] = useState(profile?.organization?.accountCategory === "school" ? profile.organization.name : "");
  const [studentName, setStudentName] = useState("");
  const [studentEmail, setStudentEmail] = useState("");
  const [credentials, setCredentials] = useState<CreatedStudent | null>(null);
  const [copied, setCopied] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const load = useCallback(async () => {
    const next = await apiRequest<SchoolStatus>("/api/schools/status");
    setStatus(next);
    if (next.role === "admin" && next.workspace) {
      const [studentData, activityData] = await Promise.all([
        apiRequest<StudentsResponse>("/api/schools/students"),
        apiRequest<ActivityResponse>("/api/schools/activity"),
      ]);
      setStudents(studentData.students);
      setActivity(activityData.activity);
      setStatus({ role: "admin", workspace: studentData.workspace });
    }
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiRequest<SchoolStatus>("/api/schools/status").then(async (next) => {
      if (!active) return;
      setStatus(next);
      if (next.role === "admin" && next.workspace) {
        const [studentData, activityData] = await Promise.all([
          apiRequest<StudentsResponse>("/api/schools/students"),
          apiRequest<ActivityResponse>("/api/schools/activity"),
        ]);
        if (!active) return;
        setStudents(studentData.students);
        setActivity(activityData.activity);
        setStatus({ role: "admin", workspace: studentData.workspace });
      }
    }).catch((reason) => { if (active) setError(reason instanceof Error ? reason.message : "School portal could not be loaded."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [profile?.id]);

  const withBusy = async (key: string, action: () => Promise<void>) => {
    setBusy(key); setError(""); setSuccess("");
    try { await action(); }
    catch (reason) { setError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : "The request could not be completed."); }
    finally { setBusy(""); }
  };

  const createWorkspace = async (event: FormEvent) => {
    event.preventDefault();
    await withBusy("workspace", async () => {
      await postJson("/api/schools/workspace", { schoolName });
      setSchoolName("");
      await load();
      setSuccess("Your workspace is ready. Activate Premium Plus to add students.");
    });
  };

  const startCheckout = () => withBusy("checkout", async () => {
    const result = await postJson<{ authorizationUrl: string }>("/api/schools/checkout", {});
    window.location.assign(result.authorizationUrl);
  });

  const createStudent = async (event: FormEvent) => {
    event.preventDefault();
    await withBusy("student", async () => {
      const result = await postJson<{ student: { name: string; email: string }; temporaryPassword: string }>("/api/schools/students", { name: studentName, email: studentEmail });
      setCredentials({ name: result.student.name, email: result.student.email, temporaryPassword: result.temporaryPassword });
      setStudentName(""); setStudentEmail("");
      await load();
    });
  };

  const studentAction = (student: Student, action: "activate" | "deactivate") => withBusy(student.id, async () => {
    await postJson(`/api/schools/students/${student.id}/access`, { action });
    await load();
  });

  const resetPassword = (student: Student) => withBusy(student.id, async () => {
    const result = await postJson<{ temporaryPassword: string }>(`/api/schools/students/${student.id}/reset-password`, {});
    setCredentials({ name: student.name, email: student.email, temporaryPassword: result.temporaryPassword });
    setCopied(false);
  });

  const removeStudent = (student: Student) => withBusy(student.id, async () => {
    if (!window.confirm(`Remove ${student.name} from this school? Their Cognify account and learning records will remain.`)) return;
    await apiRequest(`/api/schools/students/${student.id}`, { method: "DELETE" });
    setSuccess(`${student.name} no longer has access through this school.`);
    await load();
  });

  const copyCredentials = async () => {
    if (!credentials) return;
    await navigator.clipboard.writeText(`Name: ${credentials.name}\nEmail: ${credentials.email}\nTemporary password: ${credentials.temporaryPassword}`);
    setCopied(true);
  };

  if (loading) return <BillingLayout eyebrow="School portal" title="Your school workspace" description="Manage student access and follow learning activity."><div className="billing-loading"><LoaderCircle className="loading-spinner" size={20} />Loading school workspace</div></BillingLayout>;

  if (status?.role === "student" && status.school) {
    const active = status.school.memberStatus === "active" && status.school.workspaceStatus === "active";
    return (
      <BillingLayout eyebrow="School portal" title={status.school.schoolName} description="Your school-managed learning account.">
        <motion.section className="school-student-panel glass-surface" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}>
          <span className={`school-status-icon ${active ? "is-active" : "is-paused"}`}>{active ? <Check size={23} /> : <CircleAlert size={23} />}</span>
          <p className="eyebrow">Student access</p><h2>{active ? "You’re all set to learn" : "School access is paused"}</h2>
          <p>{active ? `Your account is connected to ${status.school.schoolName}. Your progress is shared with your school administrator.` : "Ask your school administrator to restore access to the Premium Plus workspace."}</p>
          <div className="school-student-status-row"><span>Account<strong>{status.school.memberStatus}</strong></span><span>Workspace<strong>{status.school.workspaceStatus}</strong></span></div>
          {!active && <NavLink className="button-secondary" to="/">Return to your study space<ArrowRight size={15} /></NavLink>}
        </motion.section>
      </BillingLayout>
    );
  }

  const workspace = status?.role === "admin" ? status.workspace || null : null;
  const paid = workspace?.status === "active";
  return (
    <BillingLayout eyebrow="School portal" title={workspace?.schoolName || "Your school workspace"} description="Manage student access and follow learning activity from one clear view.">
      {error && <p className="billing-message is-error" role="alert">{error}</p>}
      {success && <p className="school-success-message" role="status"><Check size={15} />{success}</p>}
      {!workspace ? (
        profile?.accountType !== "school_admin" ? (
          <section className="school-setup-card glass-surface"><span className="school-feature-icon"><School size={21} /></span><p className="eyebrow">For schools and organisations</p><h2>Set up a school administrator account</h2><p>School workspaces are created from a verified school administrator account. Sign out and choose that account type when you create your administrator login.</p><NavLink className="button-secondary" to="/settings">Back to settings<ArrowRight size={15} /></NavLink></section>
        ) : (
          <section className="school-setup-card glass-surface"><span className="school-feature-icon"><School size={21} /></span><p className="eyebrow">Get started</p><h2>Create your school workspace</h2><p>Start with your school or organisation name. You can activate the annual plan before adding student accounts.</p>
            <form className="school-setup-form" onSubmit={createWorkspace}><label htmlFor="school-name">School or organisation name</label><input id="school-name" value={schoolName} onChange={(event) => setSchoolName(event.target.value)} maxLength={100} required placeholder="e.g. Greenfield Academy" /><button className="button-primary" disabled={busy === "workspace"}>{busy === "workspace" ? <LoaderCircle size={16} className="loading-spinner" /> : <School size={16} />}Create workspace</button></form>
          </section>
        )
      ) : (
        <div className="school-dashboard-grid">
          <section className="school-hero glass-surface">
            <div className="school-hero-heading"><span className="school-feature-icon"><School size={20} /></span><div><p className="eyebrow">Premium Plus workspace</p><h2>{workspace.schoolName}</h2></div><span className={`school-workspace-status ${paid ? "is-active" : ""}`}>{workspace.status}</span></div>
            <div className="school-kpis"><article><Users size={17} /><span>Active students<strong>{workspace.activeStudents} / {workspace.studentLimit}</strong></span></article><article><CreditCard size={17} /><span>Annual plan<strong>{formatMoney(workspace.annualPriceNgn)} / year</strong></span></article><article><ShieldCheck size={17} /><span>{workspace.subscription?.cancelAtPeriodEnd ? "Access through" : "Renewal date"}<strong>{formatDate(workspace.subscription?.expiresAt)}</strong></span></article></div>
            {!paid && <div className="school-activate-row"><div><strong>Activate Premium Plus</strong><span>Secure annual checkout for up to 50 active students.</span></div><button type="button" className="button-primary" onClick={startCheckout} disabled={busy === "checkout"}>{busy === "checkout" ? <LoaderCircle size={15} className="loading-spinner" /> : <CreditCard size={15} />}Start school checkout</button></div>}
          </section>

          {paid && <section className="school-create-card glass-surface">
            <div className="school-section-heading"><span className="school-feature-icon"><UserPlus size={18} /></span><div><p className="eyebrow">Student accounts</p><h2>Add a student</h2></div></div>
            <p className="school-section-copy">A temporary password is shown once after creation. Share it directly and ask the student to change it at first sign-in.</p>
            <form className="school-create-form" onSubmit={createStudent}><label>Name<input value={studentName} onChange={(event) => setStudentName(event.target.value)} maxLength={40} required placeholder="Student name" /></label><label>Email<input type="email" value={studentEmail} onChange={(event) => setStudentEmail(event.target.value)} maxLength={254} required placeholder="student@example.com" /></label><button type="submit" className="button-primary" disabled={busy === "student" || workspace.activeStudents >= workspace.studentLimit}>{busy === "student" ? <LoaderCircle size={15} className="loading-spinner" /> : <UserPlus size={15} />}Add student</button></form>
            {workspace.activeStudents >= workspace.studentLimit && <p className="school-capacity-note">The workspace has reached its active student limit.</p>}
            {credentials && <div className="school-credentials"><div className="school-credentials-heading"><KeyRound size={16} /><strong>Share these sign-in details securely</strong><button type="button" aria-label="Dismiss temporary credentials" onClick={() => { setCredentials(null); setCopied(false); }}><X size={15} /></button></div><span>{credentials.name} · {credentials.email}</span><code>{credentials.temporaryPassword}</code><button type="button" className="button-secondary school-copy-button" onClick={() => void copyCredentials()}>{copied ? <Check size={14} /> : <Copy size={14} />}{copied ? "Copied" : "Copy credentials"}</button><small>This temporary password is only shown in this view. The student will be asked to replace it.</small></div>}
          </section>}

          <section className="school-students-card glass-surface">
            <div className="school-section-heading"><span className="school-feature-icon"><Users size={18} /></span><div><p className="eyebrow">Workspace roster</p><h2>Students <span>{students.length}</span></h2></div></div>
            {!students.length ? <div className="school-empty">{paid ? "Add a student to start seeing learning progress here." : "Activate Premium Plus to create student accounts."}</div> : <div className="school-table-wrap"><table className="school-students-table"><thead><tr><th>Student</th><th>Email</th><th>Status</th><th>Quizzes</th><th>Lessons</th><th>Active days</th><th>Last active</th><th>Actions</th></tr></thead><tbody>
              {students.map((student) => <tr key={student.id}><td><strong>{student.name}</strong></td><td>{student.email}</td><td><span className={`school-member-pill ${student.status === "active" ? "is-active" : ""}`}>{student.status}</span></td><td>{student.progress.quiz.answered ? `${student.progress.quiz.correct} / ${student.progress.quiz.answered}` : "—"}</td><td>{student.progress.completedLessons}</td><td>{student.progress.activeDays}</td><td>{formatDate(student.lastActiveAt)}</td><td><div className="school-row-actions"><button type="button" title={student.status === "active" ? "Deactivate account" : "Activate account"} aria-label={`${student.status === "active" ? "Deactivate" : "Activate"} ${student.name}`} disabled={busy === student.id} onClick={() => void studentAction(student, student.status === "active" ? "deactivate" : "activate")}>{busy === student.id ? <LoaderCircle size={14} className="loading-spinner" /> : <Power size={14} />}</button><button type="button" title="Reset password" aria-label={`Reset password for ${student.name}`} disabled={busy === student.id} onClick={() => void resetPassword(student)}><KeyRound size={14} /></button><button type="button" title="Remove from school" aria-label={`Remove ${student.name} from school`} disabled={busy === student.id} onClick={() => void removeStudent(student)}><Trash2 size={14} /></button></div></td></tr>)}
            </tbody></table></div>}
          </section>

          <section className="school-activity-card glass-surface">
            <div className="school-section-heading"><span className="school-feature-icon"><Activity size={18} /></span><div><p className="eyebrow">Recent learning</p><h2>Activity feed</h2></div></div>
            {!activity.length ? <div className="school-empty">Student learning activity will appear here.</div> : <div className="school-activity-list">{activity.slice(0, 30).map((item) => <article className="school-activity-row" key={item.id}><span className="school-activity-mark"><BookOpenCheck size={15} /></span><div><strong>{item.studentName}</strong><p>{activityTitle(item.activityType)}</p>{activityDetail(item.details) && <small>{activityDetail(item.details)}</small>}</div><time dateTime={item.createdAt}>{when(item.createdAt)}</time></article>)}</div>}
          </section>
        </div>
      )}
    </BillingLayout>
  );
}
