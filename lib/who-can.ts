import { CAPABILITY_LABEL, ROLE_INFO, rolesWith, type Capability } from "../convex/lib/permissions";

/** "Dono, Gerente e Atendimento" (sem o convidado da demo legada). */
export function rolesText(cap: Capability): string {
  const labels = rolesWith(cap)
    .filter((r) => r !== "convidado")
    .map((r) => ROLE_INFO[r].label);
  if (labels.length <= 1) return labels[0] ?? "Dono";
  return `${labels.slice(0, -1).join(", ")} e ${labels.at(-1)}`;
}

/** L08 · Uma linha para a ação que o papel não pode fazer: o que é e quem pode. */
export function whoCanText(cap: Capability): string {
  const label = CAPABILITY_LABEL[cap];
  const roles = rolesWith(cap).filter((r) => r !== "convidado");
  if (roles.length === 1 && roles[0] === "dono") return `Só o dono pode ${label}.`;
  return `Quem pode ${label}: ${rolesText(cap)}.`;
}
