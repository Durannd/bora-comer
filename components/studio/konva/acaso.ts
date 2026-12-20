/** Sorteio com semente (mulberry32): mesmo número, mesmo desenho. */
export function mulberry(semente: number) {
  let a = (semente * 2654435761 + 12345) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
