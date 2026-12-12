// Degrau 2 da cascata do Assistente: perguntas muito frequentes, só de LEITURA, respondidas com os dados do
// negócio e sem chamar a IA. Lógica pura, sem banco; testado em tests/atalhos.test.ts.
//
// A regra é dura de propósito: a frase INTEIRA precisa estar no catálogo (a menos de um erro de digitação).
// Nada aqui muda dado. Negação, condição, duas intenções, data ou nome próprio não casam com o catálogo e a
// mensagem sobe para o modelo. Semelhança de sentido (embeddings) ficou de fora: "publica" e "não publica" ficam
// perto uma da outra, e o catálogo por regra cobre o volume de hoje.
import { helpFor } from "./copilotTools";
import type { Role } from "./permissions";

export type Atalho = "semana" | "fila" | "agenda" | "sem_resposta" | "avaliacoes" | "hoje" | "horario" | "ajuda";

/** Ferramentas de leitura de cada atalho: o papel é conferido em cada uma, como na conversa com o modelo. */
export const LEITURAS: Record<Atalho, readonly string[]> = {
  semana: ["comparar_periodos", "resumo_avaliacoes"],
  fila: ["posts_e_metricas"],
  agenda: ["posts_e_metricas"],
  sem_resposta: ["buscar_avaliacoes"],
  avaliacoes: ["buscar_avaliacoes"],
  hoje: ["posts_e_metricas", "buscar_avaliacoes", "plano_da_semana"],
  horario: ["melhores_horarios"],
  ajuda: [],
};

/** Argumentos da leitura (os mesmos que o modelo mandaria). */
export function argsDaLeitura(atalho: Atalho, tool: string): Record<string, unknown> {
  if (tool === "comparar_periodos") return { periodo: "semana" };
  if (tool === "buscar_avaliacoes") return atalho === "avaliacoes" ? { dias: 7, limite: 20 } : { sem_resposta: true, limite: 20 };
  if (tool === "plano_da_semana") return { status: "aberta", limite: 3 };
  if (tool === "posts_e_metricas") return { limite: 20 };
  return {};
}

// Frases já normalizadas (minúsculas, sem acento nem pontuação, "tá" e "está" iguais, "vc" = "voce").
const CATALOGO: Record<Atalho, readonly string[]> = {
  semana: [
    "como foi a semana", "como foi minha semana", "como foi a minha semana", "como ta a semana", "como ta minha semana", "como ta a minha semana",
    "como foi essa semana", "como ta essa semana", "como foi a nossa semana", "como andou a semana", "me diz como foi a semana", "me diz como ta a semana",
    "resumo da semana", "me da um resumo da semana", "me manda o resumo da semana", "numeros da semana", "me mostra os numeros da semana",
    "como tao meus numeros", "como tao os meus numeros", "como tao os numeros", "meus numeros", "quais sao meus numeros",
  ],
  fila: [
    "ver posts esperando meu ok", "posts esperando ok", "posts esperando meu ok", "posts pendentes", "tem post esperando meu ok", "tem post esperando aprovacao",
    "quais posts tao esperando meu ok", "quais posts tao esperando aprovacao", "o que tem pra aprovar", "o que tem pra eu aprovar", "tem algo pra eu aprovar",
    "tem alguma coisa pra aprovar", "tem post pra aprovar", "o que falta aprovar", "o que falta eu aprovar", "posts pra aprovar",
  ],
  agenda: [
    "quando sai o proximo post", "proximo post", "proximos posts", "quais sao os proximos posts", "quais os proximos posts", "me mostra os proximos posts",
    "o que tem agendado", "tem post agendado", "tem algum post agendado", "quais posts tao agendados", "posts agendados", "ver posts agendados",
    "quando sai post", "qual o proximo post", "qual e o proximo post",
  ],
  sem_resposta: [
    "avaliacoes sem resposta", "ver avaliacoes sem resposta", "tem avaliacao sem resposta", "tem alguma avaliacao sem resposta", "quais avaliacoes tao sem resposta",
    "quantas avaliacoes sem resposta", "quais avaliacoes faltam responder", "tem avaliacao pra responder", "me mostra as avaliacoes sem resposta",
  ],
  avaliacoes: [
    "ver avaliacoes novas", "avaliacoes novas", "tem avaliacao nova", "tem alguma avaliacao nova", "tem avaliacoes novas", "chegou avaliacao nova", "chegou alguma avaliacao",
    "me mostra as avaliacoes novas", "quais as avaliacoes novas",
  ],
  hoje: [
    "o que eu faco hoje", "o que faco hoje", "o que eu tenho que fazer hoje", "o que tem pra fazer hoje", "o que tem pra hoje", "pendencias", "minhas pendencias",
    "quais sao minhas pendencias", "quais as pendencias", "tem alguma pendencia", "tem pendencia", "o que ta pendente", "o que tem pendente", "o que falta fazer",
  ],
  horario: [
    "melhor horario pra postar", "qual o melhor horario pra postar", "qual e o melhor horario pra postar", "qual melhor horario pra postar", "que horas e melhor postar",
    "qual a melhor hora pra postar", "qual melhor hora pra postar", "melhor hora pra postar",
  ],
  ajuda: [
    "o que voce sabe fazer", "o que voce faz", "o que voce pode fazer", "o que da pra fazer aqui", "como voce funciona", "como voce pode me ajudar", "ajuda", "me ajuda",
    "o que eu posso pedir", "o que posso pedir", "o que posso te pedir",
  ],
};

