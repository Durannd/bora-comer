// Contrato de quem executa o render. As rotas só conhecem isto.
import type { RenderRequest } from "./schemas";

/** Corpo JSON e status HTTP (200 quando ausente) que a rota devolve ao Convex. */
export type RenderReply = { body: unknown; status?: number };

export interface RenderProvider {
  /** Configuração que falta, sem ir à rede (vira 503 e o Convex cai no link /previa). */
  missingConfig(): string | null;
  /** Motivo de não dar para renderizar agora; null quando está pronto. */
  health(): Promise<string | null>;
  /** Reel: dispara e devolve { id }. Slides: espera e devolve { urls }. */
  start(request: RenderRequest, origin: string): Promise<RenderReply>;
  /** Andamento de um Reel disparado por `start`. */
  progress(jobId: string): Promise<RenderReply>;
}
