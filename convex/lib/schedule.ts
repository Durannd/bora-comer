// Melhor horário inicial de postagem por vertical; quando o Instagram real tem dados, ele manda.
// Nunca ultrapassa o prazo da tendência nem empilha posts no mesmo horário.
import type { BusinessType } from "./vertical";

const HOUR = 3600000;
const TZ_OFFSET = -3 * HOUR; // Brasília
const MIN_GAP = 20 * HOUR; // no máximo ~1 post por dia

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export function weekdayLabel(ts: number): string {
  return WEEKDAYS[new Date(ts + TZ_OFFSET).getUTCDay()];
}

const DEFAULT_RULES: Record<BusinessType, { goodDays: number[]; weekendHours: number[]; weekdayHours: number[] }> = {
  alimentacao: { goodDays: [0, 4, 5, 6], weekendHours: [11, 18], weekdayHours: [18, 12] },
  produtos_fisicos: { goodDays: [0, 3, 4, 5, 6], weekendHours: [10, 16], weekdayHours: [12, 18] },
  servicos: { goodDays: [1, 2, 3, 4, 5, 6], weekendHours: [10, 14], weekdayHours: [12, 19] },
};

/**
 * `preferredHours`: horários que o Instagram REAL do negócio mostrou render mais (socialSnapshots.byHour,
 * via lib/instagram.preferredHours). Sem dado real, vale a regra inicial da vertical.
 */
export function bestSlot(
  now: number,
  deadline?: number,
  occupied: number[] = [],
  preferredHours: number[] = [],
  type: BusinessType = "alimentacao",
): number {
  const free = (slot: number) => occupied.every((o) => Math.abs(o - slot) >= MIN_GAP);
  const urgent = deadline !== undefined && deadline - now < 72 * HOUR;
  const rule = DEFAULT_RULES[type];
  for (let d = 0; d < 14; d++) {
    const local = new Date(now + TZ_OFFSET + d * 24 * HOUR);
    const day = local.getUTCDay(); // 0=domingo
    const hours = preferredHours.length ? preferredHours : day === 0 || day === 6 ? rule.weekendHours : rule.weekdayHours;
    for (const hour of hours) {
      const slot = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour, 0, 0) - TZ_OFFSET;
      const goodDay = rule.goodDays.includes(day) || urgent;
      if (slot > now + HOUR && goodDay && (deadline === undefined || slot <= deadline) && free(slot)) return slot;
    }
  }
  // Prazo curto: posta assim que possível, 1h antes do prazo, nunca no passado.
  if (deadline !== undefined) return Math.max(now + HOUR, deadline - HOUR);
  return now + 24 * HOUR;
}
