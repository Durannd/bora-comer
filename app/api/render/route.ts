// Render no servidor (Remotion no Vercel Sandbox), chamado pelo Convex (convex/render.ts).
//   GET  /api/render          → saúde: segredo, Blob e snapshot prontos? (503 se não: o fluxo usa o /previa)
//   POST /api/render          → { kind: "reel", inputProps }   → dispara o MP4 (detached) e devolve { id }
//                               { kind: "slides", inputProps } → gera um JPEG por slide e devolve { urls }
// Protegido por `Authorization: Bearer <RENDER_SECRET>`. Progresso do Reel em GET /api/render/[id].
import { LOOK_IDS } from "@/convex/lib/lookTypes";
import { renderMediaOnVercel, renderStillOnVercel, uploadToVercelBlob } from "@remotion/vercel";
import { z } from "zod";
import { REEL_FPS, reelTimeline } from "@/components/studio/reel/timeline";
import { encodeJobId, REEL_AUDIO_KBPS, reelVideoBitrate, slideStillProps, type ReelInputProps } from "@/convex/lib/render";
import { LIMITS } from "@/convex/lib/slides";
import { authorized, CHROMIUM_OPTIONS, errorText, json, missingConfig, remotionLicense, restoreSandbox, SANDBOX_TIMEOUT_MS, snapshotId } from "./sandbox";

export const runtime = "nodejs";
// Carrossel roda síncrono (até 10 stills num sandbox); o Reel só dispara e volta.
export const maxDuration = 300;

// Só http(s): o Chrome do sandbox roda sem web security, então file:, data: e afins ficam de fora.
const url = z.url({ protocol: /^https?$/ }).max(2048);
const take = z.object({
  src: url,
  kind: z.enum(["image", "video"]),
  start: z.number().min(0),
  end: z.number().min(0),
  overlay: z.string().max(500),
  hint: z.string().max(300).optional(),
});
// Personagem no Reel (convex/lib/reelCharacter → ReelCharacterInput). `config` segue como veio (o palco
// 3D lê); aqui só o tamanho do pedido e os campos que a linha do tempo usa.
const characterLine = z.object({
  slot: z.enum(["gancho", "pip", "cta"]),
  takeIndex: z.number().int().min(0).max(30).optional(),
  text: z.string().max(200),
  expression: z.enum(["feliz", "surpreso", "piscadinha", "neutro"]).optional(),
  audioStorageId: z.string().max(200).optional(),
  audioMs: z.number().min(0).max(15_000).optional(),
  audioUrl: url.optional(),
  // (D5) Boca pela voz e atuação da fala (ms do início da fala).
  mouthCues: z.array(z.object({ t: z.number().min(0).max(20_000), s: z.enum(["repouso", "fechada", "entreaberta", "aberta", "o", "ei", "fv"]) })).max(600).optional(),
  acting: z
    .object({
      track: z.array(z.object({ t: z.number().min(0).max(20_000), s: z.enum(["N", "sobrancelhas", "pergunta", "franzir", "sorriso", "semicerrado", "olharE", "olharD", "olharCima"]) })).max(200),
      nods: z.array(z.number().min(0).max(20_000)).max(100),
      tilts: z.array(z.object({ a: z.number().min(0).max(20_000), b: z.number().min(0).max(20_000) })).max(50),
      blinks: z.array(z.number().min(0).max(20_000)).max(100),
    })
    .optional(),
});
// (D5) Kit de rosto: recortes em URL com a caixa em px do retrato.
const kitBox = z.tuple([z.number().int().min(0).max(4096), z.number().int().min(0).max(4096), z.number().int().min(0).max(4096), z.number().int().min(0).max(4096)]);
const kitPatch = z.object({ src: url, box: kitBox });
const faceKit = z.object({
  size: z.number().int().min(64).max(4096),
  kind: z.enum(["humano", "mascote", "objeto"]).optional(),
  mouth: z.record(z.string(), kitPatch),
  upper: z.record(z.string(), kitPatch),
  blink: kitPatch.optional(),
});
const character = z.object({
  name: z.string().max(80),
  thumbnailUrl: url.optional(),
  thumbnailAltUrl: url.optional(),
  modelUrl: url.optional(),
  mode: z.enum(["3d", "2d"]).optional(),
  portraits: z
    .object({ neutro: url, feliz: url.optional(), falando: url.optional(), piscando: url.optional() })
    .optional(),
  faceKit: faceKit.optional(),
  config: z.record(z.string(), z.unknown()).optional(),
  lines: z.array(characterLine).max(6),
});
// (V1) Narração contínua: blocos com o áudio (URL), a duração e o texto (falado + o da tela). `startMs` é
// informativo; a composição recalcula o início pela mesma linha do tempo.
const narrationBlock = z.object({
  slot: z.enum(["gancho", "corte", "cta"]),
  takeIndex: z.number().int().min(0).max(30).optional(),
  source: z.string().max(500),
  text: z.string().max(500),
  audioUrl: url,
  audioMs: z.number().positive().max(30_000),
  startMs: z.number().min(0).max(120_000).optional(),
});
const reelBody = z.object({
  kind: z.literal("reel"),
  inputProps: z.object({
    takes: z.array(take).min(1).max(30),
    hook: z.string().max(500),
    cta: z.string().max(200),
    handle: z.string().max(100).optional(),
    brandName: z.string().max(120).optional(),
    brandColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
    // S2: Identidade da Casa (sem isto o zod descartaria as chaves e o Reel sairia com as fontes do app).
    brandFonts: z.object({ heading: z.string().max(60), body: z.string().max(60) }).optional(),
    logoUrl: url.optional(),
    ctaUrl: url.optional(),
    character: character.optional(),
    narration: z.array(narrationBlock).max(34).optional(),
    // E2: estilo visual (sem ele o zod descartaria a chave e o servidor sairia no Clássico).
    look: z.enum(LOOK_IDS).optional(),
  }),
});
const slidesBody = z.object({
  kind: z.literal("slides"),
  inputProps: z.object({
    aspect: z.enum(["1:1", "4:5", "9:16"]),
    // O desenho valida as camadas (convex/lib/slides); aqui só o tamanho do pedido.
    slides: z.array(z.object({ layers: z.array(z.record(z.string(), z.unknown())).max(LIMITS.layers) }).passthrough()).min(1).max(LIMITS.slides),
    media: z.record(z.string(), z.object({ url: url.nullable(), kind: z.enum(["image", "video"]) })),
  }),
});
const body = z.discriminatedUnion("kind", [reelBody, slidesBody]);

