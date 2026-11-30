// Núcleo do comportamento dos canais de mensagem (puro, igual para WhatsApp e Telegram): para onde vai
// cada evento recebido e quais mensagens saem em cada passo (resposta, confirmação, prévia de post).
// O que é do banco/rede fica em convex/messaging.ts; o que é de cada API fica nos adaptadores.
import { MAX_INPUT_CHARS } from "../copilot";
import { command, parseReplyId, replyId, splitMessage, toWhatsappText, type ReplyAction } from "../whatsapp";
import { LIMITS, PROVIDER_LABEL, type InboundEvent, type OutMsg, type Provider } from "./types";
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

export const mediaReceivedText = (video: boolean) =>
  `Recebi ${video ? "o vídeo" : "a foto"}! A Nina está olhando e já te conto o que ela viu.`;
/**
 * QA-T8 (C15): legenda da foto que é PEDIDO ("faz um post com essa", "usa no reel do smash?") vai para o
 * Assistente; legenda que só descreve ("foto do balcao hj") não: a foto já entra na galeria e a confirmação
 * da Nina é a única mensagem (antes vinham 4, contraditórias).
 */
export function captionIsRequest(caption: string): boolean {
  const t = caption
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
  if (!t) return false;
  if (/\?\s*$/.test(t)) return true;
  return /(^|[\s,.!])(faz|faca|fazer|cria|criar|crie|monta|montar|posta|postar|publica|publicar|usa|usar|use|coloca|colocar|poe|bota|manda|troca|trocar|agenda|agendar|aprova|responde|gera|gerar|quero|queria|pode|preciso|bora fazer|vamos fazer)(?=$|[\s,.!])/.test(t);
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
  needsFinal?: boolean;
  batch?: boolean;
  already?: boolean;
  cancelled?: boolean;
  /** QA-T4: cartão velho: o estado do post dele (para responder o clique). */
  post?: CardPostState;
  /** QA-T4: post que segue esperando OK depois da troca (legenda/estilo): o botão Aprovar vem junto. */
  nextPost?: { postId: string; title: string };
};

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
        ? `✅ Feito: ${out.message}.`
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
  "Pode pedir: o texto de um slide ou cena, a foto de um slide (pela descrição), o título, as hashtags, a chamada (WhatsApp, iFood…), a ordem, tirar um slide, o estilo ou a legenda. É só escrever aqui.";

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
  if (data.pending && data.approvalChoice) {
    messages.push(approvalChoiceMessage(data.approvalChoice, data.pending.label, messageId, provider));
  } else if (data.pending) {
    const warn = data.pending.irreversible ? "\n\n⚠️ Tem coisa que não dá para desfazer: vou repetir o resumo antes." : "";
    messages.push({
      kind: "buttons",
      body: `*Confirma?*\n${toWhatsappText(data.pending.label)}${warn}`,
      buttons: [
        { id: replyId({ kind: "confirmar", messageId }), title: data.pending.count > 1 ? "✅ Confirmar tudo" : "✅ Confirmar" },
        { id: replyId({ kind: "cancelar", messageId }), title: "✖️ Cancelar" },
      ],
    });
  }
  return messages;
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
};

export const renderingText = (p: Pick<PreviewData, "format" | "title">) =>
  p.format === "reel"
    ? `🎬 *${p.title}*: estou gerando o vídeo agora. Em 1 ou 2 minutos eu mando aqui para você aprovar.`
    : `🖼️ *${p.title}*: estou montando as imagens. Em instantes eu mando aqui para você aprovar.`;

/**
 * Prévia de um post: vídeo do Reel ou as imagens (carrossel/álbum), a legenda, o link da prévia completa
 * e os botões "Aprovar e publicar" / "Editar no app" / "Rejeitar" (decisão só com conteudo_publicar).
 */
export function previewMessages(p: PreviewData, postId: string, link: string, provider: Provider): OutMsg[] {
  const header = `*${p.title}*`;
  const messages: OutMsg[] = [];
  if (p.videoUrl && !p.videoTooBig) {
    messages.push({ kind: "video", link: p.videoUrl, caption: `${header}\n\n${p.caption}` });
  } else if (p.imageUrls.length) {
    messages.push({
      kind: "images",
      links: p.imageUrls.slice(0, LIMITS[provider].maxImagesPerGroup),
      caption: `${header}\n\n${p.caption}`,
    });
  } else {
    messages.push({ kind: "text", text: `${header}\n\n${p.caption}` });
  }
  if (p.videoUrl && p.videoTooBig)
    messages.push({ kind: "text", text: `O vídeo é grande para o ${PROVIDER_LABEL[provider]}. Assista aqui: ${p.videoUrl}` });
  // QA-T4: o link vai junto da pergunta com os botões (uma mensagem a menos por prévia).
  const linkText =
    p.format === "reel" && !p.videoUrl
      ? `🎬 *Veja o Reel* e toque em *Gerar vídeo* (abre no celular, vale 48 h):\n${link}\n\nAssim que o vídeo ficar pronto, eu mando ele aqui.`
      : `👀 Prévia completa, do jeito que vai para o Instagram (vale 48 h):\n${link}`;
  // QA-C: "Aprovar e publicar" só com o post esperando OK. Agendado já foi aprovado: publicar antes do
  // horário é o "publica agora" do copiloto (com a confirmação dupla), não um toque no cartão.
  const buttons = [
    ...(p.canPublish && p.status === "aprovacao" ? [{ id: replyId({ kind: "aprovar_post", postId }), title: "Aprovar e publicar" }] : []),
    { id: replyId({ kind: "editar_post", postId }), title: "Editar no app" },
    ...(p.canPublish && p.status === "aprovacao" ? [{ id: replyId({ kind: "rejeitar_post", postId }), title: "Rejeitar" }] : []),
  ];
  messages.push({
    kind: "buttons",
    body: `${linkText}\n\n${
      !p.canPublish
        ? "Seu papel não aprova posts; dá para ver e editar no app."
        : p.status === "aprovacao"
          ? "O que faço com este post?"
          : p.status === "agendado"
            ? "Já está agendado. Para mudar o horário, é só me dizer."
            : p.status === "publicado"
              ? "Esse post já foi publicado."
              : "Para mudar algo, abra no app."
    }`,
    buttons,
  });
  return messages;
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
