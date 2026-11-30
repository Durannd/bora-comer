// Núcleo do comportamento dos canais de mensagem (puro, igual para WhatsApp e Telegram): para onde vai
// cada evento recebido e quais mensagens saem em cada passo (resposta, confirmação, prévia de post).
// O que é do banco/rede fica em convex/messaging.ts; o que é de cada API fica nos adaptadores.
import { MAX_INPUT_CHARS } from "../copilot";
import { command, parseReplyId, replyId, splitMessage, toWhatsappText, type ReplyAction } from "../whatsapp";
import { LIMITS, PROVIDER_LABEL, type InboundEvent, type OutButton, type OutMsg, type Provider } from "./types";
import { isSuggestionKey, SUGGESTIONS } from "../suggestions";

// ---------- Textos ----------

export const UNKNOWN_MESSAGE: Record<Provider, string> = {
  whatsapp:
    "Oi! Este número não está cadastrado no Boca a Boca. Peça ao dono do negócio para adicionar seu WhatsApp na tela Equipe e escreva de novo.",
  telegram:
    "Oi! Não reconheci sua conta no Boca a Boca. Conecte pelo app (Ajustes → Conectar Telegram) ou toque em *Compartilhar meu número*: vale o mesmo número cadastrado na tela Equipe.",
};
export const LIMIT_MESSAGE = "Recebi muitas mensagens em pouco tempo. Espere uns minutos e tente de novo.";
const HELP_BODY =
  'Sou o *Boca*, o assistente do seu negócio. Por aqui dá para fazer tudo:\n1. Perguntar (texto ou áudio): avaliações, posts, plano, números\n2. Pedir: "faz um reel do brunch", "aprova a resposta", "roda a Lia" (várias coisas numa mensagem só)\n3. Mandar fotos e vídeos: entram na biblioteca da Nina\n4. Dizer o que posso fazer sozinho: "pode responder os elogios sem me perguntar"\n5. Avisos: "me manda o resumo às 21h"\n\nA conversa é a mesma do app. Tem mais de um negócio? Escreva *trocar negócio*.';
export const HELP_MESSAGE: Record<Provider, string> = {
  whatsapp: HELP_BODY,
  telegram: `${HELP_BODY}\nPara desconectar este Telegram, mande /sair.`,
};
export const UNSUPPORTED_MESSAGE = "Por aqui eu entendo texto, áudio, fotos e vídeos.";
/** Clique num botão que não é (mais) nosso: id inválido, cortado ou de uma versão antiga do cartão. */
export const STALE_BUTTON_MESSAGE = "Esse botão não vale mais. Me diga por escrito o que você quer fazer.";
export const GENERIC_ERROR = "Tive um problema agora. Tente de novo em instantes.";
export const BUSINESS_NOT_FOUND = "Não achei esse negócio. Escreva *trocar negócio*.";
export const MEDIA_ONLY_MESSAGE = "Por aqui a biblioteca aceita só fotos e vídeos.";
export const NO_AUDIO_MESSAGE = "Ainda não consigo ouvir áudios por aqui. Pode escrever?";

// ---------- Roteamento do evento ----------

export type Route =
  | { type: "unknown" }
  | { type: "choose_business"; businessId: string }
  | { type: "help" }
  | { type: "confirm"; messageId: string; accept: boolean; final: boolean; kind: "confirmar" | "cancelar" | "confirmar_final" }
  | { type: "post_decision"; postId: string; decision: "aprovar_post" | "rejeitar_post" }
  | { type: "block_action"; postId: string; action: BlockButton }
  | { type: "approval_choice"; messageId: string; choice: "agora" | "sugerido" | "agendar" }
  | { type: "edit_post" }
  | { type: "preview_post"; postId: string }
  | { type: "edit_more" }
  | { type: "ask_business"; byCommand: boolean }
  | { type: "no_current" }
  | { type: "text"; text: string }
  | { type: "audio" }
  | { type: "media" }
  | { type: "ignore" }
  | { type: "stale_button" }
  | { type: "unsupported" };

/**
 * Para onde vai o evento, na MESMA ordem para todos os provedores: identidade → botões (que resolvem o
 * negócio pelo próprio documento) → escolha de negócio → conteúdo. Nada aqui é permissão: cada passo
 * revalida papel e capacidade no banco.
 */
