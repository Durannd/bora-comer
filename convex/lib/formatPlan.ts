// Nina · qual formato publicar. Regra determinística (a IA só escreve DENTRO do formato escolhido),
// baseada no funil do Instagram "para cada superfície, um objetivo":
//   Reels → alcançar gente nova (não seguidores) · Carrossel/Foto/Stories → engajar quem já segue
//   · Lives/Canais → fidelizar (sem API: viram sugestão ao dono).
// Fontes: creators.instagram.com (Trial Reels, "Finding success on Reels"), about.instagram.com
// (Instagram Ranking Explained). Mix semanal e durações são síntese de mercado (confiança média).

export type Format = "reel" | "carrossel" | "foto";
export type Objective = "alcance" | "engajamento" | "venda";

export const OBJECTIVE_LABEL: Record<Objective, string> = {
  alcance: "alcançar gente nova",
  engajamento: "engajar quem já segue",
  venda: "vender hoje",
};

export type FormatInput = {
  /** De onde veio o pedido: tendência (Radar), insight (Davi), destaque do diário ou manual. */
  origin: "tendencia" | "insight" | "diario" | "manual";
  insightKind?: "gap" | "forca" | "oportunidade" | "ameaca";
  /** Objetivo do perfil já mapeado pelo playbook (goalFromText). */
  businessGoal: "alcance" | "pedido" | "salao" | "reputacao" | "fidelizar";
  /** Seguidores reais (Analytics do Instagram), se houver. */
  followers?: number;
  /** Mídias prontas da biblioteca. own = do próprio negócio (não é banco de imagens). */
  media: Array<{ kind: "image" | "video"; own: boolean }>;
  /** Formatos já na fila/publicados nos últimos 7 dias. */
  weekFormats: Format[];
};

export type FormatPlan = {
  format: Format;
  objective: Objective;
  /** Publicar como Reel de teste (só para não seguidores primeiro): conta com 1 mil+ seguidores. */
  trialReel: boolean;
  /** Frase curta para o dono: por que este formato. */
  reason: string;
  /** Instrução de estrutura para a IA (vai no prompt). */
  structure: string;
  /** Recomendações fora do que a API publica (link e enquete em Stories, Live, Canal). */
  suggestions: string[];
};

/** Mix semanal base por estágio da conta (síntese de mercado; ajusta conforme os dados do perfil). */
export function weeklyTargets(followers?: number): Record<Format, number> {
  if (followers !== undefined && followers >= 10000) return { reel: 2, carrossel: 2, foto: 1 };
  if (followers !== undefined && followers >= 1000) return { reel: 3, carrossel: 2, foto: 1 };
  return { reel: 3, carrossel: 1, foto: 1 };
}

export function objectiveOf(input: Pick<FormatInput, "origin" | "insightKind" | "businessGoal">): Objective {
  if (input.origin === "tendencia") return "alcance";
  if (input.origin === "diario") return "venda";
  if (input.origin === "insight") return input.insightKind === "gap" || input.insightKind === "ameaca" ? "engajamento" : "alcance";
  if (input.businessGoal === "pedido") return "venda";
  if (input.businessGoal === "reputacao" || input.businessGoal === "fidelizar") return "engajamento";
  return "alcance";
}

export const STRUCTURE: Record<Format, string> = {
  reel:
    "Reel vertical 9:16 de 15 a 30 segundos (abaixo de 15 s costuma alcançar menos): take 1 é o gancho visual em até 2 s com texto curto na tela; depois preparo/detalhe; o resultado pronto (o prato, o produto, o serviço feito); fecha com CTA de envio (\"manda pra quem vai dividir\") ou de pedido. Com só fotos, 5 a 8 fotos de 2 a 3,5 s cada viram um slideshow com movimento.",
  carrossel:
    "Carrossel 4:5 de 5 a 8 imagens (use todas se a biblioteca tiver menos): slide 1 com pergunta ou detalhe da foto que faz arrastar; um item por slide (prato, produto, serviço ou detalhe; preço só se cadastrado); penúltimo com mais um detalhe que a foto mostra; último pede para salvar ou comentar. overlay de cada take = texto daquele slide.",
  foto: "Foto única: aviso rápido e direto (o que tem hoje, horário, novidade), uma imagem forte e CTA de pedido.",
};

