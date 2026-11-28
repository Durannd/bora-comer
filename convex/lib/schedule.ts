// Melhor horário de postagem: 18h (12h nos dias úteis, 11h no fim de semana como segunda opção), sem
// ultrapassar o prazo da tendência e sem empilhar posts no mesmo horário. Comida: quinta a domingo (pico
// pré-jantar/delivery); demais comércios: segunda a sábado.
const HOUR = 3600000;
const TZ_OFFSET = -3 * HOUR; // Brasília
const MIN_GAP = 20 * HOUR; // no máximo ~1 post por dia

const WEEKDAYS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

export function weekdayLabel(ts: number): string {
  return WEEKDAYS[new Date(ts + TZ_OFFSET).getUTCDay()];
}

/**
 * `preferredHours`: horários que o Instagram REAL do negócio mostrou render mais (socialSnapshots.byHour,
 * via lib/instagram.preferredHours). Sem dado real, vale a regra padrão (de comida, se `food`).
 */
export function bestSlot(now: number, deadline?: number, occupied: number[] = [], preferredHours: number[] = [], food = true): number {
  const free = (slot: number) => occupied.every((o) => Math.abs(o - slot) >= MIN_GAP);
  const urgent = deadline !== undefined && deadline - now < 72 * HOUR;
  for (let d = 0; d < 14; d++) {
    const local = new Date(now + TZ_OFFSET + d * 24 * HOUR);
    const day = local.getUTCDay(); // 0=domingo
    const hours = preferredHours.length ? preferredHours : day === 0 || day === 6 ? [11, 18] : [18, 12];
    for (const hour of hours) {
      const slot = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), hour, 0, 0) - TZ_OFFSET;
      const goodDay = (food ? [0, 4, 5, 6] : [1, 2, 3, 4, 5, 6]).includes(day) || urgent;
      if (slot > now + HOUR && goodDay && (deadline === undefined || slot <= deadline) && free(slot)) return slot;
    }
  }
  // Prazo curto: posta assim que possível, 1h antes do prazo, nunca no passado.
  if (deadline !== undefined) return Math.max(now + HOUR, deadline - HOUR);
  return now + 24 * HOUR;
}
