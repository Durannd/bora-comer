"use client";

// Por cima do desenho da foto: um alvo tocável em cada texto e o campo que abre no lugar dele.
// Só carregue este arquivo no cliente (mede a letra com o Konva).
import { Pencil } from "lucide-react";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Button } from "@/components/ui/button";
import { fundoDoTexto } from "@/convex/lib/destaque";
import { lookUpper } from "@/convex/lib/looks";
import { ASPECTS, LIMITS, LINE_HEIGHT, type Aspect, type Slide, type TextLayer } from "@/convex/lib/slides";
import { cn } from "@/lib/utils";
import { useWidth } from "../slide-canvas";
import { brandFonts, familyOf, themedFonts } from "./fonts";
import { contextoDe, measureText, useFontsVersion, type TextMetrics } from "./slide-stage";
import { areaDaLetra, encaixar, menorLetra, podeMexer, textoDoCampo, textoNoPonto, type Alvo } from "./texto-editavel";

const W = 1080;
const ALVO = 44;
/** Campo com letra menor que isso faz o iPhone dar zoom sozinho. */
const LETRA_DO_CAMPO = 16;

export type CamadaDeTextosProps = {
  slide: Slide;
  aspect: Aspect;
  editandoId?: string;
  /** Salvando ou com outro texto aberto: os alvos esperam. */
  parado: boolean;
  /** O texto como estava antes das mudanças desta visita. */
  origemDe: (l: TextLayer) => TextLayer | undefined;
  onAbrir: (id: string) => void;
  /** `null`: tirar o texto da foto. */
  onPronto: (antes: TextLayer, nova: TextLayer | null) => void;
  onCancelar: () => void;
};

export function CamadaDeTextos({ slide, aspect, editandoId, parado, origemDe, onAbrir, onPronto, onCancelar }: CamadaDeTextosProps) {
  const H = (ASPECTS[aspect].h / ASPECTS[aspect].w) * W;
  const [ref, largura] = useWidth<HTMLDivElement>();
  const escala = largura / W;
  const versao = useFontsVersion(slide);
  const fontes = useMemo(() => themedFonts(brandFonts(), slide.theme), [slide.theme]);
  const medir = useCallback((l: TextLayer) => measureText(l, W, familyOf(fontes, l, slide.look), slide.look, H, contextoDe(slide, l)), [fontes, slide, H]);
  const textos = useMemo(
    () =>
      slide.layers.filter(podeMexer).map((camada) => {
        const m = medir(camada);
        const alvo: Alvo = { id: camada.id, cx: camada.x * W, cy: camada.y * H, w: m.boxW, h: m.height, giro: camada.rotation ?? 0, letra: areaDaLetra(m, camada) };
        return { camada, alvo };
      }),
    // A medida só vale depois que as fontes chegam.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [slide, H, medir, versao],
  );
  const aberto = textos.find((t) => t.camada.id === editandoId);

  function tocar(e: React.MouseEvent, id: string) {
    if (parado) return;
    const r = ref.current!.getBoundingClientRect();
    // Pelo teclado (detail 0) não há ponto: vale o texto em foco.
    const quem = e.detail ? (textoNoPonto(textos.map((t) => t.alvo), (e.clientX - r.left) / escala, (e.clientY - r.top) / escala) ?? id) : id;
    // Campo em foco ainda dentro do toque: é o que faz o iPhone abrir o teclado.
    flushSync(() => onAbrir(quem));
  }

  function fechar(id: string, acao: () => void) {
    const raiz = ref.current;
    acao();
    requestAnimationFrame(() => (raiz?.querySelector<HTMLElement>(`[data-texto="${CSS.escape(id)}"]`) ?? raiz?.querySelector<HTMLElement>("[data-texto]"))?.focus({ preventScroll: true }));
  }

  return (
    <div ref={ref} className="absolute inset-0">
      {largura > 0 &&
        textos.map(({ camada, alvo }) => {
          const [w, h] = [alvo.letra.w * escala, alvo.letra.h * escala];
          const [fw, fh] = [Math.max(ALVO, w + 12), Math.max(ALVO, h + 8)];
          return (
            <div
              key={camada.id}
              className={cn("pointer-events-none absolute", editandoId && "invisible")}
              style={{ left: (alvo.cx - alvo.w / 2) * escala, top: (alvo.cy - alvo.h / 2) * escala, width: alvo.w * escala, height: alvo.h * escala, transform: `rotate(${alvo.giro}deg)` }}
            >
              <button
                type="button"
                data-texto={camada.id}
                aria-label={`Mudar o texto: ${textoDoCampo(camada)}`}
                aria-disabled={parado}
                onClick={(e) => tocar(e, camada.id)}
                className="group pointer-events-auto absolute grid cursor-text place-items-center rounded-lg"
                style={{ left: alvo.letra.x * escala + (w - fw) / 2, top: alvo.letra.y * escala + (h - fh) / 2, width: fw, height: fh }}
              >
                <span
                  className="relative block rounded-md border border-dashed border-white/75 shadow-[0_0_0_1px_rgba(0,0,0,0.22)] group-hover:border-solid group-hover:border-white"
                  style={{ width: w + 10, height: h + 6 }}
                >
                  {/* Letra miúda: lápis menor e todo para fora, sem cobrir o fim da palavra. */}
                  <span className={cn("absolute grid place-items-center rounded-full bg-white text-stone-900 shadow ring-1 ring-black/15", h < 24 ? "-top-3.5 -right-3.5 size-4" : "-top-2.5 -right-2.5 size-5")}>
                    <Pencil className={h < 24 ? "size-2.5" : "size-3"} aria-hidden="true" />
                  </span>
                </span>
              </button>
            </div>
          );
        })}
      {aberto && largura > 0 && (
        <Campo
          key={aberto.camada.id}
          camada={aberto.camada}
          origem={origemDe(aberto.camada)}
          slide={slide}
          H={H}
          escala={escala}
          familia={aberto.camada.estilo ? `"${aberto.camada.estilo.familia}"` : familyOf(fontes, aberto.camada, slide.look)}
          medir={medir}
          onPronto={(nova) => fechar(aberto.camada.id, () => onPronto(aberto.camada, nova))}
          onCancelar={() => fechar(aberto.camada.id, onCancelar)}
        />
      )}
    </div>
  );
}

