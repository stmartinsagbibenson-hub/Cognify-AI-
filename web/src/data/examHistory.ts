export type ExamMode = "full" | "quick";

export interface ExamHistoryEntry {
  at: number;
  mode: ExamMode;
  score: number;
  subjects: string[];
}

function historyKey(userId: string): string {
  return "cognify-jamb-history:" + userId;
}

export function readExamHistory(userId: string): ExamHistoryEntry[] {
  try {
    const value: unknown = JSON.parse(window.localStorage.getItem(historyKey(userId)) || "[]");
    if (!Array.isArray(value)) return [];
    return value.filter((entry): entry is ExamHistoryEntry => Boolean(entry)
      && typeof entry === "object"
      && Number.isFinite((entry as ExamHistoryEntry).at)
      && ((entry as ExamHistoryEntry).mode === "full" || (entry as ExamHistoryEntry).mode === "quick")
      && Number.isInteger((entry as ExamHistoryEntry).score)
      && Array.isArray((entry as ExamHistoryEntry).subjects)).slice(0, 10);
  } catch { return []; }
}

export function saveExamHistory(userId: string, entry: ExamHistoryEntry): ExamHistoryEntry[] {
  const next = [entry, ...readExamHistory(userId)].slice(0, 10);
  try { window.localStorage.setItem(historyKey(userId), JSON.stringify(next)); } catch { /* History is optional when storage is disabled. */ }
  return next;
}
