// Minigráfico dos indicadores: caminho SVG normalizado para a caixa (puro, testável).
/** Pontos do minigráfico normalizados para a caixa (puro, testável). */
export function sparkPath(values: number[], width = 96, height = 28): string {
  const pts = values.filter((v) => Number.isFinite(v));
  if (pts.length < 2) return "";
  const min = Math.min(...pts);
  const span = Math.max(...pts) - min || 1;
  const step = width / (pts.length - 1);
  return pts
    .map((v, i) => `${i ? "L" : "M"}${(i * step).toFixed(1)} ${(height - 2 - ((v - min) / span) * (height - 4)).toFixed(1)}`)
    .join(" ");
}
