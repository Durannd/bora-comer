// QA-T5 · Travas do servidor para falhas vistas em produção (29/11), com o modelo real:
// - comentário solto ("liberou limite", "kkk", "pera") virava aprovar/publicar;
// - "publica um agora também" antecipava o post que acabou de ser agendado (sumia da Agenda);
// - "troca o pão para pão de brioche" reescrevia a legenda inteira numa frase.
// Puro e determinístico: a decisão sai daqui, não do humor do modelo.
import { corta } from "./text";
import { isBareConfirm } from "./ambiguity";

const norm = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Ferramentas que decidem o destino de um post (aprovar, publicar, reagendar, rejeitar). */
export const POST_DECISION_TOOLS = /^(aprovar_post|publicar_agora|reagendar_post|rejeitar_post)$/;

const DECISION_WORDS =
  /\b(aprov\w*|ok|okay|pode|sim|apag\w*|exclu\w*|delet\w*|remov\w*|joga\w*|coloca\w*|bota\w*|lanc\w*|fechou|segue|no ar|insta\w*|quando|melhor|feriado|ontem|posta\w*|postar|post[ae]|public\w*|agend\w*|reagend\w*|antecip\w*|manda\w*|sobe|subir|solta\w*|rejeit\w*|descart\w*|cancel\w*|segur\w*|desist\w*|nao quero mais|tira\w*|adia\w*|muda\w* (o )?(dia|horario|hora)|horario|amanha|hoje|agora|depois|noite|tarde|manha|almoco|jantar|segunda|terca|quarta|quinta|sexta|sabado|domingo|\d{1,2} ?h|\d{1,2}:\d{2}|dia \d{1,2}|semana|vai|bora|fechado|isso|beleza|blz|confirm\w*)\b/;

/**
 * A mensagem pede (ou aceita) uma decisão sobre post? "aprova", "pode postar", "agenda pra sexta", "ok".
 * Comentário, pergunta de outro assunto ou interjeição ("liberou limite", "kkk", "pera") não.
 */
export function explicitPostIntent(question: string): boolean {
  // Legenda de foto/vídeo mandado pela biblioteca nunca é decisão sobre um post da fila.
  if (/^Mandei (?:uma foto|um v[ií]deo) pela biblioteca/i.test(question)) return false;
  if (isBareConfirm(question)) return true;
  return DECISION_WORDS.test(norm(question));
}

/** Texto que fica no lugar da resposta quando a trava tira a proposta de aprovar/publicar. */
export function offTopicAck(label?: string): string {
  const pendingLabel = label?.split("\n\n")[0].trim();
  return pendingLabel
    ? `Anotado! Não mexi em nenhum post. O cartão "${pendingLabel}" continua aberto acima: é só tocar nele quando quiser.`
    : "Anotado! Não mexi em nenhum post. Quer que eu faça algo com ele?";
}

/** "publica UM agora também", "outro", "mais um": é post novo (ou outro da fila), não o que acabou de ser agendado. */
export function asksAnotherPost(question: string): boolean {
  const t = norm(question);
  return /\b(um|uma|outro|outra|mais um|mais uma|novo|nova|tambem|tb|tbm)\b/.test(t) && /\b(public\w*|posta\w*|postar|post[ae]|manda\w*|sobe)\b/.test(t);
}

/** A pergunta com botões quando "publica um agora" pode ser o agendado ou outro post. */
export const ANOTHER_POST_PREFIX = "Só para eu não errar:";
export function anotherPostQuestion(title: string, slot: string): string {
  return `${ANOTHER_POST_PREFIX} você quer publicar “${title}” agora em vez de ${slot} (ele sai da Agenda), ou fazer outro post para publicar agora?`;
}

// ---------- Edição pontual da legenda ----------

export type CaptionEdit = { trocar_de?: string; trocar_por?: string; acrescentar?: string; remover?: string };

const fold = (t: string) => norm(t).replace(/\s+/g, " ");

