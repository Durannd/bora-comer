/**
 * Loader PURO do personagem: CharacterConfig → cena three.js. Sem React, sem relógio, sem Math.random:
 * a mesma entrada dá a mesma cena, e a pose é função só de `t` (segundos). É isso que permite usar o MESMO
 * personagem no criador (R3F) e dentro do Remotion (@remotion/three), onde os frames saem fora de ordem.
 *
 * API
 * - `isProcedural(config)`: true para "boneco" e "mascote" (montados na hora, síncronos).
 * - `buildCharacter(config)`: CharacterModel síncrono (boneco/mascote). Para o GLB use `loadCharacterModel`.
 * - `loadCharacterModel(config, modelUrl?)`: Promise<CharacterModel> para qualquer estilo
 *   (GLB próprio do Avaturn via `modelUrl`). No Remotion, envolva em delayRender.
 * - `applyPose(model, { t, weights, mouthOpen, dt, look })`: respiração, balanço de peso, piscar, olhar, expressões e
 *   boca. Pura em `t` (`dt` é aceito por compatibilidade; passe 1/fps no Remotion).
 * - `expressionWeights(expr)`: pesos-alvo {feliz, surpreso, piscadinha} de uma expressão do contrato.
 * - `talkCurve(t)`: abertura de boca "falando" (0..1) para fala sem áudio (legenda) e a "fala teste".
 * - `disposeCharacter(model)`: libera geometrias/materiais/texturas.
 * Medidas: pés em y=0, altura ≈ `model.height` (≈1.2 no boneco), rosto em `model.headY`.
 *
 * Modelagem (boneco "chibi" estilo Animal Crossing/Sims CAS): cabeça ≈ 1/3 da altura sobre pescoço, tronco
 * afunilado com corte oval, braço com cotovelo, mão-luva com polegar, tênis com sola; olhos com íris, reflexo,
 * pálpebra e cílios; cabelo por estilo com mechas e volume. Roupas e avental são superfícies paramétricas
 * coladas ao tronco, com textura pintada em canvas (costura, bolso e bordado sem distorção).
 */
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { baseModelOf, normalizeConfig, type Expression } from "@/convex/lib/characterCatalog";
import type { CharacterConfig } from "@/convex/lib/contracts/character";
import { headFromBone } from "@/convex/lib/characterFraming";
import { bindMorphs, morphWeights, mouthRigOf, shapesFromOpen, type MorphName } from "@/convex/lib/characterMouth";
import type { MouthKey, UpperKey, Weights } from "@/convex/lib/faceFrame";

export type ExpressionWeights = { feliz: number; surpreso: number; piscadinha: number };
/** `look`: para onde o personagem olha (-1..1 em x/y), ex.: o cursor no criador. Opcional. */
export type Pose = {
  t: number;
  weights?: ExpressionWeights;
  mouthOpen?: number;
  dt?: number;
  look?: { x: number; y: number };
  /** Formas de boca com peso (cues do Reel, faceFrame); sem elas, saem da abertura `mouthOpen`. */
  mouthShapes?: Weights<MouthKey>;
  /** Parte de cima (trilha de atuação): sobrancelhas, pergunta, franzir... (só GLB com ARKit). */
  upper?: Weights<UpperKey>;
};

type Handles = {
  torso: THREE.Object3D;
  head: THREE.Object3D;
  eyes: THREE.Object3D[];
  brows: THREE.Object3D[];
  smile: THREE.Mesh;
  mouth: THREE.Object3D;
  armL: THREE.Object3D;
  armR: THREE.Object3D;
  cheeks: THREE.Mesh[];
  tail?: THREE.Object3D;
  smileBase: number;
  cheekBase: number;
  /** (D2) Pálpebras (giram para piscar), íris (seguem o olhar), cotovelos e quadril (balanço de peso). */
  lids?: Array<{ obj: THREE.Object3D; open: number; closed: number; low?: THREE.Object3D; glints?: THREE.Object3D }>;
  irises?: THREE.Object3D[];
  elbows?: THREE.Object3D[];
  hips?: THREE.Object3D;
  mouthO?: THREE.Object3D;
  irisShift?: number;
};

export type CharacterModel = {
  group: THREE.Group;
  kind: "boneco" | "mascote" | "proprio";
  height: number;
  headY: number;
  handles?: Handles;
  morphMeshes?: THREE.Mesh[];
  bones?: { head?: THREE.Object3D; neck?: THREE.Object3D; spine?: THREE.Object3D; armL?: THREE.Object3D; armR?: THREE.Object3D };
  /**
   * Como o GLB fala: visemas, ARKit (jawOpen e cia.), "queixo" (sem blendshapes: morph sintético só do queixo)
   * ou "nenhuma" (nem osso Head: no Reel, fala pelos retratos).
   */
  mouthRig?: "visemas" | "arkit" | "queixo" | "nenhuma";
  /** Fresta escura da boca do queixo sintético (escala com a abertura). */
  jawGap?: THREE.Object3D;
  /** (D2) Raio aproximado da cabeça, para o enquadramento do rosto. */
  headR?: number;
};

// ---------- utilidades ----------

const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (e0: number, e1: number, x: number) => {
  const k = clamp((x - e0) / (e1 - e0));
  return k * k * (3 - 2 * k);
};
/** Ruído determinístico (hash de inteiro → 0..1). */
const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Ruído suave por direção (soma de senos): mesmo ponto → mesmo valor, sem costura. */
const wobble = (x: number, y: number, z: number, f = 1) =>
  Math.sin(x * 7.1 * f + y * 3.3 * f) * 0.5 + Math.sin(y * 9.7 * f - z * 5.3 * f) * 0.3 + Math.sin(z * 8.9 * f + x * 6.1 * f) * 0.2;

/** Ruído de valor 3D determinístico (0..1), suave, para relevos orgânicos (empanado da coxinha). */
function vnoise(x: number, y: number, z: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const f = (q: number) => q * q * (3 - 2 * q);
  const u = f(x - xi);
  const v = f(y - yi);
  const w = f(z - zi);
  const hv = (a: number, b: number, c: number) => hash(a * 157.31 + b * 113.7 + c * 271.9);
  const l = (a: number, b: number, k: number) => a + (b - a) * k;
  return l(
    l(l(hv(xi, yi, zi), hv(xi + 1, yi, zi), u), l(hv(xi, yi + 1, zi), hv(xi + 1, yi + 1, zi), u), v),
    l(l(hv(xi, yi, zi + 1), hv(xi + 1, yi, zi + 1), u), l(hv(xi, yi + 1, zi + 1), hv(xi + 1, yi + 1, zi + 1), u), v),
    w,
  );
}

function shade(hex: string, k: number): THREE.Color {
  const c = new THREE.Color(hex);
  return k >= 1 ? c.lerp(new THREE.Color("#ffffff"), k - 1) : c.multiplyScalar(k);
}
const mix = (a: string, b: string, k: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;

type MatKind = "skin" | "cloth" | "hair" | "glossy" | "eye" | "plain" | "metal" | "fur" | "rubber";
function mat(color: THREE.ColorRepresentation, kind: MatKind, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}) {
  const tint = new THREE.Color(color);
  const base: Record<MatKind, Partial<THREE.MeshPhysicalMaterialParameters>> = {
    // Pele de animação: difusa e macia. O "pêssego" (sheen) vem do próprio tom de pele e é discreto: forte e
    // rosado, deixava cara de boneco de plástico (D4). Brilho especular quase nenhum.
    skin: {
      roughness: 0.66,
      clearcoat: 0.03,
      clearcoatRoughness: 0.75,
      sheen: 0.28,
      sheenRoughness: 0.65,
      sheenColor: tint.clone().lerp(new THREE.Color("#ffd6c2"), 0.45),
    },
    cloth: { roughness: 0.92, sheen: 0.85, sheenRoughness: 0.8, sheenColor: tint.clone().lerp(new THREE.Color("#ffffff"), 0.55) },
    hair: { roughness: 0.56, sheen: 0.6, sheenRoughness: 0.35, sheenColor: tint.clone().lerp(new THREE.Color("#ffffff"), 0.22) },
    fur: { roughness: 0.78, sheen: 1, sheenRoughness: 0.6, sheenColor: tint.clone().lerp(new THREE.Color("#ffffff"), 0.6) },
    glossy: { roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.25 },
    rubber: { roughness: 0.7 },
    eye: { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 },
    plain: { roughness: 0.65 },
    metal: { roughness: 0.32, metalness: 0.85 },
  };
  return new THREE.MeshPhysicalMaterial({ color, ...base[kind], ...extra });
}

function mesh(geo: THREE.BufferGeometry, material: THREE.Material, pos?: [number, number, number], scale?: [number, number, number]) {
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  m.receiveShadow = true;
  if (pos) m.position.set(...pos);
  if (scale) m.scale.set(...scale);
  return m;
}

const sphere = (r: number, w = 48, h = 32) => new THREE.SphereGeometry(r, w, h);
const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 12, 28);

/** Normais suaves sem costura: funde vértices repetidos (costura de esfera/torno) antes de calcular. */
function smoothNormals(geo: THREE.BufferGeometry, keepUv = false): THREE.BufferGeometry {
  if (!keepUv) geo.deleteAttribute("uv");
  geo.deleteAttribute("normal");
  const merged = keepUv ? geo : mergeVertices(geo, 1e-5);
  merged.computeVertexNormals();
  return merged;
}

/** Perfil suave para LatheGeometry a partir de pontos de controle (r, y). */
function profile(points: Array<[number, number]>, n = 48): THREE.Vector2[] {
  const curve = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y)));
  return curve.getPoints(n).map((p) => new THREE.Vector2(Math.max(0.0005, p.x), p.y));
}
/** Raio do perfil na altura y (interpolado). */
function radiusAt(pts: THREE.Vector2[], y: number): number {
  if (y <= pts[0].y) return pts[0].x;
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1];
    const b = pts[i];
    if (y <= b.y) return lerp(a.x, b.x, (y - a.y) / Math.max(1e-6, b.y - a.y));
  }
  return pts[pts.length - 1].x;
}

/**
 * Grade paramétrica (u ao redor, v ao longo) → malha suave. `wrap` fecha em u sem costura; `flip` inverte a face
 * (use quando u/v correm no sentido contrário, como no cabelo e nos tubos).
 * `f(u, v)` devolve o ponto; `uv(u, v)` (opcional) as coordenadas de textura.
 */
function gridGeometry(
  W: number,
  H: number,
  f: (u: number, v: number) => THREE.Vector3,
  opts: { wrap?: boolean; uv?: (u: number, v: number) => [number, number]; flip?: boolean } = {},
): THREE.BufferGeometry {
  const cols = opts.wrap ? W : W + 1;
  const positions: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= H; j++)
    for (let i = 0; i < cols; i++) {
      const u = i / W;
      const v = j / H;
      const p = f(u, v);
      positions.push(p.x, p.y, p.z);
      const t = opts.uv ? opts.uv(u, v) : [u, v];
      uvs.push(t[0], t[1]);
    }
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const i1 = opts.wrap ? (i + 1) % W : i + 1;
      const a = j * cols + i;
      const b = (j + 1) * cols + i;
      const c = j * cols + i1;
      const d = (j + 1) * cols + i1;
      // Padrão: u cresce no sentido anti-horário visto de fora e v para cima (convenção do corpo).
      if (opts.flip) idx.push(a, b, c, b, d, c);
      else idx.push(a, c, b, b, c, d);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Tubo afinado ao longo de uma curva (sobrancelha, bigode, mecha de cabelo, rabo...).
 * `radius(t)` dá o raio (0..1 ao longo); `ref` é a direção de "profundidade" (achatada por `flat`).
 */
function sweep(
  points: THREE.Vector3[],
  radius: (t: number) => number,
  o: { ref?: THREE.Vector3; flat?: number; seg?: number; radial?: number } = {},
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points, false, "centripetal");
  const seg = o.seg ?? 32;
  const radial = o.radial ?? 14;
  const ref = (o.ref ?? new THREE.Vector3(0, 0, 1)).clone().normalize();
  const flat = o.flat ?? 1;
  const T = new THREE.Vector3();
  const side = new THREE.Vector3();
  const depth = new THREE.Vector3();
  return gridGeometry(
    radial,
    seg,
    (u, v) => {
      const c = curve.getPoint(v);
      curve.getTangent(v, T);
      side.crossVectors(T, ref);
      if (side.lengthSq() < 1e-8) side.set(1, 0, 0);
      side.normalize();
      depth.crossVectors(side, T).normalize();
      const a = u * Math.PI * 2;
      const r = Math.max(0.0004, radius(v));
      return c.addScaledVector(side, Math.cos(a) * r).addScaledVector(depth, Math.sin(a) * r * flat);
    },
    { wrap: true, flip: true },
  );
}
/** Afinamento típico: fino nas pontas, cheio no meio (`bias` desloca o ponto mais grosso). */
const taper = (r: number, bias = 0.5, tip = 0.15) => (t: number) => {
  const k = t < bias ? t / bias : (1 - t) / (1 - bias);
  return r * (tip + (1 - tip) * Math.sqrt(clamp(Math.sin((k * Math.PI) / 2))));
};

// ---------- texturas pintadas (canvas) ----------

