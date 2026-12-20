// Lógica pura das ferramentas novas do copiloto (horário, oferta rápida, comparação de períodos, datas e
// ajuda). Sem I/O; testado em tests/copilot-novas-ferramentas.test.ts.
import { corta } from "./text";
import { upcomingDates } from "./calendar";
import { daysInText, type OpeningHours } from "./openingHours";
import { DAY_NAMES, formatOpeningHours, normalizeRange } from "./openingHoursText";
import { can, type Capability, type Role } from "./permissions";
import { parseWhenPtBr } from "./schedule";
import { changeLabel } from "./stats";

const DAY = 86400000;
const BRT = 3 * 3600000;
const p2 = (n: number) => String(n).padStart(2, "0");
const dayIso = (ts: number) => new Date(ts - BRT).toISOString().slice(0, 10);
const brDate = (iso: string) => iso.split("-").reverse().join("/");
const weekdayOf = (iso: string) => new Date(`${iso}T12:00:00Z`).getUTCDay();

// ---------- Dia e hora ----------

/** "amanhã", "sexta", "24/12" ou "AAAA-MM-DD" → o dia em Brasília (AAAA-MM-DD), de hoje até um ano. */
export function resolveDay(text: string, now: number): string | null {
  const t = text.trim();
  const today = dayIso(now);
  let iso: string | null = null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(t)) iso = Number.isNaN(Date.parse(t)) || new Date(Date.parse(t)).toISOString().slice(0, 10) !== t ? null : t;
  else if (/\b(hoje|hj)\b/i.test(t)) iso = today;
  else {
    const w = parseWhenPtBr(t, now, { defaultHour: 23 });
    if (w.kind === "at" || w.kind === "invalido") iso = dayIso(w.at);
  }
  return iso && iso >= today && iso <= dayIso(now + 366 * DAY) ? iso : null;
}

/** "15:00", "15h", "15h30" → minutos. */
export function minutesOf(text: string): number | null {
  const m = /^(\d{1,2})(?:\s*(?::|h)\s*(\d{2})?)?$/i.exec(text.trim());
  if (!m) return null;
  const h = Number(m[1]) % 24;
  const mi = Number(m[2] ?? 0);
  return Number(m[1]) > 24 || mi > 59 ? null : h * 60 + mi;
}
const hourText = (min: number) => `${Math.floor(min / 60) % 24}h${min % 60 ? p2(min % 60) : ""}`;
const hhmm = (min: number) => `${p2(Math.floor(min / 60) % 24)}:${p2(min % 60)}`;

// ---------- Horário da casa ----------

export type HoursChange = { quando: string; sempre: boolean; fechado: boolean; abre?: string; fecha?: string };
export type HoursPlan = {
  /** Texto que entra na base de conhecimento. */
  fato: string;
  /** Frase curta para o cartão e para o tema do post de aviso. */
  resumo: string;
  args: { quando: string; sempre: boolean; fechado: boolean; abre?: string; fecha?: string };
};

/**
 * Mudança de horário: de um dia só (feriado, fechar mais cedo: vira "Horário especial em dd/mm/aaaa", que
 * vence sozinho) ou de sempre (junta com o horário salvo, mexendo só nos dias citados).
 */
