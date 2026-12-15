import type { NextConfig } from "next";

// Cabeçalhos de segurança em todas as rotas. Sem CSP de scripts completa (quebraria Convex/Next):
// só diretivas que não tocam em script, conexão nem mídia: clickjacking (`frame-ancestors`), `<base>` injetada,
// plugins e formulário para outro site. O microfone fica liberado para o próprio site (entrada por voz).
const securityHeaders = [
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Permissions-Policy", value: 'microphone=(self), camera=(self "https://*.avaturn.dev" "https://*.avaturn.me"), geolocation=(), payment=(), usb=(), browsing-topics=()' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  // AVIF primeiro (menor) e menos larguras: fotos e HTML mais leves, sem imagem maior que a tela pede.
  images: { formats: ["image/avif", "image/webp"], deviceSizes: [640, 828, 1200, 1920] },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    return [
      ...["boca-a-boca-ten.vercel.app", "boca-a-boca.vercel.app"].map((host) => ({
        source: "/:path*",
        has: [{ type: "host" as const, value: host }],
        destination: "https://ravi-social.vercel.app/:path*",
        permanent: true,
      })),
    ];
  },
};

export default nextConfig;
