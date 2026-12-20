// Dossiê do negócio: junta, num só lugar, o que cada agente mediu (Instagram, Vera, Theo, Lia, Radar, links)
// e devolve fatos prontos para citar. Puro e testável: quem lê o banco é convex/dossie.ts.
// Regra anti-alucinação: todo número que a Nina/Maya/Davi citam sai de `fatos` (o modelo escolhe pelo índice).

export type Formato = "reel" | "carrossel" | "foto";
import { corta } from "./text";
import { plural } from "../../lib/plural";
import { achadoTexto, analisarConteudo, combina, type Analise, type Caracteristica, type Conteudo, type PostMedido } from "./conteudo";
import { ratioLabel } from "./ratio";
import { preferredHours } from "./instagram";
import { trendExpired } from "./trendJudge";

export { ratioLabel };
type FormatStat = { count: number; avgReach: number; avgInteractions: number };

export type DossieInput = {
  now: number;
  business: { name: string };
  social?: {
    at: number;
    followers: number;
    reach: number;
    engaged: number;
    accountInsightsOk: boolean;
    byFormat: Record<Formato, FormatStat>;
    byHour: Array<{ hour: number; avgInteractions: number; count: number }>;
    topMedia: Array<{ caption: string; format: Formato; reach: number; interactions: number }>;
    /** Post a post, com características. Sem ele (leitura antiga), vale a média por formato e hora. */
    conteudo?: Conteudo;
  } | null;
  /** Seguidores em snapshots anteriores (qualquer ordem). */
  followersHistory?: Array<{ at: number; followers: number }>;
  visibility?: {
    createdAt: number;
    score?: number;
    mentionRate?: number;
    shareOfVoice?: Array<{ name: string; share: number; own: boolean }>;
    prompts: Array<{ prompt: string; intent: string; samples: Array<{ mentioned: boolean; restaurants: Array<{ name: string }> }> }>;
  } | null;
  competitors: Array<{
    id: string;
    name: string;
    rating: number;
    reviewCount: number;
    postsPerWeek: number;
    topFormats: string[];
    strengths: string[];
    notes: string;
    /** R1: o que mudou nos últimos 30 dias (busca do Google), cada item com link. */
    recent?: Array<{ kind: string; text: string; date?: string; url: string; title: string }>;
  }>;
  /** Sinais analisados (próprios e de concorrentes: `competitorId`). */
  signals: Array<{ competitorId?: string; source?: string; rating?: number; sentiment?: "positivo" | "neutro" | "negativo"; themes?: string[]; date: number }>;
  trends: Array<{
    label: string;
    angle: string;
    score: number;
    status: string;
    deadline: number;
    momentum?: string;
    why?: string;
    pauta?: boolean;
    kind?: string;
    evidence?: Array<{ source: string; url?: string; detail?: string; date?: string }>;
  }>;
  /** Posts do negócio (para frequência): status + quando foi/vai ao ar. */
  posts: Array<{ status: string; publishedAt?: number; scheduledFor: number }>;
  links: Array<{ label: string; origin: string; clicks30d: number }>;
};

export type Fato = {
  texto: string;
  meta: Meta;
  fonte: "instagram" | "vera" | "concorrentes" | "avaliacoes" | "tendencias" | "benchmarks" | "links";
  /** O que o post precisa ter para este fato ser o motivo dele. */
  sobre?: Caracteristica;
  /** Assunto que rende menos: orienta a escolha, nunca é o motivo de um post. */
  evitar?: boolean;
};
export type Meta = "alcance" | "engajamento" | "seguidores" | "cliques_whatsapp" | "visibilidade_ia" | "reputacao" | "frequencia";