/** Enfeites no começo e no fim que não mudam o pedido. "né" fica de fora: "não tem, né?" é outra conversa. */
const ENFEITE_INICIO = /^(?:oi|ola|opa|e ai|bom dia|boa tarde|boa noite|ravi|por favor|pf|entao|ei)\s+/;
const ENFEITE_FIM = /\s+(?:ravi|por favor|pf|pfv|ai|hein|viu|obrigado|obrigada)$/;

export function normalizar(texto: string): string {
  let t = texto
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .replace(/\b(?:vc|vcs|ce)\b/g, "voce")
    .replace(/\besta\b/g, "ta")
    .replace(/\b(?:estao|tam)\b/g, "tao")
    .replace(/\bpara\b/g, "pra")
    .replace(/\bq\b/g, "que")
    .replace(/\bhj\b/g, "hoje")
    .replace(/\s+/g, " ")
    .trim();
  for (let antes = ""; antes !== t; ) {
    antes = t;
    t = t.replace(ENFEITE_INICIO, "").replace(ENFEITE_FIM, "");
  }
  return t;
}

/**
 * Segunda trava, antes mesmo do catálogo: negação, condição, ressalva ou um verbo de ação na frase nunca usam
 * atalho, nem por um erro de digitação.
 */
const SOBE =
  /\b(?:n|nn|num|nao|nem|nunca|jamais|nada|ninguem|mas|porem|so|se|exceto|menos|caso|quando der|depois|antes|senao|publi\w*|post[ae]r?|aprov[ae]|aprovar?|apag\w*|cancel\w*|agend[ae]|agendar|reagend\w*|rejeit\w*|respond[ae]|edit\w*|troc\w*|mud\w*|tir[ae]r?|cri[ae]r?|faz|faca)\b/;
/** As frases do catálogo que usam um desses termos como pergunta ("o que tem pra aprovar"). Só casam exatas. */
const FRASES = new Map<string, Atalho>(
  (Object.entries(CATALOGO) as Array<[Atalho, readonly string[]]>).flatMap(([k, fs]) => fs.map((f) => [f, k] as [string, Atalho])),
);

/** Distância de edição até 1 (uma letra trocada, a mais, a menos, ou duas vizinhas invertidas). */
function quaseIgual(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const ra = a.slice(i);
  const rb = b.slice(i);
  return (
    ra.slice(1) === rb.slice(1) ||
    ra === rb.slice(1) ||
    ra.slice(1) === rb ||
    (ra[0] === rb[1] && ra[1] === rb[0] && ra.slice(2) === rb.slice(2))
  );
}

/** A pergunta de leitura que a mensagem inteira é, ou null (vai para o modelo). Nunca devolve ação. */
export function atalhoDe(texto: string): Atalho | null {
  if (texto.length > 80 || /\n/.test(texto.trim())) return null;
  const t = normalizar(texto);
  const exata = FRASES.get(t);
  if (exata) return exata;
  // Erro de digitação: só em frase comprida, sem termo de risco, sem número e com um único assunto possível.
  if (t.length < 14 || SOBE.test(t) || /\d/.test(t)) return null;
  const perto = new Set([...FRASES].filter(([f]) => f.length >= 14 && quaseIgual(t, f)).map(([, k]) => k));
  return perto.size === 1 ? [...perto][0] : null;
}

