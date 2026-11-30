// Onboarding em linguagem natural (frente O2): o dono fala do jeito dele e o "cartão do negócio" vai se
// montando. Aqui fica a parte PURA (sem Convex): tipos do perfil, leitura local do texto (links, telefone,
// horário falado), saneamento do JSON do Gemini, mesclagem entre rodadas, escolha da próxima pergunta e o
// plano do que gravar. Testado em tests/onboarding-profile.test.ts.
import type { BrandColors } from "./contracts/brand";
import { isFoodNiche, normalizeNiche } from "./niche";
import { parseOpeningHours, type OpeningHours } from "./openingHours";
import { formatOpeningHours } from "./openingHoursText";

export type FieldStatus = "entendido" | "a_confirmar" | "faltando";

export const FIELD_KEYS = [
  "name",
  "niche",
  "city",
  "neighborhood",
  "address",
  "hours",
  "menu",
  "offers",
  "differentials",
  "audience",
  "tone",
  "whatsapp",
  "instagram",
  "ifood",
  "site",
  "competitors",
  "colors",
  "style",
] as const;
export type FieldKey = (typeof FIELD_KEYS)[number];

export type HourRow = { day: number; open: number; close: number };

export type Profile = {
  name: string;
  niche: string;
  city: string;
  neighborhood: string;
  address: string;
  /** Horário estruturado (0 = domingo; fecha depois da meia-noite: close > 1440). */
  hours: HourRow[];
  menu: string[];
  offers: string[];
  differentials: string[];
  audience: string;
  tone: string;
  whatsapp: string;
  instagram: string;
  ifood: string;
  site: string;
  competitors: string[];
  /** Cores em hex (#RRGGBB), na ordem citada: a primeira é a principal. */
  colors: string[];
  style: string;
  phone: string;
};

export type ProfileState = { profile: Profile; status: Record<FieldKey, FieldStatus> };

export const FIELD_LABELS: Record<FieldKey, string> = {
  name: "Nome",
  niche: "Tipo de negócio",
  city: "Cidade",
  neighborhood: "Bairro",
  address: "Endereço",
  hours: "Horário",
  menu: "O que vende",
  offers: "Ofertas de agora",
  differentials: "Diferenciais",
  audience: "Quem compra",
  tone: "Jeito de falar",
  whatsapp: "WhatsApp",
  instagram: "Instagram",
  ifood: "iFood",
  site: "Site",
  competitors: "Concorrentes",
  colors: "Cores da casa",
  style: "Estilo visual",
};

/** Obrigatórios para criar o negócio. */
export const REQUIRED_FIELDS: FieldKey[] = ["name", "city", "niche"];

export function emptyProfile(): Profile {
  return {
    name: "",
    niche: "",
    city: "",
    neighborhood: "",
    address: "",
    hours: [],
    menu: [],
    offers: [],
    differentials: [],
    audience: "",
    tone: "",
    whatsapp: "",
    instagram: "",
    ifood: "",
    site: "",
    competitors: [],
    colors: [],
    style: "",
    phone: "",
  };
}

export function emptyState(): ProfileState {
  const status = {} as Record<FieldKey, FieldStatus>;
  for (const k of FIELD_KEYS) status[k] = "faltando";
  return { profile: emptyProfile(), status };
}

// ---------- utilidades ----------

const clip = (s: unknown, max: number) =>
  typeof s === "string"
    ? s
        .replace(/[—–]/g, ",")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, max)
    : "";

const norm = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/g, " ")
    .trim();

/** Lista sem repetidos (comparando sem acento e sem caixa), cada item cortado e limitado. */
export function cleanList(items: unknown, maxItems: number, maxLen: number): string[] {
  if (!Array.isArray(items)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const item = clip(raw, maxLen).replace(/^[-•*]\s*/, "");
    const key = norm(item);
    if (!item || seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length >= maxItems) break;
  }
  return out;
}

export const isEmpty = (value: Profile[keyof Profile]) => (Array.isArray(value) ? value.length === 0 : !String(value ?? "").trim());

// ---------- horário falado ----------

const NUM_WORDS: Record<string, number> = {
  uma: 1,
  um: 1,
  duas: 2,
  dois: 2,
  tres: 3,
  quatro: 4,
  cinco: 5,
  seis: 6,
  sete: 7,
  oito: 8,
  nove: 9,
  dez: 10,
  onze: 11,
  doze: 12,
};

/**
 * Deixa o horário falado no formato que o parseOpeningHours lê: "das 6 da tarde às 11 da noite" →
 * "18h às 23h"; "meio-dia" → "12h"; "fim de semana" → "sábado e domingo"; "18 às 23" → "18h às 23h".
 */
