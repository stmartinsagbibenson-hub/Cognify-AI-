import { AnimatePresence, motion } from "framer-motion";
import { BookOpen, CalendarDays, ChevronDown, CircleHelp, GraduationCap, House, Layers3, Moon, Settings2, Sparkles, Sun, Target, LogOut, LoaderCircle } from "lucide-react";
import { useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { AuthModal } from "../components/AuthModal";
import { ForcePasswordModal } from "../components/ForcePasswordModal";
import { IntroSplash } from "../components/IntroSplash";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
// @ts-ignore CSS is loaded by the bundler; TypeScript has no declaration for it.
import "./StudyLayout.css";

const navigation = [
  { to: "/", label: "Overview", icon: House, description: "Your learning home" },
  { to: "/subjects", label: "My subjects", icon: BookOpen, description: "Your subjects and topics" },
  { to: "/practice", label: "Practice", icon: Target, description: "Quick quizzes and practice" },
  { to: "/exams", label: "JAMB exams", icon: GraduationCap, description: "JAMB question practice" },
  { to: "/planner", label: "Study planner", icon: CalendarDays, description: "Your study plan" },
  { to: "/flashcards", label: "Flashcards", icon: Layers3, description: "Remember what you learn" },
  { to: "/settings", label: "Settings", icon: Settings2, description: "Personalize Cognify" },
];

function CurrentPage() {
  const { pathname } = useLocation();
  const page = navigation.find((item) => item.to === pathname) || navigation[0];

  if (page.to === "/") {
    return (
      <motion.section className="welcome-panel glass-surface" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
        <div className="welcome-copy">
          <span className="welcome-spark"><Sparkles size={18} /></span>
          <p className="eyebrow">A little progress adds up</p>
          <h1>Your study space is ready.</h1>
          <p className="welcome-description">We’re setting up your learning tools. Start by exploring your subjects, or take a look around the workspace.</p>
          <NavLink className="button-primary welcome-link" to="/subjects">Explore subjects <BookOpen size={17} /></NavLink>
        </div>
        <div className="welcome-orbit" aria-hidden="true">
          <div className="orbit orbit-outer" />
          <div className="orbit orbit-inner" />
          <div className="orbit-center"><BookOpen size={34} /></div>
          <span className="orbit-dot dot-one" /><span className="orbit-dot dot-two" /><span className="orbit-dot dot-three" />
        </div>
        <div className="welcome-footnote"><CircleHelp size={16} /><span>Your study tools will appear here as they come online.</span></div>
      </motion.section>
    );
  }

  return (
    <motion.section key={page.to} className="coming-panel glass-surface" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <span className="coming-icon"><page.icon size={21} /></span>
      <p className="eyebrow">Your learning space</p>
      <h1>{page.label}</h1>
      <p>{page.description} will be ready soon. Your account and workspace are connected.</p>
      <NavLink to="/" className="button-secondary">Back to overview</NavLink>
    </motion.section>
  );
}

export function StudyLayout() {
  const { ready, profile, signOut } = useAuth();
  const { mode, toggleMode } = useTheme();
  const [menuOpen, setMenuOpen] = useState(false);
  const [signOutError, setSignOutError] = useState("");

  const doSignOut = async () => {
    setSignOutError("");
    try { await signOut(); }
    catch (error) { setSignOutError(error instanceof Error ? error.message : "Could not sign out."); }
  };

  return (
    <>
      <IntroSplash />
      {!ready ? (
        <div className="auth-loading"><span className="brand-mark"><BookOpen size={17} /></span><LoaderCircle className="loading-spinner" size={22} />Preparing your study space</div>
      ) : !profile ? (
        <AuthModal />
      ) : (
        <div className="study-app">
          <aside className="study-sidebar glass-surface">
            <NavLink to="/" className="brand-lockup"><span className="brand-mark"><BookOpen size={19} /></span><span>Cognify</span></NavLink>
            <div className="sidebar-heading">Your learning</div>
            <nav className="primary-nav" aria-label="Main navigation">
              {navigation.map(({ to, label, icon: Icon }) => (
                <NavLink end={to === "/"} key={to} to={to} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
                  <Icon size={18} strokeWidth={1.8} /><span>{label}</span>{label === "JAMB exams" && <span className="nav-new">JAMB</span>}
                </NavLink>
              ))}
            </nav>
            <div className="sidebar-bottom">
              <div className="sidebar-note"><span className="note-icon"><Sparkles size={16} /></span><p>Make today count, one small step at a time.</p></div>
              <div className="sidebar-account"><div className="account-avatar">{profile.name.slice(0, 1).toUpperCase()}</div><div className="account-copy"><strong>{profile.name}</strong><span>{profile.school?.schoolName || "Learner"}</span></div><button type="button" aria-label="Account actions" className="account-menu-button" onClick={() => setMenuOpen((open) => !open)}><ChevronDown size={16} /></button>
                {menuOpen && <div className="account-popover"><NavLink to="/settings" onClick={() => setMenuOpen(false)}>Profile & settings</NavLink><button type="button" onClick={doSignOut}><LogOut size={15} />Sign out</button></div>}
              </div>
            </div>
          </aside>

          <main className="study-main">
            <header className="study-topbar">
              <div><p className="topbar-greeting">Good to see you, {profile.name.split(/\s+/)[0]}</p><span className="topbar-subtitle">Your space to learn and grow</span></div>
              <div className="topbar-actions">
                <button type="button" className="icon-button theme-toggle" onClick={toggleMode} aria-label={`Switch to ${mode === "light" ? "dark" : "light"} mode`}>{mode === "light" ? <Moon size={18} /> : <Sun size={18} />}<span>{mode === "light" ? "Dark" : "Light"}</span></button>
                <NavLink to="/settings" className="icon-button settings-shortcut" aria-label="Settings"><Settings2 size={18} /></NavLink>
                <button type="button" className="topbar-profile" onClick={() => setMenuOpen((open) => !open)}><span className="account-avatar small-avatar">{profile.name.slice(0, 1).toUpperCase()}</span><span className="profile-name">{profile.name.split(/\s+/)[0]}</span></button>
              </div>
            </header>
            {signOutError && <p className="form-message error-message signout-message" role="alert">{signOutError}</p>}
            <div className="study-page-content"><CurrentPage /></div>
          </main>

          <nav className="mobile-nav glass-surface" aria-label="Mobile navigation">
            {navigation.map(({ to, label, icon: Icon }) => (
              <NavLink end={to === "/"} key={to} to={to} className={({ isActive }) => `mobile-nav-link${isActive ? " active" : ""}`}>
                <Icon size={18} strokeWidth={1.8} /><span>{label === "JAMB exams" ? "JAMB" : label.replace("My ", "")}</span>
              </NavLink>
            ))}
          </nav>
          <AnimatePresence>{profile.mustChangePassword && <ForcePasswordModal />}</AnimatePresence>
        </div>
      )}
    </>
  );
}
