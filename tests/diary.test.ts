import { describe, expect, it } from "vitest";
import {
  audioMime,
  cheapTags,
  dayKey,
  diaryContextBlock,
  diaryExpiry,
  endOfDay,
  guardSoldOut,
  isFromToday,
  mergeTags,
  normalizeTags,
  soldOutLast,
  soldOutMentions,
  usesDiary,
  visibleTo,
} from "../convex/lib/diary";

const DAY = 86400000;
// 28/11/2026 23:30 em Brasília = 29/11 02:30 UTC.
const LATE = Date.parse("2026-11-28T23:30:00-03:00");
const NOON = Date.parse("2026-11-28T12:00:00-03:00");

describe("diário: dia e validade (Brasília)", () => {
  it("o dia é o de Brasília, não o UTC", () => {
    expect(dayKey(LATE)).toBe("2026-11-28");
    expect(dayKey(Date.parse("2026-11-29T00:10:00-03:00"))).toBe("2026-11-29");
  });
  it("fim do dia e validade = fim do dia + 1 dia", () => {
    expect(endOfDay(NOON)).toBe(Date.parse("2026-11-29T00:00:00-03:00") - 1);
    expect(diaryExpiry(NOON)).toBe(Date.parse("2026-11-30T00:00:00-03:00") - 1);
  });
  it("só a anotação de hoje entra no contexto (a de ontem não, mesmo sem vencer)", () => {
    const entry = { day: dayKey(NOON), expiresAt: diaryExpiry(NOON) };
    expect(isFromToday(entry, NOON + 3600000)).toBe(true);
    expect(isFromToday(entry, NOON + DAY)).toBe(false);
    expect(isFromToday({ ...entry, expiresAt: NOON }, NOON + 1)).toBe(false);
  });
});

