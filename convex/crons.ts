import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

const crons = cronJobs();

// Radar de tendências a cada 6h e ciclo/relatório semanal na segunda às 8h (Brasília = 11h UTC).
crons.interval("radar-tendencias", { hours: 6 }, internal.scheduled.radarAll, {});
crons.weekly("ciclo-semanal-relatorio", { dayOfWeek: "monday", hourUTC: 11, minuteUTC: 0 }, internal.scheduled.weeklyAll, {});

// Analytics do Instagram 1x/dia (7h de Brasília), só para negócios com Instagram conectado.
crons.daily("instagram-analytics", { hourUTC: 10, minuteUTC: 0 }, internal.instagram.syncAll, {});

crons.interval("vigia-execucoes", { minutes: 10 }, internal.scheduled.watchdog, {});

export default crons;
