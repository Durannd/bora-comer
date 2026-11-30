// De onde vêm os números do "O que aprendemos" e do Analytics: real (Instagram) ou simulado (demo).
// Regra de honestidade: número real nunca é chamado de simulado, simulado nunca aparece sem rótulo, e o
// motivo do simulado é o verdadeiro (não conectado ≠ conectado sem permissão de insights).
import { INSIGHTS_PERMISSION_WARNING } from "./instagram";
import { engagementRate, learnings, type Learning, type Metrics, type PostFeatures } from "./learning";

/**
 * - nao_conectado: sem token/ID do Instagram para este negócio.
 * - sem_insights: conectado (publica e lê curtidas/comentários), mas a API negou os insights
 *   (falta instagram_manage_insights / instagram_business_manage_insights no token).
 * - real: conectado e com insights liberados (ou ainda sem sincronização para saber).
 */
export type IgStatus = "nao_conectado" | "sem_insights" | "real";

export function igStatus(connected: boolean, snapshot: { warnings?: string[] } | null): IgStatus {
  if (!connected) return "nao_conectado";
  // Só culpa a permissão quando a API disse isso (erro #10); outra falha não vira "sem permissão".
  if (snapshot?.warnings?.includes(INSIGHTS_PERMISSION_WARNING)) return "sem_insights";
  return "real";
}

/** Mínimo de posts com métricas reais para tirar conclusões só deles (mesma amostra de `learnings`). */
export const MIN_REAL_FOR_LEARNINGS = 5;

export type MeasuredPost = PostFeatures & {
  metrics?: Metrics & { source: "instagram" | "simulado" };
  /** Curtidas/comentários reais lidos da lista de mídias (sem alcance: só com permissão de insights). */
  igBasic?: { likes: number; comments: number };
};

export type Block = { measured: number; totalReach: number; avgEngagement: number; whatsappClicks: number };

const block = (ms: Metrics[]): Block => ({
  measured: ms.length,
  totalReach: ms.reduce((s, m) => s + m.reach, 0),
  avgEngagement: ms.length ? ms.reduce((s, m) => s + engagementRate(m), 0) / ms.length : 0,
  whatsappClicks: ms.reduce((s, m) => s + m.whatsappClicks, 0),
});

export type LearningsSummary = {
  /** Posts publicados no Instagram com Insights reais (alcance, salvos, compartilhamentos). */
  real: Block;
  /** Curtidas e comentários REAIS de posts nossos no Instagram (com ou sem insights). */
  realBasic: { posts: number; likes: number; comments: number };
  /** Posts simulados (histórico de demonstração / publicação sem Instagram): sempre rotulados. */
  demo: Block;
  /** Mostrar o bloco simulado? Só como complemento enquanto não há amostra real suficiente. */
  showDemo: boolean;
  items: Learning[];
  /** De onde vieram as conclusões (null = sem conclusão). */
  itemsSource: "instagram" | "simulado" | null;
};

/** `accountReal`: o Instagram está conectado e mandando números reais da conta; aí o simulado nunca entra. */
export function summarizeLearnings(posts: MeasuredPost[], opts: { accountReal?: boolean } = {}): LearningsSummary {
  const real = posts.filter((p) => p.metrics?.source === "instagram");
  const demo = posts.filter((p) => p.metrics?.source === "simulado");
  const basic = posts.filter((p) => p.metrics?.source === "instagram" || p.igBasic);
  const realBasic = {
    posts: basic.length,
    likes: basic.reduce((s, p) => s + (p.metrics?.source === "instagram" ? p.metrics.likes : (p.igBasic?.likes ?? 0)), 0),
    comments: basic.reduce((s, p) => s + (p.metrics?.source === "instagram" ? p.metrics.comments : (p.igBasic?.comments ?? 0)), 0),
  };
  const enoughReal = real.length >= MIN_REAL_FOR_LEARNINGS;
  // Havendo QUALQUER dado real (insights ou curtidas/comentários de post nosso), o histórico simulado sai de cena:
  // poucos posts reais viram "ainda pouco para concluir", nunca conclusão tirada do exemplo.
  const hasReal = real.length > 0 || basic.length > 0 || !!opts.accountReal;
  // Nunca mistura real com simulado numa mesma conclusão.
  const realItems = enoughReal ? learnings(real.map((p) => ({ ...p, metrics: p.metrics! }))) : [];
  const demoItems = realItems.length || enoughReal || hasReal ? [] : learnings(demo.map((p) => ({ ...p, metrics: p.metrics! })));
  const items = realItems.length ? realItems : demoItems;
  return {
    real: block(real.map((p) => p.metrics!)),
    realBasic,
    demo: block(demo.map((p) => p.metrics!)),
    showDemo: !hasReal && demo.length > 0,
    items,
    itemsSource: realItems.length ? "instagram" : demoItems.length ? "simulado" : null,
  };
}

/** Motivo honesto do rótulo "simulado", por estado da conexão. */
export function simulatedReason(status: IgStatus, username?: string): string {
  const conta = username ? `@${username}` : "a conta";
  if (status === "nao_conectado") return "Instagram não conectado";
  if (status === "sem_insights")
    return `Instagram conectado (${conta}), mas a conexão do Instagram não tem a permissão de números detalhados: alcance e salvamentos reais ainda não chegam`;
  return `poucos posts com métricas reais de ${conta} ainda`;
}
