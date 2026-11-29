// Lip-sync: volume do áudio da fala por quadro (0..1). Decodifica o arquivo uma vez (Web Audio, presente
// no Player, no render do navegador e no Chrome do servidor) e segura o render até ter o envelope.
// Sem dependência nova (@remotion/media-utils faria o mesmo, mas não está nas dependências do app).
import { useEffect, useState } from "react";
import { continueRender, delayRender } from "remotion";

const cache = new Map<string, Promise<number[]>>();

async function envelope(src: string, fps: number): Promise<number[]> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`Áudio da fala indisponível (HTTP ${res.status}).`);
  const ctx = new OfflineAudioContext(1, 1, 44100);
  const buffer = await ctx.decodeAudioData(await res.arrayBuffer());
  const data = buffer.getChannelData(0);
  const per = Math.max(1, Math.floor(buffer.sampleRate / fps));
  const out: number[] = [];
  for (let i = 0; i < data.length; i += per) {
    let sum = 0;
    const end = Math.min(data.length, i + per);
    for (let j = i; j < end; j++) sum += data[j] * data[j];
    out.push(Math.sqrt(sum / (end - i)));
  }
  // Normaliza pelo pico robusto (percentil 95) e corta o ruído de fundo.
  const sorted = [...out].sort((a, b) => a - b);
  const peak = sorted[Math.floor(sorted.length * 0.95)] || 1;
  return out.map((v) => {
    const n = Math.min(1, v / peak);
    return n < 0.12 ? 0 : Math.round(Math.min(1, (n - 0.12) / 0.7) * 100) / 100;
  });
}

/** Envelope do áudio (um valor por quadro) ou null enquanto carrega / sem áudio. */
export function useAudioEnvelope(src: string | undefined, fps: number): number[] | null {
  const [env, setEnv] = useState<{ src: string; values: number[] } | null>(null);
  // O delayRender nasce junto com o componente: o quadro não é capturado antes do envelope chegar.
  const [handle] = useState(() => (src ? delayRender("Lendo o áudio da fala do personagem", { timeoutInMilliseconds: 25_000 }) : null));
  useEffect(() => {
    if (!src) return;
    let alive = true;
    const key = `${fps}:${src}`;
    if (!cache.has(key)) cache.set(key, envelope(src, fps));
    cache
      .get(key)!
      .then((values) => {
        if (alive) setEnv({ src, values });
      })
      .catch((error: unknown) => {
        cache.delete(key);
        // Sem o envelope a boca segue as palavras da legenda (o vídeo sai do mesmo jeito).
        console.warn("reel.audioEnvelope", error);
      })
      .finally(() => {
        if (handle !== null) continueRender(handle);
      });
    return () => {
      alive = false;
    };
  }, [src, fps, handle]);
  return env && env.src === src ? env.values : null;
}

/** Boca a partir do envelope com leve suavização (média de 3 quadros). */
export function mouthFromEnvelope(values: number[], frame: number): number {
  if (frame < 0 || frame >= values.length) return 0;
  const a = values[frame - 1] ?? values[frame];
  const b = values[frame];
  const c = values[frame + 1] ?? values[frame];
  return Math.round(((a + 2 * b + c) / 4) * 100) / 100;
}