export function planHours(c: HoursChange, current: OpeningHours | null, now: number): HoursPlan | { erro: string } {
  const open = c.abre ? minutesOf(c.abre) : undefined;
  const close = c.fecha ? minutesOf(c.fecha) : undefined;
  if (open === null || close === null) return { erro: "não entendi a hora; use HH:MM" };
  if (!c.fechado && open === undefined && close === undefined) return { erro: "faltou dizer o horário novo; pergunte a que horas abre ou fecha" };
  const times = c.fechado ? {} : { ...(open !== undefined ? { abre: hhmm(open) } : {}), ...(close !== undefined ? { fecha: hhmm(close) } : {}) };
  const what = c.fechado
    ? "fechado o dia todo"
    : open !== undefined && close !== undefined
      ? `aberto das ${hourText(open)} às ${hourText(close)}`
      : close !== undefined
        ? `fecha às ${hourText(close)}`
        : `abre às ${hourText(open!)}`;
  if (!c.sempre) {
    const iso = resolveDay(c.quando, now);
    if (!iso) return { erro: "não entendi o dia (ou ele já passou); pergunte qual é o dia" };
    const day = `${brDate(iso)} (${DAY_NAMES[weekdayOf(iso)]})`;
    return { fato: `Horário especial em ${day}: ${what}`, resumo: `${day}: ${what}`, args: { quando: iso, sempre: false, fechado: c.fechado, ...times } };
  }
  const days = daysInText(c.quando);
  if (!days?.length) return { erro: "não entendi os dias da semana; pergunte quais dias mudam" };
  const next: OpeningHours = Object.fromEntries(Object.entries(current ?? {}).map(([d, r]) => [d, r.map((x) => ({ ...x }))]));
  for (const d of days) {
    if (c.fechado) {
      if (!current) return { erro: "ainda não sei o horário da casa; pergunte os dias e horas em que abre" };
      delete next[d];
    } else if (open !== undefined && close !== undefined) next[d] = [normalizeRange(open, close)];
    else {
      const ranges = next[d];
      if (!ranges?.length) return { erro: `não sei o horário de ${DAY_NAMES[d]}; pergunte a que horas abre e fecha` };
      if (close !== undefined) {
        const last = ranges[ranges.length - 1];
        ranges[ranges.length - 1] = normalizeRange(last.open, close);
      } else {
        const end = ranges[0].close % 1440;
        ranges[0] = normalizeRange(open!, end);
      }
    }
  }
  const fato = formatOpeningHours(next);
  if (!fato) return { erro: "assim a casa ficaria fechada a semana toda; confira os dias com o dono" };
  return { fato, resumo: fato.replace(/^Horário de funcionamento: /, ""), args: { quando: corta(c.quando.trim(), 80), sempre: true, fechado: c.fechado, ...times } };
}

// ---------- Oferta rápida ----------

/** Texto da oferta como entra na base (com a validade no fim, que a tira do ar sozinha). */
export function offerText(oferta: string, validade: string, now: number): { texto: string; validade?: string } | { erro: string } {
  const clean = corta(oferta.replace(/\s+/g, " ").replace(/[.\s]+$/, "").trim(), 200);
  if (clean.length < 5) return { erro: "faltou a oferta; pergunte o que entra e por quanto" };
  if (!validade.trim()) return { texto: clean };
  const iso = resolveDay(validade, now);
  if (!iso) return { erro: "não entendi até quando vale a oferta; pergunte o último dia" };
  return { texto: `${clean} (válido até ${brDate(iso)})`, validade: iso };
}

const NUMBER_WORD =
  /\b(dois|duas|tr[êe]s|quatro|cinco|seis|sete|oito|nove|dez|onze|doze|treze|quatorze|catorze|quinze|dezess?eis|dezessete|dezoito|dezenove|vinte|trinta|quarenta|cinquenta|sessenta|setenta|oitenta|noventa|cem|cento|duzentos|metade|meia|dobro)\b/i;

/**
 * Preço ou desconto que o modelo pôs na oferta sem o dono ter dito. `said`: as últimas mensagens do dono; `saved`:
 * o que já está cadastrado.
 * Áudio transcrito pode trazer o número por extenso: aí não dá para conferir e quem confere é o cartão.
 */
export function inventedNumbers(oferta: string, said: string, saved = ""): string[] {
  if (!said.trim() || NUMBER_WORD.test(said)) return [];
  const nums = (t: string) => [...t.matchAll(/\d+(?:[.,]\d+)?/g)].map((m) => String(Number(m[0].replace(",", "."))));
  const known = new Set(nums(`${said} ${saved}`));
  return [...new Set(nums(oferta))].filter((n) => !known.has(n));
}

// ---------- Comparar períodos ----------

