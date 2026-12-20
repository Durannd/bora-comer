// Interface de provedor de mensagens: o que o núcleo (convex/messaging.ts) precisa de cada canal.
// A parte pura (parse do webhook, assinatura, formatação, limites) fica em lib/messaging/*; aqui é a rede.
import type { Id } from "../_generated/dataModel";
import type { ActionCtx } from "../_generated/server";
import type { InboundEvent, OutMsg, Provider, ProviderLimits, SendResult } from "../lib/messaging/types";

export interface MessagingProvider {
  id: Provider;
  limits: ProviderLimits;
  /** Envs completas? Sem elas nada sai (o envio fica registrado como "desligado"). */
  configured(): boolean;
  /** Envia em ordem (respeitando a janela do provedor) e registra cada envio. `businessId`: de qual negócio é, quando a pessoa tem mais de um. */
  send(ctx: ActionCtx, to: string, messages: OutMsg[], businessId?: Id<"businesses">): Promise<SendResult>;
  /** Baixa a mídia recebida com teto de tamanho (ConvexError com `tooBig` acima dele). */
  download(ref: string, maxBytes: number, tooBig: string): Promise<{ bytes: ArrayBuffer; mime: string }>;
  /** "Digitando…" enquanto o copiloto pensa (melhor esforço). */
  typing(event: InboundEvent): Promise<void>;
  /** Confirma o recebimento de um clique de botão (Telegram: answerCallbackQuery). Melhor esforço. */
  acknowledge(event: InboundEvent): Promise<void>;
  /**
   * Passo de identidade próprio do provedor antes do núcleo (Telegram: /start com código, contato, /sair).
   * true = o evento já foi tratado.
   */
  identity?(ctx: ActionCtx, event: InboundEvent, linked: boolean, real?: boolean): Promise<boolean>;
  /**
   * QA-T4: tira os botões dos cartões já enviados com estes ids (chatMessage ou post) — o cartão ficou velho.
   * Só o Telegram edita mensagem enviada; no WhatsApp o clique no botão velho responde com o estado.
   */
  retire?(ctx: ActionCtx, refs: string[]): Promise<void>;
}
