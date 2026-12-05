import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, BookOpen, BriefcaseBusiness, CalendarDays, ChevronDown, GraduationCap, House, Layers3, MessageCircle, Moon, Settings2, Sun, Target, LogOut, LoaderCircle, School, ShieldCheck, Menu, X, UserRound } from "lucide-react";
import { lazy, Suspense, useState } from "react";
import { NavLink, useLocation } from "react-router-dom";
import { AuthModal } from "../components/AuthModal";
import { CognifyMark } from "../components/CognifyMark";
import { ForcePasswordModal } from "../components/ForcePasswordModal";
import { IntroSplash } from "../components/IntroSplash";
import { TutorDrawer } from "../components/TutorDrawer";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { useTutor } from "../context/TutorContext";
import { Overview } from "../pages/Overview";
import { Settings } from "../pages/Settings";
// @ts-ignore CSS is loaded by the bundler; TypeScript has no declaration for it.
import "./StudyLayout.css";

const JambExams = lazy(async () => ({ default: (await import("../pages/JambExams")).JambExams }));
const Flashcards = lazy(async () => ({ default: (await import("../pages/Flashcards")).Flashcards }));
const Planner = lazy(async () => ({ default: (await import("../pages/Planner")).Planner }));
const Subjects = lazy(async () => ({ default: (await import("../pages/Subjects")).Subjects }));
const PracticePage = lazy(async () => ({ default: (await import("../pages/Practice")).Practice }));
const PricingPage = lazy(async () => ({ default: (await import("../pages/Pricing")).Pricing }));
const SubscriptionPage = lazy(async () => ({ default: (await import("../pages/Subscription")).Subscription }));
const PaymentResultPage = lazy(async () => ({ default: (await import("../pages/PaymentResult")).PaymentResult }));
const SchoolDashboardPage = lazy(async () => ({ default: (await import("../pages/SchoolDashboard")).SchoolDashboard }));
const AdminPage = lazy(async () => ({ default: (await import("../pages/Admin")).Admin }));

const navigation = [
  { to: "/", label: "Learning overview", icon: House, description: "Your learning home" },
  { to: "/subjects", label: "My subjects", icon: BookOpen, description: "Your subjects and topics" },
  { to: "/practice", label: "Practice", icon: Target, description: "Quick quizzes and practice" },
  { to: "/exams", label: "JAMB exams", icon: GraduationCap, description: "JAMB question practice" },
  { to: "/planner", label: "Study planner", icon: CalendarDays, description: "Your study plan" },
  { to: "/flashcards", label: "Flashcards", icon: Layers3, description: "Remember what you learn" },
  { to: "/settings", label: "My Account", icon: UserRound, description: "Your profile and preferences" },
];

function CurrentPage() {
  const { pathname } = useLocation();
  if (pathname === "/") return <Overview />;
  if (pathname === "/practice") return <Suspense fallback={<div className="jamb-route-loading"><LoaderCircle size={20} className="loading-spinner" />Loading practice</div>}><PracticePage /></Suspense>;
  if (pathname === "/exams") return <Suspense fallback={<div className="jamb-route-loading"><LoaderCircle size={20} className="loading-spinner" />Preparing JAMB practice</div>}><JambExams /></Suspense>;
  if (pathname === "/flashcards") return <Suspense fallback={<div className="jamb-route-loading"><LoaderCircle size={20} className="loading-spinner" />Loading your flashcards</div>}><Flashcards /></Suspense>;
  if (pathname === "/planner") return <Suspense fallback={<div className="jamb-route-loading"><LoaderCircle size={20} className="loading-spinner" />Loading your planner</div>}><Planner /></Suspense>;
  if (pathname === "/subjects") return <Suspense fallback={<div className="jamb-route-loading"><LoaderCircle size={20} className="loading-spinner" />Loading your subjects</div>}><Subjects /></Suspense>;
  if (pathname === "/pricing") return <Suspense fallback={<div className="jamb-route-loading"><LoaderCircle size={20} className="loading-spinner" />Loading plans</div>}><PricingPage /></Suspense>;
  if (pathname === "/subscription") return <Suspense fallback={<div className="jamb-route-loading"><LoaderCircle size={20} className="loading-spinner" />Loading subscription</div>}><SubscriptionPage /></Suspense>;
  if (pathname === "/payment/success") return <Suspense fallback={<div className="jamb-route-loading"><LoaderCircle size={20} className="loading-spinner" />Checking payment</div>}><PaymentResultPage /></Suspense>;
  if (pathname === "/school") return <Suspense fallback={<div className="jamb-route-loading"><LoaderCircle size={20} className="loading-spinner" />Loading school portal</div>}><SchoolDashboardPage /></Suspense>;
  if (pathname === "/admin") return <Suspense fallback={<div className="jamb-route-loading"><LoaderCircle size={20} className="loading-spinner" />Loading administration</div>}><AdminPage /></Suspense>;
  if (pathname === "/settings") return <Settings />;
  const page = navigation.find((item) => item.to === pathname) || {
    to: pathname,
    label: pathname === "/subscription" ? "Subscription" : pathname === "/pricing" ? "Plans and billing" : "Cognify",
    icon: BookOpen,
    description: "Account tools",
  };
  const PageIcon = page.icon;

  return (
    <motion.section key={page.to} className="coming-panel glass-surface" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.25 }}>
      <span className="coming-icon"><PageIcon size={21} /></span>
      <p className="eyebrow">Your learning space</p>
      <h1>{page.label}</h1>
      <p>{page.description} will be ready soon. Your account and workspace are connected.</p>
      <NavLink to="/" className="button-secondary">Back to overview</NavLink>
    </motion.section>
  );
}

