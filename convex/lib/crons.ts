export function cronsDisabled(): boolean {
  return ["1", "true", "yes"].includes((process.env.DISABLE_CRONS ?? "").trim().toLowerCase());
}
