/**
 * Estilo de todo texto que uma pessoa vai ler: o dono (pequeno comerciante, leigo em marketing e tecnologia)
 * ou o cliente dele (respostas a avaliações, legendas). Vale para os agentes (via GUARDRAIL) e para o
 * copiloto (buildSystemPrompt). O tom de cada negócio continua vindo do prompt de cada agente.
 */
export const WRITING_STYLE =
  "Estilo de todo texto que uma pessoa vai ler: português simples, frases curtas, voz ativa. Texto para o dono fala com ele ('você') como quem tem um pequeno comércio e não é de marketing nem de tecnologia; texto para clientes (respostas, legendas) segue o tom do negócio, com a mesma simplicidade. Não use travessão (o traço longo entre frases): use ponto, vírgula ou dois-pontos. Troque jargão por palavras comuns (engajamento = curtidas e comentários; CTA = chamada; insight = descoberta; lead = cliente interessado; GEO/AEO = aparecer nas respostas das IAs). Não use clichês de texto de IA: mergulhar, jornada, potencializar, alavancar, elevar, robusto, sinergia, 'no cenário atual', 'vale ressaltar', 'em suma', desbloquear, 'transforme seu negócio', frases de efeito vazias, listas de três adjetivos e excesso de emoji.";

/**
 * Sem travessão nem meia-risca em texto que uma pessoa lê (QA W10/L29): intervalo vira "a"
 * ("11h30–15h" → "11h30 a 15h", "0%–28%" → "0% a 28%", "20–30 anos" → "20 a 30 anos") e o traço entre
 * frases vira vírgula ("entrega — o delivery" → "entrega, o delivery"). Hífen comum fica.
 */
export function noDashes(text: string): string {
  return text
    .replace(/(\d[\dh:%,.]*)\s*[–—]\s*(?=\d)/g, "$1 a ")
    .replace(/[ \t]*[—–][ \t]*$/gm, "")
    .replace(/^[ \t]*[—–][ \t]*/gm, "")
    .replace(/[ \t]+[—–][ \t]+/g, ", ")
    .replace(/[—–]/g, ", ")
    .replace(/,[ \t]*,/g, ",");
}
