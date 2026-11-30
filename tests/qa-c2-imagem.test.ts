// QA-C2 (frente F2): "Melhorar foto" fiel (sem IA generativa), trava da arte com variações do produto,
// conferência da troca de fundo, selo honesto, busca na biblioteca e link absoluto do perfil.
import { describe, expect, it } from "vitest";
import { appLink } from "../convex/lib/copilot";
import {
  artRequestPolicy,
  countsAsAiImage,
  derivationLabel,
  fidelityVerdict,
  hasPeople,
  productTermsOf,
  searchMedia,
} from "../convex/lib/imageAi";
import { applyOrientation, autoFix, framingCheck, jpegOrientation } from "../convex/lib/photoFix";
import type { Rgba } from "../convex/lib/portraitImage";

/** Imagem sintética: gradiente com "produto" (bloco) no meio, cor base ajustável. */
function sample(w: number, h: number, base: [number, number, number], spread = 60): Rgba {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      const t = (x / w) * spread + (y / h) * spread * 0.5;
      const block = x > w / 3 && x < (2 * w) / 3 && y > h / 3 && y < (2 * h) / 3 ? 40 : 0;
      data[s] = base[0] + t + block;
      data[s + 1] = base[1] + t + block * 0.6;
      data[s + 2] = base[2] + t + block * 0.3;
      data[s + 3] = 255;
    }
  return { data, width: w, height: h };
}

const meanLum = (img: Rgba) => {
  let sum = 0;
  for (let i = 0; i < img.data.length; i += 4) sum += 0.299 * img.data[i] + 0.587 * img.data[i + 1] + 0.114 * img.data[i + 2];
  return sum / (img.width * img.height);
};
const meanCh = (img: Rgba, c: number) => {
  let sum = 0;
  for (let i = c; i < img.data.length; i += 4) sum += img.data[i];
  return sum / (img.width * img.height);
};

describe("G1: melhorar foto é ajuste nos pixels, mesma foto", () => {
  it("mesmo tamanho e mesma saída para a mesma entrada (determinístico)", () => {
    const img = sample(64, 48, [40, 30, 20]);
    const a = autoFix(img).image;
    const b = autoFix(img).image;
    expect([a.width, a.height]).toEqual([64, 48]);
    expect(Buffer.from(a.data).equals(Buffer.from(b.data))).toBe(true);
  });

  it("foto escura fica mais clara; foto boa quase não muda", () => {
    const dark = sample(80, 60, [25, 20, 15], 40);
    expect(meanLum(autoFix(dark, ["escura"]).image)).toBeGreaterThan(meanLum(dark) + 15);
    const good = sample(80, 60, [10, 10, 10], 230);
    const out = autoFix(good).image;
    expect(Math.abs(meanLum(out) - meanLum(good))).toBeLessThan(12);
  });

  it("luz quente da comida continua quente (o balanço de branco não esfria)", () => {
    const warm = sample(80, 60, [120, 80, 40], 50);
    const out = autoFix(warm).image;
    expect(meanCh(out, 0)).toBeGreaterThan(meanCh(out, 1));
    expect(meanCh(out, 1)).toBeGreaterThan(meanCh(out, 2));
    expect(meanCh(out, 0) / meanCh(out, 2)).toBeGreaterThan((meanCh(warm, 0) / meanCh(warm, 2)) * 0.85);
  });

  it("orientação EXIF: lê a tag e gira os pixels (foto de celular não sai deitada)", () => {
    // JPEG mínimo: SOI + APP1 Exif com IFD0 contendo Orientation = 6 (little endian).
    const tiff = [0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0x00, 0x00, 0x00, 0x06, 0x00, 0x00, 0x00, 0, 0, 0, 0];
    const payload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, ...tiff];
    const len = payload.length + 2;
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe1, len >> 8, len & 0xff, ...payload, 0xff, 0xda, 0, 2]);
    expect(jpegOrientation(bytes)).toBe(6);
    expect(jpegOrientation(new Uint8Array([0xff, 0xd8, 0xff, 0xda, 0, 2]))).toBe(1);
    const img: Rgba = { data: new Uint8ClampedArray([1, 0, 0, 255, 2, 0, 0, 255, 3, 0, 0, 255, 4, 0, 0, 255, 5, 0, 0, 255, 6, 0, 0, 255]), width: 3, height: 2 };
    const r = applyOrientation(img, 6);
    expect([r.width, r.height]).toEqual([2, 3]);
    // 90° horário: a primeira linha nova é a coluna 0 de baixo para cima.
    expect([r.data[0], r.data[4]]).toEqual([4, 1]);
  });
});