const hasCanvas = () => typeof document !== "undefined";
function canvasTexture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void): THREE.Texture | null {
  if (!hasCanvas()) return null;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  paint(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Trama de tecido bem sutil (ruído determinístico em listras finas). */
function paintWeave(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.05) {
  for (let y = 0; y < h; y += 3) {
    ctx.fillStyle = `rgba(0,0,0,${alpha * (0.4 + hash(y) * 0.6)})`;
    ctx.fillRect(0, y, w, 1);
  }
  for (let x = 0; x < w; x += 4) {
    ctx.fillStyle = `rgba(255,255,255,${alpha * 0.6 * hash(x + 7)})`;
    ctx.fillRect(x, 0, 1, h);
  }
}

/** Texto bordado: preenchimento + contorno levemente mais escuro + "fio" claro por cima. */
function paintEmbroidery(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, maxW: number, maxH: number, ink: string) {
  let size = Math.min(maxH, 220);
  const font = (s: number) => `900 ${s}px "Arial Rounded MT Bold", "Nunito", system-ui, sans-serif`;
  ctx.font = font(size);
  while (ctx.measureText(text).width > maxW && size > 12) {
    size -= 2;
    ctx.font = font(size);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = Math.max(2, size * 0.1);
  ctx.strokeStyle = `#${shade(ink, 0.6).getHexString()}`;
  ctx.strokeText(text, cx, cy);
  ctx.fillStyle = ink;
  ctx.fillText(text, cx, cy);
  ctx.save();
  ctx.globalAlpha = 0.35;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, cx, cy - size * 0.04);
  ctx.restore();
}

/** Costura tracejada ao longo de uma polilinha. */
function stitch(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, color: string, width: number, dash: number) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = "round";
  ctx.setLineDash([dash, dash * 0.8]);
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  ctx.restore();
}

/** Mancha macia (bochecha, barriga): gradiente radial transparente nas bordas. */
function softSpotTexture(color: string): THREE.Texture | null {
  return canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    const c = new THREE.Color(color);
    const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
    g.addColorStop(0, `rgba(${rgb},1)`);
    g.addColorStop(0.55, `rgba(${rgb},0.7)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

// ---------- cabeça elipsoide ----------

/** Cabeça: raio, escalas e (opcional) a deformação de bochecha/queixo usada na malha — tudo que vai na cabeça usa a mesma superfície. */
type Head = { R: number; sx: number; sy: number; sz: number; cheek?: number; chin?: number };

/** Fatores da deformação da cabeça num ponto da esfera unitária (x, y, z). */
function headDeform(x: number, y: number, z: number, cheek: number, chin: number): [number, number, number] {
  const front = smooth(-0.3, 0.6, z);
  // Bochechas: alarga um pouco a metade de baixo, mais na frente.
  const ck = 1 + cheek * Math.exp(-(((y + 0.32) / 0.32) ** 2)) * (0.4 + 0.6 * front);
  // Queixo: afina embaixo (delicado) ou segura a largura (marcado).
  const jaw = y < -0.45 ? 1 - (0.16 - 0.12 * chin) * smooth(-0.45, -1, y) : 1;
  // Rosto um tiquinho mais plano entre os olhos e a boca.
  const fz = 1 - 0.04 * front * smooth(-0.4, 0.2, y) * (1 - smooth(0.2, 0.7, y));
  return [x * ck * jaw, y, z * fz * (1 + (ck - 1) * 0.4) * jaw];
}

/** Ponto na superfície da cabeça: θ = ângulo horizontal (0 = frente, + = esquerda do boneco), φ = vertical. */
function onHead(h: Head, theta: number, phi: number, lift = 0): { p: THREE.Vector3; n: THREE.Vector3 } {
  const ux = Math.sin(theta) * Math.cos(phi);
  const uy = Math.sin(phi);
  const uz = Math.cos(theta) * Math.cos(phi);
  const [dx, dy, dz] = h.cheek !== undefined ? headDeform(ux, uy, uz, h.cheek, h.chin ?? 0.5) : [ux, uy, uz];
  const p = new THREE.Vector3(h.R * h.sx * dx, h.R * h.sy * dy, h.R * h.sz * dz);
  const n = new THREE.Vector3(p.x / (h.sx * h.sx), p.y / (h.sy * h.sy), p.z / (h.sz * h.sz)).normalize();
  return { p: p.addScaledVector(n, lift), n };
}

/** Coloca um objeto na superfície da cabeça, olhando para fora (eixo +z = normal, +y ≈ para cima). */
function place(obj: THREE.Object3D, h: Head, theta: number, phi: number, lift = 0) {
  const { p, n } = onHead(h, theta, phi, lift);
  obj.position.copy(p);
  obj.lookAt(p.clone().add(n));
  return obj;
}

/** Cabeça "de desenho": elipsoide com bochechas cheias, maxilar suave e nuca arredondada. */
function headGeometry(h: Head): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 96, 72);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = headDeform(pos.getX(i), pos.getY(i), pos.getZ(i), h.cheek ?? 0, h.chin ?? 0.5);
    pos.setXYZ(i, x * h.sx * h.R, y * h.sy * h.R, z * h.sz * h.R);
  }
  return smoothNormals(geo);
}

// ---------- olhos, sobrancelhas, boca, bochechas ----------

type EyeParts = { group: THREE.Group; lid: THREE.Object3D; lowLid: THREE.Object3D; iris: THREE.Object3D; glints: THREE.Object3D };

/**
 * Olho embutido: esclera, íris com anel, pupila, dois reflexos, pálpebra (casca que gira) e linha de cílios.
 * `toon` = olho de bichinho (quase todo escuro e brilhante, estilo Animal Crossing).
 */
function buildEye(size: number, iris: string, lidColor: string, lashColor: string, toon = false, lashes = 1): EyeParts {
  const g = new THREE.Group();
  g.scale.set(0.84, 1, 0.56);
  const white = mesh(sphere(size), mat(toon ? shade(iris, 0.3) : "#fbf8f4", "eye"));
  white.castShadow = false;
  g.add(white);
  const irisG = new THREE.Group();
  g.add(irisG);
  const glint = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
  const glints = new THREE.Group();
  g.add(glints);
  if (toon) {
    // Bichinho: o "olho" é a própria íris escura; brilho grande + pequeno.
    const hi1 = mesh(sphere(size * 0.3, 20, 14), glint, [size * 0.3, size * 0.36, size * 0.92], [1, 1, 0.35]);
    const hi2 = mesh(sphere(size * 0.13, 16, 10), glint, [-size * 0.28, -size * 0.32, size * 0.94], [1, 1, 0.35]);
    for (const m of [hi1, hi2]) m.castShadow = false;
    glints.add(hi1, hi2);
  } else {
    const ring = mesh(sphere(size * 0.68, 40, 28), mat(shade(iris, 0.5), "eye"), [0, 0, size * 0.72], [1, 1, 0.42]);
    const irisM = mesh(sphere(size * 0.6, 40, 28), mat(shade(iris, 1.15), "eye"), [0, 0, size * 0.78], [1, 1, 0.42]);
    const pupil = mesh(sphere(size * 0.3, 28, 18), mat("#0b0705", "eye"), [0, 0, size * 0.95], [1, 1, 0.38]);
    const hi1 = mesh(sphere(size * 0.17, 20, 14), glint, [size * 0.2, size * 0.24, size * 1.09], [1, 1, 0.3]);
    const hi2 = mesh(sphere(size * 0.07, 16, 10), glint, [-size * 0.18, -size * 0.2, size * 1.09], [1, 1, 0.3]);
    for (const m of [ring, irisM, pupil, hi1, hi2]) m.castShadow = false;
    irisG.add(ring, irisM, pupil);
    glints.add(hi1, hi2);
  }
  // Pálpebra superior: meia casca da cor da pele que gira em x para fechar.
  const lid = new THREE.Group();
  // Pálpebra fosca (sem o "pêssego" do sheen, que a deixava parecendo bolha de vidro).
  const lidMat = mat(lidColor, "skin", { sheen: 0.15, clearcoat: 0, roughness: 0.7 });
  const lidMesh = mesh(new THREE.SphereGeometry(size * 1.22, 48, 24, 0, Math.PI * 2, 0, Math.PI / 2), lidMat);
  lidMesh.castShadow = false;
  lid.add(lidMesh);
  {
    const lw = Math.max(lashes, 0.35);
    // Linha de cílios na borda da pálpebra (meia volta da frente), mais grossa no canto de fora.
    const pts: THREE.Vector3[] = [];
    for (let k = 0; k <= 16; k++) {
      const a = Math.PI * (0.06 + 0.88 * (k / 16));
      pts.push(new THREE.Vector3(Math.cos(a) * size * 1.23, 0, Math.sin(a) * size * 1.23));
    }
    const lash = mesh(
      sweep(pts, (t) => size * (0.04 + 0.07 * lw * smooth(0.2, 1, Math.abs(t - 0.5) * 2) + 0.03 * lw), {
        ref: new THREE.Vector3(0, 1, 0),
        flat: 0.6,
        radial: 10,
        seg: 24,
      }),
      mat(lashColor, "plain", { roughness: 0.5 }),
    );
    lash.castShadow = false;
    lid.add(lash);
  }
  g.add(lid);
  // Pálpebra de baixo: sobe no sorriso (olho em meia-lua) sem "fechar de sono".
  const lowLid = new THREE.Group();
  const lowMesh = mesh(new THREE.SphereGeometry(size * 1.19, 48, 24, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), lidMat);
  lowMesh.castShadow = false;
  lowLid.add(lowMesh);
  lowLid.rotation.x = LOW_OPEN;
  g.add(lowLid);
  return { group: g, lid, lowLid, iris: irisG, glints };
}

type FaceOpts = {
  h: Head;
  morphs: Record<string, number>;
  colors: Record<string, string>;
  lidColor: string;
  browColor: string;
  lashColor?: string;
  mouthPhi?: number;
  eyePhi?: number;
  eyeScale?: number;
  noseColor?: string;
  cheekColor?: string;
  skipNose?: boolean;
  toon?: boolean;
  lashes?: number;
  /** 0 = sem sobrancelha (bichinhos). */
  browScale?: number;
  /** Folga extra (× R) para boca/bochechas quando a superfície não é a elipse (coxinha). */
  surfaceLift?: number;
  /** (D7) Peças do rosto: formato dos olhos e das sobrancelhas, sardas/pinta. Ausente = como antes. */
  parts?: Record<string, string>;
  skinColor?: string;
  /** Marcas de expressão (idade): só gente (no bicho e na coxinha ficam estranhas). */
  ageLines?: boolean;
};

const LID_OPEN = -1.12;
const LID_CLOSED = 0.22;
const LOW_OPEN = 1.3;
const LOW_HAPPY = 0.42;
const LOW_CLOSED = 0.2;

function buildFace(group: THREE.Object3D, o: FaceOpts) {
  const { h, morphs } = o;
  const eyes: THREE.Object3D[] = [];
  const brows: THREE.Object3D[] = [];
  const lids: Handles["lids"] = [];
  const irises: THREE.Object3D[] = [];
  const eyeSize = h.R * (0.13 + 0.09 * morphs.olhosTamanho) * (o.eyeScale ?? 1);
  const spread = 0.3 + (morphs.olhosDistancia - 0.5) * 0.16;
  const baseEyePhi = o.eyePhi ?? -0.1;
  // (D7) Olhos mais altos/baixos; boca fica onde estava, o nariz acompanha pela metade.
  const eyePhi = baseEyePhi + ((morphs.olhosAltura ?? 0.5) - 0.5) * 0.16;
  const eyeShape = o.parts?.olhosFormato ?? "amendoado";
  const browShape = o.parts?.sobrancelhaFormato ?? "arqueada";
  const browMat = mat(o.browColor, "hair");
  const browR = h.R * (0.016 + 0.022 * morphs.sobrancelhas) * (o.browScale ?? 1);
  for (const side of [1, -1]) {
    const pivot = new THREE.Group();
    place(pivot, h, side * spread, eyePhi, -eyeSize * 0.3 + h.R * (o.surfaceLift ?? 0) * 0.6);
    const eye = buildEye(eyeSize, o.colors.olhos, o.lidColor, o.lashColor ?? "#1b120d", o.toon, o.lashes ?? 1);
    // Olho de fora para o lado: o canto externo um pouco mais alto (olhar simpático). Caído/puxado inclinam.
    eye.group.rotation.z = side * (eyeShape === "caido" ? 0.12 : eyeShape === "puxado" ? -0.2 : eyeShape === "redondo" ? 0 : -0.06);
    if (eyeShape === "redondo") eye.group.scale.set(1.02, 1.1, 1);
    if (eyeShape === "puxado") eye.group.scale.set(1.06, 0.9, 1);
    pivot.add(eye.group);
    group.add(pivot);
    eyes.push(eye.group);
    lids.push({ obj: eye.lid, open: LID_OPEN, closed: LID_CLOSED, low: eye.lowLid, glints: eye.glints });
    irises.push(eye.iris);

    if (o.browScale === 0) continue;
    // Sobrancelha: arco afinado, mais grosso por dentro.
    const brow = new THREE.Group();
    const bPhi = eyePhi + (eyeSize * 1.12) / h.R + 0.1;
    place(brow, h, side * (spread + 0.015), bPhi, browR * 0.3);
    const w = eyeSize * 1.25;
    // Alturas (× w) de dentro para fora: [ponta de dentro, meio de dentro, meio de fora, ponta de fora].
    const arch =
      browShape === "reta"
        ? [0, 0.05, 0.05, -0.03]
        : browShape === "alta"
          ? [-0.08, 0.2, 0.2, -0.16]
          : browShape === "angulada"
            ? [-0.06, 0.08, 0.2, -0.12]
            : [-0.06, 0.12, 0.12, -0.12];
    const pts = [
      new THREE.Vector3(-side * w * 0.95, w * arch[0], -w * 0.08),
      new THREE.Vector3(-side * w * 0.35, w * arch[1], 0),
      new THREE.Vector3(side * w * 0.35, w * arch[2], 0),
      new THREE.Vector3(side * w * 0.95, w * arch[3], -w * 0.12),
    ];
    const bar = mesh(
      sweep(pts, (t) => browR * (0.45 + 0.75 * Math.sin(Math.PI * clamp(t * 0.85 + 0.05)) * (1 - 0.35 * t)), { flat: 0.55, radial: 12 }),
      browMat,
    );
    bar.castShadow = false;
    brow.add(bar);
    brow.userData.base = brow.position.clone();
    brow.userData.up = onHead(h, side * spread, bPhi + 0.3).n.clone();
    brow.userData.side = side;
    group.add(brow);
    brows.push(brow);
  }

  if (!o.skipNose) {
    const noseR = h.R * (0.06 + 0.06 * morphs.nariz);
    const noseG = new THREE.Group();
    place(noseG, h, 0, (eyePhi + baseEyePhi) / 2 - 0.17, -noseR * 0.25);
    noseG.scale.x = 0.8 + 0.4 * (morphs.narizLargura ?? 0.5);
    const noseMat = mat(o.noseColor ?? shade(o.colors.pele, 0.97).getStyle(), "skin");
    noseG.add(mesh(sphere(noseR, 32, 24), noseMat, [0, 0, 0], [1.08, 0.86, 0.92]));
    for (const s of [1, -1]) noseG.add(mesh(sphere(noseR * 0.55, 20, 14), noseMat, [s * noseR * 0.62, -noseR * 0.22, -noseR * 0.2]));
    group.add(noseG);
  }

  // Boca: linha de sorriso afinada + boca aberta em "D" (fala, feliz) e em "O" (surpreso).
  const mouthPhi = o.mouthPhi ?? baseEyePhi - 0.36;
  const mouthAnchor = new THREE.Group();
  place(mouthAnchor, h, 0, mouthPhi, h.R * (0.025 + (o.surfaceLift ?? 0)));
  // (D7) Largura da boca: escala o conjunto (linha, boca aberta e "O") de uma vez.
  mouthAnchor.scale.x = 0.8 + 0.4 * (morphs.bocaLargura ?? 0.5);
  group.add(mouthAnchor);
  const smileW = h.R * 0.15;
  const smilePts: THREE.Vector3[] = [];
  for (let k = 0; k <= 12; k++) {
    const a = -1 + (2 * k) / 12;
    smilePts.push(new THREE.Vector3(a * smileW, (a * a - 0.55) * smileW * 0.5, -a * a * smileW * 0.32));
  }
  const lipColor = mix(o.colors.pele, "#5b2420", 0.75);
  const lipK = 0.7 + 0.75 * (morphs.labios ?? 0.4);
  const smile = mesh(sweep(smilePts, taper(h.R * 0.016 * lipK, 0.5, 0.45), { flat: 0.6, radial: 10 }), mat(lipColor, "plain", { roughness: 0.5 }));
  smile.castShadow = false;
  mouthAnchor.add(smile);
  const inner = mat("#4a1616", "plain", { roughness: 0.45 });
  const mouth = new THREE.Group();
  const d = mesh(new THREE.SphereGeometry(h.R * 0.13, 40, 20, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), inner);
  d.scale.set(1, 1, 0.32);
  d.castShadow = false;
  const tongue = mesh(sphere(h.R * 0.075, 24, 16), mat("#e06a72", "plain", { roughness: 0.4 }), [0, -h.R * 0.085, h.R * 0.012], [1.15, 0.5, 0.4]);
  const teeth = mesh(capsule(h.R * 0.02, h.R * 0.15), mat("#fffdf8", "glossy"), [0, -h.R * 0.012, h.R * 0.018]);
  teeth.rotation.z = Math.PI / 2;
  teeth.scale.set(1, 1, 0.5);
  for (const m of [tongue, teeth]) m.castShadow = false;
  mouth.add(d, tongue, teeth);
  mouth.scale.set(1, 0.01, 1);
  mouth.visible = false;
  mouthAnchor.add(mouth);
  const mouthO = mesh(sphere(h.R * 0.09, 32, 20), inner, [0, -h.R * 0.03, 0], [0.8, 1, 0.3]);
  mouthO.castShadow = false;
  mouthO.visible = false;
  mouthAnchor.add(mouthO);

  const cheeks: THREE.Mesh[] = [];
  const spot = softSpotTexture(o.cheekColor ?? "#ff6f7d");
  const cheekMat = new THREE.MeshBasicMaterial({
    color: spot ? "#ffffff" : (o.cheekColor ?? "#ff7b88"),
    map: spot,
    transparent: true,
    opacity: 0,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });
  for (const side of [1, -1]) {
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(h.R * 0.15, 32), cheekMat);
    place(cheek, h, side * (spread + 0.22), eyePhi - 0.2, h.R * (0.055 + (o.surfaceLift ?? 0)));
    cheek.scale.set(1.3, 0.85, 1);
    cheek.renderOrder = 2;
    group.add(cheek);
    cheeks.push(cheek);
  }
  addFaceMarks(group, h, o, spread, eyePhi, mouthPhi);
  return { eyes, brows, smile, mouth, mouthO, cheeks, lids, irises, eyeSize, spread, eyePhi, mouthPhi };
}

/** (D7) Sardas, pinta e marcas de expressão (linhas finas na testa e do nariz à boca), coladas na superfície. */
function addFaceMarks(group: THREE.Object3D, h: Head, o: FaceOpts, spread: number, eyePhi: number, mouthPhi: number) {
  const marks = o.parts?.marcas ?? "nenhuma";
  const skin = o.skinColor ?? o.colors.pele;
  const lift = h.R * (0.006 + (o.surfaceLift ?? 0));
  if (marks === "sardas" || marks === "sardasPinta") {
    const dotMat = new THREE.MeshBasicMaterial({ color: shade(skin, 0.62), transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const dot = new THREE.CircleGeometry(h.R * 0.011, 12);
    for (let i = 0; i < 26; i++) {
      // Espalhadas pela ponte do nariz e pelas bochechas, de forma estável (sem Math.random).
      const side = i % 2 ? 1 : -1;
      const th = side * (0.06 + 0.42 * hash(i * 3.1));
      const ph = eyePhi - 0.12 - 0.2 * hash(i * 7.7);
      const d = new THREE.Mesh(dot, dotMat);
      place(d, h, th, ph, lift);
      d.scale.setScalar(0.6 + 0.7 * hash(i * 1.9));
      d.renderOrder = 2;
      group.add(d);
    }
  }
  if (marks === "pinta" || marks === "sardasPinta") {
    const mole = mesh(sphere(h.R * 0.018, 16, 12), mat(shade(skin, 0.45), "skin"));
    place(mole, h, -0.3, mouthPhi + 0.06, lift * 0.3);
    mole.scale.z = 0.45;
    mole.castShadow = false;
    group.add(mole);
  }
  const age = o.ageLines ? clamp(o.morphs.idade ?? 0) : 0;
  if (age > 0.04) {
    const lineMat = mat(shade(skin, 0.8), "skin");
    lineMat.transparent = true;
    lineMat.opacity = 0.35 + 0.5 * age;
    const r = h.R * (0.004 + 0.005 * age);
    const line = (path: Array<[number, number]>) => {
      const pts = path.map(([th, ph]) => onHead(h, th, ph, h.R * (0.002 + (o.surfaceLift ?? 0))).p);
      const m = mesh(sweep(pts, taper(r, 0.5, 0.2), { radial: 6, seg: 16 }), lineMat);
      m.castShadow = false;
      group.add(m);
    };
    for (const side of [1, -1]) line([[side * 0.13, eyePhi - 0.2], [side * 0.19, mouthPhi + 0.03], [side * 0.2, mouthPhi - 0.06]]);
    if (age > 0.35) for (const dy of [0.5, 0.6]) line([[-0.3, eyePhi + dy], [0, eyePhi + dy + 0.02], [0.3, eyePhi + dy]]);
    if (age > 0.6) for (const side of [1, -1]) line([[side * (spread + 0.22), eyePhi + 0.02], [side * (spread + 0.27), eyePhi - 0.04]]);
  }
}

/** (D7) Formato do rosto sobre a cabeça base: redondo, quadrado, comprido, coração (oval = como antes). */
function faceShape(h: Head, formato: string | undefined): Head {
  switch (formato) {
    case "redondo":
      return { ...h, sx: h.sx + 0.05, sy: h.sy - 0.03, cheek: (h.cheek ?? 0) + 0.02, chin: Math.min(h.chin ?? 0.5, 0.3) };
    case "quadrado":
      return { ...h, sx: h.sx + 0.03, cheek: (h.cheek ?? 0) + 0.012, chin: 1.15 };
    case "comprido":
      return { ...h, sx: h.sx - 0.05, sy: h.sy + 0.08 };
    case "coracao":
      return { ...h, sx: h.sx + 0.02, cheek: (h.cheek ?? 0) + 0.015, chin: 0 };
    default:
      return h;
  }
}

// ---------- cabelo ----------

type ShellOpts = {
  /** Até onde desce (fração de π a partir do topo) na testa, nas orelhas e na nuca. */
  front: number;
  side: number;
  back: number;
  /** Espessura (× R) no miolo; volta para `edgeThick` na borda. */
  thick: number;
  edgeThick?: number;
  /** Fração final de v em que a espessura cai para a borda. */
  edge?: number;
  /** Sulcos de mechas: quantidade ao redor e profundidade (× R). */
  ridges?: number;
  ridgeDepth?: number;
  /** Franja recortada: profundidade (fração de π) e número de pontas na frente. */
  scallop?: number;
  scallopN?: number;
  /** Abaixo do "equador" o cabelo cai reto (chanel/longo) em vez de fechar na cabeça. */
  drop?: boolean;
  flare?: number;
  /** Volume extra no alto/atrás (× R), para black power e topete. */
  puff?: number;
  /** Ruído orgânico (× R). */
  bumps?: number;
  /** Topete: volume extra na frente do alto da cabeça (× R). */
  puffFront?: number;
  /** Desloca a risca (rad). */
  part?: number;
};

/** Casca de cabelo paramétrica sobre a cabeça (sem costura), com mechas, franja e caimento. */
function hairShell(h: Head, o: ShellOpts): THREE.BufferGeometry {
  const edge = o.edge ?? 0.25;
  const edgeThick = o.edgeThick ?? 0.012;
  return gridGeometry(
    120,
    48,
    (u, v) => {
      const az = u * Math.PI * 2; // 0 = frente
      const c = Math.cos(az);
      let limit = c >= 0 ? lerp(o.side, o.front, c ** 1.5) : lerp(o.side, o.back, (-c) ** 1.2);
      if (o.scallop) {
        const frontW = smooth(0.2, 0.9, c);
        const tip = Math.abs(Math.sin((az + (o.part ?? 0)) * (o.scallopN ?? 7) * 0.5));
        limit -= o.scallop * frontW * (1 - tip ** 0.6);
      }
      const th = v * limit * Math.PI;
      const below = Math.max(0, th - Math.PI * 0.5);
      const thE = o.drop ? Math.min(th, Math.PI * 0.5) : th;
      const elev = Math.PI / 2 - thE;
      const { p, n } = onHead(h, az, elev);
      if (o.drop && below > 0) {
        p.y -= below * h.R * h.sy * 1.15;
        const k = 1 + (o.flare ?? 0) * below;
        p.x *= k;
        p.z *= k;
        n.set(Math.sin(az), 0, Math.cos(az));
      }
      let fa = 0;
      if (o.puffFront) fa = Math.exp(-((Math.atan2(Math.sin(az), c) / 1.0) ** 4));
      let thick = lerp(o.thick, edgeThick + (o.puffFront ?? 0) * fa * 0.55, smooth(1 - edge, 1, v));
      if (o.puff) thick += o.puff * Math.sin(Math.min(1, 0.3 + v * 0.95) * Math.PI) * lerp(0.6, 0.55 + 0.45 * -c, smooth(0, 0.35, v)) * (1 - smooth(0.75, 1, v));
      if (o.ridges) {
        const r = Math.abs(Math.sin((az + (o.part ?? 0)) * o.ridges * 0.5));
        thick += (o.ridgeDepth ?? 0.03) * (r ** 0.5 - 0.6) * Math.sin(Math.min(1, v * 1.1) * Math.PI * 0.9 + 0.2) * smooth(0, 0.3, v);
      }
      if (o.puffFront) thick += o.puffFront * fa * Math.exp(-(((v - 0.72) / 0.3) ** 2));
      if (o.bumps) thick += o.bumps * wobble(p.x / h.R, p.y / h.R, p.z / h.R, 1.4);
      return p.addScaledVector(n, Math.max(0.004, thick) * h.R);
    },
    { wrap: true, flip: true },
  );
}

/** Mecha afinada que nasce na cabeça (θ, φ) e segue por pontos relativos (× R) até a ponta. */
function lock(h: Head, theta: number, phi: number, path: Array<[number, number, number]>, r: number, flat = 0.6, bias = 0.3) {
  const { p } = onHead(h, theta, phi, h.R * 0.02);
  const pts = [p, ...path.map(([x, y, z]) => new THREE.Vector3(x * h.R, y * h.R, z * h.R))];
  const ref = onHead(h, theta, phi).n;
  return sweep(pts, taper(r * h.R, bias, 0.12), { ref, flat, seg: 28, radial: 14 });
}

/** Fios: listras finas ao longo de v (raiz → ponta) com brilho variado; serve de cor e de relevo. */
function strandTexture(): THREE.Texture | null {
  return canvasTexture(1024, 64, (ctx) => {
    ctx.fillStyle = "#e6e6e6";
    ctx.fillRect(0, 0, 1024, 64);
    for (let x = 0; x < 1024; x += 2) {
      const k = hash(Math.floor(x / 2) * 1.7);
      const g = Math.round(195 + 60 * (0.5 * k + 0.5 * hash(Math.floor(x / 12))));
      ctx.fillStyle = `rgb(${g},${g},${g})`;
      ctx.fillRect(x, 0, 2, 64);
    }
  });
}

function hairMaterial(color: string): THREE.MeshPhysicalMaterial {
  const tex = strandTexture();
  const m = mat(color, "hair", { side: THREE.DoubleSide });
  if (tex) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    m.map = tex;
    m.bumpMap = tex;
    m.bumpScale = 0.6;
  }
  return m;
}

/** Cabelo crespo/cacheado: relevo de "nuvem" em vez de fios. */
function curlyMaterial(color: string): THREE.MeshPhysicalMaterial {
  const m = mat(color, "hair", { side: THREE.DoubleSide, roughness: 0.75, sheen: 0.5 });
  const tex = canvasTexture(512, 256, (ctx) => {
    ctx.fillStyle = "#808080";
    ctx.fillRect(0, 0, 512, 256);
    for (let i = 0; i < 900; i++) {
      const x = hash(i * 3.1) * 512;
      const y = hash(i * 7.7) * 256;
      const r = 3 + hash(i * 1.3) * 7;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, "rgba(255,255,255,0.55)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
  });
  if (tex) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 2);
    m.bumpMap = tex;
    m.bumpScale = 2;
  }
  return m;
}

function addHair(head: THREE.Object3D, h: Head, style: string, hairM: THREE.Material, colors: Record<string, string>) {
  const add = (geo: THREE.BufferGeometry, m: THREE.Material = hairM) => {
    const o = mesh(geo, m);
    head.add(o);
    return o;
  };
  const R = h.R;
  switch (style) {
    case "sobChapeu":
      add(hairShell(h, { front: 0.3, side: 0.46, back: 0.62, thick: 0.06, edge: 0.3, ridges: 30, ridgeDepth: 0.012 }));
      break;
    case "raspado": {
      const buzz = mat(mix(colors.cabelo, colors.pele, 0.35), "fur", { roughness: 0.95, sheen: 0.4 });
      add(hairShell(h, { front: 0.26, side: 0.46, back: 0.6, thick: 0.025, edgeThick: 0.006, edge: 0.15 }), buzz);
      break;
    }
    case "curto": {
      add(hairShell(h, { front: 0.27, side: 0.45, back: 0.62, thick: 0.09, edge: 0.28, ridges: 30, ridgeDepth: 0.016, scallop: 0.04, scallopN: 9, part: 0.4 }));
      // Franja penteada de lado.
      for (let k = 0; k < 4; k++) {
        const th = -0.55 + k * 0.32;
        add(
          lock(h, th, 0.62, [
            [Math.sin(th + 0.25) * 0.85, 0.78 - k * 0.02, Math.cos(th) * 0.78],
            [Math.sin(th + 0.45) * 0.92, 0.55, Math.cos(th + 0.2) * 0.88],
          ], 0.12, 0.45),
        );
      }
      break;
    }
    case "topete": {
      // Topete: volume que sobe da testa e é penteado para trás (mesma casca, sem emenda).
      add(hairShell(h, { front: 0.24, side: 0.45, back: 0.62, thick: 0.08, edge: 0.22, ridges: 34, ridgeDepth: 0.02, puffFront: 0.5, edgeThick: 0.03 }));
      break;
    }
    case "cacheado": {
      add(hairShell(h, { front: 0.28, side: 0.48, back: 0.64, thick: 0.12, edge: 0.3, bumps: 0.04, puff: 0.08 }));
      // Cachos: bolinhas de tamanhos variados sobre a casca (distribuição de Fibonacci, determinística).
      const ball = sphere(R * 0.1, 20, 14);
      for (let i = 0; i < 110; i++) {
        const y = 1 - (i / 109) * 1.25;
        const az = (i * 2.39996) % (Math.PI * 2);
        const cz = Math.cos(az);
        const limit = (cz >= 0 ? lerp(0.48, 0.28, cz ** 1.5) : lerp(0.48, 0.64, (-cz) ** 1.2)) * Math.PI;
        const th = Math.acos(clamp(y, -1, 1));
        if (th > limit * 0.98) continue;
        const { p } = onHead(h, az, Math.PI / 2 - th, R * (0.1 + 0.04 * Math.sin(th * 2)));
        const curl = mesh(ball, hairM, p.toArray() as [number, number, number]);
        curl.scale.setScalar(0.8 + hash(i + 9) * 0.55);
        head.add(curl);
      }
      break;
    }
    case "black":
      add(hairShell(h, { front: 0.29, side: 0.47, back: 0.68, thick: 0.34, edge: 0.45, puff: 0.62, bumps: 0.06, edgeThick: 0.03 }), curlyMaterial(colors.cabelo));
      break;
    case "chanel": {
      const g = add(
        hairShell(h, {
          front: 0.25,
          side: 0.74,
          back: 0.76,
          thick: 0.1,
          edge: 0.12,
          edgeThick: 0.05,
          drop: true,
          flare: 0.08,
          ridges: 30,
          ridgeDepth: 0.025,
          scallop: 0.03,
          scallopN: 11,
        }),
      );
      (g.material as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
      break;
    }
    case "longo": {
      const g = add(
        hairShell(h, {
          front: 0.25,
          side: 0.7,
          back: 1.05,
          thick: 0.1,
          edge: 0.1,
          edgeThick: 0.05,
          drop: true,
          flare: 0.12,
          ridges: 34,
          ridgeDepth: 0.03,
          scallop: 0.035,
          scallopN: 9,
          part: 0.3,
        }),
      );
      (g.material as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
      break;
    }
    case "rabo": {
      add(hairShell(h, { front: 0.26, side: 0.47, back: 0.62, thick: 0.07, edge: 0.25, ridges: 26, ridgeDepth: 0.025, scallop: 0.03, scallopN: 9 }));
      const tieM = mat(colors.detalhe, "glossy");
      const base = new THREE.Vector3(0, R * h.sy * 0.42, -R * h.sz * 1.0);
      const tie = mesh(new THREE.TorusGeometry(R * 0.11, R * 0.045, 14, 32), tieM, base.toArray() as [number, number, number]);
      tie.rotation.x = 0.9;
      head.add(tie);
      add(
        sweep(
          [
            base.clone().add(new THREE.Vector3(0, R * 0.04, R * 0.08)),
            base.clone().add(new THREE.Vector3(0, R * 0.02, -R * 0.14)),
            base.clone().add(new THREE.Vector3(0, -R * 0.35, -R * 0.3)),
            base.clone().add(new THREE.Vector3(R * 0.04, -R * 0.85, -R * 0.24)),
            base.clone().add(new THREE.Vector3(-R * 0.02, -R * 1.15, -R * 0.12)),
          ],
          (t) => R * (0.16 + 0.06 * Math.sin(t * Math.PI * 1.1)) * (1 - smooth(0.6, 1, t) * 0.85),
          { ref: new THREE.Vector3(1, 0, 0), flat: 0.85, seg: 40 },
        ),
      );
      break;
    }
    case "coque": {
      add(hairShell(h, { front: 0.26, side: 0.48, back: 0.62, thick: 0.07, edge: 0.25, ridges: 26, ridgeDepth: 0.025 }));
      const bunC = new THREE.Vector3(0, R * h.sy * 1.02, -R * 0.38);
      const bun = mesh(sphere(R * 0.34, 48, 32), hairM, bunC.toArray() as [number, number, number], [1, 0.9, 1]);
      head.add(bun);
      // Voltas do coque.
      for (let k = 0; k < 3; k++) {
        const t = mesh(new THREE.TorusGeometry(R * (0.27 - k * 0.07), R * 0.07, 14, 40), hairM, bunC.toArray() as [number, number, number]);
        t.position.y += R * (0.1 + k * 0.08);
        t.rotation.x = Math.PI / 2 - 0.35;
        head.add(t);
      }
      const tie = mesh(new THREE.TorusGeometry(R * 0.26, R * 0.045, 12, 40), mat(colors.detalhe, "glossy"), bunC.toArray() as [number, number, number]);
      tie.position.y -= R * 0.17;
      tie.rotation.x = Math.PI / 2 - 0.35;
      head.add(tie);
      break;
    }
    default:
      break;
  }
}

/** Casca da barba: maxilar e queixo, com a boca livre. Cada coluna vai de baixo até o seu topo (sem degraus). */
function beardShell(h: Head, thick: number, full: boolean, mouthPhi: number) {
  const th0 = -1.5;
  const th1 = 1.5;
  const ph0 = -1.22;
  const top = (th: number) => {
    const a = Math.abs(th);
    const cheek = full ? -0.16 : -0.22;
    // Costeleta sobe nas laterais; na frente a barba fica abaixo da boca.
    return lerp(mouthPhi - 0.1, cheek, smooth(0.18, 0.85, a));
  };
  return gridGeometry(64, 28, (u, v) => {
    const th = lerp(th0, th1, u);
    const ph = lerp(ph0, top(th), v);
    const { p, n } = onHead(h, th, ph);
    const k = thick * (1 - smooth(0.82, 1, v) * 0.85) * (1 - smooth(0.85, 1, Math.abs(u - 0.5) * 2) * 0.8);
    return p.addScaledVector(n, h.R * (0.006 + k + 0.04 * smooth(-0.5, -1.2, ph) * thick * 6));
  });
}

// ---------- acessórios de cabeça (servem ao boneco e aos mascotes) ----------

function addGlasses(head: THREE.Object3D, h: Head, kind: string, eyeSize: number, spread: number, eyePhi: number) {
  if (kind === "nenhum") return;
  const frame = mat(kind === "sol" ? "#1a1a1a" : "#3a2a22", "glossy");
  const lensMat =
    kind === "sol"
      ? mat("#141414", "glossy", { transparent: true, opacity: 0.85 })
      : mat("#dfefff", "glossy", { transparent: true, opacity: 0.1, depthWrite: false });
  const r = eyeSize * (kind === "quadrado" ? 1.25 : 1.4);
  for (const side of [1, -1]) {
    const rim = new THREE.Group();
    place(rim, h, side * spread, eyePhi, r * 0.5);
    const ring =
      kind === "quadrado"
        ? mesh(
            sweep(
              Array.from({ length: 33 }, (_, k) => {
                const a = (k / 32) * Math.PI * 2;
                const cx = Math.cos(a);
                const cy = Math.sin(a);
                const sq = (q: number) => Math.sign(q) * Math.abs(q) ** 0.45;
                return new THREE.Vector3(sq(cx) * r * 1.1, sq(cy) * r * 0.85, 0);
              }),
              () => h.R * 0.016,
              { radial: 8, seg: 64 },
            ),
            frame,
          )
        : mesh(new THREE.TorusGeometry(r, h.R * 0.016, 10, 48), frame);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(r * (kind === "quadrado" ? 0.95 : 1), kind === "quadrado" ? 4 : 40), lensMat);
    if (kind === "quadrado") {
      lens.rotation.z = Math.PI / 4;
      lens.scale.set(1.12, 0.88, 1);
    }
    rim.add(ring, lens);
    head.add(rim);
    // Haste até a orelha.
    const a = onHead(h, side * (spread + 0.34), eyePhi + 0.02, r * 0.35).p;
    const b = onHead(h, side * 1.3, eyePhi + 0.06, h.R * 0.02).p;
    const len = a.distanceTo(b);
    const temple = mesh(new THREE.CylinderGeometry(h.R * 0.012, h.R * 0.012, len, 8), frame);
    temple.position.copy(a.clone().add(b).multiplyScalar(0.5));
    temple.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    head.add(temple);
  }
  const bridge = mesh(new THREE.TorusGeometry(h.R * spread * 0.55 - r * 0.6, h.R * 0.013, 8, 16, Math.PI), frame);
  place(bridge, h, 0, eyePhi + 0.02, r * 0.5);
  bridge.translateY(-h.R * 0.03);
  head.add(bridge);
}

function addHat(head: THREE.Object3D, h: Head, kind: string, color: string, logo?: THREE.Texture | null) {
  if (kind === "nenhum") return;
  const R = h.R;
  const w = R * h.sx;
  if (kind === "chef") {
    const white = mat(color, "cloth");
    const band = mesh(new THREE.CylinderGeometry(w * 0.98, w * 1.02, R * 0.42, 64, 1, true), white, [0, R * 0.68, -R * 0.02]);
    (band.material as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
    head.add(band);
    // Copa bufante: várias "nuvens" que se fundem.
    for (const [x, y, z, s] of [
      [0, 1.24, 0, 0.7],
      [0.48, 1.1, 0.08, 0.5],
      [-0.48, 1.1, 0.08, 0.5],
      [0, 1.1, -0.46, 0.54],
      [0, 1.08, 0.44, 0.5],
      [0.34, 1.06, -0.32, 0.46],
      [-0.34, 1.06, -0.32, 0.46],
    ] as const)
      head.add(mesh(sphere(R * s), white, [x * R, y * R, z * R]));
    if (logo) {
      const tag = new THREE.Mesh(
        new THREE.CylinderGeometry(w * 0.99, w * 1.01, R * 0.26, 48, 1, true, -0.55, 1.1),
        new THREE.MeshStandardMaterial({ map: logo, transparent: true, roughness: 0.8, polygonOffset: true, polygonOffsetFactor: -2 }),
      );
      tag.position.set(0, R * 0.68, -R * 0.02);
      head.add(tag);
    }
    return;
  }
  if (kind === "bone") {
    const cap = mat(color, "cloth");
    head.add(mesh(hairShell(h, { front: 0.34, side: 0.42, back: 0.48, thick: 0.17, edge: 0.1, edgeThick: 0.13, ridges: 6, ridgeDepth: 0.02 }), cap));
    const visor = mesh(new THREE.CylinderGeometry(R * 0.7, R * 0.7, R * 0.05, 48, 1, false, -Math.PI / 2, Math.PI), cap);
    visor.position.set(0, R * 0.52, R * h.sz * 0.8);
    visor.rotation.x = 0.18;
    visor.scale.set(1.0 * h.sx, 1, 0.85);
    head.add(visor);
    head.add(mesh(sphere(R * 0.07), cap, [0, R * h.sy * 1.17, 0]));
    return;
  }
  if (kind === "bandana") {
    const cloth = mat(color, "cloth");
    head.add(mesh(hairShell(h, { front: 0.3, side: 0.45, back: 0.56, thick: 0.15, edge: 0.15, edgeThick: 0.12 }), cloth));
    const knot = mesh(sphere(R * 0.12), cloth, [0, R * 0.12, -R * h.sz * 1.04], [1.3, 0.8, 0.7]);
    head.add(knot);
    for (const s of [1, -1]) {
      const tail = mesh(capsule(R * 0.05, R * 0.25), cloth, [s * R * 0.09, -R * 0.1, -R * h.sz * 1.05], [1, 1, 0.5]);
      tail.rotation.z = s * 0.4;
      head.add(tail);
    }
    return;
  }
  if (kind === "touca") {
    const knit = mat(color, "cloth", { roughness: 0.97 });
    head.add(mesh(hairShell(h, { front: 0.33, side: 0.45, back: 0.53, thick: 0.2, edge: 0.08, edgeThick: 0.16, ridges: 40, ridgeDepth: 0.03 }), knit));
    const fold = mesh(new THREE.TorusGeometry(R * 1.06, R * 0.12, 14, 64), knit, [0, R * 0.2, -R * 0.02]);
    fold.rotation.x = Math.PI / 2 - 0.29;
    fold.scale.set(h.sx * 1.02, h.sz * 1.02, 1);
    head.add(fold);
    head.add(mesh(sphere(R * 0.2, 24, 18), knit, [0, R * h.sy * 1.24, -R * 0.05]));
    return;
  }
  if (kind === "palha") {
    const straw = mat(color === "#ffffff" ? "#e8c77a" : color, "cloth", { roughness: 0.9 });
    head.add(mesh(new THREE.CylinderGeometry(w * 0.82, w * 0.98, R * 0.5, 48), straw, [0, R * 0.84, 0]));
    head.add(mesh(new THREE.CylinderGeometry(R * 1.55, R * 1.6, R * 0.035, 64), straw, [0, R * 0.62, 0]));
    const ribbon = mesh(new THREE.TorusGeometry(w * 0.97, R * 0.05, 8, 48), mat("#9f1239", "cloth"), [0, R * 0.68, 0]);
    ribbon.rotation.x = Math.PI / 2;
    head.add(ribbon);
  }
}

/** Flor presa no cabelo (lado esquerdo do personagem). */
function addFlower(head: THREE.Object3D, h: Head, colors: Record<string, string>) {
  const g = new THREE.Group();
  const petal = mat("#f472b6", "cloth");
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    g.add(mesh(sphere(h.R * 0.075, 20, 14), petal, [Math.cos(a) * h.R * 0.085, Math.sin(a) * h.R * 0.085, 0], [1, 1, 0.4]));
  }
  g.add(mesh(sphere(h.R * 0.055, 16, 12), mat(colors.detalhe, "glossy")));
  place(g, h, 0.95, 0.48, h.R * 0.12);
  head.add(g);
}

/** Lápis apoiado na orelha direita (do personagem), encostado na cabeça, ponta para a frente. */
function addPencil(ear: THREE.Object3D, R: number, side: number) {
  const g = new THREE.Group();
  const len = R * 0.95;
  const body = mat("#f2b632", "glossy");
  g.add(mesh(new THREE.CylinderGeometry(R * 0.042, R * 0.042, len, 6), body));
  g.add(mesh(new THREE.ConeGeometry(R * 0.042, R * 0.13, 6), mat("#e8c7a0", "plain"), [0, len / 2 + R * 0.065, 0]));
  g.add(mesh(new THREE.ConeGeometry(R * 0.014, R * 0.04, 6), mat("#2a2a2a", "plain"), [0, len / 2 + R * 0.12, 0]));
  g.add(mesh(new THREE.CylinderGeometry(R * 0.044, R * 0.044, R * 0.06, 12), mat("#b8b8b8", "metal"), [0, -len / 2 - R * 0.025, 0]));
  g.add(mesh(capsule(R * 0.042, R * 0.03), mat("#f28b9a", "plain"), [0, -len / 2 - R * 0.08, 0]));
  // No espaço da orelha: x = para fora, y = cima, z = frente. Deitado da nuca para a frente, por cima da orelha.
  g.position.set(side * R * 0.05, R * 0.12, -R * 0.02);
  g.rotation.set(Math.PI / 2 - 0.25, 0, 0);
  ear.add(g);
}

// ---------- corpo: superfície do tronco e roupas coladas nele ----------

/** Tronco de torno com corte oval (zs) e barriga; dá o ponto da superfície em (φ, y) com folga `lift`. */
type Body = {
  pts: THREE.Vector2[];
  zs: number;
  belly: number;
  bellyY: number;
  bellySpread: number;
  at: (phi: number, y: number, lift?: number, rOverride?: number) => THREE.Vector3;
  r: (y: number) => number;
};

function makeBody(pts: THREE.Vector2[], zs: number, belly: number, bellyY: number, bellySpread: number): Body {
  const r = (y: number) => radiusAt(pts, y);
  const at = (phi: number, y: number, lift = 0, rOverride?: number) => {
    const rr = (rOverride ?? r(y)) + lift;
    const c = Math.cos(phi);
    const front = Math.max(0, c);
    const b = belly * Math.exp(-(((y - bellyY) / bellySpread) ** 2)) * front * front;
    return new THREE.Vector3(Math.sin(phi) * rr, y, c * rr * zs + b);
  };
  return { pts, zs, belly, bellyY, bellySpread, at, r };
}

function bodyGeometry(b: Body): THREE.BufferGeometry {
  const H = b.pts.length - 1;
  return gridGeometry(
    96,
    H,
    (u, v) => {
      const p = b.pts[Math.round(v * H)];
      return b.at(u * Math.PI * 2 + Math.PI, p.y, 0, p.x);
    },
    { wrap: true },
  );
}

/** Retalho da superfície do corpo (bordado no peito, barriga do bicho): φ e y centrais, meia largura em arco. */
function bodyPatch(b: Body, phiC: number, yC: number, halfArc: number, halfH: number, lift: number) {
  const rC = b.r(yC) || 0.1;
  return gridGeometry(24, 16, (u, v) => {
    const y = yC + (v * 2 - 1) * halfH;
    const rr = b.r(y) || rC;
    const phi = phiC + ((u * 2 - 1) * halfArc) / rr;
    return b.at(phi, y, lift);
  });
}

type ApronOpts = {
  yTop: number;
  yWaist: number;
  yBottom: number;
  bib: number; // meia largura do peitilho (rad)
  skirt: number; // meia largura da saia (rad)
  hipY: number; // abaixo daqui o pano cai
  hipR: number;
  flare: number;
  folds: number;
  lift: number;
  /** Raio mínimo por baixo (cós da calça), para o pano nunca afundar nele. */
  under?: (y: number) => number;
};

/** Avental (ou peitilho de jardineira): peitilho estreito, saia larga que cai com pregas; UV em comprimento de arco. */
function apronSurface(b: Body, o: ApronOpts) {
  const half = (y: number) => lerp(o.skirt, o.bib, smooth(o.yWaist - 0.02, o.yWaist + 0.05, y));
  const rEff = (y: number) => Math.max(y >= o.hipY ? b.r(y) : o.hipR + (o.hipY - y) * o.flare, o.under?.(y) ?? 0);
  let sMax = 0;
  for (let k = 0; k <= 40; k++) {
    const y = lerp(o.yBottom, o.yTop, k / 40);
    sMax = Math.max(sMax, half(y) * (rEff(y) + o.lift));
  }
  const geo = gridGeometry(
    48,
    56,
    (u, v) => {
      const y = lerp(o.yBottom, o.yTop, v);
      const hp = half(y);
      const phi = (u * 2 - 1) * hp;
      const hang = smooth(o.hipY, o.yBottom, y);
      const fold = o.folds * hang * Math.sin((u * 2 - 1) * Math.PI * 2.5) * (0.6 + 0.4 * hang);
      return b.at(phi, y, o.lift + fold, rEff(y));
    },
    {
      uv: (u, v) => {
        const y = lerp(o.yBottom, o.yTop, v);
        const s = (u * 2 - 1) * half(y) * (rEff(y) + o.lift);
        return [0.5 + s / (2 * sMax), v];
      },
    },
  );
  /** Contorno no espaço da textura (0..1), para costurar e posicionar bolso e bordado. */
  const edgeU = (y: number) => (half(y) * (rEff(y) + o.lift)) / (2 * sMax);
  const vOf = (y: number) => (y - o.yBottom) / (o.yTop - o.yBottom);
  return { geo, sMax, edgeU, vOf, aspect: (2 * sMax) / (o.yTop - o.yBottom) };
}

function apronTexture(
  color: string,
  ink: string,
  text: string | undefined,
  a: ReturnType<typeof apronSurface>,
  o: ApronOpts,
  pocket: boolean,
): THREE.Texture | null {
  const W = 1024;
  const H = Math.round(W / a.aspect);
  return canvasTexture(W, H, (ctx) => {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, W, H);
    paintWeave(ctx, W, H, 0.045);
    const px = (u: number) => u * W;
    const py = (v: number) => (1 - v) * H;
    const thread = `#${shade(color, 1.35).getHexString()}`;
    // Costura acompanhando a borda (por dentro).
    const left: Array<[number, number]> = [];
    const right: Array<[number, number]> = [];
    for (let k = 0; k <= 60; k++) {
      const y = lerp(o.yBottom, o.yTop, k / 60);
      const e = a.edgeU(y);
      left.push([px(0.5 - e) + 14, py(a.vOf(y))]);
      right.push([px(0.5 + e) - 14, py(a.vOf(y))]);
    }
    stitch(ctx, left, thread, 3, 10);
    stitch(ctx, right, thread, 3, 10);
    const eB = a.edgeU(o.yBottom);
    stitch(ctx, [[px(0.5 - eB) + 14, H - 14], [px(0.5 + eB) - 14, H - 14]], thread, 3, 10);
    const eT = a.edgeU(o.yTop);
    stitch(ctx, [[px(0.5 - eT) + 14, 14], [px(0.5 + eT) - 14, 14]], thread, 3, 10);
    // Bolso canguru na saia.
    if (pocket) {
      const y0 = py(a.vOf(o.hipY - 0.01));
      const y1 = py(a.vOf(o.hipY - (o.hipY - o.yBottom) * 0.62));
      const w = a.edgeU(o.hipY) * W * 1.2;
      ctx.fillStyle = `#${shade(color, 0.9).getHexString()}`;
      ctx.beginPath();
      ctx.roundRect(W / 2 - w / 2, y0, w, y1 - y0, 26);
      ctx.fill();
      ctx.fillStyle = "rgba(0,0,0,0.12)";
      ctx.fillRect(W / 2 - w / 2 + 10, y0, w - 20, 5);
      stitch(ctx, [[W / 2 - w / 2 + 12, y0 + 12], [W / 2 + w / 2 - 12, y0 + 12]], thread, 3, 9);
      stitch(ctx, [[W / 2, y0 + 16], [W / 2, y1 - 10]], thread, 3, 9);
      ctx.save();
      ctx.strokeStyle = thread;
      ctx.setLineDash([9, 7]);
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.roundRect(W / 2 - w / 2 + 10, y0 + 6, w - 20, y1 - y0 - 16, 20);
      ctx.stroke();
      ctx.restore();
    }
    if (text) {
      const yC = lerp(o.yWaist, o.yTop, 0.5);
      const e = a.edgeU(yC);
      paintEmbroidery(ctx, text, W / 2, py(a.vOf(yC)), e * 2 * W * 0.74, (o.yTop - o.yWaist) * 0.42 * (H / (o.yTop - o.yBottom)), ink);
    }
  });
}

