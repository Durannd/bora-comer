/**
 * L10 · Nome padrão de um personagem novo: "Personagem 2", "Personagem 3"… (o primeiro livre, contando os
 * que já existem). "Novo personagem" se confundia com o botão "+ Novo personagem".
 */
export function nextCharacterName(existing: string[]): string {
  const taken = new Set(existing.map((n) => n.trim().toLowerCase()));
  for (let n = existing.length + 1; ; n++) {
    const name = `Personagem ${n}`;
    if (!taken.has(name.toLowerCase())) return name;
  }
}