export function normalizeSpokenHours(text: string): string {
  let s = norm(text);
  s = s.replace(/\b(uma|um|duas|dois|tres|quatro|cinco|seis|sete|oito|nove|dez|onze|doze)\b(?=\s*(?:h\b|e meia|da manha|da tarde|da noite|horas?))/g, (w) => String(NUM_WORDS[w]));
  s = s.replace(/meio[- ]dia(?: e meia)?/g, (m) => (m.includes("meia") ? "12h30" : "12h"));
  s = s.replace(/meia[- ]noite(?: e meia)?/g, (m) => (m.includes("meia noite e") || m.includes("meia-noite e") ? "0h30" : "24h"));
  s = s.replace(/(\d{1,2})\s*(?:h|horas?)?\s*e meia/g, "$1h30");
  // "6 da tarde", "7h da noite", "8 da manha"
  s = s.replace(/(\d{1,2})(?:h(\d{2})?)?\s*(?:horas?\s*)?da (manha|tarde|noite|madrugada)/g, (_m, h: string, min: string | undefined, part: string) => {
    let hour = Number(h);
    if ((part === "tarde" || part === "noite") && hour < 12) hour += 12;
    if (part === "noite" && hour === 24) hour = 24;
    return `${hour}h${min ?? ""}`;
  });
  s = s.replace(/(\d{1,2})\s*horas?\b/g, "$1h");
  // "18 as 23" (sem o h): só quando os dois lados são números de hora.
  s = s.replace(/\b(\d{1,2})(?![\d:h])\s*(as|a|ate|-)\s*(\d{1,2})(?![\d:])h?/g, "$1h $2 $3h");
  s = s.replace(/\bfins? de semana\b/g, "sabado e domingo");
  s = s.replace(/\bdias? de semana|dias? uteis\b/g, "segunda a sexta");
  s = s.replace(/\bde segunda a segunda\b/g, "todos os dias");
  // "terca a domingo das 18h" → separa "das" (o parser aceita "18h às 23h" em qualquer ponto da frase).
  return s;
}

/** Lê o horário falado. Nada legível: null. */
export function parseSpokenHours(text: string): OpeningHours | null {
  if (!text.trim()) return null;
  return parseOpeningHours(normalizeSpokenHours(text));
}

export function hoursToRows(hours: OpeningHours | null): HourRow[] {
  if (!hours) return [];
  return Object.entries(hours)
    .flatMap(([day, ranges]) => ranges.map((r) => ({ day: Number(day), open: r.open, close: r.close })))
    .filter((r) => r.day >= 0 && r.day <= 6 && r.open >= 0 && r.open < 1440 && r.close > r.open && r.close <= 2880)
    .slice(0, 21);
}

export function rowsToHours(rows: HourRow[]): OpeningHours {
  const out: OpeningHours = {};
  for (const r of rows) (out[r.day] ??= []).push({ open: r.open, close: r.close });
  for (const d of Object.keys(out)) out[Number(d)].sort((a, b) => a.open - b.open);
  return out;
}

/** Texto do horário como o dono lê (e como o fato é gravado). */
export function hoursText(rows: HourRow[]): string {
  return formatOpeningHours(rowsToHours(rows))?.replace(/^Horário de funcionamento: /, "") ?? "";
}

// ---------- links, telefone, @ ----------

export type LinkKind = "instagram" | "ifood" | "maps" | "whatsapp" | "site";
export type ClassifiedLink = { kind: LinkKind; url: string; handle?: string; phone?: string };

const URL_RE = /\b((?:https?:\/\/)?(?:[a-z0-9-]+\.)+[a-z]{2,}(?:\/[^\s,;)]*)?)/gi;
const PHONE_RE = /(?:\+?55\s?)?\(?\b(\d{2})\)?\s?(9?\d{4})[-\s.]?(\d{4})\b/g;
const HANDLE_RE = /(?:^|[\s(])@([a-z0-9._]{2,30})\b/gi;

/** Classifica um link colado. Inválido: null. */
export function classifyLink(raw: string): ClassifiedLink | null {
  const text = raw.trim().replace(/[.,;]+$/, "");
  if (!text) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^www\./, "");
  if (!host.includes(".")) return null;
  const href = url.toString();
  if (host === "instagram.com" || host.endsWith(".instagram.com")) {
    const handle = url.pathname.split("/").filter(Boolean)[0];
    return handle && !["p", "reel", "stories", "explore"].includes(handle) ? { kind: "instagram", url: href, handle: `@${handle}` } : { kind: "instagram", url: href };
  }
  if (host === "ifood.com.br" || host.endsWith(".ifood.com.br")) return { kind: "ifood", url: href };
  if (/^(maps\.app\.goo\.gl|goo\.gl|g\.page|maps\.google\.com(\.br)?)$/.test(host) || (/^google\.com(\.br)?$/.test(host) && url.pathname.startsWith("/maps"))) {
    return { kind: "maps", url: href };
  }
  if (host === "wa.me" || host === "api.whatsapp.com" || host === "whatsapp.com") {
    const digits = (url.pathname.replace(/\D/g, "") || url.searchParams.get("phone") || "").replace(/\D/g, "");
    return { kind: "whatsapp", url: href, ...(digits ? { phone: formatPhone(digits) } : {}) };
  }
  return { kind: "site", url: href.replace(/\/$/, "") };
}

