"use client";

import QRCode from "qrcode";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";

type PaymentQrProps = {
  value: string;
  label: string;
  className?: string;
};

/** QR local do link Solana Pay: nenhuma imagem externa nem serviço de terceiros no navegador. */
export function PaymentQr({ value, label, className }: PaymentQrProps) {
  const [result, setResult] = useState<{ value: string; svg: string | null; failed: boolean }>({ value, svg: null, failed: false });

  useEffect(() => {
    let alive = true;
    QRCode.toString(value, {
      type: "svg",
      margin: 1,
      width: 280,
      errorCorrectionLevel: "M",
      color: { dark: "#23170f", light: "#ffffff" },
    })
      .then((generated) => {
        if (alive) setResult({ value, svg: generated, failed: false });
      })
      .catch(() => {
        if (alive) setResult({ value, svg: null, failed: true });
      });
    return () => {
      alive = false;
    };
  }, [value]);

  const current = result.value === value ? result : { svg: null, failed: false };

  if (current.failed) {
    return (
      <div className={cn("grid place-items-center rounded-2xl border border-dashed bg-white p-4 text-center text-sm text-muted-foreground", className)} role="alert">
        Não foi possível gerar o QR neste aparelho. Use o botão de copiar o link de pagamento.
      </div>
    );
  }

  if (!current.svg) {
    return (
      <div className={cn("grid place-items-center rounded-2xl border bg-white p-2", className)} role="status" aria-label="Gerando QR de pagamento">
        <div className="bg-muted aspect-square w-full animate-pulse rounded-xl" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div
      role="img"
      aria-label={label}
      className={cn("overflow-hidden rounded-2xl border bg-white p-2 shadow-sm [&>svg]:block [&>svg]:h-auto [&>svg]:w-full", className)}
      dangerouslySetInnerHTML={{ __html: current.svg }}
    />
  );
}