describe("G1: troca de fundo conferida e selo honesto", () => {
  it("conferência falha fechada: só aprova com mesmo produto E mesmo enquadramento", () => {
    expect(fidelityVerdict({ mesmo_produto: true, mesmo_enquadramento: true, motivo: "ok" })?.ok).toBe(true);
    expect(fidelityVerdict({ mesmo_produto: false, mesmo_enquadramento: true, motivo: "pão redesenhado" })).toEqual({ ok: false, motivo: "pão redesenhado" });
    expect(fidelityVerdict({ mesmo_produto: true, mesmo_enquadramento: false, motivo: "" })?.ok).toBe(false);
    // QA2-C N5: fora do formato = a conferência não rodou (null: descarta e devolve o orçamento).
    expect(fidelityVerdict({ mesmo_produto: "sim" })).toBeNull();
    expect(fidelityVerdict(null)).toBeNull();
  });

  it("selo diz o que foi feito; ajuste de luz não conta no teto de IA", () => {
    expect(derivationLabel({ derivation: "melhorada_ia", enhancement: "luz_cor" })).toBe("Luz e cor ajustadas");
    expect(derivationLabel({ derivation: "melhorada_ia", enhancement: "fundo_ia" })).toBe("Fundo trocado por IA");
    expect(derivationLabel({ derivation: "arte_ia" })).toBe("Arte gerada por IA");
    expect(derivationLabel({})).toBeNull();
    expect(countsAsAiImage({ derivation: "melhorada_ia", enhancement: "luz_cor" })).toBe(false);
    expect(countsAsAiImage({ derivation: "melhorada_ia", enhancement: "fundo_ia" })).toBe(true);
    expect(countsAsAiImage({ derivation: "melhorada_ia" })).toBe(true);
    expect(countsAsAiImage({ derivation: "arte_ia" })).toBe(true);
  });

  it("M7: foto com gente pede o aviso de rosto", () => {
    expect(hasPeople({ description: "Amigos dividindo burger e batata na mesa, vista de cima" })).toBe(true);
    expect(hasPeople({ description: "Smash burger no papel kraft", tags: ["burger"] })).toBe(false);
  });
});

describe("M4: trava da arte com variações do produto", () => {
  const terms = productTermsOf(["Smash Duplo", "Batata rústica"]);
  const blocked = [
    "gera uma foto de um burguer suculento",
    "gera uma foto de um smash burger com fundo de tijolo",
    "smash burger com fundo de tijolo",
    "faz um x-salada bonito",
    "cria um cheeseburguer",
    "imagem de um refrigerante gelado",
    "foto de um burguer suculento com bastante cheddar escorrendo",
    "hambúrgueres na grelha",
    "uns HAMBURGUERS bem montados",
  ];
  it.each(blocked)("bloqueia: %s", (pedido) => {
    expect(artRequestPolicy(pedido, terms, () => false).ok).toBe(false);
  });
  const allowed = [
    "faz uma arte de fundo pro post do burger",
    "um fundo pro post do smash duplo",
    "fundo de tijolo sem o lanche",
    "cartão para anunciar a promoção de batata",
    "um fundo com chuva fina no bairro",
  ];
  it.each(allowed)("passa: %s", (pedido) => {
    expect(artRequestPolicy(pedido, terms, () => false).ok).toBe(true);
  });
});

describe("M3: busca na biblioteca pelo que o dono descreveu", () => {
  const rows = [
    { id: 1, filename: "smash.jpg", description: "Smash burger no papel kraft" },
    { id: 2, filename: "IMG_10084.jpg", description: "Amigos dividindo burger e batata na mesa, vista de cima" },
    { id: 3, filename: "salao.jpg", description: "Salão com mesas de madeira" },
  ];
  it("a foto descrita vem primeiro; sem nada em comum, lista vazia", () => {
    expect(searchMedia(rows, "a foto dos amigos dividindo burger e batata na mesa, a vista de cima")[0].id).toBe(2);
    expect(searchMedia(rows, "milkshake de morango")).toEqual([]);
  });
});

describe("A2: link do perfil é absoluto", () => {
  it("usa o APP_URL; sem base pública, null (o modelo não inventa domínio)", () => {
    expect(appLink("/configuracoes?aba=perfil", { APP_URL: "https://boca.app/" })).toBe("https://boca.app/configuracoes?aba=perfil");
    expect(appLink("/x", { SITE_URL: "http://localhost:3000" })).toBe("http://localhost:3000/x");
    expect(appLink("/x", {})).toBeNull();
  });
});

describe("G1: conferência do enquadramento da troca de fundo (sem IA)", () => {
  /** Cena com "produto" (disco com detalhes) em (cx, cy) de raio r sobre um fundo liso de cor `bg`. */
  function scene(cx: number, cy: number, r: number, bg: number): Rgba {
    const w = 192, h = 128;
    const data = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const s = (y * w + x) * 4;
        const d = Math.hypot(x - cx, y - cy);
        const v = d < r ? (Math.floor((x - cx + r) / 6) % 2 ? 220 : 60) + (d < r * 0.5 ? -30 : 0) : bg;
        data[s] = data[s + 1] = data[s + 2] = v;
        data[s + 3] = 255;
      }
    return { data, width: w, height: h };
  }
  it("mesmo produto no mesmo lugar com outro fundo passa; produto menor e deslocado reprova", () => {
    const orig = scene(80, 64, 40, 120);
    expect(framingCheck(orig, scene(80, 64, 40, 170)).ok).toBe(true);
    expect(framingCheck(orig, scene(100, 64, 32, 120)).ok).toBe(false);
    expect(framingCheck(orig, autoFix(orig).image).ok).toBe(true);
  });
});
