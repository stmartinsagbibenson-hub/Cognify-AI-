import { useCallback, useEffect, useState } from "react";

interface ApiTestResponse {
  ok: boolean;
  service: string;
  framework: string;
  environment: string;
  timestamp: string;
}

type ThemeMode = "light" | "dark";

export function App() {
  const [theme, setTheme] = useState<ThemeMode>("light");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [data, setData] = useState<ApiTestResponse | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute("data-theme", theme);
  }, [theme]);

  const checkApi = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/test", {
        headers: { Accept: "application/json" },
      });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const payload = (await response.json()) as ApiTestResponse;
      setData(payload);
    } catch (err) {
      setData(null);
      setError(err instanceof Error ? err.message : "Could not reach API");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkApi();
  }, [checkApi]);

  return (
    <main className="phase1-shell">
      <section className="glass-card" aria-live="polite">
        <div className="card-header">
          <div>
            <span className="kicker">Cognify · Phase 1 Scaffold</span>
            <h1>React + Vite + Fastify</h1>
            <p className="subtitle">
              Test page verifying Vite proxy to Fastify and shared glassmorphism
              design tokens.
            </p>
          </div>
          <button
            type="button"
            className="btn-secondary"
            onClick={() =>
              setTheme((prev) => (prev === "light" ? "dark" : "light"))
            }
          >
            {theme === "light" ? "Dark mode" : "Light mode"}
          </button>
        </div>

        <div className="actions-row">
          <button
            type="button"
            className="btn-primary"
            onClick={() => void checkApi()}
            disabled={loading}
          >
            {loading ? "Checking /api/test..." : "Re-test /api/test"}
          </button>
        </div>

        {error && (
          <div className="status-banner error" role="alert">
            API check failed: {error}
          </div>
        )}

        {data && (
          <>
            <div className="status-banner ok" role="status">
              Connected to {data.service} ({data.framework}) via Vite proxy
            </div>
            <pre className="response-box">
              {JSON.stringify(data, null, 2)}
            </pre>
          </>
        )}

        <p className="footnote">
          Legacy HTML/Node files remain untouched. No real pages converted yet.
        </p>
      </section>
    </main>
  );
}