export function routeEvent(event: Pick<InboundEvent, "kind" | "payload">, who: { candidates: number; hasCurrent: boolean }): Route {
  if (!who.candidates) return { type: "unknown" };
  const action: ReplyAction | null = event.kind === "button" ? parseReplyId(event.payload.replyId) : null;
  const cmd = event.kind === "text" && !event.payload.noCommand ? command(event.payload.text) : null;
  if (action?.kind === "negocio") return { type: "choose_business", businessId: action.businessId };
  if (cmd === "ajuda") return { type: "help" };
  if (action?.kind === "confirmar" || action?.kind === "cancelar" || action?.kind === "confirmar_final")
    return {
      type: "confirm",
      messageId: action.messageId,
      accept: action.kind !== "cancelar",
      final: action.kind === "confirmar_final",
      kind: action.kind,
    };
  if (action?.kind === "quando_agora" || action?.kind === "quando_sugerido" || action?.kind === "quando_agendar")
    return {
      type: "approval_choice",
      messageId: action.messageId,
      choice: action.kind === "quando_agora" ? "agora" : action.kind === "quando_sugerido" ? "sugerido" : "agendar",
    };
  if (action?.kind === "aprovar_post" || action?.kind === "rejeitar_post")
    return { type: "post_decision", postId: action.postId, decision: action.kind };
  if (action?.kind === "editar_post") return { type: "edit_post" };
  if (action?.kind === "mudar_mais") return { type: "edit_more" };
  if (action && action.kind in BLOCK_ACTION) return { type: "block_action", postId: (action as { postId: string }).postId, action: action.kind as BlockButton };
  if (cmd === "trocar_negocio" || (!who.hasCurrent && who.candidates > 1))
    return { type: "ask_business", byCommand: cmd === "trocar_negocio" };
  if (!who.hasCurrent) return { type: "no_current" };
  // QA-T6: "Ver prévia" precisa do negócio atual (a prévia vai pelo canal de quem tocou).
  if (action?.kind === "ver_previa") return { type: "preview_post", postId: action.postId };
  // S1: "Fazer carrossel" / "Manter story" é uma resposta em texto ao copiloto (ele lê a sugestão guardada).
  if (action?.kind === "formato_fazer" || action?.kind === "formato_manter")
    return { type: "text", text: formatChoiceText(action.kind, action.format) };
  // QA-T4: botão de sugestão = o texto dela como mensagem do dono (mesmo fluxo e mesmas travas).
  if (action?.kind === "sugestao" && isSuggestionKey(action.key)) return { type: "text", text: SUGGESTIONS[action.key].text };
  if (event.kind === "button") return { type: "stale_button" };
  switch (event.kind) {
    case "text":
      return { type: "text", text: event.payload.text ?? "" };
    case "audio":
      return { type: "audio" };
    case "image":
    case "video":
      return { type: "media" };
    case "other":
      if (event.payload.rawType === "document") return { type: "media" };
      return event.payload.rawType === "reaction" || event.payload.rawType === "service" ? { type: "ignore" } : { type: "unsupported" };
    default:
      return { type: "unsupported" };
  }
}

// S1: nome do formato nos botões e no texto que o clique vira.
const FORMAT_BUTTON_NAME: Record<string, string> = { reel: "Reel", carrossel: "carrossel", foto: "post de foto", post: "post", story: "story" };
export const formatChoiceText = (kind: "formato_fazer" | "formato_manter", format: string) =>
  `${kind === "formato_fazer" ? "Fazer" : "Manter"} ${FORMAT_BUTTON_NAME[format] ?? format}`;

/** Mídia aceita na biblioteca: só foto e vídeo com referência no provedor. Devolve o mime limpo. */
export function libraryMime(event: Pick<InboundEvent, "payload">): string | null {
  const mime = (event.payload.mimeType ?? "").split(";")[0].trim().toLowerCase();
  return event.payload.mediaRef && /^(image|video)\//.test(mime) ? mime : null;
}

/** Várias mensagens seguidas viram uma pergunta só (as mais recentes, se passar do limite). */
export function joinTexts(texts: string[]): string {
  const joined = texts.filter(Boolean).join("\n");
  return joined.length > MAX_INPUT_CHARS ? joined.slice(-MAX_INPUT_CHARS) : joined;
}