// ---------- Respostas ----------

type Post = { titulo: string; status: string; agendado_para: string | null };
type Avaliacao = { fonte: string; nota: number | null; sentimento: string | null; temas: string[]; data: string; resposta: string };
type Linha = { nome: string; atual: number | string; anterior: number | string; variacao: string };
const lista = <T>(dados: Record<string, unknown>, tool: string, campo = "itens"): T[] => {
  const v = (dados[tool] as Record<string, unknown> | undefined)?.[campo];
  return Array.isArray(v) ? (v as T[]) : [];
};
const campo = (dados: Record<string, unknown>, tool: string, nome: string): unknown => (dados[tool] as Record<string, unknown> | undefined)?.[nome];
const n = (q: number, um: string, varios: string) => `${q} ${q === 1 ? um : varios}`;
const br = (x: number | string) => (typeof x === "number" ? x.toLocaleString("pt-BR") : x);
const CANAL: Record<string, string> = { google: "Google", ifood: "iFood", instagram: "Instagram", reclameaqui: "Reclame Aqui", web: "web", youtube: "YouTube" };

// O texto da avaliação é de terceiro e não entra: só canal, nota, tema e data (o histórico volta ao modelo depois).
function linhaAvaliacao(a: Avaliacao): string {
  const tema = a.temas.filter((x) => /^[a-z_]{2,30}$/.test(x)).slice(0, 2).join(" e ").replace(/_/g, " ");
  return `- ${a.nota !== null ? `nota ${br(a.nota)}` : (a.sentimento ?? "comentário")} no ${CANAL[a.fonte] ?? a.fonte}, ${a.data.split("-").reverse().join("/")}${tema ? `, sobre ${tema}` : ""}`;
}
const total = (dados: Record<string, unknown>, tool: string, itens: unknown[]): number => {
  const v = campo(dados, tool, "total");
  return typeof v === "number" ? v : itens.length;
};
const negativa = (a: Avaliacao) => a.sentimento === "negativo" || (a.nota !== null && a.nota <= 3);