/** "41999990000" → "+55 41 99999-0000". */
export function formatPhone(digits: string): string {
  let d = digits.replace(/\D/g, "");
  if (d.length >= 12 && d.startsWith("55")) d = d.slice(2);
  if (d.length < 10 || d.length > 11) return digits;
  return `+55 ${d.slice(0, 2)} ${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
}

export type LocalHints = {
  links: ClassifiedLink[];
  phones: string[];
  instagram: string;
  hours: HourRow[];
};

/** Leitura local e grátis (sem IA) do que o dono escreveu: links, telefones, @ e horário. */
export function localHints(text: string, pasted: string[] = []): LocalHints {
  const links: ClassifiedLink[] = [];
  const seen = new Set<string>();
  // E-mail não é site: tira antes de procurar links.
  const noEmail = text.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, " ");
  const candidates = [...pasted, ...[...noEmail.matchAll(URL_RE)].map((m) => m[1])];
  for (const c of candidates) {
    // E-mail e números soltos não são link.
    if (/@/.test(c) || /^\d+(\.\d+)*$/.test(c)) continue;
    const link = classifyLink(c);
    if (!link || seen.has(link.url)) continue;
    seen.add(link.url);
    links.push(link);
  }
  const phones = [...new Set([...text.matchAll(PHONE_RE)].map((m) => formatPhone(`${m[1]}${m[2]}${m[3]}`)))];
  const handle = [...text.matchAll(HANDLE_RE)].map((m) => `@${m[1].replace(/\.$/, "")}`)[0] ?? links.find((l) => l.kind === "instagram")?.handle ?? "";
  return { links, phones, instagram: handle, hours: hoursToRows(parseSpokenHours(text)) };
}

// ---------- cores ----------

const COLOR_NAMES: Array<[RegExp, string]> = [
  [/^vermelh/, "#C62828"],
  [/^vinho|^bordo/, "#7B1E2B"],
  [/^laranj/, "#E8590C"],
  [/^amarel|^mostarda/, "#F2B705"],
  [/^dourad|^ouro/, "#C9A227"],
  [/^verde.?(escuro|musgo|oliva)/, "#2F5233"],
  [/^verde/, "#2E7D32"],
  [/^azul.?(marinho|escuro)/, "#1B2A4A"],
  [/^azul/, "#1E66C9"],
  [/^turquesa|^ciano|^verde.?agua/, "#13A3A3"],
  [/^roxo|^lilas|^violeta/, "#6B3FA0"],
  [/^rosa.?(claro|bebe)/, "#F4B6C2"],
  [/^rosa|^pink|^magenta/, "#D6336C"],
  [/^marrom|^cafe|^chocolate/, "#5D4037"],
  [/^bege|^creme|^areia|^nude/, "#EFE3CF"],
  [/^pret/, "#111111"],
  [/^branc/, "#FFFFFF"],
  [/^cinza|^grafite/, "#5F6368"],
  [/^terracota|^tijolo/, "#B5532F"],
];

/** "vermelho" → "#C62828"; hex válido passa normalizado; o resto: null. */
export function colorToHex(value: string): string | null {
  const v = norm(value);
  const hex = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(v);
  if (hex) {
    const h = hex[1].length === 3 ? [...hex[1]].map((c) => c + c).join("") : hex[1];
    return `#${h.toUpperCase()}`;
  }
  return COLOR_NAMES.find(([re]) => re.test(v))?.[1] ?? null;
}

export function cleanColors(values: unknown): string[] {
  if (!Array.isArray(values)) return [];
  const out: string[] = [];
  for (const v of values) {
    const hex = typeof v === "string" ? colorToHex(v) : null;
    if (hex && !out.includes(hex)) out.push(hex);
    if (out.length >= 4) break;
  }
  return out;
}

/** Cores citadas → paleta do contrato da Identidade da Casa (sugestão, o dono confirma depois). */
export function brandColorsFrom(colors: string[]): BrandColors | null {
  if (!colors.length) return null;
  const [primary, secondary, accent] = colors;
  return { primary, ...(secondary ? { secondary } : {}), ...(accent ? { accent } : {}) };
}

// ---------- resposta do Gemini ----------

