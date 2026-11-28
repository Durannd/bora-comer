// Mensagem amigável a partir de um erro do Convex. Em produção o Convex esconde a mensagem de
// `Error` comum ("Server Error"); só o `ConvexError.data` chega ao cliente.
import { ConvexError } from "convex/values";

export const GENERIC_ERROR = "Não deu certo agora. Tente de novo em instantes.";

/** Erro do PRÓPRIO navegador com texto já amigável (ex.: falha ao gerar as imagens dos slides). */
export class UserError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UserError";
  }
}

function fromData(data: unknown): string | null {
  if (typeof data === "string") return data.trim() || null;
  if (data && typeof data === "object") {
    const d = data as Record<string, unknown>;
    for (const k of ["message", "mensagem", "erro"])
      if (typeof d[k] === "string" && (d[k] as string).trim()) return (d[k] as string).trim();
  }
  return null;
}

/** Lê `ConvexError.data` (string ou { message }); nunca expõe a mensagem técnica do servidor. */
export function errorMessage(error: unknown, fallback = GENERIC_ERROR): string {
  if (error instanceof ConvexError) return fromData(error.data) ?? fallback;
  if (error instanceof UserError) return error.message || fallback;
  // ConvexError atravessando fronteiras de bundle pode perder o protótipo: confere o formato.
  if (error && typeof error === "object" && "data" in error) return fromData((error as { data: unknown }).data) ?? fallback;
  return fallback;
}
