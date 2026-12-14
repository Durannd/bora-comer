// Funil de aquisição/ativação: registro server-side de marcos e resumo agregado — tudo INTERNO.
// Nenhuma função pública: o cliente nunca escreve no funil direto (seria métrica inflada na certa).
// Quem grava é o próprio backend no fluxo real (tenancy.createBusiness/joinDemo) ou o sync derivado
// (syncAllMilestones, cron) a partir das tabelas-fonte. As props que chegam do cliente passam antes
// pela sanitização de convex/lib/funnel, que reduz tudo a tokens de máquina sem PII.
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { internalMutation, internalQuery, type MutationCtx, type QueryCtx } from "./_generated/server";
import { brDay } from "./lib/clicks";
import { cronsDisabled } from "./lib/crons";
import { MILESTONE_NAMES, type AcquisitionProps, type FunnelEventName } from "./lib/funnel";

const RETENTION_MS = 90 * 86400000;

export type FunnelEventInput = {
  name: FunnelEventName;
  businessId?: Id<"businesses">;
  props?: AcquisitionProps;
  at?: number;
};

/**
 * Grava um evento do funil. Helper compartilhado (mesmo padrão de links.ensureLinkForPost):
 * chamado dentro das mutations dos fluxos reais — mutations não podem chamar mutations.
 * `props` já deve vir sanitizado (sanitizeAcquisition/cleanBusinessType); aqui nada se acrescenta.
 */
export async function insertFunnelEvent(ctx: MutationCtx, input: FunnelEventInput): Promise<void> {
  const at = input.at ?? Date.now();
  await ctx.db.insert("funnelEvents", {
    name: input.name,
    businessId: input.businessId,
    at,
    day: brDay(at),
    props: input.props,
  });
}

/** Já existe este marco para o negócio? (um de cada nome por negócio — idempotência do sync) */
async function hasMilestone(ctx: QueryCtx, businessId: Id<"businesses">, name: FunnelEventName): Promise<boolean> {
  const existing = await ctx.db
    .query("funnelEvents")
    .withIndex("by_business_name", (q) => q.eq("businessId", businessId).eq("name", name))
    .first();
  return existing !== null;
}

type Milestone = { name: FunnelEventName; at: number };

/**
 * Marcos de ativação derivados das tabelas-fonte (a verdade já está gravada lá):
 * - first_source_sync: primeira coleta com status "ok" (ingestRuns, cron ou clique do dono);
 * - first_media_ready: primeira mídia com status "pronto". Usa createdAt (upload) como aproximação —
 *   a análise termina minutos depois e o momento exato não é gravado na mídia; para o funil a ordem
 *   de grandeza é o que importa. Documentado em docs e no resumo.
 * - first_plan_created: primeira ação do plano (Maya) — o plano vive na tabela actions.
 *
 * Escolha deliberada: derivar em vez de instrumentar ingest/media/maya no ponto de escrita. Esses
 * arquivos estão em edição paralela por outros agentes neste lote e a derivação é idempotente e
 * exata o suficiente — o custo é a latência do cron (até 1 h) para o marco persistir.
 */
export async function deriveMilestones(ctx: QueryCtx, businessId: Id<"businesses">, needed?: ReadonlySet<FunnelEventName>): Promise<Milestone[]> {
  const out: Milestone[] = [];
  const wants = (name: FunnelEventName) => !needed || needed.has(name);

  if (wants("first_source_sync")) {
    const firstSync = await ctx.db
      .query("ingestRuns")
      .withIndex("by_business_status", (q) => q.eq("businessId", businessId).eq("status", "ok"))
      .order("asc")
      .first();
    if (firstSync) out.push({ name: "first_source_sync", at: firstSync.finishedAt ?? firstSync.startedAt });
  }

  if (wants("first_media_ready")) {
    const firstMedia = await ctx.db
      .query("media")
      .withIndex("by_business_status", (q) => q.eq("businessId", businessId).eq("status", "pronto"))
      .order("asc")
      .first();
    if (firstMedia) out.push({ name: "first_media_ready", at: firstMedia.createdAt });
  }

  if (wants("first_plan_created")) {
    const firstAction = await ctx.db
      .query("actions")
      .withIndex("by_business_created", (q) => q.eq("businessId", businessId))
      .order("asc")
      .first();
    if (firstAction) out.push({ name: "first_plan_created", at: firstAction.createdAt });
  }

  return out;
}

/**
 * Persiste os marcos derivados de TODOS os negócios reais (cron de hora em hora). Idempotente:
 * um marco já gravado nunca duplica. A demo fica de fora — ela nasce com dados de exemplo e os
 * marcos disparariam no seed, o que não mede ativação de ninguém.
 */
export const syncAllMilestones = internalMutation({
  args: {},
  handler: async (ctx) => {
    if (cronsDisabled()) return { inserted: 0 };
    let inserted = 0;
    for (const b of await ctx.db.query("businesses").collect()) {
      if (b.isDemo) continue;
      const missing: FunnelEventName[] = [];
      for (const name of MILESTONE_NAMES) if (!(await hasMilestone(ctx, b._id, name))) missing.push(name);
      if (!missing.length) continue;
      const needed = new Set(missing);
      for (const m of await deriveMilestones(ctx, b._id, needed)) {
        if (!needed.has(m.name) || (await hasMilestone(ctx, b._id, m.name))) continue;
        await insertFunnelEvent(ctx, { name: m.name, businessId: b._id, at: m.at });
        inserted += 1;
      }
    }
    return { inserted };
  },
});

