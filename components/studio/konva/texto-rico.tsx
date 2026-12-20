"use client";

// Desenho do texto composto em letras.ts: cada trecho com a própria letra e cor, e os oito destaques. O traço
// à mão, o marca-texto e a placa usam semente tirada do próprio texto: a mesma frase sai sempre igual.
import { useMemo } from "react";
import { Group, Image as KImage, Line, Rect, Text as KText } from "react-konva";
import { sementeDe } from "@/convex/lib/direcao";
import type { TextLayer } from "@/convex/lib/slides";
import { mulberry } from "./acaso";
import { linhaAMao, pincelada, rasgado, voltaAMao } from "./formas";
import { baseDa, medir, pincel, type Composto, type Letra, type Linha, type Trecho } from "./letras";

const estiloDe = (l: Letra) => `${l.italico ? "italic " : ""}${l.peso}`;

/** Só a linha da letra. Desenha grosso e apaga o miolo: fonte variável não mostra as emendas por dentro. */
function contornoDe(t: Trecho, cor: string): { canvas: HTMLCanvasElement; m: number; k: number } | null {
  const k = 1.5;
  const esp = Math.max(2.4, t.px * 0.026);
  const m = Math.ceil(esp * 2 + t.px * 0.3);
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil((t.w - t.folga * 2 + m * 2) * k);
  canvas.height = Math.ceil((t.px * 1.5 + m * 2) * k);
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.scale(k, k);
  g.font = pincel(t.letra, t.px).font;
  g.lineJoin = "round";
  g.strokeStyle = g.fillStyle = cor;
  const y = m + t.px * 1.1;
  const letras = (f: (c: string, x: number) => void) => {
    if (!t.letra.tracking) return f(t.texto, m);
    let x = m;
    for (const c of t.texto) {
      f(c, x);
      x += pincel(t.letra, t.px).measureText(c).width + t.letra.tracking * t.px;
    }
  };
  g.lineWidth = esp * 2;
  letras((c, x) => g.strokeText(c, x, y));
  g.globalCompositeOperation = "destination-out";
  letras((c, x) => g.fillText(c, x, y));
  return { canvas, m, k };
}

function Contorno({ t, base, cor }: { t: Trecho; base: number; cor: string }) {
  const c = useMemo(() => contornoDe(t, cor), [t, cor]);
  if (!c) return null;
  return <KImage image={c.canvas} x={t.x - c.m} y={base - c.m - t.px * 1.1} width={c.canvas.width / c.k} height={c.canvas.height / c.k} listening={false} />;
}

function Letras({ t, base, cor, sombra }: { t: Trecho; base: number; cor: string; sombra?: object }) {
  return (
    <KText
      x={t.x}
      y={base - baseDa(t.letra, t.px)}
      text={t.texto}
      fontSize={t.px}
      fontFamily={t.letra.familia}
      fontStyle={estiloDe(t.letra)}
      letterSpacing={(t.letra.tracking ?? 0) * t.px}
      lineHeight={1}
      wrap="none"
      fill={cor}
      listening={false}
      {...sombra}
    />
  );
}

/** Marca-texto: duas passadas da caneta, beirada torta e ponta que sobra. */
function marcaTexto(w: number, h: number, semente: number): number[] {
  const r = mulberry(semente);
  const n = 10;
  const ondula = () => Array.from({ length: n + 1 }, () => (r() - 0.5) * h * 0.07);
  const [a, b, cai] = [ondula(), ondula(), (r() - 0.6) * h * 0.14];
  const out: number[] = [];
  for (let i = 0; i <= n; i++) out.push((w * i) / n, a[i] + (cai * i) / n);
  out.push(w + h * 0.05 * r(), h * 0.4, w - h * 0.06 * r(), h * 0.62);
  for (let i = n; i >= 0; i--) out.push((w * i) / n, h + b[i] + (cai * i) / n);
  out.push(-h * 0.05 * r(), h * 0.55, h * 0.04 * r(), h * 0.3);
  return out;
}

/** O que vai atrás da palavra. */
function Atras({ t, l, seco }: { t: Trecho; l: Linha; seco?: string }) {
  const p = t.pronto;
  if (!p) return null;
  const semente = sementeDe(t.texto);
  const alto = l.alto * (t.px / l.px);
  const [x, w] = [t.x - t.folga, t.w];
  if (p.modo === "marca") {
    const y = l.base - alto * 1.02;
    return <Line x={x} y={y} points={marcaTexto(w, alto * 1.2, semente)} closed tension={0.22} fill={p.cor} listening={false} />;
  }
  if (p.modo === "placa") {
    const pad = t.px * 0.13;
    // Letra clara com perna (p, ç, q) não pode sair da placa: sumiria no papel.
    const h = alto + pad * 2 + (/[gjpqyç,]/.test(t.texto) ? t.px * 0.1 : 0);
    const y = l.base - alto - pad;
    // A placa fala a língua do estilo: papel rasgado, plaqueta redonda ou bloco seco.
    if (seco === "colagem") return <Line x={x + w / 2} y={y + h / 2} offsetX={w / 2} offsetY={h / 2} rotation={-1.6} points={rasgado(w, h, semente)} closed fill={p.cor} listening={false} />;
    const raio = seco === "vitrine" ? h / 2 : seco === "retro" ? h * 0.22 : 0;
    const extra = seco === "vitrine" ? h * 0.04 : 0;
    return <Rect x={x - extra} y={y} width={w + extra * 2} height={h} cornerRadius={raio} fill={p.cor} listening={false} />;
  }
  if (p.modo === "sublinha") {
    const e = Math.max(5, t.px * 0.075);
    const pts = linhaAMao(w * 1.04, t.px * 0.05, semente);
    return <Line x={x - w * 0.02} y={l.base + t.px * 0.15} points={pincelada(pts, e, semente)} closed fill={p.cor} listening={false} />;
  }
  if (p.modo === "circula") {
    const [pw, ph] = [w * 1.06 + t.px * 0.12, alto * 1.12 + t.px * 0.46];
    const meio = l.base - alto * 0.46;
    return <Line x={x + w / 2 - pw / 2} y={meio - ph / 2} points={pincelada(voltaAMao(pw, ph, semente), Math.max(5.5, t.px * 0.062), semente)} closed fill={p.cor} listening={false} />;
  }
  return null;
}