export type Dossie = {
  instagram: {
    followers: number;
    followersDelta: number | null;
    formatos: Array<{ format: Formato; count: number; avgReach: number; avgInteractions: number }>;
    melhorFormato: { format: Formato; vs: Formato; ratio: number; metric: "alcance" | "engajamento" } | null;
    topPosts: Array<{ caption: string; format: Formato; reach: number }>;
    melhoresHoras: number[];
    /** false: token sem permissão de insights — alcance desconhecido (não zero); interações são curtidas + comentários reais. */
    insightsOk?: boolean;
    analise?: Analise;
  } | null;
  visibilidade: {
    score: number | null;
    mentionRate: number | null;
    /** Perguntas em que a marca não apareceu em nenhuma resposta (e quem apareceu no lugar). */
    perguntasSemMarca: Array<{ question: string; intent: string; quemAparece: string[] }>;
    shareOfVoice: Array<{ name: string; share: number; own: boolean }>;
  } | null;
  concorrentes: Array<{
    id: string;
    name: string;
    forcas: string[];
    formatos: string[];
    pontoFraco: string | null;
    notas: string;
    /** Novidades dos últimos 30 dias, só com fonte (link). */
    novidades?: Array<{ tipo: string; texto: string; data: string | null; fonte: string; url: string }>;
  }>;
  avaliacoes: { elogios: Array<{ tema: string; count: number }>; reclamacoes: Array<{ tema: string; count: number }>; total: number };
  tendencias: Array<{
    label: string;
    angle: string;
    score: number;
    /** Pautas do juiz: momento, porquê com número/fonte e o primeiro link. */
    momento?: string;
    porque?: string;
    pauta?: boolean;
    fonte?: { nome: string; url: string };
  }>;
  benchmarks: {
    nota: number | null;
    notaMediaConcorrentes: number | null;
    postsPorSemana: number;
    postsPorSemanaConcorrentes: number | null;
  };
  links: { clicks30d: number; top: Array<{ label: string; clicks: number }> };
  fatos: Fato[];
};

const DAY = 86400000;
const FORMAT_LABEL: Record<Formato, string> = { reel: "Reel", carrossel: "carrossel", foto: "foto" };
export const THEME_LABEL: Record<string, string> = {
  entrega: "entrega",
  atendimento: "atendimento",
  sabor: "sabor",
  preco: "preço",
  porcao: "porção",
  ambiente: "ambiente",
  tempo_espera: "tempo de espera",
  cardapio: "cardápio",
  embalagem: "embalagem",
  cobranca: "cobrança",
  horario: "horário",
  geral: "geral",
  // N15: temas de serviços, loja e genéricos.
  resultado: "resultado",
  agendamento: "agendamento",
  higiene: "higiene",
  profissional: "profissional",
  produto: "produto",
  variedade: "variedade",
  troca: "troca/devolução",
  prazo: "prazo",
  qualidade: "qualidade",
};
const themeLabel = (t: string) => THEME_LABEL[t] ?? t.replace(/_/g, " ");
const INTENT_LABEL: Record<string, string> = { descoberta: "onde comer", prato: "prato", atributo: "atributo", marca: "marca" };

/** QA2 P-04: a razão de alcance/engajamento entre formatos, igual em todo lugar ("2,1x", "mais de 10x"). */
export const formatRatioText = (n: number) => `${ratioLabel(n)}x`;
/**
 * Razão que o modelo (ou um texto antigo) escreveu por conta própria ("74,0x", "74x mais"): passa pelo mesmo
 * teto, para o mesmo dado não aparecer com dois números.
 */
export const capRatios = (text: string) =>
  text.replace(/(?<!mais de )(?<![\d,.])(\d+(?:[.,]\d+)?)\s?x(?![\p{L}\d])/gu, (m, n: string) => (Number(n.replace(",", ".")) >= 10 ? "mais de 10x" : m));
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const round1 = (n: number) => Math.round(n * 10) / 10;