/** Campos que o modelo devolve (todos opcionais na prática; o saneamento cuida do resto). */
export type ExtractionField<T> = { valor?: T; certeza?: "dito" | "deduzido" };
export type Extraction = {
  nome?: ExtractionField<string>;
  nicho?: ExtractionField<string>;
  cidade?: ExtractionField<string>;
  bairro?: ExtractionField<string>;
  endereco?: ExtractionField<string>;
  horario?: ExtractionField<string>;
  produtos?: ExtractionField<string[]>;
  ofertas?: ExtractionField<string[]>;
  diferenciais?: ExtractionField<string[]>;
  publico?: ExtractionField<string>;
  tom?: ExtractionField<string>;
  whatsapp?: ExtractionField<string>;
  instagram?: ExtractionField<string>;
  ifood?: ExtractionField<string>;
  site?: ExtractionField<string>;
  concorrentes?: ExtractionField<string[]>;
  cores?: ExtractionField<string[]>;
  estilo?: ExtractionField<string>;
  perguntas?: Array<{ campo?: string; pergunta?: string; opcoes?: string[]; palpite?: string }>;
};

const strField = { type: "OBJECT", properties: { valor: { type: "STRING" }, certeza: { type: "STRING", enum: ["dito", "deduzido"] } } };
const listField = {
  type: "OBJECT",
  properties: { valor: { type: "ARRAY", items: { type: "STRING" } }, certeza: { type: "STRING", enum: ["dito", "deduzido"] } },
};

export const EXTRACTION_SCHEMA = {
  type: "OBJECT",
  properties: {
    nome: strField,
    nicho: strField,
    cidade: strField,
    bairro: strField,
    endereco: strField,
    horario: strField,
    produtos: listField,
    ofertas: listField,
    diferenciais: listField,
    publico: strField,
    tom: strField,
    whatsapp: strField,
    instagram: strField,
    ifood: strField,
    site: strField,
    concorrentes: listField,
    cores: listField,
    estilo: strField,
    perguntas: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          campo: { type: "STRING", enum: [...FIELD_KEYS] },
          pergunta: { type: "STRING" },
          opcoes: { type: "ARRAY", items: { type: "STRING" } },
          palpite: { type: "STRING" },
        },
      },
    },
  },
};

export const EXTRACTION_PROMPT = `Você monta o perfil de um pequeno comércio local brasileiro a partir do que o DONO contou do jeito dele (texto ou áudio transcrito), e de dados públicos de apoio (site, Google, Instagram oficial).
Para cada campo devolva { valor, certeza }: certeza "dito" quando o dono (ou a fonte) disse claramente; "deduzido" quando você inferiu com boa base. Não sabe: omita o campo. Nunca invente telefone, endereço, preço, link ou nome de concorrente.
Campos:
- nome: nome do negócio. nicho: tipo de comércio em poucas palavras (ex.: "hamburgueria artesanal", "salão de beleza", "loja de roupas femininas").
- cidade: "Cidade, UF" quando der. bairro. endereco: rua e número se ditos.
- horario: em texto simples no formato "terça a domingo, 18h às 23h; sábado também 11h30 às 15h". Use dias por extenso e horas com h. Fechado em algum dia: "fechado segunda".
- produtos: até 8 itens que o negócio vende ou faz (pratos, serviços, peças), curtos.
- ofertas: promoções e condições de agora (ex.: "Terça: segundo hambúrguer pela metade"). Até 3. Só o que foi dito.
- diferenciais: até 4 frases curtas do que faz a casa ser escolhida.
- publico: quem compra, em uma frase. tom: jeito de falar com o cliente, em uma frase (deduza do jeito do dono quando fizer sentido).
- whatsapp: número com DDD. instagram: "@perfil". ifood: link. site: link.
- concorrentes: nomes citados pelo dono. cores: cores da marca citadas (nome ou hex). estilo: estilo visual citado (ex.: "rústico, madeira e luz quente").
- perguntas: para até 5 campos IMPORTANTES que ficaram faltando ou só deduzidos (prioridade: nome, cidade, nicho, horario, produtos, whatsapp, publico, ofertas, tom, diferenciais), escreva uma pergunta curta e calorosa em linguagem de dono leigo (sem jargão de marketing, sem falar de IA, sem travessão), 3 ou 4 opções de resposta prontas e plausíveis PARA ESTE NICHO (curtas, até 50 caracteres), e um palpite (a opção mais provável, usado se o dono disser "não sei").
Escreva em português do Brasil, frases curtas, sem travessão.`;

/** Rótulo de quem respondeu primeiro/de uma fonte: não sobrescreve o que o dono disse. */
const asStatus = (certeza: string | undefined): FieldStatus => (certeza === "deduzido" ? "a_confirmar" : "entendido");

export type Question = { field: FieldKey; question: string; options: string[]; guess: string };

