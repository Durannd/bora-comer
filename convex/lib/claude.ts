// Reserva da IA: quando o Gemini não responde, o mesmo pedido vai para o Claude e a resposta volta no
// formato do Gemini, para quem chamou não precisar saber quem respondeu. Claude não gera imagem nem ouve áudio.
import type Anthropic from "@anthropic-ai/sdk";
import type { GeminiUsage } from "./gemini";

/** Modelo da reserva. "off" desliga. */
const modelo = () => process.env.CLAUDE_FALLBACK_MODEL || "claude-opus-5-5";
export const temReserva = (): boolean => Boolean(process.env.ANTHROPIC_API_KEY) && modelo() !== "off";

type Json = Record<string, unknown>;
type Parte = {
  text?: string;
  thought?: boolean;
  inlineData?: { mimeType: string; data: string };
  functionCall?: { name: string; args?: Json };
  functionResponse?: { name: string; response?: unknown };
  [k: string]: unknown;
};
export type CorpoGemini = {
  systemInstruction?: { parts: Array<{ text?: string }> };
  contents: Array<{ role?: string; parts: Parte[] }>;
  tools?: Array<{ functionDeclarations?: Array<{ name: string; description?: string; parameters?: Json }> }>;
  toolConfig?: { functionCallingConfig?: { mode?: string } };
  generationConfig?: { responseSchema?: Json; maxOutputTokens?: number; [k: string]: unknown };
};
export type RespostaGemini = {
  candidates: Array<{ content: { role: string; parts: Parte[] }; finishReason: string }>;
  usageMetadata: GeminiUsage;
};

/** Marca a chamada feita pela reserva: a conversa continua nela, pois falta a assinatura que o Gemini exige de volta. */
const DA_RESERVA = "daReserva";
export const conversaNaReserva = (contents: unknown): boolean =>
  Array.isArray(contents) && contents.some((c) => (c as { parts?: Parte[] }).parts?.some((p) => p[DA_RESERVA]));

const IMAGENS = ["image/jpeg", "image/png", "image/webp", "image/gif"];

/** Esquema do Gemini (tipos em maiúsculas, limites numéricos) no que o Claude aceita. */
export function esquemaClaude(schema: Json): Json {
  const out: Json = {};
  for (const [k, v] of Object.entries(schema)) {
    if (k === "properties") out.properties = Object.fromEntries(Object.entries(v as Json).map(([n, s]) => [n, esquemaClaude(s as Json)]));
    else if (k === "items") out.items = esquemaClaude(v as Json);
    else if (k === "type") out.type = String(v).toLowerCase();
    else if (k === "enum" || k === "required" || k === "description") out[k] = v;
  }
  if (out.type === "object") {
    out.properties ??= {};
    out.additionalProperties = false;
  }
  return out;
}

/** Pedido do Gemini como pedido do Claude; null quando há mídia que o Claude não lê (áudio, vídeo). */
export function pedidoClaude(body: CorpoGemini): Omit<Anthropic.MessageCreateParamsNonStreaming, "model"> | null {
  const messages: Anthropic.MessageParam[] = [];
  let abertas: Array<{ id: string; name: string }> = [];
  let n = 0;
  for (const c of body.contents) {
    const content: Anthropic.ContentBlockParam[] = [];
    const chamadas: typeof abertas = [];
    for (const p of c.parts) {
      if (p.thought) continue;
      if (p.inlineData) {
        const { mimeType, data } = p.inlineData;
        if (mimeType === "application/pdf") content.push({ type: "document", source: { type: "base64", media_type: mimeType, data } });
        else if (IMAGENS.includes(mimeType))
          content.push({ type: "image", source: { type: "base64", media_type: mimeType as "image/jpeg", data } });
        else return null;
      } else if (p.functionCall) {
        const id = `chamada_${n++}`;
        chamadas.push({ id, name: p.functionCall.name });
        content.push({ type: "tool_use", id, name: p.functionCall.name, input: p.functionCall.args ?? {} });
      } else if (p.functionResponse) {
        const nome = p.functionResponse.name;
        const i = abertas.findIndex((a) => a.name === nome);
        if (i < 0) continue;
        const [{ id }] = abertas.splice(i, 1);
        content.push({ type: "tool_result", tool_use_id: id, content: JSON.stringify(p.functionResponse.response ?? {}) });
      } else if (p.text?.trim()) content.push({ type: "text", text: p.text });
    }
    if (chamadas.length) abertas = chamadas;
    if (content.length) messages.push({ role: c.role === "model" ? "assistant" : "user", content });
  }

  const mode = body.toolConfig?.functionCallingConfig?.mode;
  const tools = (body.tools ?? []).flatMap((t) => t.functionDeclarations ?? []);
  const system = (body.systemInstruction?.parts ?? []).map((p) => p.text ?? "").join("\n");
  const schema = body.generationConfig?.responseSchema;
  return {
    // O raciocínio conta no limite; a folga evita cortar a resposta no meio.
    max_tokens: (body.generationConfig?.maxOutputTokens ?? 4000) + 4000,
    messages,
    // O Claude não aceita obrigar o uso de ferramenta; a exigência vai no texto.
    system: mode === "ANY" ? `${system}\n\nNesta volta, chame pelo menos uma ferramenta antes de responder.` : system,
    ...(tools.length
      ? {
          tools: tools.map((t) => ({
            name: t.name,
            description: t.description,
            input_schema: esquemaClaude(t.parameters ?? { type: "object" }) as Anthropic.Tool.InputSchema,
          })),
          tool_choice: { type: mode === "NONE" ? ("none" as const) : ("auto" as const) },
        }
      : {}),
    output_config: {
      effort: "low",
      ...(schema ? { format: { type: "json_schema" as const, schema: esquemaClaude(schema) } } : {}),
    },
  };
}