/** Linha do tempo de um negócio (uso interno/ops: `npx convex run funnel:businessMilestones`). */
export const businessMilestones = internalQuery({
  args: { businessId: v.id("businesses") },
  handler: async (ctx, { businessId }) => {
    const rows = await ctx.db
      .query("funnelEvents")
      .withIndex("by_business_at", (q) => q.eq("businessId", businessId))
      .collect();
    return rows
      .sort((a, b) => a.at - b.at)
      .map((e) => ({ name: e.name, at: e.at, day: e.day, props: e.props ?? {} }));
  },
});

const median = (xs: number[]): number | null => {
  if (!xs.length) return null;
  const sorted = [...xs].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
};

/**
 * Resumo agregado e privacy-safe do funil (uso interno/ops; nada de linhas individuais):
 * totais e série por dia, origem das contas novas (utm/referrer, já sanitizados) e conversão
 * negócio criado → marco de ativação com mediana de horas. Não devolve visitor nem ids de usuário —
 * e não existem IPs/user-agents na tabela para vazar.
 */
export const summary = internalQuery({
  args: { days: v.optional(v.number()) },
  handler: async (ctx, { days }) => {
    const n = Math.min(90, Math.max(1, Math.round(days ?? 30)));
    const now = Date.now();
    const since = now - n * 86400000;

    const byName = new Map<FunnelEventName, Array<{ at: number; day: string; businessId?: Id<"businesses">; props?: AcquisitionProps }>>();
    for (const name of ["demo_enter", "business_created", ...MILESTONE_NAMES, "checkout_started", "sale_closed"] as FunnelEventName[]) {
      const rows = await ctx.db
        .query("funnelEvents")
        .withIndex("by_name_at", (q) => q.eq("name", name).gte("at", since))
        .take(5000);
      byName.set(name, rows);
    }

    const totals: Record<string, number> = {};
    for (const [name, rows] of byName) totals[name] = rows.length;

    // Série diária: um objeto por dia, contagem por evento (dias zerados inclusos para o gráfico não mentir).
    const series: Array<{ day: string } & Record<string, number | string>> = [];
    for (let i = n - 1; i >= 0; i--) {
      const day = brDay(now - i * 86400000);
      const row: { day: string } & Record<string, number | string> = { day };
      for (const [name, rows] of byName) row[name] = rows.filter((e) => e.day === day).length;
      series.push(row);
    }

    // Aquisição das contas novas: top tokens, com "(direto)" para quem chegou sem campanha nem referrer.
    const created = byName.get("business_created") ?? [];
    const bucket = (pick: (p: AcquisitionProps) => string | undefined) => {
      const counts = new Map<string, number>();
      for (const e of created) {
        const key = pick(e.props ?? {}) ?? "(direto)";
        counts.set(key, (counts.get(key) ?? 0) + 1);
      }
      return [...counts.entries()]
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([key, count]) => ({ key, count }));
    };
    const acquisition = {
      bySource: bucket((p) => p.utm_source),
      byMedium: bucket((p) => p.utm_medium),
      byCampaign: bucket((p) => p.utm_campaign),
      byReferrer: bucket((p) => p.referrerDomain),
    };

    // Conversão por coorte: para cada negócio criado na janela, quais marcos ele alcançou e em quanto tempo.
    // Marcos sem registro na janela mas gravados antes do corte também contam (by_business_name não tem janela).
    const conversion: Record<string, { count: number; pct: number; medianHours: number | null }> = {};
    const base = created.filter((e) => e.businessId);
    for (const name of MILESTONE_NAMES) {
      let count = 0;
      const hours: number[] = [];
      for (const e of base) {
        const hit = await ctx.db
          .query("funnelEvents")
          .withIndex("by_business_name", (q) => q.eq("businessId", e.businessId!).eq("name", name))
          .first();
        if (!hit) continue;
        count += 1;
        const diff = hit.at - e.at;
        // Seeding antigo ou relógio estranho podem dar diferença negativa; fora da mediana, mas conta como alcançado.
        if (diff >= 0) hours.push(diff / 3600000);
      }
      conversion[name] = {
        count,
        pct: base.length ? Math.round((count / base.length) * 1000) / 10 : 0,
        medianHours: median(hours),
      };
    }

    return {
      windowDays: n,
      since,
      generatedAt: now,
      totals,
      series,
      businessesCreated: base.length,
      acquisition,
      conversion,
      commerce: {
        checkouts: totals.checkout_started ?? 0,
        sales: totals.sale_closed ?? 0,
        checkoutToSalePct: totals.checkout_started ? Math.round(((totals.sale_closed ?? 0) / totals.checkout_started) * 1000) / 10 : 0,
      },
      // O marco de mídia usa o momento do upload como aproximação (ver deriveMilestones).
      notes: ["first_media_ready usa createdAt do upload; a análise termina minutos depois."],
    };
  },
});

/** Retenção (LGPD), mesmo padrão dos cliques: eventos com mais de 90 dias saem; os agregados ficam no resumo. */
export const purgeOld = internalMutation({
  args: {},
  handler: async (ctx) => {
    const cutoff = Date.now() - RETENTION_MS;
    // Varredura pelos mais antigos (creationTime acompanha `at` na prática): cobre qualquer nome de evento,
    // inclusive os que ainda não existirem quando este comentário for lido.
    const old = await ctx.db.query("funnelEvents").order("asc").take(1000);
    let deleted = 0;
    for (const row of old) {
      // Marcos podem ser gravados com `at` retroativo (sync derivado): sem break — o que importa é o `at`.
      if (row.at >= cutoff) continue;
      await ctx.db.delete(row._id);
      deleted += 1;
    }
    return { deleted };
  },
});