/** Texto da resposta, só com o que as leituras trouxeram. `null`: faltou dado para responder, sobe para o modelo. */
export function respostaDoAtalho(atalho: Atalho, dados: Record<string, unknown>, role: Role): string | null {
  if (LEITURAS[atalho].some((t) => !dados[t] || typeof dados[t] !== "object")) return null;
  const exemplo = (tool: string) => (campo(dados, tool, "aviso") ? "\n\nParte das avaliações é de exemplo, da demonstração." : "");
  const esperando = lista<Post>(dados, "posts_e_metricas").filter((p) => p.status === "aprovacao");
  const naFila = Math.max(Number(campo(dados, "posts_e_metricas", "esperando_aprovacao_total") ?? 0), esperando.length);

  switch (atalho) {
    case "semana": {
      const linhas = lista<Linha>(dados, "comparar_periodos", "linhas").filter((l) => typeof l.atual === "number");
      if (!linhas.length) return null;
      const simulado = Boolean(campo(dados, "comparar_periodos", "aviso"));
      const semResposta = Number(campo(dados, "resumo_avaliacoes", "sem_resposta") ?? 0);
      return [
        "Nos últimos 7 dias, comparando com os 7 anteriores:",
        ...linhas.map((l) => {
          const marca = simulado && /alcan|curtid/.test(l.nome) ? " (simulado)" : "";
          const nome = l.nome.charAt(0).toUpperCase() + l.nome.slice(1);
          return `- ${nome}: ${br(l.atual)}${marca}${/^[↑↓→]/.test(l.variacao) ? ` (${l.variacao})` : ""}`;
        }),
        ...(semResposta ? ["", `${n(semResposta, "avaliação ainda espera", "avaliações ainda esperam")} a sua resposta.`] : []),
      ].join("\n") + exemplo("resumo_avaliacoes");
    }
    case "fila": {
      if (!naFila) return "Nenhum post esperando o seu OK agora.";
      if (!esperando.length) return null;
      const mostra = esperando.slice(0, 3);
      return `${n(naFila, "post espera", "posts esperam")} o seu OK:\n${mostra.map((p) => `- ${p.titulo}`).join("\n")}${naFila > mostra.length ? `\n- e mais ${naFila - mostra.length}` : ""}\n\nQual você quer aprovar?`;
    }
    case "agenda": {
      // A leitura vem paginada: se há agendado fora da página, o modelo procura.
      const porStatus = campo(dados, "posts_e_metricas", "por_status") as Record<string, number> | undefined;
      const agendados = lista<Post>(dados, "posts_e_metricas").filter((p) => p.status === "agendado" && p.agendado_para);
      if ((porStatus?.agendado ?? 0) > agendados.length) return null;
      if (!agendados.length) return `Nenhum post agendado agora.${naFila ? ` ${n(naFila, "post espera", "posts esperam")} o seu OK em Posts.` : ""}`;
      return `${n(agendados.length, "post agendado", "posts agendados")}:\n${agendados.slice(0, 5).map((p) => `- ${p.titulo}: ${p.agendado_para}`).join("\n")}${agendados.length > 5 ? `\n- e mais ${agendados.length - 5}` : ""}`;
    }
    case "sem_resposta":
    case "avaliacoes": {
      const itens = lista<Avaliacao>(dados, "buscar_avaliacoes");
      const q = total(dados, "buscar_avaliacoes", itens);
      if (!q) return atalho === "avaliacoes" ? "Nenhuma avaliação nova nos últimos 7 dias." : "Nenhuma avaliação sem resposta agora.";
      const ordem = [...itens.filter(negativa), ...itens.filter((a) => !negativa(a))].slice(0, 4);
      const titulo = atalho === "avaliacoes" ? `${n(q, "avaliação nova", "avaliações novas")} nos últimos 7 dias` : n(q, "avaliação sem resposta", "avaliações sem resposta");
      return `${titulo}${itens.some(negativa) ? ", as negativas primeiro" : ""}:\n${ordem.map(linhaAvaliacao).join("\n")}${q > ordem.length ? `\n- e mais ${q - ordem.length}` : ""}${exemplo("buscar_avaliacoes")}`;
    }
    case "hoje": {
      const acoes = lista<{ titulo: string; prazo?: string }>(dados, "plano_da_semana");
      const abertas = Number(campo(dados, "plano_da_semana", "abertas") ?? acoes.length);
      const reviews = lista<Avaliacao>(dados, "buscar_avaliacoes");
      const semResposta = total(dados, "buscar_avaliacoes", reviews);
      const ruins = reviews.some(negativa) && semResposta > 1;
      const linhas = [
        // O total é de todas; as negativas vêm só da página lida, então não viram número.
        ...(semResposta ? [`- Responder ${n(semResposta, "avaliação", "avaliações")}${ruins ? ", começando pelas negativas" : ""}`] : []),
        ...(naFila ? [`- Aprovar ${n(naFila, "post que espera", "posts que esperam")} o seu OK`] : []),
        ...acoes.map((a) => `- ${a.titulo}${a.prazo ? ` (${a.prazo})` : ""}`),
      ];
      if (!linhas.length) return "Nada pendente: sem post esperando OK, sem avaliação para responder e sem ação aberta no plano.";
      return `O que está pendente agora:\n${linhas.join("\n")}${abertas > acoes.length ? `\n\nO plano tem mais ${n(abertas - acoes.length, "ação aberta", "ações abertas")}.` : ""}${semResposta ? exemplo("buscar_avaliacoes") : ""}`;
    }
    case "horario": {
      const sugestoes = lista<{ quando: string; motivo: string }>(dados, "melhores_horarios", "sugestoes").slice(0, 3);
      if (!sugestoes.length) return null;
      return `Os próximos melhores horários:\n${sugestoes.map((s) => `- ${s.quando}: ${s.motivo.replace(/^melhor horário para [^:]+: /, "")}`).join("\n")}\n\nFonte: ${campo(dados, "melhores_horarios", "fonte")}.`;
    }
    case "ajuda": {
      const pode = helpFor(role);
      if (!pode.length) return null;
      return `Você pode me pedir, por texto ou áudio:\n${pode.slice(0, 6).map((h) => `- ${h.assunto}: "${h.exemplos[0]}"`).join("\n")}\n\nAprovar e publicar pedem a sua confirmação, a não ser que você ligue o automático.`;
    }
  }
}
