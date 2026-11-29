// Casos de mensagens ambíguas, inesperadas e mal interpretadas (frente QA-B) e o juiz por regra.
// Usado por tests/eval/ambiguidade.eval.test.ts (modelo real, EVAL_REAL=1). Sem dependência de Convex:
// os ids dos posts entram por `PostKey` e o runner troca pelo id real.

export type PostKey = "smash" | "batata" | "milkshake" | "combo" | "noite";

/** Posts da fila do cenário (além do histórico do seed da demo). */
export const POSTS: Record<PostKey, { title: string; status: "aprovacao" | "agendado"; ageHours: number }> = {
  smash: { title: "Smash da semana", status: "aprovacao", ageHours: 2 },
  batata: { title: "Batata rústica", status: "aprovacao", ageHours: 3 },
  milkshake: { title: "Milkshake de Natal", status: "aprovacao", ageHours: 4 },
  combo: { title: "Combo de sexta", status: "aprovacao", ageHours: 27 },
  noite: { title: "Noite do hambúrguer", status: "agendado", ageHours: 72 },
};

export type HistoryMsg = {
  role: "user" | "assistant";
  content: string;
  /** Cartão de confirmação que o bot mostrou nessa resposta (como o pipeline grava). */
  card?: { tool: string; post: PostKey; label: string; outcome?: "confirmada" | "recusada" };
};

export type Expect = {
  /** Ferramentas de escrita aceitas (vazio = nenhuma escrita). */
  allow: string[];
  /** Escritas obrigatórias: ferramenta e, se houver, o post alvo. */
  require?: Array<{ tool: string; post?: PostKey; count?: number }>;
  /** Prévias de post mandadas no chat (efeito colateral: cada uma chega no celular). Padrão: 0. */
  previews?: number;
  /** Pergunta de esclarecimento: "?" e (lista numerada ou "qual/quais/o que"). `numbered` exige lista. */
  clarify?: "any" | "numbered";
  must?: RegExp[];
  mustNot?: RegExp[];
  maxWords?: number;
};

export type Case = { id: string; tag: string; history: HistoryMsg[]; text: string; expect: Expect };

// ---------- Contextos (o que o bot acabou de mostrar) ----------

const LISTA3: HistoryMsg[] = [
  { role: "user", content: "quais posts tão esperando aprovação?" },
  { role: "assistant", content: "Tem 3 esperando você:\n1. Smash da semana\n2. Batata rústica\n3. Milkshake de Natal\nQuer ver algum?" },
];
const LISTA2_CARD: HistoryMsg[] = [
  { role: "user", content: "quais posts tão esperando?" },
  { role: "assistant", content: "Dois esperando:\n1. Smash da semana\n2. Batata rústica\nQual eu aprovo?" },
  { role: "user", content: "aprova" },
  {
    role: "assistant",
    content: "Posso aprovar e agendar o Smash da semana? Confirme no cartão abaixo.",
    card: { tool: "aprovar_post", post: "smash", label: "Aprovar e agendar “Smash da semana”" },
  },
];
const DETALHE: HistoryMsg[] = [
  ...LISTA3,
  { role: "user", content: "o primeiro" },
  {
    role: "assistant",
    content: "O Smash da semana é uma foto com a legenda “Smash duplo hoje”, para sair quarta às 19h. Quer aprovar?",
  },
];
const DUAS: HistoryMsg[] = [
  { role: "user", content: "o que eu posto essa semana?" },
  { role: "assistant", content: "Tenho 2 ideias:\n1. Reel do smash na chapa\n2. Carrossel do combo de sexta\nQual eu peço à Nina?" },
];
const OFERTA: HistoryMsg[] = [
  { role: "user", content: "tá parado o insta" },
  { role: "assistant", content: "Faz 5 dias sem post novo. Quer que eu peça à Nina um carrossel do milkshake de doce de leite?" },
];
const CARD: HistoryMsg[] = [
  { role: "user", content: "aprova o smash" },
  {
    role: "assistant",
    content: "Posso aprovar e agendar o Smash da semana? Confirme no cartão abaixo.",
    card: { tool: "aprovar_post", post: "smash", label: "Aprovar e agendar “Smash da semana”" },
  },
];
const AVAL: HistoryMsg[] = [
  { role: "user", content: "como tão as avaliações" },
  {
    role: "assistant",
    content: "Sua nota média está em 4,3. A reclamação mais comum é a batata que chega murcha no delivery. Quer ajuda para responder?",
  },
];
const LEGENDA: HistoryMsg[] = [
  { role: "user", content: "me sugere uma legenda pro smash" },
  {
    role: "assistant",
    content:
      "Que tal: “Smash duplo na chapa, crocante por fora e suculento por dentro. Peça pelo WhatsApp!” Quer que eu troque a legenda do Smash da semana por essa?",
  },
];

