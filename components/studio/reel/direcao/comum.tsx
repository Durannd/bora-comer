// O que os estilos dividem: o contrato de um estilo, as medidas da tela e o QR do fecho.
import type { ReactNode } from "react";
import { useCurrentFrame } from "remotion";
import { AREA, type Cena as CenaDir } from "../../../../convex/lib/direcao";
import type { ReelTake } from "../timeline";
import { QrCode } from "../qr";
import { trecho, usePalco, type Caixa, type CenaProps, type Voz } from "./base";
import { Rotulo } from "./texto";

export type AberturaProps = { texto: string; take: ReelTake; cena: CenaDir; frames: number; voz?: Voz };
export type FechoProps = { cta: string; nome?: string; handle?: string; logo?: ReactNode; ctaUrl?: string; ultima?: ReelTake; cena?: CenaDir; voz?: Voz; frames: number };
export type TituloProps = { texto: string; caixa: Caixa; voz?: Voz; atraso?: number; max?: number; invertido?: boolean };
export type Sistema = { Fundo: (p: { children?: ReactNode }) => ReactNode; Titulo: (p: TituloProps) => ReactNode; Abertura: (p: AberturaProps) => ReactNode; Cena: (p: CenaProps) => ReactNode; Fecho: (p: FechoProps) => ReactNode };

/** Fio que se risca quando a cena entra. Na direção antiga ele já nasce inteiro. */
export function Fio({ x, y, w, h = 3, cor, atraso = 0 }: { x: number; y: number; w: number; h?: number; cor: string; atraso?: number }) {
  const { d } = usePalco();
  const frame = useCurrentFrame();
  return <div style={{ position: "absolute", left: x, top: y, width: d.efeitos ? w * trecho(frame, atraso, atraso + 20) : w, height: h, background: cor }} />;
}

export const TELA: Caixa = { x: 0, y: 0, w: 1080, h: 1920 };
export const COL = AREA.dir - AREA.esq;
export const COL_BAIXO = AREA.dirBaixo - AREA.esq;

export function Qr({ url, x, y, cor, texto }: { url?: string; x: number; y: number; cor: string; texto: string }) {
  const { par } = usePalco();
  const frame = useCurrentFrame();
  if (!url) return null;
  return (
    <div style={{ opacity: trecho(frame, 16, 26) }}>
      <div style={{ position: "absolute", left: x, top: y, background: "#fff", padding: 8 }}>
        <QrCode url={url} size={180} />
      </div>
      <Rotulo x={x + 224} y={y + 56} w={300} cor={cor} fonte={par.corpo} px={36}>
        {texto}
      </Rotulo>
    </div>
  );
}
