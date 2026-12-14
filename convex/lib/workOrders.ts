// Ordem de serviço (OS) operacional: regras puras de medição, transição, prazo e texto para a equipe.
// Sem runtime do Convex: usado pela mutation (convex/workOrders.ts), pela UI e pelos testes.
import { plural } from "../../lib/plural";
import { softenTone } from "./guards";
import { ALL_THEMES, THEME_LABEL as VERTICAL_THEME_LABEL, verticalProfile, type BusinessType } from "./vertical";

export type WorkOrderStatus = "aberta" | "em_andamento" | "feita" | "verificada";
export type WorkOrderOwner = "cozinha" | "entrega" | "atendimento" | "dono" | "operacao" | "logistica" | "equipe";
export type WorkOrderShift = "almoco" | "jantar" | "manha" | "tarde" | "todos";
export type Verdict = "melhorou" | "igual" | "piorou" | "poucos_dados";
export type Role = "dono" | "equipe" | "convidado";

export const DAY = 86400000;
const BRT_OFFSET = 3 * 3600000; // Brasília (UTC−3, sem horário de verão) — o mesmo de lib/plan.ts

/** Temas medidos pela Lia. Superset de todas as verticais: dados antigos continuam válidos. */
export const WO_THEMES = ALL_THEMES;

export const THEME_LABEL: Record<string, string> = VERTICAL_THEME_LABEL;

export const OWNER_LABEL: Record<WorkOrderOwner, string> = {
  cozinha: "Cozinha",
  entrega: "Entrega",
  atendimento: "Atendimento",
  dono: "Dono",
  operacao: "Operação",
  logistica: "Logística",
  equipe: "Equipe",
};

export const SHIFT_LABEL: Record<WorkOrderShift, string> = {
  almoco: "Almoço",
  jantar: "Jantar",
  manha: "Manhã",
  tarde: "Tarde",
  todos: "Todos os turnos",
};

export const STATUS_LABEL: Record<WorkOrderStatus, string> = {
  aberta: "Aberta",
  em_andamento: "Em andamento",
  feita: "Feita",
  verificada: "Verificada",
};

export const REEVALUATE_OPTIONS = [7, 14, 30] as const;
export const MAX_OPEN_WORK_ORDERS = 30;
export const MAX_EVIDENCE = 5;
export const EXCERPT_CHARS = 90;
export const SHARE_MAX_CHARS = 1000;

export function ownerOptionsFor(type: BusinessType): WorkOrderOwner[] {
  return verticalProfile(type).ownerOptions as WorkOrderOwner[];
}

export function shiftOptionsFor(type: BusinessType): WorkOrderShift[] {
  return verticalProfile(type).shiftOptions as WorkOrderShift[];
}

// ---------- Medição ----------

export type SignalForStats = {
  competitorId?: unknown;
  kind?: string;
  analyzed: boolean;
  date: number;
  sentiment?: "positivo" | "neutro" | "negativo";
  themes?: string[];
  collectedVia?: string;
};

export type WindowStats = {
  from: number;
  to: number;
  reviews: number;
  mentions: number;
  complaints: number;
  includesExamples: boolean;
};

/**
 * Janela [from, to): avaliações PRÓPRIAS já analisadas, quantas citam o tema e quantas dessas são
 * reclamações. A taxa é sobre o volume do período ("caiu porque teve menos pedido" não engana).
 */
export function windowStats(signals: SignalForStats[], from: number, to: number, theme: string): WindowStats {
  const rows = signals.filter(
    (s) => !s.competitorId && s.analyzed && (s.kind === undefined || s.kind === "review") && s.date >= from && s.date < to,
  );
  const mentions = rows.filter((s) => s.themes?.includes(theme));
  return {
    from,
    to,
    reviews: rows.length,
    mentions: mentions.length,
    complaints: mentions.filter((s) => s.sentiment === "negativo").length,
    includesExamples: rows.some((s) => s.collectedVia === "seed"),
  };
}