/** Formato que rende mais na página, comparado ao que rende menos (só com 2+ posts de cada e base > 0). */
export function compareFormats(
  byFormat: Record<Formato, FormatStat>,
  metric: "alcance" | "engajamento" = "alcance",
): { format: Formato; vs: Formato; ratio: number; metric: "alcance" | "engajamento" } | null {
  const key = metric === "alcance" ? "avgReach" : "avgInteractions";
  const rows = (Object.keys(byFormat) as Formato[])
    .map((f) => ({ f, n: byFormat[f].count, v: byFormat[f][key] }))
    .filter((r) => r.n >= 2 && r.v > 0)
    .sort((a, b) => b.v - a.v);
  if (rows.length < 2) return null;
  const best = rows[0];
  const worst = rows[rows.length - 1];
  const ratio = round1(best.v / worst.v);
  return ratio >= 1.2 ? { format: best.f, vs: worst.f, ratio, metric } : null;
}

/** Temas recorrentes nas avaliações: elogios (2+ positivas) e reclamações (2+ negativas). */
export function reviewThemes(signals: DossieInput["signals"]): Dossie["avaliacoes"] {
  const pos = new Map<string, number>();
  const neg = new Map<string, number>();
  let total = 0;
  for (const s of signals) {
    if (s.competitorId || !s.sentiment) continue;
    total++;
    const bucket = s.sentiment === "positivo" ? pos : s.sentiment === "negativo" ? neg : null;
    if (!bucket) continue;
    for (const t of new Set(s.themes ?? [])) if (t !== "geral") bucket.set(t, (bucket.get(t) ?? 0) + 1);
  }
  const top = (m: Map<string, number>) =>
    [...m.entries()]
      .filter(([, c]) => c >= 2)
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, 3)
      .map(([tema, count]) => ({ tema: themeLabel(tema), count }));
  return { elogios: top(pos), reclamacoes: top(neg), total };
}

/** Ponto fraco do concorrente: tema com mais reclamações nas avaliações DELE (2+), ou null. */
function competitorWeakness(id: string, signals: DossieInput["signals"]): string | null {
  const neg = new Map<string, number>();
  for (const s of signals) {
    if (s.competitorId !== id || s.sentiment !== "negativo") continue;
    for (const t of new Set(s.themes ?? [])) if (t !== "geral") neg.set(t, (neg.get(t) ?? 0) + 1);
  }
  const worst = [...neg.entries()].sort((a, b) => b[1] - a[1])[0];
  return worst && worst[1] >= 2 ? `${worst[1]} reclamações de ${themeLabel(worst[0])} nas avaliações` : null;
}