/** Etiqueta bordada transparente (peito da camisa, faixa do chapéu). */
function badgeTexture(text: string | undefined, ink: string, aspect: number, bg?: string): THREE.Texture | null {
  if (!text) return null;
  const W = 512;
  const H = Math.round(W / aspect);
  return canvasTexture(W, H, (ctx) => {
    if (bg) {
      ctx.fillStyle = bg;
      ctx.beginPath();
      ctx.roundRect(8, 8, W - 16, H - 16, H / 2.4);
      ctx.fill();
      stitch(ctx, [[30, 22], [W - 30, 22]], `#${shade(bg, 1.4).getHexString()}`, 3, 9);
    }
    paintEmbroidery(ctx, text, W / 2, H / 2 + 4, W * 0.82, H * 0.62, ink);
  });
}

function decalMaterial(map: THREE.Texture) {
  return new THREE.MeshPhysicalMaterial({
    map,
    transparent: true,
    roughness: 0.85,
    sheen: 0.5,
    sheenRoughness: 0.8,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    depthWrite: false,
  });
}

// ---------- boneco estilizado ----------

function buildBoneco(c: CharacterConfig): CharacterModel {
  const m = c.morphs;
  const col = c.colors;
  const root = new THREE.Group();
  root.name = "personagem";
  const skin = mat(col.pele, "skin");
  const outfit = c.parts.roupa;
  const shirt = mat(col.roupa, "cloth");
  const pants = mat(outfit === "jardineira" ? col.avental : col.calca, "cloth");

  const tall = 0.88 + 0.26 * m.altura;
  const legLen = 0.24 * tall;
  const bodyW = 0.148 + 0.07 * m.corpo;
  const shoulderW = bodyW * (0.86 + 0.28 * m.ombros);
  const torsoH = 0.3 * (0.92 + 0.16 * m.altura);
  const hipY = legLen + 0.07;
  const neckR = 0.045 + 0.012 * m.corpo;

  // ---- tronco ----
  const torso = new THREE.Group();
  torso.position.y = hipY;
  root.add(torso);
  const pts = profile(
    [
      [0.0, -0.07],
      [bodyW * 0.8, -0.055],
      [bodyW * 1.0, torsoH * 0.06],
      [bodyW * (0.95 + 0.05 * m.barriga), torsoH * 0.38],
      [shoulderW * 0.98, torsoH * 0.7],
      [shoulderW * 0.94, torsoH * 0.86],
      [shoulderW * 0.62, torsoH * 0.98],
      [neckR * 1.25, torsoH * 1.04],
      [0.0, torsoH * 1.06],
    ],
    56,
  );
  const belly = m.barriga * 0.07 * (0.6 + m.corpo);
  const body = makeBody(pts, 0.8, belly, torsoH * 0.32, torsoH * 0.3);
  const torsoMat = outfit === "jardineira" ? shirt : shirt;
  torso.add(mesh(bodyGeometry(body), torsoMat));
  // Quadril/cós da calça.
  const waist = makeBody(
    profile([
      [0.0, -0.095],
      [bodyW * 0.7, -0.088],
      [bodyW * 0.98, -0.05],
      [bodyW * 1.04, torsoH * 0.05],
      [bodyW * 1.0, torsoH * 0.16],
      [bodyW * 0.96, outfit === "dolma" ? torsoH * 0.1 : torsoH * 0.2],
    ]),
    0.8,
    belly,
    torsoH * 0.32,
    torsoH * 0.3,
  );
  const waistPts = waist.pts;
  torso.add(
    mesh(
      gridGeometry(
        96,
        waistPts.length - 1,
        (u, v) => {
          const p = waistPts[Math.round(v * (waistPts.length - 1))];
          return waist.at(u * Math.PI * 2 + Math.PI, p.y, 0.004, p.x);
        },
        { wrap: true },
      ),
      pants,
    ),
  );
  // Cinto fininho (camiseta/polo) marcando a cintura.
  if (outfit === "camiseta" || outfit === "polo") {
    const beltY = torsoH * 0.18;
    const belt = gridGeometry(96, 4, (u, v) => body.at(u * Math.PI * 2 + Math.PI, beltY + (v - 0.5) * 0.02, 0.006, waist.r(beltY) + 0.002), {
      wrap: true,
    });
    torso.add(mesh(belt, mat(shade(col.calca, 0.55).getStyle(), "rubber")));
  }

  // ---- pernas e tênis ----
  const legR = 0.058 + 0.016 * m.corpo;
  for (const s of [1, -1]) {
    const x = s * bodyW * 0.48;
    const legPts = profile([
      [0.0, 0.06],
      [legR * 0.98, 0.065],
      [legR * 0.95, 0.1],
      [legR * 1.0, legLen * 0.6],
      [legR * 1.06, hipY - 0.04],
      [legR * 0.6, hipY - 0.0],
      [0.0, hipY + 0.005],
    ]);
    const leg = mesh(smoothNormals(new THREE.LatheGeometry(legPts, 48)), pants, [x, 0, 0]);
    root.add(leg);
    // Barra dobrada.
    if (outfit !== "jardineira" || true) {
      const cuff = mesh(new THREE.TorusGeometry(legR * 1.0, 0.012, 10, 40), pants, [x, 0.085, 0]);
      cuff.rotation.x = Math.PI / 2;
      root.add(cuff);
    }
    // Tênis: cabedal arredondado, biqueira, sola clara e gola.
    const shoeM = mat(col.sapato, "cloth", { roughness: 0.75, sheen: 0.4 });
    const shoe = new THREE.Group();
    shoe.position.set(x * 1.04, 0, 0.022);
    shoe.rotation.y = s * 0.08;
    shoe.add(mesh(sphere(0.07, 40, 28), shoeM, [0, 0.05, 0.012], [0.92, 0.66, 1.42]));
    shoe.add(mesh(sphere(0.062, 32, 20), shoeM, [0, 0.07, -0.02], [0.95, 0.75, 1.0]));
    const sole = mesh(sphere(0.074, 40, 16), mat(mix(col.sapato, "#f4efe8", 0.85), "rubber"), [0, 0.02, 0.012], [0.98, 0.3, 1.46]);
    shoe.add(sole);
    const collar = mesh(new THREE.TorusGeometry(legR * 0.98, 0.01, 8, 32), mat(shade(col.sapato, 0.7).getStyle(), "rubber"), [0, 0.098, -0.02]);
    collar.rotation.x = Math.PI / 2;
    shoe.add(collar);
    // Cadarços.
    for (let k = 0; k < 3; k++) {
      const lace = mesh(capsule(0.005, 0.03), mat("#fffaf2", "plain"), [0, 0.088 - k * 0.012, 0.05 + k * 0.017]);
      lace.rotation.set(0.6, 0, Math.PI / 2);
      shoe.add(lace);
    }
    root.add(shoe);
  }

  // ---- roupas por cima do tronco ----
  const chestY = torsoH * 0.66;
  const addSurface = (geo: THREE.BufferGeometry, material: THREE.Material, double = true) => {
    const o = mesh(geo, material);
    if (double) (o.material as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
    torso.add(o);
    return o;
  };
  if (outfit === "avental") {
    const ao: ApronOpts = {
      yTop: torsoH * 0.8,
      yWaist: torsoH * 0.36,
      yBottom: -legLen * 0.62,
      bib: 0.62,
      skirt: 1.28,
      hipY: torsoH * 0.04,
      hipR: bodyW * 1.02,
      flare: 0.22,
      folds: 0.006,
      lift: 0.008,
      under: (y) => (y > torsoH * 0.22 ? 0 : waist.r(y) + 0.003),
    };
    const a = apronSurface(body, ao);
    const tex = apronTexture(col.avental, col.detalhe, c.logoText, a, ao, true);
    const apronMat = mat(tex ? "#ffffff" : col.avental, "cloth", tex ? { map: tex } : {});
    apronMat.sheenColor = new THREE.Color(col.avental).lerp(new THREE.Color("#ffffff"), 0.5);
    addSurface(a.geo, apronMat);
    const strapM = mat(shade(col.avental, 0.92).getStyle(), "cloth");
    // Alça do pescoço.
    for (const s of [1, -1]) {
      const corner = body.at(s * ao.bib * 0.86, ao.yTop - 0.004, ao.lift);
      torso.add(
        mesh(
          sweep(
            [
              corner,
              new THREE.Vector3(s * neckR * 1.45, torsoH * 0.97, neckR * 0.9),
              new THREE.Vector3(s * neckR * 1.45, torsoH * 1.04, -neckR * 0.2),
              new THREE.Vector3(0, torsoH * 1.03, -neckR * 1.25),
            ],
            () => 0.011,
            { ref: new THREE.Vector3(0, 0, 1), flat: 0.45, radial: 10 },
          ),
          strapM,
        ),
      );
    }
    // Amarração na cintura com laço atrás.
    const tieY = ao.yWaist - 0.01;
    torso.add(
      mesh(
        gridGeometry(96, 3, (u, v) => body.at(u * Math.PI * 2 + Math.PI, tieY + (v - 0.5) * 0.022, ao.lift - 0.002), { wrap: true }),
        strapM,
      ),
    );
    const back = body.at(Math.PI, tieY, ao.lift + 0.01);
    const bow = new THREE.Group();
    bow.position.copy(back);
    for (const s of [1, -1]) {
      const loop = mesh(new THREE.TorusGeometry(0.026, 0.009, 10, 24), strapM, [s * 0.026, 0.006, 0]);
      loop.scale.set(1.2, 0.8, 0.6);
      bow.add(loop);
      const tail = mesh(capsule(0.009, 0.07), strapM, [s * 0.016, -0.05, -0.004], [1, 1, 0.5]);
      tail.rotation.z = s * 0.25;
      bow.add(tail);
    }
    bow.add(mesh(sphere(0.013, 16, 12), strapM));
    torso.add(bow);
  } else if (outfit === "jardineira") {
    const ao: ApronOpts = {
      yTop: torsoH * 0.74,
      yWaist: torsoH * 0.22,
      yBottom: torsoH * 0.12,
      bib: 0.6,
      skirt: 0.6,
      hipY: -1,
      hipR: bodyW,
      flare: 0,
      folds: 0,
      lift: 0.007,
    };
    const a = apronSurface(body, ao);
    const tex = apronTexture(col.avental, col.detalhe, c.logoText, a, ao, false);
    const overallM = mat(tex ? "#ffffff" : col.avental, "cloth", tex ? { map: tex } : {});
    addSurface(a.geo, overallM);
    // Cós da jardineira cobrindo a cintura inteira.
    torso.add(
      mesh(
        gridGeometry(96, 8, (u, v) => body.at(u * Math.PI * 2 + Math.PI, lerp(-0.02, torsoH * 0.2, v), 0.006), { wrap: true }),
        pants,
      ),
    );
    for (const s of [1, -1]) {
      const corner = body.at(s * ao.bib * 0.7, ao.yTop - 0.004, ao.lift);
      const backPt = body.at(Math.PI - s * 0.5, torsoH * 0.22, ao.lift);
      const over = body.at(s * Math.PI * 0.5 * 0.6, torsoH * 0.98, 0.014);
      torso.add(
        mesh(
          sweep([corner, body.at(s * 0.55, torsoH * 0.88, 0.012), over, body.at(Math.PI - s * 0.6, torsoH * 0.82, 0.01), backPt], () => 0.016, {
            ref: new THREE.Vector3(0, 0, 1),
            flat: 0.35,
            radial: 10,
          }),
          pants,
        ),
      );
      torso.add(mesh(sphere(0.016, 16, 12), mat(col.detalhe, "metal"), corner.toArray() as [number, number, number], [1, 1, 0.6]));
    }
  }
  if (outfit === "dolma") {
    const btn = mat(col.detalhe, "glossy");
    for (const s of [1, -1])
      for (let k = 0; k < 4; k++) {
        const y = torsoH * (0.2 + k * 0.16);
        const p = body.at(s * 0.24, y, 0.008);
        torso.add(mesh(sphere(0.014, 16, 12), btn, p.toArray() as [number, number, number], [1, 1, 0.6]));
      }
    // Barra do dólmã cobrindo o quadril.
    torso.add(
      mesh(
        gridGeometry(96, 10, (u, v) => {
          const y = lerp(-0.06, torsoH * 0.3, v);
          return body.at(u * Math.PI * 2 + Math.PI, y, 0.006, Math.max(body.r(y), waist.r(y) + 0.006));
        }, { wrap: true }),
        shirt,
      ),
    );
    // Gola padre.
    const gola = mesh(
      smoothNormals(new THREE.CylinderGeometry(neckR * 1.25, neckR * 1.4, 0.045, 40, 1, true)),
      mat(col.roupa, "cloth", { side: THREE.DoubleSide }),
      [0, torsoH * 1.02, 0],
    );
    gola.scale.z = 0.9;
    torso.add(gola);
  }
  if (outfit === "polo") {
    const collar = mat(shade(col.roupa, 0.95).getStyle(), "cloth", { side: THREE.DoubleSide });
    for (const s of [1, -1]) {
      const flap = mesh(
        gridGeometry(10, 6, (u, v) => {
          const phi = s * lerp(0.02, 0.75, u);
          const y = torsoH * lerp(0.9, 1.03, v) - u * 0.03 * (1 - v);
          return body.at(phi, y, 0.008 + v * 0.012 + (1 - v) * u * 0.004);
        }),
        collar,
      );
      torso.add(flap);
    }
    // Carcela com 2 botões.
    for (let k = 0; k < 2; k++) {
      const p = body.at(0, torsoH * (0.86 - k * 0.08), 0.006);
      torso.add(mesh(sphere(0.01, 12, 8), mat("#ffffff", "glossy"), p.toArray() as [number, number, number], [1, 1, 0.5]));
    }
  }
  if (outfit === "camiseta" || outfit === "avental") {
    // Gola careca canelada.
    const ring = mesh(new THREE.TorusGeometry(neckR * 1.32, 0.011, 10, 40), mat(shade(col.roupa, 0.9).getStyle(), "cloth"), [0, torsoH * 1.005, 0.004]);
    ring.rotation.x = Math.PI / 2 - 0.12;
    ring.scale.y = 0.85;
    torso.add(ring);
  }
  if (c.logoText && outfit !== "avental" && outfit !== "jardineira") {
    // Bordado pequeno no peito esquerdo.
    const tex = badgeTexture(c.logoText, col.detalhe, 2.4);
    if (tex) torso.add(mesh(bodyPatch(body, outfit === "dolma" ? 0.62 : 0.42, chestY, 0.05, 0.021, 0.008), decalMaterial(tex)));
  }

  // ---- braços: ombro → cotovelo → mão-luva com polegar ----
  const armR0 = 0.04 + 0.012 * m.corpo;
  const elbows: THREE.Object3D[] = [];
  const longSleeve = outfit === "dolma";
  const arm = (s: number) => {
    const pivot = new THREE.Group();
    const sy = torsoH * 0.84;
    pivot.position.set(s * (body.r(sy) - armR0 * 0.35), sy, 0);
    const upperLen = 0.105 * tall;
    const lowerLen = 0.085 * tall;
    pivot.add(mesh(sphere(armR0 * 1.22, 32, 24), shirt, [0, -armR0 * 0.2, 0]));
    // Manga com boca levemente aberta.
    const sleeveLen = longSleeve ? upperLen + armR0 : upperLen * 0.62;
    const sleeve = mesh(
      smoothNormals(
        new THREE.LatheGeometry(
          profile([
            [armR0 * 1.18, 0],
            [armR0 * 1.2, -sleeveLen * 0.5],
            [armR0 * 1.28, -sleeveLen],
            [armR0 * 1.0, -sleeveLen - 0.004],
          ]),
          40,
        ),
      ),
      mat(col.roupa, "cloth", { side: THREE.DoubleSide }),
      [0, -armR0 * 0.2, 0],
    );
    pivot.add(sleeve);
    pivot.add(mesh(capsule(armR0, upperLen), longSleeve ? shirt : skin, [0, -upperLen / 2 - armR0 * 0.3, 0]));
    const elbow = new THREE.Group();
    elbow.position.y = -upperLen - armR0 * 0.3;
    elbow.rotation.x = -0.28;
    pivot.add(elbow);
    elbows.push(elbow);
    elbow.add(mesh(capsule(armR0 * 0.92, lowerLen), longSleeve ? shirt : skin, [0, -lowerLen / 2, 0]));
    if (longSleeve) {
      const cuff = mesh(new THREE.TorusGeometry(armR0 * 1.02, armR0 * 0.25, 10, 32), shirt, [0, -lowerLen * 0.95, 0]);
      cuff.rotation.x = Math.PI / 2;
      elbow.add(cuff);
    }
    // Mão-luva: palma achatada virada para dentro + polegar para a frente.
    const hand = new THREE.Group();
    hand.position.y = -lowerLen - armR0 * 0.9;
    hand.add(mesh(sphere(armR0 * 1.28, 32, 24), skin, [0, -armR0 * 0.2, 0], [0.72, 1.12, 0.95]));
    const thumb = mesh(capsule(armR0 * 0.38, armR0 * 0.55), skin, [-s * armR0 * 0.25, armR0 * 0.1, armR0 * 0.85]);
    thumb.rotation.set(0.9, 0, s * 0.35);
    hand.add(thumb);
    elbow.add(hand);
    if (s === -1 && c.parts.acessorio === "colher") {
      const spoon = new THREE.Group();
      const wood = mat("#b07a45", "plain");
      spoon.add(mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.22, 10), wood, [0, 0.07, 0]));
      spoon.add(mesh(sphere(0.032, 20, 14), wood, [0, 0.19, 0], [1, 1.3, 0.35]));
      spoon.position.set(0, -armR0 * 0.2, armR0 * 0.5);
      spoon.rotation.x = 0.55;
      hand.add(spoon);
    }
    pivot.rotation.z = s * (0.16 + 0.08 * m.corpo + 0.06 * m.barriga);
    torso.add(pivot);
    return pivot;
  };
  const armL = arm(1);
  const armR = arm(-1);

  if (c.parts.acessorio === "gravata") {
    const bow = new THREE.Group();
    const silk = mat(col.detalhe, "glossy");
    bow.add(mesh(sphere(0.018, 16, 12), silk, [0, 0, 0], [1, 1, 0.8]));
    for (const s of [1, -1]) {
      const wing = mesh(new THREE.ConeGeometry(0.03, 0.06, 20), silk, [s * 0.03, 0, 0], [1, 1, 0.55]);
      wing.rotation.z = s * (Math.PI / 2);
      bow.add(wing);
    }
    bow.position.copy(body.at(0, torsoH * 0.95, 0.02));
    torso.add(bow);
  }

  // ---- pescoço e cabeça (a cabeça gira no alto do pescoço) ----
  torso.add(mesh(smoothNormals(new THREE.CylinderGeometry(neckR, neckR * 1.12, 0.09, 32)), skin, [0, torsoH * 1.06, 0]));
  // Cabeça um tico menor que a do "cabeçudo" de antes (D4): proporção de personagem de animação, não de chaveiro.
  const R = 0.2 * (0.79 + 0.33 * m.cabeca);
  const h: Head = faceShape(
    {
      R,
      sx: 1.02 + (m.rostoLargura - 0.5) * 0.16,
      sy: (0.98 - (m.rostoLargura - 0.5) * 0.06) * (0.9 + 0.2 * (m.cabecaAltura ?? 0.5)),
      sz: 0.94,
      cheek: Math.max(0, 0.015 + 0.035 * m.rostoLargura + ((m.macas ?? 0.5) - 0.5) * 0.04),
      chin: m.queixo,
    },
    c.parts.formato,
  );
  const headPivot = new THREE.Group();
  headPivot.position.y = torsoH * 1.08;
  torso.add(headPivot);
  const head = new THREE.Group();
  head.position.y = R * 0.82;
  headPivot.add(head);
  head.add(mesh(headGeometry(h), skin));

  const hair = c.parts.cabelo;
  const browColor = hair === "careca" ? shade(col.cabelo, 1).getStyle() : col.cabelo;
  const face = buildFace(head, {
    h,
    morphs: m,
    parts: c.parts,
    ageLines: true,
    colors: col,
    lidColor: shade(col.pele, 0.97).getStyle(),
    browColor,
    lashColor: mix(col.cabelo, "#120c09", 0.6),
    lashes: hair === "longo" || hair === "chanel" || hair === "rabo" || hair === "coque" ? 1.6 : 1,
  });

  // Orelhas em "C": concha achatada + interior mais escuro.
  for (const s of [1, -1]) {
    const earR = R * (0.13 + 0.07 * m.orelhas);
    const ear = new THREE.Group();
    place(ear, h, s * (Math.PI / 2 - 0.12), face.eyePhi - 0.06, earR * 0.2);
    // Gira a concha para a frente; orelha de abano abre mais para o lado.
    ear.rotateY(-s * (Math.PI / 2 - 0.35 - 0.55 * m.orelhas));
    ear.add(mesh(sphere(earR, 32, 24), skin, [0, 0, 0], [0.8, 1.15, 0.42]));
    ear.add(mesh(sphere(earR * 0.62, 24, 16), mat(shade(col.pele, 0.82).getStyle(), "skin"), [0, -earR * 0.05, earR * 0.18], [0.75, 1.1, 0.3]));
    head.add(ear);
    if (s === -1 && c.parts.acessorio === "lapis") {
      const anchor = new THREE.Group();
      anchor.position.copy(ear.position);
      head.add(anchor);
      addPencil(anchor, R, s);
    }
  }

  const hairCol = hairMaterial(col.cabelo);
  // Com chapéu, cabelo volumoso vira um curtinho por baixo (não atravessa o chapéu); compridos mantêm o caimento.
  const hat = c.parts.chapeu;
  const bulky = hair === "topete" || hair === "black" || hair === "cacheado" || hair === "coque" || hair === "curto";
  addHair(head, h, hat !== "nenhum" && bulky ? "sobChapeu" : hair, hairCol, col);

  // Barba.
  const beard = c.parts.barba;
  if (beard === "cheia" || beard === "rala") {
    const bm =
      beard === "rala"
        ? mat(mix(col.pele, col.cabelo, 0.5), "skin", { transparent: true, opacity: 0.6, depthWrite: false, roughness: 0.9 })
        : mat(col.cabelo, "hair", { roughness: 0.7 });
    head.add(mesh(beardShell(h, beard === "rala" ? 0.004 : 0.05, beard === "cheia", face.mouthPhi), beard === "rala" ? bm : curlyMaterial(col.cabelo)));
  }
  if (beard === "bigode" || beard === "cavanhaque" || beard === "cheia") {
    // Bigode: duas mechas afinadas que saem do meio e caem nas pontas.
    for (const s of [1, -1]) {
      const g = new THREE.Group();
      place(g, h, 0, face.mouthPhi + 0.12, R * 0.02);
      const w = R * 0.2;
      g.add(
        mesh(
          sweep(
            [
              new THREE.Vector3(s * w * 0.02, 0, 0),
              new THREE.Vector3(s * w * 0.4, w * 0.04, -w * 0.02),
              new THREE.Vector3(s * w * 0.8, -w * 0.1, -w * 0.12),
              new THREE.Vector3(s * w * 1.0, -w * 0.28, -w * 0.25),
            ],
            taper(R * 0.055, 0.3, 0.2),
            { flat: 0.6, radial: 12 },
          ),
          hairCol,
        ),
      );
      head.add(g);
    }
  }
  if (beard === "cavanhaque") {
    const goatee = mesh(sphere(R * 0.13, 32, 20), hairCol);
    place(goatee, h, 0, face.mouthPhi - 0.36, R * 0.01);
    goatee.scale.set(0.8, 1.1, 0.45);
    head.add(goatee);
  }

  addGlasses(head, h, c.parts.oculos, face.eyeSize, face.spread, face.eyePhi);
  addHat(head, h, c.parts.chapeu, col.chapeu, c.parts.chapeu === "chef" ? badgeTexture(c.logoText, col.avental, 4) : null);
  if (c.parts.acessorio === "flor") addFlower(head, h, col);

  const headY = hipY + headPivot.position.y + head.position.y;
  return {
    group: root,
    kind: "boneco",
    height: headY + R * 1.05,
    headY,
    headR: R,
    handles: {
      torso,
      head: headPivot,
      eyes: face.eyes,
      brows: face.brows,
      smile: face.smile,
      mouth: face.mouth,
      mouthO: face.mouthO,
      cheeks: face.cheeks,
      lids: face.lids,
      irises: face.irises,
      irisShift: face.eyeSize * 0.22,
      elbows,
      armL,
      armR,
      smileBase: m.sorriso,
      cheekBase: m.bochechas,
    },
  };
}

