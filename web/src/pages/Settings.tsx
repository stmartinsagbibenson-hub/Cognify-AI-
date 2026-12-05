import { AnimatePresence, motion } from "framer-motion";
import { Check, CheckCircle2, Moon, Palette, Save, Sun, UserRound, X } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { useAuth } from "../context/AuthContext";
import { useTheme, type ThemeMode } from "../context/ThemeContext";
import { subjectGroups } from "../data/subjects";
import "./Settings.css";

type SettingsTab = "preferences" | "appearance";

const themes: Array<{ value: ThemeMode; label: string; detail: string; icon: typeof Sun }> = [
  { value: "light", label: "Light", detail: "Frosted white and soft blue", icon: Sun },
  { value: "dark", label: "Dark", detail: "Quiet navy glass", icon: Moon },
];

export function Settings() {
  const { profile, updateProfile } = useAuth();
  const { mode, setMode } = useTheme();
  const [tab, setTab] = useState<SettingsTab>("preferences");
  const [name, setName] = useState(profile?.name || "");
  const [level, setLevel] = useState(profile?.level || "simple");
  const [subjects, setSubjects] = useState<string[]>(profile?.subjects || []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!profile) return;
    setName(profile.name);
    setLevel(profile.level);
    setSubjects(profile.subjects);
  }, [profile?.id, profile?.name, profile?.level, profile?.subjects]);

  const toggleSubject = (subject: string) => {
    setSubjects((current) => current.includes(subject)
      ? current.filter((item) => item !== subject)
      : [...current, subject]);
    setError("");
    setNotice("");
  };

  const savePreferences = async (event: FormEvent) => {
    event.preventDefault();
    setError("");
    setNotice("");
    const cleanName = name.trim();
    if (!cleanName || cleanName.length > 40) {
      setError("Enter a name between 1 and 40 characters.");
      return;
    }
    if (!subjects.length) {
      setError("Choose at least one subject to continue.");
      return;
    }
    setBusy(true);
    try {
      await updateProfile({ name: cleanName, level, subjects });
      setNotice("Your preferences are saved.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Your preferences could not be saved.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div className="settings-page" initial={{ opacity: 0, y: 9 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <header className="settings-heading"><span className="settings-heading-icon"><UserRound size={19} /></span><div><p className="eyebrow">Your Cognify profile</p><h1>My Account</h1><p>Manage your profile, learning preferences, and appearance.</p></div></header>

      <div className="settings-layout">
        <nav className="settings-tabs glass-surface" aria-label="Settings sections">
          <button type="button" className={tab === "preferences" ? "selected" : ""} onClick={() => setTab("preferences")}><UserRound size={17} /><span>Preferences</span>{tab === "preferences" && <Check size={15} />}</button>
          <button type="button" className={tab === "appearance" ? "selected" : ""} onClick={() => setTab("appearance")}><Palette size={17} /><span>Appearance</span>{tab === "appearance" && <Check size={15} />}</button>
        </nav>

        <AnimatePresence mode="wait">
          {tab === "preferences" ? (
            <motion.form key="preferences" className="settings-panel glass-surface" onSubmit={savePreferences} initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.18 }}>
              <div className="settings-panel-heading"><div><p className="eyebrow">Your profile</p><h2>Learning preferences</h2></div></div>
              <section className="settings-account-summary" aria-label="Account type and organization profile">
                <div><span>Account type</span><strong>{profile?.accountCategory === "school" ? "School" : profile?.accountCategory === "business" ? "Business" : "Personal / Individual"}</strong></div>
                {profile?.organization && <>
                  <div><span>Organization</span><strong>{profile.organization.name}</strong></div>
                  <div><span>{profile.organization.accountCategory === "school" ? "School type" : "Business type"}</span><strong>{profile.organization.type}</strong></div>
                  <div><span>Organization email</span><strong>{profile.organization.email}</strong></div>
                  {profile.organization.location && <div><span>Location</span><strong>{profile.organization.location}</strong></div>}
                  <div><span>Contact phone</span><strong>{profile.organization.contactPhone}</strong></div>
                </>}
              </section>
              <div className="settings-field-grid">
                <label className="settings-field">Display name<input value={name} onChange={(event) => { setName(event.target.value); setNotice(""); }} maxLength={40} autoComplete="name" /></label>
                <label className="settings-field">Tutor explanation style<select value={level} onChange={(event) => { setLevel(event.target.value); setNotice(""); }}><option value="simple">Simple — clear and step by step</option><option value="balanced">Balanced — helpful detail</option><option value="deep">Deep — explore the full idea</option></select></label>
              </div>
              <div className="subject-preferences-heading"><div><p className="eyebrow">Your subjects</p><h3>What are you studying?</h3></div><span>{subjects.length} selected</span></div>
              <div className="subject-group-list">
                {subjectGroups.map((group) => <fieldset className="subject-group" key={group.name}><legend>{group.name}</legend><div className="subject-chip-grid">{group.subjects.map((subject) => <label className={`subject-option${subjects.includes(subject) ? " selected" : ""}`} key={subject}><input type="checkbox" checked={subjects.includes(subject)} onChange={() => toggleSubject(subject)} /><span>{subject}</span>{subjects.includes(subject) && <Check size={13} />}</label>)}</div></fieldset>)}
              </div>
              <div className="settings-save-row">
                <div className="settings-feedback" aria-live="polite">{error && <p className="settings-feedback-error"><X size={15} />{error}</p>}{notice && <p className="settings-feedback-success"><CheckCircle2 size={15} />{notice}</p>}</div>
                <button type="submit" className="button-primary settings-save-button" disabled={busy}><Save size={16} />{busy ? "Saving…" : "Save preferences"}</button>
              </div>
            </motion.form>
          ) : (
            <motion.section key="appearance" className="settings-panel glass-surface" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -8 }} transition={{ duration: 0.18 }}>
              <div className="settings-panel-heading"><div><p className="eyebrow">Your atmosphere</p><h2>Appearance</h2></div><span className="settings-live-tag"><span />Live preview</span></div>
              <p className="settings-panel-copy">Choose the light or dark study space that feels comfortable. Your choice is saved for this account.</p>
              <div className="theme-choice-grid" role="radiogroup" aria-label="Color theme">
                {themes.map(({ value, label, detail, icon: Icon }) => <button type="button" role="radio" aria-checked={mode === value} className={`theme-choice ${mode === value ? "selected" : ""}`} key={value} onClick={() => setMode(value)}><span className="theme-choice-icon"><Icon size={19} /></span><strong>{label}</strong><span>{detail}</span>{mode === value && <span className="theme-choice-check"><Check size={13} /></span>}</button>)}
              </div>
              <div className="brand-accent-note"><span aria-hidden="true" /><p>Electric blue highlights stay consistent across both themes.</p></div>
              <p className="appearance-footnote"><CheckCircle2 size={15} />Your appearance is saved automatically for your account.</p>
            </motion.section>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