export function buildDossie(input: DossieInput): Dossie {
  const { now } = input;
  const fatos: Fato[] = [];

  // Instagram (só números reais: sem insights da conta, alcance/engajamento ficam de fora).
  let instagram: Dossie["instagram"] = null;
  const s = input.social;
  if (s) {
    const formatos = (Object.keys(s.byFormat) as Formato[])
      .map((f) => ({ format: f, ...s.byFormat[f] }))
      .filter((f) => f.count > 0)
      .map((f) => ({ format: f.format, count: f.count, avgReach: Math.round(f.avgReach), avgInteractions: Math.round(f.avgInteractions) }));
    const analise = s.conteudo ? analisarConteudo(s.conteudo, s.at) : undefined;
    const melhorFormato = analise ? analise.melhorFormato : (compareFormats(s.byFormat, "alcance") ?? compareFormats(s.byFormat, "engajamento"));
    const older = (input.followersHistory ?? []).filter((h) => h.at < s.at - 5 * DAY).sort((a, b) => b.at - a.at)[0];
    const followersDelta = older ? s.followers - older.followers : null;
    // Mesma regra do agendamento: amostra mínima e bem acima da média da página.
    const melhoresHoras = preferredHours(s.byHour);
    instagram = {
      followers: s.followers,
      followersDelta,
      formatos,
      melhorFormato,
      topPosts: s.topMedia.slice(0, 3).map((m) => ({ caption: corta(m.caption, 80), format: m.format, reach: m.reach })),
      melhoresHoras,
      insightsOk: s.accountInsightsOk,
      ...(analise ? { analise } : {}),
    };
    if (melhorFormato)
      fatos.push({
        texto: `${FORMAT_LABEL[melhorFormato.format]} tem ${formatRatioText(melhorFormato.ratio)} o ${melhorFormato.metric} de ${FORMAT_LABEL[melhorFormato.vs]} na sua página${analise?.melhorFormato ? ` (${analise.melhorFormato.posts} posts contra ${analise.melhorFormato.postsVs})` : ""}`,
        meta: melhorFormato.metric === "alcance" ? "alcance" : "engajamento",
        fonte: "instagram",
        sobre: { dimensao: "formato", valor: melhorFormato.format },
      });
    for (const a of analise?.achados ?? [])
      fatos.push({
        texto: achadoTexto(a),
        meta: "engajamento",
        fonte: "instagram",
        sobre: { dimensao: a.dimensao, valor: a.valor },
        ...(a.razao < 1 ? { evitar: true } : {}),
      });
    if (!analise && melhoresHoras.length)
      fatos.push({ texto: `seus posts das ${melhoresHoras.map((h) => `${h}h`).join(" e das ")} recebem mais curtidas e comentários que a média da página`, meta: "engajamento", fonte: "instagram" });
    if (followersDelta !== null && followersDelta !== 0)
      fatos.push({
        texto: `a página ${followersDelta > 0 ? "ganhou" : "perdeu"} ${Math.abs(followersDelta)} seguidores desde a última medição`,
        meta: "seguidores",
        fonte: "instagram",
      });
  }

  // Vera: perguntas em que a IA não cita a marca.
  let visibilidade: Dossie["visibilidade"] = null;
  const vr = input.visibility;
  if (vr) {
    const perguntasSemMarca = vr.prompts
      .filter((p) => p.intent !== "marca" && p.samples.length > 0 && p.samples.every((x) => !x.mentioned))
      .map((p) => {
        const names = new Map<string, number>();
        for (const x of p.samples) for (const r of x.restaurants) names.set(r.name, (names.get(r.name) ?? 0) + 1);
        return {
          question: p.prompt,
          intent: p.intent,
          quemAparece: [...names.entries()]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([n]) => n),
        };
      })
      .slice(0, 4);
    visibilidade = {
      score: typeof vr.score === "number" ? Math.round(vr.score) : null,
      mentionRate: typeof vr.mentionRate === "number" ? vr.mentionRate : null,
      perguntasSemMarca,
      shareOfVoice: (vr.shareOfVoice ?? []).slice(0, 4),
    };
    for (const q of perguntasSemMarca.slice(0, 2))
      fatos.push({
        texto: `a IA não cita ${input.business.name} quando perguntam "${q.question}"${q.quemAparece.length ? ` (cita ${q.quemAparece.slice(0, 2).join(", ")})` : ""}`,
        meta: "visibilidade_ia",
        fonte: "vera",
      });
    const own = visibilidade.shareOfVoice.find((x) => x.own);
    const leader = visibilidade.shareOfVoice.find((x) => !x.own);
    if (leader && (!own || leader.share > own.share))
      fatos.push({
        texto: `${leader.name} aparece em ${Math.round(leader.share * 100)}% das citações das IAs, você em ${Math.round((own?.share ?? 0) * 100)}%`,
        meta: "visibilidade_ia",
        fonte: "vera",
      });
  }

  // Concorrentes (Theo) + ponto fraco tirado das avaliações deles.
  const concorrentes = input.competitors.map((c) => ({
    id: c.id,
    name: c.name,
    forcas: c.strengths.slice(0, 3),
    formatos: c.topFormats.slice(0, 3),
    pontoFraco: competitorWeakness(c.id, input.signals),
    notas: corta(c.notes, 160),
    novidades: (c.recent ?? []).slice(0, 3).map((r) => ({ tipo: r.kind, texto: corta(r.text, 200), data: r.date ?? null, fonte: r.title, url: r.url })),
  }));
  for (const c of concorrentes.filter((c) => c.formatos.length).slice(0, 2))
    fatos.push({ texto: `${c.name} se destaca com ${c.formatos[0]}`, meta: "alcance", fonte: "concorrentes" });

  // Avaliações (Lia): elogios e reclamações recorrentes.
  const avaliacoes = reviewThemes(input.signals);
  for (const e of avaliacoes.elogios.slice(0, 2))
    fatos.push({ texto: `${plural(e.count, "avaliação elogia", "avaliações elogiam")} o ${e.tema}`, meta: "reputacao", fonte: "avaliacoes" });
  if (avaliacoes.reclamacoes[0])
    fatos.push({
      texto: `${plural(avaliacoes.reclamacoes[0].count, "avaliação reclama", "avaliações reclamam")} de ${avaliacoes.reclamacoes[0].tema}`,
      meta: "reputacao",
      fonte: "avaliacoes",
    });

  // Tendências ativas (Radar).
  // Pautas da semana (juiz do Radar) primeiro, depois as de maior nota.
  const tendencias = input.trends
    // QA2 N2: evento que já passou (pela data) não vai para a Nina como "acontecendo".
    .filter((t) => t.status === "ativa" && !trendExpired({ kind: t.kind ?? "", deadline: t.deadline, evidence: t.evidence ?? [] }, now))
    .sort((a, b) => Number(Boolean(b.pauta)) - Number(Boolean(a.pauta)) || b.score - a.score)
    .slice(0, 5)
    .map((t) => {
      const link = t.evidence?.find((e) => e.url);
      return {
        label: t.label,
        angle: corta(t.angle, 140),
        score: Math.round(t.score * 100) / 100,
        ...(t.momentum ? { momento: t.momentum.replace("_", " ") } : {}),
        ...(t.why ? { porque: corta(t.why, 160) } : {}),
        ...(t.pauta ? { pauta: true } : {}),
        ...(link?.url ? { fonte: { nome: link.source, url: link.url } } : {}),
      };
    });
  if (tendencias[0])
    fatos.push({
      texto: `"${tendencias[0].label}" está em alta agora${tendencias[0].porque ? ` (${tendencias[0].porque})` : ""}`,
      meta: "alcance",
      fonte: "tendencias",
    });

  // Benchmarks: nota e frequência vs concorrentes (0 = desconhecido, fica fora da média).
  const ownRatings = input.signals.filter((x) => !x.competitorId && (x.source === undefined || x.source === "google") && typeof x.rating === "number").map((x) => x.rating!);
  const nota = ownRatings.length ? round1(avg(ownRatings)!) : null;
  const rated = input.competitors.filter((c) => c.rating > 0);
  const notaMediaConcorrentes = rated.length ? round1(avg(rated.map((c) => c.rating))!) : null;
  const recentPosts = input.posts.filter((p) => {
    const at = p.publishedAt ?? p.scheduledFor;
    return ["agendado", "publicando", "publicado"].includes(p.status) && at > now - 28 * DAY && at <= now + 7 * DAY;
  }).length;
  const postsPorSemana = round1(recentPosts / 4);
  const freq = input.competitors.filter((c) => c.postsPerWeek > 0);
  const postsPorSemanaConcorrentes = freq.length ? round1(avg(freq.map((c) => c.postsPerWeek))!) : null;
  const benchmarks = { nota, notaMediaConcorrentes, postsPorSemana, postsPorSemanaConcorrentes };
  if (nota !== null && notaMediaConcorrentes !== null && nota !== notaMediaConcorrentes)
    fatos.push({
      texto: `sua nota é ${ratioLabel(nota)}, a média dos concorrentes é ${ratioLabel(notaMediaConcorrentes)}`,
      meta: "reputacao",
      fonte: "benchmarks",
    });
  if (postsPorSemanaConcorrentes !== null && postsPorSemana < postsPorSemanaConcorrentes)
    fatos.push({
      texto: `você posta ${ratioLabel(postsPorSemana)} vezes por semana, os concorrentes ${ratioLabel(postsPorSemanaConcorrentes)}`,
      meta: "frequencia",
      fonte: "benchmarks",
    });

  // Cliques reais nos links /r/.
  const clicks30d = input.links.reduce((a, l) => a + l.clicks30d, 0);
  const top = input.links
    .filter((l) => l.clicks30d > 0)
    .sort((a, b) => b.clicks30d - a.clicks30d)
    .slice(0, 3)
    .map((l) => ({ label: corta(l.label, 60), clicks: l.clicks30d }));
  if (top[0]) fatos.push({ texto: `"${top[0].label}" levou ${plural(top[0].clicks, "clique", "cliques")} no WhatsApp em 30 dias`, meta: "cliques_whatsapp", fonte: "links" });

  return { instagram, visibilidade, concorrentes, avaliacoes, tendencias, benchmarks, links: { clicks30d, top }, fatos };
}

