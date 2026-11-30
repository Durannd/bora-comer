// @vitest-environment edge-runtime
// F2a · medição da Nina com o MODELO REAL (Gemini) no convex-test, com o seed da demo:
// L04 (promessa não cadastrada no post novo), L01 (tema pedido) e L03 (horário com a casa fechada).
// Não roda no `npm test`. Uso:
//   GEMINI_API_KEY=… EVAL_REAL=1 EVAL_REAL_AGENTS=1 npx vitest run tests/eval/f2a-nina.eval.test.ts
import { afterAll, describe, it, vi } from "vitest";
import { internal } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { profileTextOf } from "../../convex/lib/instagram";
import { inventedPromises } from "../../convex/lib/guards";
import { bootWorld, EVAL_REAL, usage } from "./harness";

const run = EVAL_REAL ? describe : describe.skip;
const lines: string[] = [];
const WEEK = ["dom", "seg", "ter", "qua", "qui", "sex", "sáb"];
const brWhen = (ms: number) => {
  const d = new Date(ms - 3 * 3600000);
  return `${WEEK[d.getUTCDay()]} ${String(d.getUTCHours()).padStart(2, "0")}:${String(d.getUTCMinutes()).padStart(2, "0")}`;
};

run("F2a: Nina com o modelo real", () => {
  afterAll(() => {
    const report = [`# F2a Nina · ${new Date().toISOString()} · Gemini agentes ${usage.agents}`, ...lines].join("\n");
    console.log(report);
  });

  it("5 posts novos (L04/L03) e o pão de queijo (L01)", { timeout: 600000 }, async () => {
    const w = await bootWorld("f2a-nina");
    const briefs: Array<string | undefined> = [undefined, undefined, "smash duplo", "peça direto pelo WhatsApp", "batata rústica", "quero um post do pão de queijo"];
    let chips = 0;
    for (const brief of briefs) {
      let postId: Id<"posts"> | null = null;
      let error = "";
      try {
        postId = await w.t.action(internal.nina.generate, { businessId: w.ids.business, ...(brief ? { brief } : {}) });
      } catch (e) {
        error = String((e as { data?: unknown }).data ?? (e as Error).message);
      }
      if (!postId) {
        lines.push(`- brief=${brief ?? "(nenhum)"} → ERRO/aviso: ${error.slice(0, 200)}`);
        continue;
      }
      const { post, profile } = await w.t.run(async (ctx) => {
        const post = (await ctx.db.get(postId!))!;
        const business = (await ctx.db.get(w.ids.business))!;
        const knowledge = await ctx.db
          .query("knowledge")
          .withIndex("by_business", (q) => q.eq("businessId", w.ids.business))
          .collect();
        return { post, profile: profileTextOf(business, knowledge) };
      });
      // O mesmo texto e a mesma trava do chip "Confira: promessa não cadastrada" (guard-chips.tsx).
      const found = inventedPromises([post.caption, post.hook, post.cta.text].join(" "), profile);
      if (found.length) chips++;
      lines.push(
        `- brief=${brief ?? "(nenhum)"} → "${post.title}" · ${post.format} · ${brWhen(post.scheduledFor)} · chip=${found.join(",") || "ok"} · bloqueio=${post.publishBlock ? "sim" : "não"}`,
      );
      lines.push(`  legenda: ${post.caption.replace(/\s+/g, " ").slice(0, 220)}`);
      lines.push(`  porquê: ${post.rationale.replace(/\s+/g, " ").slice(0, 200)}`);
      vi.clearAllTimers();
    }
    lines.push(`Posts com promessa não cadastrada: ${chips}`);
  });
});
