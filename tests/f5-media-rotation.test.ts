// F5: rodízio de verdade (capa nunca repetida, mídia cansada sai, trecho novo de vídeo) e título sem repetir.
import { describe, expect, it } from "vitest";
import {
  distinctVariant,
  enforceRotation,
  relatedFresh,
  findRepeat,
  pickCandidates,
  recentTexts,
  recentUse,
  rotationWindow,
  textSimilarity,
} from "../convex/lib/mediaRotation";
import { agendaWeek } from "../lib/agenda";

const NOW = Date.UTC(2026, 10, 30, 15);
const H = 3600000;
const take = (mediaId: string, start = 0, end = 2.5) => ({ mediaId, start, end, overlay: mediaId });
const post = (i: number, ids: string[], extra: Partial<{ status: string; title: string; hook: string; createdAt: number }> = {}) => ({
  status: "aprovacao",
  createdAt: NOW - i * H,
  takes: ids.map((id) => take(id)),
  ...extra,
});

describe("janela do rodízio", () => {
  it("últimos 10 + tudo dos últimos 7 dias; rejeitado não conta", () => {
    const posts = [
      ...Array.from({ length: 12 }, (_, i) => post(i, ["a"])),
      post(13, ["b"], { createdAt: NOW - 9 * 86400000 }),
      post(0.5, ["c"], { status: "rejeitado" }),
    ];
    const w = rotationWindow(posts, NOW);
    expect(w).toHaveLength(12);
    expect(w.some((p) => p.status === "rejeitado")).toBe(false);
  });

  it("conta por post, capas só dos últimos 6 e a versão melhorada como a foto original", () => {
    const posts = [
      post(1, ["amigos-enh", "smash"]),
      post(2, ["smash", "amigos", "smash"]),
      ...Array.from({ length: 5 }, (_, i) => post(3 + i, ["x"])),
      post(9, ["velha-capa"]),
    ];
    const rootOf = (id: string) => (id === "amigos-enh" ? "amigos" : id);
    const use = recentUse(posts, NOW, rootOf);
    expect(use.uses.get("amigos")).toBe(2);
    expect(use.uses.get("smash")).toBe(2);
    expect(use.covers.has("amigos")).toBe(true);
    expect(use.covers.has("smash")).toBe(true);
    expect(use.covers.has("velha-capa")).toBe(false);
  });
});

describe("candidatas", () => {
  const lib = [
    { _id: "amigos", kind: "image", quality: 9 },
    { _id: "smash", kind: "image", quality: 9 },
    { _id: "nova1", kind: "image", quality: 6 },
    { _id: "nova2", kind: "image", quality: 7 },
    { _id: "video", kind: "video", quality: 8 },
  ];
  const use = recentUse([post(1, ["amigos", "smash", "video"]), post(2, ["amigos", "smash", "video"])], NOW);

  it("mídia de 2+ posts recentes sai; vídeo e a do tema ficam; as frescas vêm primeiro", () => {
    const out = pickCandidates(lib, use, NOW, { min: 2, isTheme: (m) => m._id === "smash" }).map((m) => m._id);
    expect(out).not.toContain("amigos");
    expect(out).toContain("smash");
    expect(out).toContain("video");
    expect(out.slice(0, 2)).toEqual(["nova2", "nova1"]);
  });

  it("biblioteca pequena: completa até o mínimo com as cansadas (no fim)", () => {
    const out = pickCandidates(lib, use, NOW, { min: 5 }).map((m) => m._id);
    expect(out).toHaveLength(5);
    // A que foi capa recente fica por último.
    expect(out.at(-1)).toBe("amigos");
  });
});

describe("trava da capa", () => {
  const use = recentUse([post(1, ["amigos", "smash"]), post(2, ["vid"])], NOW);
  const info = (id: string) =>
    id === "vid"
      ? {
          _id: "vid",
          kind: "video",
          durationSec: 12,
          scenes: [
            { start: 0, end: 2.5, score: 9 },
            { start: 6, end: 9, score: 7 },
          ],
        }
      : { _id: id, kind: "image" };

  it("outra cena do roteiro vira a capa, com o texto dela junto", () => {
    const r = enforceRotation([take("amigos"), take("nova"), take("outra")], use, info);
    expect(r.fix).toBe("reordenada");
    expect(r.takes.map((t) => t.mediaId)).toEqual(["nova", "amigos", "outra"]);
    expect(r.takes[0].overlay).toBe("nova");
  });

  it("todas as cenas foram capa: entra uma mídia nova na abertura, sem texto", () => {
    const r = enforceRotation([take("amigos"), take("vid", 6, 8)], use, info, { fresh: { _id: "fresca", kind: "image" } });
    expect(r.fix).toBe("capa_nova");
    expect(r.takes.map((t) => t.mediaId)).toEqual(["fresca", "amigos", "vid"]);
    expect(r.takes[0].overlay).toBe("");
  });

  it("post de uma foto só: troca a mídia no lugar (continua com 1 cena e o mesmo texto)", () => {
    const r = enforceRotation([take("amigos")], use, info, { fresh: { _id: "fresca", kind: "image" } });
    expect(r.takes).toEqual([{ mediaId: "fresca", start: 0, end: 2.5, overlay: "amigos" }]);
  });

  it("só existe o vídeo do assunto: fica, mas com outro trecho", () => {
    const r = enforceRotation([take("vid", 0, 2.5)], use, info);
    expect(r.fix).toBe("trecho_novo");
    expect(r.takes[0]).toMatchObject({ start: 6, end: 8.5 });
  });

  it("tira mídia repetida dentro do mesmo post (também a versão melhorada)", () => {
    const r = enforceRotation([take("nova"), take("nova-enh"), take("x")], use, info, { rootOf: (id) => id.replace("-enh", "") });
    expect(r.takes.map((t) => t.mediaId)).toEqual(["nova", "x"]);
  });
});

