// M13: aviso que cai no e-mail (fora da janela de 24 h do WhatsApp) não pode mandar "tocar no botão" nem
// "me dizer": o e-mail não tem botão nem resposta. Tira as frases de conversa e aponta o link do app. Puro.

// Frases de chat: pedem botão, resposta ou um comando dito ao Assistente.
const CHAT_ONLY =
  /\b(toque|toca|tocar)\b|bot(ão|ões|oes)\b|\bme (diga|diz|peça|pede|fala|responda)\b|é só me dizer|e so me dizer|\bresponda (aqui|com)\b|quer mudar algo\?/i;

const sentences = (line: string) => line.split(/(?<=[.!?])\s+/);

/** Texto do aviso sem as frases que só fazem sentido no chat. Linha que fica vazia sai. */
export function emailNoticeText(text: string): string {
  const out = text
    .split("\n")
    .flatMap((line) => {
      if (!line.trim()) return [""];
      const kept = sentences(line)
        .filter((s) => !CHAT_ONLY.test(s))
        .join(" ")
        .trim();
      return kept ? [kept] : [];
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  // Aviso que era só "toque em…": o e-mail diz que há algo esperando no app.
  return out || "Tem uma novidade esperando por você no app.";
}

/** Onde o e-mail leva: o post (Posts) quando o aviso é de um post; senão a Hoje (negócio simples: sempre Posts). */
export function emailNoticeLink(appUrl: string, postId?: string, simple = false): { href: string; label: string } {
  const base = appUrl.replace(/\/+$/, "");
  return postId || simple ? { href: `${base}/estudio`, label: "Abrir em Posts" } : { href: `${base}/`, label: "Abrir o app" };
}