export function Letreiro({ m, layer, W, padX, foto, seco }: { m: Composto; layer: TextLayer; W: number; padX: number; foto: boolean; seco?: string }) {
  const s = layer.sombra;
  const dura = s && !s.blur;
  const suave = s?.blur ? { shadowColor: s.cor, shadowOpacity: s.op ?? 1, shadowBlur: s.blur * W, shadowOffsetX: s.x * W, shadowOffsetY: s.y * W } : undefined;
  // Palavra colorida em cima de foto: um halo escuro curto segura a leitura onde o véu é mais fraco.
  const halo = foto ? { shadowColor: "#000000", shadowOpacity: 0.5, shadowBlur: m.px * 0.3 } : undefined;
  const passos = dura ? Math.max(1, Math.min(14, Math.ceil((Math.max(Math.abs(s.x), Math.abs(s.y)) * W) / 1.6))) : 0;
  return (
    <Group x={padX} listening={false}>
      {layer.bgColor && layer.estilo &&
        m.linhas.map((l, i) => {
          const pad = l.px * 0.2;
          // A tarja vai até a próxima: sem fresta de foto entre as linhas.
          const prox = m.linhas[i + 1];
          const h = Math.max(l.alto + pad * 2.15, prox ? prox.base - prox.alto - pad - (l.base - l.alto - pad) + 1 : 0);
          return <Rect key={i} x={l.x - pad} y={l.base - l.alto - pad} width={l.w + pad * 2} height={h} fill={layer.bgColor} />;
        })}
      {m.linhas.map((l, i) => (
        <Group key={i} x={l.x}>
          {l.trechos.map((t, j) => (
            <Atras key={j} t={t} l={l} seco={seco} />
          ))}
        </Group>
      ))}
      {/* Sombra dura: a letra repetida passo a passo, como letra de caixa pintada. */}
      {dura &&
        m.linhas.flatMap((l, i) =>
          Array.from({ length: passos }, (_, k) => (
            <Group key={`${i}:${k}`} x={l.x + (s.x * W * (passos - k)) / passos} y={(s.y * W * (passos - k)) / passos}>
              {l.trechos.filter((t) => t.pronto?.modo !== "placa" && t.pronto?.modo !== "marca" && t.pronto?.modo !== "contorno").map((t, j) => (
                <Letras key={j} t={t} base={l.base} cor={s.cor} />
              ))}
            </Group>
          )),
        )}
      {m.linhas.map((l, i) => (
        <Group key={i} x={l.x}>
          {l.trechos.map((t, j) =>
            t.pronto?.modo === "contorno" ? (
              <Contorno key={j} t={t} base={l.base} cor={t.pronto.cor} />
            ) : (
              <Letras key={j} t={t} base={l.base} cor={t.pronto?.letra ?? layer.color} sombra={suave ?? (t.pronto && t.pronto.modo !== "placa" && t.pronto.modo !== "marca" ? halo : undefined)} />
            ),
          )}
        </Group>
      ))}
    </Group>
  );
}

/** Nome da casa dando a volta num selo: o texto se repete até fechar o círculo, com o espaço igualado. */
export function TextoEmAnel({ layer, caixa }: { layer: TextLayer; caixa: number }) {
  const e = layer.estilo;
  const letras = useMemo(() => {
    const l: Letra = { familia: e ? `"${e.familia}"` : "sans-serif", peso: e?.peso ?? layer.weight };
    const px = layer.size * 1080;
    const raio = caixa / 2 - px * 0.9;
    const volta = Math.PI * 2 * raio;
    const uma = `${layer.text.trim().toLocaleUpperCase("pt-BR")} • `;
    const vezes = Math.max(1, Math.round(volta / (medir(uma, l, px) * 1.14)));
    const texto = uma.repeat(vezes);
    const sobra = (volta - medir(texto, l, px)) / texto.length;
    let a = 0;
    return [...texto].map((c) => {
      const w = medir(c, l, px) + sobra;
      const ang = (a + w / 2) / raio;
      a += w;
      return { c, ang, w, px, raio, l };
    });
  }, [e, layer, caixa]);
  return (
    <Group x={caixa / 2} y={caixa / 2} listening={false}>
      {letras.map((t, i) => (
        <Group key={i} rotation={(t.ang * 180) / Math.PI - 90}>
          <KText x={0} y={-t.raio - t.px * 0.75} offsetX={medir(t.c, t.l, t.px) / 2} text={t.c} fontSize={t.px} fontFamily={t.l.familia} fontStyle={String(t.l.peso)} lineHeight={1} wrap="none" fill={layer.color} rotation={0} />
        </Group>
      ))}
    </Group>
  );
}
