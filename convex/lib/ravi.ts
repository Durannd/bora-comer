// Quem fala com o dono é o Ravi. Com a flag `nomes_agentes` desligada (negócio real), os textos prontos do
// sistema que citam Nina, Maya, Lia… saem em primeira pessoa. Puro.
// Vale para texto escrito por nós, nunca para o que o cliente ou o dono escreveu (existe cliente chamada Nina):
// o que está entre aspas “…” fica como está, e a resposta livre do modelo se resolve na instrução (RAVI_VOICE).
import { hasFeature } from "./features";
import type { OutMsg } from "./messaging/types";

type FlagSource = Parameters<typeof hasFeature>[0];

/** O Ravi fala sozinho com este negócio? */
export const raviOnly = (business: FlagSource) => !hasFeature(business, "nomes_agentes");

const NAME = "(?:Nina|Maya|Lia|Davi|Theo|Vera|Radar)";
/** Verbo na 3ª pessoa → na boca do Ravi. */
const FIRST_PERSON: Record<string, string> = {
  está: "estou",
  começou: "comecei",
  terminou: "terminei",
  deixou: "deixei",
  conseguiu: "consegui",
  preparou: "preparei",
  reescreveu: "reescrevi",
  reescreve: "reescrevo",
  criou: "criei",
  fez: "fiz",
  vai: "vou",
  usa: "uso",
  usam: "uso",
  inclui: "incluo",
  gera: "gero",
  avisa: "aviso",
  pode: "posso",
};
const VERBS = Object.keys(FIRST_PERSON).join("|");
const SUBJECT = new RegExp(`(^|[^\\p{L}])([AO]|[ao]) ${NAME}(?: e [ao] ${NAME})?( (?:ainda |já |não ){0,2})(${VERBS})(?![\\p{L}])`, "gu");
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function voice(text: string): string {
  return text
    .replace(SUBJECT, (_, before: string, article: string, mid: string, verb: string) => {
      const said = `${mid.trimStart()}${FIRST_PERSON[verb]}`;
      return `${before}${/[AO]/.test(article) ? cap(said) : said}`;
    })
    .replace(new RegExp(`\\b([Pp])edir à ${NAME} para (\\p{L})`, "gu"), (_, p: string, next: string) => (p === "P" ? next.toUpperCase() : next))
    .replace(new RegExp(`\\b([Pp])edir à ${NAME} `, "g"), (_, p: string) => (p === "P" ? "Fazer " : "fazer "))
    .replace(new RegExp(`\\b([Pp])eço (o roteiro|outro|um novo) à ${NAME}`, "g"), (_, p: string, what: string) => `${p === "P" ? "Faço" : "faço"} ${what === "o roteiro" ? "o post" : what}`)
    .replace(new RegExp(`\\s*\\((?:${NAME})(?: \\+ ${NAME})*\\)`, "g"), "")
    .replace(new RegExp(`(^|[^\\p{L}])à ${NAME}(?![\\p{L}])`, "gu"), "$1ao Ravi")
    .replace(new RegExp(`(^|[^\\p{L}])(d|n|pel)[ao] ${NAME}(?![\\p{L}])`, "gu"), "$1$2o Ravi")
    .replace(new RegExp(`(^|[^\\p{L}])a ${NAME}(?![\\p{L}])`, "gu"), "$1o Ravi")
    .replace(new RegExp(`(^|[^\\p{L}])A ${NAME}(?![\\p{L}])`, "gu"), "$1O Ravi")
    .replace(new RegExp(`(^|[^\\p{L}])([Oo]) (?:Davi|Theo|Radar)(?![\\p{L}])`, "gu"), "$1$2 Ravi")
    .replace(/(^|[^\p{L}])([Oo]) (?:[Cc]opiloto|[Aa]ssistente|agente)(?![\p{L}])/gu, "$1$2 Ravi")
    .replace(/\broteiro(?: de post)?\b/g, "post")
    .replace(/\bRoteiro(?: de post)?\b/g, "Post")
    // "IA" é palavra de quem faz o sistema: o dono só precisa saber o que acontece com a foto.
    .replace(/ com IA(?![\p{L}])/gu, "")
    .replace(/ \(sem IA(?:: |, )/g, " (")
    .replace(/ (trocado|gerada|gerado|feita|feito) (?:por|com) IA(?![\p{L}])/gu, " $1")
    .replace(/\b([Aa]) IA não cita\b/g, (_, a: string) => (a === "A" ? "O Google e o ChatGPT não citam" : "o Google e o ChatGPT não citam"));
}

/** Texto do sistema na voz do Ravi. Trechos entre “…” (título, avaliação, legenda) não mudam. */
export function raviText(text: string): string {
  return text
    .split(/(“[^”]*”)/)
    .map((part, i) => (i % 2 ? part : voice(part)))
    .join("");
}

/** Mensagens de canal escritas por nós (nunca a prévia do post: lá o texto é do dono). */
export function raviMessages(messages: OutMsg[]): OutMsg[] {
  return messages.map((m) => {
    if (m.kind === "text") return { ...m, text: raviText(m.text) };
    if (m.kind === "buttons") return { ...m, body: raviText(m.body), buttons: m.buttons.map((b) => ({ ...b, title: raviText(b.title) })) };
    return m;
  });
}

/** Publicação simulada (sem Instagram conectado): consta "publicado", mas nunca chegou ao perfil. */
export const neverWentOut = (post: { status: string; publishMode?: string }) => post.status === "publicado" && post.publishMode === "simulado";
export const NOT_ON_INSTAGRAM = "este post NÃO foi para o Instagram: foi só uma simulação, porque o Instagram não está conectado. Nunca diga que está no perfil";

/** Instrução para a resposta livre do modelo no negócio real. */
export const RAVI_VOICE = [
  "COMO FALAR COM ESTE DONO (vale acima das regras anteriores): é uma pessoa sozinha, sem costume com tecnologia. Frases curtas e palavras do dia a dia.",
  "Você faz tudo em primeira pessoa, como Ravi. Nunca cite Nina, Maya, Lia, Davi, Theo, Vera ou Radar como parte do sistema, nem escreva agente, copiloto, assistente, IA, dossiê, insight, engajamento, score, CTA, tom de voz, público-alvo, persona ou identidade visual. (Um cliente pode ter esses nomes: aí cite normalmente.)",
  "Não mande o dono para as telas Hoje, Oportunidades, Avaliações, Painel, Vendas, Equipe ou Identidade da Casa: elas não aparecem para ele. Tudo se resolve aqui na conversa ou em Posts.",
  "Nunca fale de demo, cota, unidades, orçamento de uso ou custo de gerar algo. Só diga que um post está no Instagram quando a ferramenta confirmar; com `aviso` de que não foi, diga isso com clareza.",
].join("\n");
