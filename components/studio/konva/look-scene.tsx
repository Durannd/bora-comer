"use client";

// Desenhista Konva das marcas do estilo (convex/lib/looks): fundo, texturas, moldura e filtro da foto,
// fitas, rabiscos, comanda. Tudo síncrono (texturas e duotone em cache) para a exportação sair completa.
import { Fragment } from "react";
import { Group, Image as KImage, Line, Rect, Text as KText } from "react-konva";
import type { Mark } from "@/convex/lib/looks";
import { coverCrop } from "./geometry";
import { drawableSize, type Drawable } from "./media-cache";
import { LOOK_FAMILIES } from "../looks/fonts";
import { duotone, textureCanvas } from "../looks/textures";
import type { BrandFonts } from "./fonts";

const shadowProps = (m: { shadow?: { dx: number; dy: number; blur: number; color: string } }) =>
  m.shadow
    ? { shadowColor: m.shadow.color, shadowOffsetX: m.shadow.dx, shadowOffsetY: m.shadow.dy, shadowBlur: m.shadow.blur, shadowOpacity: 1, shadowEnabled: true }
    : {};

function familyOfFace(face: string, fonts: BrandFonts) {
  if (face === "display") return fonts.display;
  if (face === "sans") return fonts.sans;
  if (face === "impact" && fonts.impact) return fonts.impact;
  return LOOK_FAMILIES[face as keyof typeof LOOK_FAMILIES];
}

function PhotoMark({ m, photo }: { m: Extract<Mark, { t: "photo" }>; photo?: Drawable }) {
  const size = photo ? drawableSize(photo) : null;
  const img = photo && m.filter?.kind === "duotone" ? duotone(photo, m.filter.dark, m.filter.light) : photo;
  const isz = img && img !== photo ? { w: img.width, h: img.height } : size;
  const border = m.border?.w ?? 0;
  const circle = m.shape === "circle";
  const clip = (ctx: { beginPath(): void; arc(x: number, y: number, r: number, a: number, b: number): void; rect(x: number, y: number, w: number, h: number): void; roundRect?: (x: number, y: number, w: number, h: number, r: number) => void }) => {
    ctx.beginPath();
    if (circle) ctx.arc(m.w / 2, m.h / 2, Math.min(m.w, m.h) / 2, 0, Math.PI * 2);
    else if (m.r && ctx.roundRect) ctx.roundRect(0, 0, m.w, m.h, m.r);
    else ctx.rect(0, 0, m.w, m.h);
  };
  return (
    <Group x={m.x + m.w / 2} y={m.y + m.h / 2} offsetX={m.w / 2} offsetY={m.h / 2} rotation={m.rot ?? 0} listening={false}>
      {/* Contorno de adesivo + sombra dura (a sombra fica no contorno, a foto por cima). */}
      {(border > 0 || m.shadow) &&
        (circle ? (
          <Rect
            x={-border}
            y={-border}
            width={m.w + border * 2}
            height={m.h + border * 2}
            cornerRadius={(m.w + border * 2) / 2}
            fill={m.border?.color ?? "#ffffff"}
            {...shadowProps(m)}
          />
        ) : (
          <Rect x={-border} y={-border} width={m.w + border * 2} height={m.h + border * 2} cornerRadius={m.r ? m.r + border : 0} fill={m.border?.color ?? "#000000"} {...shadowProps(m)} />
        ))}
      <Group clipFunc={clip as never}>
        {img && isz?.w && isz.h ? (
          <KImage image={img} width={m.w} height={m.h} crop={coverCrop(isz.w, isz.h, m.w, m.h)} />
        ) : (
          <Rect width={m.w} height={m.h} fill="#000000" opacity={0.12} />
        )}
      </Group>
    </Group>
  );
}

export function LookMarks({ marks, photo, fonts }: { marks: Mark[]; photo?: Drawable; fonts: BrandFonts }) {
  return (
    <>
      {marks.map((m, i) => {
        switch (m.t) {
          case "rect":
            if (m.h === 0)
              return <Line key={i} points={[m.x, m.y, m.x + m.w, m.y]} stroke={m.stroke} strokeWidth={m.sw} dash={m.dash} opacity={m.opacity ?? 1} listening={false} />;
            return (
              <Rect
                key={i}
                x={m.x + m.w / 2}
                y={m.y + m.h / 2}
                offsetX={m.w / 2}
                offsetY={m.h / 2}
                width={m.w}
                height={m.h}
                rotation={m.rot ?? 0}
                fill={m.fill}
                stroke={m.stroke}
                strokeWidth={m.sw}
                dash={m.dash}
                cornerRadius={m.r}
                opacity={m.opacity ?? 1}
                listening={false}
                {...shadowProps(m)}
              />
            );
          case "path":
            return (
              <Line
                key={i}
                points={m.pts}
                closed={m.closed}
                fill={m.fill}
                stroke={m.stroke}
                strokeWidth={m.sw}
                dash={m.dash}
                lineCap="round"
                lineJoin="round"
                tension={m.closed ? 0 : 0.35}
                opacity={m.opacity ?? 1}
                listening={false}
                {...shadowProps(m)}
              />
            );
          case "tex": {
            const { canvas, tile } = textureCanvas(m.tex, m.w, m.h, m.color, m.seed);
            return tile ? (
              <Rect key={i} x={m.x} y={m.y} width={m.w} height={m.h} fillPatternImage={canvas as unknown as HTMLImageElement} fillPatternRepeat="repeat" opacity={m.alpha} listening={false} />
            ) : (
              <KImage key={i} image={canvas} x={m.x} y={m.y} width={m.w} height={m.h} opacity={m.alpha} listening={false} />
            );
          }
          case "label":
            return (
              <KText
                key={i}
                x={m.x}
                y={m.y}
                width={m.w}
                text={m.text}
                fontSize={m.size}
                fontFamily={familyOfFace(m.face, fonts)}
                fontStyle={String(m.weight)}
                align={m.align}
                letterSpacing={(m.spacing ?? 0) * m.size}
                wrap="none"
                {...(m.stroke ? { fillEnabled: false, stroke: m.color, strokeWidth: m.stroke } : { fill: m.color })}
                opacity={m.opacity ?? 1}
                listening={false}
              />
            );
          case "photo":
            return (
              <Fragment key={i}>
                <PhotoMark m={m} photo={photo} />
              </Fragment>
            );
        }
      })}
    </>
  );
}
