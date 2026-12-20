// Biblioteca da demo poluída por testes (QA L14): fotos de evento/escritório fora do nicho e duplicatas
// ("IMG_5908 2.heic" e "IMG_5908 2 (1).heic"). Puro: decide o que sugerir tirar; quem aplica é o ops
// seed.cleanDemoLibraryOps (exige ADMIN_TOKEN, simula por padrão e só marca `excluded`, sem apagar).

import { corta } from "./text";

export type NoiseMedia = {
  _id: string;
  filename?: string;
  description?: string;
  contentType?: string;
  publicPath?: string;
  uploaderUserId?: string;
  excluded?: boolean;
  _creationTime: number;
};

// Fora do nicho de comida: material de evento de tecnologia, escritório, crachás.
// QA S-20: foto de grupo posando em evento (a Nina usou "evento lotado" como cena de carrossel de smash).
const OFF_NICHE =
  /hackathon|crach[aá]s?|escrit[oó]rio|em volta de um computador|notebook e material promocional|evento corporativo|grupo (grande|numeroso) de pessoas|pessoas (reunidas|posando) em um evento|posando para (a )?foto em (um )?evento/i;
// HEIC (iPhone) subido antes da conversão no envio: o Chrome não mostra (miniatura quebrada) e o Instagram não aceita.
const HEIC = /\.hei[cf]$/i;

const normDesc = (s: string | undefined) =>
  corta((s ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim(), 60);

/** Por que sugerir tirar da biblioteca (ou null). Foto do banco de imagens da demo nunca entra. */
export function libraryNoise(rows: NoiseMedia[]): Array<{ id: string; filename: string; reason: string }> {
  const own = rows.filter((m) => !m.publicPath && !m.excluded).sort((a, b) => a._creationTime - b._creationTime);
  const out: Array<{ id: string; filename: string; reason: string }> = [];
  const seen = new Map<string, string>();
  for (const m of own) {
    const filename = m.filename ?? "";
    if (OFF_NICHE.test(`${m.description ?? ""} ${filename}`)) {
      out.push({ id: m._id, filename, reason: "fora do nicho (evento de tecnologia/escritório)" });
      continue;
    }
    if (HEIC.test(filename) || /^image\/hei[cf]/i.test(m.contentType ?? "")) {
      out.push({ id: m._id, filename, reason: "HEIC: o navegador não mostra e o Instagram não aceita" });
      continue;
    }
    const key = normDesc(m.description);
    const first = key ? seen.get(key) : undefined;
    if (first) out.push({ id: m._id, filename, reason: `duplicata de ${first}` });
    else if (key) seen.set(key, filename || m._id);
  }
  return out;
}