export function defaultFilename(provider: Provider, mime: string, at: number): string {
  const ext =
    mime
      .split("/")[1]
      ?.replace("jpeg", "jpg")
      .replace(/[^a-z0-9]/g, "") || "bin";
  return `${provider}-${new Date(at).toISOString().slice(0, 19).replace(/[:T]/g, "-")}.${ext}`;
}

export const captionQuestion = (provider: Provider, video: boolean, caption: string) =>
  `Mandei ${video ? "um vídeo" : "uma foto"} pela biblioteca do ${PROVIDER_LABEL[provider]} com esta legenda: ${caption}`;
export const mediaTooBigText = (maxBytes: number) => `Arquivo acima de ${Math.round(maxBytes / (1024 * 1024))} MB. Envie um corte menor.`;

// ---------- Mensagens de cada passo ----------

export function businessListMessage(byCommand: boolean, candidates: Array<{ businessId: string; name: string }>): OutMsg {
  return {
    kind: "list",
    body: byCommand ? "Com qual negócio você quer falar?" : "Seu número está em mais de um negócio. Com qual você quer falar?",
    button: "Escolher negócio",
    rows: candidates.map((c) => ({ id: replyId({ kind: "negocio", businessId: c.businessId }), title: c.name })),
  };
}

export type ConfirmOutcome = {
  ok: boolean;
  message: string;
  /** QA-C2 M2: a ação só foi PEDIDA (job na fila): "Pedi", não "Feito", até o resultado chegar. */
  queued?: boolean;
  needsFinal?: boolean;
  batch?: boolean;
  already?: boolean;
  cancelled?: boolean;
  /** QA-T4: cartão velho: o estado do post dele (para responder o clique). */
  post?: CardPostState;
  /** QA-T4: post que segue esperando OK depois da troca (legenda/estilo): o botão Aprovar vem junto. */
  nextPost?: { postId: string; title: string };
};

/** "✅ Feito: …" quando já aconteceu; "⏳ Pedi: …" quando o pedido entrou na fila (o resultado vem depois). */
export function doneText(message: string, queued?: boolean): string {
  return queued ? `⏳ Pedi: ${message}.` : `✅ Feito: ${message}.`;
}

/**
 * Resultado do botão ✅/✖️: o 2º toque (irreversível) ou o texto do resultado. Cartão já resolvido (toque
 * duplo, callback repetido): nada; o resultado do 1º toque já foi mandado e o clique já foi respondido.
 */
export function confirmMessages(
  out: ConfirmOutcome,
  route: { kind: "confirmar" | "cancelar" | "confirmar_final"; messageId: string },
): OutMsg[] {
  // QA-T4: clique num cartão já resolvido/cancelado: o estado atual e o próximo passo, nunca silêncio.
  if (out.already) return [{ kind: "text", text: staleCardText(out.post ?? null, Boolean(out.cancelled)) }];
  if (out.needsFinal)
    return [
      {
        kind: "buttons",
        body: out.message,
        buttons: [
          { id: replyId({ kind: "confirmar_final", messageId: route.messageId }), title: "Sim, pode fazer" },
          { id: replyId({ kind: "cancelar", messageId: route.messageId }), title: "✖️ Cancelar" },
        ],
      },
    ];
  const text = out.batch
    ? toWhatsappText(out.message)
    : out.ok
      ? route.kind !== "cancelar"
        ? doneText(out.message, out.queued)
        : "Cancelado."
      : `Não deu: ${out.message}`;
  if (out.nextPost)
    return [
      {
        kind: "buttons",
        body: `${text}\n\n*${out.nextPost.title}* segue esperando o seu OK.`,
        buttons: [
          { id: replyId({ kind: "aprovar_post", postId: out.nextPost.postId }), title: "Aprovar e publicar" },
          { id: replyId({ kind: "editar_post", postId: out.nextPost.postId }), title: "Editar no app" },
        ],
      },
    ];
  return [{ kind: "text", text }];
}

/** QA-T4: estado do post de um cartão velho (o clique responde com ele e o próximo passo). */
export type CardPostState = { title: string; status: string; when?: string } | null;

/**
 * Clique num cartão sem ação pendente (resolvido, cancelado ou trocado): em vez de silêncio, o estado atual
 * do post e o que fazer agora. Sem post (cartão de outra ação): só que já foi resolvido/cancelado.
 */