/** Acha `needle` em `hay` sem ligar para acento/maiúscula/espaço. Devolve [início, fim] no texto original. */
function findLoose(hay: string, needle: string): [number, number] | null {
  const n = fold(needle).trim();
  if (!n) return null;
  // Mapa índice dobrado → índice original (a normalização NFD + remoção de acento preserva 1:1 por char base).
  const map: number[] = [];
  let folded = "";
  let prevSpace = false;
  for (let i = 0; i < hay.length; i++) {
    const c = norm(hay[i]);
    const isSpace = /\s/.test(c);
    if (isSpace && prevSpace) continue;
    for (const ch of isSpace ? " " : c) {
      folded += ch;
      map.push(i);
    }
    prevSpace = isSpace;
  }
  const at = folded.indexOf(n);
  if (at < 0) return null;
  return [map[at], map[at + n.length - 1] + 1];
}

/** Aplica a edição pontual na legenda atual (o resto fica igual). Erro em texto quando não dá. */
export function applyCaptionEdit(current: string, edit: CaptionEdit): { legenda: string } | { erro: string } {
  let out = current;
  const remover = edit.remover?.trim();
  const de = edit.trocar_de?.trim();
  if (de) {
    const hit = findLoose(out, de);
    if (!hit) return { erro: `não achei "${corta(de, 60)}" na legenda atual; use detalhe_post e copie o trecho exato` };
    out = `${out.slice(0, hit[0])}${edit.trocar_por ?? ""}${out.slice(hit[1])}`;
  }
  if (remover) {
    const hit = findLoose(out, remover);
    if (!hit) return { erro: `não achei "${corta(remover, 60)}" na legenda atual; use detalhe_post e copie o trecho exato` };
    out = `${out.slice(0, hit[0])}${out.slice(hit[1])}`;
  }
  const add = edit.acrescentar?.trim();
  if (add) out = `${out.trimEnd()}${/[.!?…]$/.test(out.trim()) || !out.trim() ? " " : ". "}${add}`;
  out = out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([.,!?;:])/g, "$1")
    .replace(/([.,!?])\1+/g, "$1")
    .replace(/^[\s,.;:]+/, "")
    .trim();
  if (out === current.trim()) return { erro: "a legenda ficaria igual; diga o trecho que muda" };
  return { legenda: out };
}

/** O dono pediu para reescrever tudo (ou encurtar/mudar o tom)? Aí a legenda inteira nova é aceita. */
export function asksFullRewrite(question: string): boolean {
  return /\b(reescrev\w*|refaz\w*|refa[cç]a|nova legenda|outra legenda|legenda nova|do zero|encurt\w*|resum\w*|mais curt\w*|menor|enxug\w*|tom|divertid\w*|formal|serio|seria|engracad\w*|descontraid\w*|animad\w*|reformul\w*|melhor\w*|muda (a )?legenda (toda|inteira)|troca (a )?legenda (toda|inteira)|legenda (toda|inteira)|tudo)\b/.test(
    norm(question),
  );
}

/** Legenda inteira nova que apaga a maior parte da atual num pedido pontual: não passa. */
export function destructiveRewrite(current: string, next: string, question: string): boolean {
  if (asksFullRewrite(question)) return false;
  const cur = current.trim();
  if (cur.length < 60) return false;
  return next.trim().length < cur.length * 0.6;
}

/** "antes → depois" curto do trecho que mudou (para o cartão e o "Feito"). */
export function captionDiff(before: string, after: string, max = 120): string {
  let i = 0;
  while (i < before.length && i < after.length && before[i] === after[i]) i++;
  let j = 0;
  while (j < before.length - i && j < after.length - i && before[before.length - 1 - j] === after[after.length - 1 - j]) j++;
  // Estende até limites de palavra para o trecho ler bem.
  let s = i;
  while (s > 0 && !/\s/.test(before[s - 1])) s--;
  let eb = before.length - j;
  let ea = after.length - j;
  while (eb < before.length && !/\s/.test(before[eb])) eb++;
  while (ea < after.length && !/\s/.test(after[ea])) ea++;
  const clip = (t: string) => (t.length > max ? `${corta(t, max - 1)}…` : t);
  const a = clip(before.slice(s, eb).trim());
  const b = clip(after.slice(s, ea).trim());
  if (!a) return `acrescenta “${b}”`;
  if (!b) return `tira “${a}”`;
  return `“${a}” → “${b}”`;
}

