"use client";

import { useEffect } from "react";
import { clearInstagramTrip, onInstagramTrip } from "@/lib/first-post";

/**
 * A autorização do Instagram sempre volta para Ajustes. Quem saiu do cadastro volta para o cadastro, no passo
 * em que estava. Fica no layout raiz para valer antes de Ajustes montar.
 */
export function FirstPostReturn() {
  useEffect(() => {
    if (window.location.pathname !== "/configuracoes" || !onInstagramTrip()) return;
    const params = new URLSearchParams(window.location.search);
    const error = params.get("erro");
    const back = params.get("conectado") === "instagram" ? "conectado=instagram" : error ? `erro=${encodeURIComponent(error)}` : null;
    if (!back) return;
    clearInstagramTrip();
    window.location.replace(`/novo-negocio?${back}`);
  }, []);
  return null;
}
