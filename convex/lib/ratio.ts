/** "2,1" no padrão brasileiro. Razão absurda (base minúscula: "106,0x o alcance de foto") vira "mais de 10". */
export const ratioLabel = (n: number) => (n >= 10 ? "mais de 10" : n.toFixed(1).replace(".", ","));
