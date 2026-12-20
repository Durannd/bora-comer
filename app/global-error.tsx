"use client"; // Error boundaries precisam ser Client Components.

import { useEffect } from "react";
import { PLAN_CONTACT, pedirAjuda } from "@/lib/site";

const botao = { display: "block", width: "100%", boxSizing: "border-box", minHeight: 56, padding: "14px 16px", borderRadius: 16, fontSize: 18, fontWeight: 600, textAlign: "center", textDecoration: "none" } as const;

/** Quando nem a moldura do site abre. Sem o CSS do app: ele pode ser justamente o que não carregou. */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <html lang="pt-BR">
      <body style={{ margin: 0, fontFamily: "system-ui, sans-serif", background: "#fffaf3", color: "#1c1917" }}>
        <title>O Ravi não abriu</title>
        <main role="alert" style={{ maxWidth: 380, margin: "0 auto", padding: "64px 20px", display: "grid", gap: 16, fontSize: 18, lineHeight: 1.5 }}>
          <h1 style={{ fontSize: 30, lineHeight: 1.2, margin: 0 }}>O Ravi não abriu</h1>
          <p style={{ margin: 0 }}>Seus posts e suas fotos continuam guardados. Confira a internet e toque em Tentar de novo.</p>
          <button type="button" onClick={() => retry()} style={{ ...botao, border: 0, background: "#b8431f", color: "#fff" }}>
            Tentar de novo
          </button>
          <a href={pedirAjuda("o site não abre")} style={{ ...botao, border: "1px solid #a8a29e", color: "#1c1917" }}>
            Escrever para a equipe do Ravi
          </a>
          <p style={{ margin: 0, fontSize: 16, textAlign: "center", overflowWrap: "anywhere" }}>{PLAN_CONTACT.label}</p>
        </main>
      </body>
    </html>
  );
}