/** Dois posts seguidos no mesmo formato e o terceiro iria igual: vai o formato menos usado que a biblioteca permite. */
export function varyFormat(plan: FormatPlan, cansado: Format | undefined, medidos: Array<{ format: Format; posts: number }>, mediaCount: number): FormatPlan {
  if (!cansado || plan.format !== cansado) return plan;
  const usos = (f: Format) => medidos.find((m) => m.format === f)?.posts ?? 0;
  const minimo: Record<Format, number> = { reel: 3, carrossel: 2, foto: 1 };
  const outro = (["carrossel", "foto", "reel"] as Format[]).filter((f) => f !== cansado && mediaCount >= minimo[f]).sort((a, b) => usos(a) - usos(b))[0];
  if (!outro) return plan;
  const nome = (f: Format) => (f === "reel" ? "Reel" : f);
  return { ...plan, format: outro, structure: STRUCTURE[outro], trialReel: false, reason: `Os dois últimos posts saíram em ${nome(cansado)}: este vai em ${nome(outro)} para variar.` };
}

/** Escolhe o formato e explica por quê. Pura e determinística (testável). */
export function planFormat(input: FormatInput): FormatPlan {
  const objective = objectiveOf(input);
  const images = input.media.length;
  const ownVideo = input.media.some((m) => m.kind === "video" && m.own);
  const ownAny = input.media.some((m) => m.own);
  const targets = weeklyTargets(input.followers);
  const done = (f: Format) => input.weekFormats.filter((x) => x === f).length;

  let format: Format =
    objective === "alcance" ? "reel" : objective === "engajamento" ? "carrossel" : images >= 3 ? "carrossel" : "foto";
  const why: string[] = [];
  if (objective === "alcance") why.push("Reels são a superfície que mostra o perfil para quem ainda não segue");
  else if (objective === "engajamento") why.push("carrossel e foto chegam em quem já segue e geram salvamentos e comentários");
  else why.push("para vender hoje, um post direto no feed; nos Stories, ele lembra quem já segue você");

  // Equilíbrio da semana: formato já acima da meta cede lugar ao que está em falta (se a biblioteca permitir).
  if (done(format) >= targets[format]) {
    const deficit = (["reel", "carrossel", "foto"] as Format[]).find((f) => f !== format && done(f) < targets[f]);
    if (deficit) {
      const n = done(format);
      const name =
        format === "reel" ? (n === 1 ? "Reel" : "Reels") : format === "carrossel" ? (n === 1 ? "carrossel" : "carrosséis") : n === 1 ? "foto" : "fotos";
      why.push(`já ${n === 1 ? "saiu" : "saíram"} ${n} ${name} nesta semana, então vai ${deficit === "reel" ? "Reel" : deficit} para equilibrar`);
      format = deficit;
    }
  }
  // Limites da biblioteca.
  if (format === "reel" && images < 3) {
    format = images >= 2 ? "carrossel" : "foto";
    why.push("a biblioteca tem menos de 3 mídias prontas para um Reel");
  }
  if (format === "carrossel" && images < 2) {
    format = "foto";
    why.push("só há uma mídia pronta");
  }

  const suggestions: string[] = [];
  if (format === "reel" && !ownVideo)
    suggestions.push(
      ownAny
        ? "Grave 10 s do preparo ou do trabalho em andamento: Reel com vídeo próprio tende a ser mais recomendado para quem não segue"
        : "Este Reel usa imagens de banco: para alcançar gente nova, o Instagram favorece conteúdo original. Grave vídeos do seu dia a dia",
    );
  if (objective === "venda") suggestions.push("Nos Stories, quem já segue você vê a novidade no mesmo dia. Link e enquete só dá para pôr pelo app do Instagram");
  if (objective === "engajamento" && (input.followers ?? 0) >= 1000)
    suggestions.push("Para os fãs mais fiéis: um Canal de transmissão ou uma Live curta por mês");

  const trialReel = format === "reel" && objective === "alcance" && (input.followers ?? 0) >= 1000;
  if (trialReel) suggestions.push("Publique como Reel de teste: vai primeiro só para quem não segue e não pesa no seu feed");

  return {
    format,
    objective,
    trialReel,
    reason: `Objetivo: ${OBJECTIVE_LABEL[objective]} → ${format === "reel" ? "Reel" : format === "carrossel" ? "carrossel" : "foto"}: ${why.join("; ")}.`,
    structure: STRUCTURE[format],
    suggestions,
  };
}
