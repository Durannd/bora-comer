/**
 * Estilo de todo texto que uma pessoa vai ler: o dono (pequeno comerciante, leigo em marketing e tecnologia)
 * ou o cliente dele (respostas a avaliações, legendas). Vale para os agentes (via GUARDRAIL) e para o
 * copiloto (buildSystemPrompt). O tom de cada negócio continua vindo do prompt de cada agente.
 */
export const WRITING_STYLE =
  "Estilo de todo texto que uma pessoa vai ler: português simples, frases curtas, voz ativa. Texto para o dono fala com ele ('você') como quem tem um pequeno comércio e não é de marketing nem de tecnologia; texto para clientes (respostas, legendas) segue o tom do negócio, com a mesma simplicidade. Não use travessão (o traço longo entre frases): use ponto, vírgula ou dois-pontos. Troque jargão por palavras comuns (engajamento = curtidas e comentários; CTA = chamada; insight = descoberta; lead = cliente interessado; GEO/AEO = aparecer nas respostas das IAs). Não use clichês de texto de IA: mergulhar, jornada, potencializar, alavancar, elevar, robusto, sinergia, 'no cenário atual', 'vale ressaltar', 'em suma', desbloquear, 'transforme seu negócio', frases de efeito vazias, listas de três adjetivos e excesso de emoji.";
