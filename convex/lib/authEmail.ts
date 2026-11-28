// E-mail do link mágico (pt-BR, sem imagens externas).
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export function magicLinkHtml(url: string, minutes: number): string {
  const href = esc(url);
  return `<!doctype html><html lang="pt-BR"><body style="margin:0;background:#f6f1e7;font-family:Arial,Helvetica,sans-serif;color:#1f1a14">
<div style="max-width:480px;margin:0 auto;padding:32px 24px">
<h1 style="font-size:22px;margin:0 0 12px">Entrar no Boca a Boca</h1>
<p style="font-size:15px;line-height:1.5;margin:0 0 20px">Clique no botão abaixo para entrar. O link vale por ${minutes} minutos e só funciona uma vez.</p>
<p style="margin:0 0 24px"><a href="${href}" style="display:inline-block;background:#d9541e;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:bold">Entrar agora</a></p>
<p style="font-size:13px;line-height:1.5;color:#6b6259;margin:0">Se você não pediu este e-mail, pode ignorar — ninguém entra na sua conta sem clicar no link.</p>
</div></body></html>`;
}

export function magicLinkText(url: string, minutes: number): string {
  return `Entrar no Boca a Boca\n\nAbra este link para entrar (vale por ${minutes} minutos e só funciona uma vez):\n${url}\n\nSe você não pediu este e-mail, pode ignorar.`;
}
