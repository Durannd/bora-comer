// Por que este post, em uma linha que qualquer pessoa entende. Sai do MESMO dado do dossiê que o roteiro usou
// (posts.rationaleData.dado, texto exato de um fato de lib/dossie). Sem dado, ou dado que não dá para dizer
// de forma simples: sem linha. Puro.

const KIND: Record<string, string> = { reel: "vídeos", carrossel: "posts com várias fotos", foto: "posts de foto" };

export function plainReason(post: { format: string; scheduledFor: number; rationaleData?: { dado: string } }): string | null {
  const dado = post.rationaleData?.dado?.trim() ?? "";
  if (!dado) return null;
  const format = /^(Reel|carrossel|foto) tem .+ o (alcance|\S+) de /.exec(dado);
  if (format) {
    if (format[1].toLowerCase() !== post.format) return null;
    return `Seus ${KIND[post.format]} costumam ${format[2] === "alcance" ? "ser mais vistos" : "receber mais curtidas e comentários"}.`;
  }
  const hours = /mais curtidas e comentários às (.+)$/.exec(dado);
  if (hours) {
    const hour = new Date(post.scheduledFor - 3 * 3600000).getUTCHours();
    if (![...hours[1].matchAll(/(\d{1,2})h/g)].some((h) => Number(h[1]) === hour)) return null;
    return `Seus posts das ${hour}h costumam receber mais curtidas e comentários.`;
  }
  const praise = /^(\d+) avaliaç(?:ão elogia|ões elogiam) o (.+)$/.exec(dado);
  if (praise) return `Seus clientes elogiam isto nas avaliações: ${praise[2]}.`;
  const trend = /^"([^"]+)" está em alta agora/.exec(dado);
  if (trend) return `Esse assunto está em alta agora: ${trend[1]}.`;
  const asked = /quando perguntam "([^"]+)"/.exec(dado);
  if (asked) return `Esse post ajuda você a aparecer para quem pergunta “${asked[1]}”.`;
  return null;
}
