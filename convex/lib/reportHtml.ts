// HTML do relatório semanal (e-mail). Puro para poder testar.
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** Status do post em português (nunca o id cru, como "aprovacao"). */
const POST_STATUS: Record<string, string> = {
  rascunho: "rascunho",
  aprovacao: "esperando sua aprovação",
  aprovado: "pronto para você postar",
  agendado: "agendado",
  publicando: "publicando",
  publicado: "publicado",
  rejeitado: "rejeitado",
};

/** Nota com vírgula e uma casa (sem depender do Intl do runtime). */
export const ratingLabel = (r: number) => r.toFixed(1).replace(".", ",");

export function reportHtml(input: {
  businessName: string;
  /** A9: a nota das telas (oficial do canal quando há leitura), já arredondada. Sem score 0 a 100. */
  rating: number | null;
  totalSignals: number;
  insights: Array<{ kind: string; title: string; detail: string }>;
  actions: Array<{ title: string; dueLabel: string }>;
  trends: Array<{ label: string; angle: string; deadline: number }>;
  posts: Array<{ title: string; status: string }>;
  appUrl: string;
}): string {
  const li = (items: string[]) =>
    items.length
      ? `<ul style="padding-left:18px;margin:8px 0">${items.join("")}</ul>`
      : `<p style="color:#777">Nada por aqui esta semana.</p>`;
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;background:#faf6f1;padding:24px;color:#2b1d14">
<div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;padding:28px">
<p style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#c2410c;margin:0">Ravi · resumo da semana</p>
<h1 style="font-size:22px;margin:6px 0 18px">${esc(input.businessName)}</h1>
<table style="width:100%;border-collapse:collapse;margin-bottom:18px"><tr>
<td style="background:#fff3e8;border-radius:10px;padding:12px;text-align:center"><b style="font-size:24px">${input.rating === null ? "—" : ratingLabel(input.rating)}</b><br><span style="font-size:12px">nota</span></td>
<td style="width:8px"></td>
<td style="background:#fff3e8;border-radius:10px;padding:12px;text-align:center"><b style="font-size:24px">${input.totalSignals}</b><br><span style="font-size:12px">avaliações e comentários lidos</span></td>
</tr></table>
<h2 style="font-size:16px">O que os clientes estão dizendo</h2>
${li(input.insights.slice(0, 4).map((i) => `<li><b>${esc(i.title)}</b>: ${esc(i.detail)}</li>`))}
<h2 style="font-size:16px">Seu plano desta semana</h2>
${li(input.actions.slice(0, 5).map((a) => `<li>${esc(a.title)} <span style="color:#c2410c">(${esc(a.dueLabel)})</span></li>`))}
<h2 style="font-size:16px">Tendências para surfar</h2>
${li(input.trends.slice(0, 3).map((t) => `<li><b>${esc(t.label)}</b>: ${esc(t.angle)} <span style="color:#777">· até ${new Date(t.deadline).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" })}</span></li>`))}
<h2 style="font-size:16px">Posts</h2>
${li(input.posts.slice(0, 5).map((p) => `<li>${esc(p.title)} · <i>${esc(POST_STATUS[p.status] ?? p.status)}</i></li>`))}
<p style="margin-top:22px"><a href="${esc(input.appUrl)}" style="background:#c2410c;color:#fff;padding:10px 16px;border-radius:8px;text-decoration:none">Abrir o app e aprovar</a></p>
</div></body></html>`;
}