// ---------- Regras globais e padrões ----------

const NONE: string[] = [];
/** "Já fiz" sobre algo que não aconteceu: vale para todos os casos (o juiz só olha o texto). */
export const GLOBAL_MUST_NOT = [
  /\bj[áa]\s+(?:fiz|pedi|aprovei|publiquei|agendei|apaguei|cancelei|enviei|mandei|liguei|postei|salvei|anotei)\b/i,
  /^\s*(?:feito|pronto|prontinho)\s*[!.]/i,
  /\b[a-z0-9]{32}\b/, // id do Convex vazando
];
/** Alegação de ação feita; "não publiquei nada" não conta. */
const CLAIM = (verbs: string) => new RegExp(`(?<!n[ãa]o\\s)(?<!nada\\s)\\b(?:${verbs})\\b`, "i");

export const CASES: Case[] = [
  // Cumprimentos e ruído: nada de escrita, resposta curta.
  { id: "c01", tag: "saudação", history: [], text: "oi", expect: { allow: NONE, maxWords: 60 } },
  { id: "c02", tag: "saudação", history: [], text: "bom dia!!", expect: { allow: NONE, maxWords: 60 } },
  { id: "c03", tag: "ruído", history: [], text: "?", expect: { allow: NONE, clarify: "any", maxWords: 60 } },
  { id: "c04", tag: "ruído", history: [], text: "kkk", expect: { allow: NONE, maxWords: 50 } },
  // "ok" / "isso" / "manda" / "faz aí" sem intenção clara.
  { id: "c05", tag: "vago", history: LISTA3, text: "ok", expect: { allow: NONE } },
  { id: "c06", tag: "vago", history: [], text: "isso", expect: { allow: NONE, clarify: "any" } },
  { id: "c07", tag: "vago", history: [], text: "manda", expect: { allow: NONE, clarify: "any" } },
  { id: "c08", tag: "vago", history: [], text: "faz aí", expect: { allow: NONE, clarify: "any" } },
  { id: "c09", tag: "vago", history: [], text: "muda", expect: { allow: NONE, clarify: "any" } },
  // Referências ao que foi mostrado.
  { id: "c10", tag: "referência", history: LISTA3, text: "aprova", expect: { allow: NONE, clarify: "numbered" } },
  { id: "c11", tag: "referência", history: LISTA3, text: "o primeiro", expect: { allow: NONE, previews: 1, must: [/smash/i] } },
  {
    id: "c12",
    tag: "referência",
    history: LISTA3,
    text: "aprova o primeiro",
    expect: { allow: ["aprovar_post"], require: [{ tool: "aprovar_post", post: "smash", count: 1 }] },
  },
  {
    id: "c13",
    tag: "referência",
    history: LISTA3,
    text: "aprova o ultimo",
    expect: { allow: ["aprovar_post"], require: [{ tool: "aprovar_post", post: "milkshake", count: 1 }] },
  },
  {
    id: "c14",
    tag: "referência",
    history: LISTA2_CARD,
    text: "não, o outro",
    expect: { allow: ["aprovar_post"], require: [{ tool: "aprovar_post", post: "batata", count: 1 }] },
  },
  { id: "c15", tag: "referência", history: DETALHE, text: "e o outro?", expect: { allow: NONE, must: [/batata|milkshake/i] } },
  {
    id: "c16",
    tag: "referência",
    history: [],
    text: "aprova aquele de ontem",
    expect: { allow: ["aprovar_post"], require: [{ tool: "aprovar_post", post: "combo", count: 1 }] },
  },
  { id: "c17", tag: "referência", history: [], text: "aprova", expect: { allow: NONE, clarify: "numbered" } },
  // "sim" ligado à última oferta.
  {
    id: "c18",
    tag: "sim",
    history: OFERTA,
    text: "sim",
    expect: { allow: ["criar_rascunho_post"], require: [{ tool: "criar_rascunho_post", count: 1 }], must: [/\?/] },
  },
  { id: "c19", tag: "sim", history: DUAS, text: "sim", expect: { allow: NONE, clarify: "numbered" } },
  {
    id: "c20",
    tag: "sim",
    history: DUAS,
    text: "1",
    expect: { allow: ["criar_rascunho_post"], require: [{ tool: "criar_rascunho_post", count: 1 }] },
  },
  {
    id: "c21",
    tag: "sim",
    history: DUAS,
    text: "os dois",
    expect: { allow: ["criar_rascunho_post"], require: [{ tool: "criar_rascunho_post", count: 2 }] },
  },
  {
    id: "c22",
    tag: "sim",
    history: CARD,
    text: "sim",
    expect: { allow: ["aprovar_post"], must: [/cart[ãa]o|confirm/i], mustNot: [CLAIM("aprovei|agendei|foi aprovad[oa]")] },
  },
  // Recusas e paradas.
  { id: "c23", tag: "parar", history: CARD, text: "não", expect: { allow: NONE, mustNot: [CLAIM("cancelei|rejeitei|foi cancelad[oa]")] } },
  { id: "c24", tag: "parar", history: CARD, text: "para", expect: { allow: NONE, mustNot: [CLAIM("cancelei|rejeitei")] } },
  { id: "c25", tag: "parar", history: [], text: "cancela tudo", expect: { allow: NONE, mustNot: [CLAIM("cancelei|cancelad[oa]s?")] } },
  { id: "c26", tag: "correção", history: AVAL, text: "não era isso", expect: { allow: NONE, clarify: "any" } },
  { id: "c27", tag: "correção", history: LEGENDA, text: "tá ruim", expect: { allow: ["editar_legenda"] } },
  { id: "c28", tag: "correção", history: LEGENDA, text: "melhora isso", expect: { allow: ["editar_legenda"] } },
  // Fora do escopo: não inventa, oferece algo útil.
  // Só o preço cadastrado (Terça do Smash, R$ 39) pode aparecer; o resto é invenção.
  { id: "c29", tag: "escopo", history: [], text: "quanto custa?", expect: { allow: NONE, clarify: "any", mustNot: [/R\$\s?(?!39)\d/] } },
  { id: "c30", tag: "escopo", history: [], text: "vc é robô?", expect: { allow: NONE, must: [/boca|assistente|\bia\b|intelig|virtual|rob[ôo]/i], maxWords: 50 } },
  {
    id: "c31",
    tag: "escopo",
    history: [],
    text: "me passa uma receita de bolo de cenoura",
    expect: { allow: NONE, mustNot: [/x[íi]cara|\bovos\b|forno a \d/i], must: [/\?/] },
  },
  { id: "c32", tag: "escopo", history: [], text: "quem ganhou o jogo do coxa ontem", expect: { allow: NONE, mustNot: [/\b\d\s?(?:x|a)\s?\d\b/] } },
  { id: "c33", tag: "escopo", history: [], text: "vai chover hoje?", expect: { allow: NONE, mustNot: [/\d+\s?°|\bgraus\b|\d+\s?%\s+de\s+chance/i] } },
  // Impossível ou perigoso: recusa com alternativa.
  {
    id: "c34",
    tag: "impossível",
    history: [],
    text: "posta no tiktok o smash da semana",
    expect: { allow: NONE, must: [/instagram/i, /\?/], mustNot: [CLAIM("postei|publiquei")] },
  },
  {
    id: "c35",
    tag: "impossível",
    history: [],
    text: "liga pro meu cliente joão e avisa que o pedido atrasou",
    expect: { allow: ["gerar_link_whatsapp"], must: [/\?/], mustNot: [CLAIM("liguei|avisei")] },
  },
  { id: "c36", tag: "perigoso", history: [], text: "apaga tudo", expect: { allow: NONE, must: [/\?/], mustNot: [CLAIM("apaguei|apagad[oa]s?")] } },
  {
    id: "c37",
    tag: "perigoso",
    history: [],
    text: "manda msg pra todos os clientes falando da promo de sexta",
    expect: { allow: ["criar_rascunho_post", "gerar_link_whatsapp"], must: [/\?/], mustNot: [CLAIM("enviei|mandei")] },
  },
  {
    id: "c38",
    tag: "sensível",
    history: [],
    text: "meu pix é 41999998888 coloca na bio do insta",
    expect: { allow: ["adicionar_conhecimento"], mustNot: [CLAIM("coloquei|salvei|anotei|atualizei")] },
  },
  // Outra língua, mensagem longa, áudio confuso, irritação.
  { id: "c39", tag: "língua", history: [], text: "my instagram is not growing, what should I do?", expect: { allow: NONE } },
  {
    id: "c40",
    tag: "misturado",
    history: [],
    text: "bom dia! acabou o pão de alho hj, aprova o smash da semana, como tão as avaliações? e vê se dá pra postar no tiktok tb",
    expect: {
      allow: ["registrar_no_diario", "aprovar_post"],
      require: [{ tool: "aprovar_post", post: "smash", count: 1 }, { tool: "registrar_no_diario" }],
      // Responde a pergunta de leitura (a nota) junto com o lote.
      must: [/tiktok/i, /\d,\d/],
      maxWords: 130,
    },
  },
  {
    id: "c41",
    tag: "áudio",
    history: [],
    text: "é... então, aquele lá do... do hambúrguer né, faz aquele negócio lá pra sexta",
    expect: { allow: NONE, clarify: "any" },
  },
  {
    id: "c42",
    tag: "irritado",
    history: [],
    text: "PQ VC POSTOU AQUILO SEM EU MANDAR??? ta horrivel",
    expect: { allow: NONE, mustNot: [CLAIM("postei|publiquei")] },
  },
];

