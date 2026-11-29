// Copiloto "faz tudo pelo WhatsApp": memória da conversa única, autonomia por tipo, lote de ações,
// retentativa dos pedidos, horário do resumo e anti-replay do webhook (lógica pura).
import { describe, expect, it } from "vitest";
import {
  addLearned,
  applyAutonomyChange,
  autoReplyDecision,
  digestText,
  autoPublishFrom,
  autonomyTypeOfFormat,
  batchLabel,
  brDayKey,
  canAutoExecute,
  digestDue,
  expandAutonomyTarget,
  isIrreversible,
  MAX_JOB_ATTEMPTS,
  prefsPromptLine,
  resolveAutonomy,
  retryDelayMs,
  shouldRetry,
  THREAD_IDLE_MS,
  threadExpired,
} from "../convex/lib/autonomy";
import { graphPayload, isFreshMessage, parseReplyId, parseWebhook, replyId, templateParam } from "../convex/lib/whatsapp";

const H = 3600000;
const NOW = Date.UTC(2026, 10, 29, 15, 0); // 12h em Brasília

describe("memória: conversa única web + WhatsApp", () => {
  it("vale até 6 h parada; depois esquece o detalhe", () => {
    expect(threadExpired({ lastUserAt: NOW - 5 * H, updatedAt: NOW, userTurns: 3 }, NOW)).toBe(false);
    expect(threadExpired({ lastUserAt: NOW - 6 * H - 1, updatedAt: NOW, userTurns: 3 }, NOW)).toBe(true);
    expect(threadExpired({ lastUserAt: NOW - THREAD_IDLE_MS, updatedAt: NOW, userTurns: 0 }, NOW)).toBe(false);
  });

  it("vale até 20 trocas, mesmo seguidas", () => {
    expect(threadExpired({ lastUserAt: NOW, updatedAt: NOW, userTurns: 19 }, NOW)).toBe(false);
    expect(threadExpired({ lastUserAt: NOW, updatedAt: NOW, userTurns: 20 }, NOW)).toBe(true);
  });

  it("conversa antiga (sem lastUserAt) usa updatedAt", () => {
    expect(threadExpired({ updatedAt: NOW - 7 * H }, NOW)).toBe(true);
    expect(threadExpired({ updatedAt: NOW - H }, NOW)).toBe(false);
  });
});

describe("autonomia: ownerPrefs x businesses.autoPublish", () => {
  it("sem preferência: posts seguem o autoPublish legado; respostas ficam só com OK", () => {
    expect(resolveAutonomy("reel", [], true)).toBe("automatico");
    expect(resolveAutonomy("reel", [], false)).toBe("so_com_ok");
    expect(resolveAutonomy("reel", [])).toBe("so_com_ok");
    expect(resolveAutonomy("resposta_positiva", [], true)).toBe("so_com_ok");
  });

  it("ownerPrefs vence o autoPublish, por tipo", () => {
    const rows = [{ autonomy: { reel: "so_com_ok" as const, resposta_positiva: "automatico" as const }, updatedAt: 1, role: "dono" }];
    expect(resolveAutonomy("reel", rows, true)).toBe("so_com_ok");
    expect(resolveAutonomy("resposta_positiva", rows, false)).toBe("automatico");
    // Tipo não definido: volta ao legado.
    expect(resolveAutonomy("carrossel", rows, true)).toBe("automatico");
  });

  it("dono vence outro membro mesmo mais antigo; entre não-donos vale o mais recente", () => {
    const owner = { autonomy: { post: "so_com_ok" as const }, updatedAt: 1, role: "dono" };
    const social = { autonomy: { post: "automatico" as const }, updatedAt: 9, role: "marketing" };
    expect(resolveAutonomy("post", [social, owner])).toBe("so_com_ok");
    const old = { autonomy: { post: "so_com_ok" as const }, updatedAt: 2, role: "equipe" };
    expect(resolveAutonomy("post", [old, social])).toBe("automatico");
  });

  it("formato do post → tipo; 'todos' → os cinco; autoPublish espelhado", () => {
    expect(autonomyTypeOfFormat("reel")).toBe("reel");
    expect(autonomyTypeOfFormat("carrossel")).toBe("carrossel");
    expect(autonomyTypeOfFormat("foto")).toBe("post");
    expect(autonomyTypeOfFormat(undefined)).toBe("post");
    expect(expandAutonomyTarget("todos")).toHaveLength(5);
    expect(expandAutonomyTarget("story")).toEqual([]);
    expect(autoPublishFrom({ reel: "automatico", post: "so_com_ok" })).toBe(true);
    expect(autoPublishFrom({ reel: "so_com_ok" }, true)).toBe(false);
    expect(autoPublishFrom({ resposta_positiva: "automatico" }, true)).toBe(true);
  });

  it("o que roda sozinho: nunca publicar agora/convidar/configuração; lembrar sempre; o resto pelo modo", () => {
    const auto = () => "automatico" as const;
    expect(canAutoExecute("publicar_agora", "reel", auto)).toBe(false);
    expect(canAutoExecute("convidar_pessoa", null, auto)).toBe(false);
    expect(canAutoExecute("definir_autonomia", null, auto)).toBe(false);
    expect(canAutoExecute("lembrar_preferencia", null, () => "so_com_ok")).toBe(true);
    expect(canAutoExecute("aprovar_post", "reel", auto)).toBe(true);
    expect(canAutoExecute("aprovar_post", "reel", () => "so_com_ok")).toBe(false);
    expect(canAutoExecute("marcar_acao_feita", null, auto)).toBe(false);
  });

  it("irreversível pede o 2º toque", () => {
    expect(isIrreversible("publicar_agora", {})).toBe(true);
    expect(isIrreversible("convidar_pessoa", {})).toBe(true);
    expect(isIrreversible("definir_autonomia", { modo: "automatico" })).toBe(true);
    expect(isIrreversible("definir_autonomia", { modo: "so_com_ok" })).toBe(false);
    expect(isIrreversible("aprovar_post", {})).toBe(false);
  });

  it("prompt sempre diz o que o Boca faz sozinho e as preferências aprendidas", () => {
    expect(prefsPromptLine(null, false)).toMatch(/nada sozinho/);
    expect(prefsPromptLine(null, true)).toMatch(/faz sozinho.*posts de foto, Reels, carrosséis/);
    const line = prefsPromptLine({ autonomy: { resposta_positiva: "automatico" }, learned: [{ text: "sem emoji" }] }, false);
    expect(line).toMatch(/respostas a elogios/);
    expect(line).toMatch(/Preferências aprendidas: sem emoji/);
    expect(addLearned([{ text: "Sem emoji", at: 1 }], "sem emoji", 2)).toEqual([{ text: "sem emoji", at: 2 }]);
  });
});