describe("diário: etiquetas", () => {
  it("etiquetas baratas: acabou, disponível, evento e clima", () => {
    const t = cheapTags("Acabou a costela hoje, mas chegou maracujá fresquinho. Tem jogo do Coxa às 21h e está chovendo.");
    expect(t.acabou).toContain("costela");
    expect(t.disponivel.join(" ")).toMatch(/maracuj/);
    expect(t.eventos.join(" ")).toMatch(/jogo/);
    expect(t.clima).toBe("chovendo");
  });
  it("'sem X' e 'X esgotou' também contam como acabou", () => {
    expect(cheapTags("Hoje estamos sem batata rústica.").acabou).toContain("batata rústica");
    expect(cheapTags("O pudim esgotou").acabou.join(" ")).toMatch(/pudim/);
  });
  it("normaliza: listas curtas, sem repetição; item em disponível e acabou fica só em acabou", () => {
    const t = normalizeTags({
      disponivel: ["Costela", "  pão de alho ", "pão de alho", 3, "x".repeat(200)],
      acabou: ["costela", "<script>"],
      eventos: [],
      clima: "",
    });
    expect(t.disponivel).toEqual(["pão de alho", "x".repeat(60)]);
    expect(t.acabou).toEqual(["costela", "script"]);
    expect(t.clima).toBeUndefined();
    expect(normalizeTags(null)).toEqual({ disponivel: [], acabou: [], eventos: [] });
  });
  it("junta o dia: a anotação mais recente vence", () => {
    const tags = mergeTags([
      { createdAt: 2, tags: { disponivel: ["costela"], acabou: [], eventos: [] } },
      { createdAt: 1, tags: { disponivel: [], acabou: ["costela"], eventos: ["jogo"], clima: "frio" } },
      { createdAt: 3, tags: { disponivel: [], acabou: ["pudim"], eventos: ["jogo"] } },
    ]);
    expect(tags).toEqual({ disponivel: ["costela"], acabou: ["pudim"], eventos: ["jogo"], clima: "frio" });
  });
  it("bloco do contexto: proíbe promover o que acabou; vazio sem etiqueta", () => {
    const block = diaryContextBlock({ disponivel: ["maracujá"], acabou: ["costela"], eventos: [], clima: "frio" });
    expect(block).toMatch(/ACABOU hoje \(NUNCA promova/);
    expect(block).toContain("costela");
    expect(diaryContextBlock({ disponivel: [], acabou: [], eventos: [] })).toBe("");
  });
  it("exemplo de clima segue o nicho", () => {
    const t = { disponivel: [], acabou: [], eventos: [], clima: "chuva" };
    expect(diaryContextBlock(t, "pizzaria")).toContain("chuva pede delivery");
    expect(diaryContextBlock(t, "loja de roupas")).not.toMatch(/prato|delivery/);
  });
  it("MIME do áudio sem codec; só áudio", () => {
    expect(audioMime("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(audioMime("video/webm")).toBeNull();
    expect(audioMime(undefined)).toBeNull();
  });
});

describe("diário: trava 'acabou'", () => {
  it("acha o item sem acento, por palavra inteira e no plural", () => {
    expect(soldOutMentions("Hoje tem COSTELAS no bafo!", ["costela"])).toEqual(["costela"]);
    expect(soldOutMentions("Pao de alho quentinho", ["pão de alho"])).toEqual(["pão de alho"]);
    expect(soldOutMentions("costelinha suína", ["costela"])).toEqual([]);
  });
  it("ação de conteúdo que promove o que acabou é marcada e limpa; operacional passa", () => {
    const item = {
      kind: "conteudo" as const,
      title: "Post: costela no bafo",
      detail: "Mostre a costela saindo da churrasqueira. Use som original.",
      steps: [
        { text: "Grave a costela", done: false },
        { text: "Peça o roteiro à Nina", done: false },
      ],
    };
    const out = guardSoldOut(item, ["costela"], ["maracujá"]);
    expect(out.flagged).toEqual(["costela"]);
    expect(out.item.title).toBe("Post: maracujá, que tem hoje");
    expect(out.item.detail).toBe("Use som original.");
    expect(out.item.steps).toEqual([{ text: "Peça o roteiro à Nina", done: false }]);
    expect((out.item as { guard?: unknown }).guard).toEqual({ flags: ["acabou hoje: costela"], fix: "trocado" });

    const op = { kind: "operacional" as const, title: "Repor a costela", detail: "Ligar para o fornecedor." };
    expect(guardSoldOut(op, ["costela"]).flagged).toEqual([]);
    expect(guardSoldOut(item, []).item).toBe(item);
  });
  it("mídia do que acabou vai para o fim; usesDiary reconhece o disponível", () => {
    const media = [{ d: "costela no bafo" }, { d: "batata" }];
    expect(soldOutLast(media, ["costela"], (m) => m.d).map((m) => m.d)).toEqual(["batata", "costela no bafo"]);
    expect(usesDiary("Hoje tem maracujá!", { disponivel: ["maracujá"], acabou: [], eventos: [] })).toBe(true);
    expect(usesDiary("Hoje tem batata", { disponivel: ["maracujá"], acabou: [], eventos: [] })).toBe(false);
  });
});

describe("diário: quem vê", () => {
  const rows = [{ userId: "a" }, { userId: "b" }];
  it("demo: cada visitante vê só as dele; sem visitante, nada", () => {
    expect(visibleTo(rows, { userId: "a", role: "convidado", isDemo: true })).toEqual([{ userId: "a" }]);
    expect(visibleTo(rows, { isDemo: true })).toEqual([]);
  });
  it("negócio real: equipe vê todas, convidado só as dele", () => {
    expect(visibleTo(rows, { userId: "a", role: "dono", isDemo: false })).toHaveLength(2);
    expect(visibleTo(rows, { isDemo: false })).toHaveLength(2);
    expect(visibleTo(rows, { userId: "b", role: "convidado", isDemo: false })).toEqual([{ userId: "b" }]);
  });
});