// ---------- mascotes ----------

/** Mancha oval de bordas macias (barriga clarinha, focinho). */
function ovalTexture(color: string): THREE.Texture | null {
  return canvasTexture(256, 256, (ctx) => {
    const c = new THREE.Color(color);
    const rgb = `${Math.round(c.r * 255)},${Math.round(c.g * 255)},${Math.round(c.b * 255)}`;
    const g = ctx.createRadialGradient(128, 128, 60, 128, 128, 126);
    g.addColorStop(0, `rgba(${rgb},1)`);
    g.addColorStop(0.75, `rgba(${rgb},1)`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(128, 128, 127, 0, Math.PI * 2);
    ctx.fill();
  });
}

function buildMascote(c: CharacterConfig): CharacterModel {
  const m = c.morphs;
  const col = c.colors;
  const sp = c.parts.especie;
  const root = new THREE.Group();
  root.name = "mascote";
  const isCoxinha = sp === "coxinha";
  const isBird = sp === "passaro";
  const fur = mat(col.pele, isCoxinha ? "cloth" : "fur", isCoxinha ? { roughness: 0.8, sheen: 0.5, sheenColor: new THREE.Color("#ffe2a8") } : {});
  const light = mat(col.detalhe, "fur");
  const tall = 0.86 + 0.28 * m.altura;
  const bodyW = 0.18 + 0.07 * m.corpo;
  const torso = new THREE.Group();
  root.add(torso);
  const lidColor = shade(col.pele, 0.95).getStyle();
  const browColor = shade(col.pele, 0.55).getStyle();

  if (isCoxinha) {
    // A coxinha é cabeça e corpo: gota dourada com casquinha empanada e biquinho no alto.
    const H = 0.8 * tall;
    const pts = profile(
      [
        [0.0, 0.0],
        [bodyW * 1.0, 0.025],
        [bodyW * 1.3 * (1 + 0.12 * m.barriga), H * 0.3],
        [bodyW * 1.14, H * 0.56],
        [bodyW * 0.6, H * 0.82],
        [bodyW * 0.16, H * 0.97],
        [0.0, H * 1.0],
      ],
      64,
    );
    const crumbs = gridGeometry(
      128,
      pts.length - 1,
      (u, v) => {
        const p = pts[Math.round(v * (pts.length - 1))];
        const a = u * Math.PI * 2 + Math.PI;
        const x = Math.sin(a);
        const z = Math.cos(a);
        // Empanado: ruído 3D por posição (sem costura): grumos médios + farelo fino.
        const q = (k: number) => vnoise(x * p.x * k + 11, p.y * k, z * p.x * k);
        const n = 1 + 0.035 * (q(28) - 0.5) + 0.022 * (q(70) - 0.5) + 0.01 * (q(150) - 0.5);
        // Biquinho torcido no alto.
        const tw = smooth(0.85, 1, p.y / H) * 0.02;
        return new THREE.Vector3(x * p.x * n + tw * Math.sin(p.y * 40), p.y, z * p.x * n * 0.94);
      },
      { wrap: true },
    );
    const head = new THREE.Group();
    head.position.y = 0.06;
    head.add(mesh(crumbs, fur));
    torso.add(head);
    // Perninhas e bracinhos de massa.
    for (const s of [1, -1]) root.add(mesh(sphere(0.055, 32, 20), fur, [s * bodyW * 0.55, 0.035, 0.03], [1, 0.75, 1.3]));
    const R = bodyW * 1.26 * (1 + 0.12 * m.barriga);
    const h: Head = { R, sx: 1, sy: 1.05, sz: 0.94 * 1.0 };
    const face = new THREE.Group();
    face.position.y = H * 0.34;
    head.add(face);
    const parts = buildFace(face, {
      h,
      morphs: m,
      parts: c.parts,
      colors: { ...col, olhos: "#2a1a10" },
      lidColor,
      browColor: shade(col.pele, 0.45).getStyle(),
      eyeScale: 1.1,
      eyePhi: 0.02,
      mouthPhi: -0.3,
      skipNose: true,
      toon: true,
      lashes: 0,
      browScale: 0.6,
      surfaceLift: 0.05,
      cheekColor: "#ff6f6f",
    });
    const arm = (s: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * bodyW * 1.22, H * 0.32, 0);
      pivot.add(mesh(capsule(0.03, 0.07), fur, [0, -0.05, 0]));
      pivot.add(mesh(sphere(0.038, 24, 16), fur, [0, -0.1, 0.01]));
      pivot.rotation.z = s * 0.55;
      head.add(pivot);
      return pivot;
    };
    const armL = arm(1);
    const armR = arm(-1);
    addGlasses(face, h, c.parts.oculos, parts.eyeSize, parts.spread, parts.eyePhi);
    const hatAnchor = new THREE.Group();
    hatAnchor.position.y = H * 0.8;
    head.add(hatAnchor);
    addHat(hatAnchor, { R: bodyW * 0.62, sx: 1, sy: 1, sz: 1 }, c.parts.chapeu, col.chapeu, null);
    if (c.parts.acessorio === "flor") addFlower(face, h, col);
    const body = makeBody(pts, 0.94, 0, 0, 1);
    addMascotOutfit(head, c, body, H * 0.02, H * 0.22, H * 0.12, false);
    return {
      group: root,
      kind: "mascote",
      height: 0.06 + H,
      headY: 0.06 + H * 0.34,
      headR: R,
      handles: {
        torso,
        head,
        eyes: parts.eyes,
        brows: parts.brows,
        smile: parts.smile,
        mouth: parts.mouth,
        mouthO: parts.mouthO,
        cheeks: parts.cheeks,
        lids: parts.lids,
        irises: parts.irises,
        irisShift: parts.eyeSize * 0.12,
        armL,
        armR,
        smileBase: m.sorriso,
        cheekBase: m.bochechas,
      },
    };
  }

  // Corpo de pera com barriga clarinha.
  const bodyH = 0.34 * tall;
  const pts = profile(
    [
      [0.0, 0.0],
      [bodyW * 0.92, 0.02],
      [bodyW * (1.08 + 0.12 * m.barriga), bodyH * 0.36],
      [bodyW * 0.86, bodyH * 0.76],
      [bodyW * 0.5, bodyH * 0.98],
      [0.0, bodyH * 1.04],
    ],
    48,
  );
  torso.position.y = 0.05;
  const body = makeBody(pts, 0.92, 0, 0, 1);
  torso.add(mesh(bodyGeometry(body), fur));
  const bellyTex = ovalTexture(col.detalhe);
  if (bellyTex && c.parts.roupa !== "avental" && !isBird)
    torso.add(mesh(bodyPatch(body, 0, bodyH * 0.38, bodyW * 0.62, bodyH * 0.3, 0.003), decalMaterial(bellyTex)));
  if (bellyTex && isBird) torso.add(mesh(bodyPatch(body, 0, bodyH * 0.4, bodyW * 0.7, bodyH * 0.36, 0.003), decalMaterial(bellyTex)));

  // Pés.
  const footMat = isBird ? mat("#f59e0b", "glossy") : fur;
  for (const s of [1, -1]) {
    const foot = new THREE.Group();
    foot.position.set(s * bodyW * 0.5, 0.0, 0.04);
    foot.rotation.y = s * 0.15;
    if (isBird) {
      for (const k of [-1, 0, 1]) {
        const toe = mesh(capsule(0.012, 0.05), footMat, [k * 0.022, 0.012, 0.03]);
        toe.rotation.set(Math.PI / 2, k * 0.4, 0);
        foot.add(toe);
      }
    } else {
      foot.add(mesh(sphere(0.07, 36, 24), fur, [0, 0.038, 0], [0.95, 0.6, 1.3]));
      // Almofadinhas na ponta.
      for (const k of [-1, 0, 1])
        foot.add(mesh(sphere(0.016, 12, 8), fur, [k * 0.024, 0.035, 0.085], [1, 0.8, 0.7]));
    }
    root.add(foot);
  }

  // Cabeça.
  const R = 0.25 * (0.86 + 0.34 * m.cabeca);
  const h: Head = { R, sx: 1.1 + (m.rostoLargura - 0.5) * 0.18, sy: 0.94, sz: 0.94, cheek: 0.02 + 0.03 * m.rostoLargura, chin: 0.7 };
  const headPivot = new THREE.Group();
  headPivot.position.y = bodyH * 0.92;
  torso.add(headPivot);
  const head = new THREE.Group();
  head.position.y = R * 0.78;
  headPivot.add(head);
  head.add(mesh(headGeometry(h), fur));

  // Focinho, nariz e bigodes por espécie.
  let mouthPhi = -0.4;
  let eyePhi = -0.12;
  if (sp === "cachorro" || sp === "urso") {
    const muzzle = mesh(sphere(R * 0.4, 48, 32), light);
    place(muzzle, h, 0, -0.36, -R * 0.2);
    muzzle.scale.set(1.3, 0.85, 0.8);
    head.add(muzzle);
    const nose = mesh(sphere(R * (0.09 + 0.05 * m.nariz), 32, 20), mat("#231815", "glossy"));
    place(nose, h, 0, -0.22, R * 0.1);
    nose.scale.set(1.35, 0.85, 0.9);
    head.add(nose);
    mouthPhi = -0.52;
  } else if (sp === "gato") {
    // Focinho em "w": duas almofadinhas claras + narizinho rosa.
    for (const s of [1, -1]) {
      const pad = mesh(sphere(R * 0.14, 32, 20), light);
      place(pad, h, s * 0.11, -0.36, -R * 0.05);
      pad.scale.set(1.1, 0.85, 0.7);
      head.add(pad);
    }
    const nose = mesh(sphere(R * (0.05 + 0.035 * m.nariz), 24, 16), mat("#f28b9a", "glossy"));
    place(nose, h, 0, -0.27, R * 0.04);
    nose.scale.set(1.35, 0.85, 0.8);
    head.add(nose);
    for (const s of [1, -1])
      for (const k of [-1, 0, 1]) {
        const g = new THREE.Group();
        place(g, h, s * 0.28, -0.36 + k * 0.05, R * 0.02);
        g.add(
          mesh(
            sweep(
              [new THREE.Vector3(0, 0, 0), new THREE.Vector3(s * R * 0.25, k * R * 0.04, -R * 0.04), new THREE.Vector3(s * R * 0.5, k * R * 0.1, -R * 0.12)],
              taper(R * 0.007, 0.1, 0.3),
              { radial: 6, seg: 12 },
            ),
            mat("#fffaf2", "plain"),
          ),
        );
        head.add(g);
      }
    mouthPhi = -0.5;
  } else if (isBird) {
    const beakM = mat("#f59e0b", "glossy");
    const upper = mesh(new THREE.ConeGeometry(R * 0.13, R * 0.28, 32), beakM);
    place(upper, h, 0, -0.18, R * 0.08);
    upper.rotateX(Math.PI / 2);
    upper.scale.set(1.25, 1, 0.7);
    head.add(upper);
    eyePhi = 0.0;
    mouthPhi = -0.36;
  }
  const parts = buildFace(head, {
    h,
    morphs: m,
    parts: c.parts,
    colors: { ...col, olhos: col.olhos },
    lidColor,
    browColor,
    mouthPhi,
    eyePhi,
    eyeScale: 1.2,
    skipNose: true,
    toon: true,
    lashes: 0,
    browScale: 0,
    cheekColor: "#ff7b8a",
  });

  // Orelhas / crista.
  if (sp === "gato") {
    for (const s of [1, -1]) {
      const ear = new THREE.Group();
      const size = R * (0.44 + 0.16 * m.orelhas);
      const earPts = profile([
        [size * 0.5, 0],
        [size * 0.42, size * 0.45],
        [size * 0.14, size * 0.92],
        [0.0, size],
      ]);
      ear.add(mesh(smoothNormals(new THREE.LatheGeometry(earPts, 32)), fur, [0, 0, 0], [1, 1, 0.5]));
      ear.add(mesh(smoothNormals(new THREE.LatheGeometry(earPts, 32)), mat("#f6a7b4", "skin"), [0, size * 0.06, size * 0.14], [0.6, 0.72, 0.22]));
      place(ear, h, s * 0.62, 0.66, -size * 0.12);
      ear.rotateX(Math.PI / 2);
      head.add(ear);
    }
  } else if (sp === "cachorro") {
    // Orelhas caídas: abas afinadas que descem rente à cabeça.
    for (const s of [1, -1]) {
      const g = mesh(
        lock(h, s * 1.05, 0.55, [
          [s * 1.18, 0.35, 0.05],
          [s * 1.25, -0.05, 0.08],
          [s * 1.15, -0.42, 0.05],
        ], 0.22 + 0.08 * m.orelhas, 0.4, 0.45),
        mat(shade(col.pele, 0.72).getStyle(), "fur"),
      );
      head.add(g);
    }
  } else if (sp === "urso") {
    for (const s of [1, -1]) {
      const ear = mesh(sphere(R * (0.19 + 0.08 * m.orelhas), 32, 20), fur);
      place(ear, h, s * 0.75, 0.62, -R * 0.06);
      ear.scale.set(1, 1, 0.6);
      head.add(ear);
      const inner = mesh(sphere(R * (0.11 + 0.05 * m.orelhas), 24, 16), light);
      place(inner, h, s * 0.75, 0.62, R * 0.06);
      inner.scale.set(1, 1, 0.3);
      head.add(inner);
    }
  } else if (isBird) {
    const crest = mat(col.detalhe, "fur");
    for (let k = 0; k < 3; k++)
      head.add(mesh(lock(h, (k - 1) * 0.15, 1.2, [[(k - 1) * 0.15, 1.25, 0.05], [(k - 1) * 0.25, 1.45, -0.15]], 0.09, 0.6, 0.3), crest));
  }

  // Braços (ou asas).
  const arm = (s: number) => {
    const pivot = new THREE.Group();
    const sy = bodyH * 0.7;
    pivot.position.set(s * body.r(sy) * 0.92, sy, 0);
    if (isBird) {
      pivot.add(mesh(sphere(0.09, 36, 24), fur, [0, -0.07, -0.01], [0.32, 1, 0.72]));
    } else {
      pivot.add(mesh(capsule(0.042, 0.045), fur, [0, -0.045, 0]));
      pivot.add(mesh(sphere(0.048, 28, 18), fur, [0, -0.085, 0.008], [1, 0.92, 0.9]));
    }
    pivot.rotation.z = s * 0.32;
    pivot.rotation.x = -0.15;
    torso.add(pivot);
    return pivot;
  };
  const armL = arm(1);
  const armR = arm(-1);

  // Rabo.
  let tail: THREE.Object3D | undefined;
  if (sp === "gato" || sp === "cachorro") {
    tail = new THREE.Group();
    tail.position.set(0, 0.07, -bodyW * 0.85);
    const pts3 =
      sp === "gato"
        ? [new THREE.Vector3(0, 0, 0.02), new THREE.Vector3(0.03, 0.02, -0.1), new THREE.Vector3(0.08, 0.14, -0.15), new THREE.Vector3(0.06, 0.27, -0.12), new THREE.Vector3(0.01, 0.32, -0.06)]
        : [new THREE.Vector3(0, 0, 0.02), new THREE.Vector3(0, 0.05, -0.08), new THREE.Vector3(0.02, 0.13, -0.12)];
    const tr = sp === "gato" ? 0.026 : 0.034;
    tail.add(mesh(sweep(pts3, (t) => tr * (1 - 0.25 * t) * (t > 0.92 ? Math.sqrt(Math.max(0, (1 - t) / 0.08)) : 1), { seg: 40 }), fur));
    torso.add(tail);
  } else if (sp === "urso") {
    torso.add(mesh(sphere(0.05, 24, 16), fur, [0, 0.08, -bodyW * 0.95]));
  } else if (isBird) {
    tail = new THREE.Group();
    tail.position.set(0, 0.08, -bodyW * 0.9);
    for (const s of [-1, 0, 1]) {
      const f = mesh(sphere(0.06, 20, 14), mat(col.detalhe, "fur"), [s * 0.03, 0, -0.04]);
      f.scale.set(0.35, 0.3, 1.2);
      f.rotation.set(-0.5, s * 0.3, 0);
      tail.add(f);
    }
    torso.add(tail);
  }

  addGlasses(head, h, c.parts.oculos, parts.eyeSize, parts.spread, parts.eyePhi);
  addHat(head, h, c.parts.chapeu, col.chapeu, null);
  if (c.parts.acessorio === "flor") addFlower(head, h, col);
  if (c.parts.acessorio === "gravata") {
    const bow = new THREE.Group();
    const silk = mat(col.detalhe === col.pele ? "#9f1239" : shade(col.avental, 1).getStyle(), "glossy");
    bow.add(mesh(sphere(0.02, 16, 12), silk));
    for (const s of [1, -1]) {
      const wing = mesh(new THREE.ConeGeometry(0.032, 0.065, 20), silk, [s * 0.032, 0, 0], [1, 1, 0.55]);
      wing.rotation.z = s * (Math.PI / 2);
      bow.add(wing);
    }
    bow.position.copy(body.at(0, bodyH * 0.9, 0.02));
    torso.add(bow);
  }
  addMascotOutfit(torso, c, body, bodyH * 0.1, bodyH * 0.72, bodyH * 0.9, true);

  const headY = 0.05 + headPivot.position.y + head.position.y;
  return {
    group: root,
    kind: "mascote",
    height: headY + R * 1.05,
    headY,
    headR: R,
    handles: {
      torso,
      head: headPivot,
      eyes: parts.eyes,
      brows: parts.brows,
      smile: parts.smile,
      mouth: parts.mouth,
      mouthO: parts.mouthO,
      cheeks: parts.cheeks,
      lids: parts.lids,
      irises: parts.irises,
      irisShift: parts.eyeSize * 0.12,
      armL,
      armR,
      tail,
      smileBase: m.sorriso,
      cheekBase: m.bochechas,
    },
  };
}