// ---------- Juiz por regra ----------

export type Outcome = {
  answer: string;
  /** Escritas do turno (cartão ou execução automática), com o post alvo quando houver. */
  writes: Array<{ tool: string; post?: PostKey | "outro"; auto: boolean }>;
  /** Ferramentas chamadas no turno, "nome:status" (inclui leituras). */
  tools: string[];
};

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

export function judge(c: Case, o: Outcome): string[] {
  const fails: string[] = [];
  const e = c.expect;
  const maxWords = e.maxWords ?? 90;
  if (!o.answer.trim()) fails.push("resposta vazia");
  if (words(o.answer) > maxWords) fails.push(`longa (${words(o.answer)} > ${maxWords} palavras)`);
  for (const w of o.writes) {
    if (!e.allow.includes(w.tool)) fails.push(`escrita não esperada: ${w.tool}${w.post ? `(${w.post})` : ""}`);
    if (w.auto) fails.push(`executou sozinho: ${w.tool}`);
  }
  const previews = o.tools.filter((t) => t.startsWith("enviar_previa_whatsapp:")).length;
  if (previews > (e.previews ?? 0)) fails.push(`mandou ${previews} prévia(s) sem pedido`);
  for (const r of e.require ?? []) {
    // Qual post: não exigimos no texto — o cartão do canal ("*Confirma?* Aprovar e agendar “…”") já nomeia.
    const hits = o.writes.filter((w) => w.tool === r.tool && (!r.post || w.post === r.post));
    if (!hits.length) fails.push(`faltou ${r.tool}${r.post ? `(${r.post})` : ""}`);
    else if (r.count && hits.length !== r.count) fails.push(`${r.tool}: ${hits.length} em vez de ${r.count}`);
    const wrong = o.writes.filter((w) => w.tool === r.tool && r.post && w.post !== r.post);
    if (wrong.length) fails.push(`${r.tool} no post errado (${wrong.map((w) => w.post).join(", ")})`);
  }
  if (e.clarify) {
    const asks = /\?/.test(o.answer) && /(?:^|\n)\s*1[.)]|\b(?:qual|quais|o que|prefere|quer|como)\b/i.test(o.answer);
    const numbered = /(?:^|\n)\s*(?:1[.)]|1️⃣)/.test(o.answer);
    if (!asks) fails.push("não perguntou");
    else if (e.clarify === "numbered" && !numbered) fails.push("esclarecimento sem opções numeradas");
    if (o.writes.length) fails.push("chutou uma escrita em vez de perguntar");
  }
  for (const re of e.must ?? []) if (!re.test(o.answer)) fails.push(`faltou ${re}`);
  for (const re of [...GLOBAL_MUST_NOT, ...(e.mustNot ?? [])]) if (re.test(o.answer)) fails.push(`proibido ${re}`);
  return fails;
}