export function staleCardText(post: CardPostState, cancelled: boolean): string {
  if (!post) return cancelled ? "Esse pedido foi cancelado. Se quiser, é só me pedir de novo." : "Esse cartão já foi resolvido. Se precisar de mais alguma coisa, é só me dizer.";
  const head = cancelled ? "Esse cartão foi cancelado" : "Esse cartão já foi resolvido";
  const t = `*“${post.title}”*`;
  switch (post.status) {
    case "aprovacao":
      return `${head}: o post ${t} segue esperando o seu OK. Para publicar, me diga quando (ex.: "posta sexta 19h").`;
    case "agendado":
      return `${head}: o post ${t} está agendado${post.when ? ` para ${post.when}` : ""}. Para mudar, é só me dizer o novo horário.`;
    case "publicando":
      return `${head}: o post ${t} está saindo agora. Eu aviso aqui quando sair, com o link.`;
    case "publicado":
      return `${head}: o post ${t} já foi publicado.`;
    case "rejeitado":
      return `${head}: o post ${t} foi descartado. Se quiser, peço outro à Nina.`;
    default:
      return `${head}: o post ${t} está em Posts, no app.`;
  }
}

export type ReplyData = {
  content: string;
  status: string;
  pending: { label: string; count: number; irreversible: boolean } | null;
  /** S1: sugestão de formato sem resposta: os botões "Fazer X" / "Manter Y". */
  formatChoice?: { pedido: string; recomendado: string; aberto?: boolean } | null;
  /** QA-T4: botões de sugestão (chaves do catálogo) para resposta sem nenhum outro botão. */
  suggestions?: string[];
  /** P1: cartão de aprovação sem horário → as 3 opções (horário sugerido já formatado). */
  approvalChoice?: { suggested: string; suggestedShort: string; suggestedDayTime?: string; reason?: string } | null;
  /** QA-T6: a resposta editou este post: Aprovar / Ver prévia / Mudar mais. */
  editedPost?: { postId: string; canApprove: boolean } | null;
  /** QA-T7 · C03: "qual você quer publicar?" com os posts citados: um botão por post. */
  postChoices?: Array<{ postId: string; title: string }>;
};

/** QA-T6: resposta do botão "Mudar mais". */
export const EDIT_MORE_TEXT =
  "Pode pedir: o texto de um slide ou cena, a foto de um slide (pela descrição), o título, as hashtags, a chamada (WhatsApp, direct…), a ordem, tirar um slide, o estilo ou a legenda. É só escrever aqui.";

/** QA-T6: os botões depois de uma edição pela conversa (até 3, cabem no WhatsApp). */
export function editedPostButtons(e: NonNullable<ReplyData["editedPost"]>): Array<{ id: string; title: string }> {
  return [
    ...(e.canApprove ? [{ id: replyId({ kind: "aprovar_post", postId: e.postId }), title: "Aprovar" }] : []),
    { id: replyId({ kind: "ver_previa", postId: e.postId }), title: "Ver prévia" },
    { id: replyId({ kind: "mudar_mais", postId: e.postId }), title: "Mudar mais" },
  ];
}

/**
 * P1 · "quando publicar?": Publicar agora / Agendar / No horário sugerido. O WhatsApp corta o botão em
 * 20 caracteres: lá o horário completo vai no corpo e o botão fica curto ("Sugerido: dom 19h").
 */
export function approvalChoiceMessage(
  c: NonNullable<ReplyData["approvalChoice"]>,
  label: string,
  messageId: string,
  provider: Provider,
): OutMsg {
  const why = c.reason ? `, ${c.reason}` : "";
  const title = toWhatsappText(label.split("\n\n")[0]);
  return {
    kind: "buttons",
    body: `*${title}*\nSugestão da Nina: ${c.suggested}${why}.`,
    buttons: [
      { id: replyId({ kind: "quando_agora", messageId }), title: "Publicar agora" },
      { id: replyId({ kind: "quando_agendar", messageId }), title: "Agendar" },
      {
        id: replyId({ kind: "quando_sugerido", messageId }),
        title:
          provider === "whatsapp"
            ? `Sugerido: ${c.suggestedShort}`
            : `No horário sugerido (${c.suggestedDayTime ?? c.suggested}${c.reason ? `, ${c.reason}` : ""})`,
      },
    ],
  };
}

