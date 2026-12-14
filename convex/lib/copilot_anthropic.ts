// Adaptador Anthropic do copiloto: converte ferramentas/histórico e executa voltas da Messages API.
// Fica separado do adaptador genérico de JSON porque aqui importa o formato exato de function calling.
import type { ToolDef } from "./copilot";
import { parseSse, windowHistory, type StoredMessage } from "./copilot";

export const ANTHROPIC_API = "https://api.anthropic.com/v1/messages";
export const ANTHROPIC_VERSION = process.env.ANTHROPIC_VERSION ?? "2026-10-21";
export const ANTHROPIC_MODEL = process.env.ANTHROPIC_MODEL ?? "claude-haiku-5-5";

export const hasAnthropic = () => Boolean(process.env.ANTHROPIC_API_KEY);

export class AnthropicError extends Error {
  constructor(
    message: string,
    public retryable: boolean,
  ) {
    super(message);
    this.name = "AnthropicError";
  }
}

type GeminiSchema = NonNullable<ToolDef["parameters"]>;
type JsonObject = Record<string, unknown>;

/** Gemini usa tipos em caixa alta; Anthropic recebe JSON Schema comum. */
export function anthropicSchema(schema: GeminiSchema | undefined): JsonObject {
  if (!schema) return { type: "object", properties: {} };
  const type = schema.type.toLowerCase();
  const out: JsonObject = { type };
  if (schema.description) out.description = schema.description;
  if (schema.enum?.length) out.enum = schema.enum;
  if (schema.properties) {
    out.properties = Object.fromEntries(Object.entries(schema.properties).map(([key, value]) => [key, anthropicSchema(value)]));
  }
  if (schema.required?.length) out.required = schema.required;
  if (schema.items) out.items = anthropicSchema(schema.items);
  return out;
}

export function toAnthropicTools(tools: ToolDef[]) {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: anthropicSchema(tool.parameters),
  }));
}

export type AnthropicTextBlock = { type: "text"; text: string };
export type AnthropicToolUseBlock = { type: "tool_use"; id: string; name: string; input?: Record<string, unknown> };
export type AnthropicContentBlock = AnthropicTextBlock | AnthropicToolUseBlock | { type: string; [key: string]: unknown };
export type AnthropicMessage = { role: "user" | "assistant"; content: string | AnthropicContentBlock[] };

/** Converte a mesma janela usada no Gemini; merge/alternância já vêm prontos de windowHistory. */
export function windowHistoryAnthropic(messages: StoredMessage[], turns?: number, summary?: string): AnthropicMessage[] {
  return windowHistory(messages, turns, summary).map((message) => ({
    role: message.role === "model" ? "assistant" : "user",
    content: message.parts
      .filter((part) => typeof part.text === "string" && part.text.trim())
      .map((part) => ({ type: "text" as const, text: String(part.text) })),
  }));
}

export type AnthropicToolCall = { id: string; name: string; input: Record<string, unknown> };
export type AnthropicTurn = {
  text: string;
  toolCalls: AnthropicToolCall[];
  rawContent: AnthropicContentBlock[];
  stopReason?: string;
};

export function parseAnthropicTurn(data: { content?: AnthropicContentBlock[]; stop_reason?: string }): AnthropicTurn {
  const content = data.content ?? [];
  const text = content
    .filter((block): block is AnthropicTextBlock => block.type === "text" && typeof (block as AnthropicTextBlock).text === "string")
    .map((block) => block.text)
    .join("")
    .trim();
  const toolCalls = content
    .filter((block): block is AnthropicToolUseBlock => block.type === "tool_use")
    .map((block) => ({
      id: block.id,
      name: block.name,
      input: block.input && typeof block.input === "object" && !Array.isArray(block.input) ? block.input : {},
    }));
  return { text, toolCalls, rawContent: content, stopReason: data.stop_reason };
}

const anthropicErrorMessage = (status: number, text: string) => {
  const clean = text.replace(/\s+/g, " ").slice(0, 200);
  if (status === 401 || status === 403) return "A chave da Anthropic não foi aceita.";
  if (status === 429) return "Cota da Anthropic atingida (HTTP 429).";
  return `Anthropic HTTP ${status}${clean ? `: ${clean}` : ""}`;
};