/** Avental com bordado (roupa = avental) ou lenço no pescoço (demais). */
function addMascotOutfit(parent: THREE.Object3D, c: CharacterConfig, body: Body, y0: number, y1: number, neckY: number, scarf: boolean) {
  const col = c.colors;
  if (c.parts.roupa === "jardineira") return;
  if (c.parts.roupa === "avental") {
    const ao: ApronOpts = {
      yTop: y1,
      yWaist: lerp(y0, y1, 0.55),
      yBottom: y0,
      bib: 0.55,
      skirt: 1.0,
      hipY: -1,
      hipR: body.r(y0),
      flare: 0,
      folds: 0,
      lift: 0.008,
    };
    const a = apronSurface(body, ao);
    const tex = apronTexture(col.avental, col.detalhe, c.logoText, a, ao, false);
    const apronMat = mat(tex ? "#ffffff" : col.avental, "cloth", tex ? { map: tex, side: THREE.DoubleSide } : { side: THREE.DoubleSide });
    parent.add(mesh(a.geo, apronMat));
    return;
  }
  if (!scarf) return;
  // Lenço: faixa no pescoço + ponta triangular na frente.
  const cloth = mat(col.roupa, "cloth", { side: THREE.DoubleSide });
  const ny = neckY;
  parent.add(mesh(gridGeometry(96, 4, (u, v) => body.at(u * Math.PI * 2 + Math.PI, ny + (v - 0.5) * 0.04, 0.01 + Math.sin(v * Math.PI) * 0.008), { wrap: true }), cloth));
  parent.add(
    mesh(
      gridGeometry(16, 10, (u, v) => {
        const half = 0.55 * (1 - v);
        const y = ny - 0.01 - v * 0.09;
        return body.at((u * 2 - 1) * half, y, 0.012 + v * 0.006);
      }),
      cloth,
    ),
  );
  if (c.logoText) {
    const tex = badgeTexture(c.logoText, col.detalhe, 2.4);
    if (tex) parent.add(mesh(bodyPatch(body, 0, ny - 0.045, 0.035, 0.015, 0.02), decalMaterial(tex)));
  }
}


