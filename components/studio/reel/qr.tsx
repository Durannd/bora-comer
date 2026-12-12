// QR do link da chamada (wa.me, iFood), usado nos cartões finais do Reel.
import QRCode from "qrcode";
import { useMemo } from "react";

export function QrCode({ url, size }: { url: string; size: number }) {
  const qr = useMemo(() => {
    try {
      return QRCode.create(url, { errorCorrectionLevel: "M" }).modules;
    } catch {
      return null;
    }
  }, [url]);
  if (!qr) return null;
  const n = qr.size;
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.data[y * n + x]) d += `M${x} ${y}h1v1h-1z`;
  return (
    <svg width={size} height={size} viewBox={`-2 -2 ${n + 4} ${n + 4}`} style={{ display: "block" }}>
      <rect x={-2} y={-2} width={n + 4} height={n + 4} fill="#ffffff" />
      <path d={d} fill="#111111" />
    </svg>
  );
}
