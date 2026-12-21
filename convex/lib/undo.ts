// "Desfaz": volta a última ação confirmada na conversa, só quando é seguro (nada que já saiu no Instagram
// ou gastou geração). Não confia em texto: acha a ação no registro da própria conversa, confere o estado
// atual no banco e exige a mesma capacidade da ação original.
import { ConvexError } from "convex/values";
import type { GenericDatabaseReader } from "convex/server";
import type { DataModel, Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { archiveKnowledge } from "../knowledge";
import { ensurePromiseBlock, reschedulePost } from "../posts";
import { parseArgs, short } from "./copilot";
import { formatWhenBr, MIN_LEAD_MS } from "./schedule";
import { visibleToViewer } from "./tenancy";
import { isStoreMode, isStorefrontMotion, isStorefrontTemplate, storeModeOf, storeThemeOf, type StoreMode, type StorefrontMotion, type StorefrontTemplate } from "./storefront";

type Db = GenericDatabaseReader<DataModel>;
type Where = { businessId: Id<"businesses">; userId: Id<"users">; threadId: Id<"chatThreads"> };
export type UndoTarget = { mensagem_id: Id<"chatMessages">; indice: number; tool: string; args: Record<string, unknown> };
type Plan = { label: string; run: (ctx: MutationCtx) => Promise<string> };

/** Só o que aconteceu nesta conversa nas últimas 24 h. */
const UNDO_WINDOW_MS = 24 * 3600000;
/** Resposta de avaliação: o mesmo prazo do Desfazer da tela de Avaliações. */
const REPLY_WINDOW_MS = 10 * 60000;

/**
 * A ação a desfazer: a última confirmada (lote: do último item para o primeiro), pulando as já desfeitas.
 * Com `pick` (cartão já mostrado), exatamente aquela.
 */
export async function findUndoTarget(db: Db, w: Where, pick?: { mensagem_id: string; indice: number }, now = Date.now()): Promise<UndoTarget | null> {
  const rows = await db
    .query("chatMessages")
    .withIndex("by_thread", (q) => q.eq("threadId", w.threadId))
    .order("desc")
    .take(60);
  const done = rows
    .filter((m) => now - m.createdAt < UNDO_WINDOW_MS)
    .flatMap((m) =>
      (m.toolCalls ?? [])
        // "escolhendo o horário": o cartão de aprovar só abriu a pergunta, nada foi feito.
        .map((c, indice) => ({ mensagem_id: m._id, indice, tool: c.name, args: parseArgs(c.args), ok: c.status === "confirmada" && c.resultSummary !== "escolhendo o horário" }))
        .reverse(),
    )
    .filter((c) => c.ok);
  const undone = new Set(done.filter((c) => c.tool === "desfazer").map((c) => `${c.args.mensagem_id}:${c.args.indice}`));
  const open = done.filter((c) => c.tool !== "desfazer" && !undone.has(`${c.mensagem_id}:${c.indice}`));
  const hit = pick ? open.find((c) => c.mensagem_id === pick.mensagem_id && c.indice === pick.indice) : open[0];
  return hit ? { mensagem_id: hit.mensagem_id, indice: hit.indice, tool: hit.tool, args: hit.args } : null;
}

/** Nome do fato em texto de dono no desfazer do horário e dos fatos operacionais (endereço, telefone, política). */
const UNDO_FACT_NOUN: Record<string, string> = {
  mudar_horario: "o horário",
  salvar_endereco: "o endereço",
  salvar_telefone: "o telefone",
  salvar_politica: "a política",
};

const OWN_WAY: Record<string, string> = {
  editar_post: "para voltar uma mudança no post, me diga como você quer que fique",
  mudar_estilo: "para voltar o estilo, me diga qual estilo você quer",
  publicar_agora: "esse post já foi para o Instagram; para tirar do ar, apague no app do Instagram",
  criar_rascunho_post: "a Nina já fez o post; se não quiser, é só me pedir para cancelar ele",
  criar_story: "o story só sai com o seu OK; se não quiser, é só me pedir para cancelar ele",
  mudar_story: "para voltar uma mudança no story, me diga como você quer que fique",
  aprovar_story: "para o story não sair, me peça para cancelar ele",
  cancelar_story: "o story foi cancelado; me peça de novo que eu faço outro",
  criar_oferta: "para tirar a oferta, me diga que ela acabou; o post você cancela à parte",
};

/** Confere se dá para desfazer agora e monta o rótulo + a execução. Toda recusa sai antes de escrever. */
export async function undoPlan(db: Db, w: Where, t: UndoTarget, now = Date.now()): Promise<Plan | { erro: string }> {
  const a = t.args;
  const changed = { erro: "isso já mudou depois, então não dá para voltar sozinho; me diga como você quer que fique" };
  const postOf = async () => {
    const id = db.normalizeId("posts", String(a.post_id ?? ""));
    const p = id ? await db.get(id) : null;
    return p && p.businessId === w.businessId && visibleToViewer(p.createdByUserId, w.userId) ? p : null;
  };
  switch (t.tool) {
    case "aprovar_post": {
      const p = await postOf();
      if (!p) return changed;
      if (p.status === "publicado" || p.status === "publicando" || (p.status === "agendado" && p.scheduledFor < now + 60000))
        return { erro: "esse post já saiu ou está saindo agora; para tirar do ar, apague no app do Instagram" };
      if (p.status === "aprovado")
        return {
          label: `Desfazer a aprovação de “${short(p.title, 90)}”: ele volta a esperar o seu OK`,
          run: async (ctx) => {
            await ctx.db.patch(p._id, { status: "aprovacao", ownerChoice: undefined });
            return `“${short(p.title, 80)}” voltou a esperar o seu OK`;
          },
        };
      if (p.status !== "agendado") return changed;
      return {
        label: `Desfazer a aprovação de “${short(p.title, 90)}”: ele sai da agenda (${formatWhenBr(p.scheduledFor)}) e volta a esperar o seu OK`,
        run: async (ctx) => {
          await ctx.db.patch(p._id, { status: "aprovacao", ownerChoice: undefined, publishBlock: undefined });
          return `“${short(p.title, 80)}” saiu da agenda e voltou a esperar o seu OK`;
        },
      };
    }
    case "rejeitar_post": {
      const p = await postOf();
      if (p?.status !== "rejeitado") return changed;
      return {
        label: `Trazer de volta o post “${short(p.title, 90)}” para a fila, esperando o seu OK`,
        run: async (ctx) => {
          await ctx.db.patch(p._id, { status: "aprovacao" });
          return `“${short(p.title, 80)}” voltou para a fila, esperando o seu OK`;
        },
      };
    }
    case "reagendar_post": {
      const p = await postOf();
      const before = Number(a.antes);
      if (p?.status !== "agendado" || p.scheduledFor !== a.quando || !before) return changed;
      if (before < now + MIN_LEAD_MS) return { erro: "o horário de antes já passou; me diga um horário novo" };
      return {
        label: `Voltar “${short(p.title, 90)}” para o horário de antes: ${formatWhenBr(before)}`,
        run: async (ctx) => {
          await reschedulePost(ctx, p, before, { threadId: w.threadId });
          return `“${short(p.title, 80)}” voltou para ${formatWhenBr(before)}`;
        },
      };
    }
    case "editar_legenda": {
      const p = await postOf();
      if (!p || typeof a.antes !== "string" || p.caption !== a.legenda || !/^(rascunho|aprovacao|agendado)$/.test(p.status)) return changed;
      const before = a.antes;
      return {
        label: `Voltar a legenda de antes em “${short(p.title, 90)}”: “${short(before, 160)}”`,
        run: async (ctx) => {
          // O OK era da legenda que está saindo: agendado volta a esperar.
          const reopen = p.status === "agendado" ? { status: "aprovacao" as const, ownerChoice: undefined, publishBlock: undefined } : {};
          await ctx.db.patch(p._id, { caption: before, editedAt: Date.now(), ...reopen });
          const fresh = (await ctx.db.get(p._id))!;
          if (fresh.status === "aprovacao") await ensurePromiseBlock(ctx, fresh);
          return `a legenda de “${short(p.title, 80)}” voltou como estava${p.status === "agendado" ? "; como o post mudou, preciso do seu OK de novo para ele sair" : ""}`;
        },
      };
    }
    case "aprovar_resposta": {
      const id = db.normalizeId("signals", String(a.avaliacao_id ?? ""));
      const s = id ? await db.get(id) : null;
      if (!s || s.businessId !== w.businessId || s.replyStatus !== "aprovada" || s.replyDraft !== a.texto) return changed;
      if (s.repliedAt || s.replySendingAt) return { erro: "essa resposta já foi publicada; para tirar, apague lá onde ela apareceu" };
      if (now - (s.approvedAt ?? 0) > REPLY_WINDOW_MS) return { erro: "passou o prazo de 10 minutos para desfazer a resposta; mude o texto na tela Avaliações" };
      return {
        label: `Desfazer a aprovação da resposta a “${short(s.text, 90)}”`,
        run: async (ctx) => {
          const prev = s.prevReply?.status;
          await ctx.db.patch(s._id, {
            replyDraft: s.prevReply?.draft,
            replyStatus: prev === "rascunho" || prev === "aprovada" ? prev : undefined,
            approvedAt: undefined,
            approvedBy: undefined,
            approvalBatchId: undefined,
            prevReply: undefined,
          });
          return "a resposta voltou a esperar o seu OK";
        },
      };
    }
    case "marcar_acao_feita": {
      const id = db.normalizeId("actions", String(a.acao_id ?? ""));
      const act = id ? await db.get(id) : null;
      if (!act || act.businessId !== w.businessId || act.status !== "feita") return changed;
      return {
        label: `Reabrir a tarefa “${short(act.title, 100)}”`,
        run: async (ctx) => {
          await ctx.db.patch(act._id, { status: "aberta", completedAt: undefined });
          return `a tarefa “${short(act.title, 80)}” está aberta de novo`;
        },
      };
    }
    case "registrar_no_diario": {
      const row = (
        await db
          .query("diaryEntries")
          .withIndex("by_business_day", (q) => q.eq("businessId", w.businessId))
          .order("desc")
          .take(60)
      ).find((e) => e.userId === w.userId && e.text === a.texto);
      if (!row) return changed;
      return {
        label: `Apagar a anotação do diário: “${short(row.text, 120)}”`,
        run: async (ctx) => {
          await ctx.db.delete(row._id);
          return "apaguei a anotação do diário";
        },
      };
    }
    case "dispensar_tendencia": {
      const id = db.normalizeId("trends", String(a.tendencia_id ?? ""));
      const tr = id ? await db.get(id) : null;
      if (!tr || tr.businessId !== w.businessId || tr.status !== "descartada") return changed;
      return {
        label: `Trazer de volta ao radar: “${short(tr.label, 90)}”`,
        run: async (ctx) => {
          await ctx.db.patch(tr._id, { status: "ativa", dismissedByUser: undefined });
          return `“${short(tr.label, 80)}” voltou ao radar`;
        },
      };
    }
    case "configurar_loja": {
      const business = await db.get(w.businessId);
      if (!business) return changed;
      const currentMode = storeModeOf(business);
      const currentTheme = storeThemeOf(business);
      const mode = typeof a.modo === "string" ? a.modo : undefined;
      const template = typeof a.template === "string" ? a.template : undefined;
      const motion = typeof a.movimento === "string" ? a.movimento : undefined;
      if (!mode && !template && !motion) return changed;
      if (mode && (!isStoreMode(mode) || currentMode !== mode)) return changed;
      if (template && (!isStorefrontTemplate(template) || currentTheme.template !== template)) return changed;
      if (motion && (!isStorefrontMotion(motion) || currentTheme.motion !== motion)) return changed;
      const beforeMode = typeof a.antes_modo === "string" ? a.antes_modo : undefined;
      const beforeTemplate = typeof a.antes_template === "string" ? a.antes_template : undefined;
      const beforeMotion = typeof a.antes_movimento === "string" ? a.antes_movimento : undefined;
      if (mode && !isStoreMode(beforeMode)) return changed;
      if (template && !isStorefrontTemplate(beforeTemplate)) return changed;
      if (motion && !isStorefrontMotion(beforeMotion)) return changed;
      return {
        label: "Voltar a configuração anterior da página da loja",
        run: async (ctx) => {
          const patch: { storeMode?: StoreMode; storeTheme?: { template: StorefrontTemplate; motion: StorefrontMotion } } = {};
          if (mode) patch.storeMode = beforeMode as StoreMode;
          if (template || motion) {
            patch.storeTheme = {
              template: template ? (beforeTemplate as StorefrontTemplate) : currentTheme.template,
              motion: motion ? (beforeMotion as StorefrontMotion) : currentTheme.motion,
            };
          }
          await ctx.db.patch(w.businessId, patch);
          return "a configuração da página da loja voltou como estava";
        },
      };
    }
    case "adicionar_conhecimento":
    case "mudar_horario":
    case "salvar_endereco":
    case "salvar_telefone":
    case "salvar_politica":
    case "tirar_da_base": {
      const base = await db
        .query("knowledge")
        .withIndex("by_business", (q) => q.eq("businessId", w.businessId))
        .collect();
      if (t.tool === "tirar_da_base") {
        if (base.length >= 40 || base.some((k) => k.text === a.texto)) return changed;
        const old = (
          await db
            .query("knowledgeArchive")
            .withIndex("by_business", (q) => q.eq("businessId", w.businessId))
            .order("desc")
            .take(60)
        ).find((k) => k.text === a.texto);
        if (!old) return changed;
        return {
          label: `Pôr de volta na base: “${short(old.text, 160)}”`,
          run: async (ctx) => {
            await ctx.db.insert("knowledge", { businessId: w.businessId, kind: old.kind, text: old.text, ...(old.audience ? { audience: old.audience } : {}), createdAt: old.createdAt });
            await ctx.db.delete(old._id);
            return `“${short(old.text, 120)}” vale de novo`;
          },
        };
      }
      const text = typeof a.fato === "string" ? a.fato : a.texto;
      const row: Doc<"knowledge"> | undefined = base.find((k) => k.text === text);
      if (!row) return changed;
      const before = typeof a.antes === "string" ? a.antes : undefined;
      const what = UNDO_FACT_NOUN[t.tool] ?? "o fato";
      return {
        label: before ? `Voltar ${what} de antes: “${short(before, 200)}”` : `Tirar da base: “${short(row.text, 160)}”`,
        run: async (ctx) => {
          await archiveKnowledge(ctx, row, "Desfeito pelo dono no Assistente");
          if (before) {
            // O anterior voltou do arquivo com audiência e data originais (o arquivo é a cópia fiel);
            // sem cópia no arquivo, reinserção simples do texto guardado no cartão.
            const archived = (
              await ctx.db
                .query("knowledgeArchive")
                .withIndex("by_business", (q) => q.eq("businessId", w.businessId))
                .order("desc")
                .take(60)
            ).find((k) => k.text === before && k.kind === "fato");
            if (archived) {
              await ctx.db.insert("knowledge", { businessId: w.businessId, kind: "fato", text: archived.text, ...(archived.audience ? { audience: archived.audience } : {}), createdAt: archived.createdAt });
              await ctx.db.delete(archived._id);
            } else {
              await ctx.db.insert("knowledge", { businessId: w.businessId, kind: "fato", text: before, createdAt: Date.now() });
            }
          }
          const post = a.avisar === true ? "; se o post de aviso já ficou pronto, me peça para cancelar ele" : "";
          return `${before ? `${what} voltou como estava` : `tirei “${short(row.text, 100)}”`}${post}`;
        },
      };
    }
    default:
      return { erro: OWN_WAY[t.tool] ?? "a última coisa que eu fiz não dá para desfazer por aqui" };
  }
}

/** Executa (revalidado pelo describeWrite no clique): o alvo é o do cartão, nunca "o mais recente de agora". */
export async function runUndo(ctx: MutationCtx, w: Where, args: Record<string, unknown>): Promise<string> {
  const target = await findUndoTarget(ctx.db, w, { mensagem_id: String(args.mensagem_id), indice: Number(args.indice) });
  if (!target) throw new ConvexError("isso já foi desfeito");
  const plan = await undoPlan(ctx.db, w, target);
  if ("erro" in plan) throw new ConvexError(plan.erro);
  return plan.run(ctx);
}