export const PERIODS = ["semana", "mes", "mes_passado", "30_dias"] as const;
export type Period = (typeof PERIODS)[number];
type Window = { from: number; to: number; nome: string };

/** As duas janelas, do mesmo tamanho: "este mês" até hoje contra os mesmos dias do mês passado. */
export function periodWindows(period: Period, now: number): { atual: Window; anterior: Window } {
  if (period === "semana" || period === "30_dias") {
    const n = period === "semana" ? 7 : 30;
    return {
      atual: { from: now - n * DAY, to: now + 1, nome: `últimos ${n} dias` },
      anterior: { from: now - 2 * n * DAY, to: now - n * DAY, nome: `${n} dias antes desses` },
    };
  }
  const d = new Date(now - BRT);
  const month = (off: number) => Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + off, 1) + BRT;
  if (period === "mes_passado")
    return { atual: { from: month(-1), to: month(0), nome: "mês passado" }, anterior: { from: month(-2), to: month(-1), nome: "mês retrasado" } };
  const prevEnd = Math.min(month(-1) + (now - month(0)) + 1, month(0));
  return { atual: { from: month(0), to: now + 1, nome: "este mês até hoje" }, anterior: { from: month(-1), to: prevEnd, nome: "os mesmos dias do mês passado" } };
}

export type CompareInput = {
  posts: Array<{ status: string; publishedAt?: number; metrics?: { source: string; reach: number; likes: number; comments: number } }>;
  signals: Array<{ date: number; rating?: number; competitorId?: unknown }>;
  clicks: number[];
};

/** Posts, alcance, avaliações e cliques das duas janelas, com a variação pronta em texto. */
export function comparePeriods(period: Period, data: CompareInput, now: number) {
  const w = periodWindows(period, now);
  const side = ({ from, to }: Window) => {
    const inside = (t: number | undefined) => t !== undefined && t >= from && t < to;
    const posts = data.posts.filter((p) => p.status === "publicado" && inside(p.publishedAt));
    const measured = posts.filter((p) => p.metrics);
    const reviews = data.signals.filter((s) => !s.competitorId && inside(s.date));
    const ratings = reviews.map((s) => s.rating).filter((r): r is number => typeof r === "number");
    const sum = (f: (m: { reach: number; likes: number; comments: number }) => number) => measured.reduce((n, p) => n + f(p.metrics!), 0);
    return {
      posts: posts.length,
      alcance: measured.length ? sum((m) => m.reach) : null,
      curtidas: measured.length ? sum((m) => m.likes + m.comments) : null,
      avaliacoes: reviews.length,
      nota: ratings.length ? Math.round((ratings.reduce((a, b) => a + b, 0) / ratings.length) * 10) / 10 : null,
      cliques: data.clicks.filter(inside).length,
      simulado: measured.some((p) => p.metrics!.source === "simulado"),
    };
  };
  const a = side(w.atual);
  const b = side(w.anterior);
  const row = (nome: string, x: number | null, y: number | null) => ({ nome, atual: x ?? "sem dado", anterior: y ?? "sem dado", variacao: changeLabel(x, y) ?? "sem base para comparar" });
  const linhas = [
    row("posts publicados", a.posts, b.posts),
    row("pessoas alcançadas pelos posts", a.alcance, b.alcance),
    row("curtidas e comentários", a.curtidas, b.curtidas),
    row("avaliações recebidas", a.avaliacoes, b.avaliacoes),
    row("nota média", a.nota, b.nota),
    row("cliques no link do WhatsApp", a.cliques, b.cliques),
  ];
  const up = linhas.filter((l) => l.variacao.startsWith("↑")).length;
  const down = linhas.filter((l) => l.variacao.startsWith("↓")).length;
  return {
    comparando: `${w.atual.nome} com ${w.anterior.nome}`,
    placar: !up && !down ? "não há base para dizer qual foi melhor" : up > down ? "melhorou na maioria dos números" : down > up ? "piorou na maioria dos números" : "ficou parecido",
    linhas,
    ...(a.simulado || b.simulado ? { aviso: 'alcance e curtidas incluem histórico SIMULADO da demonstração: diga "simulado" ao citar' } : {}),
    regra: "comece pelo placar em uma frase, depois 2 ou 3 números que explicam; clique no link não é venda: o Ravi não vê o caixa",
  };
}

