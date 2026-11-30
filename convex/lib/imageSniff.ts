// Tipo REAL de uma imagem pelos bytes do começo (o content-type do upload vem da extensão e mente: um .txt
// renomeado para .png chega como image/png) e o tamanho em pixels, sem decodificar. Puro: roda no runtime
// padrão do Convex (logo da Identidade da Casa, material baixado do Instagram).

export type SniffedImage = { mime: "image/jpeg" | "image/png" | "image/webp" | "image/gif" | "image/heic"; width?: number; height?: number };

const ascii = (b: Uint8Array, at: number, len: number) => String.fromCharCode(...b.subarray(at, at + len));
const u16be = (b: Uint8Array, at: number) => (b[at] << 8) | b[at + 1];
const u32be = (b: Uint8Array, at: number) => ((b[at] << 24) >>> 0) + (b[at + 1] << 16) + (b[at + 2] << 8) + b[at + 3];
const u16le = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8);
const u24le = (b: Uint8Array, at: number) => b[at] | (b[at + 1] << 8) | (b[at + 2] << 16);

function jpegSize(b: Uint8Array): { width: number; height: number } | undefined {
  let i = 2;
  while (i + 9 < b.length) {
    if (b[i] !== 0xff) {
      i++;
      continue;
    }
    const marker = b[i + 1];
    if (marker === 0xff) {
      i++;
      continue;
    }
    // SOF0..SOF15 (menos DHT 0xC4, JPG 0xC8 e DAC 0xCC): altura e largura do quadro.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc)
      return { height: u16be(b, i + 5), width: u16be(b, i + 7) };
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      i += 2;
      continue;
    }
    i += 2 + u16be(b, i + 2);
  }
  return undefined;
}

/** Imagem de verdade (JPEG, PNG, WebP, GIF ou HEIC) e, quando dá, o tamanho; null se não for imagem. */
export function sniffImage(bytes: Uint8Array): SniffedImage | null {
  const b = bytes;
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mime: "image/jpeg", ...jpegSize(b) };
  if (b[0] === 0x89 && ascii(b, 1, 3) === "PNG" && b[4] === 0x0d && b[5] === 0x0a) {
    return b.length >= 24 && ascii(b, 12, 4) === "IHDR" ? { mime: "image/png", width: u32be(b, 16), height: u32be(b, 20) } : { mime: "image/png" };
  }
  if (ascii(b, 0, 6) === "GIF87a" || ascii(b, 0, 6) === "GIF89a") return { mime: "image/gif", width: u16le(b, 6), height: u16le(b, 8) };
  if (ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 4) === "WEBP") {
    const kind = b.length >= 30 ? ascii(b, 12, 4) : "";
    if (kind === "VP8X") return { mime: "image/webp", width: u24le(b, 24) + 1, height: u24le(b, 27) + 1 };
    if (kind === "VP8L" && b[20] === 0x2f) {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { mime: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
    if (kind === "VP8 ") return { mime: "image/webp", width: u16le(b, 26) & 0x3fff, height: u16le(b, 28) & 0x3fff };
    return { mime: "image/webp" };
  }
  // ISO BMFF (…ftypheic / mif1 / heix): foto do iPhone. É imagem, mas o navegador (fora o Safari) não abre.
  if (ascii(b, 4, 4) === "ftyp" && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(ascii(b, 8, 4))) return { mime: "image/heic" };
  return null;
}

/** Lado menor abaixo do qual a logo borra na capa do carrossel e no fim do Reel. */
export const LOGO_MIN_SIDE = 200;