// ---------- Alerta "fala de X, mas nenhuma imagem usada mostra isso" depois de editar ----------

const DISH_WARNING = /fala de ([^;.]+?), mas nenhuma (?:imagem|foto) usada mostra isso/;

/**
 * Depois de trocar a legenda: o prato que saiu do texto sai do alerta; o que segue no texto (ex.: o dono
 * pediu "pão de brioche") continua, e `still` diz qual, para explicar por que o alerta ficou.
 */
export function refreshDishWarning(rationale: string, text: string): { rationale: string; still: string[] } {
  const m = DISH_WARNING.exec(rationale);
  if (!m) return { rationale, still: [] };
  const dishes = m[1].split(/,\s*|\s+e\s+/).map((d) => d.trim()).filter(Boolean);
  const t = fold(text);
  const still = dishes.filter((d) => t.includes(fold(d)));
  if (still.length === dishes.length) return { rationale, still };
  let next = still.length
    ? rationale.replace(m[0], `fala de ${still.join(", ")}, mas nenhuma imagem usada mostra isso`)
    : rationale.replace(new RegExp(`;?\\s*${m[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`), "");
  // "⚠️ Revise: o texto . motivo" (sem nenhum aviso) → só o motivo.
  next = next.replace(/^⚠️ Revise: o texto\s*[.;]\s*/, "").replace(/^(⚠️ Revise: o texto)\s*;\s*/, "$1 ");
  return { rationale: next, still };
}

// ---------- Seguidores rotulados como "simulado" ----------

/**
 * Seguidores vêm sempre do snapshot real do Instagram (followers_count): "0 seguidores (dado simulado)" é
 * falso. Tira o rótulo "simulado" colado ao número de seguidores (o das métricas de post fica).
 */
export function dropSimulatedFollowers(text: string): string {
  return text
    .replace(/(\b\d[\d.,]*\s+seguidores)\s*\((?:dados?|n[úu]meros?)?\s*simulad[oa]s?\)/gi, "$1")
    .replace(/(\b\d[\d.,]*\s+seguidores)\s*[,—-]?\s*(?:dados?|n[úu]meros?)\s+simulad[oa]s?\b/gi, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([.,!?])/g, "$1");
}

// ---------- QA-T6 · instrução interna nunca chega ao dono ----------
// Produção (L06): "esse post ainda não foi aprovado: chame aprovar_post com `quando` (o horário que o dono
// pediu)" apareceu no Assistente. Os erros das ferramentas trazem a dica para o modelo; o texto do dono
// sai daqui sem nome de ferramenta/campo (snake_case), crase de código nem "chame X".