export async function GET(req: Request) {
  if (!authorized(req)) return json({ error: "não autorizado" }, 401);
  const missing = missingConfig();
  if (missing) return json({ ok: false, error: missing }, 503);
  const id = await snapshotId();
  return id ? json({ ok: true }) : json({ ok: false, error: "snapshot do render ausente (rode npm run render:snapshot)" }, 503);
}

export async function POST(req: Request) {
  if (!authorized(req)) return json({ error: "não autorizado" }, 401);
  const missing = missingConfig();
  if (missing) return json({ error: missing }, 503);
  const parsed = body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return json({ error: "pedido inválido", issues: parsed.error.issues.slice(0, 5) }, 400);
  const snap = await snapshotId();
  if (!snap) return json({ error: "snapshot do render ausente (rode npm run render:snapshot)" }, 503);
  const blobToken = process.env.BLOB_READ_WRITE_TOKEN!;
  const stamp = `${Date.now()}-${crypto.randomUUID().slice(0, 8)}`;

  let sandbox;
  try {
    sandbox = await restoreSandbox(snap);
  } catch (error) {
    return json({ error: `não consegui subir o sandbox: ${errorText(error)}` }, 503);
  }

  if (parsed.data.kind === "reel") {
    // Duração real da composição (mesma linha do tempo do preview) → bitrate que cabe no WhatsApp.
    // Inclui o cartão final e o tempo das falas do personagem (a composição usa a mesma função).
    const seconds = reelTimeline(parsed.data.inputProps as ReelInputProps).total / REEL_FPS;
    try {
      const { sandboxId, cmdId } = await renderMediaOnVercel({
        sandbox,
        compositionId: "reel",
        inputProps: parsed.data.inputProps,
        detached: true,
        vercelBlob: { blobToken, access: "public", blobPath: `renders/reel-${stamp}.mp4` },
        detachedSandboxTimeoutInMilliseconds: SANDBOX_TIMEOUT_MS,
        codec: "h264",
        audioCodec: "aac",
        videoBitrate: reelVideoBitrate(seconds),
        audioBitrate: `${REEL_AUDIO_KBPS}k` as const,
        chromiumOptions: CHROMIUM_OPTIONS,
        licenseKey: remotionLicense(),
      });
      return json({ id: encodeJobId({ sandboxId, cmdId }), status: "renderizando" });
    } catch (error) {
      await sandbox.stop().catch(() => undefined);
      return json({ error: `falha ao iniciar o render: ${errorText(error)}` }, 502);
    }
  }

  // Carrossel: um still JPEG por slide no mesmo sandbox, cada um no Blob.
  try {
    const urls: string[] = [];
    const stills = slideStillProps(parsed.data.inputProps as Parameters<typeof slideStillProps>[0]);
    for (const [i, props] of stills.entries()) {
      const { sandboxFilePath, contentType } = await renderStillOnVercel({
        sandbox,
        compositionId: "slide",
        inputProps: props,
        imageFormat: "jpeg",
        jpegQuality: 92,
        outputFile: `/tmp/slide-${i}.jpg`,
        chromiumOptions: CHROMIUM_OPTIONS,
      });
      const { url } = await uploadToVercelBlob({
        sandbox,
        sandboxFilePath,
        contentType,
        blobToken,
        access: "public",
        blobPath: `renders/slides-${stamp}-${i + 1}.jpg`,
      });
      urls.push(url);
    }
    return json({ status: "pronto", urls });
  } catch (error) {
    return json({ error: `falha ao gerar os slides: ${errorText(error)}` }, 502);
  } finally {
    await sandbox.stop().catch(() => undefined);
  }
}