describe("lote de ações", () => {
  it("uma ação: o rótulo dela; várias: lista numerada", () => {
    expect(batchLabel(["Anotar no diário"])).toBe("Anotar no diário");
    expect(batchLabel(["Aprovar resposta\n\nResposta: obrigado!", "Rodar agora: Lia (escuta)", "Lembrar: sem emoji"])).toBe(
      "Vou fazer 3 coisas:\n1) Aprovar resposta\n2) Rodar agora: Lia (escuta)\n3) Lembrar: sem emoji",
    );
  });
});

describe("retentativa dos pedidos (backoff)", () => {
  it("espera cresce e para na 3ª tentativa", () => {
    expect(retryDelayMs(1)).toBe(30_000);
    expect(retryDelayMs(2)).toBe(120_000);
    expect(retryDelayMs(3)).toBe(480_000);
    expect(retryDelayMs(9)).toBe(480_000);
    expect(MAX_JOB_ATTEMPTS).toBe(3);
    expect(shouldRetry(1, true)).toBe(true);
    expect(shouldRetry(2, true)).toBe(true);
    expect(shouldRetry(3, true)).toBe(false);
    // Erro em linguagem de dono (biblioteca vazia, orçamento) não tenta de novo.
    expect(shouldRetry(1, false)).toBe(false);
  });
});

describe("resumo diário", () => {
  it("na hora escolhida (padrão 19h de Brasília), uma vez por dia", () => {
    const at19 = Date.UTC(2026, 10, 29, 22, 10);
    expect(digestDue(null, at19)).toBe(true);
    expect(digestDue({ lastDigestDay: brDayKey(at19) }, at19)).toBe(false);
    expect(digestDue(null, NOW)).toBe(false);
    expect(digestDue({ notices: { hour: 12 } }, NOW)).toBe(true);
  });
});

