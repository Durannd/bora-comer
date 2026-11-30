// Peças compartilhadas do personagem procedural (boneco e mascotes): utilidades, materiais, geometrias
// paramétricas, texturas pintadas, cabeça, rosto (olhos, sobrancelhas, boca), cabelo, acessórios e roupas
// coladas no corpo. Lógica pura de cena (sem React, sem relógio, sem Math.random). Ver rig.ts.
import * as THREE from "three";
import { mergeVertices } from "three/examples/jsm/utils/BufferGeometryUtils.js";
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
  /** Parte de cima (trilha de atuação): sobrancelhas, pergunta, franzir... (GLB com ARKit, boneco e mascotes). */
  upper?: Weights<UpperKey>;
  /** Piscada 0..1 vinda da atuação (Reel); sem ela, a piscada natural por `t`. */
  blink?: number;
};

export type Handles = {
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
  /** (D8) Bico/queixo de baixo que gira para abrir (aves) e quanto gira na abertura máxima (rad). */
  jaw?: { obj: THREE.Object3D; angle: number; upper?: THREE.Object3D; drop?: number };
  /** (D8) Queixo (cavanhaque, barba do queixo): desce com a boca aberta, × raio da cabeça. */
  chin?: { obj: THREE.Object3D; drop: number };
  /** (D8) Orelhas que mexem com a expressão (sobem no susto, caem no franzir). */
  ears?: THREE.Object3D[];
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

export const clamp = (n: number, a = 0, b = 1) => Math.min(b, Math.max(a, n));
export const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
export const smooth = (e0: number, e1: number, x: number) => {
  const k = clamp((x - e0) / (e1 - e0));
  return k * k * (3 - 2 * k);
};
/** Ruído determinístico (hash de inteiro → 0..1). */
export const hash = (n: number) => {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return s - Math.floor(s);
};
/** Ruído suave por direção (soma de senos): mesmo ponto → mesmo valor, sem costura. */
export const wobble = (x: number, y: number, z: number, f = 1) =>
  Math.sin(x * 7.1 * f + y * 3.3 * f) * 0.5 + Math.sin(y * 9.7 * f - z * 5.3 * f) * 0.3 + Math.sin(z * 8.9 * f + x * 6.1 * f) * 0.2;

/** Ruído de valor 3D determinístico (0..1), suave, para relevos orgânicos (empanado da coxinha). */
export function vnoise(x: number, y: number, z: number): number {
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

export function shade(hex: string, k: number): THREE.Color {
  const c = new THREE.Color(hex);
  return k >= 1 ? c.lerp(new THREE.Color("#ffffff"), k - 1) : c.multiplyScalar(k);
}
export const mix = (a: string, b: string, k: number) => `#${new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString()}`;

export type MatKind = "skin" | "cloth" | "hair" | "glossy" | "eye" | "plain" | "metal" | "fur" | "rubber";
export function mat(color: THREE.ColorRepresentation, kind: MatKind, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}) {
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
    // Pelúcia: o brilho de veludo puxa só um pouco para o branco (forte, lavava as cores dos mascotes).
    fur: { roughness: 0.8, sheen: 0.7, sheenRoughness: 0.55, sheenColor: tint.clone().lerp(new THREE.Color("#ffffff"), 0.3) },
    glossy: { roughness: 0.32, clearcoat: 0.5, clearcoatRoughness: 0.25 },
    rubber: { roughness: 0.7 },
    eye: { roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 },
    plain: { roughness: 0.65 },
    metal: { roughness: 0.32, metalness: 0.85 },
  };
  return new THREE.MeshPhysicalMaterial({ color, ...base[kind], ...extra });
}

export function mesh(geo: THREE.BufferGeometry, material: THREE.Material, pos?: [number, number, number], scale?: [number, number, number]) {
  const m = new THREE.Mesh(geo, material);
  m.castShadow = true;
  m.receiveShadow = true;
  if (pos) m.position.set(...pos);
  if (scale) m.scale.set(...scale);
  return m;
}

export const sphere = (r: number, w = 48, h = 32) => new THREE.SphereGeometry(r, w, h);
export const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 12, 28);

/** Normais suaves sem costura: funde vértices repetidos (costura de esfera/torno) antes de calcular. */
export function smoothNormals(geo: THREE.BufferGeometry, keepUv = false): THREE.BufferGeometry {
  if (!keepUv) geo.deleteAttribute("uv");
  geo.deleteAttribute("normal");
  const merged = keepUv ? geo : mergeVertices(geo, 1e-5);
  merged.computeVertexNormals();
  return merged;
}

