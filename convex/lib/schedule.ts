// Melhor horário de postagem para food: quinta a domingo às 18h (pico pré-jantar/delivery),
// sem ultrapassar o prazo da tendência.
const HOUR = 3600000;

export function bestSlot(now: number, deadline?: number): number {
  const tzOffset = -3 * HOUR; // Brasília
  for (let d = 0; d < 8; d++) {
    const local = new Date(now + tzOffset + d * 24 * HOUR);
    const day = local.getUTCDay(); // 0=domingo
    const slotLocal = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate(), day === 0 || day === 6 ? 11 : 18, 0, 0);
    const slot = slotLocal - tzOffset;
    const goodDay = [0, 4, 5, 6].includes(day) || (deadline !== undefined && deadline - now < 72 * HOUR);
    if (slot > now + HOUR && goodDay && (deadline === undefined || slot <= deadline)) return slot;
  }
  // Prazo curto: posta assim que possível, 1h antes do prazo, nunca no passado.
  if (deadline !== undefined) return Math.max(now + HOUR, deadline - HOUR);
  return now + 24 * HOUR;
}
