// Envio pelo Resend (só em actions). Sem RESEND_API_KEY, devolve "simulado" e quem chamou registra assim.
// Atenção: com o remetente de teste (onboarding@resend.dev) o Resend só entrega para o e-mail dono da conta Resend.
import { corta } from "./text";

export type SendResult = { status: "enviado" | "simulado" | "erro"; error?: string };

export async function sendEmail(input: { to: string; subject: string; html: string }): Promise<SendResult> {
  const key = process.env.RESEND_API_KEY;
  if (!key || !input.to) return { status: "simulado" };
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: process.env.RESEND_FROM || "Ravi <onboarding@resend.dev>",
        to: [input.to],
        subject: input.subject,
        html: input.html,
      }),
    });
    if (res.ok) return { status: "enviado" };
    return { status: "erro", error: corta(await res.text(), 300) };
  } catch (error) {
    return { status: "erro", error: corta((error as Error).message, 300) };
  }
}
