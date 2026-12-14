// Nutrição dos seguidores: série semanal de conteúdo em funil, montada a partir do dossiê.
// descoberta (tendência) → educação (benchmark/IA) → prova social (avaliações) → oferta (link /r/ rastreado).
import type { Dossie } from "./dossie";
import { plural } from "../../lib/plural";
import { isFoodNiche } from "./niche";
import { cutWords } from "./text";

export type Etapa = "descoberta" | "educacao" | "prova_social" | "oferta";
export const ETAPAS: Etapa[] = ["descoberta", "educacao", "prova_social", "oferta"];
export const ETAPA_LABEL: Record<Etapa, string> = {
  descoberta: "Descoberta",
  educacao: "Educação",
  prova_social: "O que os clientes dizem",
  oferta: "Chamado para o WhatsApp",
};

export type NurtureItem = {
  etapa: Etapa;
  kind: "conteudo";
  title: string;
  detail: string;
  priority: number;
  dueLabel: string;
  steps: string[];
  estMinutes: number;
  why: string;
  expectedImpact: string;
};

/** Os 4 posts da semana. Sem promessa comercial: a oferta é "peça pelo WhatsApp" com link rastreado. */
// A8: o texto segue o nicho (comida: prato, pedir; resto: produto/serviço, falar/agendar). Sem nicho, comida.
export function nurtureSeries(d: Dossie, business: { name: string; menuHighlights: string[]; niche?: string }): NurtureItem[] {
  const food = business.niche === undefined || isFoodNiche(business.niche);
  const destaque = business.menuHighlights[0];
  const prato = destaque ?? (food ? "carro-chefe da casa" : "seu carro-chefe");
  const doPrato = `do ${prato}`;
  const oPrato = `o ${prato}`;
  const feito = food ? "sendo feito" : "sendo preparado";
  const comoPedir = food ? "prato, bairro, como pedir" : "o que você oferece, bairro, como falar com você";
  const fotoCitada = food ? "a foto do prato citado" : "uma foto do que foi elogiado";
  const chamado = food ? `peça ${oPrato} pelo WhatsApp` : `fale sobre ${oPrato} pelo WhatsApp`;
  const pedir = food ? "pedir" : "chamar no WhatsApp";
  const trend = d.tendencias[0];
  const pergunta = d.visibilidade?.perguntasSemMarca[0];
  const elogio = d.avaliacoes.elogios[0];
  const fmt = d.instagram?.melhorFormato;
  const fmtHint = fmt ? ` em ${fmt.format === "reel" ? "Reel" : fmt.format} (rende ${String(fmt.ratio).replace(".", ",")}x na sua página)` : "";
  const b = d.benchmarks;
  const top = d.links.top[0];
  return [
    {
      etapa: "descoberta",
      kind: "conteudo",
      title: trend ? cutWords(`Série 1/4 · Descoberta: ${trend.label}`, 90) : cutWords(`Série 1/4 · Descoberta: bastidor ${doPrato}`, 90),
      detail: `${trend ? trend.angle : `Mostre ${oPrato} ${feito}, do jeito real`}${fmtHint}. Objetivo: chegar em quem ainda não segue.`,
      priority: 3,
      dueLabel: "segunda",
      steps: ["Escolher as fotos/vídeos na biblioteca", "Pedir o roteiro para a Nina", "Aprovar em Posts"],
      estMinutes: 15,
      why: trend ? "Assunto em alta agora" : "Conteúdo de bastidor atrai quem ainda não conhece a casa",
      expectedImpact: "Mais alcance fora da base de seguidores",
    },
    {
      etapa: "educacao",
      kind: "conteudo",
      title: pergunta ? cutWords(`Série 2/4 · Educação: responder "${pergunta.question}"`, 90) : cutWords(`Série 2/4 · Educação: por que ${oPrato} é diferente`, 90),
      detail: pergunta
        ? `As IAs não citam ${business.name} nessa pergunta. Um post/FAQ com a resposta clara (${comoPedir}) ajuda a virar referência.`
        : `Explique ${food ? "o preparo" : "o cuidado"} e o que faz ${oPrato} ser assim${b.postsPorSemanaConcorrentes ? `; os concorrentes postam ${String(b.postsPorSemanaConcorrentes).replace(".", ",")}x por semana` : ""}.`,
      priority: 3,
      dueLabel: "quarta",
      steps: ["Pedir à Nina o post que responde a pergunta", "Conferir se a resposta é verdadeira", "Aprovar em Posts"],
      estMinutes: 15,
      why: pergunta ? cutWords(`A Vera mediu: a IA não cita a casa em "${pergunta.question}"`, 220) : "Seguidor que entende o produto compra com mais confiança",
      expectedImpact: `Seguidor mais perto de ${pedir}; mais chance de aparecer nas respostas de IA`,
    },
    {
      etapa: "prova_social",
      kind: "conteudo",
      title: elogio ? cutWords(`Série 3/4 · O que os clientes dizem: elogios ao ${elogio.tema}`, 90) : "Série 3/4 · O que os clientes dizem",
      detail: `Use avaliações reais (com autorização, sem editar o sentido) sobre ${elogio ? `o ${elogio.tema}` : "a casa"}, com ${fotoCitada}.`,
      priority: 3,
      dueLabel: "sexta",
      steps: ["Escolher 2 a 3 avaliações reais em Avaliações", "Pedir o carrossel para a Nina", "Aprovar em Posts"],
      estMinutes: 15,
      why: elogio ? `${plural(elogio.count, "avaliação elogia", "avaliações elogiam")} o ${elogio.tema}` : "Opinião de cliente convence mais que a da casa",
      expectedImpact: "Mais confiança de quem está decidindo",
    },
    {
      etapa: "oferta",
      kind: "conteudo",
      title: cutWords(`Série 4/4 · Chamado: ${chamado}`, 90),
      detail: `Fecha a semana com um chamado direto para ${pedir}, usando o link rastreado /r/. Assim dá para ver quantos clientes vieram da série.`,
      priority: 4,
      dueLabel: "sábado",
      steps: ["Gerar o link rastreado desta ação", "Pedir o post para a Nina com o link", "Aprovar em Posts"],
      estMinutes: 10,
      why: top ? cutWords(`"${top.label}" já levou ${plural(top.clicks, "clique", "cliques")} no WhatsApp em 30 dias`, 220) : food ? "Sem chamado claro, o seguidor nutrido não vira pedido" : "Sem chamado claro, o seguidor nutrido não vira cliente",
      expectedImpact: "Cliques reais no WhatsApp, medidos pelo link /r/",
    },
  ];
}