// ---------- montagem pública ----------

export function isProcedural(config: CharacterConfig): boolean {
  const k = baseModelOf(config.baseModel).kind;
  return k === "boneco" || k === "mascote";
}

/** Monta o boneco/mascote na hora (síncrono). O GLB cai no boneco: use `loadCharacterModel`. */
export function buildCharacter(input: CharacterConfig): CharacterModel {
  const config = normalizeConfig(input);
  return baseModelOf(config.baseModel).kind === "mascote" ? buildMascote(config) : buildBoneco(config);
}

/** Avatar em T: gira o osso do braço (no espaço do mundo) até apontar para baixo, levemente aberto. */
function lowerArm(bone: THREE.Object3D) {
  const child = bone.children.find((c) => (c as THREE.Bone).isBone) ?? bone.children[0];
  if (!child || !bone.parent) return;
  const from = child.getWorldPosition(new THREE.Vector3()).sub(bone.getWorldPosition(new THREE.Vector3())).normalize();
  const to = new THREE.Vector3(Math.sign(from.x) * 0.22, -1, 0.05).normalize();
  const delta = new THREE.Quaternion().setFromUnitVectors(from, to);
  const world = bone.getWorldQuaternion(new THREE.Quaternion());
  const parentWorld = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.copy(parentWorld.invert().multiply(delta.multiply(world)));
  bone.updateMatrixWorld(true);
}