function analiseLinhas(a: Analise): string[] {
  const posts = (ps: Analise["destaques"]) => ps.map((p) => `"${corta(p.texto, 40)}" (${p.tracos}): ${formatRatioText(p.razao)}`).join(" | ");
  const testar = a.poucoTestados.slice(0, 4).map((t) => `${t.nome} (${t.posts})`).join(", ");
  const out: string[] = [];
  if (a.basta) {
    out.push(`POST COMUM DA PÁGINA: ${Math.round(a.comum)} curtidas+comentários (o do meio entre ${plural(a.medidos, "post", "posts")}). Os que mais receberam, em vezes o post comum: ${posts(a.destaques)}`);
    if (a.ultimosDoRavi.length) out.push(`RESULTADO DOS ÚLTIMOS POSTS QUE VOCÊ FEZ: ${posts(a.ultimosDoRavi)}`);
    if (!a.achados.length) out.push("AINDA NÃO DÁ PARA SABER qual assunto, dia ou jeito rende mais aqui: nenhuma diferença clara entre os posts. Varie de propósito.");
  } else out.push(`AINDA NÃO DÁ PARA SABER o que rende nesta página (${plural(a.medidos, "post medido", "posts medidos")}, pouca coisa para comparar). Não afirme o que funciona; varie assunto e formato de propósito.`);
  if (testar) out.push(`ASSUNTOS POUCO TESTADOS (posts até agora): ${testar}`);
  return out;
}

