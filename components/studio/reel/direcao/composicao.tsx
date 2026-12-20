// Reel com direção de arte: mesma linha do tempo do Reel clássico (duração, voz e falas do personagem não
// mudam), outro desenho. Sem direção válida, ReelComposition segue no caminho de sempre.
import { Audio } from "@remotion/media";
import { useMemo, useState } from "react";
import { AbsoluteFill, Img, Sequence, useVideoConfig } from "remotion";
import { ESTILO, type Cena, type Direcao, type Medido } from "../../../../convex/lib/direcao";
import { voiceWindows } from "../../../../convex/lib/reel";
import { drawableCharacter, type ReelInputProps } from "../../../../convex/lib/render";
import { reelTimeline } from "../timeline";
import { CAUDA, PalcoCtx, TempoCtx, type Palco, type Tempo } from "./base";
import { Letreiro, SISTEMAS, SISTEMAS_ANTIGOS } from "./estilos";
import { parDe, useParPronto } from "./fontes";
import { EntradaCena, type Saida } from "./transicoes";
import { AberturaPersonagem, CenaPersonagem, FechoPersonagem } from "./personagem";

function Logo({ url, lado }: { url: string; lado: number }) {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  return (
    <div style={{ width: lado, height: lado, background: "#ffffff", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <Img src={url} onError={() => setOk(false)} style={{ width: "82%", height: "82%", objectFit: "contain" }} />
    </div>
  );
}

export function DirecaoReel({ props: entrada, direcao: d }: { props: ReelInputProps; direcao: Direcao }) {
  const { fps } = useVideoConfig();
  const pronto = useParPronto(d.fontes);
  const props = useMemo(() => ({ ...entrada, character: drawableCharacter(entrada.character) }), [entrada]);
  const tl = reelTimeline(props, fps);
  const voices = useMemo(() => voiceWindows(tl), [tl]);
  const { takes } = props;
  const nome = props.brandName?.trim() || undefined;
  const medidos = new Map(takes.map((t, i): [string, Medido] => [t.src, { foco: d.cenas[i]?.foco, rosto: d.cenas[i]?.rosto, perto: d.cenas[i]?.perto }]));
  const palco: Palco = { d, par: parDe(d.fontes), marca: nome, handle: props.handle, total: tl.items.length, voices, medidos };
  if (!pronto) return <AbsoluteFill style={{ background: d.paleta.fundo }} />;
  const { Abertura, Cena: CenaEstilo, Fecho } = (d.efeitos ? SISTEMAS : SISTEMAS_ANTIGOS)[d.estilo];
  const padrao: Cena = { layout: ESTILO[d.estilo].layouts[0], enquadramento: "medio", movimento: "aproxima", transicao: ESTILO[d.estilo].transicoes[0], segundos: 2, espelho: false };
  // A 1ª cena inverte a composição da abertura: a mesma foto não aparece duas vezes no mesmo desenho.
  const lado1 = { revista: d.abertura === 0, cartaz: d.abertura === 1, cinema: d.abertura === 1, bastidor: d.cenas[0].espelho, colagem: d.abertura === 0, vitrine: d.abertura === 0, retro: d.abertura === 1 }[d.estilo];
  const cenaDe = (i: number) => (i === 0 ? { ...d.cenas[0], espelho: lado1 } : d.cenas[i]) ?? { ...padrao, layout: ESTILO[d.estilo].layouts[i % ESTILO[d.estilo].layouts.length] };
  const narracao = props.narration ?? [];
  const vozDe = (slot: string, i?: number) => tl.narration.find((w) => w.slot === slot && (i === undefined || w.takeIndex === i));
  const hook = props.hook.trim();
  // Abertura: fala do personagem, ou o gancho escrito. Ela toma o começo da 1ª cena e depois a cena entra.
  const vozGancho = vozDe("gancho");
  const primeira = tl.items[0]?.frames ?? 0;
  const textoCena1 = takes[0]?.overlay.trim();
  const vozCena1 = vozDe("corte", 0);
  const aberturaFim = tl.hook
    ? tl.hook.frames + 4
    : hook
      ? textoCena1
        ? Math.min(vozCena1 ? vozCena1.from : primeira, Math.max(Math.round(primeira * 0.55), vozGancho ? vozGancho.from + vozGancho.frames : 0))
        : primeira
      : 0;
  // Sobrou pouco tempo para ler a cena 1 depois da abertura: a abertura fica com a cena inteira.
  const dividir = aberturaFim > 0 && primeira - aberturaFim >= (textoCena1 ? (d.estilo === "cinema" ? 58 : 36) : 24);
  const corteAbertura = dividir ? aberturaFim : primeira;
  // Fecho com uma foto do meio do vídeo: a da última cena acabou de passar e a primeira já abriu.
  const fotos = takes.slice(0, tl.items.length).filter((t) => t.kind === "image");
  const ultima = fotos[Math.floor((fotos.length - 1) / 2)] ?? takes[0];
  const iUltima = takes.indexOf(ultima);
  const ctaLine = tl.ctaLine;
  const ctaAudio = (ctaLine?.line as { audioUrl?: string } | undefined)?.audioUrl;
  const vozCta = vozDe("cta");
  const dividida = aberturaFim > 0 && dividir;
  const fecho = d.transicaoFecho ?? ESTILO[d.estilo].transicoes[0];
  // Ponto de onde as formas abrem: perto do meio, do lado para onde a cena pende.
  const focoDe = (espelho: boolean) => ({ x: espelho ? 440 : 640, y: 900 });
  const saidaPara = (tipo: Saida["tipo"], em: number, espelho: boolean): Saida => ({ tipo, em, espelho, foco: focoDe(espelho) });
  const comSentido = (s: Saida | undefined, sentido: Saida["sentido"]) => s && { ...s, sentido };
  /** O que entra por cima da cena i (a próxima, ou o fecho), no quadro em que esta termina. */
  const depoisDe = (i: number, frames: number): Saida | undefined => (i + 1 < tl.items.length ? saidaPara(cenaDe(i + 1).transicao, frames, cenaDe(i + 1).espelho) : tl.cta.frames ? saidaPara(fecho, frames, false) : undefined);
  // A transição também é câmera: quem entra ou sai atravessando avança, quem vai para trás da folha nova recua.
  // A 1ª cena repete a foto da abertura, que recua: segue no mesmo sentido, para a foto não ir e voltar.
  // Vale para a cena inteira: duas janelas da mesma foto nunca andam uma contra a outra.
  const sentidoDe = (i: number, from: number): 1 | -1 => {
    const proxima = depoisDe(i, 0)?.tipo;
    return (from > 0 && cenaDe(i).transicao === "atravessa") || proxima === "atravessa" ? 1 : proxima === "encaixe" || (i === 0 && dividida) || cenaDe(i).movimento === "afasta" || cenaDe(i).layout === "revela" ? -1 : 1;
  };
  const tempoDe = (i: number, from: number, frames: number): Tempo => ({ from, frames, sentido: sentidoDe(i, from), texto: takes[i].overlay.trim(), destaques: d.cenas[i]?.destaques, entrada: d.cenas[i]?.entrada, apoio: d.cenas[i]?.apoio });
  return (
    <PalcoCtx.Provider value={palco}>
      <AbsoluteFill style={{ background: d.paleta.fundo, overflow: "hidden" }}>
        {aberturaFim > 0 && takes[0] && (
          <Sequence from={0} durationInFrames={corteAbertura + CAUDA} premountFor={fps}>
            <TempoCtx.Provider value={{ from: 0, frames: corteAbertura, texto: tl.hook ? tl.hook.line.text.trim() : hook, destaques: d.destaquesGancho, abertura: true }}>
              <EntradaCena entra={{ tipo: "corte", cor: d.paleta.fundo2, foco: focoDe(false), semente: d.semente }} sai={comSentido(dividida ? saidaPara(cenaDe(0).transicao, corteAbertura, cenaDe(0).espelho) : depoisDe(0, corteAbertura), -1)}>
              {tl.hook && props.character ? (
                <AberturaPersonagem win={tl.hook} character={props.character} take={takes[0]} cena={cenaDe(0)} />
              ) : (
                <Abertura texto={hook} take={takes[0]} cena={cenaDe(0)} frames={corteAbertura} voz={vozGancho ? { delay: vozGancho.from, frames: vozGancho.frames } : undefined} />
              )}
              </EntradaCena>
            </TempoCtx.Provider>
          </Sequence>
        )}
        {tl.items.map((it, i) => {
          if (i === 0 && aberturaFim > 0 && !dividir) return null;
          const inicio = i === 0 && aberturaFim > 0 ? corteAbertura : 0;
          const from = it.from + inicio;
          const frames = it.frames - inicio;
          const cena = cenaDe(i);
          const w = vozDe("corte", i);
          const pip = props.character ? tl.pips.find((x) => x.takeIndex === i) : undefined;
          const texto = takes[i].overlay.trim();
          // O letreiro cobre metade da foto: com gente nela, vale o desenho comum do estilo.
          const Desenho = cena.layout === "letreiro" && texto && frames >= 44 && !cena.rosto ? Letreiro : CenaEstilo;
          return (
            <Sequence key={i} from={from} durationInFrames={frames + CAUDA} premountFor={fps}>
              <TempoCtx.Provider value={tempoDe(i, from, frames)}>
                <EntradaCena entra={{ tipo: from === 0 ? "corte" : cena.transicao, cor: (i + (d.semente % 2)) % 2 ? d.paleta.fundo : d.paleta.fundo2, espelho: cena.espelho, foco: focoDe(cena.espelho), semente: d.semente + i }} sai={comSentido(depoisDe(i, frames), sentidoDe(i, from))}>
                  {pip && props.character ? (
                    <CenaPersonagem win={pip} character={props.character} take={takes[i]} cena={cena} frames={frames} from={from} texto={texto} />
                  ) : (
                    <Desenho take={takes[i]} cena={cena} i={i} frames={frames} from={from} texto={texto} voz={w ? { delay: w.from - from, frames: w.frames } : undefined} />
                  )}
                </EntradaCena>
              </TempoCtx.Provider>
            </Sequence>
          );
        })}
        {tl.cta.frames > 0 && (
          <Sequence from={tl.cta.from} durationInFrames={tl.cta.frames} premountFor={fps}>
            <TempoCtx.Provider value={{ from: tl.cta.from, frames: tl.cta.frames, texto: props.cta.trim(), destaques: d.destaquesChamada, sentido: fecho === "atravessa" ? 1 : undefined }}>
              <EntradaCena entra={{ tipo: fecho, cor: d.paleta.fundo2, foco: focoDe(false), semente: d.semente + 99 }}>
                {ctaLine && props.character ? (
                  <FechoPersonagem win={{ ...ctaLine, from: ctaLine.from - tl.cta.from }} character={props.character} cta={props.cta} handle={props.handle} nome={nome} />
                ) : (
                  <Fecho cta={props.cta} nome={nome} handle={props.handle} logo={props.logoUrl ? <Logo url={props.logoUrl} lado={126} /> : undefined} ctaUrl={props.ctaUrl} ultima={ultima} cena={cenaDe(iUltima)} frames={tl.cta.frames} voz={vozCta ? { delay: vozCta.from - tl.cta.from, frames: vozCta.frames } : undefined} />
                )}
              </EntradaCena>
            </TempoCtx.Provider>
          </Sequence>
        )}
        {/* As vozes ficam fora das cenas: a fala nunca é cortada por uma transição. */}
        {tl.narration.map((w) => {
          const url = narracao[w.blockIndex]?.audioUrl;
          return url ? (
            <Sequence key={`n${w.blockIndex}`} from={w.from} durationInFrames={w.frames + 2} layout="none">
              <Audio src={url} />
            </Sequence>
          ) : null;
        })}
        {tl.pips.map((w) => {
          const url = (w.line as { audioUrl?: string }).audioUrl;
          return url ? (
            <Sequence key={`p${w.lineIndex}`} from={w.from} durationInFrames={w.frames + 2} layout="none">
              <Audio src={url} />
            </Sequence>
          ) : null;
        })}
        {ctaLine && ctaAudio && (
          <Sequence from={ctaLine.from} durationInFrames={ctaLine.frames + 2} layout="none">
            <Audio src={ctaAudio} />
          </Sequence>
        )}
      </AbsoluteFill>
    </PalcoCtx.Provider>
  );
}