// ---------- Datas do calendário ----------

const fold = (t: string) =>
  t
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "");
const DATE_STOP = new Set(["dia", "dias", "das", "dos", "para", "pra", "pro", "data", "post", "posto", "que", "semana"]);

/** Datas do comércio no próximo ano para o nicho; `busca` ("dia das mães") filtra pelo nome. */
export function findDates(niche: string, busca: string, now: number) {
  const all = upcomingDates(niche, now, 366);
  const words = fold(busca).split(/[^a-z0-9]+/).filter((x) => x.length > 2 && !DATE_STOP.has(x));
  const hits = words.length ? all.filter((e) => words.every((x) => fold(e.label).includes(x))) : all;
  return {
    ...(words.length && !hits.length ? { aviso: "essa data não está no calendário do Ravi; mostrando as próximas" } : {}),
    datas: (hits.length ? hits : all).slice(0, hits.length && words.length ? 3 : 5).map((e) => {
      const iso = dayIso(e.at);
      const left = Math.round((Date.parse(iso) - Date.parse(dayIso(now))) / DAY);
      return { data: `${brDate(iso)} (${DAY_NAMES[weekdayOf(iso)]})`, nome: e.label, faltam: left === 0 ? "é hoje" : left === 1 ? "é amanhã" : `faltam ${left} dias`, ideia: e.angle };
    }),
    regra: "a ideia é sugestão; oferta, brinde ou horário especial só se o dono confirmar",
  };
}

// ---------- "O que você sabe fazer?" ----------

const HELP: Array<{ cap: Capability; assunto: string; exemplos: string[] }> = [
  { cap: "conteudo_criar", assunto: "Fazer e mudar posts", exemplos: ["faz um Reel do prato mais pedido", "troca a foto do segundo slide"] },
  { cap: "conteudo_publicar", assunto: "Aprovar, remarcar e cancelar", exemplos: ["muda o post de sexta para sábado às 11h", "cancela o post de amanhã"] },
  { cap: "conhecimento_editar", assunto: "Oferta rápida com link", exemplos: ["faz uma oferta: combo por 39,90 até domingo", "acabou a promoção do combo"] },
  { cap: "negocio_editar", assunto: "Horário da casa", exemplos: ["amanhã fecho às 15h, avisa o povo", "agora não abro mais às segundas"] },
  { cap: "avaliacoes_responder", assunto: "Responder avaliações", exemplos: ["responde quem reclamou da demora"] },
  { cap: "acoes_gerir", assunto: "Tarefas da semana", exemplos: ["o que falta fazer essa semana?", "já fiz a primeira tarefa"] },
  { cap: "diario_escrever", assunto: "Contar o dia e voltar atrás", exemplos: ["acabou a costela hoje", "desfaz o que você fez agora"] },
  { cap: "catalogo_editar", assunto: "Catálogo e vendas da loja", exemplos: ["o smash subiu para 35", "quanto vendeu pela conversa?", "cria um checkout do combo"] },
  { cap: "midia_enviar", assunto: "Fotos e vídeos", exemplos: ["é só mandar a foto por aqui", "acha a foto do bolo de ontem"] },
  { cap: "dados_ver", assunto: "Números e ideias", exemplos: ["esse mês foi melhor que o outro?", "o que eu posto no Dia das Mães?"] },
  { cap: "membros_gerir", assunto: "Equipe", exemplos: ["convida a Ana para cuidar dos posts"] },
];

/** Só o que o papel de quem pergunta pode fazer. */
export const helpFor = (role: Role) => HELP.filter((h) => can(role, h.cap)).map(({ assunto, exemplos }) => ({ assunto, exemplos }));