/** Texto curto para prompt (≤ ~2.500 caracteres): fatos numerados primeiro, depois o resto. */
export function dossieToPrompt(d: Dossie, max = 2500): string {
  const lines: string[] = [];
  if (d.fatos.length) {
    lines.push("FATOS (cite pelo número; não invente outros números):");
    d.fatos.forEach((f, i) => lines.push(`[${i}] ${f.texto} (meta: ${f.meta})`));
  }
  if (d.instagram) {
    const ig = d.instagram;
    const a = ig.analise;
    const noReach = a ? a.formatos.every((f) => f.alcance === null) : ig.insightsOk === false;
    const fmt = a
      ? a.formatos
          .map((f) => `${FORMAT_LABEL[f.format]} ${plural(f.posts, "post", "posts")}, o do meio com ${Math.round(f.reacoes)} curtidas+comentários${f.alcance === null ? "" : ` e alcance ${Math.round(f.alcance)}`}`)
          .join("; ")
      : ig.formatos
      .map((f) => `${FORMAT_LABEL[f.format]} ${plural(f.count, "post", "posts")}, ${noReach ? `${f.avgInteractions} curtidas+comentários em média` : `alcance médio ${f.avgReach}`}`)
      .join("; ");
    lines.push(
      `INSTAGRAM: ${ig.followers} seguidores${ig.followersDelta !== null ? ` (${ig.followersDelta >= 0 ? "+" : ""}${ig.followersDelta})` : ""}. ${fmt}.${noReach ? " (alcance indisponível: token sem permissão de insights; não cite alcance)" : ""}`,
    );
    if (a) lines.push(...analiseLinhas(a));
    else if (ig.topPosts.length && !noReach)
      lines.push(`Top posts: ${ig.topPosts.map((p) => `${FORMAT_LABEL[p.format]} "${corta(p.caption, 50)}" (${p.reach})`).join(" | ")}`);
  }
  if (d.visibilidade?.perguntasSemMarca.length)
    lines.push(
      `IA NÃO CITA A MARCA EM: ${d.visibilidade.perguntasSemMarca.map((q) => `"${q.question}" (${INTENT_LABEL[q.intent] ?? q.intent})`).join("; ")}`,
    );
  if (d.concorrentes.length)
    lines.push(
      `CONCORRENTES: ${d.concorrentes.slice(0, 5)
        .map((c) => `${c.name}: forte em ${c.forcas.slice(0, 2).join(", ") || "—"}; formatos ${c.formatos.join(", ") || "—"}${c.pontoFraco ? `; fraco: ${c.pontoFraco}` : ""}`)
        .join(" | ")}`,
    );
  if (d.avaliacoes.elogios.length || d.avaliacoes.reclamacoes.length)
    lines.push(
      `AVALIAÇÕES: elogios ${d.avaliacoes.elogios.map((e) => `${e.tema} (${e.count})`).join(", ") || "—"}; reclamações ${d.avaliacoes.reclamacoes.map((e) => `${e.tema} (${e.count})`).join(", ") || "—"}`,
    );
  if (d.tendencias.length)
    lines.push(
      `TENDÊNCIAS: ${d.tendencias
        .slice(0, 4)
        .map((t) => `${t.label}${t.momento ? ` (${t.momento})` : ""}: ${t.angle}${t.porque ? ` [porquê: ${t.porque}]` : ""}`)
        .join(" | ")}`,
    );
  const novidades = d.concorrentes.flatMap((c) => (c.novidades ?? []).slice(0, 1).map((n) => `${c.name}${n.data ? ` em ${n.data}` : ""}: ${corta(n.texto, 120)} (${n.fonte})`));
  if (novidades.length) lines.push(`NOVIDADES DOS CONCORRENTES (30 dias, com fonte): ${novidades.slice(0, 3).join(" | ")}`);
  const b = d.benchmarks;
  lines.push(
    `BENCHMARK: nota ${b.nota ?? "—"} vs concorrentes ${b.notaMediaConcorrentes ?? "—"}; posts/semana ${b.postsPorSemana} vs ${b.postsPorSemanaConcorrentes ?? "—"}; cliques WhatsApp 30d ${d.links.clicks30d}`,
  );
  let out = "";
  for (const l of lines) {
    if (out.length + l.length + 1 > max) break;
    out += `${l}\n`;
  }
  return out.trimEnd();
}

