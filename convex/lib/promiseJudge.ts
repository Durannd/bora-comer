// Juiz LLM da trava anti-promessa (o mesmo Gemini do projeto, saída estruturada). Sem retry e com
// timeout curto: qualquer falha ou resposta estranha devolve null e vale a regra determinística.
import { geminiJson } from "./gemini";
import { applyJudge, JUDGE_SCHEMA, JUDGE_SYSTEM, judgePrompt, type GuardProfile, type PromiseFinding } from "./promiseGuard";

export async function judgeWithGemini(text: string, base: PromiseFinding[], profile: GuardProfile): Promise<PromiseFinding[] | null> {
  try {
    const raw = await geminiJson<unknown>({
      system: JUDGE_SYSTEM,
      parts: [{ text: judgePrompt(text, base, profile) }],
      schema: JUDGE_SCHEMA as unknown as Record<string, unknown>,
      temperature: 0,
      maxOutputTokens: 800,
      timeoutMs: 20000,
      retries: 0,
    });
    return applyJudge(base, raw, profile);
  } catch {
    return null;
  }
}
