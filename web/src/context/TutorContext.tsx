import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

interface TutorOptions {
  prompt?: string;
  subject?: string;
}

interface TutorContextValue {
  open: boolean;
  launchId: number;
  initialPrompt: string;
  initialSubject: string;
  openTutor: (options?: TutorOptions) => void;
  closeTutor: () => void;
}

const TutorContext = createContext<TutorContextValue | null>(null);

export function TutorProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [launchId, setLaunchId] = useState(0);
  const [initialPrompt, setInitialPrompt] = useState("");
  const [initialSubject, setInitialSubject] = useState("All subjects");

  const openTutor = useCallback((options: TutorOptions = {}) => {
    setInitialPrompt(options.prompt || "");
    setInitialSubject(options.subject || "All subjects");
    setLaunchId((value) => value + 1);
    setOpen(true);
  }, []);
  const closeTutor = useCallback(() => setOpen(false), []);
  const value = useMemo(() => ({ open, launchId, initialPrompt, initialSubject, openTutor, closeTutor }),
    [open, launchId, initialPrompt, initialSubject, openTutor, closeTutor]);

  return <TutorContext.Provider value={value}>{children}</TutorContext.Provider>;
}

export function useTutor(): TutorContextValue {
  const context = useContext(TutorContext);
  if (!context) throw new Error("useTutor must be used inside TutorProvider");
  return context;
}