const URL_RE = /https?:\/\/\S+/g;
const HASHTAG_RE = /#[\p{L}\p{N}_]+/gu;
/** Trecho com cara de instrução interna: nome de ferramenta/campo, crase ou "chame a ferramenta". */
export function isToolTalk(text: string): boolean {
  const t = text.replace(URL_RE, " ").replace(HASHTAG_RE, " ");
  return /`/.test(t) || /\b[a-z]+_[a-z][a-z_]*\b/.test(t) || /\b(chame|use a ferramenta|function call)\b/i.test(t);
}

/** Corta a frase no primeiro pedaço (":", ";", "(", ", ") que é instrução interna; nada aproveitável = "". */
function trimClause(sentence: string): string {
  const parts = sentence.split(/(?=[:;(]|,\s)/);
  let out = "";
  for (const p of parts) {
    if (isToolTalk(p)) break;
    out += p;
  }
  out = out.replace(/[\s:;,(]+$/, "").trim();
  if (!out || out.split(/\s+/).length < 3) return "";
  return /[.!?…]$/.test(out) ? out : `${out}.`;
}

/** Texto do dono sem instrução interna: a frase com nome de ferramenta/campo é cortada ali ou sai. */
export function dropToolTalk(text: string): string {
  if (!isToolTalk(text)) return text;
  return text
    .split("\n")
    .map((line) =>
      line
        .split(/(?<=[.!?])\s+/)
        .map((s) => (isToolTalk(s) ? trimClause(s) : s))
        .filter(Boolean)
        .join(" "),
    )
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Ferramentas de edição do post pela conversa: rodam direto (sem cartão) e mostram o antes e depois. */
export const DIRECT_EDIT_TOOLS = new Set(["editar_post", "editar_legenda", "mudar_estilo"]);

// ---------- QA-T7 · C02/C04 · a pergunta de formato não trava nem é pulada ----------
// QA-C (modelo real): depois de "Reel ou carrossel?", "pode", "ta bom" e "e agora?" faziam o modelo repetir
// "1 ou 2" três vezes (Dona Cida presa), e "publica agora" com autonomia gerou um Reel que ninguém escolheu.
// Com a sugestão aberta, a resposta do dono é lida aqui (sem o modelo).

const bare = (t: string) =>
  norm(t)
    .replace(/[^\p{L}\p{N}\s?]/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

const FORMAT_ACCEPT = new Set([
  "sim", "s", "ss", "sim pode", "sim sim", "pode", "pode sim", "pode ser", "pode fazer", "pode mandar", "ok", "okay", "ok pode",
  "ok manda", "ta", "ta bom", "tabom", "ta bem", "ta otimo", "ta certo", "beleza", "blz", "bele", "manda", "manda ver", "manda ai",
  "bora", "vamos", "vai", "fechado", "fechou", "isso", "isso ai", "faz", "faz ai", "faz isso", "show", "top", "otimo", "certo",
  "qualquer um", "qualquer uma", "qualquer", "tanto faz", "e agora", "e ai", "e entao",
  "o que voce achar", "o que achar melhor", "voce escolhe", "escolhe voce", "voce decide", "decide voce", "decide ai", "escolhe ai",
  "o sugerido", "a sugestao", "o que a nina sugeriu", "o da nina", "o que voce sugeriu", "pode ser o sugerido", "o melhor",
]);

/** "pode", "ta bom", "qualquer um", "e agora?": com a sugestão de formato aberta, aceita o sugerido. */
export function acceptsFormatSuggestion(text: string): boolean {
  const t = bare(text).replace(/\s*\?+$/, "").trim();
  return FORMAT_ACCEPT.has(t);
}

/** "nao entendi", "como assim?", "?": explica de novo (uma vez) com os mesmos botões. */
export function confusedAboutFormat(text: string): boolean {
  const t = bare(text);
  return (
    /^\?+$/.test(t) ||
    /^(?:n|nao|num)\s+(?:entendi|sei|compreendi|to entendendo|estou entendendo)\b/.test(t) ||
    /^(?:como assim|como|hein|hm+|ue|oi|que|qual|o que|sei la|qual a diferenca|o que e isso|o que e|como funciona|explica|me explica)\s*\?*$/.test(t)
  );
}

/** "publica agora", "posta já": pedido de publicar com o formato ainda sem escolha. */
export function asksPublishNow(text: string): boolean {
  const t = bare(text);
  return /\b(public\w*|posta\w*|postar|solta|sobe)\b/.test(t) && /\b(agora|ja|logo|hoje)\b/.test(t) && t.split(" ").length <= 6;
}

/** O que cada formato é, em palavras simples (para quem não entendeu a pergunta). */
const FORMAT_PLAIN: Record<string, string> = {
  reel: "Reel é um vídeo curtinho, com as fotos passando e música",
  carrossel: "carrossel são várias fotos em sequência, que a pessoa passa com o dedo",
  foto: "post de foto é uma foto só, com a legenda",
  post: "post de foto é uma foto só, com a legenda",
};
const FORMAT_LABEL: Record<string, string> = { reel: "Reel", carrossel: "carrossel", foto: "post de foto", post: "post de foto" };

/** A 2ª (e última) vez da pergunta: simples, com a sugestão da Nina e os botões. */
export function formatReaskText(c: { recomendado: string; pedido: string }, why: "confuso" | "publicar"): string {
  const rec = FORMAT_LABEL[c.recomendado] ?? c.recomendado;
  const alt = FORMAT_LABEL[c.pedido] ?? c.pedido;
  const plain = [FORMAT_PLAIN[c.recomendado], FORMAT_PLAIN[c.pedido]].filter(Boolean).join("; ");
  const lead =
    why === "publicar" || !plain
      ? `Para publicar, a Nina primeiro faz o post, e para isso preciso saber o formato: ${rec} ou ${alt}?`
      : `Explico rapidinho: ${plain.charAt(0).toUpperCase()}${plain.slice(1)}.`;
  const tail = why === "publicar" ? " Quando ficar pronto, ele só sai depois que você aprovar." : "";
  return `${lead} A Nina sugere ${rec}. É só tocar em um dos botões abaixo.${tail}`;
}

/** Terceira vez sem escolha: vai o sugerido, num cartão (nunca sozinho pela autonomia). */
export function formatDefaultPickText(recomendado: string): string {
  return `Vou de ${FORMAT_LABEL[recomendado] ?? recomendado}, que a Nina sugeriu (dá para mudar depois). Confirma no cartão que eu peço o roteiro à Nina?`;
}

// ---------- QA-T7 · C03 · pergunta fechada leva os botões dela ----------

/** "É só me dizer o número", "responda 1 ou 2": some quando a pergunta já tem botões. */
export function dropNumberAsk(text: string): string {
  return text
    .replace(
      /[ \t]*(?:[ÉéEe] s[óo]|Basta|Pode)?[ \t]*(?:me[ \t]+)?(?:dizer|responder|digitar|mandar|escolher|falar)\b[^.!?\n]{0,40}?\b(?:n[úu]mero|1 ou 2|1, 2 ou 3)\b[^.!?\n]*[.!?]?/gi,
      "",
    )
    .replace(/[ \t]{2,}/g, " ")
    .replace(/[ \t]+$/gm, "")
    .trim();
}

/** Última frase da resposta, se for pergunta. */
const lastQuestion = (text: string) => {
  const t = text.trim();
  if (!/\?\s*$/.test(t)) return "";
  return t.split(/(?<=[.!?…])\s+|\n+/).at(-1) ?? "";
};

/** Pergunta de sim/não ("Quer que eu aprove esse Reel?", "Posso agendar?", "Quer cadastrar essa oferta?"). */
export function isYesNoQuestion(text: string): boolean {
  const q = norm(lastQuestion(text)).trim();
  if (!q) return false;
  // "como posso ajudar?", "quer que eu veja X, Y ou Z?" (menu aberto) não são sim/não.
  if (/\b(como posso|o que (mais|voce|vc)|algo mais|mais alguma|em que|qual|quais)\b/.test(q)) return false;
  // "A ou B?" é escolha, não sim/não.
  if ((q.match(/,/g) ?? []).length >= 2 || /\bou\b/.test(q)) return false;
  return /^(?:(?:e|entao|beleza|certo|ok)[, ]+)?(?:quer que eu|quer que a nina|posso|pode ser|quer (?:aprovar|publicar|agendar|cadastrar|manter|seguir|trocar|mudar|ver|que)|deseja|topa|mando|aprovo|publico|agendo|cadastro|mantenho|sigo|confirma|vamos|bora)\b/.test(q);
}

/** QA-T8: "Quer que eu aprove esse Reel?", "Posso aprovar o Smash?": a resposta certa é o botão Aprovar. */
export function isApproveQuestion(text: string): boolean {
  return isYesNoQuestion(text) && /\baprov\w*/.test(norm(lastQuestion(text)));
}

/**
 * QA-T8: "ta bom", "gostei", "ficou top": aprovação em tom de comentário. Sozinha não decide nada (QA-T5),
 * mas logo depois da prévia pede o botão Aprovar à mão, não um Sim/Não.
 */
export function isSoftApproval(text: string): boolean {
  const t = norm(text)
    .replace(/[!.,]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return /^(?:(?:ah|ai|nossa|opa|eba|uau|boa)\s)?(?:(?:ta|esta|ficou|ficou muito|ta muito)\s)?(?:bom|boa|otimo|otima|lindo|linda|perfeito|perfeita|massa|show|top|demais|incrivel|maravilhoso|bonito|legal)(?:\s(?:demais|assim|sim|mesmo|hein))?$|^(?:gostei|curti|amei|adorei)(?:\s(?:muito|demais|sim))?$/.test(t);
}

/** QA-T8: o texto que acompanha o cartão de aprovar aberto por "ta bom" ou pela pergunta do modelo. */
export const approveAsk = (title: string, channel: boolean) =>
  `Quer aprovar “${title}”? É só escolher quando publicar ${channel ? "nos botões abaixo" : "no cartão abaixo"}.`;

/** Pergunta "qual post?" (a lista pode vir antes ou depois dela). `publish`: só "qual publicar/aprovar/agendar". */
export function asksWhichPost(text: string, publish = false): boolean {
  const questions = norm(text)
    .split(/\n+|(?<=[.!?…])\s+/)
    .filter((x) => /\?\s*$/.test(x));
  return questions.some(
    (q) =>
      /\b(qual|quais)\b/.test(q) &&
      (publish ? /\b(public\w*|aprov\w*|agend\w*|postar|no ar)\b/ : /\b(post|posts|public\w*|aprov\w*|agend\w*|deles|desses|destes)\b/).test(q),
  );
}

/** Pergunta de escolha ("Qual estilo você prefere?", "Reel ou carrossel?"): atalho genérico não responde. */
export function isChoiceQuestion(text: string): boolean {
  return norm(text)
    .split(/\n+|(?<=[.!?…])\s+/)
    .filter((x) => /\?\s*$/.test(x))
    .some(
      (q) =>
        /\b(qual|quais|prefere|escolhe)\b/.test(q) ||
        // "Reel ou carrossel?" (curta, sem lista); "quer que eu veja X, Y ou Z?" é menu aberto.
        (/\bou\b/.test(q) && !/,/.test(q) && q.length < 100 && !/\bou nao\b|\b(como posso|algo mais|mais alguma)\b/.test(q)),
    );
}

// ---------- QA-T7 · C09/C10 · edição pela conversa ----------

/** "inverte o 1 com o 3" / "troca o 2 com o 3": o modelo manda mover_para; aqui vira troca dos dois. */
export function swapFromQuestion(args: Record<string, unknown>, question: string): Record<string, unknown> {
  if (args.trocar_com !== undefined || args.mover_para === undefined) return args;
  const m = /\b(?:invert\w*|troc\w*|permut\w*)\b\D{0,20}?(\d)\D{1,15}?\bcom\b\D{0,15}?(\d)\b/.exec(norm(question));
  if (!m) return args;
  const [a, b] = [Number(m[1]), Number(m[2])];
  const onde = Number(typeof args.onde === "number" ? args.onde : String(args.onde ?? "").replace(/\D/g, ""));
  const to = Number(args.mover_para);
  if (!((onde === a && to === b) || (onde === b && to === a))) return args;
  const rest = { ...args };
  delete rest.mover_para;
  return { ...rest, onde: String(a), trocar_com: b };
}

/** "tira a hashtag" sem dizer qual (o modelo chutaria uma ou tiraria todas): pergunta qual, ou se são todas. */
export function hashtagTargetMissing(question: string, args: Record<string, unknown>, current: string[]): string | null {
  const tirar = typeof args.hashtags_tirar === "string" ? args.hashtags_tirar.split(/\s+/).filter(Boolean) : [];
  if (!tirar.length || current.length < 2) return null;
  const q = norm(question);
  if (/#/.test(question) || /\b(todas|todos|tudo|as hashtags|essas hashtags|hashtags)\b/.test(q)) return null;
  if (current.some((h) => q.includes(norm(h).replace(/^#/, "")))) return null;
  return `o dono não disse qual hashtag tirar: pergunte qual delas (${current.join(" ")}) ou se são todas; nada foi mudado`;
}