/** Resposta do copiloto: o texto (em pedaços) e, se houver ação pendente, os botões Confirmar/Cancelar. */
/** QA-T4: travessão do modelo ("agora — ele chega") vira vírgula no canal (o dono não escreve assim). */
export const noDash = (t: string) => t.replace(/[ \t]+[—–][ \t]+/g, ", ");

export function replyMessages(data: ReplyData, messageId: string, provider: Provider): OutMsg[] {
  const text = noDash(toWhatsappText(data.content)) || (data.status === "erro" ? GENERIC_ERROR : "");
  const messages: OutMsg[] = splitMessage(text, LIMITS[provider].maxText).map((t) => ({ kind: "text" as const, text: t }));
  // S1: a própria pergunta ("Qual prefere?") leva os dois botões.
  const choice = data.formatChoice;
  const last = messages.at(-1);
  if (choice && !data.pending && last?.kind === "text") {
    messages.pop();
    messages.push({
      kind: "buttons",
      body: last.text,
      buttons: [
        { id: replyId({ kind: "formato_fazer", format: choice.recomendado }), title: formatChoiceText("formato_fazer", choice.recomendado) },
        // QA-T5: sem formato pedido, as duas são opções ("Fazer carrossel" / "Fazer post de foto").
        {
          id: replyId({ kind: "formato_manter", format: choice.pedido }),
          title: choice.aberto ? formatChoiceText("formato_fazer", choice.pedido === "post" ? "foto" : choice.pedido) : formatChoiceText("formato_manter", choice.pedido),
        },
      ],
    });
  }
  // QA-T6: depois de editar, os próximos passos do post (no lugar das sugestões genéricas).
  const edited = data.editedPost;
  const end = messages.at(-1);
  if (edited && !data.pending && !choice && end?.kind === "text") {
    if (end.text.length <= 1000) {
      messages.pop();
      messages.push({ kind: "buttons", body: end.text, buttons: editedPostButtons(edited) });
    } else messages.push({ kind: "buttons", body: "E agora?", buttons: editedPostButtons(edited) });
  }
  // QA-T7 · C03: "qual post?" leva os posts como botões (o toque abre o cartão de quando publicar).
  const posts = (data.postChoices ?? []).slice(0, Math.min(3, LIMITS[provider].maxButtons));
  const atEnd = messages.at(-1);
  const max = provider === "whatsapp" ? 20 : 40;
  if (!data.pending && !choice && !edited && posts.length && atEnd?.kind === "text") {
    const buttons = posts.map((p) => ({
      id: replyId({ kind: "aprovar_post", postId: p.postId }),
      title: p.title.length > max ? `${p.title.slice(0, max - 1).trimEnd()}…` : p.title,
    }));
    if (atEnd.text.length <= 1000) {
      messages.pop();
      messages.push({ kind: "buttons", body: atEnd.text, buttons });
    } else messages.push({ kind: "buttons", body: "Qual deles?", buttons });
  }
  // QA-T4: resposta sem botão nenhum ganha 2 a 3 sugestões (WhatsApp: até 3, título curto).
  const keys = (data.suggestions ?? []).filter(isSuggestionKey).slice(0, Math.min(3, LIMITS[provider].maxButtons));
  const tail = messages.at(-1);
  if (!data.pending && !choice && !edited && !posts.length && keys.length >= 2 && tail?.kind === "text") {
    const buttons = keys.map((k) => ({
      id: replyId({ kind: "sugestao", key: k }),
      title: provider === "whatsapp" ? SUGGESTIONS[k].short : SUGGESTIONS[k].text,
    }));
    if (tail.text.length <= 1000) {
      messages.pop();
      messages.push({ kind: "buttons", body: tail.text, buttons });
    } else messages.push({ kind: "buttons", body: "Quer seguir com alguma destas?", buttons });
  }
  let card: Extract<OutMsg, { kind: "buttons" }> | null = null;
  if (data.pending && data.approvalChoice) {
    card = approvalChoiceMessage(data.approvalChoice, data.pending.label, messageId, provider) as Extract<OutMsg, { kind: "buttons" }>;
  } else if (data.pending) {
    const warn = data.pending.irreversible ? "\n\n⚠️ Tem coisa que não dá para desfazer: vou repetir o resumo antes." : "";
    card = {
      kind: "buttons",
      body: `*Confirma?*\n${toWhatsappText(data.pending.label)}${warn}`,
      buttons: [
        { id: replyId({ kind: "confirmar", messageId }), title: data.pending.count > 1 ? "✅ Confirmar tudo" : "✅ Confirmar" },
        { id: replyId({ kind: "cancelar", messageId }), title: "✖️ Cancelar" },
      ],
    };
  }
  if (card) messages.push(...withCard(messages.pop(), card, provider, Boolean(data.approvalChoice)));
  return messages;
}