async function anthropicFetch(body: Record<string, unknown>, signal: AbortSignal): Promise<Response> {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) throw new AnthropicError("ANTHROPIC_API_KEY não configurada no Convex.", false);
  const response = await fetch(ANTHROPIC_API, {
    method: "POST",
    signal,
    headers: {
      "x-api-key": key,
      "anthropic-version": ANTHROPIC_VERSION,
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
  if (!response.ok) {
    const text = await response.text().catch(() => "");
    throw new AnthropicError(anthropicErrorMessage(response.status, text), response.status === 429 || response.status >= 500);
  }
  return response;
}

/** Uma volta sem streaming. O retry curto cobre 429/5xx/timeout; 4xx de request/permite falham fechado. */
export async function anthropicChat(body: Record<string, unknown>, timeoutMs = 30000, retries = 1): Promise<AnthropicTurn> {
  let last: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await anthropicFetch(body, controller.signal);
      return parseAnthropicTurn((await response.json()) as { content?: AnthropicContentBlock[]; stop_reason?: string });
    } catch (error) {
      last = controller.signal.aborted ? new AnthropicError("A Anthropic demorou demais para responder.", true) : error;
      const retryable = last instanceof AnthropicError ? last.retryable : true;
      if (!retryable || attempt === retries) break;
      await new Promise((resolve) => setTimeout(resolve, 700 * (attempt + 1)));
    } finally {
      clearTimeout(timer);
    }
  }
  throw last instanceof Error ? last : new AnthropicError("Falha na Anthropic.", true);
}

type StreamEvent = {
  type?: string;
  index?: number;
  content_block?: AnthropicContentBlock;
  delta?: {
    type?: string;
    text?: string;
    partial_json?: string;
    thinking?: string;
    signature?: string;
    stop_reason?: string;
  };
};

/**
 * Uma volta com streaming SSE. Monta os content blocks finais (inclusive input JSON das tools)
 * e chama onText com o texto visível acumulado. Eventos novos/desconhecidos são preservados no bloco.
 */
export async function anthropicStream(
  body: Record<string, unknown>,
  onText: (text: string) => void,
  timeoutMs = 30000,
): Promise<AnthropicTurn> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await anthropicFetch({ ...body, stream: true }, controller.signal);
    if (!response.body) throw new AnthropicError("Resposta da Anthropic sem corpo.", true);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const blocks = new Map<number, Record<string, unknown>>();
    const partialJson = new Map<number, string>();
    let stopReason: string | undefined;
    let visibleText = "";
    let buffer = "";

    const appendVisible = (delta: string) => {
      if (!delta) return;
      visibleText += delta;
      onText(visibleText);
    };

    for (;;) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
      const parsed = parseSse(done ? `${buffer}\n\n` : buffer);
      buffer = parsed.rest;
      for (const raw of parsed.events as StreamEvent[]) {
        if (raw.type === "content_block_start" && typeof raw.index === "number" && raw.content_block) {
          const block = { ...raw.content_block } as Record<string, unknown>;
          blocks.set(raw.index, block);
          if (block.type === "text" && typeof block.text === "string") appendVisible(block.text);
          continue;
        }
        if (raw.type === "content_block_delta" && typeof raw.index === "number" && raw.delta) {
          const block = blocks.get(raw.index);
          if (!block) continue;
          if (raw.delta.type === "text_delta" && typeof raw.delta.text === "string") {
            block.text = `${typeof block.text === "string" ? block.text : ""}${raw.delta.text}`;
            appendVisible(raw.delta.text);
          } else if (raw.delta.type === "input_json_delta" && typeof raw.delta.partial_json === "string") {
            partialJson.set(raw.index, `${partialJson.get(raw.index) ?? ""}${raw.delta.partial_json}`);
          } else if (raw.delta.type === "thinking_delta" && typeof raw.delta.thinking === "string") {
            block.thinking = `${typeof block.thinking === "string" ? block.thinking : ""}${raw.delta.thinking}`;
          } else if (raw.delta.type === "signature_delta" && typeof raw.delta.signature === "string") {
            block.signature = `${typeof block.signature === "string" ? block.signature : ""}${raw.delta.signature}`;
          }
          continue;
        }
        if (raw.type === "message_delta" && raw.delta?.stop_reason) stopReason = raw.delta.stop_reason;
      }
      if (done) break;
    }

    const content = [...blocks.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([index, block]) => {
        if ((block.type === "tool_use" || block.type === "server_tool_use") && partialJson.has(index)) {
          const json = partialJson.get(index) ?? "";
          if (json.trim()) {
            try {
              block.input = JSON.parse(json);
            } catch {
              throw new AnthropicError("A Anthropic interrompeu uma chamada de ferramenta no meio.", true);
            }
          }
        }
        return block as AnthropicContentBlock;
      });
    return parseAnthropicTurn({ content, stop_reason: stopReason });
  } catch (error) {
    throw controller.signal.aborted ? new AnthropicError("A Anthropic demorou demais para responder.", true) : error;
  } finally {
    clearTimeout(timer);
  }
}
