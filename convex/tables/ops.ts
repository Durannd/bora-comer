// Tabelas do agente A: ordem de serviço operacional (OS) com reavaliação automática.
import { defineTable } from "convex/server";
import { v } from "convex/values";

export const workOrderOwnerValidator = v.union(
  v.literal("cozinha"),
  v.literal("entrega"),
  v.literal("atendimento"),
  v.literal("dono"),
  v.literal("operacao"),
  v.literal("logistica"),
  v.literal("equipe"),
);
export const workOrderShiftValidator = v.union(v.literal("almoco"), v.literal("jantar"), v.literal("manha"), v.literal("tarde"), v.literal("todos"));
export const workOrderStatusValidator = v.union(
  v.literal("aberta"),
  v.literal("em_andamento"),
  v.literal("feita"),
  v.literal("verificada"),
);
export const verdictValidator = v.union(v.literal("melhorou"), v.literal("igual"), v.literal("piorou"), v.literal("poucos_dados"));

const windowValidator = { from: v.number(), to: v.number(), reviews: v.number(), mentions: v.number(), complaints: v.number() };

export const opsTables = {
  workOrders: defineTable({
    businessId: v.id("businesses"),
    number: v.number(), // sequencial por negócio (#12)
    actionId: v.optional(v.id("actions")), // ação de origem (pode sumir; a OS não depende dela)
    title: v.string(),
    detail: v.string(),
    steps: v.array(v.object({ text: v.string(), done: v.boolean() })),
    owner: workOrderOwnerValidator,
    shift: workOrderShiftValidator,
    dueAt: v.number(),
    theme: v.string(), // THEME_LIST da Lia
    // SNAPSHOT (os insights são apagados a cada ciclo): só trecho curto, fonte e nota — nunca o autor.
    evidence: v.array(v.object({ signalId: v.id("signals"), source: v.string(), rating: v.optional(v.number()), excerpt: v.string() })),
    why: v.string(),
    status: workOrderStatusValidator,
    history: v.array(v.object({ status: v.string(), at: v.number(), by: v.optional(v.id("users")), note: v.optional(v.string()) })),
    doneAt: v.optional(v.number()),
    reevaluateDays: v.number(), // 7 | 14 | 30
    reevaluateJobId: v.optional(v.id("_scheduled_functions")),
    baseline: v.object({ ...windowValidator, includesExamples: v.optional(v.boolean()) }),
    result: v.optional(
      v.object({
        ...windowValidator,
        verdict: verdictValidator,
        summary: v.string(),
        includesExamples: v.boolean(),
        at: v.number(),
      }),
    ),
    retries: v.number(), // reagendamentos por poucos dados (máx. 1)
    example: v.optional(v.boolean()), // OS de exemplo da demo (seed): resultado fixo, rotulado "exemplo"
    createdBy: v.optional(v.id("users")), // opcional: a OS de exemplo nasce no seed, sem usuário
    createdAt: v.number(),
  })
    .index("by_business", ["businessId", "createdAt"])
    .index("by_business_status", ["businessId", "status", "dueAt"])
    .index("by_business_number", ["businessId", "number"])
    .index("by_business_action", ["businessId", "actionId"]),
};
