import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Radar de tendências a cada 6h e ciclo/relatório semanal na segunda às 8h (Brasília = 11h UTC).
crons.interval("radar-tendencias", { hours: 6 }, internal.scheduled.radarAll, {});
crons.weekly("ciclo-semanal-relatorio", { dayOfWeek: "monday", hourUTC: 11, minuteUTC: 0 }, internal.scheduled.weeklyAll, {});

// Analytics do Instagram 1x/dia (7h de Brasília), só para negócios com Instagram conectado.
crons.daily("instagram-analytics", { hourUTC: 10, minuteUTC: 0 }, internal.instagram.syncAll, {});

// Renova tokens longos do Instagram Login antes dos 60 dias (só conexões OAuth; tokens colados não entram).
crons.daily("instagram-oauth-refresh", { hourUTC: 11, minuteUTC: 30 }, internal.oauth.refreshAll, {});

// Coleta automática de avaliações a cada 6h (só negócios reais com fonte conectada; respeita o orçamento).
crons.interval("coleta-avaliacoes", { hours: 6 }, internal.scheduled.ingestAll, {});

// Retenção: cliques do link rastreado, alertas fechados e eventos do funil com mais de 90 dias (4h de Brasília).
crons.daily("limpeza-retencao", { hourUTC: 7, minuteUTC: 0 }, internal.scheduled.purgeOld, {});

// Marcos de ativação (fonte sincronizada, mídia pronta, primeiro plano): derive-and-persist idempotente
// a cada hora — em vez de instrumentar ingest/mídia/plano no ponto de escrita (ver convex/funnel.ts).
crons.interval("funil-marcos-ativacao", { hours: 1 }, internal.funnel.syncAllMilestones, {});

crons.interval("vigia-execucoes", { minutes: 10 }, internal.scheduled.watchdog, {});

// Verifica pagamentos pendentes mesmo se o comprador fechar a página; verifyOrder limita re-checagem por pedido.
crons.interval("ravi-close-verificar", { minutes: 1 }, internal.close.verifyOpenBatch, {});

// Expira checkouts Solana abertos. Índice por status+expiresAt: sem pedidos vencidos, quase não lê nada.
crons.interval("ravi-close-expirar", { minutes: 15 }, internal.close.expireStale, {});

export default crons;
