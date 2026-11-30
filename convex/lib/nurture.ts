// Nutrição dos seguidores: série semanal de conteúdo em funil, montada a partir do dossiê.
// descoberta (tendência) → educação (benchmark/IA) → prova social (avaliações) → oferta (link /r/ rastreado).
import type { Dossie } from "./dossie";
import { plural } from "../../lib/plural";

export type Etapa = "descoberta" | "educacao" | "prova_social" | "oferta";
export const ETAPAS: Etapa[] = ["descoberta", "educacao", "prova_social", "oferta"];
export const ETAPA_LABEL: Record<Etapa, string> = {
  descoberta: "Descoberta",
  educacao: "Educação",
  prova_social: "O que os clientes dizem",
  oferta: "Chamado para pedir",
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
export function nurtureSeries(d: Dossie, business: { name: string; menuHighlights: string[] }): NurtureItem[] {
  const prato = business.menuHighlights[0] ?? "o carro-chefe da casa";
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
      title: trend ? `Série 1/4 · Descoberta: ${trend.label}`.slice(0, 90) : `Série 1/4 · Descoberta: bastidor do ${prato}`.slice(0, 90),
      detail: `${trend ? trend.angle : `Mostre o ${prato} sendo feito, do jeito real`}${fmtHint}. Objetivo: chegar em quem ainda não segue.`,
      priority: 3,
      dueLabel: "segunda",
      steps: ["Escolher as fotos/vídeos na biblioteca", "Pedir o roteiro para a Nina", "Aprovar em Posts"],
      estMinutes: 15,
      why: trend ? `Tendência ativa com força ${Math.round(trend.score * 100)}/100` : "Conteúdo de bastidor atrai quem ainda não conhece a casa",
      expectedImpact: "Mais alcance fora da base de seguidores",
    },
    {
      etapa: "educacao",
      kind: "conteudo",
      title: pergunta ? `Série 2/4 · Educação: responder "${pergunta.question}"`.slice(0, 90) : `Série 2/4 · Educação: por que o ${prato} é diferente`.slice(0, 90),
      detail: pergunta
        ? `As IAs não citam ${business.name} nessa pergunta. Um post/FAQ com a resposta clara (prato, bairro, como pedir) ajuda a virar referência.`
        : `Explique o preparo e o que faz o ${prato} ser assim${b.postsPorSemanaConcorrentes ? `; os concorrentes postam ${String(b.postsPorSemanaConcorrentes).replace(".", ",")}x por semana` : ""}.`,
      priority: 3,
      dueLabel: "quarta",
      steps: ["Pedir à Nina o post que responde a pergunta", "Conferir se a resposta é verdadeira", "Aprovar em Posts"],
      estMinutes: 15,
      why: pergunta ? `A Vera mediu: a IA não cita a casa em "${pergunta.question}"`.slice(0, 220) : "Seguidor que entende o produto compra com mais confiança",
      expectedImpact: "Seguidor mais perto de pedir; mais chance de aparecer nas respostas de IA",
    },
    {
      etapa: "prova_social",
      kind: "conteudo",
      title: elogio ? `Série 3/4 · O que os clientes dizem: elogios ao ${elogio.tema}`.slice(0, 90) : "Série 3/4 · O que os clientes dizem",
      detail: `Use avaliações reais (com autorização, sem editar o sentido) sobre ${elogio ? `o ${elogio.tema}` : "a casa"}, com a foto do prato citado.`,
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
      title: `Série 4/4 · Chamado: peça o ${prato} pelo WhatsApp`.slice(0, 90),
      detail: `Fecha a semana com um chamado direto para pedir, usando o link rastreado /r/. Assim dá para ver quantos clientes vieram da série.`,
      priority: 4,
      dueLabel: "sábado",
      steps: ["Gerar o link rastreado desta ação", "Pedir o post para a Nina com o link", "Aprovar em Posts"],
      estMinutes: 10,
      why: top ? `"${top.label}" já levou ${plural(top.clicks, "clique", "cliques")} no WhatsApp em 30 dias`.slice(0, 220) : "Sem chamado claro, o seguidor nutrido não vira pedido",
      expectedImpact: "Cliques reais no WhatsApp, medidos pelo link /r/",
    },
  ];
}
