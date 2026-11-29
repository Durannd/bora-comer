import type { NextConfig } from "next";

// Cabeçalhos de segurança em todas as rotas. Sem CSP de scripts completa (quebraria Convex/Next):
// só `frame-ancestors` contra clickjacking. O microfone fica liberado para o próprio site (entrada por voz).
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Permissions-Policy", value: 'microphone=(self), camera=(self "https://*.avaturn.dev" "https://*.avaturn.me"), geolocation=(), payment=(), usb=(), browsing-topics=()' },
];

const nextConfig: NextConfig = {
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
