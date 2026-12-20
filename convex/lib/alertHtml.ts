// E-mail do alerta de avaliação negativa. Puro e testável: escapa todo texto vindo de avaliação (XSS por
// e-mail) e corta o trecho em 200 caracteres. O botão leva ao app (login exigido); o e-mail não aprova nada.
import { corta } from "./text";

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

export function snippet(text: string, max = 200): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = corta(clean, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}…`;
}

export type AlertEmailItem = { source: string; rating?: number; author: string; text: string; draft?: string; signalId: string };

const SOURCE: Record<string, string> = { google: "Google", ifood: "iFood", instagram: "Instagram", reclameaqui: "Reclame Aqui" };
const label = (s: string) => SOURCE[s] ?? s;

export function alertSubject(businessName: string, items: AlertEmailItem[]): string {
  if (items.length > 1) return `${businessName}: ${items.length} avaliações negativas novas`;
  const i = items[0];
  return typeof i?.rating === "number"
    ? `${businessName}: nova avaliação ${i.rating}★ no ${label(i.source)}`
    : `${businessName}: nova reclamação no ${label(i?.source ?? "")}`;
}

export function alertHtml(input: { businessName: string; items: AlertEmailItem[]; appUrl: string; isExample?: boolean }): string {
  const base = input.appUrl.replace(/\/$/, "");
  const blocks = input.items
    .map((i) => {
      const href = `${base}/escuta?sinal=${encodeURIComponent(i.signalId)}`;
      const stars = typeof i.rating === "number" ? ` · ${i.rating}★` : "";
      return `<div style="border:1px solid #eee;border-radius:12px;padding:14px;margin:12px 0">
<p style="margin:0 0 6px;font-size:12px;color:#777">${esc(label(i.source))}${stars} · ${esc(i.author)}</p>
<p style="margin:0 0 10px;font-size:15px">“${esc(snippet(i.text))}”</p>
${i.draft ? `<p style="margin:0 0 4px;font-size:12px;color:#777">Resposta que a Lia já escreveu:</p><p style="margin:0 0 12px;background:#fff7e6;border-left:4px solid #d69e2e;padding:8px 10px;font-size:14px">${esc(snippet(i.draft, 400))}</p>` : ""}
<a href="${esc(href)}" style="display:inline-block;background:#2f7d4f;color:#fff;text-decoration:none;padding:10px 16px;border-radius:999px;font-size:14px">Aprovar resposta</a>
</div>`;
    })
    .join("");
  return `<!doctype html><html><body style="font-family:Arial,sans-serif;background:#faf6f1;padding:24px;color:#2b1d14">
<div style="max-width:560px;margin:auto;background:#fff;border-radius:14px;padding:28px">
<p style="font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#c2410c;margin:0">Ravi · alerta${input.isExample ? " · exemplo" : ""}</p>
<h1 style="font-size:20px;margin:6px 0 4px">${esc(input.businessName)}</h1>
<p style="margin:0;color:#555">${input.items.length > 1 ? `${input.items.length} avaliações negativas chegaram.` : "Chegou uma avaliação negativa."} Responder em poucas horas muda a percepção de quem lê.</p>
${blocks}
<p style="font-size:11px;color:#999;margin-top:18px">O botão abre o app (é preciso entrar na sua conta). Nada é publicado sem a sua aprovação. Para parar estes e-mails, desligue o alerta em Avaliações.</p>
</div></body></html>`;
}