export const MIN_REVIEWS = 5;
export const MIN_MENTIONS_BEFORE = 3;

/** Baseline: N dias antes da criação; com pouco volume, estende para 30 dias. */
export function baselineStats(signals: SignalForStats[], createdAt: number, days: number, theme: string): WindowStats {
  const short = windowStats(signals, createdAt - days * DAY, createdAt, theme);
  if (days >= 30 || (short.reviews >= MIN_REVIEWS && short.mentions >= MIN_MENTIONS_BEFORE)) return short;
  return windowStats(signals, createdAt - 30 * DAY, createdAt, theme);
}

type Counts = Pick<WindowStats, "reviews" | "mentions" | "complaints">;

const rate = (w: Counts) => (w.reviews ? w.complaints / w.reviews : 0);

/**
 * Veredito honesto: amostra mínima nas duas janelas; "melhorou" pede queda relativa ≥ 30% E ≥ 2
 * reclamações a menos no volume do antes; "piorou" é alta relativa ≥ 30%.
 */
export function verdict(before: Counts, after: Counts, theme = "x"): Verdict {
  if (theme === "geral") return "poucos_dados";
  if (before.reviews < MIN_REVIEWS || after.reviews < MIN_REVIEWS || before.mentions < MIN_MENTIONS_BEFORE) return "poucos_dados";
  const rb = rate(before);
  const ra = rate(after);
  const fewer = before.complaints - ra * before.reviews; // ajustado por volume
  if (rb > 0 && ra <= rb * 0.7 && fewer >= 2) return "melhorou";
  if ((rb === 0 && after.complaints >= 2) || (rb > 0 && ra >= rb * 1.3)) return "piorou";
  return "igual";
}

const pct = (w: Counts) => `${Math.round(rate(w) * 100)}%`;

/** Resumo com contagens (o % só entre parênteses) e nunca causal ("depois da mudança"). */
export function summaryText(theme: string, before: Counts, after: Counts, v: Verdict, willRetryInDays?: number): string {
  const label = THEME_LABEL[theme] ?? theme;
  let text: string;
  if (theme === "geral") {
    text = "Sem tema, não dá para medir o antes e o depois.";
  } else if (v === "poucos_dados") {
    text =
      after.reviews < MIN_REVIEWS
        ? after.reviews === 0
          ? `Nenhuma avaliação desde a mudança: pouco para comparar.`
          : `Só ${plural(after.reviews, "avaliação", "avaliações")} desde a mudança (${after.mentions ? after.mentions : "nenhuma"} sobre ${label}): pouco para comparar.`
        : before.mentions === 0
          ? `Antes da OS não havia menções a ${label}: pouco para comparar.`
          : `Antes da OS havia só ${plural(before.mentions, "menção", "menções")} a ${label}: pouco para comparar.`;
  } else {
    text = `Reclamações de ${label}: ${before.complaints} de ${before.reviews} (${pct(before)}) antes → ${after.complaints} de ${after.reviews} (${pct(after)}) depois da mudança.`;
    if (v === "igual") text += " Ainda sem diferença clara.";
    if (v === "piorou") text += " Subiu: vale reabrir a OS e conversar com o copiloto.";
  }
  if (willRetryInDays) text += ` Reavaliamos de novo em ${willRetryInDays} dias.`;
  return softenTone(text).text;
}

// ---------- Transições e papéis ----------

const TRANSITIONS: Record<WorkOrderStatus, WorkOrderStatus[]> = {
  aberta: ["em_andamento", "feita"],
  em_andamento: ["aberta", "feita"],
  feita: ["em_andamento", "verificada"],
  verificada: [],
};

/**
 * Quem pode mover a OS. "Verificada" é do dono (na demo pública, o convidado faz o papel do dono:
 * lá não existe dono de verdade). A equipe faz o resto.
 */
