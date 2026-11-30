// Link do Google Maps colado pelo dono no cadastro (quando não há busca no Google). Só hosts do Google
// Maps, sempre https; qualquer outra coisa: null.
const MAPS_HOSTS = [/^maps\.app\.goo\.gl$/, /^goo\.gl$/, /^g\.page$/, /^maps\.google\.com(\.br)?$/, /^(www\.)?google\.com(\.br)?$/];

export function mapsLinkOf(raw: string): string | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  if (!MAPS_HOSTS.some((re) => re.test(host))) return null;
  // google.com e goo.gl só valem com caminho de mapa.
  if (/google\.com/.test(host) && !host.startsWith("maps.") && !url.pathname.startsWith("/maps")) return null;
  if (host === "goo.gl" && !url.pathname.startsWith("/maps")) return null;
  url.protocol = "https:";
  const out = url.toString();
  return out.length <= 500 ? out : null;
}
