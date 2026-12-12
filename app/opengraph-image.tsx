import { ImageResponse } from "next/og";

export const alt = "Ravi: social media e influencer do seu negócio, numa plataforma só";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

// Cartão de compartilhamento do site, gerado no build com as cores da marca.
export default function OpengraphImage() {
  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: 80,
        background: "#23170f",
        color: "#fbf7f2",
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 24, fontSize: 48 }}>
        <div
          style={{
            display: "flex",
            width: 84,
            height: 84,
            borderRadius: 42,
            alignItems: "center",
            justifyContent: "center",
            background: "#e9a23b",
            color: "#23170f",
            fontSize: 52,
          }}
        >
          R
        </div>
        Ravi
      </div>
      <div style={{ display: "flex", fontSize: 82, lineHeight: 1.05, letterSpacing: -2 }}>
        Social media e influencer do seu negócio, numa plataforma só.
      </div>
      <div style={{ display: "flex", fontSize: 34, color: "#cdbfb0" }}>Você pede por mensagem, confere e dá o ok.</div>
    </div>,
    size,
  );
}
