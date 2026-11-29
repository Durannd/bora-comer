// Regras puras dos vários Telegrams na demo (convex/lib/telegramLinks): quem vale para a membership, o
// limite de 10 (sai o mais antigo) e a confirmação de botão (mesma conta do Telegram que recebeu o cartão).
import { describe, expect, it } from "vitest";
import {
  CONFIRM_NOT_FOUND,
  CONFIRM_OTHER_PHONE,
  CONFIRM_OTHER_TELEGRAM,
  confirmDenied,
  DEMO_TELEGRAM_LIMIT,
  planDemoLink,
  resolveTelegrams,
} from "../convex/lib/telegramLinks";

const link = (telegramUserId: string, linkedAt: number) => ({ telegramUserId, linkedAt });

describe("resolveTelegrams", () => {
  it("fora da demo: só o campo da membership (os vínculos da tabela não contam)", () => {
    expect(resolveTelegrams(false, { telegramUserId: "1" }, [link("2", 5)])).toEqual(["1"]);
    expect(resolveTelegrams(false, {}, [link("2", 5)])).toEqual([]);
    expect(resolveTelegrams(false, null, [])).toEqual([]);
  });

  it("demo: todos os vínculos, o mais novo primeiro, e o campo antigo por último (sem repetir)", () => {
    expect(resolveTelegrams(true, {}, [link("a", 1), link("c", 3), link("b", 2)])).toEqual(["c", "b", "a"]);
    expect(resolveTelegrams(true, { telegramUserId: "velho" }, [link("a", 1)])).toEqual(["a", "velho"]);
    expect(resolveTelegrams(true, { telegramUserId: "a" }, [link("a", 1)])).toEqual(["a"]);
  });

  it("demo: nunca passa do limite", () => {
    const many = Array.from({ length: 14 }, (_, i) => link(`tg${i}`, i));
    const out = resolveTelegrams(true, null, many);
    expect(out).toHaveLength(DEMO_TELEGRAM_LIMIT);
    expect(out[0]).toBe("tg13");
  });
});

describe("planDemoLink", () => {
  it("conta nova com vaga: grava e não tira ninguém", () => {
    expect(planDemoLink([link("a", 1), link("b", 2)], "c")).toEqual({ refresh: null, evict: [] });
  });

  it("no limite: a 11ª conta tira a mais antiga", () => {
    const ten = Array.from({ length: 10 }, (_, i) => link(`tg${i}`, 100 + i));
    const plan = planDemoLink(ten, "novo");
    expect(plan.refresh).toBeNull();
    expect(plan.evict.map((l) => l.telegramUserId)).toEqual(["tg0"]);
  });

  it("a mesma conta de novo só renova (não ocupa duas vagas nem derruba outra)", () => {
    const ten = Array.from({ length: 10 }, (_, i) => link(`tg${i}`, 100 + i));
    const plan = planDemoLink(ten, "tg3");
    expect(plan.refresh?.telegramUserId).toBe("tg3");
    expect(plan.evict).toEqual([]);
  });

  it("duplicata antiga da mesma conta sai", () => {
    const plan = planDemoLink([link("a", 1), link("a", 2)], "a");
    expect(plan.refresh).toEqual(link("a", 1));
    expect(plan.evict).toEqual([link("a", 2)]);
  });
});

describe("confirmDenied", () => {
  const U = "user-demo";
  const tg = (telegramUserId: string) => ({ userId: U, channel: "telegram" as const, telegramUserId });

  it("demo: só a conta do Telegram que recebeu o cartão confirma", () => {
    const origin = { userId: U, telegramUserId: "hanna" };
    expect(confirmDenied(origin, tg("hanna"), { demo: true, threadTgUserId: "hanna" })).toBeNull();
    expect(confirmDenied(origin, tg("bia"), { demo: true, threadTgUserId: "hanna" })).toBe(CONFIRM_OTHER_TELEGRAM);
  });

  it("demo: pedido sem conta do Telegram (feito na web) não se confirma pelo Telegram", () => {
    expect(confirmDenied({ userId: U }, tg("bia"), { demo: true })).toBe(CONFIRM_OTHER_TELEGRAM);
    expect(confirmDenied(undefined, tg("bia"), { demo: true })).toBe(CONFIRM_OTHER_TELEGRAM);
  });

  it("demo: conversa de outra conta não vale, mesmo com a origem certa", () => {
    expect(confirmDenied({ userId: U, telegramUserId: "bia" }, tg("bia"), { demo: true, threadTgUserId: "hanna" })).toBe(
      CONFIRM_OTHER_TELEGRAM,
    );
  });

  it("demo: pedido do Telegram não se confirma pela web", () => {
    const web = { userId: U, channel: "web" as const };
    expect(confirmDenied({ userId: U, telegramUserId: "hanna" }, web, { demo: true, threadTgUserId: "hanna" })).toBe(CONFIRM_OTHER_TELEGRAM);
    expect(confirmDenied({ userId: U }, web, { demo: true })).toBeNull();
  });

  it("fora da demo: a regra de sempre (mesmo usuário; conta/telefone só quando os dois lados têm)", () => {
    expect(confirmDenied({ userId: "outro" }, tg("1"), { demo: false })).toBe(CONFIRM_NOT_FOUND);
    expect(confirmDenied({ userId: U, telegramUserId: "1" }, tg("2"), { demo: false })).toBe(CONFIRM_OTHER_TELEGRAM);
    expect(confirmDenied({ userId: U, telegramUserId: "1" }, tg("1"), { demo: false })).toBeNull();
    expect(confirmDenied({ userId: U }, tg("1"), { demo: false })).toBeNull();
    expect(confirmDenied({ userId: U, telegramUserId: "1" }, { userId: U, channel: "web" }, { demo: false })).toBeNull();
    const wa = (phone: string) => ({ userId: U, channel: "whatsapp" as const, phone });
    expect(confirmDenied({ userId: U, phone: "5541999990000" }, wa("554199990000"), { demo: false })).toBeNull();
    expect(confirmDenied({ userId: U, phone: "5541999990000" }, wa("5541911110000"), { demo: false })).toBe(CONFIRM_OTHER_PHONE);
  });
});