function Campo({
  camada,
  origem,
  slide,
  H,
  escala,
  familia,
  medir,
  onPronto,
  onCancelar,
}: {
  camada: TextLayer;
  origem?: TextLayer;
  slide: Slide;
  H: number;
  escala: number;
  familia: string;
  medir: (l: TextLayer) => TextMetrics;
  onPronto: (nova: TextLayer | null) => void;
  onCancelar: () => void;
}) {
  const inicial = textoDoCampo(camada);
  const [texto, setTexto] = useState(inicial);
  const [tirar, setTirar] = useState(false);
  const campo = useRef<HTMLTextAreaElement>(null);
  const caixa = useRef<HTMLDivElement>(null);
  const barra = useRef<HTMLDivElement>(null);
  const vazio = !texto.trim();
  const { camada: nova, cabe } = useMemo(
    () => (vazio || texto.trim() === inicial ? { camada, cabe: true } : encaixar({ camada, texto, origem, medir, W, H })),
    [camada, texto, vazio, inicial, origem, medir, H],
  );
  const m = useMemo(() => medir(nova), [medir, nova]);
  const e = camada.estilo;
  const real = menorLetra(m) * escala;
  const letra = Math.max(LETRA_DO_CAMPO, real);
  const [larguraFoto, alturaFoto] = [W * escala, H * escala];
  const largura = Math.min(larguraFoto - 12, m.boxW * escala * (letra / real));
  const altura = camada.anel ? 0 : m.height * escala;
  const ancora = e && !camada.anel ? (e.ancora ?? "topo") : "meio";

  /** O teclado cobre a parte de baixo da tela: o campo e os botões sobem até aparecer. */
  const mostrar = useEffectEvent(() => {
    const vv = window.visualViewport;
    const fim = vv ? vv.offsetTop + vv.height : window.innerHeight;
    const moldura = caixa.current!.parentElement!.parentElement!;
    // Numa gaveta curta não há o que rolar: abre espaço embaixo até os botões aparecerem.
    for (let i = 0; i < 4; i++) {
      for (const el of [campo.current!, barra.current!]) {
        el.style.scrollMargin = `12px 0 ${Math.max(0, window.innerHeight - fim) + 12}px`;
        el.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      const falta = barra.current!.getBoundingClientRect().bottom - fim;
      if (falta <= 0) return;
      moldura.style.marginBottom = `${(parseFloat(moldura.style.marginBottom) || 0) + falta + 12}px`;
    }
  });

  useLayoutEffect(() => {
    const [c, b, t] = [caixa.current!, barra.current!, campo.current!];
    t.style.height = "0";
    t.style.height = `${t.scrollHeight}px`;
    // Dentro da foto, e os botões logo embaixo do campo (se não houver lugar, passam da foto).
    c.style.translate = "0 0";
    const foto = c.parentElement!.getBoundingClientRect();
    const r = t.getBoundingClientRect();
    const dentro = (de: number, ate: number, max: number) => (de < 4 ? 4 - de : ate > max - 4 ? Math.max(4 - de, max - 4 - ate) : 0);
    const dx = dentro(r.left - foto.left, r.right - foto.left, foto.width);
    const dy = dentro(r.top - foto.top, r.bottom - foto.top, foto.height);
    c.style.translate = `${dx}px ${dy}px`;
    const topo = Math.min(r.bottom - foto.top + dy + 10, foto.height + 8);
    b.style.top = `${topo}px`;
    const moldura = c.parentElement!.parentElement!;
    moldura.style.marginBottom = `${Math.max(0, topo + b.offsetHeight - foto.height)}px`;
    mostrar();
    return () => {
      moldura.style.marginBottom = "";
    };
  }, [texto, tirar, cabe, letra, largura, altura]);

  useLayoutEffect(() => {
    const t = campo.current!;
    t.focus({ preventScroll: true });
    t.setSelectionRange(t.value.length, t.value.length);
    // No carrossel, a foto tocada vai para o meio da faixa.
    caixa.current!.parentElement!.parentElement!.scrollIntoView({ block: "nearest", inline: "center" });
    mostrar();
  }, []);

  useEffect(() => {
    const vv = window.visualViewport;
    const aoMudar = () => mostrar();
    vv?.addEventListener("resize", aoMudar);
    return () => vv?.removeEventListener("resize", aoMudar);
  }, []);

  const voltarAoCampo = () => {
    setTirar(false);
    campo.current?.focus();
  };
  const sair = useEffectEvent(() => (tirar ? voltarAoCampo() : onCancelar()));
  useEffect(() => {
    // Na janela, antes de todos: numa gaveta, o Esc fecharia a gaveta inteira.
    const tecla = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape" || ev.isComposing) return;
      ev.preventDefault();
      ev.stopImmediatePropagation();
      sair();
    };
    window.addEventListener("keydown", tecla, true);
    return () => window.removeEventListener("keydown", tecla, true);
  }, []);

  function confirmar() {
    if (vazio) return setTirar(true);
    if (texto.trim() === inicial) return onCancelar();
    if (cabe) onPronto(nova);
  }

  const fundo = camada.bgColor ?? `${fundoDoTexto(slide, camada).cor}d9`;
  return (
    <>
      <div
        ref={caixa}
        className={cn("pointer-events-none absolute z-10 flex flex-col", ancora === "topo" ? "justify-start" : ancora === "base" ? "justify-end" : "justify-center")}
        style={{ left: camada.x * larguraFoto - largura / 2, top: camada.y * alturaFoto - altura / 2, width: largura, height: altura, transform: `rotate(${camada.rotation ?? 0}deg)` }}
      >
        <textarea
          ref={campo}
          value={texto}
          onChange={(ev) => {
            setTexto(ev.target.value);
            setTirar(false);
          }}
          onKeyDown={(ev) => {
            if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) confirmar();
          }}
          aria-label="Texto da foto"
          maxLength={LIMITS.text}
          enterKeyHint="enter"
          className="pointer-events-auto block w-full shrink-0 resize-none overflow-hidden rounded-md border-0 p-0 outline-2 outline-offset-4 outline-sky-500"
          style={{
            background: fundo,
            boxShadow: `0 0 0 4px ${fundo}`,
            color: camada.color,
            caretColor: camada.color,
            fontFamily: familia,
            fontSize: letra,
            // O desenho é feito a 1080 px: a letra grande tem outro traço nas fontes que mudam com o tamanho.
            fontVariationSettings: `"opsz" ${Math.round(Math.min(144, m.fontSize))}`,
            paddingInline: m.padX * escala,
            fontWeight: e?.peso ?? camada.weight,
            fontStyle: e?.italico ? "italic" : "normal",
            letterSpacing: e?.tracking ? `${e.tracking}em` : undefined,
            lineHeight: e ? Math.max(1.04, e.linha ?? 0) : LINE_HEIGHT,
            textAlign: camada.anel ? "center" : camada.align,
            textTransform: (e ? e.alta : lookUpper(slide.look, camada.role)) ? "uppercase" : "none",
            textWrap: "balance",
            overflowWrap: "break-word",
          }}
        />
      </div>
      <div ref={barra} className="bg-background absolute inset-x-0 z-20 grid gap-2 rounded-xl border p-2 shadow-lg">
        {(tirar || !cabe) && (
          <p role="status" className="text-foreground px-1 text-center text-base">
            {tirar ? "Tirar este texto da foto?" : "Ficou comprido para este lugar. Tente uma frase menor."}
          </p>
        )}
        <div className="grid grid-cols-2 gap-2">
          <Button type="button" variant="outline" className="min-h-12 px-2 text-base" onClick={tirar ? voltarAoCampo : onCancelar}>
            {tirar ? "Voltar" : "Cancelar"}
          </Button>
          {tirar ? (
            <Button type="button" variant="destructive" className="min-h-12 px-2 text-base" onClick={() => onPronto(null)}>
              Tirar
            </Button>
          ) : (
            <Button type="button" className="min-h-12 px-2 text-base" disabled={!cabe} onClick={confirmar}>
              Pronto
            </Button>
          )}
        </div>
      </div>
    </>
  );
}
