import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Radar de tendências 1x/dia (6h de Brasília), antes de o dono abrir a casa: o assunto do dia muda pouco em 6 h e cada
// rodada é paga. Ciclo e relatório semanal na segunda às 8h (Brasília = 11h UTC).
crons.daily("radar-tendencias", { hourUTC: 9, minuteUTC: 0 }, internal.scheduled.radarAll, {});
crons.weekly("ciclo-semanal-relatorio", { dayOfWeek: "monday", hourUTC: 11, minuteUTC: 0 }, internal.scheduled.weeklyAll, {});

// Posts da semana, preparados sozinhos: terça e sexta (ou terça, quinta e sábado), de hora em hora das 9h às 20h de Brasília. A hora de
// cada negócio e as novas tentativas (cota de IA) são decididas no corpo. Respeita DISABLE_CRONS.
crons.cron("rotina-posts", "20 12-23 * * 2,4,5,6", internal.routine.tick, {});

// Analytics do Instagram 1x/dia (7h de Brasília), só para negócios com Instagram conectado.
crons.daily("instagram-analytics", { hourUTC: 10, minuteUTC: 0 }, internal.instagram.syncAll, {});

// Renova tokens longos do Instagram Login antes dos 60 dias (só conexões OAuth; tokens colados não entram).
// Respeita DISABLE_CRONS no corpo da action (dev não duplica chamadas à Meta).
crons.daily("instagram-oauth-refresh", { hourUTC: 11, minuteUTC: 30 }, internal.oauth.refreshAll, {});

// Coleta automática de avaliações a cada 6h (só negócios reais com fonte conectada; respeita o orçamento).
crons.interval("coleta-avaliacoes", { hours: 6 }, internal.scheduled.ingestAll, {});

// Retenção: cliques do link rastreado e alertas fechados com mais de 90 dias (4h de Brasília).
crons.daily("limpeza-retencao", { hourUTC: 7, minuteUTC: 0 }, internal.scheduled.purgeOld, {});

// Avisos do copiloto no WhatsApp: resumo diário na hora de cada um (padrão 19h) e pedidos de OK.
crons.interval("avisos-copiloto", { minutes: 15 }, internal.scheduled.noticesTick, {});

// F2a (L17): pendência com horário vencido ou com a casa fechada ganha o horário sugerido de novo.
crons.interval("horario-pendencias", { hours: 1 }, internal.posts.refreshStaleSlots, {});
// QA2: pauta com prazo vencido (ou evento que já passou) sai de "ativa".
crons.interval("pautas-vencidas", { hours: 1 }, internal.trends.expireStale, {});

crons.interval("vigia-execucoes", { minutes: 10 }, internal.scheduled.watchdog, {});

// Marcos de ativação do funil (fonte sincronizada, mídia pronta, primeiro plano): derive-and-persist
// idempotente a cada hora — em vez de instrumentar ingest/mídia/plano no ponto de escrita (ver convex/funnel.ts).
crons.interval("funil-marcos-ativacao", { hours: 1 }, internal.funnel.syncAllMilestones, {});

// Ravi Close: verifica pagamentos pendentes mesmo se o comprador fechar a página. Com a página aberta,
// o polling do próprio checkout confirma em segundos; este fundo é só rede de segurança e por isso fica
// em 5 min para não virar custo fixo de free tier. verifyOrder limita re-checagem por pedido. E expira checkouts Solana abertos — o índice por status+expiresAt faz a rodada
// sem vencidos quase não ler nada. Os dois respeitam DISABLE_CRONS no corpo (dev não duplica RPC/uso).
crons.interval("ravi-close-verificar", { minutes: 5 }, internal.close.verifyOpenBatch, {});
crons.interval("ravi-close-expirar", { minutes: 15 }, internal.close.expireStale, {});

export default crons;