/**
 * Fato escolhido pelo modelo (índice), com limite; fora da lista cai no primeiro da meta pedida ou no primeiro.
 * Com `post`, um fato sobre uma característica que o post não tem ("posts de brownie…" num post de bolo) não serve.
 */
export function pickFato(d: Pick<Dossie, "fatos">, index: number | undefined, prefer?: Fato["fonte"], post?: PostMedido): Fato | null {
  const serve = (f: Fato | undefined) => Boolean(f && !f.evitar && (!post || !f.sobre || combina(f.sobre, post)));
  if (typeof index === "number" && Number.isInteger(index) && serve(d.fatos[index])) return d.fatos[index];
  return (prefer && d.fatos.find((f) => f.fonte === prefer && serve(f))) || d.fatos.find(serve) || null;
}

// Referência interna a um ou mais fatos numerados: "[5]", "[0, 1]", "[2] e [3]".
const REF = String.raw`\[\d+(?:\s*,\s*\d+)*\]`;
const REFS = String.raw`${REF}(?:\s*(?:e|,)\s*${REF})*`;
// QA2 P-03: o "O dado [5] mostra que…" só some no começo da frase; no meio ("O Reel utiliza o fato [3] que
// aponta…") apagar deixava "O Reel utiliza aponta".
const LEAD_IN = new RegExp(
  String.raw`(^|[.!?;]\s+)(?:o |os )?(?:dados?|fatos?)\s*${REFS}\s*(?:mostra(?:m)?|indica(?:m)?|diz(?:em)?|aponta(?:m)?)?\s*(?:que\s*)?`,
  "gi",
);
// Índice usado como objeto: depois de "o dado"/"o fato", de preposição, ou antes de verbo ("[3] aponta").
const NOUN_REF = new RegExp(String.raw`\b((?:o |os )?(?:dados?|fatos?))\s*(${REFS})`, "gi");
const PREP_REF = new RegExp(String.raw`\b(em|no|na|nos|nas|de|do|da|dos|das|pelo|pela|pelos|pelas|com|segundo|conforme)\s+(${REFS})`, "gi");
const SUBJ_REF = new RegExp(String.raw`(${REFS})(?=\s+(?:aponta|mostra|indica|diz|revela|confirma)m?\b)`, "gi");
const BARE_REF = new RegExp(String.raw`\s*${REF}`, "g");
const QUOTED_REF = new RegExp(String.raw`["“”'‘’]\s*(${REFS})\s*["“”'‘’]`, "g");
const PREP_FALLBACK: Record<string, string> = {
  em: "nos dados da página",
  no: "nos dados da página",
  na: "nos dados da página",
  nos: "nos dados da página",
  nas: "nos dados da página",
  de: "dos dados da página",
  do: "dos dados da página",
  da: "dos dados da página",
  dos: "dos dados da página",
  das: "dos dados da página",
  pelo: "pelos dados da página",
  pela: "pelos dados da página",
  pelos: "pelos dados da página",
  pelas: "pelos dados da página",
};