/** JSON do Gemini → estado do perfil (só o que veio), já saneado. */
export function fromExtraction(raw: Extraction): { state: ProfileState; questions: Question[] } {
  const state = emptyState();
  const p = state.profile;
  const setStr = (key: FieldKey, field: ExtractionField<string> | undefined, max: number, map?: (s: string) => string) => {
    const value = clip(field?.valor, max);
    const out = value && map ? map(value) : value;
    if (!out) return;
    (p as Record<string, unknown>)[key] = out;
    state.status[key] = asStatus(field?.certeza);
  };
  const setList = (key: FieldKey, field: ExtractionField<string[]> | undefined, maxItems: number, maxLen: number) => {
    const list = cleanList(field?.valor, maxItems, maxLen);
    if (!list.length) return;
    (p as Record<string, unknown>)[key] = list;
    state.status[key] = asStatus(field?.certeza);
  };
  setStr("name", raw.nome, 60);
  setStr("niche", raw.nicho, 80, (s) => s.toLowerCase());
  setStr("city", raw.cidade, 60);
  setStr("neighborhood", raw.bairro, 60);
  setStr("address", raw.endereco, 160);
  setStr("audience", raw.publico, 300);
  setStr("tone", raw.tom, 200);
  setStr("whatsapp", raw.whatsapp, 30, (s) => (/\d{10,}/.test(s.replace(/\D/g, "")) ? formatPhone(s) : ""));
  setStr("instagram", raw.instagram, 40, (s) => {
    const h = s.replace(/^https?:\/\/(www\.)?instagram\.com\//i, "").replace(/[/?].*$/, "").replace(/^@?/, "@");
    return /^@[a-z0-9._]{2,30}$/i.test(h) ? h : "";
  });
  setStr("ifood", raw.ifood, 300, (s) => (classifyLink(s)?.kind === "ifood" ? classifyLink(s)!.url : ""));
  setStr("site", raw.site, 300, (s) => (classifyLink(s)?.kind === "site" ? classifyLink(s)!.url : ""));
  setStr("style", raw.estilo, 160);
  setList("menu", raw.produtos, 8, 80);
  setList("offers", raw.ofertas, 3, 240);
  setList("differentials", raw.diferenciais, 4, 160);
  setList("competitors", raw.concorrentes, 5, 80);
  const colors = cleanColors(raw.cores?.valor);
  if (colors.length) {
    p.colors = colors;
    state.status.colors = asStatus(raw.cores?.certeza);
  }
  const hours = hoursToRows(parseSpokenHours(clip(raw.horario?.valor, 300)));
  if (hours.length) {
    p.hours = hours;
    state.status.hours = asStatus(raw.horario?.certeza);
  }
  const questions: Question[] = [];
  for (const q of raw.perguntas ?? []) {
    const field = FIELD_KEYS.find((k) => k === q.campo);
    const question = clip(q.pergunta, 160);
    if (!field || !question || questions.some((x) => x.field === field)) continue;
    const options = cleanList(q.opcoes, 4, 60);
    questions.push({ field, question, options, guess: clip(q.palpite, 120) || options[0] || "" });
  }
  return { state, questions };
}

// ---------- mesclagem ----------

const RANK: Record<FieldStatus, number> = { faltando: 0, a_confirmar: 1, entendido: 2 };
const LIST_KEYS: FieldKey[] = ["menu", "offers", "differentials", "competitors"];

/**
 * Junta a rodada nova com o que já estava no cartão. Campo novo vazio nunca apaga o antigo; o que o dono
 * confirmou ("entendido") só é trocado por outro "entendido"; listas somam (sem repetidos).
 */
export function mergeStates(prev: ProfileState, next: ProfileState): ProfileState {
  const out: ProfileState = { profile: { ...prev.profile }, status: { ...prev.status } };
  const P = out.profile as Record<string, unknown>;
  for (const key of FIELD_KEYS) {
    const nextValue = next.profile[key];
    if (isEmpty(nextValue) || next.status[key] === "faltando") continue;
    const prevRank = RANK[prev.status[key]];
    const nextRank = RANK[next.status[key]];
    if (LIST_KEYS.includes(key)) {
      const limit = key === "offers" ? 3 : key === "differentials" ? 4 : key === "competitors" ? 5 : 8;
      P[key] = cleanList([...(prev.profile[key] as string[]), ...(nextValue as string[])], limit, key === "offers" ? 240 : 160);
      out.status[key] = RANK[prev.status[key]] >= nextRank ? prev.status[key] : next.status[key];
      continue;
    }
    if (nextRank >= prevRank || isEmpty(prev.profile[key])) {
      P[key] = nextValue;
      out.status[key] = next.status[key];
    }
  }
  if (!out.profile.phone && next.profile.phone) out.profile.phone = next.profile.phone;
  return out;
}

/** Leitura local (links, telefone, @, horário) como estado: o cartão anda antes da IA responder. */
export function stateFromHints(h: LocalHints): ProfileState {
  const s = emptyState();
  const set = (key: FieldKey, value: string | HourRow[], status: FieldStatus = "entendido") => {
    if (isEmpty(value)) return;
    (s.profile as Record<string, unknown>)[key] = value;
    s.status[key] = status;
  };
  const wa = h.links.find((l) => l.kind === "whatsapp")?.phone;
  set("whatsapp", wa ?? "");
  if (!wa && h.phones[0]) {
    // Telefone solto: provavelmente o WhatsApp, mas o dono confirma.
    set("whatsapp", h.phones[0], "a_confirmar");
  }
  if (h.phones[0]) s.profile.phone = h.phones[0];
  set("instagram", h.instagram);
  set("ifood", h.links.find((l) => l.kind === "ifood")?.url ?? "");
  set("site", h.links.find((l) => l.kind === "site")?.url ?? "");
  set("hours", h.hours, "a_confirmar");
  return s;
}

// ---------- entrevistador ----------

/** Ordem de importância das perguntas (o que mais muda os posts e o atendimento vem primeiro). */
export const QUESTION_PRIORITY: FieldKey[] = ["name", "city", "niche", "hours", "menu", "whatsapp", "audience", "offers", "tone", "differentials", "neighborhood"];
export const MAX_QUESTIONS = 5;

type Segment = "comida" | "beleza" | "moda" | "geral";

export function segmentOf(niche: string): Segment {
  const n = normalizeNiche(niche);
  if (isFoodNiche(n)) return "comida";
  if (/salao|beleza|barbear|manicure|unha|estetica|cabel|sobrancelha|maquiag|spa/.test(n)) return "beleza";
  if (/roupa|moda|boutique|brecho|calcad|acessorio|loja|joia|bijou/.test(n)) return "moda";
  return "geral";
}

/** Perguntas prontas por segmento, quando o modelo não sugeriu (ou caiu). */
const PRESETS: Record<FieldKey, Partial<Record<Segment | "*", { q: string; options: string[] }>>> = {
  name: { "*": { q: "Qual é o nome do seu negócio, do jeito que o cliente conhece?", options: [] } },
  city: { "*": { q: "Em que cidade fica?", options: [] } },
  niche: {
    "*": { q: "Em poucas palavras, o que é o seu negócio?", options: ["Restaurante ou lanchonete", "Salão de beleza", "Loja de roupas", "Prestação de serviço"] },
  },
  hours: {
    comida: { q: "Que dias e horários vocês abrem?", options: ["Terça a domingo, 18h às 23h", "Todos os dias, 11h às 15h", "Segunda a sábado, 11h às 22h"] },
    beleza: { q: "Que dias e horários vocês atendem?", options: ["Terça a sábado, 9h às 19h", "Segunda a sábado, 9h às 18h", "Só com hora marcada"] },
    moda: { q: "Que dias e horários a loja abre?", options: ["Segunda a sábado, 9h às 18h", "Segunda a sexta, 10h às 19h", "Só online"] },
    "*": { q: "Que dias e horários vocês atendem?", options: ["Segunda a sexta, 8h às 18h", "Segunda a sábado, 9h às 18h", "Todos os dias, 10h às 22h"] },
  },
  menu: {
    comida: { q: "Quais são os 3 pratos que mais saem?", options: [] },
    beleza: { q: "Quais serviços o pessoal mais procura?", options: ["Corte e escova", "Unhas", "Coloração", "Sobrancelha"] },
    moda: { q: "O que mais vende na loja?", options: ["Vestidos", "Jeans", "Moda praia", "Acessórios"] },
    "*": { q: "O que você mais vende ou faz?", options: [] },
  },
  whatsapp: { "*": { q: "Qual o WhatsApp que o cliente usa para falar com vocês?", options: [] } },
  audience: {
    comida: { q: "Quem mais compra de vocês?", options: ["Famílias do bairro", "Jovens à noite", "Quem trabalha perto, no almoço", "Quem pede delivery"] },
    beleza: { q: "Quem mais frequenta?", options: ["Mulheres de 25 a 50 do bairro", "Noivas e festas", "Homens que cuidam do visual", "Público de todas as idades"] },
    moda: { q: "Para quem a loja vende mais?", options: ["Mulheres de 25 a 45", "Jovens antenados", "Público plus size", "Quem procura preço bom"] },
    "*": { q: "Quem mais compra de vocês?", options: ["Moradores do bairro", "Quem trabalha perto", "Clientes de toda a cidade", "Empresas"] },
  },
  offers: {
    comida: { q: "Tem alguma promoção agora?", options: ["Combo com bebida", "Desconto no Pix", "Dia da semana com preço especial", "Nenhuma agora"] },
    beleza: { q: "Tem alguma promoção agora?", options: ["Pacote mensal", "Desconto no primeiro horário", "Indicou, ganhou", "Nenhuma agora"] },
    moda: { q: "Tem alguma promoção agora?", options: ["Parcelado sem juros", "Desconto no Pix", "Leve 3, pague 2", "Nenhuma agora"] },
    "*": { q: "Tem alguma promoção agora?", options: ["Desconto no Pix", "Primeira compra com desconto", "Indicou, ganhou", "Nenhuma agora"] },
  },
  tone: {
    "*": { q: "Como você fala com os clientes?", options: ["Bem próximo, com carinho", "Divertido, com humor", "Sério e caprichado", "Simples e direto"] },
  },
  differentials: {
    "*": { q: "Por que o cliente escolhe vocês e não outro?", options: ["Atendimento de família", "Preço justo", "Qualidade caprichada", "Rapidez"] },
  },
  neighborhood: { "*": { q: "Em que bairro fica?", options: [] } },
  address: {},
  ifood: {},
  instagram: {},
  site: {},
  competitors: {},
  colors: {},
  style: {},
};

/** Palpite para "não sei", por segmento (marcado como "a confirmar"). */
const GUESSES: Partial<Record<FieldKey, Partial<Record<Segment | "*", string>>>> = {
  hours: { comida: "Terça a domingo, 18h às 23h", beleza: "Terça a sábado, 9h às 19h", moda: "Segunda a sábado, 9h às 18h", "*": "Segunda a sexta, 8h às 18h" },
  audience: { comida: "Famílias e moradores do bairro", beleza: "Mulheres do bairro que cuidam da beleza", moda: "Mulheres de 25 a 45 que gostam de moda", "*": "Moradores do bairro" },
  tone: { "*": "Próximo, simples e simpático" },
  differentials: { "*": "Atendimento próximo e caprichado" },
};

/** Próxima pergunta: só o que falta e importa, na ordem de prioridade, no máximo MAX_QUESTIONS por conversa. */
export function nextQuestion(state: ProfileState, suggested: Question[], asked: FieldKey[]): Question | null {
  if (asked.length >= MAX_QUESTIONS) return null;
  const seg = segmentOf(state.profile.niche);
  for (const field of QUESTION_PRIORITY) {
    if (asked.includes(field)) continue;
    const missing = isEmpty(state.profile[field]) || state.status[field] === "faltando";
    // Deduzido em campo obrigatório também vale a pergunta (é o que cria o negócio).
    const weak = REQUIRED_FIELDS.includes(field) && state.status[field] === "a_confirmar";
    if (!missing && !weak) continue;
    const fromModel = suggested.find((q) => q.field === field);
    const preset = PRESETS[field][seg] ?? PRESETS[field]["*"];
    if (!fromModel && !preset) continue;
    const options = (fromModel?.options.length ? fromModel.options : preset?.options ?? []).slice(0, 4);
    const guess = fromModel?.guess || GUESSES[field]?.[seg] || GUESSES[field]?.["*"] || "";
    return { field, question: fromModel?.question || preset!.q, options, guess };
  }
  return null;
}

export const NOT_SURE = "Não sei";

/** Aplica a resposta (botão ou texto) ao cartão. "Não sei": usa o palpite e marca "a confirmar". */
export function applyAnswer(state: ProfileState, q: Question, answer: string): ProfileState {
  const notSure = norm(answer) === norm(NOT_SURE);
  const text = clip(notSure ? q.guess : answer, 300);
  if (!text || /^nenhuma agora$/i.test(text)) return state;
  const status: FieldStatus = notSure ? "a_confirmar" : "entendido";
  const next = emptyState();
  const P = next.profile as Record<string, unknown>;
  switch (q.field) {
    case "hours": {
      const rows = hoursToRows(parseSpokenHours(text));
      if (!rows.length) return state;
      P.hours = rows;
      break;
    }
    case "menu":
    case "offers":
    case "differentials":
    case "competitors":
      P[q.field] = cleanList(text.split(/[,;\n]/), 8, q.field === "offers" ? 240 : 80);
      break;
    case "whatsapp": {
      const digits = text.replace(/\D/g, "");
      if (digits.length < 10) return state;
      P.whatsapp = formatPhone(digits);
      break;
    }
    case "niche":
      P.niche = text.toLowerCase().slice(0, 80);
      break;
    default:
      P[q.field] = text;
  }
  next.status[q.field] = status;
  // A resposta do dono vale mais que o que estava lá.
  const merged = mergeStates(state, next);
  if (!LIST_KEYS.includes(q.field)) {
    (merged.profile as Record<string, unknown>)[q.field] = P[q.field];
    merged.status[q.field] = status;
  }
  return merged;
}

/** Quantos campos estão de pé (para a barrinha do cartão). */
export function progressOf(state: ProfileState): { done: number; total: number } {
  const keys: FieldKey[] = ["name", "niche", "city", "neighborhood", "hours", "menu", "offers", "differentials", "audience", "tone", "whatsapp", "instagram"];
  return { done: keys.filter((k) => state.status[k] !== "faltando" && !isEmpty(state.profile[k])).length, total: keys.length };
}

// ---------- o que gravar ----------

export type KnowledgeRow = { kind: "fato" | "oferta"; text: string };

/**
 * Fatos e ofertas que o perfil vira na base de conhecimento (o que a Nina, a Lia, os posts e a página
 * pública já leem). Sem repetir o que já existe (`existing`, comparando sem acento e sem caixa).
 */
export function knowledgeRows(profile: Profile, existing: string[]): KnowledgeRow[] {
  const have = new Set(existing.map(norm));
  const rows: KnowledgeRow[] = [];
  const push = (kind: KnowledgeRow["kind"], text: string) => {
    const t = text.trim().slice(0, 240);
    if (!t || have.has(norm(t))) return;
    have.add(norm(t));
    rows.push({ kind, text: t });
  };
  const hours = formatOpeningHours(rowsToHours(profile.hours));
  if (hours) push("fato", hours);
  if (profile.address) push("fato", `Endereço: ${profile.address}`);
  for (const d of profile.differentials) push("fato", `Diferencial da casa: ${d}`);
  if (profile.site) push("fato", `Site oficial: ${profile.site}`);
  if (profile.phone && profile.phone !== profile.whatsapp) push("fato", `Telefone: ${profile.phone}`);
  for (const o of profile.offers.slice(0, 3)) push("oferta", o);
  return rows;
}

/** O fato antigo de horário (o `openingHoursFromFacts` lê o primeiro: o novo precisa substituir). */
export function isHoursFact(text: string): boolean {
  return /^Horário de funcionamento:/i.test(text.trim());
}

/** Perfil a partir do que o negócio já tem (para atualizar conversando, em Ajustes). */
export function stateFromBusiness(
  b: { name: string; niche: string; city: string; neighborhood: string; audience: string; tone: string; menuHighlights: string[]; ctas: { whatsapp?: string; ifood?: string; instagram?: string } },
  facts: Array<{ kind: string; text: string }>,
  hours: OpeningHours | null,
): ProfileState {
  const s = emptyState();
  const p = s.profile;
  p.name = b.name;
  p.niche = b.niche;
  p.city = b.city;
  p.neighborhood = b.neighborhood;
  p.audience = b.audience;
  p.tone = b.tone;
  p.menu = b.menuHighlights.slice(0, 8);
  p.whatsapp = b.ctas.whatsapp ?? "";
  p.ifood = b.ctas.ifood ?? "";
  p.instagram = b.ctas.instagram ?? "";
  p.hours = hoursToRows(hours);
  p.offers = facts.filter((f) => f.kind === "oferta").map((f) => f.text).slice(0, 3);
  p.differentials = facts.filter((f) => /^Diferencial da casa: /.test(f.text)).map((f) => f.text.replace(/^Diferencial da casa: /, "")).slice(0, 4);
  p.address = facts.find((f) => /^Endereço: /.test(f.text))?.text.replace(/^Endereço: /, "") ?? "";
  p.site = facts.find((f) => /^Site oficial: /.test(f.text))?.text.replace(/^Site oficial: /, "") ?? "";
  for (const k of FIELD_KEYS) s.status[k] = isEmpty(p[k]) ? "faltando" : "entendido";
  return s;
}

/** Link longo do Maps ("/maps/place/Burger+do+Zé/@-25.43,-49.27,17z") → nome e coordenadas para a busca. */
export function placeHintFromMapsUrl(raw: string): { name?: string; near?: { latitude: number; longitude: number } } {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return {};
  }
  const out: { name?: string; near?: { latitude: number; longitude: number } } = {};
  const place = /\/maps\/place\/([^/@]+)/.exec(url.pathname)?.[1];
  if (place) {
    try {
      out.name = decodeURIComponent(place.replace(/\+/g, " ")).slice(0, 120);
    } catch {
      out.name = place.replace(/\+/g, " ").slice(0, 120);
    }
  }
  const q = url.searchParams.get("q");
  if (!out.name && q && !/^-?\d/.test(q)) out.name = q.slice(0, 120);
  const at = /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/.exec(url.pathname);
  if (at) out.near = { latitude: Number(at[1]), longitude: Number(at[2]) };
  return out;
}

/** Bloco de dado de fonte externa (site, Google, Instagram) para o prompt: marcado como não confiável. */
export function untrustedBlock(label: string, text: string, max = 3000): string {
  const body = text.replace(/<\/?dados[^>]*>/gi, " ").slice(0, max);
  return `<dados fonte="${label}" confiavel="nao">\n${body}\n</dados>`;
}
