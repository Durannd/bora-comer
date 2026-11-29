/**
 * Loader PURO do personagem: CharacterConfig → cena three.js. Sem React, sem relógio, sem Math.random:
 * a mesma entrada dá a mesma cena, e a pose é função só de `t` (segundos). É isso que permite usar o MESMO
 * personagem no criador (R3F) e dentro do Remotion (@remotion/three), onde os frames saem fora de ordem.
 *
 * API
 * - `isProcedural(config)`: true para "boneco" e "mascote" (montados na hora, síncronos).
 * - `buildCharacter(config)`: CharacterModel síncrono (boneco/mascote). Para VRM/GLB use `loadCharacterModel`.
 * - `loadCharacterModel(config, modelUrl?)`: Promise<CharacterModel> para qualquer estilo
 *   (VRM do catálogo em /characters/*.vrm, GLB próprio do Avaturn via `modelUrl`). No Remotion, envolva em delayRender.
 * - `applyPose(model, { t, weights, mouthOpen, dt })`: respiração, piscar, expressões e boca. Pura em `t`
 *   (exceto `dt`, usado só pelas molas de cabelo do VRM; passe 1/fps no Remotion).
 * - `expressionWeights(expr)`: pesos-alvo {feliz, surpreso, piscadinha} de uma expressão do contrato.
 * - `talkCurve(t)`: abertura de boca "falando" (0..1) para fala sem áudio (legenda) e a "fala teste".
 * - `disposeCharacter(model)`: libera geometrias/materiais/texturas.
 * Medidas: pés em y=0, altura ≈ `model.height` (≈1.2 no boneco), rosto em `model.headY`.
 */
import * as THREE from "three";
import type { GLTF } from "three/examples/jsm/loaders/GLTFLoader.js";
import { baseModelOf, normalizeConfig, type Expression } from "@/convex/lib/characterCatalog";
import type { CharacterConfig } from "@/convex/lib/contracts/character";

export type ExpressionWeights = { feliz: number; surpreso: number; piscadinha: number };
export type Pose = { t: number; weights?: ExpressionWeights; mouthOpen?: number; dt?: number };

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
};

type VrmLike = {
  scene: THREE.Object3D;
  update: (dt: number) => void;
  expressionManager?: { setValue: (name: string, v: number) => void; getExpression: (name: string) => unknown };
  humanoid?: { getNormalizedBoneNode: (name: string) => THREE.Object3D | null };
};