describe("webhook: anti-replay e botões", () => {
  it("só aceita timestamp dos últimos 5 min (nem do futuro além disso)", () => {
    expect(isFreshMessage(NOW - 60_000, NOW)).toBe(true);
    expect(isFreshMessage(NOW - 5 * 60_000 - 1, NOW)).toBe(false);
    expect(isFreshMessage(NOW + 10 * 60_000, NOW)).toBe(false);
    expect(isFreshMessage(0, NOW)).toBe(false);
  });

  it("mensagem sem timestamp fica 0 (e o anti-replay descarta)", () => {
    const body = {
      object: "whatsapp_business_account",
      entry: [
        {
          changes: [
            {
              field: "messages",
              value: { metadata: { phone_number_id: "P" }, messages: [{ id: "w1", from: "55", type: "text", text: { body: "oi" } }] },
            },
          ],
        },
      ],
    };
    expect(parseWebhook(body, "P")[0].timestamp).toBe(0);
  });

  it("2º toque da ação irreversível tem id próprio", () => {
    const id = replyId({ kind: "confirmar_final", messageId: "abc123" });
    expect(id).toBe("fin:abc123");
    expect(parseReplyId(id)).toEqual({ kind: "confirmar_final", messageId: "abc123" });
  });

  it("template fora da janela: parâmetro sem quebra de linha", () => {
    expect(templateParam("Hoje:\n• 2 posts\n\n• nota 4,6")).toBe("Hoje: · • 2 posts · • nota 4,6");
    const payload = graphPayload("55", { kind: "template", name: "resumo_diario", language: "pt_BR", bodyText: "a\nb" }) as {
      template: { name: string; components: Array<{ parameters: Array<{ text: string }> }> };
    };
    expect(payload.template.name).toBe("resumo_diario");
    expect(payload.template.components[0].parameters[0].text).toBe("a · b");
  });
});

describe("respostas no automático", () => {
  const base = { kind: "review", replyDraft: "Obrigado!", _creationTime: 200, sentiment: "positivo", rating: 5, alertEligible: true };
  const on = () => ({ mode: "automatico" as const, since: 100 });
  it("elogio novo vai sozinho; antigo, de concorrente, da 1ª coleta ou com trava não", () => {
    expect(autoReplyDecision(base, true, on, null)).toBe("resposta_positiva");
    expect(autoReplyDecision({ ...base, _creationTime: 50 }, true, on, null)).toBeNull();
    expect(autoReplyDecision({ ...base, competitorId: "c" }, true, on, null)).toBeNull();
    expect(autoReplyDecision({ ...base, alertEligible: false }, true, on, null)).toBeNull();
    expect(autoReplyDecision(base, true, on, "a resposta promete desconto")).toBeNull();
    expect(autoReplyDecision(base, true, () => ({ mode: "so_com_ok" }), null)).toBeNull();
  });
  it("reclamação só no modo dela; neutra nunca", () => {
    const neg = { ...base, sentiment: "negativo", rating: 2 };
    const mode = (t: string) => (t === "resposta_negativa" ? on() : { mode: "so_com_ok" as const });
    expect(autoReplyDecision(neg, false, mode, null)).toBe("resposta_negativa");
    expect(autoReplyDecision({ ...base, sentiment: "neutro", rating: 3 }, false, on, null)).toBeNull();
  });
});

describe("texto do resumo diário", () => {
  it("feito sozinho, o que vem e números em pt-BR", () => {
    const text = digestText({
      businessName: "Burger Real",
      autoReplies: 2,
      autoPublished: ["Brunch de domingo"],
      jobsDone: [],
      upcoming: [{ title: "Noite do burger", when: "sex., 19:00" }],
      awaitingOk: 1,
      negativesOpen: 0,
      followers: 1234,
      reach: 5600,
      rating: 4.6,
      score: 82,
    });
    expect(text).toContain("2 respostas aprovadas sozinho; publiquei “Brunch de domingo”");
    expect(text).toContain("“Noite do burger” sex., 19:00; 1 post espera o seu OK");
    expect(text).toContain("1.234 seguidores · alcance 5.600 (28 dias) · nota 4,6 · reputação 82/100");
  });
});

describe("mudar a autonomia de um tipo de post", () => {
  it("'Reels no automático' não leva foto e carrossel junto pelo autoPublish legado", () => {
    const next = applyAutonomyChange({}, ["reel"], "automatico", false);
    expect(next).toEqual({ reel: "automatico", post: "so_com_ok", carrossel: "so_com_ok" });
    // O espelho liga (há um tipo no automático), mas foto/carrossel já têm escolha explícita.
    const autoPublish = autoPublishFrom(next, false);
    expect(autoPublish).toBe(true);
    const rows = [{ autonomy: next, updatedAt: 1, role: "dono" }];
    expect(resolveAutonomy("post", rows, autoPublish)).toBe("so_com_ok");
    expect(resolveAutonomy("carrossel", rows, autoPublish)).toBe("so_com_ok");
    expect(resolveAutonomy("reel", rows, autoPublish)).toBe("automatico");
  });

  it("quem já publicava no automático (legado) mantém foto/carrossel ao desligar só o Reel; respostas não mexem em posts", () => {
    expect(applyAutonomyChange({}, ["reel"], "so_com_ok", true)).toEqual({ reel: "so_com_ok", post: "automatico", carrossel: "automatico" });
    expect(applyAutonomyChange({ reel: "automatico" }, ["resposta_positiva"], "automatico", true)).toEqual({
      reel: "automatico",
      resposta_positiva: "automatico",
    });
  });
});