/** Qualquer estilo → CharacterModel. O GLB próprio (Avaturn) carrega pela rede. */
export async function loadCharacterModel(input: CharacterConfig, modelUrl?: string | null): Promise<CharacterModel> {
  const config = normalizeConfig(input);
  const base = baseModelOf(config.baseModel);
  if (base.kind === "boneco" || base.kind === "mascote") return buildCharacter(config);
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const loader = new GLTFLoader();
  if (!modelUrl) throw new Error("Avatar próprio sem arquivo.");
  const gltf: GLTF = await loader.loadAsync(modelUrl);
  return prepareGlb(gltf.scene);
}

/**
 * GLB próprio (Avaturn e afins): abaixa os braços da pose em T, põe os pés em y=0, normaliza a altura (1,25) e
 * mede a cabeça pelo osso Head DEPOIS de escalar (antes a altura do osso saía escalada duas vezes e a câmera do
 * "rosto" mirava a barriga). Liga os morphs de boca/expressão pelos nomes ARKit/visemas e, se o avatar não tiver
 * boca animável, cria um morph "jawOpen" sintético (o queixo desce girando na articulação da mandíbula).
 */
export function prepareGlb(scene: THREE.Object3D): CharacterModel {
  const morphMeshes: THREE.Mesh[] = [];
  const bones: CharacterModel["bones"] = {};
  scene.traverse((o) => {
    const mm = o as THREE.Mesh;
    if (mm.isMesh) {
      mm.castShadow = true;
      // Malha com pele: o frustum culling usa a esfera da pose de repouso; com o queixo e os braços mexidos, some.
      mm.frustumCulled = false;
    }
    const n = o.name.replace(/^mixamorig\d*:?/i, "");
    if (/^Head$/i.test(n) && !bones.head) bones.head = o;
    if (/^Neck$/i.test(n) && !bones.neck) bones.neck = o;
    if (/^Spine1?$/i.test(n) && !bones.spine) bones.spine = o;
    if (/^LeftArm$/i.test(n)) bones.armL = o;
    if (/^RightArm$/i.test(n)) bones.armR = o;
  });
  const group = new THREE.Group();
  group.add(scene);
  scene.updateMatrixWorld(true);
  for (const arm of [bones.armL, bones.armR]) if (arm) lowerArm(arm);
  scene.updateMatrixWorld(true);

  let mouthRig: CharacterModel["mouthRig"] = "nenhuma";
  let jawGap: THREE.Object3D | undefined;
  scene.traverse((o) => {
    const mm = o as THREE.Mesh;
    if (!mm.isMesh || !mm.morphTargetDictionary || !mm.morphTargetInfluences) return;
    const bound = bindMorphs(mm.morphTargetDictionary);
    if (!bound.size) return;
    mm.userData.morphMap = bound;
    morphMeshes.push(mm);
    const r = mouthRigOf(bound.keys());
    if (r === "visemas" || (r === "arkit" && mouthRig !== "visemas")) mouthRig = r;
  });
  if (mouthRig === "nenhuma" && bones.head) {
    const jaw = addSyntheticJaw(scene, bones.head);
    for (const mm of jaw.meshes) if (!morphMeshes.includes(mm)) morphMeshes.push(mm);
    if (jaw.meshes.length) mouthRig = "queixo";
    jawGap = jaw.gap;
  }

  const box = new THREE.Box3().setFromObject(scene, true);
  const k = 1.25 / Math.max(0.05, box.max.y - box.min.y);
  scene.position.y = -box.min.y;
  group.scale.setScalar(k);
  group.updateMatrixWorld(true);
  const height = (box.max.y - box.min.y) * k;
  const head = bones.head
    ? headFromBone(bones.head.getWorldPosition(new THREE.Vector3()).y, height)
    : { headY: height * 0.93, headR: height * 0.07 };
  return { group, kind: "proprio", height, headY: head.headY, headR: head.headR, morphMeshes, bones, mouthRig, jawGap };
}

const _v = new THREE.Vector3();
/**
 * Morph "jawOpen" sintético para avatar sem blendshapes (o Avaturn sem a opção de blendshapes exporta só a malha):
 * os vértices do rosto abaixo da linha da boca, presos ao osso Head, giram para baixo e para trás em torno da
 * articulação da mandíbula, com transição suave nos lábios e no pescoço. Medidas tiradas da própria malha
 * (ponta do nariz, queixo), em espaço de "bind" do mundo, e o delta volta para o espaço da geometria.
 */
