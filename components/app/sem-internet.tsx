"use client";

import { useConvexConnectionState } from "convex/react";
import { WifiOff } from "lucide-react";
import { useEffect, useState, useSyncExternalStore } from "react";

/** Voltar do segundo plano religa em um ou dois segundos: só avisa depois disto. */
const PACIENCIA_MS = 8000;

const ouvir = (avisar: () => void) => {
  window.addEventListener("online", avisar);
  window.addEventListener("offline", avisar);
  return () => {
    window.removeEventListener("online", avisar);
    window.removeEventListener("offline", avisar);
  };
};

/** Sem internet o pedido fica esperando sem dizer nada: este aviso explica por que a tela parou. */
export function SemInternet() {
  const naRede = useSyncExternalStore(ouvir, () => navigator.onLine, () => true);
  const { isWebSocketConnected, hasEverConnected } = useConvexConnectionState();
  const parado = hasEverConnected && !isWebSocketConnected;
  const [caiu, setCaiu] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setCaiu(parado), parado ? PACIENCIA_MS : 0);
    return () => clearTimeout(timer);
  }, [parado]);
  const mostrar = !naRede || (caiu && parado);
  return (
    // Passa por cima das janelas, mas nunca segura um toque: o botão de fechar embaixo continua valendo.
    <div role="status" className="pointer-events-none fixed inset-x-0 top-[max(0.5rem,env(safe-area-inset-top))] z-[100] flex justify-center px-3">
      {mostrar && (
        <p className="flex items-center gap-2 rounded-2xl bg-stone-900 px-4 py-2.5 text-base text-white shadow-lg">
          <WifiOff className="size-5 shrink-0" aria-hidden="true" />
          {naRede ? "A conexão está ruim. Continuo assim que ela voltar." : "Sem internet. Continuo assim que ela voltar."}
        </p>
      )}
    </div>
  );
}
