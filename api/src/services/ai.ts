interface GroqResponse {
  output_text?: unknown;
  output?: Array<{
    type?: string;
    content?: Array<{ type?: string; text?: unknown }>;
  }>;
}

export class AiServiceError extends Error {
  constructor(message: string, public readonly status: number, public readonly code?: string) {
    super(message);
    this.name = "AiServiceError";
  }
}

export function isAiConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

function extractText(result: GroqResponse): string {
  if (typeof result.output_text === "string" && result.output_text.trim()) return result.output_text.trim();
  return (result.output || [])
    .filter((item) => item.type === "message")
    .flatMap((item) => item.content || [])
    .filter((part) => part.type === "output_text" && typeof part.text === "string")
    .map((part) => part.text as string)
    .join("\n")
    .trim();
}

export async function generateTutorAnswer(input: {
  instructions: string;
  history: Array<{ role: "user" | "assistant"; content: string }>;
  message: string;
}): Promise<string> {
  const key = process.env.GROQ_API_KEY?.trim();
  if (!key) throw new AiServiceError("The AI tutor is unavailable right now.", 503, "ai_not_configured");

  let upstream: Response;
  try {
    upstream = await fetch("https://api.groq.com/openai/v1/responses", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || "openai/gpt-oss-120b",
        instructions: input.instructions,
        input: [...input.history, { role: "user", content: input.message }],
        max_output_tokens: 1_200,
      }),
      signal: AbortSignal.timeout(60_000),
    });
  } catch (error) {
    const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
    throw new AiServiceError(
      timedOut ? "Groq took too long to respond. Please try again." : "Cognify couldn’t reach Groq. Check the server’s internet connection and try again.",
      timedOut ? 504 : 502,
    );
  }

  let result: GroqResponse & { error?: { code?: unknown } };
  try {
    result = await upstream.json() as GroqResponse & { error?: { code?: unknown } };
  } catch {
    throw new AiServiceError("Groq returned an unexpected response. Please try again.", 502);
  }
  if (!upstream.ok) {
    const errorCode = typeof result.error?.code === "string" ? result.error.code : "";
    if (upstream.status === 401) throw new AiServiceError("Groq rejected the server’s API key. Check GROQ_API_KEY on the server.", 502, errorCode);
    if (upstream.status === 429) throw new AiServiceError("Groq’s free-tier limit was reached. Wait for the limit to reset, then try again.", 503, errorCode);
    if (upstream.status === 404 || errorCode === "model_not_found") throw new AiServiceError("Groq couldn’t find the configured model. Check GROQ_MODEL on the server.", 502, errorCode);
    if (upstream.status === 403) throw new AiServiceError("Groq denied this request. Check the key’s permissions and model access.", 502, errorCode);
    throw new AiServiceError("Groq couldn’t complete this request. Check the model setting and try again.", 502, errorCode);
  }
  const answer = extractText(result);
  if (!answer) throw new AiServiceError("The AI tutor returned an empty answer. Please try a different question.", 502);
  return answer;
}