export function canTransition(
  role: Role,
  from: WorkOrderStatus,
  to: WorkOrderStatus,
  isDemo: boolean,
): { ok: true } | { ok: false; reason: string } {
  if (!TRANSITIONS[from].includes(to))
    return { ok: false, reason: `Não dá para ir de “${STATUS_LABEL[from]}” para “${STATUS_LABEL[to]}”.` };
  if (to === "verificada" && !(role === "dono" || (role === "convidado" && isDemo)))
    return { ok: false, reason: "Só o dono confirma o resultado da OS." };
  if (role === "convidado" && !isDemo) return { ok: false, reason: "Na demo pública isso fica bloqueado." };
  return { ok: true };
}

export function isOverdue(wo: { status: WorkOrderStatus; dueAt: number }, now: number): boolean {
  return wo.dueAt < now && (wo.status === "aberta" || wo.status === "em_andamento");
}

// ---------- Sugestões do formulário ----------

export function defaultOwner(theme: string, type: BusinessType = "alimentacao"): WorkOrderOwner {
  if (type === "produtos_fisicos") {
    if (["embalagem", "entrega", "tempo_espera"].includes(theme)) return "logistica";
    if (["qualidade", "estoque", "troca", "variedade"].includes(theme)) return "operacao";
    if (["atendimento", "cobranca"].includes(theme)) return "atendimento";
    return "dono";
  }
  if (type === "servicos") {
    if (["qualidade", "execucao", "prazo"].includes(theme)) return "equipe";
    if (["agendamento", "atendimento", "cobranca", "orcamento"].includes(theme)) return "atendimento";
    return "dono";
  }
  if (["embalagem", "sabor", "porcao", "cardapio"].includes(theme)) return "cozinha";
  if (["entrega", "tempo_espera"].includes(theme)) return "entrega";
  if (["atendimento", "cobranca"].includes(theme)) return "atendimento";
  return "dono";
}

const normalize = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const TITLE_THEMES: Array<[string, RegExp]> = [
  ["embalagem", /embalag|murch|vaz(ou|a)/],
  ["entrega", /entreg|delivery|motoboy/],
  ["tempo_espera", /espera|fila|demor/],
  ["atendimento", /atendiment|atendente/],
  ["cobranca", /cobran|estorno/],
  ["porcao", /porca/],
  ["sabor", /sabor|tempero/],
  ["preco", /preco|caro/],
  ["cardapio", /cardapio|vegetarian|vegan/],
  ["ambiente", /ambiente/],
  ["horario", /horario/],
  ["agendamento", /agenda|agendamento|remarc/],
  ["qualidade", /qualidade|defeito|quebrad|resultado|mal feito/],
  ["estoque", /estoque|reposicao|esgotad/],
  ["troca", /troca|devolucao|garantia/],
  ["variedade", /variedade|catalogo|modelos/],
  ["execucao", /execucao|instalacao|conserto|reparo|procedimento/],
  ["orcamento", /orcamento|proposta/],
  ["prazo", /prazo/],
];

/** Tema medido: moda dos temas das avaliações de evidência; senão, o título; senão "geral". */
export function deriveTheme(evidenceThemes: Array<string[] | undefined>, title = "", type: BusinessType = "alimentacao"): string {
  const allowed = new Set(verticalProfile(type).themes);
  const count = new Map<string, number>();
  for (const themes of evidenceThemes) {
    for (const t of themes ?? []) if (t !== "geral" && allowed.has(t)) count.set(t, (count.get(t) ?? 0) + 1);
  }
  const best = [...count.entries()].sort((a, b) => b[1] - a[1])[0];
  if (best) return best[0];
  const t = normalize(title);
  const found = TITLE_THEMES.find(([theme, re]) => allowed.has(theme) && re.test(t))?.[0];
  return found ?? "geral";
}

/** Fim do dia (23:59 em Brasília) do dia local que contém `ts`. */
export function endOfDayBrt(ts: number): number {
  const local = ts - BRT_OFFSET;
  return Math.floor(local / DAY) * DAY + DAY - 60000 + BRT_OFFSET;
}