function addSyntheticJaw(scene: THREE.Object3D, headBone: THREE.Object3D): { meshes: THREE.Mesh[]; gap?: THREE.Object3D } {
  const out: THREE.Mesh[] = [];
  let gap: THREE.Object3D | undefined;
  scene.traverse((o) => {
    const sm = o as THREE.SkinnedMesh;
    if (!sm.isSkinnedMesh || !sm.skeleton) return;
    const hi = sm.skeleton.bones.indexOf(headBone as THREE.Bone);
    if (hi < 0) return;
    const geo = sm.geometry;
    const pos = geo.getAttribute("position");
    const si = geo.getAttribute("skinIndex");
    const sw = geo.getAttribute("skinWeight");
    if (!pos || !si || !sw) return;
    const H = new THREE.Vector3().setFromMatrixPosition(sm.skeleton.boneInverses[hi].clone().invert());
    const n = pos.count;
    const hw = new Float32Array(n);
    const P = new Float32Array(n * 3);
    let top = -Infinity;
    let front = -Infinity;
    let noseY = H.y;
    let count = 0;
    for (let i = 0; i < n; i++) {
      let w = 0;
      for (let c = 0; c < 4; c++) if (si.getComponent(i, c) === hi) w += sw.getComponent(i, c);
      hw[i] = w;
      _v.fromBufferAttribute(pos, i).applyMatrix4(sm.bindMatrix);
      P[i * 3] = _v.x;
      P[i * 3 + 1] = _v.y;
      P[i * 3 + 2] = _v.z;
      if (w < 0.5) continue;
      count++;
      top = Math.max(top, _v.y);
      if (_v.z > front && Math.abs(_v.x - H.x) < (top - H.y) * 0.3) {
        front = _v.z;
        noseY = _v.y;
      }
    }
    if (count < 50 || !(front > H.z)) return;
    const depth = front - H.z;
    let chinY = Infinity;
    for (let i = 0; i < n; i++) {
      if (hw[i] < 0.3) continue;
      if (P[i * 3 + 2] > H.z + depth * 0.45 && Math.abs(P[i * 3] - H.x) < depth * 0.6) chinY = Math.min(chinY, P[i * 3 + 1]);
    }
    if (!Number.isFinite(chinY) || chinY >= noseY) return;
    const s = noseY - chinY;
    const mouthY = chinY + s * 0.55;
    const pivot = new THREE.Vector3(H.x, noseY, H.z + depth * 0.15);
    const angle = 0.38;
    const rot = new THREE.Matrix4().makeRotationX(angle);
    const toGeo = new THREE.Matrix3().setFromMatrix4(sm.bindMatrixInverse);
    const delta = new Float32Array(n * 3);
    let moved = 0;
    for (let i = 0; i < n; i++) {
      if (hw[i] <= 0) continue;
      const y = P[i * 3 + 1];
      const z = P[i * 3 + 2];
      const f =
        hw[i] *
        (1 - smooth(mouthY - s * 0.12, mouthY + s * 0.05, y)) *
        smooth(H.z + depth * 0.15, H.z + depth * 0.5, z) *
        (1 - smooth(depth * 0.55, depth * 0.85, Math.abs(P[i * 3] - H.x)));
      if (f <= 0.001) continue;
      _v.set(P[i * 3], y, z).sub(pivot).applyMatrix4(rot).add(pivot);
      _v.x -= P[i * 3];
      _v.y -= y;
      _v.z -= z;
      _v.multiplyScalar(f).applyMatrix3(toGeo);
      delta[i * 3] = _v.x;
      delta[i * 3 + 1] = _v.y;
      delta[i * 3 + 2] = _v.z;
      moved++;
    }
    if (moved < 10) return;
    const list = geo.morphAttributes.position ?? [];
    if (!list.length) geo.morphTargetsRelative = true;
    if (!geo.morphTargetsRelative) return;
    // Morph novo: normais também precisam de alvo se já houver outros morphs com normal.
    geo.morphAttributes.position = [...list, new THREE.Float32BufferAttribute(delta, 3)];
    if (geo.morphAttributes.normal?.length) geo.morphAttributes.normal = [...geo.morphAttributes.normal, new THREE.Float32BufferAttribute(new Float32Array(n * 3), 3)];
    sm.updateMorphTargets();
    sm.morphTargetDictionary = { ...(sm.morphTargetDictionary ?? {}), jawOpen: list.length };
    sm.userData.morphMap = bindMorphs(sm.morphTargetDictionary);
    out.push(sm);
    if (gap) return;
    // Fresta escura entre os lábios (a malha não tem boca por dentro): presa ao osso Head, na frente dos lábios,
    // cresce para baixo com o queixo. Em espaço de bind do mundo → local do osso pela inversa do bind.
    let lipZ = -Infinity;
    for (let i = 0; i < n; i++) {
      if (hw[i] < 0.5 || Math.abs(P[i * 3] - H.x) > depth * 0.12 || Math.abs(P[i * 3 + 1] - mouthY) > s * 0.08) continue;
      lipZ = Math.max(lipZ, P[i * 3 + 2]);
    }
    if (!Number.isFinite(lipZ)) return;
    const pivotObj = new THREE.Object3D();
    const local = new THREE.Matrix4().multiplyMatrices(
      sm.skeleton.boneInverses[hi],
      new THREE.Matrix4().makeTranslation(H.x, mouthY + s * 0.02, lipZ + s * 0.015),
    );
    local.decompose(pivotObj.position, pivotObj.quaternion, pivotObj.scale);
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.5, 40),
      new THREE.MeshBasicMaterial({ color: "#2b1010", transparent: true, opacity: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }),
    );
    disc.visible = false;
    // Minúsculo até a primeira pose (não entra na caixa que mede a altura do modelo).
    disc.scale.setScalar(1e-4);
    disc.userData.unit = s;
    disc.renderOrder = 2;
    pivotObj.add(disc);
    headBone.add(pivotObj);
    gap = disc;
  });
  return { meshes: out, gap };
}

// ---------- pose (pura em t) ----------

export function expressionWeights(expr: Expression | undefined): ExpressionWeights {
  return { feliz: expr === "feliz" ? 1 : 0, surpreso: expr === "surpreso" ? 1 : 0, piscadinha: expr === "piscadinha" ? 1 : 0 };
}

/** Piscar natural: a cada ~3,5 s (com variação estável), às vezes duas vezes. 0 = aberto, 1 = fechado. */
export function blinkAt(t: number): number {
  const period = 3.6;
  const cycle = Math.floor(t / period);
  const offset = hash(cycle) * 1.6;
  const local = t - cycle * period - offset;
  const one = (x: number) => (x >= 0 && x < 0.16 ? Math.sin((x / 0.16) * Math.PI) : 0);
  return Math.max(one(local), hash(cycle + 99) > 0.7 ? one(local - 0.28) : 0);
}

/** Boca "falando" sem áudio: sílabas irregulares mas determinísticas. */
export function talkCurve(t: number): number {
  const syl = Math.abs(Math.sin(t * 10.5)) * (0.55 + 0.45 * Math.sin(t * 3.1 + 1.3));
  const pause = smooth(0.15, 0.35, Math.abs(Math.sin(t * 0.9)));
  return clamp(syl * pause * 1.1);
}

const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
/** Gira um osso a partir da pose de repouso (guardada na primeira chamada), sem acumular. */
function rotateFromRest(o: THREE.Object3D, x: number, y: number, z: number) {
  const rest = (o.userData.restQuat as THREE.Quaternion | undefined) ?? (o.userData.restQuat = o.quaternion.clone());
  o.quaternion.copy(rest).multiply(tmpQ.setFromEuler(tmpE.set(x, y, z)));
}

/** Aplica respiração, balanço de peso, olhar, piscar, expressão e boca. */
export function applyPose(model: CharacterModel, pose: Pose) {
  const t = pose.t;
  const w = pose.weights ?? { feliz: 0, surpreso: 0, piscadinha: 0 };
  const open = clamp(pose.mouthOpen ?? 0);
  const look = pose.look ?? { x: 0, y: 0 };
  const blink = blinkAt(t);
  const breath = Math.sin(t * 1.7);
  const sway = Math.sin(t * 0.6);
  // Balanço de peso lento (troca o apoio a cada ~7 s) e olhadinhas de lado determinísticas.
  const weight = Math.sin(t * 0.45) * 0.7 + Math.sin(t * 0.19 + 2) * 0.3;
  const glance = Math.sin(t * 0.33 + 1.7) * 0.6 + Math.sin(t * 0.71) * 0.25;

  if (model.handles) {
    const hd = model.handles;
    hd.torso.scale.set(1 + breath * 0.007, 1 + breath * 0.011, 1 + breath * 0.007);
    const torsoBase = (hd.torso.userData.baseX as number | undefined) ?? (hd.torso.userData.baseX = hd.torso.position.x);
    hd.torso.position.x = torsoBase + weight * 0.006;
    hd.torso.rotation.z = sway * 0.012 - weight * 0.018;
    hd.torso.rotation.y = look.x * 0.08;
    const lookX = clamp(look.x * 0.9 + glance * 0.12, -1, 1);
    const lookY = clamp(look.y, -1, 1);
    hd.head.rotation.set(
      Math.sin(t * 0.8 + 1) * 0.035 - w.surpreso * 0.08 + open * Math.sin(t * 7) * 0.02 - lookY * 0.14,
      sway * 0.05 + lookX * 0.3,
      Math.sin(t * 0.5) * 0.03 + w.piscadinha * 0.14 + w.feliz * 0.05 + weight * 0.02,
    );
    hd.armL.rotation.x = Math.sin(t * 1.1) * 0.04 - 0.05;
    hd.armR.rotation.x = -Math.sin(t * 1.1) * 0.04 - 0.05;
    const armBase = hd.armL.userData.baseZ ?? (hd.armL.userData.baseZ = hd.armL.rotation.z);
    const armBaseR = hd.armR.userData.baseZ ?? (hd.armR.userData.baseZ = hd.armR.rotation.z);
    hd.armL.rotation.z = armBase + w.surpreso * 0.35 + w.feliz * 0.1 + breath * 0.012;
    hd.armR.rotation.z = armBaseR - w.surpreso * 0.35 - w.feliz * 0.1 - breath * 0.012;
    hd.elbows?.forEach((e, i) => {
      const base = (e.userData.baseX as number | undefined) ?? (e.userData.baseX = e.rotation.x);
      e.rotation.x = base - w.surpreso * 0.3 - w.feliz * 0.15 + Math.sin(t * 1.1 + i) * 0.03;
    });
    if (hd.tail) {
      hd.tail.rotation.y = Math.sin(t * 2.4) * 0.3;
      hd.tail.rotation.z = Math.sin(t * 1.2) * 0.08;
    }

    // Olhos: pálpebras piscam; feliz sobe a pálpebra de baixo (meia-lua); surpreso arregala; piscadinha fecha o esquerdo.
    const happy = clamp(w.feliz + w.piscadinha * 0.6);
    hd.eyes.forEach((eye, i) => {
      const closed = Math.max(blink * (1 - w.surpreso), i === 0 ? w.piscadinha : 0);
      const base = (eye.userData.baseScale as THREE.Vector3 | undefined) ?? (eye.userData.baseScale = eye.scale.clone());
      if (hd.lids) {
        eye.scale.set(base.x * (1 + w.surpreso * 0.08), base.y * (1 + w.surpreso * 0.1), base.z * (1 - closed * 0.12));
        const lid = hd.lids[i];
        lid.obj.rotation.x = lerp(lid.open - w.surpreso * 0.22 + happy * 0.12, lid.closed, clamp(closed));
        if (lid.low) lid.low.rotation.x = lerp(lerp(LOW_OPEN, LOW_HAPPY, happy), LOW_CLOSED, clamp(closed));
        if (lid.glints) lid.glints.visible = closed < 0.55;
      } else {
        const sy = Math.max(0.06, (1 - closed) * (1 - happy * 0.3) * (1 + w.surpreso * 0.18));
        eye.scale.set(base.x * (1 + w.surpreso * 0.1), base.y * sy, base.z);
      }
      const iris = hd.irises?.[i];
      if (iris && hd.irisShift) {
        const base0 = (iris.userData.base as THREE.Vector3 | undefined) ?? (iris.userData.base = iris.position.clone());
        iris.position.set(base0.x + lookX * hd.irisShift * 1.2, base0.y + lookY * hd.irisShift * 0.8, base0.z);
      }
    });
    hd.brows.forEach((brow, i) => {
      const base = brow.userData.base as THREE.Vector3;
      const up = brow.userData.up as THREE.Vector3;
      const side = brow.userData.side as number;
      const lift = w.surpreso * 0.03 + w.feliz * 0.008 - (i === 0 ? w.piscadinha * 0.012 : -w.piscadinha * 0.008) + open * 0.005;
      brow.position.copy(base).addScaledVector(up, lift);
      brow.rotation.z = side * (w.surpreso * 0.12 - w.feliz * 0.04);
    });

    const smile = clamp(hd.smileBase * (1 - w.surpreso) + w.feliz * 0.6 + w.piscadinha * 0.4);
    const mouthOpen = clamp(Math.max(open, w.surpreso * 0.55, w.feliz * 0.45));
    const oShape = w.surpreso > 0.5 && open < 0.3;
    hd.smile.visible = mouthOpen < 0.08;
    hd.smile.scale.set(0.75 + smile * 0.45, 0.4 + smile * 1.0, 1);
    hd.mouth.visible = mouthOpen >= 0.04 && !oShape;
    const wide = 1 + smile * 0.3 + w.feliz * 0.25 - w.surpreso * 0.3;
    hd.mouth.scale.set(wide, 0.12 + mouthOpen * 0.95, 1);
    if (hd.mouthO) {
      hd.mouthO.visible = oShape;
      hd.mouthO.scale.set(0.8 + open * 0.2, 0.7 + w.surpreso * 0.5, 0.3);
    }
    const cheek = clamp(hd.cheekBase * 0.6 + w.feliz * 0.25);
    (hd.cheeks[0].material as THREE.MeshBasicMaterial).opacity = cheek;
    return;
  }

  if (model.morphMeshes?.length) {
    // Boca por formas contínuas (as mesmas do kit de rosto) → ARKit/visemas; ver convex/lib/characterMouth.ts.
    const shapes = pose.mouthShapes ?? shapesFromOpen(open, t);
    const weights = morphWeights(
      { mouth: shapes, upper: pose.upper, feliz: w.feliz, surpreso: w.surpreso, piscadinha: w.piscadinha, blink },
      model.mouthRig === "visemas" ? "visemas" : "arkit",
    );
    // Só o queixo sintético: a vogal não muda nada, então a abertura vai direto na mandíbula.
    if (model.mouthRig === "queixo") weights.jawOpen = clamp(Math.max(weights.jawOpen, open * 0.85 + w.surpreso * 0.3));
    const gap = model.jawGap;
    if (gap) {
      const jaw = weights.jawOpen;
      const unit = gap.userData.unit as number;
      gap.visible = jaw > 0.03;
      // Largura da boca ~0,55 da distância queixo-nariz; a altura acompanha a descida do lábio de baixo.
      gap.scale.set(unit * (0.52 - jaw * 0.1), Math.max(0.001, unit * jaw * 0.3), 1);
      gap.position.y = -unit * jaw * 0.14;
      (gap as THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>).material.opacity = smooth(0.03, 0.2, jaw) * 0.9;
    }
    for (const mm of model.morphMeshes) {
      const map = mm.userData.morphMap as Map<MorphName, number> | undefined;
      const inf = mm.morphTargetInfluences;
      if (!map || !inf) continue;
      for (const [name, i] of map) inf[i] = weights[name];
    }
  }
  const b = model.bones;
  if (b) {
    if (b.head)
      rotateFromRest(b.head, Math.sin(t * 0.8 + 1) * 0.04 - look.y * 0.12, sway * 0.08 + look.x * 0.25, Math.sin(t * 0.5) * 0.03 + w.piscadinha * 0.1);
    if (b.spine) rotateFromRest(b.spine, breath * 0.015, 0, weight * 0.01);
  }
}


/** Escala relativa ao tamanho original do modelo (entrada com "pulinho" no criador). */
export function scaleModel(model: CharacterModel, k: number) {
  const g = model.group;
  const base = (g.userData.baseScale as number | undefined) ?? (g.userData.baseScale = g.scale.x);
  g.scale.setScalar(base * k);
}

export function disposeCharacter(model: CharacterModel | null | undefined) {
  if (!model) return;
  model.group.traverse((o) => {
    const mm = o as THREE.Mesh;
    if (!mm.isMesh) return;
    mm.geometry?.dispose();
    const mats = Array.isArray(mm.material) ? mm.material : [mm.material];
    for (const x of mats) {
      for (const v of Object.values(x)) if (v instanceof THREE.Texture) v.dispose();
      x.dispose();
    }
  });
}