export type CharacterModel = {
  group: THREE.Group;
  kind: "boneco" | "mascote" | "vrm" | "proprio";
  height: number;
  headY: number;
  handles?: Handles;
  vrm?: VrmLike;
  morphMeshes?: THREE.Mesh[];
  bones?: { head?: THREE.Object3D; spine?: THREE.Object3D; armL?: THREE.Object3D; armR?: THREE.Object3D };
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

function shade(hex: string, k: number): THREE.Color {
  const c = new THREE.Color(hex);
  return k >= 1 ? c.lerp(new THREE.Color("#ffffff"), k - 1) : c.multiplyScalar(k);
}

type MatKind = "skin" | "cloth" | "hair" | "glossy" | "eye" | "plain" | "metal";
function mat(color: THREE.ColorRepresentation, kind: MatKind, extra: Partial<THREE.MeshPhysicalMaterialParameters> = {}) {
  const base: Record<MatKind, Partial<THREE.MeshPhysicalMaterialParameters>> = {
    // Vinil de boneco colecionável: pele levemente acetinada, com brilho suave.
    skin: {
      roughness: 0.52,
      clearcoat: 0.25,
      clearcoatRoughness: 0.5,
      sheen: 0.4,
      sheenRoughness: 0.6,
      sheenColor: new THREE.Color("#ffd7c2"),
    },
    cloth: { roughness: 0.86, sheen: 0.7, sheenRoughness: 0.75, sheenColor: new THREE.Color("#ffffff") },
    hair: { roughness: 0.42, sheen: 0.8, sheenRoughness: 0.35, sheenColor: new THREE.Color("#ffffff"), clearcoat: 0.15 },
    glossy: { roughness: 0.25, clearcoat: 0.8, clearcoatRoughness: 0.15 },
    eye: { roughness: 0.08, clearcoat: 1, clearcoatRoughness: 0.03 },
    plain: { roughness: 0.6 },
    metal: { roughness: 0.3, metalness: 0.85 },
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

const sphere = (r: number, w = 40, h = 28) => new THREE.SphereGeometry(r, w, h);
const capsule = (r: number, len: number) => new THREE.CapsuleGeometry(r, len, 10, 24);

/** Perfil suave para LatheGeometry a partir de pontos de controle (r, y). */
function profile(points: Array<[number, number]>, n = 40): THREE.Vector2[] {
  const curve = new THREE.SplineCurve(points.map(([r, y]) => new THREE.Vector2(r, y)));
  return curve.getPoints(n).map((p) => new THREE.Vector2(Math.max(0.0005, p.x), p.y));
}

/** Barriga: empurra a frente (z>0) do torno perto da altura `cy`. */
function bulge(geo: THREE.BufferGeometry, amount: number, cy: number, spread: number) {
  if (amount <= 0.0001) return geo;
  const pos = geo.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const r = Math.hypot(x, z) || 1;
    const front = Math.max(0, z / r);
    const g = Math.exp(-(((y - cy) / spread) ** 2));
    pos.setZ(i, z + amount * front * front * g);
  }
  geo.computeVertexNormals();
  return geo;
}

// ---------- cabeça elipsoide e "cascas" (cabelo, barba, gorro) ----------

type Head = { R: number; sx: number; sy: number; sz: number };

/** Ponto na superfície da cabeça: θ = ângulo horizontal (0 = frente, + = esquerda do boneco), φ = vertical. */
function onHead(h: Head, theta: number, phi: number, lift = 0): { p: THREE.Vector3; n: THREE.Vector3 } {
  const p = new THREE.Vector3(
    h.R * h.sx * Math.sin(theta) * Math.cos(phi),
    h.R * h.sy * Math.sin(phi),
    h.R * h.sz * Math.cos(theta) * Math.cos(phi),
  );
  const n = new THREE.Vector3(p.x / (h.sx * h.sx), p.y / (h.sy * h.sy), p.z / (h.sz * h.sz)).normalize();
  return { p: p.addScaledVector(n, lift), n };
}

/** Coloca um objeto na superfície da cabeça, olhando para fora. */
function place(obj: THREE.Object3D, h: Head, theta: number, phi: number, lift = 0) {
  const { p, n } = onHead(h, theta, phi, lift);
  obj.position.copy(p);
  obj.lookAt(p.clone().add(n));
  return obj;
}

/**
 * Casca sobre a cabeça entre o topo e uma linha (θ da esfera medido do topo) que varia com o azimute:
 * `front` na testa, `side` nas orelhas, `back` na nuca. `thick` = quanto infla; a borda volta à cabeça (`edge`).
 */
function hairShell(h: Head, o: { front: number; side: number; back: number; thick: number; edge?: number; lift?: number; bumps?: number }) {
  const W = 72;
  const H = 30;
  const positions: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  const edge = o.edge ?? 0.3;
  for (let j = 0; j <= H; j++) {
    for (let i = 0; i <= W; i++) {
      const az = (i / W) * Math.PI * 2; // 0 = frente
      const c = Math.cos(az);
      const limit = c >= 0 ? lerp(o.side, o.front, c) : lerp(o.side, o.back, -c);
      const v = j / H;
      const th = v * limit * Math.PI;
      // Infla no meio e volta para a pele na borda (cabelo "abraçando" a cabeça).
      const inflate = 1 + (o.thick - 1) * (1 - smooth(1 - edge, 1, v)) + (o.lift ?? 0.004);
      const bump = o.bumps ? 1 + o.bumps * Math.sin(az * 9 + v * 7) * Math.sin(v * Math.PI) : 1;
      const sinT = Math.sin(th);
      positions.push(
        h.R * h.sx * sinT * Math.sin(az) * inflate * bump,
        h.R * h.sy * Math.cos(th) * inflate * bump,
        h.R * h.sz * sinT * Math.cos(az) * inflate * bump,
      );
      uvs.push(i / W, v);
    }
  }
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const a = j * (W + 1) + i;
      const b = a + W + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/** Casca da barba: maxilar e queixo, com a janela da boca aberta. */
function beardShell(h: Head, thick: number, full: boolean) {
  const W = 48;
  const H = 22;
  const positions: number[] = [];
  const idx: number[] = [];
  const keep: boolean[] = [];
  const th0 = -1.45;
  const th1 = 1.45;
  const ph0 = -1.25;
  const ph1 = full ? -0.08 : -0.18;
  for (let j = 0; j <= H; j++)
    for (let i = 0; i <= W; i++) {
      const th = lerp(th0, th1, i / W);
      const ph = lerp(ph0, ph1, j / H);
      // Costeleta sobe só nas laterais; na frente a barba fica abaixo da boca.
      const top = Math.abs(th) > 0.95 ? ph1 : lerp(-0.42, ph1, smooth(0.25, 0.75, Math.abs(th)));
      keep.push(ph <= top + 0.001);
      const { p } = onHead(h, th, ph);
      const k = thick + 0.05 * smooth(-0.5, -1.2, ph);
      positions.push(p.x * k, p.y * k, p.z * k);
    }
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const a = j * (W + 1) + i;
      const b = a + W + 1;
      if (keep[a] && keep[b] && keep[a + 1] && keep[b + 1]) idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

// ---------- rosto (olhos, sobrancelhas, boca, bochechas) ----------

function buildEye(size: number, iris: string): THREE.Group {
  const g = new THREE.Group();
  const white = mesh(sphere(size, 32, 24), mat("#fbfaf7", "eye"), [0, 0, 0], [0.86, 1.05, 0.42]);
  const irisM = mesh(sphere(size * 0.7, 32, 24), mat(iris, "eye"), [0, -size * 0.04, size * 0.27], [0.9, 1, 0.3]);
  const pupil = mesh(sphere(size * 0.38, 24, 16), mat("#0d0907", "eye"), [0, -size * 0.04, size * 0.36], [0.9, 1, 0.3]);
  const glint = new THREE.MeshBasicMaterial({ color: "#ffffff", toneMapped: false });
  const hi1 = mesh(sphere(size * 0.17, 16, 12), glint, [size * 0.24, size * 0.27, size * 0.5], [1, 1, 0.4]);
  const hi2 = mesh(sphere(size * 0.08, 12, 8), glint, [-size * 0.2, -size * 0.26, size * 0.48], [1, 1, 0.4]);
  for (const m of [hi1, hi2]) m.castShadow = false;
  g.add(white, irisM, pupil, hi1, hi2);
  return g;
}

type FaceOpts = {
  h: Head;
  morphs: Record<string, number>;
  colors: Record<string, string>;
  mouthPhi?: number;
  noseColor?: string;
  eyeScale?: number;
  browColor: string;
  cheekColor?: string;
  skipNose?: boolean;
};

function buildFace(group: THREE.Object3D, o: FaceOpts) {
  const { h, morphs } = o;
  const eyes: THREE.Object3D[] = [];
  const brows: THREE.Object3D[] = [];
  const eyeSize = h.R * (0.15 + 0.11 * morphs.olhosTamanho) * (o.eyeScale ?? 1);
  const spread = 0.3 + (morphs.olhosDistancia - 0.5) * 0.18;
  const browMat = mat(o.browColor, "hair");
  const browR = h.R * (0.016 + 0.026 * morphs.sobrancelhas);
  for (const side of [1, -1]) {
    const pivot = new THREE.Group();
    place(pivot, h, side * spread, -0.04, -eyeSize * 0.18);
    const eye = buildEye(eyeSize, o.colors.olhos);
    pivot.add(eye);
    group.add(pivot);
    eyes.push(eye);

    const brow = new THREE.Group();
    place(brow, h, side * (spread + 0.02), -0.04 + eyeSize / h.R + 0.16, 0.002);
    const bar = mesh(capsule(browR, eyeSize * 1.1), browMat);
    bar.rotation.z = Math.PI / 2 + side * 0.12;
    bar.scale.z = 0.6;
    brow.add(bar);
    brow.userData.base = brow.position.clone();
    brow.userData.up = onHead(h, side * spread, 0.3).n.clone();
    brow.userData.side = side;
    group.add(brow);
    brows.push(brow);
  }

  if (!o.skipNose) {
    const noseR = h.R * (0.065 + 0.075 * morphs.nariz);
    const nose = mesh(sphere(noseR, 24, 16), mat(o.noseColor ?? shade(o.colors.pele, 0.94).getStyle(), "skin"));
    place(nose, h, 0, -0.17, -noseR * 0.35);
    nose.scale.set(1.05, 0.85, 0.95);
    group.add(nose);
  }

  // Boca: arco (sorriso fechado) + interior que abre com a fala.
  const mouthPhi = o.mouthPhi ?? -0.34;
  const mouthAnchor = new THREE.Group();
  place(mouthAnchor, h, 0, mouthPhi, 0.001);
  group.add(mouthAnchor);
  const smileR = h.R * 0.15;
  const smile = mesh(new THREE.TorusGeometry(smileR, h.R * 0.017, 10, 32, Math.PI * 0.55), mat("#5b2a22", "glossy"));
  smile.rotation.z = -Math.PI / 2 - (Math.PI * 0.55) / 2;
  smile.position.y = smileR * 0.85;
  smile.castShadow = false;
  mouthAnchor.add(smile);
  const mouth = new THREE.Group();
  const inner = mesh(sphere(h.R * 0.12, 32, 16), mat("#3d1414", "glossy"));
  inner.scale.set(1, 1, 0.35);
  const tongue = mesh(sphere(h.R * 0.075, 20, 12), mat("#e0626b", "glossy"), [0, -h.R * 0.06, h.R * 0.012], [1.1, 0.55, 0.4]);
  const teeth = mesh(new THREE.BoxGeometry(h.R * 0.15, h.R * 0.035, h.R * 0.02), mat("#ffffff", "glossy"), [0, h.R * 0.085, h.R * 0.018]);
  mouth.add(inner, tongue, teeth);
  mouth.scale.set(1, 0.01, 1);
  mouth.visible = false;
  mouthAnchor.add(mouth);

  const cheeks: THREE.Mesh[] = [];
  const cheekMat = new THREE.MeshBasicMaterial({ color: o.cheekColor ?? "#ff7b88", transparent: true, opacity: 0, depthWrite: false });
  for (const side of [1, -1]) {
    const cheek = new THREE.Mesh(new THREE.CircleGeometry(h.R * 0.11, 32), cheekMat);
    place(cheek, h, side * 0.56, -0.2, 0.004);
    cheek.scale.set(1.35, 0.85, 1);
    group.add(cheek);
    cheeks.push(cheek);
  }
  return { eyes, brows, smile, mouth, cheeks };
}

// ---------- acessórios de cabeça (servem ao boneco e aos mascotes) ----------

function addGlasses(head: THREE.Object3D, h: Head, kind: string, eyeSize: number, spread: number) {
  if (kind === "nenhum") return;
  const frame = mat(kind === "sol" ? "#1a1a1a" : "#3a2a22", "glossy");
  const lensMat =
    kind === "sol"
      ? mat("#141414", "glossy", { transparent: true, opacity: 0.82 })
      : mat("#dfefff", "glossy", { transparent: true, opacity: 0.12, depthWrite: false });
  const r = eyeSize * (kind === "quadrado" ? 1.05 : 1.32);
  for (const side of [1, -1]) {
    const rim = new THREE.Group();
    place(rim, h, side * spread, -0.04, r * 0.55);
    const ring = mesh(new THREE.TorusGeometry(r, h.R * 0.014, 10, kind === "quadrado" ? 4 : 40), frame);
    if (kind === "quadrado") ring.rotation.z = Math.PI / 4;
    if (kind === "quadrado") ring.scale.set(1.15, 0.95, 1);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(r * (kind === "quadrado" ? 0.95 : 1), kind === "quadrado" ? 4 : 40), lensMat);
    if (kind === "quadrado") lens.rotation.z = Math.PI / 4;
    rim.add(ring, lens);
    head.add(rim);
    // Haste até a orelha.
    const a = onHead(h, side * (spread + 0.32), -0.02, r * 0.4).p;
    const b = onHead(h, side * 1.45, 0.0, h.R * 0.02).p;
    const len = a.distanceTo(b);
    const temple = mesh(new THREE.CylinderGeometry(h.R * 0.011, h.R * 0.011, len, 8), frame);
    temple.position.copy(a.clone().add(b).multiplyScalar(0.5));
    temple.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
    head.add(temple);
  }
  const bridge = mesh(new THREE.CylinderGeometry(h.R * 0.012, h.R * 0.012, Math.max(0.01, h.R * (spread * 2) - r * 1.6), 8), frame);
  place(bridge, h, 0, 0.0, r * 0.62);
  bridge.rotateY(Math.PI / 2);
  bridge.rotateX(Math.PI / 2);
  head.add(bridge);
}

function addHat(head: THREE.Object3D, h: Head, kind: string, color: string, logo?: THREE.Texture | null) {
  if (kind === "nenhum") return;
  const R = h.R;
  const w = R * h.sx;
  if (kind === "chef") {
    const white = mat(color, "cloth");
    const band = mesh(new THREE.CylinderGeometry(w * 0.86, w * 0.84, R * 0.42, 48, 1, true), white, [0, R * 0.66, -R * 0.02]);
    (band.material as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
    head.add(band);
    for (const [x, y, z, s] of [
      [0, 1.18, 0, 0.62],
      [0.42, 1.06, 0.06, 0.45],
      [-0.42, 1.06, 0.06, 0.45],
      [0, 1.08, -0.38, 0.48],
      [0, 1.05, 0.38, 0.44],
    ] as const)
      head.add(mesh(sphere(R * s), white, [x * R, y * R, z * R]));
    if (logo) {
      const tag = new THREE.Mesh(
        new THREE.PlaneGeometry(R * 0.6, R * 0.3),
        new THREE.MeshStandardMaterial({ map: logo, transparent: true, roughness: 0.8 }),
      );
      tag.position.set(0, R * 0.66, w * 0.86 + 0.002);
      head.add(tag);
    }
    return;
  }
  if (kind === "bone") {
    const cap = mat(color, "cloth");
    head.add(mesh(hairShell(h, { front: 0.36, side: 0.42, back: 0.48, thick: 1.09, edge: 0.12 }), cap));
    const visor = mesh(new THREE.CylinderGeometry(R * 0.62, R * 0.62, R * 0.06, 40, 1, false, -Math.PI / 2, Math.PI), cap);
    visor.position.set(0, R * 0.48, R * h.sz * 0.72);
    visor.rotation.x = 0.22;
    visor.scale.set(1.05 * h.sx, 1, 0.9);
    head.add(visor);
    head.add(mesh(sphere(R * 0.07), cap, [0, R * h.sy * 1.09, 0]));
    return;
  }
  if (kind === "bandana") {
    const cloth = mat(color, "cloth");
    head.add(mesh(hairShell(h, { front: 0.3, side: 0.45, back: 0.55, thick: 1.07, edge: 0.15 }), cloth));
    const knot = mesh(sphere(R * 0.12), cloth, [0, R * 0.15, -R * h.sz * 1.02], [1.3, 0.8, 0.7]);
    head.add(knot);
    for (const s of [1, -1]) {
      const tail = mesh(capsule(R * 0.05, R * 0.25), cloth, [s * R * 0.08, -R * 0.08, -R * h.sz * 1.03]);
      tail.rotation.z = s * 0.4;
      head.add(tail);
    }
    return;
  }
  if (kind === "touca") {
    const knit = mat(color, "cloth", { roughness: 0.95 });
    head.add(mesh(hairShell(h, { front: 0.33, side: 0.45, back: 0.52, thick: 1.14, edge: 0.08, bumps: 0.012 }), knit));
    const fold = mesh(new THREE.TorusGeometry(R * 1.0, R * 0.09, 12, 48), knit, [0, R * 0.42, -R * 0.05]);
    fold.rotation.x = Math.PI / 2 + 0.22;
    fold.scale.set(h.sx * 1.03, h.sz * 1.03, 1);
    head.add(fold);
    head.add(mesh(sphere(R * 0.18, 20, 14), knit, [0, R * h.sy * 1.2, -R * 0.05]));
    return;
  }
  if (kind === "palha") {
    const straw = mat(color === "#ffffff" ? "#e8c77a" : color, "cloth", { roughness: 0.9 });
    head.add(mesh(new THREE.CylinderGeometry(w * 0.82, w * 0.98, R * 0.5, 40), straw, [0, R * 0.82, 0]));
    head.add(mesh(new THREE.CylinderGeometry(R * 1.9, R * 1.95, R * 0.035, 56), straw, [0, R * 0.6, 0]));
    const ribbon = mesh(new THREE.TorusGeometry(w * 0.97, R * 0.05, 8, 48), mat("#9f1239", "cloth"), [0, R * 0.66, 0]);
    ribbon.rotation.x = Math.PI / 2;
    head.add(ribbon);
  }
}

function addHeadAccessory(head: THREE.Object3D, h: Head, kind: string, colors: Record<string, string>) {
  if (kind === "flor") {
    const g = new THREE.Group();
    const petal = mat("#f472b6", "cloth");
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const p = mesh(sphere(h.R * 0.07, 16, 12), petal, [Math.cos(a) * h.R * 0.08, Math.sin(a) * h.R * 0.08, 0], [1, 1, 0.45]);
      g.add(p);
    }
    g.add(mesh(sphere(h.R * 0.05, 16, 12), mat(colors.detalhe, "glossy")));
    place(g, h, 0.95, 0.5, h.R * 0.1);
    head.add(g);
  }
  if (kind === "lapis") {
    const g = new THREE.Group();
    g.add(mesh(new THREE.CylinderGeometry(h.R * 0.035, h.R * 0.035, h.R * 0.62, 6), mat("#f2b632", "glossy")));
    g.add(mesh(new THREE.ConeGeometry(h.R * 0.035, h.R * 0.1, 6), mat("#e8c7a0", "plain"), [0, h.R * 0.36, 0]));
    g.add(mesh(new THREE.CylinderGeometry(h.R * 0.036, h.R * 0.036, h.R * 0.06, 6), mat("#f28b9a", "plain"), [0, -h.R * 0.34, 0]));
    const { p } = onHead(h, -1.4, 0.12, h.R * 0.06);
    g.position.copy(p);
    g.rotation.set(0.2, 0, 1.15);
    head.add(g);
  }
}

// ---------- logo bordado ----------

function logoTexture(text: string | undefined, ink: string, bg?: string): THREE.Texture | null {
  if (!text || typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  if (bg) {
    ctx.fillStyle = bg;
    ctx.beginPath();
    ctx.roundRect(24, 40, 464, 176, 80);
    ctx.fill();
  }
  ctx.fillStyle = ink;
  let size = 150;
  ctx.font = `800 ${size}px system-ui, sans-serif`;
  while (ctx.measureText(text).width > 420 && size > 40) {
    size -= 8;
    ctx.font = `800 ${size}px system-ui, sans-serif`;
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 132);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

// ---------- boneco estilizado ----------

function buildBoneco(c: CharacterConfig): CharacterModel {
  const m = c.morphs;
  const col = c.colors;
  const root = new THREE.Group();
  root.name = "personagem";
  const skin = mat(col.pele, "skin");
  const shirt = mat(col.roupa, "cloth");
  const pants = mat(col.calca, "cloth");
  const shoe = mat(col.sapato, "glossy");
  const hairM = mat(col.cabelo, "hair");
  const outfit = c.parts.roupa;
  const logo = logoTexture(c.logoText, col.detalhe);

  const tall = 0.85 + 0.3 * m.altura;
  const legLen = 0.2 * tall;
  const bodyW = 0.17 + 0.075 * m.corpo;
  const shoulderW = bodyW * (0.82 + 0.32 * m.ombros);
  const torsoH = 0.38 * (0.92 + 0.16 * m.altura);
  const hipY = legLen + 0.09;

  // Pernas e sapatos.
  for (const s of [1, -1]) {
    const leg = mesh(capsule(0.06 + 0.015 * m.corpo, legLen), outfit === "jardineira" ? mat(col.avental, "cloth") : pants, [
      s * bodyW * 0.48,
      legLen / 2 + 0.06,
      0,
    ]);
    root.add(leg);
    root.add(mesh(sphere(0.075, 32, 20), shoe, [s * bodyW * 0.5, 0.04, 0.03], [0.95, 0.6, 1.45]));
  }

  // Tronco (torno) com barriga.
  const torso = new THREE.Group();
  torso.position.y = hipY;
  root.add(torso);
  const torsoPts = profile([
    [0.0, -0.04],
    [bodyW * 0.92, -0.02],
    [bodyW * 1.03, torsoH * 0.18],
    [bodyW * (1.0 + 0.06 * m.barriga), torsoH * 0.45],
    [shoulderW * 0.98, torsoH * 0.82],
    [shoulderW * 0.72, torsoH * 0.98],
    [0.07, torsoH * 1.04],
    [0.0, torsoH * 1.05],
  ]);
  const belly = m.barriga * 0.08 * (0.6 + m.corpo);
  const torsoMat = outfit === "jardineira" ? shirt : outfit === "dolma" ? mat(col.roupa, "cloth") : shirt;
  torso.add(mesh(bulge(new THREE.LatheGeometry(torsoPts, 64), belly, torsoH * 0.38, torsoH * 0.28), torsoMat));
  // Quadril na cor da calça.
  torso.add(
    mesh(
      new THREE.LatheGeometry(
        profile([
          [0.0, -0.06],
          [bodyW * 0.95, -0.05],
          [bodyW * 1.05, torsoH * 0.08],
          [bodyW * 1.02, torsoH * 0.16],
        ]),
        64,
      ),
      outfit === "jardineira" ? mat(col.avental, "cloth") : pants,
    ),
  );

  /** Raio do torno na altura y (interpolado), para colar roupas e botões no tronco. */
  const rawZ = (y: number) => {
    if (y <= torsoPts[0].y) return 0;
    for (let i = 1; i < torsoPts.length; i++) {
      const a = torsoPts[i - 1];
      const b = torsoPts[i];
      if (y <= b.y) return lerp(a.x, b.x, (y - a.y) / Math.max(1e-6, b.y - a.y));
    }
    return torsoPts[torsoPts.length - 1].x;
  };
  const frontZ = (y: number) => Math.max(rawZ(y), y < torsoH * 0.25 ? bodyW * (0.98 + Math.min(0.2, Math.max(0, -y)) * 0.5) : 0);

  // Roupas sobre o tronco: seguem o próprio perfil do tronco, um pouco por fora.
  const overlay = (y0: number, y1: number, phi: number, material: THREE.Material, grow = 1.035) => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= 24; i++) {
      const y = lerp(y0, y1, i / 24);
      pts.push(new THREE.Vector2(frontZ(y) * grow + 0.002, y));
    }
    const geo = new THREE.LatheGeometry(pts, 48, -phi, phi * 2);
    bulge(geo, belly * grow, torsoH * 0.38, torsoH * 0.28);
    const o = mesh(geo, material);
    o.receiveShadow = false;
    (o.material as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
    torso.add(o);
    return o;
  };
  const chestY = torsoH * 0.68;
  if (outfit === "avental" || outfit === "jardineira") {
    const apronMat = mat(col.avental, "cloth");
    if (outfit === "avental") {
      overlay(-0.17, torsoH * 0.8, 0.95, apronMat);
      // Alça do pescoço e laço da cintura.
      const strap = mesh(new THREE.TorusGeometry(0.085, 0.012, 8, 32, Math.PI), apronMat, [0, torsoH * 0.95, 0.02]);
      strap.rotation.x = -0.35;
      torso.add(strap);
      const tie = mesh(new THREE.TorusGeometry(bodyW * 1.06, 0.01, 8, 64), apronMat, [0, torsoH * 0.2, 0]);
      tie.rotation.x = Math.PI / 2;
      torso.add(tie);
      torso.add(mesh(sphere(0.03, 16, 12), apronMat, [0, torsoH * 0.2, -bodyW * 1.08], [1.4, 0.8, 0.6]));
      // Bolso.
      torso.add(
        mesh(new THREE.BoxGeometry(bodyW * 0.9, 0.06, 0.01), mat(shade(col.avental, 0.85), "cloth"), [
          0,
          torsoH * 0.04,
          frontZ(torsoH * 0.04) * 1.05 + belly * Math.exp(-(((torsoH * 0.04 - torsoH * 0.38) / (torsoH * 0.28)) ** 2)) + 0.006,
        ]),
      );
    } else {
      overlay(torsoH * 0.1, torsoH * 0.76, 0.62, apronMat);
      for (const s of [1, -1]) {
        const strap = mesh(new THREE.BoxGeometry(0.03, torsoH * 0.5, 0.012), apronMat, [s * shoulderW * 0.42, torsoH * 0.84, 0]);
        strap.scale.z = 1;
        torso.add(strap);
        torso.add(
          mesh(sphere(0.016, 12, 8), mat(col.detalhe, "metal"), [s * shoulderW * 0.42, torsoH * 0.76, frontZ(torsoH * 0.76) * 1.06]),
        );
      }
    }
  }
  if (outfit === "dolma") {
    const btn = mat(col.detalhe, "glossy");
    for (const s of [1, -1])
      for (let k = 0; k < 4; k++) {
        const y = torsoH * (0.25 + k * 0.16);
        torso.add(
          mesh(sphere(0.014, 12, 8), btn, [
            s * bodyW * 0.38,
            y,
            frontZ(y) * 1.01 + belly * Math.exp(-(((y - torsoH * 0.38) / (torsoH * 0.28)) ** 2)),
          ]),
        );
      }
    torso.add(mesh(new THREE.CylinderGeometry(0.075, 0.085, 0.05, 32), mat(col.roupa, "cloth"), [0, torsoH * 1.02, 0]));
  }
  if (outfit === "polo") {
    const collar = mat(shade(col.roupa, 0.9), "cloth");
    for (const s of [1, -1]) {
      const flap = mesh(new THREE.BoxGeometry(0.07, 0.012, 0.05), collar, [s * 0.05, torsoH * 0.99, 0.05]);
      flap.rotation.set(0.5, s * 0.5, s * -0.35);
      torso.add(flap);
    }
    for (let k = 0; k < 2; k++)
      torso.add(mesh(sphere(0.011, 10, 8), mat("#ffffff", "glossy"), [0, torsoH * (0.88 - k * 0.08), frontZ(torsoH * 0.88) * 1.0]));
  }
  if (outfit === "camiseta" || outfit === "avental") {
    const ring = mesh(new THREE.TorusGeometry(0.07, 0.012, 8, 32), mat(shade(col.roupa, 0.88), "cloth"), [0, torsoH * 1.0, 0]);
    ring.rotation.x = Math.PI / 2;
    torso.add(ring);
  }
  if (logo) {
    const y = outfit === "avental" ? torsoH * 0.5 : outfit === "jardineira" ? torsoH * 0.52 : chestY;
    const z =
      frontZ(y) * (outfit === "avental" || outfit === "jardineira" ? 1.04 : 1.0) +
      belly * Math.exp(-(((y - torsoH * 0.38) / (torsoH * 0.28)) ** 2)) +
      0.006;
    const badge = new THREE.Mesh(
      new THREE.PlaneGeometry(0.2, 0.1),
      new THREE.MeshStandardMaterial({ map: logo, transparent: true, roughness: 0.85 }),
    );
    badge.position.set(outfit === "avental" || outfit === "jardineira" ? 0 : -bodyW * 0.42, y, z);
    if (!(outfit === "avental" || outfit === "jardineira")) badge.scale.setScalar(0.65);
    torso.add(badge);
  }

  // Braços (pivô no ombro).
  const arm = (s: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(s * shoulderW * 0.93, torsoH * 0.84, 0);
    const upperLen = 0.1 * tall;
    const lowerLen = 0.09 * tall;
    const r = 0.042 + 0.012 * m.corpo;
    const sleeve = outfit === "jardineira" ? shirt : torsoMat;
    pivot.add(mesh(sphere(r * 1.12, 24, 16), sleeve));
    pivot.add(mesh(capsule(r * 1.05, upperLen), sleeve, [0, -upperLen / 2 - r * 0.3, 0]));
    const longSleeve = outfit === "dolma";
    pivot.add(mesh(capsule(r * 0.92, lowerLen), longSleeve ? sleeve : skin, [0, -upperLen - lowerLen / 2 - r, 0.005]));
    pivot.add(mesh(sphere(r * 1.12, 24, 16), skin, [0, -upperLen - lowerLen - r * 1.7, 0.01], [1, 1.1, 0.85]));
    if (s === -1 && c.parts.acessorio === "colher") {
      const spoon = new THREE.Group();
      const wood = mat("#b07a45", "plain");
      spoon.add(mesh(new THREE.CylinderGeometry(0.008, 0.01, 0.2, 8), wood, [0, 0.06, 0]));
      spoon.add(mesh(sphere(0.03, 16, 12), wood, [0, 0.17, 0], [1, 1.3, 0.35]));
      spoon.position.set(0, -upperLen - lowerLen - r * 1.7, 0.03);
      spoon.rotation.x = 0.5;
      pivot.add(spoon);
    }
    pivot.rotation.z = s * (0.12 + 0.08 * m.corpo);
    torso.add(pivot);
    return pivot;
  };
  const armL = arm(1);
  const armR = arm(-1);

  if (c.parts.acessorio === "gravata") {
    const bow = new THREE.Group();
    const silk = mat(col.detalhe, "glossy");
    bow.add(mesh(sphere(0.022, 16, 12), silk));
    for (const s of [1, -1]) {
      const wing = mesh(new THREE.ConeGeometry(0.035, 0.07, 16), silk, [s * 0.035, 0, 0]);
      wing.rotation.z = s * (Math.PI / 2);
      bow.add(wing);
    }
    bow.position.set(0, torsoH * 0.97, frontZ(torsoH * 0.97) * 0.6 + 0.06);
    torso.add(bow);
  }

  // Pescoço e cabeça.
  torso.add(mesh(new THREE.CylinderGeometry(0.05, 0.058, 0.08, 24), skin, [0, torsoH * 1.06, 0]));
  const R = 0.23 * (0.82 + 0.4 * m.cabeca);
  const h: Head = { R, sx: 1 + (m.rostoLargura - 0.5) * 0.22, sy: 1 - (m.rostoLargura - 0.5) * 0.08, sz: 0.95 };
  const head = new THREE.Group();
  head.position.y = torsoH * 1.08 + R * 0.86;
  torso.add(head);
  head.add(mesh(sphere(R, 64, 48), skin, [0, 0, 0], [h.sx, h.sy, h.sz]));
  // Maxilar/queixo.
  head.add(mesh(sphere(R * 0.62, 48, 32), skin, [0, -R * 0.4, R * 0.1], [h.sx * (0.95 + 0.12 * m.queixo), 0.78 + 0.18 * m.queixo, 0.92]));
  // Orelhas.
  for (const s of [1, -1]) {
    const earR = R * (0.11 + 0.09 * m.orelhas);
    const ear = mesh(sphere(earR, 24, 16), skin);
    place(ear, h, s * (Math.PI / 2 - 0.08), -0.08, -earR * 0.25);
    ear.scale.set(1, 1.25, 0.45);
    ear.rotateY(s * (0.2 + 0.6 * m.orelhas));
    head.add(ear);
  }

  const hair = c.parts.cabelo;
  const face = buildFace(head, { h, morphs: m, colors: col, browColor: hair === "careca" ? shade(col.cabelo, 1).getStyle() : col.cabelo });

  // Cabelo.
  const shell = (o: Parameters<typeof hairShell>[1]) => head.add(mesh(hairShell(h, o), hairM));
  switch (hair) {
    case "raspado":
      shell({ front: 0.3, side: 0.47, back: 0.6, thick: 1.012, edge: 0.06 });
      break;
    case "curto":
      shell({ front: 0.27, side: 0.45, back: 0.6, thick: 1.07, edge: 0.25 });
      for (const [x, s] of [
        [-0.3, 0.22],
        [0, 0.26],
        [0.3, 0.22],
      ] as const) {
        const tuft = mesh(sphere(R * s, 24, 16), hairM);
        place(tuft, h, x, 0.72, -R * s * 0.45);
        tuft.scale.set(1.2, 0.65, 0.8);
        head.add(tuft);
      }
      break;
    case "topete": {
      shell({ front: 0.27, side: 0.45, back: 0.6, thick: 1.06, edge: 0.25 });
      const quiff = mesh(sphere(R * 0.42, 32, 24), hairM, [0, R * 0.78, R * 0.42], [1.25, 0.62, 0.95]);
      quiff.rotation.x = -0.45;
      head.add(quiff);
      break;
    }
    case "cacheado": {
      shell({ front: 0.28, side: 0.47, back: 0.62, thick: 1.08, edge: 0.2 });
      const curl = sphere(R * 0.14, 16, 12);
      for (let i = 0; i < 46; i++) {
        // Distribuição de Fibonacci na calota.
        const y = 1 - (i / 45) * 1.3;
        const rr = Math.sqrt(Math.max(0, 1 - y * y));
        const a = i * 2.39996;
        const az = a % (Math.PI * 2);
        const cz = Math.cos(az);
        const limit = (cz >= 0 ? lerp(0.47, 0.28, cz) : lerp(0.47, 0.62, -cz)) * Math.PI;
        if (Math.acos(clamp(y, -1, 1)) > limit * 0.96) continue;
        head.add(
          mesh(
            curl,
            hairM,
            [Math.sin(az) * rr * R * h.sx * 1.1, y * R * h.sy * 1.1, cz * rr * R * h.sz * 1.1],
            [1, 1, 1].map(() => 0.85 + hash(i) * 0.4) as [number, number, number],
          ),
        );
      }
      break;
    }
    case "black":
      shell({ front: 0.32, side: 0.6, back: 0.7, thick: 1.6, edge: 0.42, bumps: 0.02 });
      break;
    case "chanel":
      shell({ front: 0.26, side: 0.66, back: 0.68, thick: 1.12, edge: 0.18 });
      break;
    case "longo": {
      shell({ front: 0.27, side: 0.56, back: 0.66, thick: 1.08, edge: 0.18 });
      const curtain = mesh(new THREE.CylinderGeometry(R * 1.0, R * 1.08, R * 1.5, 48, 6, true, Math.PI * 0.42, Math.PI * 1.16), hairM, [
        0,
        -R * 0.55,
        -R * 0.08,
      ]);
      curtain.scale.set(h.sx * 1.02, 1, h.sz * 1.02);
      (curtain.material as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
      head.add(curtain);
      break;
    }
    case "rabo": {
      shell({ front: 0.27, side: 0.48, back: 0.62, thick: 1.05, edge: 0.2 });
      head.add(mesh(sphere(R * 0.1, 16, 12), mat(col.detalhe, "glossy"), [0, R * 0.25, -R * h.sz * 1.02]));
      const tail = mesh(capsule(R * 0.17, R * 0.7), hairM, [0, -R * 0.25, -R * h.sz * 1.15]);
      tail.rotation.x = 0.3;
      tail.scale.set(1, 1, 0.85);
      head.add(tail);
      break;
    }
    case "coque":
      shell({ front: 0.27, side: 0.5, back: 0.62, thick: 1.04, edge: 0.2 });
      head.add(mesh(sphere(R * 0.36, 32, 24), hairM, [0, R * 0.92, -R * 0.42]));
      break;
    default:
      break;
  }

  // Barba.
  const beard = c.parts.barba;
  if (beard === "cheia" || beard === "rala") {
    const bm = mat(col.cabelo, "hair", beard === "rala" ? { transparent: true, opacity: 0.42, depthWrite: false } : {});
    head.add(mesh(beardShell(h, beard === "rala" ? 1.012 : 1.07, beard === "cheia"), bm));
  }
  if (beard === "bigode" || beard === "cavanhaque" || beard === "cheia") {
    for (const s of [1, -1]) {
      const st = mesh(capsule(R * 0.045, R * 0.13), hairM);
      place(st, h, s * 0.11, -0.25, R * 0.02);
      st.rotateZ(s * (Math.PI / 2 - 0.35));
      head.add(st);
    }
  }
  if (beard === "cavanhaque") {
    const goatee = mesh(sphere(R * 0.12, 24, 16), hairM);
    place(goatee, h, 0, -0.62, R * 0.08);
    goatee.scale.set(1.1, 0.9, 0.6);
    head.add(goatee);
  }

  const eyeSize = R * (0.15 + 0.11 * m.olhosTamanho);
  addGlasses(head, h, c.parts.oculos, eyeSize, 0.3 + (m.olhosDistancia - 0.5) * 0.18);
  addHat(head, h, c.parts.chapeu, col.chapeu, c.parts.chapeu === "chef" ? logoTexture(c.logoText, col.avental) : null);
  addHeadAccessory(head, h, c.parts.acessorio, col);

  const headY = hipY + head.position.y;
  return {
    group: root,
    kind: "boneco",
    height: headY + R * 1.1,
    headY,
    handles: {
      torso,
      head,
      ...face,
      armL,
      armR,
      smileBase: m.sorriso,
      cheekBase: m.bochechas,
    },
  };
}

// ---------- mascotes ----------

function buildMascote(c: CharacterConfig): CharacterModel {
  const m = c.morphs;
  const col = c.colors;
  const sp = c.parts.especie;
  const root = new THREE.Group();
  root.name = "mascote";
  const fur = mat(
    col.pele,
    sp === "coxinha" ? "cloth" : "skin",
    sp === "coxinha" ? { roughness: 0.75, sheen: 0.3 } : { sheen: 0.8, sheenRoughness: 0.8 },
  );
  const belly = mat(col.detalhe, "skin", { sheen: 0.6 });
  const tall = 0.85 + 0.3 * m.altura;
  const bodyW = 0.2 + 0.08 * m.corpo;
  const torso = new THREE.Group();
  root.add(torso);
  const isCoxinha = sp === "coxinha";
  const isBird = sp === "passaro";
  const footMat = isBird ? mat("#f59e0b", "glossy") : fur;

  // Pés.
  for (const s of [1, -1]) root.add(mesh(sphere(0.07, 28, 18), footMat, [s * bodyW * 0.5, 0.035, 0.04], [1, 0.6, 1.4]));

  const head = new THREE.Group();
  let h: Head;
  let headY: number;
  if (isCoxinha) {
    // A coxinha é cabeça e corpo: gota dourada com casquinha empanada.
    const H = 0.78 * tall;
    const pts = profile(
      [
        [0.0, 0.0],
        [bodyW * 1.05, 0.03],
        [bodyW * 1.32 * (1 + 0.15 * m.barriga), H * 0.3],
        [bodyW * 1.15, H * 0.58],
        [bodyW * 0.55, H * 0.86],
        [0.03, H * 1.0],
        [0.0, H * 1.01],
      ],
      48,
    );
    const geo = new THREE.LatheGeometry(pts, 72);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const n =
        1 + 0.018 * (hash(i * 3.1) - 0.5) + 0.012 * Math.sin(pos.getY(i) * 90) * Math.sin(Math.atan2(pos.getX(i), pos.getZ(i)) * 14);
      pos.setXYZ(i, pos.getX(i) * n, pos.getY(i), pos.getZ(i) * n);
    }
    geo.computeVertexNormals();
    head.position.y = 0.06;
    head.add(mesh(geo, fur));
    // Rosto na parte larga.
    const R = bodyW * 1.3 * (1 + 0.15 * m.barriga);
    h = { R, sx: 1, sy: 1.05, sz: 1.06 };
    const face = new THREE.Group();
    face.position.y = H * 0.36;
    head.add(face);
    torso.add(head);
    headY = 0.06 + H * 0.4;
    const parts = buildFace(face, {
      h,
      morphs: m,
      colors: col,
      browColor: shade(col.pele, 0.45).getStyle(),
      eyeScale: 1.05,
      mouthPhi: -0.3,
      skipNose: true,
    });
    const arm = (s: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(s * bodyW * 1.25, H * 0.3, 0);
      pivot.add(mesh(capsule(0.03, 0.09), fur, [0, -0.06, 0]));
      pivot.add(mesh(sphere(0.04, 20, 14), fur, [0, -0.12, 0.01]));
      pivot.rotation.z = s * 0.5;
      head.add(pivot);
      return pivot;
    };
    const armL = arm(1);
    const armR = arm(-1);
    addGlasses(face, h, c.parts.oculos, h.R * (0.15 + 0.11 * m.olhosTamanho) * 0.85, 0.3 + (m.olhosDistancia - 0.5) * 0.18);
    const hatAnchor = new THREE.Group();
    hatAnchor.position.y = H * 0.78;
    hatAnchor.scale.setScalar(0.55);
    head.add(hatAnchor);
    addHat(hatAnchor, { R: bodyW * 1.1, sx: 1, sy: 1, sz: 1 }, c.parts.chapeu, col.chapeu, null);
    addMascotOutfit(head, c, bodyW * 1.2 * (1 + 0.15 * m.barriga), H * 0.08, H * 0.2);
    return {
      group: root,
      kind: "mascote",
      height: 0.06 + H,
      headY,
      handles: { torso, head, ...parts, armL, armR, smileBase: m.sorriso, cheekBase: m.bochechas },
    };
  }

  // Corpo de feijão + barriga.
  const bodyH = 0.36 * tall;
  const bodyPts = profile([
    [0.0, 0.0],
    [bodyW * 0.95, 0.02],
    [bodyW * (1.08 + 0.12 * m.barriga), bodyH * 0.4],
    [bodyW * 0.85, bodyH * 0.85],
    [bodyW * 0.45, bodyH * 1.0],
    [0.0, bodyH * 1.02],
  ]);
  torso.position.y = 0.05;
  torso.add(mesh(new THREE.LatheGeometry(bodyPts, 64), fur));
  // Barriga clarinha: oval achatado colado na frente do corpo.
  const bodyR = bodyW * (1.08 + 0.12 * m.barriga);
  const bellyR = bodyW * 0.56;
  if (c.parts.roupa !== "avental")
    torso.add(mesh(sphere(bellyR, 40, 28), belly, [0, bodyH * 0.38, bodyR - bellyR * 0.4 + 0.002], [1, 1.2, 0.4]));

  const R = 0.25 * (0.85 + 0.35 * m.cabeca);
  h = { R, sx: 1.05 + (m.rostoLargura - 0.5) * 0.2, sy: 0.95, sz: 0.95 };
  head.position.y = bodyH + R * 0.5;
  torso.add(head);
  headY = 0.05 + head.position.y;
  head.add(mesh(sphere(R, 64, 48), fur, [0, 0, 0], [h.sx, h.sy, h.sz]));

  // Focinho e nariz por espécie.
  let mouthPhi = -0.34;
  if (sp === "cachorro" || sp === "urso") {
    const muzzle = mesh(sphere(R * 0.42, 40, 28), belly);
    place(muzzle, h, 0, -0.32, -R * 0.2);
    muzzle.scale.set(1.25, 0.85, 0.8);
    head.add(muzzle);
    const nose = mesh(sphere(R * (0.1 + 0.06 * m.nariz), 24, 16), mat("#231815", "glossy"));
    place(nose, h, 0, -0.16, R * 0.12);
    nose.scale.set(1.3, 0.9, 0.9);
    head.add(nose);
    mouthPhi = -0.5;
  } else if (sp === "gato") {
    const nose = mesh(sphere(R * (0.05 + 0.04 * m.nariz), 20, 12), mat("#f28b9a", "glossy"));
    place(nose, h, 0, -0.16, -R * 0.01);
    nose.scale.set(1.3, 0.8, 0.8);
    head.add(nose);
    for (const s of [1, -1])
      for (const k of [-1, 1]) {
        const wh = mesh(new THREE.CylinderGeometry(0.0025, 0.0025, R * 0.5, 4), mat("#ffffff", "plain"));
        place(wh, h, s * 0.42, -0.22 + k * 0.05, 0.004);
        wh.rotateZ(Math.PI / 2 + s * k * 0.12);
        head.add(wh);
      }
  } else if (isBird) {
    const beak = mesh(new THREE.ConeGeometry(R * 0.13, R * 0.3, 24), mat("#f59e0b", "glossy"));
    place(beak, h, 0, -0.14, R * 0.08);
    beak.rotateX(Math.PI / 2);
    head.add(beak);
    mouthPhi = -0.36;
  }
  const parts = buildFace(head, {
    h,
    morphs: m,
    colors: col,
    mouthPhi,
    eyeScale: 1.1,
    browColor: shade(col.pele, 0.5).getStyle(),
    skipNose: true,
  });

  // Orelhas / crista.
  if (sp === "gato") {
    for (const s of [1, -1]) {
      const ear = new THREE.Group();
      const size = R * (0.28 + 0.14 * m.orelhas);
      ear.add(mesh(new THREE.ConeGeometry(size * 0.55, size, 28), fur, [0, 0, 0], [1, 1, 0.55]));
      ear.add(
        mesh(new THREE.ConeGeometry(size * 0.34, size * 0.66, 28), mat("#f6a7b4", "skin"), [0, -size * 0.1, size * 0.13], [1, 1, 0.3]),
      );
      place(ear, h, s * 0.55, 0.72, -size * 0.1);
      ear.rotateX(Math.PI / 2);
      ear.rotateZ(-s * 0.15);
      head.add(ear);
    }
  } else if (sp === "cachorro") {
    for (const s of [1, -1]) {
      const ear = mesh(sphere(R * (0.22 + 0.1 * m.orelhas), 28, 18), mat(shade(col.pele, 0.7), "skin", { sheen: 0.8 }));
      place(ear, h, s * 1.25, 0.25, -R * 0.02);
      ear.scale.set(0.45, 1.25, 0.8);
      ear.rotateZ(s * 0.25);
      ear.position.y -= R * 0.25;
      head.add(ear);
    }
  } else if (sp === "urso") {
    for (const s of [1, -1]) {
      const ear = mesh(sphere(R * (0.18 + 0.1 * m.orelhas), 28, 18), fur);
      place(ear, h, s * 0.72, 0.68, -R * 0.05);
      ear.scale.set(1, 1, 0.6);
      head.add(ear);
      const inner = mesh(sphere(R * (0.1 + 0.06 * m.orelhas), 20, 14), belly);
      place(inner, h, s * 0.72, 0.68, R * 0.06);
      inner.scale.set(1, 1, 0.35);
      head.add(inner);
    }
  } else if (isBird) {
    for (let k = 0; k < 3; k++) {
      const f = mesh(sphere(R * 0.12, 20, 14), mat(col.detalhe, "skin"));
      f.position.set(0, R * h.sy * (0.95 + k * 0.08), -R * (0.05 + k * 0.12));
      f.scale.set(0.5, 1.4, 0.8);
      f.rotation.x = -0.5 - k * 0.25;
      head.add(f);
    }
  }

  // Braços (ou asas).
  const arm = (s: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(s * bodyW * 0.9, bodyH * 0.72, 0);
    if (isBird) {
      pivot.add(mesh(sphere(0.09, 28, 18), fur, [0, -0.06, -0.01], [0.35, 1, 0.75]));
    } else {
      pivot.add(mesh(capsule(0.04, 0.08), fur, [0, -0.06, 0]));
      pivot.add(mesh(sphere(0.048, 20, 14), fur, [0, -0.12, 0.01]));
    }
    pivot.rotation.z = s * 0.35;
    torso.add(pivot);
    return pivot;
  };
  const armL = arm(1);
  const armR = arm(-1);

  // Rabo.
  let tail: THREE.Object3D | undefined;
  if (sp === "gato" || sp === "cachorro") {
    const curve = new THREE.CatmullRomCurve3(
      sp === "gato"
        ? [
            new THREE.Vector3(0, 0.06, -bodyW * 0.9),
            new THREE.Vector3(0.05, 0.1, -bodyW * 1.4),
            new THREE.Vector3(0.08, 0.25, -bodyW * 1.5),
            new THREE.Vector3(0.02, 0.33, -bodyW * 1.3),
          ]
        : [new THREE.Vector3(0, 0.1, -bodyW * 0.9), new THREE.Vector3(0, 0.16, -bodyW * 1.2), new THREE.Vector3(0, 0.22, -bodyW * 1.25)],
    );
    tail = new THREE.Group();
    tail.position.y = 0;
    tail.add(mesh(new THREE.TubeGeometry(curve, 32, sp === "gato" ? 0.022 : 0.03, 12, false), fur));
    tail.add(mesh(sphere(sp === "gato" ? 0.024 : 0.032, 12, 8), fur, curve.getPoint(1).toArray() as [number, number, number]));
    torso.add(tail);
  } else if (sp === "urso") {
    torso.add(mesh(sphere(0.05, 20, 14), fur, [0, 0.08, -bodyW * 0.95]));
  } else if (isBird) {
    tail = new THREE.Group();
    for (const s of [-1, 0, 1]) {
      const f = mesh(sphere(0.06, 16, 12), mat(col.detalhe, "skin"), [s * 0.03, 0.08, -bodyW * 1.0]);
      f.scale.set(0.35, 0.3, 1.2);
      f.rotation.set(-0.5, s * 0.3, 0);
      tail.add(f);
    }
    torso.add(tail);
  }

  addGlasses(head, h, c.parts.oculos, R * (0.15 + 0.11 * m.olhosTamanho) * 1.1, 0.3 + (m.olhosDistancia - 0.5) * 0.18);
  addHat(head, h, c.parts.chapeu, col.chapeu, null);
  addHeadAccessory(head, h, c.parts.acessorio, col);
  addMascotOutfit(torso, c, bodyW * 1.02, bodyH * 0.12, bodyH * 0.78);

  return {
    group: root,
    kind: "mascote",
    height: headY + R * 1.1,
    headY,
    handles: { torso, head, ...parts, armL, armR, tail, smileBase: m.sorriso, cheekBase: m.bochechas },
  };
}

/** Avental com logo (roupa = avental) ou lenço no pescoço (demais). */
function addMascotOutfit(parent: THREE.Object3D, c: CharacterConfig, w: number, y0: number, y1: number) {
  const col = c.colors;
  if (c.parts.roupa === "jardineira") return;
  if (c.parts.roupa === "avental") {
    const apron = mat(col.avental, "cloth");
    const geo = new THREE.LatheGeometry(
      profile([
        [w * 1.02, y0],
        [w * 1.1, (y0 + y1) * 0.45],
        [w * 0.85, y1 * 0.92],
      ]),
      40,
      -0.8,
      1.6,
    );
    const a = mesh(geo, apron);
    (a.material as THREE.MeshPhysicalMaterial).side = THREE.DoubleSide;
    parent.add(a);
    const logo = logoTexture(c.logoText, col.detalhe);
    if (logo) {
      const badge = new THREE.Mesh(
        new THREE.PlaneGeometry(w * 0.8, w * 0.4),
        new THREE.MeshStandardMaterial({ map: logo, transparent: true, roughness: 0.85 }),
      );
      badge.position.set(0, (y0 + y1) * 0.5, w * 1.12 + 0.004);
      parent.add(badge);
    }
    return;
  }
  const scarf = mesh(new THREE.TorusGeometry(w * 0.62, w * 0.12, 16, 48), mat(col.roupa, "cloth"), [0, y1, 0]);
  scarf.rotation.x = Math.PI / 2;
  parent.add(scarf);
  const knot = mesh(new THREE.ConeGeometry(w * 0.2, w * 0.4, 16), mat(col.roupa, "cloth"), [w * 0.2, y1 - w * 0.15, w * 0.55]);
  knot.rotation.z = Math.PI;
  parent.add(knot);
}

// ---------- montagem pública ----------

export function isProcedural(config: CharacterConfig): boolean {
  const k = baseModelOf(config.baseModel).kind;
  return k === "boneco" || k === "mascote";
}

/** Monta o boneco/mascote na hora (síncrono). VRM/GLB caem no boneco: use `loadCharacterModel`. */
export function buildCharacter(input: CharacterConfig): CharacterModel {
  const config = normalizeConfig(input);
  return baseModelOf(config.baseModel).kind === "mascote" ? buildMascote(config) : buildBoneco(config);
}

/** Matiz suave sobre a textura do VRM (multiplicar a cor pura escurece demais). */
const tint = (hex: string) => new THREE.Color("#ffffff").lerp(new THREE.Color(hex), 0.65);

function tintVrm(root: THREE.Object3D, c: CharacterConfig) {
  root.traverse((o) => {
    const meshO = o as THREE.Mesh;
    if (!meshO.isMesh) return;
    const mats = Array.isArray(meshO.material) ? meshO.material : [meshO.material];
    for (const mm of mats) {
      const name = mm.name ?? "";
      const colorOf = /HAIR/i.test(name)
        ? c.colors.cabelo
        : /Tops/i.test(name)
          ? c.colors.roupa
          : /Bottoms/i.test(name)
            ? c.colors.calca
            : /Shoes/i.test(name)
              ? c.colors.sapato
              : /SKIN/i.test(name)
                ? c.colors.pele
                : /EyeIris/i.test(name)
                  ? c.colors.olhos
                  : null;
      const target = (mm as THREE.MeshStandardMaterial).color;
      if (colorOf && target)
        target.copy(/SKIN/i.test(name) ? new THREE.Color("#ffffff").lerp(new THREE.Color(colorOf), 0.35) : tint(colorOf));
      o.castShadow = true;
    }
  });
}

function scaleBones(get: (n: string) => THREE.Object3D | null | undefined, m: Record<string, number>) {
  const hips = get("hips");
  if (hips) hips.scale.setScalar(0.92 + 0.16 * m.altura);
  const head = get("head");
  if (head) head.scale.setScalar(0.9 + 0.25 * m.cabeca);
  const chest = get("chest") ?? get("spine");
  if (chest) chest.scale.set(0.9 + 0.2 * m.corpo, 1, 0.92 + 0.18 * m.corpo);
  for (const n of ["leftShoulder", "rightShoulder"]) {
    const b = get(n);
    if (b) b.scale.setScalar(0.9 + 0.2 * m.ombros);
  }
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

/** Qualquer estilo → CharacterModel. VRM do catálogo ou GLB próprio (Avaturn) carregam pela rede. */
export async function loadCharacterModel(input: CharacterConfig, modelUrl?: string | null): Promise<CharacterModel> {
  const config = normalizeConfig(input);
  const base = baseModelOf(config.baseModel);
  if (base.kind === "boneco" || base.kind === "mascote") return buildCharacter(config);
  const { GLTFLoader } = await import("three/examples/jsm/loaders/GLTFLoader.js");
  const loader = new GLTFLoader();
  if (base.kind === "vrm") {
    const { VRMLoaderPlugin, VRMUtils } = await import("@pixiv/three-vrm");
    loader.register((parser) => new VRMLoaderPlugin(parser));
    const gltf: GLTF = await loader.loadAsync(base.file ?? "");
    const vrm = gltf.userData.vrm as VrmLike & Parameters<typeof VRMUtils.rotateVRM0>[0];
    VRMUtils.removeUnnecessaryVertices(gltf.scene);
    VRMUtils.rotateVRM0(vrm);
    tintVrm(vrm.scene, config);
    const get = (n: string) => vrm.humanoid?.getNormalizedBoneNode(n);
    scaleBones(get, config.morphs);
    const group = new THREE.Group();
    group.add(vrm.scene);
    const box = new THREE.Box3().setFromObject(vrm.scene);
    const headNode = get("head");
    const headY = headNode ? headNode.getWorldPosition(new THREE.Vector3()).y : box.max.y * 0.9;
    // Normaliza a altura para ~1.25 (mesma escala do boneco).
    const k = 1.25 / Math.max(0.5, box.max.y);
    group.scale.setScalar(k);
    return {
      group,
      kind: "vrm",
      height: box.max.y * k,
      headY: headY * k,
      vrm,
      bones: {
        head: get("head") ?? undefined,
        spine: get("spine") ?? undefined,
        armL: get("leftUpperArm") ?? undefined,
        armR: get("rightUpperArm") ?? undefined,
      },
    };
  }
  if (!modelUrl) throw new Error("Avatar próprio sem arquivo.");
  const gltf: GLTF = await loader.loadAsync(modelUrl);
  const morphMeshes: THREE.Mesh[] = [];
  const bones: CharacterModel["bones"] = {};
  gltf.scene.traverse((o) => {
    const mm = o as THREE.Mesh;
    if (mm.isMesh) {
      mm.castShadow = true;
      if (mm.morphTargetDictionary && mm.morphTargetInfluences) morphMeshes.push(mm);
    }
    const n = o.name;
    if (/^(mixamorig:?)?Head$/i.test(n)) bones.head = o;
    if (/^(mixamorig:?)?Spine1?$/i.test(n) && !bones.spine) bones.spine = o;
    if (/^(mixamorig:?)?LeftArm$/i.test(n)) bones.armL = o;
    if (/^(mixamorig:?)?RightArm$/i.test(n)) bones.armR = o;
  });
  const group = new THREE.Group();
  group.add(gltf.scene);
  gltf.scene.updateMatrixWorld(true);
  for (const arm of [bones.armL, bones.armR]) if (arm) lowerArm(arm);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const k = 1.25 / Math.max(0.5, box.max.y - box.min.y);
  gltf.scene.position.y = -box.min.y;
  group.scale.setScalar(k);
  const headY = bones.head ? (bones.head.getWorldPosition(new THREE.Vector3()).y - box.min.y) * k : (box.max.y - box.min.y) * 0.88 * k;
  return { group, kind: "proprio", height: (box.max.y - box.min.y) * k, headY, morphMeshes, bones };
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

function setMorph(meshes: THREE.Mesh[], names: string[], value: number) {
  for (const mm of meshes) {
    const dict = mm.morphTargetDictionary;
    const inf = mm.morphTargetInfluences;
    if (!dict || !inf) continue;
    for (const n of names) if (n in dict) inf[dict[n]] = value;
  }
}

const tmpQ = new THREE.Quaternion();
const tmpE = new THREE.Euler();
/** Gira um osso a partir da pose de repouso (guardada na primeira chamada), sem acumular. */
function rotateFromRest(o: THREE.Object3D, x: number, y: number, z: number) {
  const rest = (o.userData.restQuat as THREE.Quaternion | undefined) ?? (o.userData.restQuat = o.quaternion.clone());
  o.quaternion.copy(rest).multiply(tmpQ.setFromEuler(tmpE.set(x, y, z)));
}

/** Aplica respiração, olhar, piscar, expressão e boca. */
export function applyPose(model: CharacterModel, pose: Pose) {
  const t = pose.t;
  const w = pose.weights ?? { feliz: 0, surpreso: 0, piscadinha: 0 };
  const open = clamp(pose.mouthOpen ?? 0);
  const blink = blinkAt(t);
  const breath = Math.sin(t * 1.7);
  const sway = Math.sin(t * 0.6);

  if (model.handles) {
    const hd = model.handles;
    hd.torso.scale.set(1 + breath * 0.008, 1 + breath * 0.012, 1 + breath * 0.008);
    hd.torso.rotation.z = sway * 0.015;
    hd.head.rotation.set(
      Math.sin(t * 0.8 + 1) * 0.04 - w.surpreso * 0.06 + open * Math.sin(t * 7) * 0.02,
      sway * 0.08,
      Math.sin(t * 0.5) * 0.03 + w.piscadinha * 0.12 + w.feliz * 0.04,
    );
    hd.armL.rotation.x = Math.sin(t * 1.1) * 0.05;
    hd.armR.rotation.x = -Math.sin(t * 1.1) * 0.05;
    const armBase = hd.armL.userData.baseZ ?? (hd.armL.userData.baseZ = hd.armL.rotation.z);
    const armBaseR = hd.armR.userData.baseZ ?? (hd.armR.userData.baseZ = hd.armR.rotation.z);
    hd.armL.rotation.z = armBase + w.surpreso * 0.35 + w.feliz * 0.1;
    hd.armR.rotation.z = armBaseR - w.surpreso * 0.35 - w.feliz * 0.1;
    if (hd.tail) hd.tail.rotation.y = Math.sin(t * 2.4) * 0.25;

    // Olhos: feliz aperta, surpreso arregala, piscadinha fecha o esquerdo.
    hd.eyes.forEach((eye, i) => {
      const closed = Math.max(blink * (1 - w.surpreso), i === 0 ? w.piscadinha : 0);
      const happy = w.feliz * 0.32;
      const sy = Math.max(0.06, (1 - closed) * (1 - happy) * (1 + w.surpreso * 0.18));
      eye.scale.set(1 + w.surpreso * 0.1, sy, 1);
      eye.position.y = -happy * 0.01;
    });
    hd.brows.forEach((brow, i) => {
      const base = brow.userData.base as THREE.Vector3;
      const up = brow.userData.up as THREE.Vector3;
      const side = brow.userData.side as number;
      const lift = (w.surpreso * 0.035 + w.feliz * 0.01 - (i === 0 ? w.piscadinha * 0.012 : -w.piscadinha * 0.008) + open * 0.006) * 1;
      brow.position.copy(base).addScaledVector(up, lift);
      brow.rotation.z = side * (w.surpreso * 0.1 - w.feliz * 0.05);
    });

    const smile = clamp(hd.smileBase * (1 - w.surpreso) + w.feliz * 0.6 + w.piscadinha * 0.4);
    const mouthOpen = clamp(Math.max(open, w.surpreso * 0.55, w.feliz * 0.22));
    hd.smile.visible = mouthOpen < 0.08;
    hd.smile.scale.set(0.75 + smile * 0.5, 0.5 + smile * 0.9, 1);
    hd.mouth.visible = mouthOpen >= 0.04;
    // Surpreso = "O" (estreito e alto); fala/feliz = largo.
    const wide = 1 + smile * 0.35 - w.surpreso * 0.35;
    hd.mouth.scale.set(wide, 0.12 + mouthOpen * 0.95, 1);
    const cheek = clamp(hd.cheekBase * 0.55 + w.feliz * 0.25);
    (hd.cheeks[0].material as THREE.MeshBasicMaterial).opacity = cheek;
    return;
  }

  if (model.vrm) {
    const em = model.vrm.expressionManager;
    if (em) {
      em.setValue("blink", Math.max(0, blink - w.piscadinha) * (1 - w.feliz * 0.7));
      em.setValue("blinkLeft", w.piscadinha);
      em.setValue("happy", Math.max(w.feliz, w.piscadinha * 0.6) * 0.9);
      em.setValue("surprised", w.surpreso);
      em.setValue("aa", clamp(open * 0.9 + w.surpreso * 0.3));
      em.setValue("oh", w.surpreso * 0.4);
    }
  }
  if (model.morphMeshes?.length) {
    const mm = model.morphMeshes;
    setMorph(mm, ["jawOpen", "mouthOpen"], clamp(open * 0.6 + w.surpreso * 0.35));
    setMorph(mm, ["eyeBlinkLeft", "eyeBlink_L"], Math.max(blink, w.piscadinha));
    setMorph(mm, ["eyeBlinkRight", "eyeBlink_R"], blink);
    setMorph(mm, ["mouthSmileLeft", "mouthSmileRight", "mouthSmile_L", "mouthSmile_R"], clamp(w.feliz * 0.8 + w.piscadinha * 0.5 + 0.15));
    setMorph(mm, ["browInnerUp"], w.surpreso * 0.8);
    setMorph(mm, ["eyeWideLeft", "eyeWideRight"], w.surpreso * 0.6);
  }
  const b = model.bones;
  if (b) {
    // VRM normalizado (após rotateVRM0): girar +Z abaixa o braço esquerdo. (GLB próprio já foi abaixado no load.)
    if (model.vrm && b.armL) b.armL.rotation.z = 1.25 + Math.sin(t * 1.1) * 0.03;
    if (model.vrm && b.armR) b.armR.rotation.z = -1.25 - Math.sin(t * 1.1) * 0.03;
    if (b.head) rotateFromRest(b.head, Math.sin(t * 0.8 + 1) * 0.04, sway * 0.08, Math.sin(t * 0.5) * 0.03 + w.piscadinha * 0.1);
    if (b.spine) rotateFromRest(b.spine, breath * 0.015, 0, 0);
  }
  model.vrm?.update(pose.dt ?? 1 / 30);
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
