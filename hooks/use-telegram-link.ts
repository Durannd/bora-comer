"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";

/** QR gerado no navegador (o código de uso único nunca vai para um serviço de terceiros). */
export function useQr(url: string | null) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    let alive = true;
    QRCode.toDataURL(url, { width: 360, margin: 1, errorCorrectionLevel: "M", color: { dark: "#2b1d14", light: "#ffffff" } })
      .then((s) => alive && setSrc(s))
      .catch(() => alive && setSrc(null));
    return () => {
      alive = false;
    };
  }, [url]);
  return url ? src : null;
}

/** Minutos que faltam para o código vencer (atualiza a cada 15 s). */
export function useMinutesLeft(expiresAt: number | null) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!expiresAt) return;
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, [expiresAt]);
  return expiresAt ? Math.max(0, Math.ceil((expiresAt - now) / 60000)) : null;
}

/** Celular ou tablet (toque): mostra o botão em vez do QR. */
export function useIsTouch() {
  const [touch, setTouch] = useState(false);
  useEffect(() => {
    const mql = window.matchMedia("(pointer: coarse)");
    const sync = () => setTouch(mql.matches);
    sync();
    mql.addEventListener("change", sync);
    return () => mql.removeEventListener("change", sync);
  }, []);
  return touch;
}
