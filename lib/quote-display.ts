export type EndpointDisplayToken = { text: string; href?: string };

export function endpointDisplayTokens(endpoint: string): EndpointDisplayToken[] {
  const tokens: EndpointDisplayToken[] = [];
  for (const piece of endpoint.split(/(\s+\|\s+)/)) {
    if (!piece) continue;
    const match = /https:\/\/\S+/.exec(piece);
    if (!match) {
      tokens.push({ text: piece });
      continue;
    }
    const rawUrl = match[0].replace(/[.,;)]+$/, "");
    try {
      const parsed = new URL(rawUrl);
      if (parsed.protocol !== "https:") throw new Error("protocolo inválido");
    } catch {
      tokens.push({ text: piece });
      continue;
    }
    const before = piece.slice(0, match.index);
    const after = piece.slice(match.index + rawUrl.length);
    if (before) tokens.push({ text: before });
    tokens.push({ text: rawUrl, href: rawUrl });
    if (after) tokens.push({ text: after });
  }
  return tokens;
}
