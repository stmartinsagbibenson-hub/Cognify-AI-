import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, Atom, BookOpen, ChartNoAxesColumnIncreasing, Check, CircleHelp, FlaskConical, Lightbulb, LoaderCircle, MessageCircle, Search, X, type LucideIcon } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { getSampleLesson } from "../data/samples";
import { subjectGroups } from "../data/subjects";
import { getCurriculumTopics } from "../data/topics";
import { lagosDateKey, useStudyWorkspace } from "../hooks/useStudyWorkspace";
import { useTutor } from "../context/TutorContext";
import "./Subjects.css";

function groupForSubject(subject: string): string {
  return subjectGroups.find((group) => group.subjects.some((availableSubject) => availableSubject === subject))?.name || "Your subjects";
}

function iconForSubject(subject: string): LucideIcon {
  const group = groupForSubject(subject);
  if (subject === "Mathematics" || subject === "Further Mathematics" || subject === "Physics") return Atom;
  if (subject === "Biology" || subject === "Chemistry" || subject === "Basic Science") return FlaskConical;
  if (group === "Commercial & Finance") return ChartNoAxesColumnIncreasing;
  return BookOpen;
}

function learningPrompt(subject: string, topic: string): string {
  return `Teach me “${topic}” in ${subject}. Start with the basics, use a simple example, and finish with one quick question to check my understanding.`;
}

