// QA-T5 · Travas do servidor para falhas vistas em produção (29/11), com o modelo real:
// - comentário solto ("liberou limite", "kkk", "pera") virava aprovar/publicar;
// - "publica um agora também" antecipava o post que acabou de ser agendado (sumia da Agenda);
// - "troca o pão para pão de brioche" reescrevia a legenda inteira numa frase.
// Puro e determinístico: a decisão sai daqui, não do humor do modelo.
import { isBareConfirm } from "./ambiguity";

const norm = (t: string) =>
  t
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

/** Ferramentas que decidem o destino de um post (aprovar, publicar, reagendar, rejeitar). */
export const POST_DECISION_TOOLS = /^(aprovar_post|publicar_agora|reagendar_post|rejeitar_post)$/;

const DECISION_WORDS =
  /\b(aprov\w*|ok|okay|pode|sim|apag\w*|exclu\w*|delet\w*|remov\w*|joga\w*|coloca\w*|bota\w*|lanc\w*|fechou|segue|no ar|insta\w*|quando|melhor|feriado|ontem|posta\w*|postar|post[ae]|public\w*|agend\w*|reagend\w*|antecip\w*|manda\w*|sobe|subir|solta\w*|rejeit\w*|descart\w*|cancel\w*|tira\w*|adia\w*|muda\w* (o )?(dia|horario|hora)|horario|amanha|hoje|agora|depois|noite|tarde|manha|almoco|jantar|segunda|terca|quarta|quinta|sexta|sabado|domingo|\d{1,2} ?h|\d{1,2}:\d{2}|dia \d{1,2}|semana|vai|bora|fechado|isso|beleza|blz|confirm\w*)\b/;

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
    if (!hit) return { erro: `não achei "${de.slice(0, 60)}" na legenda atual; use detalhe_post e copie o trecho exato` };
    out = `${out.slice(0, hit[0])}${edit.trocar_por ?? ""}${out.slice(hit[1])}`;
  }
  if (remover) {
    const hit = findLoose(out, remover);
    if (!hit) return { erro: `não achei "${remover.slice(0, 60)}" na legenda atual; use detalhe_post e copie o trecho exato` };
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
  const clip = (t: string) => (t.length > max ? `${t.slice(0, max - 1)}…` : t);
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