export function StudyLayout() {
  const { ready, profile, signOut } = useAuth();
  const { pathname } = useLocation();
  const { mode, toggleMode } = useTheme();
  const { openTutor } = useTutor();
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [signOutError, setSignOutError] = useState("");
  const visibleNavigation = [
    ...navigation,
    ...(profile && (profile.accountType === "school_admin" || profile.accountType === "school_student")
      ? [{ to: "/school", label: "School portal", icon: School, description: "Your school workspace" }]
      : []),
    ...(profile?.billing.isAdmin ? [{ to: "/admin", label: "Admin panel", icon: ShieldCheck, description: "Platform administration" }] : []),
  ];

  const doSignOut = async () => {
    setSignOutError("");
    try { await signOut(); }
    catch (error) { setSignOutError(error instanceof Error ? error.message : "Could not sign out."); }
  };

  return (
    <>
      <IntroSplash />
      {!ready ? (
        <div className="auth-loading"><span className="brand-mark"><CognifyMark /></span><LoaderCircle className="loading-spinner" size={22} />Preparing your study space</div>
      ) : !profile ? (
        <AuthModal />
      ) : (
        <div className="study-app">
          <aside className="study-sidebar glass-surface liquid-glass">
            <NavLink to="/" className="brand-lockup"><span className="brand-mark"><CognifyMark /></span><span>Cognify</span></NavLink>
            <div className="sidebar-heading">Your learning</div>
            <nav className="primary-nav" aria-label="Main navigation">
              {visibleNavigation.map(({ to, label, icon: Icon }) => (
                <NavLink end={to === "/"} key={to} to={to} className={({ isActive }) => `nav-link${isActive ? " active" : ""}`}>
                  {({ isActive }) => <>
                    {isActive && <motion.span className="nav-link-highlight" layoutId="desktop-nav-highlight" transition={{ type: "spring", stiffness: 460, damping: 36 }} aria-hidden="true" />}
                    <span className="nav-icon-container"><Icon size={18} strokeWidth={1.8} /></span><span>{label}</span>{label === "JAMB exams" && <span className="nav-new">JAMB</span>}
                  </>}
                </NavLink>
              ))}
            </nav>
            <button type="button" className="nav-link tutor-launch-nav" onClick={() => openTutor()}>
              <span className="nav-icon-container"><MessageCircle size={18} strokeWidth={1.8} /></span><span>AI tutor</span>
            </button>
            <div className="sidebar-bottom">
              <div className="sidebar-note"><span className="note-icon"><Target size={16} /></span><p>Pick the subject you want to work on today.</p></div>
              <div className="sidebar-account"><div className="account-avatar">{profile.name.slice(0, 1).toUpperCase()}</div><div className="account-copy"><strong>{profile.name}</strong><span>{profile.school?.schoolName || profile.organization?.name || (profile.accountCategory === "business" ? "Business account" : profile.accountCategory === "school" ? "School account" : "Personal account")}</span></div><button type="button" aria-label="Account actions" className="account-menu-button" onClick={() => setMenuOpen((open) => !open)}><ChevronDown size={16} /></button>
                {menuOpen && <div className="account-popover"><NavLink to="/settings" onClick={() => setMenuOpen(false)}>Profile & settings</NavLink><button type="button" onClick={doSignOut}><LogOut size={15} />Sign out</button></div>}
              </div>
            </div>
          </aside>

          <main className="study-main">
            <header className="study-topbar liquid-glass">
              <div><p className="topbar-greeting">Good to see you, {profile.name.split(/\s+/)[0]}</p><span className="topbar-subtitle">Your space to learn and grow</span></div>
              <div className="topbar-actions">
                <button type="button" className="icon-button theme-toggle" onClick={toggleMode} aria-label={`Switch to ${mode === "light" ? "dark" : "light"} mode`}>{mode === "light" ? <Moon size={18} /> : <Sun size={18} />}<span>{mode === "light" ? "Dark" : "Light"}</span></button>
                <NavLink to="/settings" className="icon-button settings-shortcut" aria-label="Settings"><Settings2 size={18} /></NavLink>
                <button type="button" className="topbar-profile" onClick={() => setMenuOpen((open) => !open)}><span className="account-avatar small-avatar">{profile.name.slice(0, 1).toUpperCase()}</span><span className="profile-name">{profile.name.split(/\s+/)[0]}</span></button>
              </div>
            </header>
            {signOutError && <p className="form-message error-message signout-message" role="alert">{signOutError}</p>}
            <div className="study-page-content">
              {profile.accountCategory === "business" && profile.organization && pathname === "/" && <section className="business-account-banner glass-surface" aria-label="Business account overview">
                <span className="business-account-icon"><BriefcaseBusiness size={19} /></span>
                <div><p className="eyebrow">Business account</p><h2>{profile.organization.name}</h2><p>{profile.organization.type}{profile.organization.intendedLearners ? " · " + profile.organization.intendedLearners + " intended learners" : ""}. Your organization profile is ready.</p></div>
                <NavLink to="/subjects" className="button-secondary">Browse learning tools<ArrowRight size={15} /></NavLink>
              </section>}
              <CurrentPage />
            </div>
          </main>

          <nav className={`mobile-nav glass-surface liquid-glass${mobileNavOpen ? " is-open" : ""}`} aria-label="Mobile navigation">
            <button type="button" className="mobile-nav-toggle" aria-expanded={mobileNavOpen} aria-controls="mobile-navigation-panel" onClick={() => setMobileNavOpen((open) => !open)}>
              <span className="mobile-nav-toggle-icon">{mobileNavOpen ? <X size={18} /> : <Menu size={18} />}</span>
              <span>{mobileNavOpen ? "Close menu" : "Browse your study space"}</span>
              <ChevronDown className="mobile-nav-chevron" size={17} />
            </button>
            <AnimatePresence initial={false}>
              {mobileNavOpen && <motion.div id="mobile-navigation-panel" className="mobile-nav-drawer" initial={{ opacity: 0, y: 12, scale: 0.985 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8, scale: 0.99 }} transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}>
                {visibleNavigation.map(({ to, label, icon: Icon }) => (
                  <NavLink end={to === "/"} key={to} to={to} onClick={() => setMobileNavOpen(false)} className={({ isActive }) => `mobile-nav-link${isActive ? " active" : ""}`}>
                    {({ isActive }) => <>
                      {isActive && <motion.span className="mobile-nav-link-highlight" layoutId="mobile-nav-highlight" transition={{ type: "spring", stiffness: 460, damping: 36 }} aria-hidden="true" />}
                      <span className="mobile-nav-icon"><Icon size={18} strokeWidth={1.8} /></span><span>{label}</span>
                    </>}
                  </NavLink>
                ))}
                <button type="button" className="mobile-nav-link tutor-launch-mobile" onClick={() => { setMobileNavOpen(false); openTutor(); }}>
                  <span className="mobile-nav-icon"><MessageCircle size={18} strokeWidth={1.8} /></span><span>AI tutor</span>
                </button>
              </motion.div>}
            </AnimatePresence>
          </nav>
          <AnimatePresence>{profile.mustChangePassword && <ForcePasswordModal />}</AnimatePresence>
          <TutorDrawer />
        </div>
      )}
    </>
  );
}