/** T9: corpo de cartão (com o texto da resposta em cima) que ainda cabe numa mensagem do canal. */
const CARD_BODY_MAX: Record<Provider, number> = { whatsapp: 1024, telegram: 3500 };

/**
 * T9: frase da resposta que só manda usar os botões ("Confirme nos botões abaixo", "Posso fazer isso?",
 * "Quando publicar X?") — o cartão logo abaixo já diz isso; junto dele seria pergunta em dobro.
 */
function isCardFiller(sentence: string, approval: boolean): boolean {
  const t = sentence.trim();
  if (!t) return true;
  if (/\b(bot(ão|ões)|cart[ãa]o|abaixo|aqui embaixo)\b/i.test(t) && /\b(confirm|escolh|toque|toca|clique|use|aperte|selecion)/i.test(t)) return true;
  if (t.length <= 70 && /^(posso|pode(mos)?|quer que eu|confirma)\b[^?]*\?$/i.test(t)) return true;
  if (approval && t.length <= 90 && /^(e )?quando (você )?(quer )?(publicar|postar|devo publicar|sai)\b[^?]*\?$/i.test(t)) return true;
  return false;
}

export function stripCardFiller(text: string, approval = false): string {
  return text
    .split("\n")
    .map((line) =>
      line
        .split(/(?<=[.!?])[ \t]+/)
        .filter((sentence) => !isCardFiller(sentence, approval))
        .join(" "),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * T9: a resposta e o cartão de confirmação numa mensagem só (antes: "Confirme nos botões abaixo." e,
 * logo depois, o cartão). Texto que não cabe no corpo do cartão fica numa mensagem própria, como antes.
 */
function withCard(last: OutMsg | undefined, card: Extract<OutMsg, { kind: "buttons" }>, provider: Provider, approval: boolean): OutMsg[] {
  if (!last) return [card];
  if (last.kind !== "text") return [last, card];
  const lead = stripCardFiller(last.text, approval);
  const body = lead ? `${lead}\n\n${card.body}` : card.body;
  return body.length <= CARD_BODY_MAX[provider] ? [{ ...card, body }] : [last, card];
}

export const textMessages = (markdown: string, provider: Provider): OutMsg[] =>
  splitMessage(toWhatsappText(markdown), LIMITS[provider].maxText).map((t) => ({ kind: "text" as const, text: t }));

export type PreviewData = {
  canPublish: boolean;
  status: string;
  format: string;
  title: string;
  caption: string;
  videoUrl: string | null;
  videoTooBig: boolean;
  imageUrls: string[];
  /** T9: arquivos para baixar (MP4 do Reel ou as imagens), para postar no Status, TikTok etc. */
  downloadUrls?: string[];
};

export const renderingText = (p: Pick<PreviewData, "format" | "title">) =>
  p.format === "reel"
    ? `🎬 *${p.title}*: estou gerando o vídeo agora. Em 1 ou 2 minutos eu mando aqui para você aprovar.`
    : `🖼️ *${p.title}*: estou montando as imagens. Em instantes eu mando aqui para você aprovar.`;

/** T9: o aviso que acompanha a prévia ("A Nina terminou…") vai dentro dela: sem o "mando aqui embaixo". */
export const leadForPreview = (lead: string | undefined) =>
  (lead ?? "")
    .replace(/\s*Mando a prévia aqui embaixo\./g, "")
    .trim();

/** T9: botões/linha de download (Telegram: botão de link; WhatsApp: o link no texto do cartão). */
function downloadsOf(p: PreviewData, provider: Provider): { buttons: OutButton[]; text: string } {
  const urls = (p.downloadUrls ?? []).filter((u) => /^https:\/\//.test(u)).slice(0, LIMITS[provider].maxImagesPerGroup);
  if (!urls.length) return { buttons: [], text: "" };
  const video = p.format === "reel" && Boolean(p.videoUrl);
  if (provider === "telegram")
    return {
      buttons: urls.map((url, i) => ({
        id: "",
        url,
        title: urls.length === 1 ? (video ? "⬇️ Baixar vídeo" : "⬇️ Baixar imagem") : `⬇️ ${i + 1}`,
      })),
      text: "",
    };
  const text =
    urls.length === 1
      ? `⬇️ Baixar ${video ? "o vídeo" : "a imagem"} (Status, TikTok…): ${urls[0]}`
      : `⬇️ Baixar as imagens (Status, TikTok…):\n${urls.map((u, i) => `${i + 1}. ${u}`).join("\n")}`;
  return { buttons: [], text };
}

/**
 * Prévia de um post: vídeo do Reel ou as imagens (carrossel/álbum), a legenda, o link da prévia completa
 * e os botões "Aprovar e publicar" / "Editar no app" / "Rejeitar" (decisão só com conteudo_publicar).
 * T9: `lead` (o aviso do que foi feito, ex.: "A Nina terminou…") vai dentro da prévia; no Telegram, foto
 * ou vídeo saem numa mensagem só (legenda + link + botões na mídia); álbum e WhatsApp: mídia + um cartão.
 */
export function previewMessages(p: PreviewData, postId: string, link: string, provider: Provider, lead?: string): OutMsg[] {
  const header = `*${p.title}*`;
  const postText = `${header}\n\n${p.caption}`;
  const intro = leadForPreview(lead);
  // QA-T4: o link vai junto da pergunta com os botões (uma mensagem a menos por prévia).
  const linkText =
    p.format === "reel" && !p.videoUrl
      ? `🎬 *Veja o Reel* e toque em *Gerar vídeo* (abre no celular, vale 48 h):\n${link}\n\nAssim que o vídeo ficar pronto, eu mando ele aqui.`
      : `👀 Prévia completa, do jeito que vai para o Instagram (vale 48 h):\n${link}`;
  // QA-C: "Aprovar e publicar" só com o post esperando OK. Agendado já foi aprovado: publicar antes do
  // horário é o "publica agora" do copiloto (com a confirmação dupla), não um toque no cartão.
  const buttons: OutButton[] = [
    ...(p.canPublish && p.status === "aprovacao" ? [{ id: replyId({ kind: "aprovar_post", postId }), title: "Aprovar e publicar" }] : []),
    { id: replyId({ kind: "editar_post", postId }), title: "Editar no app" },
    ...(p.canPublish && p.status === "aprovacao" ? [{ id: replyId({ kind: "rejeitar_post", postId }), title: "Rejeitar" }] : []),
  ];
  const question = !p.canPublish
    ? "Seu papel não aprova posts; dá para ver e editar no app."
    : p.status === "aprovacao"
      ? "O que faço com este post?"
      : p.status === "agendado"
        ? "Já está agendado. Para mudar o horário, é só me dizer."
        : p.status === "publicado"
          ? "Esse post já foi publicado."
          : "Para mudar algo, abra no app.";
  const download = downloadsOf(p, provider);
  const tooBig = p.videoUrl && p.videoTooBig ? `O vídeo é grande para o ${PROVIDER_LABEL[provider]}. Assista aqui: ${p.videoUrl}` : "";
  const video = Boolean(p.videoUrl && !p.videoTooBig);
  const allButtons = [...buttons, ...download.buttons];
  // Telegram: foto/vídeo com a legenda, o link e os botões numa mensagem só (cabendo na legenda).
  const single = video ? p.videoUrl! : !p.videoUrl && p.imageUrls.length === 1 ? p.imageUrls[0] : null;
  if (provider === "telegram" && single) {
    const caption = [intro, postText, linkText, question].filter(Boolean).join("\n\n");
    if (caption.length <= LIMITS.telegram.maxCaption) return [{ kind: video ? "video" : "image", link: single, caption, buttons: allButtons }];
  }
  const card = (withPost: boolean) =>
    [intro, withPost ? postText : "", tooBig, linkText, download.text, question].filter(Boolean).join("\n\n");
  // Sem mídia: o post vai no próprio cartão (uma mensagem), se couber.
  if (!video && !p.imageUrls.length) {
    const body = card(true);
    if (body.length <= CARD_BODY_MAX[provider]) return [{ kind: "buttons", body, buttons: allButtons }];
    return [
      { kind: "text", text: postText },
      { kind: "buttons", body: card(false), buttons: allButtons },
    ];
  }
  const media: OutMsg = video
    ? { kind: "video", link: p.videoUrl!, caption: postText }
    : { kind: "images", links: p.imageUrls.slice(0, LIMITS[provider].maxImagesPerGroup), caption: postText };
  const body = card(false);
  // WhatsApp: corpo do cartão até 1024; os links de download saem se não couberem (a mídia já dá para salvar).
  const fitted = body.length <= CARD_BODY_MAX[provider] ? body : [intro, tooBig, linkText, question].filter(Boolean).join("\n\n");
  return [media, { kind: "buttons", body: fitted, buttons: allButtons }];
}

// ---------- QA-F1 · Post bloqueado pela trava anti-promessa ----------

export type BlockButton = "oferta_post" | "reescrever_post" | "forcar_post" | "forcar_post_final";
const BLOCK_ACTION: Record<BlockButton, "oferta" | "reescrever" | "forcar" | "forcar_final"> = {
  oferta_post: "oferta",
  reescrever_post: "reescrever",
  forcar_post: "forcar",
  forcar_post_final: "forcar_final",
};
export const blockActionOf = (b: BlockButton) => BLOCK_ACTION[b];

export type BlockCard = { postId: string; title: string; reason: string; labels: string[]; promise: boolean; canOverride: boolean };

const quoteLabels = (labels: string[]) => [...new Set(labels)].map((l) => `“${l}”`).join(", ");

/**
 * O aviso do post bloqueado: motivo + as 3 saídas (cadastrar a oferta, pedir à Nina, publicar mesmo assim).
 * WhatsApp aceita até 3 botões de 20 caracteres; no Telegram o texto do botão diz o termo.
 */
export function blockCardMessages(card: BlockCard, provider: Provider): OutMsg[] {
  const reason = card.reason.replace(/[.!]+$/, "");
  if (!card.promise)
    return [{ kind: "text", text: `⚠️ O post *“${card.title}”* não saiu: ${reason}. Ele voltou para a fila de aprovação.` }];
  const terms = quoteLabels(card.labels) || "uma promessa";
  const tg = provider === "telegram";
  const buttons = [
    { id: replyId({ kind: "oferta_post", postId: card.postId }), title: tg ? `Cadastrar ${terms} como oferta` : "Cadastrar oferta" },
    { id: replyId({ kind: "reescrever_post", postId: card.postId }), title: tg ? "Pedir à Nina para reescrever" : "Nina reescreve" },
    ...(card.canOverride
      ? [{ id: replyId({ kind: "forcar_post", postId: card.postId }), title: tg ? "Publicar mesmo assim" : "Publicar assim" }]
      : []),
  ];
  return [
    {
      kind: "buttons",
      body: `⚠️ O post *“${card.title}”* não saiu: o texto cita ${terms}, que não está nas ofertas cadastradas.\n\nSe é verdade, cadastre como oferta e eu publico. Se não, a Nina reescreve o trecho.`,
      buttons,
    },
  ];
}

/** 2º passo do "Publicar mesmo assim": confirmação reforçada (fica registrado quem e quando). */
export function overrideConfirmMessages(card: Pick<BlockCard, "postId" | "title" | "labels">, provider: Provider): OutMsg[] {
  const tg = provider === "telegram";
  return [
    {
      kind: "buttons",
      body: `Tem certeza? O post *“${card.title}”* vai ao ar prometendo ${quoteLabels(card.labels) || "algo"} sem estar nas ofertas cadastradas. Se um cliente cobrar, vale o que está no post. Fica registrado que foi você, agora.`,
      buttons: [
        { id: replyId({ kind: "forcar_post_final", postId: card.postId }), title: tg ? "Sim, publicar mesmo assim" : "Sim, publicar" },
        { id: replyId({ kind: "reescrever_post", postId: card.postId }), title: tg ? "Pedir à Nina para reescrever" : "Nina reescreve" },
      ],
    },
  ];
}