/**
 * O índice do fato é interno: "O dado [5] mostra que…" e "a IA não nos cita [0, 1]" não vão para o dono.
 * Onde o índice faz parte da frase ("citada em [0] e [1]"), entra o texto do fato (com `fatos`) ou
 * "nos dados da página", nunca um buraco ("citada em e").
 */
export function stripFactRefs(text: string, fatos: Array<Pick<Fato, "texto">> = []): string {
  const quoted = (refs: string): string | null => {
    const texts = [...refs.matchAll(/\d+/g)].map((m) => fatos[Number(m[0])]?.texto).filter((t): t is string => Boolean(t));
    return texts.length ? texts.map((t) => `“${t}”`).join(" e ") : null;
  };
  return text
    // Citação só do índice ("como aponta “[3]”"): as aspas saem junto com ele (QA L04).
    .replace(QUOTED_REF, "$1")
    .replace(LEAD_IN, "$1\u0001")
    .replace(/\u0001\s*(.?)/gu, (_m, c: string) => c.toUpperCase())
    .replace(NOUN_REF, (_m, noun: string, refs: string) => {
      const q = quoted(refs);
      return q ? `${noun} ${q}` : `${noun.replace(/fatos?/i, (f) => (f.endsWith("s") ? "dados" : "dado"))} da página`;
    })
    .replace(PREP_REF, (_m, prep: string, refs: string) => {
      const q = quoted(refs);
      return q ? `${prep} ${q}` : PREP_FALLBACK[prep.toLowerCase()] ?? `${prep} os dados da página`;
    })
    .replace(SUBJ_REF, (refs: string) => quoted(refs) ?? "o dado da página")
    .replace(BARE_REF, "")
    .replace(/,?\s*(?:como|conforme)\s+(?:aponta|mostra|indica|diz)(?:m)?(?:\s+(?:o|os)\s+(?:dados?|fatos?))?\s*(?=[.!?;,]|$)/gi, "")
    .replace(/\s+([.!?;,])/g, "$1")
    .replace(/^\s*,\s*(?:então\s*)?/i, "")
    .replace(/^./, (c) => c.toUpperCase());
}
