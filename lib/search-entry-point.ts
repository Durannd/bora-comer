// Bloco "Sugestões de pesquisa do Google" (search entry point do grounding). Às vezes o Google devolve só o
// <style> e um carrossel vazio: aí o bloco aparecia em branco. Só mostramos quando há sugestão de verdade.

/** Há ao menos uma sugestão clicável (link com texto) depois de tirar <style> e <script>? */
export function hasSearchSuggestions(html: string | null | undefined): boolean {
  if (!html) return false;
  const body = html.replace(/<style[\s\S]*?<\/style>/gi, "").replace(/<script[\s\S]*?<\/script>/gi, "");
  for (const m of body.matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)) {
    if (m[1].replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim()) return true;
  }
  return false;
}
