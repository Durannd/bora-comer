// QA-T5/T10: o modelo às vezes escreve o cartão como marcação no corpo ("Posso seguir? <cartao_confirmacao>
// <acao>Aprovar post …</acao> </cartao_confirmacao>"), imitando a moldura <dados_nao_confiaveis> dos resultados.
// Cartão de verdade só sai da ferramenta (pendingAction). Esta é a limpeza única: o servidor aplica antes de
// gravar qualquer texto do Assistente (resposta, parcial do streaming, rótulo do cartão), o que cobre site,
// Telegram e WhatsApp; o site aplica de novo na tela (defesa extra para mensagens antigas).

const FORMAT_TAGS = new Set(["b", "i", "u", "s", "em", "strong", "code", "pre", "br", "a", "span"]);
// Nome de tag com acento ("<cartão_confirmação>") também: \w do JS é só ASCII.
const NAME = String.raw`[\p{L}_][\p{L}\p{N}_:.-]*`;
const BLOCK = new RegExp(String.raw`<(${NAME})(?:\s[^<>]{0,800})?>[\s\S]*?<\/\1\s*>`, "gu");
const TAG = new RegExp(String.raw`<\/?(${NAME})(?:\s[^<>]{0,800})?\/?>`, "gu");
// Tag cortada no fim (parcial do streaming ou resposta truncada): "… <cartao_confirm".
const TAIL = new RegExp(String.raw`<\/?${NAME}(?:\s[^<>]{0,800})?$`, "u");
// Abertura sem fechamento ainda (parcial): tudo depois dela é o "conteúdo do cartão" de mentira.
const OPEN = new RegExp(String.raw`<(${NAME})(?:\s[^<>]{0,800})?>`, "gu");

const HAS_TAG = new RegExp(String.raw`<\/?${NAME}`, "u");

const isFormat = (name: string) => FORMAT_TAGS.has(name.toLowerCase());

/** Desfaz os disfarces comuns da marcação: entidades HTML e sinais escapados com barra. */
function unmask(text: string): string {
  return text.replace(/&lt;/gi, "<").replace(/&gt;/gi, ">").replace(/\\([<>])/g, "$1");
}

/**
 * Tira a marcação interna do texto do modelo: bloco inteiro de tag inventada (com o conteúdo), tag solta,
 * tag cortada no fim e bloco de código que só carrega marcação. Tags de formatação (<b>, <i>…) ficam.
 * `partial`: texto ainda chegando; uma tag inventada aberta esconde o resto até fechar.
 */
export function stripInternalMarkup(text: string, opts: { partial?: boolean } = {}): string {
  if (!/[<&\\]/.test(text)) return text;
  let out = unmask(text);
  if (!out.includes("<")) return out;
  // ```xml <cartao>…</cartao> ``` (fechado ou ainda aberto no fim).
  out = out.replace(/```[\w-]*[ \t]*\n?([\s\S]*?)(?:```|$)/g, (m, body: string) => (HAS_TAG.test(body) ? " " : m));
  for (let i = 0; i < 3; i++) {
    const next = out.replace(BLOCK, (m, name: string) => (isFormat(name) ? m : " "));
    if (next === out) break;
    out = next;
  }
  if (opts.partial) {
    for (const m of out.matchAll(OPEN)) {
      if (isFormat(m[1])) continue;
      out = out.slice(0, m.index);
      break;
    }
  }
  out = out.replace(TAG, (m, name: string) => (isFormat(name) ? m : " ")).replace(TAIL, "");
  return out
    .replace(/[ \t]{2,}/g, " ")
    .replace(/ +([.,!?])/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n[ \t]+/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}
