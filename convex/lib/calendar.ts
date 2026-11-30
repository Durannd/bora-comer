// Calendário comercial e de nicho semeado (Brasil). Datas no fuso de Brasília.
// niches: "*" = qualquer comércio; "comida" = qualquer nicho de comida (isFoodNiche); outros = trecho do nicho.
// foodAngle: ângulo específico de comida para uma data que vale para todos.
import { isFoodNiche, normalizeNiche } from "./niche";

export type CalendarEntry = { date: string; label: string; niches: string[]; angle: string; foodAngle?: string };

export const CALENDAR: CalendarEntry[] = [
  {
    date: "2026-11-27",
    label: "Black Friday",
    niches: ["*"],
    angle: "Contra o desconto fake: mostrar o produto ou serviço de sempre, com cuidado (oferta só se o dono definir)",
    foodAngle: "Contra o desconto fake: mostrar o produto de sempre feito na hora (oferta só se o dono definir)",
  },
  {
    date: "2026-11-30",
    label: "Fim de mês / dia do pagamento",
    niches: ["*"],
    angle: "Recompensa do mês: 'você merece' com o produto ou serviço mais pedido",
    foodAngle: "Recompensa do mês: 'você merece' com prato-assinatura",
  },
  {
    date: "2026-12-04",
    label: "Dia Mundial do Pão (antecipado: fornadas de fim de ano)",
    niches: ["padaria", "cafe"],
    angle: "Bastidores da fornada",
  },
  {
    date: "2026-12-13",
    label: "Confraternizações de fim de ano",
    niches: ["comida"],
    angle: "Reserva para grupos e cardápio de confra",
  },
  {
    date: "2026-12-15",
    label: "Presentes de Natal e amigo secreto",
    niches: ["*"],
    angle: "Sugestões de presente com o que a casa já vende; horário especial só se o dono confirmar",
    foodAngle: "Encomendas e vale-presente só se o dono oferecer; kit para levar à confraternização",
  },
  {
    date: "2026-12-24",
    label: "Véspera de Natal",
    niches: ["*"],
    angle: "Presente de última hora com o que a casa já vende; horário especial só se o dono confirmar",
    foodAngle: "Encomendas e horário especial",
  },
  {
    date: "2026-12-31",
    label: "Réveillon",
    niches: ["*"],
    angle: "Horário de funcionamento no fim de ano (só se o dono confirmar)",
    foodAngle: "Horário de funcionamento e pedidos antecipados",
  },
  {
    date: "2027-02-01",
    label: "Volta às aulas",
    niches: ["*"],
    angle: "Rotina nova: o que facilita a semana de quem estuda ou tem filhos",
    foodAngle: "Rotina nova: lanche, marmita ou jantar rápido para a semana corrida",
  },
  {
    date: "2027-02-08",
    label: "Carnaval",
    niches: ["*"],
    angle: "Horário no feriado e o que muda na semana; produto ou serviço para curtir (ou se recuperar) do bloco",
    foodAngle: "Ressaca/energia: pratos para depois do bloco",
  },
  {
    date: "2027-03-15",
    label: "Dia do Consumidor",
    niches: ["*"],
    angle: "Transparência: como a casa atende, troca e resolve problema (benefício só se o dono definir)",
  },
  {
    date: "2027-05-09",
    label: "Dia das Mães",
    niches: ["*"],
    angle: "Homenagem real a mães clientes ou da equipe; presente ou experiência que a casa já oferece",
    foodAngle: "Almoço de domingo em família: reserva ou pedido antecipado",
  },
  {
    date: "2027-05-28",
    label: "Dia do Hambúrguer",
    niches: ["hamburg", "burger", "lanchonete", "restaurante"],
    angle: "Ritual da chapa: vídeo do smash sendo feito",
  },
  {
    date: "2027-06-12",
    label: "Dia dos Namorados",
    niches: ["*"],
    angle: "Presente ou programa a dois: kit para casal",
    foodAngle: "Jantar a dois / kit para casal",
  },
  { date: "2027-07-10", label: "Dia da Pizza", niches: ["pizza"], angle: "Puxa-queijo real gravado na cozinha" },
  {
    date: "2027-08-08",
    label: "Dia dos Pais",
    niches: ["*"],
    angle: "Homenagem real a pais clientes ou da equipe; presente ou experiência que a casa já oferece",
    foodAngle: "Programa com o pai: reserva para a família ou kit para dividir",
  },
  {
    date: "2027-09-15",
    label: "Dia do Cliente",
    niches: ["*"],
    angle: "Agradecer quem volta: mostrar clientes fiéis reais (com permissão), mimo só se o dono definir",
  },
  {
    date: "2027-11-26",
    label: "Black Friday",
    niches: ["*"],
    angle: "Contra o desconto fake: mostrar o produto ou serviço de sempre, com cuidado (oferta só se o dono definir)",
    foodAngle: "Contra o desconto fake: mostrar o produto de sempre feito na hora (oferta só se o dono definir)",
  },
];

export function upcomingDates(niche: string, now = Date.now(), horizonDays = 21): Array<CalendarEntry & { at: number }> {
  const n = normalizeNiche(niche);
  const food = isFoodNiche(niche);
  return CALENDAR.map((e) => ({ ...e, at: new Date(`${e.date}T12:00:00-03:00`).getTime() }))
    .filter((e) => e.at >= now - 12 * 3600000 && e.at <= now + horizonDays * 86400000)
    .filter((e) => e.niches.some((x) => x === "*" || (x === "comida" ? food : n.includes(x))))
    .map((e) => (food && e.foodAngle ? { ...e, angle: e.foodAngle } : e));
}