const WEEKDAYS = ["domingo", "segunda", "terca", "quarta", "quinta", "sexta", "sabado"];

/** Prazo a partir do rótulo da Maya ("hoje", "até sexta", "esta semana", "05/12"). Padrão: 7 dias. */
export function dueFromLabel(label: string, now: number): number {
  const l = normalize(label ?? "");
  const today = new Date(now - BRT_OFFSET).getUTCDay();
  if (/\b(hoje|agora|urgente|ja)\b/.test(l)) return endOfDayBrt(now);
  if (/amanha/.test(l)) return endOfDayBrt(now + DAY);
  const date = /(\d{1,2})\/(\d{1,2})/.exec(l);
  if (date) {
    const local = new Date(now - BRT_OFFSET);
    let year = local.getUTCFullYear();
    const month = Number(date[2]) - 1;
    const day = Number(date[1]);
    let ts = Date.UTC(year, month, day, 12) + BRT_OFFSET;
    if (ts < now - DAY) ts = Date.UTC(++year, month, day, 12) + BRT_OFFSET;
    if (Number.isFinite(ts)) return endOfDayBrt(ts);
  }
  const weekday = WEEKDAYS.findIndex((d) => l.includes(d));
  if (weekday >= 0) return endOfDayBrt(now + ((weekday - today + 7) % 7) * DAY);
  if (/semana/.test(l)) return endOfDayBrt(now + ((7 - today) % 7) * DAY); // até domingo
  return endOfDayBrt(now + 7 * DAY);
}

/** "sex 04/12" em Brasília. */
export function shortDate(ts: number): string {
  const d = new Date(ts - BRT_OFFSET);
  const wd = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"][d.getUTCDay()];
  return `${wd} ${String(d.getUTCDate()).padStart(2, "0")}/${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}

/** Trecho curto da avaliação (minimização: só o necessário para a equipe entender). */
export function excerptOf(text: string, max = EXCERPT_CHARS): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

const SOURCE_NAME: Record<string, string> = {
  google: "Google",
  ifood: "iFood",
  instagram: "Instagram",
  reclameaqui: "Reclame Aqui",
  web: "Web",
  youtube: "YouTube",
};

export type ShareableWorkOrder = {
  number: number;
  title: string;
  detail: string;
  why: string;
  owner: WorkOrderOwner;
  shift: WorkOrderShift;
  dueAt: number;
  steps: Array<{ text: string }>;
  evidence: Array<{ source: string; rating?: number; excerpt: string }>;
};

/** Texto pronto para o WhatsApp da equipe: sem nome de cliente, até 1.000 caracteres. */
export function shareText(wo: ShareableWorkOrder): string {
  const head = `*OS #${wo.number} · ${OWNER_LABEL[wo.owner]} · ${wo.shift === "todos" ? "Todos os turnos" : SHIFT_LABEL[wo.shift]} · até ${shortDate(wo.dueAt)}*`;
  const lines = [head, wo.title];
  if (wo.detail) lines.push(excerptOf(wo.detail, 220));
  if (wo.why) lines.push(`Por quê: ${excerptOf(wo.why, 200)}`);
  if (wo.steps.length) lines.push(`Passos: ${wo.steps.map((s, i) => `${i + 1}) ${excerptOf(s.text, 90)}`).join(" ")}`);
  const quotes = wo.evidence
    .slice(0, 3)
    .map((e) => `“${excerptOf(e.excerpt, EXCERPT_CHARS)}” (${SOURCE_NAME[e.source] ?? e.source}${e.rating ? `, ${e.rating}★` : ""})`);
  if (quotes.length) lines.push(`O que os clientes disseram: ${quotes.join(" ")}`);
  lines.push("Ao terminar, avise quem acompanha a OS.");
  let text = lines.join("\n");
  if (text.length > SHARE_MAX_CHARS) text = `${text.slice(0, SHARE_MAX_CHARS - 1)}…`;
  return text;
}

export function whatsappShareUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}