describe("capa nova do mesmo assunto", () => {
  const text = (m: { d: string }) => m.d;
  const free = [{ d: "Grupo de mulheres em volta de um computador" }, { d: "Banco de imagens (exemplo): hambúrguer de costela com cheddar" }];
  it("escolhe a que divide assunto com o roteiro, nunca uma foto aleatória", () => {
    expect(relatedFresh(free, ["Banco de imagens (exemplo): vídeo do hambúrguer na chapa"], text)).toBe(free[1]);
    expect(relatedFresh(free, ["Banco de imagens (exemplo): milkshake de chocolate"], text)).toBeUndefined();
  });
});

describe("título e gancho sem repetir", () => {
  const prev = ["Seu pequeno luxo de sábado", "O campeão de pedidos do Mercês", "O favorito do Mercês"];

  it("pega a cópia com outra caixa, acento, pontuação e emoji", () => {
    expect(findRepeat("seu pequeno luxo de sabado!! 🍔", prev)).toBe(prev[0]);
    expect(findRepeat("O CAMPEÃO de pedidos do Merces", prev)).toBe(prev[1]);
    expect(findRepeat("O favorito do Mercês.", prev)).toBe(prev[2]);
  });

  it("título diferente de verdade passa", () => {
    expect(findRepeat("Batata rústica saindo da fritadeira", prev)).toBeUndefined();
    expect(findRepeat("Terça do smash duplo", prev)).toBeUndefined();
    expect(textSimilarity("O favorito do Mercês", "O campeão de pedidos do Mercês")).toBeLessThan(0.75);
  });

  it("variação determinística usa o complemento e respeita o limite", () => {
    const v = distinctVariant("Seu pequeno luxo de sábado", prev, ["Smash com cheddar", "edição de sábado"], 90);
    expect(findRepeat(v, prev)).toBeUndefined();
    // Complemento curto deixaria a frase parecida demais: vale o texto da 1ª cena sozinho.
    expect(v).toBe("Smash com cheddar");
    const longo = distinctVariant("O favorito do Mercês", prev, ["Batata rústica com alecrim e páprica defumada"], 90);
    expect(longo).toBe("O favorito do Mercês: Batata rústica com alecrim e páprica defumada");
    expect(distinctVariant("Outro título qualquer", prev, ["x"], 90)).toBe("Outro título qualquer");
    expect(distinctVariant("O favorito do Mercês", prev, ["Batata rústica crocante"], 25).length).toBeLessThanOrEqual(25);
  });

  it("textos recentes: só posts ativos, sem duplicar", () => {
    const posts = [
      post(1, ["a"], { title: "A", hook: "h1" }),
      post(2, ["a"], { title: "A", hook: "h2" }),
      post(3, ["a"], { title: "B", hook: "h3", status: "rejeitado" }),
    ];
    expect(recentTexts(posts)).toEqual({ titles: ["A"], hooks: ["h1", "h2"] });
  });
});

describe("agenda: um post uma vez só", () => {
  it("mesmo _id duas vezes vira um item; publicando continua na grade", () => {
    const at = Date.UTC(2026, 11, 1, 23);
    const p = { _id: "p1", status: "agendado", scheduledFor: at };
    const w = agendaWeek([p, { ...p }, { _id: "p2", status: "publicando", scheduledFor: at }], "2026-11-30", NOW);
    expect(w.counts.scheduled).toBe(2);
    expect(w.summary).toBe("2 agendados");
    const pub = agendaWeek([{ _id: "x", status: "publicado", scheduledFor: at, publishedAt: at }, p], "2026-11-30", NOW);
    expect(pub.summary).toBe("1 agendado · 1 publicado");
    expect(w.scheduled.flatMap((d) => d.items).map((x) => x.post._id)).toEqual(["p1", "p2"]);
  });
});