/** Resposta do Claude no formato do Gemini; null se ele recusou ou não disse nada. */
export function respostaGemini(m: Pick<Anthropic.Message, "content" | "stop_reason" | "usage">): RespostaGemini | null {
  if (m.stop_reason === "refusal") return null;
  const parts = m.content.flatMap((b): Parte[] =>
    b.type === "text" && b.text
      ? [{ text: b.text }]
      : // Chamada cortada no limite pode ter argumentos pela metade: não executa.
        b.type === "tool_use" && m.stop_reason !== "max_tokens"
        ? [{ functionCall: { name: b.name, args: b.input as Json }, [DA_RESERVA]: true }]
        : [],
  );
  if (!parts.length) return null;
  const cache = m.usage.cache_read_input_tokens ?? 0;
  return {
    candidates: [{ content: { role: "model", parts }, finishReason: m.stop_reason === "max_tokens" ? "MAX_TOKENS" : "STOP" }],
    usageMetadata: {
      promptTokenCount: m.usage.input_tokens + cache + (m.usage.cache_creation_input_tokens ?? 0),
      cachedContentTokenCount: cache,
      candidatesTokenCount: m.usage.output_tokens,
    },
  };
}

/** Pede ao Claude; null quando não há reserva ou ela também falhou (quem chamou segue com o erro do Gemini). */
export async function pedirReserva(body: unknown, label: string, motivo: string, timeoutMs: number): Promise<RespostaGemini | null> {
  if (!temReserva()) return null;
  const pedido = pedidoClaude(body as CorpoGemini);
  if (!pedido) return null;
  const { default: SDK } = await import("@anthropic-ai/sdk");
  const client = new SDK({ apiKey: process.env.ANTHROPIC_API_KEY, timeout: timeoutMs, maxRetries: 1 });
  const enviar = (p: typeof pedido) =>
    client.beta.messages.create({
      ...(p as Omit<Anthropic.Beta.MessageCreateParamsNonStreaming, "model">),
      model: modelo(),
      // Recusa por engano dos filtros: a própria API tenta outro modelo.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
    });
  console.log(`ia.reserva ${label} ${modelo()} motivo=${motivo.slice(0, 80)}`);
  try {
    const schema = pedido.output_config?.format?.schema;
    const m = await enviar(pedido).catch((error: unknown) => {
      // Esquema grande demais para a saída estruturada: o formato vai no texto e quem chamou valida o JSON.
      if (!schema || !(error instanceof SDK.BadRequestError)) throw error;
      return enviar({
        ...pedido,
        output_config: { effort: "low" },
        system: `${pedido.system as string}\n\nResponda só com um JSON válido neste esquema, sem nada em volta:\n${JSON.stringify(schema)}`,
      });
    });
    return respostaGemini(m as unknown as Anthropic.Message);
  } catch (error) {
    if (error instanceof SDK.APIError) console.error(`ia.reserva falhou ${label} status=${error.status ?? "rede"} ${error.type ?? ""}`);
    else console.error(`ia.reserva falhou ${label}`, (error as Error).message);
    return null;
  }
}