export function Subjects() {
  const { profile } = useAuth();
  const { openTutor } = useTutor();
  const { workspace, loading, saving, status, loadError, saveWorkspace, retry } = useStudyWorkspace(profile?.id);
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [topicQuery, setTopicQuery] = useState("");
  const [customTopic, setCustomTopic] = useState("");
  const [sampleSubject, setSampleSubject] = useState<string | null>(null);
  const subjects = profile?.subjects || [];
  const completed = useMemo(() => new Set(workspace.progress.completedLessons), [workspace.progress.completedLessons]);
  const sampleLesson = sampleSubject ? getSampleLesson(sampleSubject) : null;
  const sampleCompleted = Boolean(sampleSubject && completed.has(sampleSubject));
  const matchingTopics = useMemo(() => {
    if (!selectedSubject) return [];
    const query = topicQuery.trim().toLocaleLowerCase();
    return getCurriculumTopics(selectedSubject).filter((topic) => !query || topic.toLocaleLowerCase().includes(query));
  }, [selectedSubject, topicQuery]);

  useEffect(() => {
    if (!sampleSubject) return;
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === "Escape") setSampleSubject(null); };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sampleSubject]);

  const chooseSubject = (subject: string) => {
    setSelectedSubject(subject);
    setTopicQuery("");
    setCustomTopic("");
  };

  const askAboutTopic = (subject: string, topic: string) => {
    openTutor({ subject, prompt: learningPrompt(subject, topic) });
  };

  const submitCustomTopic = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const topic = customTopic.trim();
    if (!selectedSubject || !topic) return;
    askAboutTopic(selectedSubject, topic);
    setCustomTopic("");
  };

  const markLessonComplete = () => {
    if (!sampleSubject || sampleCompleted || saving) return;
    const today = lagosDateKey();
    const progress = workspace.progress;
    saveWorkspace({
      ...workspace,
      progress: {
        ...progress,
        activeDays: [...new Set([...progress.activeDays, today])],
        completedLessons: [...new Set([...progress.completedLessons, sampleSubject])],
      },
    });
  };

  return (
    <motion.div className="subjects-page" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.28 }}>
      <header className="subjects-heading">
        <div><p className="eyebrow">Learn at your pace</p><h1>My subjects</h1><p>Choose a curriculum topic, explore a short sample lesson, or ask your tutor for help.</p></div>
        <span className="subjects-heading-mark"><BookOpen size={17} />{subjects.length} {subjects.length === 1 ? "subject" : "subjects"} selected</span>
      </header>

      {loadError && <div className="subjects-sync-alert" role="status"><span>{status}</span><button type="button" className="button-secondary" disabled={loading} onClick={retry}>Retry sync</button></div>}

      <section className="subjects-summary-row" aria-label="Subject learning summary">
        <div className="subjects-summary glass-surface"><span className="subjects-summary-icon"><BookOpen size={17} /></span><div><strong>{subjects.length}</strong><small>your subjects</small></div></div>
        <div className="subjects-summary glass-surface"><span className="subjects-summary-icon curriculum"><FlaskConical size={17} /></span><div><strong>{subjects.reduce((sum, subject) => sum + getCurriculumTopics(subject).length, 0)}</strong><small>curriculum topics</small></div></div>
        <div className="subjects-summary glass-surface"><span className="subjects-summary-icon complete"><Check size={17} /></span><div><strong>{subjects.filter((subject) => completed.has(subject)).length}</strong><small>sample lessons completed</small></div></div>
      </section>

      {subjects.length === 0 ? <section className="subjects-empty glass-surface"><span><CircleHelp size={21} /></span><h2>Choose your subjects to get started</h2><p>Your subject list shapes your learning space and keeps relevant topics close.</p><NavLink to="/settings" className="button-primary">Choose subjects<ArrowRight size={15} /></NavLink></section> : selectedSubject ? (
        <motion.section key={selectedSubject} className="topic-picker glass-surface" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.2 }} aria-labelledby="topic-picker-title">
          <button type="button" className="topic-back-button" onClick={() => setSelectedSubject(null)}><ArrowLeft size={15} />All subjects</button>
          <div className="topic-picker-heading"><div><p className="eyebrow">Pick a topic</p><h2 id="topic-picker-title">{selectedSubject}</h2><p>Choose a curriculum topic to open a guided conversation with your tutor.</p></div><span className="topic-count-pill">{getCurriculumTopics(selectedSubject).length} topics</span></div>
          <label className="topic-search"><Search size={16} /><input value={topicQuery} onChange={(event) => setTopicQuery(event.target.value)} placeholder={`Search ${selectedSubject} topics`} aria-label={`Search ${selectedSubject} topics`} /></label>
          {matchingTopics.length ? <div className="topic-grid">{matchingTopics.map((topic) => <button type="button" className="topic-card" onClick={() => askAboutTopic(selectedSubject, topic)} key={topic}><span className="topic-number">{getCurriculumTopics(selectedSubject).indexOf(topic) + 1}</span><span>{topic}</span><ArrowRight size={15} /></button>)}</div> : <p className="topic-no-results">No topics match “{topicQuery}”. Try another search or enter your own topic below.</p>}
          <form className="topic-custom-form" onSubmit={submitCustomTopic}><div><label htmlFor="custom-topic">Want to study something else?</label><p>Enter a topic and your tutor will make a lesson plan.</p></div><input id="custom-topic" value={customTopic} onChange={(event) => setCustomTopic(event.target.value)} maxLength={100} placeholder={`Type any ${selectedSubject} topic…`} required /><button type="submit" className="button-primary" disabled={!customTopic.trim()}>Start learning<ArrowRight size={15} /></button></form>
        </motion.section>
      ) : <section className="subject-card-grid" aria-label="Your subjects">
        {subjects.map((subject, index) => {
          const Icon = iconForSubject(subject);
          const lesson = getSampleLesson(subject);
          const topicCount = getCurriculumTopics(subject).length;
          return <motion.article className="subject-learning-card glass-surface" key={subject} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2, delay: index * 0.025 }}>
            <div className="subject-card-top"><span className={`subject-learning-icon tone-${index % 4}`}><Icon size={18} /></span>{completed.has(subject) ? <span className="subject-complete-pill"><Check size={12} />Lesson complete</span> : <span className="subject-ready-pill">Ready to study</span>}</div>
            <p className="subject-group-name">{groupForSubject(subject)}</p><h2>{subject}</h2><p className="subject-topic-count">{topicCount} curriculum {topicCount === 1 ? "topic" : "topics"} to explore</p>
            <div className="subject-card-actions"><button type="button" className="button-primary" onClick={() => chooseSubject(subject)}>Choose a topic<ArrowRight size={15} /></button><button type="button" className="subject-text-action" onClick={() => openTutor({ subject, prompt: `Help me get started with ${subject}. What are the key topics, and can you explain one with a simple example?` })}>Ask your tutor<MessageCircle size={14} /></button>{lesson && <button type="button" className="subject-text-action sample-action" onClick={() => setSampleSubject(subject)}>View sample lesson<BookOpen size={14} /></button>}</div>
          </motion.article>;
        })}
      </section>}

      {selectedSubject && <p className="topics-disclaimer"><Lightbulb size={14} />Topic lists are study guides. Ask your tutor to adapt an explanation to your level.</p>}

      <AnimatePresence>
        {sampleSubject && sampleLesson && <motion.div className="sample-lesson-overlay" role="presentation" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onMouseDown={(event) => { if (event.target === event.currentTarget) setSampleSubject(null); }}>
          <motion.section className="sample-lesson-modal glass-surface" role="dialog" aria-modal="true" aria-labelledby="sample-lesson-title" initial={{ opacity: 0, y: 12, scale: 0.99 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 8 }} transition={{ duration: 0.2 }}>
            <header className="sample-lesson-header"><div><p className="eyebrow">{sampleLesson.subject} · Sample lesson</p><h2 id="sample-lesson-title">{sampleLesson.title}</h2></div><button type="button" className="sample-close-button" aria-label="Close sample lesson" onClick={() => setSampleSubject(null)}><X size={17} /></button></header>
            <p className="sample-lesson-intro">{sampleLesson.introduction}</p><div className="sample-lesson-example"><span><Lightbulb size={15} />See it in an example</span><p>{sampleLesson.example}</p></div><p className="sample-lesson-prompt">Put the idea in your own words. You can ask your tutor for a fresh explanation whenever you’re ready.</p>
            <footer className="sample-lesson-actions"><button type="button" className="button-secondary" onClick={() => { setSampleSubject(null); openTutor({ subject: sampleLesson.subject, prompt: `Teach me more about ${sampleLesson.title.toLocaleLowerCase()}, with a fresh example.` }); }}><MessageCircle size={14} />Ask your tutor</button><button type="button" className="button-primary" disabled={sampleCompleted || saving || loading} onClick={markLessonComplete}>{saving ? <LoaderCircle size={14} className="loading-spinner" /> : <Check size={14} />}{sampleCompleted ? "Lesson completed" : "Mark lesson complete"}</button></footer>
            <p className="sample-lesson-status" role="status">{sampleCompleted ? "Your lesson progress is saved." : status}</p>
          </motion.section>
        </motion.div>}
      </AnimatePresence>
    </motion.div>
  );
}