/** Perfil suave para LatheGeometry a partir de pontos de controle (r, y). */
export function profile(points: Array<[number, number]>, n = 48): THREE.Vector2[] {
  const curve = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y)));
  return curve.getPoints(n).map((p) => new THREE.Vector2(Math.max(0.0005, p.x), p.y));
}
/** Raio do perfil na altura y (interpolado). */
export function radiusAt(pts: THREE.Vector2[], y: number): number {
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
export function gridGeometry(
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
export function sweep(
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
export const taper = (r: number, bias = 0.5, tip = 0.15) => (t: number) => {
  const k = t < bias ? t / bias : (1 - t) / (1 - bias);
  return r * (tip + (1 - tip) * Math.sqrt(clamp(Math.sin((k * Math.PI) / 2))));
};

// ---------- texturas pintadas (canvas) ----------

export const hasCanvas = () => typeof document !== "undefined";
export function canvasTexture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void): THREE.Texture | null {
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
export function paintWeave(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.05) {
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
export function paintEmbroidery(ctx: CanvasRenderingContext2D, text: string, cx: number, cy: number, maxW: number, maxH: number, ink: string) {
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
export function stitch(ctx: CanvasRenderingContext2D, pts: Array<[number, number]>, color: string, width: number, dash: number) {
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
export function softSpotTexture(color: string): THREE.Texture | null {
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
export type Head = { R: number; sx: number; sy: number; sz: number; cheek?: number; chin?: number };

/** Fatores da deformação da cabeça num ponto da esfera unitária (x, y, z). */
export function headDeform(x: number, y: number, z: number, cheek: number, chin: number): [number, number, number] {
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
export function onHead(h: Head, theta: number, phi: number, lift = 0): { p: THREE.Vector3; n: THREE.Vector3 } {
  const ux = Math.sin(theta) * Math.cos(phi);
  const uy = Math.sin(phi);
  const uz = Math.cos(theta) * Math.cos(phi);
  const [dx, dy, dz] = h.cheek !== undefined ? headDeform(ux, uy, uz, h.cheek, h.chin ?? 0.5) : [ux, uy, uz];
  const p = new THREE.Vector3(h.R * h.sx * dx, h.R * h.sy * dy, h.R * h.sz * dz);
  const n = new THREE.Vector3(p.x / (h.sx * h.sx), p.y / (h.sy * h.sy), p.z / (h.sz * h.sz)).normalize();
  return { p: p.addScaledVector(n, lift), n };
}

/** Coloca um objeto na superfície da cabeça, olhando para fora (eixo +z = normal, +y ≈ para cima). */
export function place(obj: THREE.Object3D, h: Head, theta: number, phi: number, lift = 0) {
  const { p, n } = onHead(h, theta, phi, lift);
  obj.position.copy(p);
  obj.lookAt(p.clone().add(n));
  return obj;
}

/** Cabeça "de desenho": elipsoide com bochechas cheias, maxilar suave e nuca arredondada. */
export function headGeometry(h: Head): THREE.BufferGeometry {
  const geo = new THREE.SphereGeometry(1, 96, 72);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = headDeform(pos.getX(i), pos.getY(i), pos.getZ(i), h.cheek ?? 0, h.chin ?? 0.5);
    pos.setXYZ(i, x * h.sx * h.R, y * h.sy * h.R, z * h.sz * h.R);
  }
  return smoothNormals(geo);
}

// ---------- olhos, sobrancelhas, boca, bochechas ----------

export type EyeParts = { group: THREE.Group; lid: THREE.Object3D; lowLid: THREE.Object3D; iris: THREE.Object3D; glints: THREE.Object3D };

/**
 * Olho embutido: esclera, íris com anel, pupila, dois reflexos, pálpebra (casca que gira) e linha de cílios.
 * `toon` = olho de bichinho (quase todo escuro e brilhante, estilo Animal Crossing).
 */
export function buildEye(size: number, iris: string, lidColor: string, lashColor: string, toon = false, lashes = 1): EyeParts {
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

export type FaceOpts = {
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
  /** (D8) Folga extra (× R) só da boca (bicho de focinho: a boca fica na frente do focinho). */
  mouthLift?: number;
  /** (D8) Sem boca desenhada (aves: quem abre é o bico). */
  hideMouth?: boolean;
  /** (D8) Escala da boca (focinho pequeno pede boca menor). */
  mouthScale?: number;
  /** (D8) Bochechas: deslocamento em φ (rad) e se aparecem. */
  cheekPhi?: number;
  noCheeks?: boolean;
};

export const LID_OPEN = -1.12;
export const LID_CLOSED = 0.22;
export const LOW_OPEN = 1.3;
export const LOW_HAPPY = 0.42;
export const LOW_CLOSED = 0.2;

export function buildFace(group: THREE.Object3D, o: FaceOpts) {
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
    brow.userData.quat = brow.quaternion.clone();
    brow.userData.R = h.R;
    brow.userData.inward = onHead(h, side * (spread - 0.3), bPhi).p.sub(brow.position).normalize();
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
  place(mouthAnchor, h, 0, mouthPhi, h.R * (0.025 + (o.surfaceLift ?? 0) + (o.mouthLift ?? 0)));
  // (D7) Largura da boca: escala o conjunto (linha, boca aberta e "O") de uma vez.
  mouthAnchor.scale.set((0.8 + 0.4 * (morphs.bocaLargura ?? 0.5)) * (o.mouthScale ?? 1), o.mouthScale ?? 1, o.mouthScale ?? 1);
  if (o.hideMouth) mouthAnchor.visible = false;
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
  teeth.name = "teeth";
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
    place(cheek, h, side * (spread + 0.22), eyePhi - 0.2 + (o.cheekPhi ?? 0), h.R * (0.055 + (o.surfaceLift ?? 0)));
    if (o.noCheeks) cheek.visible = false;
    cheek.scale.set(1.3, 0.85, 1);
    cheek.renderOrder = 2;
    group.add(cheek);
    cheeks.push(cheek);
  }
  addFaceMarks(group, h, o, spread, eyePhi, mouthPhi);
  return { eyes, brows, smile, mouth, mouthO, cheeks, lids, irises, eyeSize, spread, eyePhi, mouthPhi };
}

/** (D7) Sardas, pinta e marcas de expressão (linhas finas na testa e do nariz à boca), coladas na superfície. */
export function addFaceMarks(group: THREE.Object3D, h: Head, o: FaceOpts, spread: number, eyePhi: number, mouthPhi: number) {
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
export function faceShape(h: Head, formato: string | undefined): Head {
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

export type ShellOpts = {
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
  /** (D8) Ondas no caimento (× R): cabelo ondulado. */
  wave?: number;
};

/** Casca de cabelo paramétrica sobre a cabeça (sem costura), com mechas, franja e caimento. */
export function hairShell(h: Head, o: ShellOpts): THREE.BufferGeometry {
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
        if (o.wave) p.addScaledVector(n, o.wave * h.R * Math.sin(below * 7 + az * 2.5) * smooth(0, 0.3, below));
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
export function lock(h: Head, theta: number, phi: number, path: Array<[number, number, number]>, r: number, flat = 0.6, bias = 0.3) {
  const { p } = onHead(h, theta, phi, h.R * 0.02);
  const pts = [p, ...path.map(([x, y, z]) => new THREE.Vector3(x * h.R, y * h.R, z * h.R))];
  const ref = onHead(h, theta, phi).n;
  return sweep(pts, taper(r * h.R, bias, 0.12), { ref, flat, seg: 28, radial: 14 });
}

/** Fios: listras finas ao longo de v (raiz → ponta) com brilho variado; serve de cor e de relevo. */
export function strandTexture(): THREE.Texture | null {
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

export function hairMaterial(color: string): THREE.MeshPhysicalMaterial {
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
export function curlyMaterial(color: string, fine = 1): THREE.MeshPhysicalMaterial {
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
    tex.repeat.set(3 * fine, 2 * fine);
    m.bumpMap = tex;
    m.bumpScale = 2;
  }
  return m;
}

/**
 * Superfície do black power em (u = volta, v = do alto até a linha do cabelo): raio do elipsoide do volume,
 * com textura de cachinhos (ruído) e a borda descendo até a pele na linha do cabelo (sem degrau).
 */
export function afroSurface(h: Head) {
  const R = h.R;
  const C = new THREE.Vector3(0, R * h.sy * 0.38, -R * 0.1);
  const A = R * h.sx * 1.36;
  const B = R * h.sy * 1.3;
  const D = R * h.sz * 1.36;
  return (u: number, v: number, lift: number) => {
    const az = u * Math.PI * 2;
    const c = Math.cos(az);
    const limit = c >= 0 ? lerp(0.47, 0.3, c ** 1.5) : lerp(0.47, 0.66, (-c) ** 1.2);
    const th = v * limit * Math.PI;
    const { p, n } = onHead(h, az, Math.PI / 2 - th);
    const d = p.clone().sub(C);
    const t = 1 / Math.sqrt((d.x / A) ** 2 + (d.y / B) ** 2 + (d.z / D) ** 2);
    const q = C.clone().addScaledVector(d, t);
    const out = Math.max(q.distanceTo(C), p.distanceTo(C) + R * 0.04);
    const shell = C.clone().addScaledVector(d.normalize(), out);
    // Cachinhos: ruído fino no volume (some na borda).
    const k = 1 - smooth(0.7, 1, v);
    shell.addScaledVector(n, R * 0.025 * (vnoise(shell.x * 60 / R, shell.y * 60 / R, shell.z * 60 / R) - 0.5) * k);
    const edge = p.clone().addScaledVector(n, R * 0.03);
    const res = edge.lerp(shell, Math.sqrt(smooth(0.0, 0.6, 1 - v)));
    return res.addScaledVector(n, lift);
  };
}

export function addHair(head: THREE.Object3D, h: Head, style: string, hairM: THREE.Material, colors: Record<string, string>) {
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
    case "crespo": {
      // Crespo curtinho (TWA): casca fofa + molinhas pequenas bem juntas.
      const cm = curlyMaterial(colors.cabelo);
      add(hairShell(h, { front: 0.28, side: 0.47, back: 0.63, thick: 0.11, edge: 0.3, bumps: 0.035, edgeThick: 0.03 }), cm);
      const ball = sphere(R * 0.065, 14, 10);
      for (let i = 0; i < 190; i++) {
        const y = 1 - (i / 189) * 1.2;
        const az = (i * 2.39996) % (Math.PI * 2);
        const cz = Math.cos(az);
        const limit = (cz >= 0 ? lerp(0.46, 0.27, cz ** 1.5) : lerp(0.46, 0.62, (-cz) ** 1.2)) * Math.PI;
        const th = Math.acos(clamp(y, -1, 1));
        if (th > limit * 0.97) continue;
        const { p } = onHead(h, az, Math.PI / 2 - th, R * 0.1);
        const curl = mesh(ball, cm, p.toArray() as [number, number, number]);
        curl.scale.setScalar(0.8 + hash(i + 3) * 0.5);
        curl.castShadow = false;
        head.add(curl);
      }
      break;
    }
    case "black":
    case "blackFaixa": {
      // Black power: volume redondo (elipsoide achatado maior que a cabeça, um tico para trás), contorno suave
      // e cachinho fino; perto da linha do cabelo afina até a pele. A faixa contorna por cima da testa.
      const afro = afroSurface(h);
      add(gridGeometry(128, 56, (u, v) => afro(u, v, 0), { wrap: true, flip: true }), curlyMaterial(colors.cabelo, 3));
      if (style === "blackFaixa") {
        const band = mat(colors.avental ?? colors.detalhe, "cloth", { side: THREE.DoubleSide });
        add(gridGeometry(128, 6, (u, v) => afro(u, lerp(0.66, 0.8, v), R * (0.012 + 0.01 * Math.sin(v * Math.PI))), { wrap: true, flip: true }), band);
      }
      break;
    }
    case "franja":
    case "longoFranja":
    case "ondulado": {
      const long = style !== "franja";
      const g = add(
        hairShell(h, {
          front: style === "ondulado" ? 0.25 : 0.4,
          side: long ? 0.7 : 0.72,
          back: long ? 1.05 : 0.76,
          thick: 0.1,
          edge: 0.1,
          edgeThick: 0.05,
          drop: true,
          flare: long ? 0.12 : 0.06,
          ridges: style === "ondulado" ? 24 : 34,
          ridgeDepth: 0.03,
          scallop: style === "ondulado" ? 0.035 : 0.025,
          scallopN: style === "ondulado" ? 9 : 16,
          part: style === "ondulado" ? 0.3 : 0,
          wave: style === "ondulado" ? 0.07 : 0,
          bumps: style === "ondulado" ? 0.015 : 0,
        }),
      );
      (g.material as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
      break;
    }
    case "pixie": {
      add(hairShell(h, { front: 0.3, side: 0.44, back: 0.58, thick: 0.08, edge: 0.28, ridges: 34, ridgeDepth: 0.02, scallop: 0.05, scallopN: 11, part: 0.6 }));
      for (let k = 0; k < 5; k++) {
        const th = -0.7 + k * 0.28;
        add(
          lock(h, th, 0.7, [
            [Math.sin(th + 0.45) * 0.92, 0.62 - k * 0.03, Math.cos(th + 0.1) * 0.9],
            [Math.sin(th + 0.75) * 0.98, 0.42 - k * 0.02, Math.cos(th + 0.35) * 0.92],
          ], 0.1, 0.45),
        );
      }
      break;
    }
    case "degrade":
    case "undercut":
    case "moicano": {
      // Laterais raspadas (degradê) e o volume só em cima.
      const buzz = mat(mix(colors.cabelo, colors.pele, 0.3), "fur", { roughness: 0.95, sheen: 0.4 });
      add(hairShell(h, { front: 0.26, side: 0.46, back: 0.6, thick: 0.018, edgeThick: 0.004, edge: 0.3 }), buzz);
      if (style === "degrade")
        add(hairShell(h, { front: 0.26, side: 0.3, back: 0.38, thick: 0.09, edge: 0.35, edgeThick: 0.02, ridges: 30, ridgeDepth: 0.015, scallop: 0.02, scallopN: 9 }));
      if (style === "undercut") {
        add(hairShell(h, { front: 0.24, side: 0.29, back: 0.4, thick: 0.12, edge: 0.3, edgeThick: 0.03, ridges: 26, ridgeDepth: 0.025, puffFront: 0.3, part: 0.7 }));
        for (let k = 0; k < 3; k++) {
          const th = -0.35 + k * 0.3;
          add(
            lock(h, th, 0.85, [
              [Math.sin(th - 0.4) * 0.6, 1.12, Math.cos(th) * 0.55],
              [Math.sin(th - 0.9) * 0.9, 0.95, Math.cos(th) * 0.2],
            ], 0.11, 0.5),
          );
        }
      }
      if (style === "moicano") {
        // Crista de pontas no meio, da testa até a nuca (elevação de 0,9 a ~2,5 rad passando pelo alto).
        for (let k = 0; k < 9; k++) {
          const a = lerp(0.95, Math.PI - 0.7, k / 8);
          const az = a <= Math.PI / 2 ? 0 : Math.PI;
          const elev = a <= Math.PI / 2 ? a : Math.PI - a;
          const { p, n } = onHead(h, az, elev, R * 0.02);
          const tall = R * (0.34 - Math.abs(k - 3) * 0.03);
          const spike = mesh(new THREE.ConeGeometry(R * 0.16, tall * 1.25, 16), hairM);
          spike.position.copy(p.addScaledVector(n, tall * 0.4));
          spike.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), n.clone().add(new THREE.Vector3(0, 0, -0.35)).normalize());
          spike.scale.set(0.8, 1, 1);
          head.add(spike);
        }
      }
      break;
    }
    case "raboAlto": {
      add(hairShell(h, { front: 0.26, side: 0.47, back: 0.6, thick: 0.07, edge: 0.25, ridges: 26, ridgeDepth: 0.025 }));
      const base = new THREE.Vector3(0, R * h.sy * 0.82, -R * h.sz * 0.62);
      const tie = mesh(new THREE.TorusGeometry(R * 0.1, R * 0.045, 14, 32), mat(colors.detalhe, "glossy"), base.toArray() as [number, number, number]);
      tie.rotation.x = 0.35;
      head.add(tie);
      add(
        sweep(
          [
            base.clone().add(new THREE.Vector3(0, -R * 0.02, R * 0.1)),
            base.clone().add(new THREE.Vector3(0, R * 0.12, -R * 0.12)),
            base.clone().add(new THREE.Vector3(0, -R * 0.2, -R * 0.42)),
            base.clone().add(new THREE.Vector3(R * 0.03, -R * 0.75, -R * 0.4)),
            base.clone().add(new THREE.Vector3(-R * 0.02, -R * 1.15, -R * 0.26)),
          ],
          (t) => R * (0.15 + 0.06 * Math.sin(t * Math.PI * 1.1)) * (1 - smooth(0.6, 1, t) * 0.85),
          { ref: new THREE.Vector3(1, 0, 0), flat: 0.85, seg: 40 },
        ),
      );
      break;
    }
    case "coqueSamurai": {
      add(hairShell(h, { front: 0.25, side: 0.46, back: 0.62, thick: 0.06, edge: 0.25, ridges: 40, ridgeDepth: 0.02 }));
      const c0 = new THREE.Vector3(0, R * h.sy * 1.0, -R * 0.3);
      head.add(mesh(sphere(R * 0.17, 32, 24), hairM, c0.toArray() as [number, number, number], [1, 0.85, 1.15]));
      const tie = mesh(new THREE.TorusGeometry(R * 0.1, R * 0.035, 12, 28), mat(colors.detalhe, "glossy"), [0, c0.y - R * 0.1, c0.z + R * 0.04]);
      tie.rotation.x = Math.PI / 2 + 0.5;
      head.add(tie);
      break;
    }
    case "trancas":
    case "dreads":
    case "duasTrancas": {
      const dread = style === "dreads";
      const strandM = dread ? curlyMaterial(colors.cabelo) : hairM;
      add(
        hairShell(h, {
          front: 0.27,
          side: 0.5,
          back: 0.66,
          thick: dread ? 0.1 : 0.06,
          edge: 0.25,
          ridges: style === "duasTrancas" ? 2 : 36,
          ridgeDepth: dread ? 0.04 : 0.025,
          bumps: dread ? 0.03 : 0,
          edgeThick: 0.02,
        }),
        strandM,
      );
      const strand = (az: number, elev: number, len: number, r: number, swing: number, forward = 0) => {
        const { p, n } = onHead(h, az, elev, R * 0.04);
        const out = new THREE.Vector3(Math.sin(az), 0, Math.cos(az));
        const pts = [
          p,
          p.clone().addScaledVector(n, R * 0.1).add(new THREE.Vector3(0, -R * 0.12, 0)),
          p.clone().addScaledVector(out, R * 0.16).add(new THREE.Vector3(0, -len * 0.5, R * forward * 0.5)),
          p.clone().addScaledVector(out, R * (0.14 + swing)).add(new THREE.Vector3(0, -len, R * forward)),
        ];
        const radius = dread
          ? (t: number) => r * (0.92 + 0.1 * Math.sin(t * 23)) * (1 - 0.2 * t)
          : (t: number) => r * (0.78 + 0.26 * Math.abs(Math.sin(t * 26))) * (1 - 0.35 * smooth(0.8, 1, t));
        return mesh(sweep(pts, radius, { seg: 64, radial: 10 }), strandM);
      };
      if (style === "duasTrancas") {
        for (const s of [1, -1]) {
          head.add(strand(s * 1.95, -0.05, R * 1.45, R * 0.11, 0.06, 0.5));
          const tip = mesh(new THREE.TorusGeometry(R * 0.07, R * 0.03, 10, 24), mat(colors.detalhe, "glossy"));
          const { p } = onHead(h, s * 1.95, -0.05, R * 0.04);
          tip.position.copy(p.add(new THREE.Vector3(Math.sin(s * 1.95) * R * 0.2, -R * 1.3, R * 0.45)));
          tip.rotation.x = Math.PI / 2;
          head.add(tip);
        }
      } else {
        // Tranças/dreads soltas da nuca e das laterais de trás (atrás das orelhas, nunca no rosto).
        const n = dread ? 9 : 12;
        for (const row of dread ? [0.2] : [0.25, -0.05])
          for (let k = 0; k < n; k++) {
            const az = Math.PI + (k / (n - 1) - 0.5) * 2 * (Math.PI - 1.8);
            const len = R * (dread ? 1.15 : 1.5) * (0.9 + 0.15 * hash(k * 7 + row * 13));
            head.add(strand(az + row * 0.08, row, len, R * (dread ? 0.085 : 0.05), 0.04 * hash(k + 1)));
          }
      }
      break;
    }
    default:
      break;
  }
}

/** Casca da barba: maxilar e queixo, com a boca livre. Cada coluna vai de baixo até o seu topo (sem degraus). */
export function beardShell(h: Head, thick: number, full: boolean, mouthPhi: number) {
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

export function addGlasses(head: THREE.Object3D, h: Head, kind: string, eyeSize: number, spread: number, eyePhi: number) {
  if (kind === "nenhum") return;
  const frame = mat(kind === "sol" || kind === "gatinho" || kind === "grandao" ? "#1a1a1a" : "#3a2a22", "glossy");
  const lensMat =
    kind === "sol"
      ? mat("#141414", "glossy", { transparent: true, opacity: 0.85 })
      : mat("#dfefff", "glossy", { transparent: true, opacity: 0.1, depthWrite: false });
  const r = eyeSize * (kind === "quadrado" ? 1.25 : kind === "gatinho" ? 1.3 : kind === "grandao" ? 1.72 : 1.4);
  const tube = h.R * (kind === "grandao" ? 0.026 : 0.016);
  for (const side of [1, -1]) {
    const rim = new THREE.Group();
    place(rim, h, side * spread, eyePhi, r * 0.5);
    const ring =
      kind === "gatinho"
        ? mesh(
            sweep(
              Array.from({ length: 33 }, (_, k) => {
                const a = (k / 32) * Math.PI * 2;
                const cx = Math.cos(a);
                const cy = Math.sin(a);
                const sq = (q: number) => Math.sign(q) * Math.abs(q) ** 0.6;
                // Canto de fora puxado para cima: o "gatinho".
                const lift = Math.max(0, cx * side) * Math.max(0, cy) * 0.55;
                return new THREE.Vector3(sq(cx) * r * 1.12, (sq(cy) * 0.78 + lift) * r, 0);
              }),
              () => tube * 1.2,
              { radial: 8, seg: 64 },
            ),
            frame,
          )
        : kind === "quadrado"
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
        : mesh(new THREE.TorusGeometry(r, tube, 10, 48), frame);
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

export function addHat(head: THREE.Object3D, h: Head, kind: string, color: string, logo?: THREE.Texture | null) {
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
  if (kind === "boneTras") {
    // Boné virado: copa rente na testa (sem cobrir as sobrancelhas) e a aba na nuca.
    const cap = mat(color, "cloth");
    head.add(mesh(hairShell(h, { front: 0.3, side: 0.42, back: 0.4, thick: 0.17, edge: 0.1, edgeThick: 0.13, ridges: 6, ridgeDepth: 0.02 }), cap));
    const visor = mesh(new THREE.CylinderGeometry(R * 0.62, R * 0.62, R * 0.05, 48, 1, false, Math.PI / 2, Math.PI), cap);
    visor.position.set(0, R * 0.3, -R * h.sz * 0.88);
    visor.rotation.x = 0.35;
    visor.scale.set(0.9 * h.sx, 1, 0.7);
    head.add(visor);
    head.add(mesh(sphere(R * 0.07), cap, [0, R * h.sy * 1.17, 0]));
    // Ajuste traseiro (a abertura com a fivela) acima da testa.
    const strap = mesh(new THREE.TorusGeometry(R * 0.2, R * 0.03, 8, 24, Math.PI), mat(shade(color, 0.7).getStyle(), "plain"), [0, R * h.sy * 0.62, R * h.sz * 0.78]);
    strap.rotation.x = -0.6;
    head.add(strap);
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
export function addFlower(head: THREE.Object3D, h: Head, colors: Record<string, string>) {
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
export function addPencil(ear: THREE.Object3D, R: number, side: number) {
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
export type Body = {
  pts: THREE.Vector2[];
  zs: number;
  belly: number;
  bellyY: number;
  bellySpread: number;
  at: (phi: number, y: number, lift?: number, rOverride?: number) => THREE.Vector3;
  r: (y: number) => number;
};

export function makeBody(pts: THREE.Vector2[], zs: number, belly: number, bellyY: number, bellySpread: number): Body {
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

export function bodyGeometry(b: Body): THREE.BufferGeometry {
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
export function bodyPatch(b: Body, phiC: number, yC: number, halfArc: number, halfH: number, lift: number) {
  const rC = b.r(yC) || 0.1;
  return gridGeometry(24, 16, (u, v) => {
    const y = yC + (v * 2 - 1) * halfH;
    const rr = b.r(y) || rC;
    const phi = phiC + ((u * 2 - 1) * halfArc) / rr;
    return b.at(phi, y, lift);
  });
}

export type ApronOpts = {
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
export function apronSurface(b: Body, o: ApronOpts) {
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

export function apronTexture(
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
export function badgeTexture(text: string | undefined, ink: string, aspect: number, bg?: string): THREE.Texture | null {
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

export function decalMaterial(map: THREE.Texture) {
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
