// Mascotes procedurais (frente D8): 13 bichos e 8 comidas no mesmo estilo 3D fofo do boneco, com o mesmo rosto
// (olhos com pálpebra, sobrancelhas, boca que abre nas formas da fala) de rig-parts.ts. Lógica pura de cena:
// a mesma entrada dá a mesma cena (sem Math.random), para o criador e o Remotion.
//
// Bichos: corpo de pera + cabeça elipsoide; cada espécie troca focinho/bico, orelhas, rabo, asas e manchas.
// Aves abrem o BICO (o de baixo gira) em vez da boca. Comidas: o próprio corpo é a cabeça; o rosto vai numa
// "cabeça de referência" (elipsoide achatado colado na frente), com bracinhos e perninhas.
import * as THREE from "three";
import { browColorOf, speciesOf } from "@/convex/lib/characterCatalog";
import type { CharacterConfig } from "@/convex/lib/contracts/character";
import {
  addFlower,
  addGlasses,
  addHat,
  apronSurface,
  apronTexture,
  badgeTexture,
  bodyGeometry,
  bodyPatch,
  buildFace,
  canvasTexture,
  capsule,
  decalMaterial,
  gridGeometry,
  hash,
  headGeometry,
  lerp,
  lock,
  makeBody,
  mat,
  mesh,
  mix,
  place,
  profile,
  shade,
  smooth,
  smoothNormals,
  sphere,
  sweep,
  taper,
  vnoise,
  type ApronOpts,
  type Body,
  type CharacterModel,
  type Handles,
  type Head,
} from "./rig-parts";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const BIRDS = new Set(["papagaio", "arara", "tucano", "coruja", "pintinho"]);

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

export function buildMascote(c: CharacterConfig): CharacterModel {
  const sp = speciesOf(c.parts.especie);
  if (sp.group === "comida") return buildFood(c, sp.id);
  return buildAnimal(c, sp.id);
}

// ---------- acabamento comum ----------

/** Cor da sobrancelha do mascote: a escolhida ou um tom mais escuro da cor principal. */
function mascotBrow(c: CharacterConfig, k = 0.5): string {
  return c.colors.sobrancelha ? browColorOf(c.colors) : shade(c.colors.pele, k).getStyle();
}

/** Avental com bordado (roupa = avental), lenço ou gravata-borboleta no "pescoço". */
function addMascotOutfit(parent: THREE.Object3D, c: CharacterConfig, body: Body, y0: number, y1: number, neckY: number, bib = 0.55) {
  const col = c.colors;
  if (c.parts.roupa === "avental") {
    const ao: ApronOpts = {
      yTop: y1,
      yWaist: lerp(y0, y1, 0.55),
      yBottom: y0,
      bib,
      skirt: 1.0,
      hipY: -1,
      hipR: body.r(y0),
      flare: 0,
      folds: 0,
      lift: 0.008,
    };
    const a = apronSurface(body, ao);
    const ink = col.detalhe === col.avental ? "#ffffff" : mix(col.detalhe, "#ffffff", 0.15);
    const tex = apronTexture(col.avental, ink, c.logoText, a, ao, false);
    const apronMat = mat(tex ? "#ffffff" : col.avental, "cloth", tex ? { map: tex, side: THREE.DoubleSide } : { side: THREE.DoubleSide });
    parent.add(mesh(a.geo, apronMat));
  }
  if (c.parts.acessorio === "lenco") {
    // Lenço: faixa no pescoço + ponta triangular na frente.
    const cloth = mat(col.avental, "cloth", { side: THREE.DoubleSide });
    const ny = neckY;
    parent.add(mesh(gridGeometry(96, 4, (u, v) => body.at(u * Math.PI * 2 + Math.PI, ny + (v - 0.5) * 0.04, 0.012 + Math.sin(v * Math.PI) * 0.008), { wrap: true }), cloth));
    parent.add(
      mesh(
        gridGeometry(16, 10, (u, v) => {
          const half = 0.5 * (1 - v);
          const y = ny - 0.01 - v * 0.09;
          return body.at((u * 2 - 1) * half, y, 0.016 + v * 0.008);
        }),
        cloth,
      ),
    );
  }
  if (c.parts.acessorio === "gravata") {
    const bow = new THREE.Group();
    const silk = mat(col.avental, "glossy");
    bow.add(mesh(sphere(0.02, 16, 12), silk));
    for (const s of [1, -1]) {
      const wing = mesh(new THREE.ConeGeometry(0.032, 0.065, 20), silk, [s * 0.032, 0, 0], [1, 1, 0.55]);
      wing.rotation.z = s * (Math.PI / 2);
      bow.add(wing);
    }
    bow.position.copy(body.at(0, neckY, 0.022));
    parent.add(bow);
  }
}

/**
 * Chapéu no bicho: o de chef (cilindro reto) desce para abraçar a cabeça elipsoide (no boneco o cabelo preenche a
 * folga; no bicho ele ficava flutuando). Os outros já seguem a superfície da cabeça.
 */
function addMascotHat(head: THREE.Object3D, h: Head, c: CharacterConfig) {
  const kind = c.parts.chapeu;
  const logo = kind === "chef" ? badgeTexture(c.logoText, c.colors.avental, 4) : null;
  if (kind !== "chef") return addHat(head, h, kind, c.colors.chapeu, logo);
  const anchor = new THREE.Group();
  anchor.position.y = h.R * h.sy * 0.3;
  head.add(anchor);
  addHat(anchor, { R: h.R * 0.78, sx: h.sx, sy: 1, sz: h.sz }, kind, c.colors.chapeu, logo);
}

// ---------- bichos ----------

/** Pata de bicho (braço): bracinho + mãozinha redonda; asa nas aves. */
function paw(fur: THREE.Material, bird: boolean, wingMat?: THREE.Material, wingTip?: THREE.Material) {
  const g = new THREE.Group();
  if (bird) {
    g.add(mesh(sphere(0.1, 36, 24), wingMat ?? fur, [0, -0.075, -0.01], [0.3, 1, 0.7]));
    if (wingTip) g.add(mesh(sphere(0.075, 28, 18), wingTip, [0, -0.12, -0.02], [0.26, 0.8, 0.6]));
  } else {
    g.add(mesh(capsule(0.042, 0.045), fur, [0, -0.045, 0]));
    g.add(mesh(sphere(0.048, 28, 18), fur, [0, -0.085, 0.008], [1, 0.92, 0.9]));
  }
  return g;
}

/** Mancha achatada colada numa superfície (vaca, máscara de macaco): escala z pequena, olhando para fora. */
function blob(material: THREE.Material, r: number, sx = 1, sy = 1) {
  const m = mesh(sphere(r, 32, 20), material);
  m.scale.set(sx, sy, 0.18);
  m.castShadow = false;
  return m;
}

function buildAnimal(c: CharacterConfig, id: string): CharacterModel {
  const m = c.morphs;
  const col = c.colors;
  const bird = BIRDS.has(id);
  const root = new THREE.Group();
  root.name = "mascote";
  const fur = mat(col.pele, "fur");
  const light = mat(col.detalhe, "fur");
  const darkFur = mat(shade(col.pele, 0.72).getStyle(), "fur");
  const tall = 0.86 + 0.28 * m.altura;
  const chunky = id === "urso" || id === "capivara" || id === "porquinho" || id === "vaca" || id === "coruja" || id === "pintinho";
  const bodyW = (0.18 + 0.07 * m.corpo) * (chunky ? 1.12 : 1);
  const torso = new THREE.Group();
  root.add(torso);

  // Corpo de pera (aves: ovo mais redondo).
  const bodyH = (bird ? 0.36 : 0.34) * tall * (id === "pintinho" ? 0.95 : 1);
  const pts = profile(
    [
      [0.0, 0.0],
      [bodyW * (bird ? 0.8 : 0.92), 0.02],
      [bodyW * ((bird ? 1.14 : 1.08) + 0.12 * m.barriga), bodyH * 0.38],
      [bodyW * (bird ? 0.95 : 0.86), bodyH * 0.76],
      [bodyW * (bird ? 0.62 : 0.5), bodyH * 0.98],
      [0.0, bodyH * 1.04],
    ],
    48,
  );
  torso.position.y = 0.05;
  const body = makeBody(pts, 0.92, 0, 0, 1);
  torso.add(mesh(bodyGeometry(body), fur));
  const bellyColor: Record<string, string> = {
    cachorro: col.detalhe,
    gato: col.detalhe,
    urso: col.detalhe,
    coelho: mix(col.pele, "#ffffff", 0.75),
    macaco: col.detalhe,
    tucano: col.detalhe,
    coruja: col.detalhe,
    papagaio: mix(col.pele, col.detalhe, 0.35),
    porquinho: mix(col.pele, "#ffffff", 0.35),
    capivara: mix(col.pele, "#ffffff", 0.18),
  };
  const bellyTex = bellyColor[id] ? ovalTexture(bellyColor[id]) : null;
  if (bellyTex && c.parts.roupa !== "avental")
    torso.add(mesh(bodyPatch(body, 0, bodyH * 0.42, bodyW * (bird ? 0.72 : 0.62), bodyH * (bird ? 0.36 : 0.3), 0.003), decalMaterial(bellyTex)));
  if (id === "coruja" && c.parts.roupa !== "avental") {
    // Peito de coruja: "V"zinhos mais escuros.
    const vm = mat(shade(col.detalhe, 0.7).getStyle(), "fur");
    for (let k = 0; k < 7; k++) {
      const row = k < 3 ? 0 : k < 5 ? 1 : 2;
      const x = (k < 3 ? k - 1 : k < 5 ? k - 3.5 : k - 5.5) * 0.045;
      const p = body.at(x / bodyW, bodyH * (0.55 - row * 0.12), 0.004);
      const g = new THREE.Group();
      g.position.copy(p);
      g.lookAt(p.clone().add(V(Math.sin(x / bodyW), 0, Math.cos(x / bodyW))));
      for (const s of [1, -1]) {
        const arm = mesh(capsule(0.005, 0.016), vm, [s * 0.007, 0.004, 0]);
        arm.rotation.z = s * 0.9;
        g.add(arm);
      }
      torso.add(g);
    }
  }
  if (id === "vaca") {
    const spot = mat(col.detalhe, "fur");
    for (const [phi, y, r, sx] of [
      [0.9, 0.55, 0.05, 1.3],
      [-1.2, 0.35, 0.06, 1],
      [2.5, 0.6, 0.055, 1.2],
      [-2.4, 0.3, 0.05, 1.1],
      [0.35, 0.18, 0.035, 1.3],
    ] as const) {
      const p = body.at(phi, bodyH * y, -0.004);
      const b = blob(spot, r, sx, 0.85);
      b.position.copy(p);
      b.lookAt(p.clone().add(V(Math.sin(phi), 0, Math.cos(phi))));
      torso.add(b);
    }
  }

  // Pés.
  const beakColor = id === "pintinho" ? col.detalhe : "#f59e0b";
  for (const s of [1, -1]) {
    const foot = new THREE.Group();
    foot.position.set(s * bodyW * 0.5, 0.0, 0.04);
    foot.rotation.y = s * 0.15;
    if (bird) {
      const footMat = mat(id === "papagaio" || id === "arara" || id === "tucano" ? "#7c6f66" : beakColor, "glossy");
      for (const k of [-1, 0, 1]) {
        const toe = mesh(capsule(0.013, 0.05), footMat, [k * 0.022, 0.012, 0.03]);
        toe.rotation.set(Math.PI / 2, k * 0.4, 0);
        foot.add(toe);
      }
    } else {
      const footFur = id === "vaca" || id === "porquinho" ? darkFur : fur;
      foot.add(mesh(sphere(0.07, 36, 24), footFur, [0, 0.038, 0], [0.95, 0.6, 1.3]));
      if (id !== "vaca" && id !== "porquinho")
        for (const k of [-1, 0, 1]) foot.add(mesh(sphere(0.016, 12, 8), fur, [k * 0.024, 0.035, 0.085], [1, 0.8, 0.7]));
    }
    root.add(foot);
  }

  // Cabeça.
  const headK: Record<string, number> = { coruja: 1.12, pintinho: 1.0, macaco: 0.95, capivara: 1.02, coelho: 0.95 };
  const R = 0.25 * (0.86 + 0.34 * m.cabeca) * (headK[id] ?? 1);
  const h: Head = {
    R,
    sx: (id === "capivara" ? 1.0 : id === "coruja" ? 1.12 : 1.1) + (m.rostoLargura - 0.5) * 0.18,
    sy: id === "capivara" ? 0.9 : id === "coruja" || id === "pintinho" ? 0.98 : 0.94,
    sz: id === "capivara" ? 1.0 : 0.94,
    cheek: 0.02 + 0.03 * m.rostoLargura,
    chin: 0.7,
  };
  const headPivot = new THREE.Group();
  // Coruja e pintinho: cabeça encaixada no corpo (sem pescoço).
  headPivot.position.y = bodyH * (id === "coruja" || id === "pintinho" ? 0.8 : 0.92);
  torso.add(headPivot);
  const head = new THREE.Group();
  head.position.y = R * 0.78;
  headPivot.add(head);
  head.add(mesh(headGeometry(h), fur));

  let mouthPhi = -0.4;
  let eyePhi = -0.12;
  let mouthLift = 0;
  let mouthScale = 1.25;
  let eyeScale = 1.2;
  let spreadAdd = 0;
  let hideMouth = false;
  let cheekPhi = 0;
  let jaw: Handles["jaw"];
  const ears: THREE.Object3D[] = [];
  const noseMat = mat("#231815", "glossy");

  const beak = (o: {
    upper: string;
    lower?: string;
    len: number;
    drop: number;
    width: number;
    phi: number;
    tip?: string;
    lowerLen?: number;
    flat?: number;
    /** Gancho de papagaio: grosso na base, curva para baixo e a ponta volta para dentro. */
    hook?: boolean;
  }) => {
    // Bico: o de cima é uma curva afinada (gancho para baixo); o de baixo gira para abrir (é a "boca" da ave).
    const g = new THREE.Group();
    place(g, h, 0, o.phi, -R * 0.04);
    // Bico fosco com verniz leve (o "glossy" estourava em branco chapado na luz de estúdio).
    const beakMat = (hex: string) => mat(hex, "plain", { roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 });
    const up = beakMat(o.upper);
    const L = R * o.len;
    const path = o.hook
      ? [V(0, R * 0.08, -R * 0.08), V(0, R * 0.08, L * 0.22), V(0, -L * 0.04, L * 0.52), V(0, -L * 0.42, L * 0.62), V(0, -L * 0.72, L * 0.42)]
      : [V(0, R * 0.02, -R * 0.02), V(0, R * 0.03, L * 0.45), V(0, -L * o.drop * 0.4, L * 0.85), V(0, -L * o.drop, L * 0.95)];
    const upper = mesh(
      sweep(
        path,
        o.hook ? (t) => R * o.width * (1 - 0.82 * smooth(0.05, 1, t) ** 1.2) + R * 0.012 : (t) => R * o.width * (1 - 0.88 * smooth(0, 1, t)) + R * 0.01,
        { ref: V(1, 0, 0), flat: o.flat ?? 1.1, seg: 44, radial: 20 },
      ),
      up,
    );
    const upperG = new THREE.Group();
    upperG.add(upper);
    g.add(upperG);
    if (o.tip && !o.hook) upperG.add(mesh(sphere(R * o.width * 0.3, 20, 14), beakMat(o.tip), [0, -L * o.drop, L * 0.94]));
    // Gancho: ponta escura no fim da curva (dá leitura de bico mesmo de frente).
    if (o.tip && o.hook) upperG.add(mesh(sphere(R * o.width * 0.32, 20, 14), beakMat(o.tip), [0, -L * 0.66, L * 0.46], [1, 1.3, 1]));
    const pivot = new THREE.Group();
    pivot.position.set(0, -R * o.width * (o.hook ? 0.75 : 0.55), R * 0.02);
    const LL = R * (o.lowerLen ?? o.len * 0.6);
    pivot.add(
      mesh(
        sweep([V(0, 0, -R * 0.02), V(0, -R * 0.01, LL * 0.5), V(0, R * 0.005, LL)], (t) => R * o.width * (o.hook ? 0.72 : 0.62) * (1 - 0.85 * t) + R * 0.008, {
          ref: V(1, 0, 0),
          flat: (o.flat ?? 1.1) * 0.95,
          seg: 24,
          radial: 14,
        }),
        beakMat(o.lower ?? o.upper),
      ),
    );
    // Interior da boca (escuro), visível quando o bico abre.
    pivot.add(mesh(sphere(R * o.width * 0.5, 16, 12), mat("#5a1e1e", "plain"), [0, R * o.width * 0.25, LL * 0.25], [0.7, 0.3, 1.2]));
    g.add(pivot);
    head.add(g);
    jaw = { obj: pivot, angle: 0.8, upper: upperG, drop: R * 0.12 };
    hideMouth = true;
  };

  switch (id) {
    case "cachorro":
    case "urso": {
      const muzzle = mesh(sphere(R * (id === "urso" ? 0.36 : 0.42), 48, 32), light);
      place(muzzle, h, 0, -0.36, -R * 0.2);
      muzzle.scale.set(id === "urso" ? 1.2 : 1.3, 0.85, 0.82);
      head.add(muzzle);
      const nose = mesh(sphere(R * (0.09 + 0.05 * m.nariz), 32, 20), id === "urso" ? mat("#3a2418", "glossy") : noseMat);
      place(nose, h, 0, -0.2, R * 0.1);
      nose.scale.set(1.35, 0.85, 0.9);
      head.add(nose);
      mouthPhi = -0.48;
      mouthLift = 0.1;
      mouthScale = 1.15;
      cheekPhi = 0.05;
      break;
    }
    case "gato":
    case "coelho": {
      for (const s of [1, -1]) {
        const pad = mesh(sphere(R * 0.14, 32, 20), id === "coelho" ? mat(mix(col.pele, "#ffffff", 0.7), "fur") : light);
        place(pad, h, s * 0.11, -0.36, -R * 0.05);
        pad.scale.set(1.1, 0.85, 0.7);
        head.add(pad);
      }
      const nose = mesh(sphere(R * (0.05 + 0.035 * m.nariz), 24, 16), mat(id === "coelho" ? col.detalhe : "#f28b9a", "glossy"));
      place(nose, h, 0, -0.27, R * 0.04);
      nose.scale.set(1.35, id === "coelho" ? 1 : 0.85, 0.8);
      head.add(nose);
      if (id === "gato")
        for (const s of [1, -1])
          for (const k of [-1, 0, 1]) {
            const g = new THREE.Group();
            place(g, h, s * 0.28, -0.36 + k * 0.05, R * 0.02);
            g.add(
              mesh(
                sweep(
                  [V(0, 0, 0), V(s * R * 0.25, k * R * 0.04, -R * 0.04), V(s * R * 0.5, k * R * 0.1, -R * 0.12)],
                  taper(R * 0.007, 0.1, 0.3),
                  { radial: 6, seg: 12 },
                ),
                mat("#fffaf2", "plain"),
              ),
            );
            head.add(g);
          }
      if (id === "coelho") {
        // Dentinhos.
        const teeth = mesh(new THREE.BoxGeometry(R * 0.11, R * 0.09, R * 0.03), mat("#ffffff", "glossy"));
        place(teeth, h, 0, -0.55, R * 0.0);
        head.add(teeth);
      }
      mouthPhi = -0.48;
      mouthLift = 0.03;
      mouthScale = 1.15;
      break;
    }
    case "porquinho": {
      const snoutM = mat(col.detalhe, "skin", { roughness: 0.6 });
      const snout = new THREE.Group();
      place(snout, h, 0, -0.27, -R * 0.02);
      const disc = mesh(smoothNormals(new THREE.CylinderGeometry(R * 0.2, R * 0.23, R * 0.16, 40, 2)), snoutM);
      disc.rotation.x = Math.PI / 2;
      disc.scale.set(1.15, 1, 0.85);
      snout.add(disc);
      for (const s of [1, -1]) snout.add(mesh(sphere(R * 0.045, 16, 12), mat("#7a2f3a", "plain"), [s * R * 0.08, 0, R * 0.075], [0.7, 1, 0.4]));
      head.add(snout);
      mouthPhi = -0.56;
      mouthLift = 0.02;
      mouthScale = 1.1;
      break;
    }
    case "vaca": {
      const muzzle = mesh(sphere(R * 0.44, 48, 32), mat("#f4b9b2", "skin", { roughness: 0.6 }));
      place(muzzle, h, 0, -0.42, -R * 0.18);
      muzzle.scale.set(1.45, 0.82, 0.8);
      head.add(muzzle);
      for (const s of [1, -1]) {
        const n = mesh(sphere(R * 0.05, 16, 12), mat("#8a3b44", "plain"));
        place(n, h, s * 0.16, -0.32, R * 0.12);
        n.scale.set(0.7, 1, 0.4);
        head.add(n);
      }
      const spot = mat(col.detalhe, "fur");
      const sp1 = blob(spot, R * 0.32, 1.1, 0.9);
      place(sp1, h, 0.45, 0.25, -R * 0.02);
      head.add(sp1);
      mouthPhi = -0.58;
      mouthLift = 0.08;
      eyePhi = -0.02;
      cheekPhi = 0.08;
      break;
    }
    case "capivara": {
      // Focinho grande e rombudo, quase do tamanho da cara (a marca da capivara).
      const snoutMat = mat(shade(col.pele, 0.92).getStyle(), "fur");
      const snout = mesh(sphere(R * 0.62, 48, 32), snoutMat);
      place(snout, h, 0, -0.3, -R * 0.36);
      snout.scale.set(1.0, 0.78, 1.05);
      head.add(snout);
      const nose = mesh(sphere(R * 0.17, 32, 20), mat(col.detalhe, "skin", { roughness: 0.55 }));
      place(nose, h, 0, -0.12, R * 0.2);
      nose.scale.set(1.6, 0.7, 0.6);
      head.add(nose);
      for (const s of [1, -1]) {
        const n = mesh(sphere(R * 0.035, 12, 10), noseMat);
        place(n, h, s * 0.09, -0.12, R * 0.27);
        n.scale.set(1.2, 0.6, 0.4);
        head.add(n);
      }
      eyePhi = 0.12;
      eyeScale = 0.95;
      spreadAdd = 0.12;
      mouthPhi = -0.5;
      mouthLift = 0.24;
      mouthScale = 1.1;
      cheekPhi = 0.08;
      break;
    }
    case "macaco": {
      // Máscara clara em coração (dois olhos + focinho) sobre a cabeça escura.
      const face = mat(col.detalhe, "skin", { roughness: 0.6 });
      for (const s of [1, -1]) {
        const e = mesh(sphere(R * 0.4, 40, 28), face);
        place(e, h, s * 0.27, -0.04, -R * 0.33);
        e.scale.set(1, 1.05, 0.9);
        head.add(e);
      }
      const mz = mesh(sphere(R * 0.42, 40, 28), face);
      place(mz, h, 0, -0.42, -R * 0.26);
      mz.scale.set(1.3, 0.85, 0.85);
      head.add(mz);
      for (const s of [1, -1]) {
        const n = mesh(sphere(R * 0.03, 12, 10), mat("#5a3a2a", "plain"));
        place(n, h, s * 0.05, -0.26, R * 0.12);
        head.add(n);
      }
      mouthPhi = -0.5;
      mouthLift = 0.08;
      cheekPhi = -0.02;
      break;
    }
    case "papagaio":
      beak({ upper: "#55555d", lower: "#d8ccb4", len: 0.44, drop: 1, width: 0.23, phi: -0.2, flat: 1.0, hook: true, lowerLen: 0.26 });
      eyePhi = 0.02;
      spreadAdd = 0.1;
      break;
    case "arara":
      beak({ upper: "#d8c9ab", lower: "#232021", len: 0.52, drop: 1, width: 0.25, phi: -0.2, flat: 0.95, hook: true, lowerLen: 0.3, tip: "#2a2624" });
      eyePhi = 0.04;
      spreadAdd = 0.14;
      break;
    case "tucano":
      beak({ upper: "#f59e0b", lower: "#f7c948", len: 0.95, drop: 0.75, width: 0.34, phi: -0.1, tip: "#1b1b1b", lowerLen: 0.55, flat: 0.95 });
      eyePhi = 0.08;
      spreadAdd = 0.16;
      eyeScale = 1.05;
      break;
    case "coruja":
      beak({ upper: "#e0a43a", len: 0.22, drop: 1.0, width: 0.13, phi: -0.14, lowerLen: 0.1, flat: 1.1 });
      eyeScale = 1.75;
      eyePhi = 0.02;
      spreadAdd = 0.08;
      break;
    case "pintinho":
      beak({ upper: col.detalhe, len: 0.24, drop: 0.15, width: 0.15, phi: -0.2, lowerLen: 0.18, flat: 1.5 });
      eyePhi = 0.02;
      break;
  }

  // Coruja: discos claros ao redor dos olhos; arara: rosto branco; tucano: pele azul ao redor do olho.
  const sp0 = 0.3 + (m.olhosDistancia - 0.5) * 0.16 + spreadAdd;
  if (id === "coruja")
    for (const s of [1, -1]) {
      const d = blob(light, R * 0.42, 1, 1.05);
      place(d, h, s * sp0 * 0.95, eyePhi, -R * 0.01);
      head.add(d);
    }
  if (id === "arara")
    for (const s of [1, -1]) {
      const d = blob(mat("#fbf6ee", "skin"), R * 0.27, 1.05, 1.15);
      place(d, h, s * (sp0 + 0.1), eyePhi - 0.04, -R * 0.05);
      head.add(d);
    }
  if (id === "tucano") {
    for (const s of [1, -1]) {
      const d = blob(mat("#5bb8d6", "skin"), R * 0.24, 1, 1);
      place(d, h, s * sp0, eyePhi, -R * 0.0);
      head.add(d);
    }
    const throat = blob(light, R * 0.6, 1.4, 0.75);
    place(throat, h, 0, -0.62, -R * 0.03);
    head.add(throat);
  }
  if (id === "papagaio") {
    const fore = blob(light, R * 0.36, 1.2, 0.8);
    place(fore, h, 0, 0.42, -R * 0.03);
    head.add(fore);
    const cheekB = mat("#3b82c4", "fur");
    for (const s of [1, -1]) {
      const d = blob(cheekB, R * 0.16, 1, 1);
      place(d, h, s * (sp0 + 0.32), eyePhi - 0.12, -R * 0.0);
      head.add(d);
    }
  }

  const parts = buildFace(head, {
    h,
    morphs: { ...m, olhosDistancia: Math.min(1, m.olhosDistancia + spreadAdd / 0.16) },
    parts: c.parts,
    colors: col,
    lidColor: shade(id === "coruja" ? col.detalhe : col.pele, 0.95).getStyle(),
    browColor: mascotBrow(c, bird ? 0.45 : 0.5),
    mouthPhi,
    eyePhi,
    eyeScale,
    skipNose: true,
    toon: true,
    lashes: 0,
    browScale: bird ? 0.75 : 0.85,
    cheekColor: "#ff7b8a",
    mouthLift,
    mouthScale,
    hideMouth,
    cheekPhi,
    noCheeks: id === "tucano",
  });

  // Orelhas / crista. Com chapéu, as orelhas saem por baixo da aba, abertas para os lados (não atravessam).
  const hatOn = c.parts.chapeu !== "nenhum";
  const earFur = (k = 0.72) => mat(shade(col.pele, k).getStyle(), "fur");
  if (id === "gato" || id === "porquinho") {
    for (const s of [1, -1]) {
      const ear = new THREE.Group();
      const size = R * (id === "porquinho" ? 0.36 + 0.12 * m.orelhas : 0.44 + 0.16 * m.orelhas);
      const earPts = profile([
        [size * 0.5, 0],
        [size * 0.42, size * 0.45],
        [size * 0.14, size * 0.92],
        [0.0, size],
      ]);
      ear.add(mesh(smoothNormals(new THREE.LatheGeometry(earPts, 32)), fur, [0, 0, 0], [1, 1, 0.5]));
      ear.add(mesh(smoothNormals(new THREE.LatheGeometry(earPts, 32)), mat(id === "gato" ? "#f6a7b4" : col.detalhe, "skin"), [0, size * 0.06, size * 0.14], [0.6, 0.72, 0.22]));
      if (hatOn) place(ear, h, s * (id === "porquinho" ? 0.95 : 0.92), id === "porquinho" ? 0.38 : 0.4, -size * 0.12);
      else place(ear, h, s * (id === "porquinho" ? 0.7 : 0.62), id === "porquinho" ? 0.6 : 0.66, -size * 0.12);
      ear.rotateX(Math.PI / 2 + (id === "porquinho" ? 0.55 : 0));
      head.add(ear);
      ears.push(ear);
    }
  } else if (id === "cachorro") {
    for (const s of [1, -1]) {
      const g = mesh(
        lock(h, s * 1.05, 0.55, [
          [s * 1.18, 0.35, 0.05],
          [s * 1.25, -0.05, 0.08],
          [s * 1.15, -0.42, 0.05],
        ], 0.22 + 0.08 * m.orelhas, 0.4, 0.45),
        earFur(),
      );
      head.add(g);
    }
  } else if (id === "urso" || id === "macaco" || id === "capivara") {
    const size = id === "macaco" ? 0.26 : id === "capivara" ? 0.12 : 0.19;
    const theta = id === "macaco" ? 1.42 : hatOn ? 0.98 : id === "capivara" ? 0.72 : 0.75;
    const phi = id === "macaco" ? 0.02 : hatOn ? 0.42 : id === "capivara" ? 0.75 : 0.62;
    for (const s of [1, -1]) {
      const ear = new THREE.Group();
      place(ear, h, s * theta, phi, -R * 0.04);
      ear.add(mesh(sphere(R * (size + 0.08 * m.orelhas), 32, 20), id === "capivara" ? darkFur : fur, [0, 0, 0], [1, 1, 0.55]));
      ear.add(mesh(sphere(R * (size * 0.6 + 0.05 * m.orelhas), 24, 16), id === "capivara" ? darkFur : light, [0, 0, R * 0.08], [1, 1, 0.3]));
      head.add(ear);
      ears.push(ear);
    }
  } else if (id === "coelho") {
    for (const s of [1, -1]) {
      const ear = new THREE.Group();
      if (hatOn) place(ear, h, s * 0.95, 0.42, -R * 0.06);
      else place(ear, h, s * 0.36, 0.78, -R * 0.06);
      if (hatOn) ear.rotateX(Math.PI / 2);
      else {
        ear.rotateX(-Math.PI / 2);
        ear.rotateZ(-s * 0.12);
      }
      const L = R * (1.1 + 0.4 * m.orelhas);
      const earPts = profile([
        [R * 0.0, 0],
        [R * 0.17, L * 0.12],
        [R * 0.2, L * 0.55],
        [R * 0.12, L * 0.9],
        [0.0, L],
      ]);
      ear.add(mesh(smoothNormals(new THREE.LatheGeometry(earPts, 32)), fur, [0, 0, 0], [1, 1, 0.45]));
      ear.add(mesh(smoothNormals(new THREE.LatheGeometry(earPts, 32)), mat(col.detalhe, "skin"), [0, L * 0.06, R * 0.05], [0.62, 0.86, 0.2]));
      // `place` deixa +z para fora: a orelha (eixo y do torno) aponta para cima depois do giro.
      if (!hatOn) ear.rotation.x += Math.PI;
      head.add(ear);
      ears.push(ear);
    }
  } else if (id === "vaca") {
    for (const s of [1, -1]) {
      const ear = new THREE.Group();
      place(ear, h, s * 1.2, 0.32, -R * 0.06);
      ear.add(mesh(sphere(R * (0.2 + 0.06 * m.orelhas), 28, 18), fur, [s * R * 0.12, 0, 0], [1.5, 0.75, 0.45]));
      ear.add(mesh(sphere(R * 0.13, 24, 14), mat("#f4b9b2", "skin"), [s * R * 0.13, 0, R * 0.05], [1.5, 0.7, 0.3]));
      head.add(ear);
      ears.push(ear);
      const horn = mesh(new THREE.ConeGeometry(R * 0.08, R * 0.26, 20), mat("#f2e6cf", "glossy"));
      if (hatOn) place(horn, h, s * 0.82, 0.5, R * 0.05);
      else place(horn, h, s * 0.5, 0.82, R * 0.05);
      horn.rotateX(Math.PI / 2);
      horn.rotateZ(-s * 0.35);
      head.add(horn);
    }
  } else if (id === "coruja") {
    for (const s of [1, -1]) {
      const tuft = mesh(new THREE.ConeGeometry(R * 0.13, R * 0.34, 24), fur);
      if (hatOn) place(tuft, h, s * 0.9, 0.45, R * 0.06);
      else place(tuft, h, s * 0.62, 0.72, R * 0.06);
      tuft.rotateX(Math.PI / 2);
      tuft.rotateZ(-s * 0.55);
      tuft.scale.set(1, 1, 0.55);
      head.add(tuft);
      ears.push(tuft);
    }
  } else if (id === "pintinho") {
    for (let k = 0; k < 3; k++)
      head.add(mesh(lock(h, (k - 1) * 0.12, 1.25, [[(k - 1) * 0.12, 1.25, 0.04], [(k - 1) * 0.3, 1.42, -0.08]], 0.07, 0.6, 0.3), fur));
  } else if (id === "papagaio" || id === "arara") {
    // Penas da nuca e do alto.
    for (let k = 0; k < 3; k++)
      head.add(mesh(lock(h, (k - 1) * 0.18, 1.1, [[(k - 1) * 0.2, 1.12, -0.18], [(k - 1) * 0.28, 1.15, -0.46]], 0.11, 0.5, 0.25), fur));
  }

  // Braços (ou asas).
  const wingMat = id === "arara" ? mat(col.detalhe, "fur") : id === "tucano" ? fur : id === "papagaio" ? fur : fur;
  const wingTip = id === "arara" ? mat("#f7c948", "fur") : id === "papagaio" ? mat("#2f6fbf", "fur") : undefined;
  const arm = (s: number) => {
    const pivot = new THREE.Group();
    const sy = bodyH * 0.7;
    pivot.position.set(s * body.r(sy) * 0.92, sy, 0);
    pivot.add(paw(id === "macaco" ? fur : fur, bird, wingMat, wingTip));
    pivot.rotation.z = s * (bird ? 0.22 : 0.32);
    pivot.rotation.x = -0.15;
    torso.add(pivot);
    return pivot;
  };
  const armL = arm(1);
  const armR = arm(-1);

  // Rabo.
  let tail: THREE.Object3D | undefined;
  const tailAt = (y: number) => {
    const t = new THREE.Group();
    t.position.set(0, y, -bodyW * 0.85);
    torso.add(t);
    return t;
  };
  if (id === "gato" || id === "cachorro") {
    tail = tailAt(0.07);
    const pts3 =
      id === "gato"
        ? [V(0, 0, 0.02), V(0.03, 0.02, -0.1), V(0.08, 0.14, -0.15), V(0.06, 0.27, -0.12), V(0.01, 0.32, -0.06)]
        : [V(0, 0, 0.02), V(0, 0.05, -0.08), V(0.02, 0.13, -0.12)];
    const tr = id === "gato" ? 0.026 : 0.034;
    tail.add(mesh(sweep(pts3, (t) => tr * (1 - 0.25 * t) * (t > 0.92 ? Math.sqrt(Math.max(0, (1 - t) / 0.08)) : 1), { seg: 40 }), fur));
  } else if (id === "macaco") {
    tail = tailAt(0.07);
    const pts3: THREE.Vector3[] = [];
    for (let k = 0; k <= 24; k++) {
      const t = k / 24;
      const a = t * Math.PI * 2.6;
      const r = 0.12 * (1 - t * 0.7);
      pts3.push(V(Math.sin(a) * r * 0.6 + t * 0.06, 0.05 + t * 0.32 - (1 - Math.cos(a)) * r * 0.3, -0.04 - Math.sin(t * Math.PI) * 0.12));
    }
    tail.add(mesh(sweep(pts3, (t) => 0.02 * (1 - 0.4 * t), { seg: 60 }), fur));
  } else if (id === "porquinho") {
    tail = tailAt(0.1);
    const pts3: THREE.Vector3[] = [];
    for (let k = 0; k <= 20; k++) {
      const a = (k / 20) * Math.PI * 3;
      pts3.push(V(Math.cos(a) * 0.025, Math.sin(a) * 0.025 + k * 0.002, -0.02 - k * 0.003));
    }
    tail.add(mesh(sweep(pts3, () => 0.008, { seg: 50, radial: 8 }), fur));
  } else if (id === "vaca") {
    tail = tailAt(0.12);
    tail.add(mesh(sweep([V(0, 0, 0), V(0.02, -0.05, -0.05), V(0.03, -0.1, -0.06)], () => 0.008, { seg: 20, radial: 8 }), fur));
    tail.add(mesh(sphere(0.022, 16, 12), mat(col.detalhe, "fur"), [0.03, -0.11, -0.06], [0.8, 1.3, 0.8]));
  } else if (id === "urso" || id === "coelho") {
    torso.add(mesh(sphere(id === "coelho" ? 0.055 : 0.05, 24, 16), id === "coelho" ? mat("#ffffff", "fur") : fur, [0, 0.08, -bodyW * 0.95]));
  } else if (bird) {
    tail = tailAt(0.08);
    const long = id === "arara" ? 0.5 : id === "papagaio" ? 0.22 : id === "tucano" ? 0.16 : 0.1;
    const colors = id === "arara" ? [col.pele, col.detalhe, col.pele] : id === "papagaio" ? [col.pele, "#2f6fbf", col.pele] : [col.pele, col.pele, col.pele];
    for (const s of [-1, 0, 1]) {
      const f = mesh(
        sweep([V(0, 0, 0), V(s * 0.02, -0.02 - long * 0.3, -0.05 - long * 0.2), V(s * 0.04, -0.03 - long * 0.85, -0.1 - long * 0.25)], taper(0.022 + (id === "arara" ? 0.008 : 0), 0.3, 0.3), {
          ref: V(0, 0, 1),
          flat: 0.35,
          seg: 24,
          radial: 12,
        }),
        mat(colors[s + 1], "fur"),
      );
      tail.add(f);
    }
    // Rabo de ave fica para trás e para baixo; sem balançar como o de cachorro.
    tail.position.y = 0.12;
  }

  addGlasses(head, h, c.parts.oculos, parts.eyeSize, parts.spread, parts.eyePhi);
  addMascotHat(head, h, c);
  if (c.parts.acessorio === "flor") addFlower(head, h, col);
  addMascotOutfit(torso, c, body, bodyH * 0.1, bodyH * 0.72, bodyH * (id === "coruja" || id === "pintinho" ? 0.82 : 0.9));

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
      tail: bird ? undefined : tail,
      jaw,
      ears: id === "gato" || id === "coelho" || id === "urso" || id === "macaco" || id === "vaca" ? ears : undefined,
      smileBase: m.sorriso,
      cheekBase: m.bochechas,
    },
  };
}

// ---------- comidas ----------

/**
 * Peças de uma comida: o grupo do corpo (que gira como cabeça), a cabeça de referência do rosto (centro e forma),
 * onde vão braços, pernas e chapéu, e (opcional) a superfície de torno para avental e lenço.
 */
type FoodShape = {
  body: THREE.Group;
  /** Centro do rosto (no grupo do corpo) e a cabeça de referência para olhos/boca. */
  faceY: number;
  faceZ?: number;
  h: Head;
  lift?: number;
  eyePhi?: number;
  mouthPhi?: number;
  eyeScale?: number;
  height: number;
  /** Ombros: altura e meia largura; pernas embaixo (meia distância). */
  armY: number;
  armX: number;
  legX: number;
  hatY: number;
  hatR: number;
  limbColor: string;
  outfit?: { body: Body; y0: number; y1: number; neck: number; bib?: number };
  /** Chapéu inclinado para a frente (pizza: topo é a borda). */
  hatZ?: number;
  /** Olho com branco (corpo escuro). */
  whiteEyes?: boolean;
  /** Ajuste do enquadramento (comida larga e baixa pede câmera mais perto). */
  frameK?: number;
};

function buildFood(c: CharacterConfig, id: string): CharacterModel {
  const m = c.morphs;
  const col = c.colors;
  const root = new THREE.Group();
  root.name = "mascote";
  const tall = 0.86 + 0.28 * m.altura;
  const wide = 0.86 + 0.3 * m.corpo;
  const torso = new THREE.Group();
  root.add(torso);
  const legH = 0.07;
  const shape = FOODS[id]?.(c, tall, wide) ?? FOODS.coxinha(c, tall, wide);
  const head = shape.body;
  head.position.y = legH;
  torso.add(head);

  const face = new THREE.Group();
  face.position.set(0, shape.faceY, shape.faceZ ?? 0);
  head.add(face);
  const parts = buildFace(face, {
    h: shape.h,
    morphs: m,
    parts: c.parts,
    colors: { ...col, olhos: "#2a1a10" },
    lidColor: shade(col.pele, 0.95).getStyle(),
    browColor: mascotBrow(c, 0.45),
    eyeScale: shape.eyeScale ?? 1.1,
    eyePhi: shape.eyePhi ?? 0.05,
    mouthPhi: shape.mouthPhi ?? -0.3,
    mouthScale: 1.4,
    skipNose: true,
    // Chocolate escuro: olho de bicho (todo escuro) some; vai olho com branco.
    toon: !shape.whiteEyes,
    lashes: 0,
    browScale: 0.7,
    surfaceLift: shape.lift ?? 0.05,
    cheekColor: "#ff6f6f",
  });

  // Bracinhos e perninhas (tom mais escuro da massa, ou da cor da xícara/copinho).
  const limb = mat(shape.limbColor, "plain", { roughness: 0.6 });
  const arm = (s: number) => {
    const pivot = new THREE.Group();
    pivot.position.set(s * shape.armX, shape.armY, 0);
    pivot.add(mesh(capsule(0.022, 0.07), limb, [0, -0.05, 0]));
    pivot.add(mesh(sphere(0.034, 24, 16), limb, [0, -0.1, 0.01], [1, 0.95, 0.9]));
    pivot.rotation.z = s * 0.6;
    head.add(pivot);
    return pivot;
  };
  const armL = arm(1);
  const armR = arm(-1);
  for (const s of [1, -1]) {
    root.add(mesh(capsule(0.022, legH * 0.7), limb, [s * shape.legX, legH * 0.55, 0]));
    root.add(mesh(sphere(0.04, 24, 16), mat(shade(shape.limbColor, 0.8).getStyle(), "rubber"), [s * shape.legX, 0.022, 0.02], [1, 0.6, 1.4]));
  }
  addGlasses(face, shape.h, c.parts.oculos, parts.eyeSize, parts.spread, parts.eyePhi);
  const hatAnchor = new THREE.Group();
  hatAnchor.position.set(0, shape.hatY, shape.hatZ ?? 0);
  head.add(hatAnchor);
  addHat(hatAnchor, { R: shape.hatR, sx: 1, sy: 1, sz: 1 }, c.parts.chapeu, col.chapeu, c.parts.chapeu === "chef" ? badgeTexture(c.logoText, col.avental, 4) : null);
  if (c.parts.acessorio === "flor") addFlower(face, shape.h, col);
  if (shape.outfit) addMascotOutfit(head, c, shape.outfit.body, shape.outfit.y0, shape.outfit.y1, shape.outfit.neck, shape.outfit.bib);

  const headY = legH + shape.faceY;
  return {
    group: root,
    kind: "mascote",
    height: legH + shape.height,
    headY,
    headR: shape.h.R * 1.15 * (shape.frameK ?? 1),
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

/** Superfície de torno com relevo de ruído (empanado, casca do pão de queijo, granulado). */
function lathe(pts: THREE.Vector2[], bump: (x: number, y: number, z: number, r: number) => number = () => 1, zs = 0.94, segU = 128) {
  return gridGeometry(
    segU,
    pts.length - 1,
    (u, v) => {
      const p = pts[Math.round(v * (pts.length - 1))];
      const a = u * Math.PI * 2 + Math.PI;
      const x = Math.sin(a);
      const z = Math.cos(a);
      const n = bump(x, p.y, z, p.x);
      return V(x * p.x * n, p.y, z * p.x * n * zs);
    },
    { wrap: true },
  );
}

const FOODS: Record<string, (c: CharacterConfig, tall: number, wide: number) => FoodShape> = {
  coxinha(c, tall, wide) {
    const col = c.colors;
    const m = c.morphs;
    const H = 0.8 * tall;
    const W = 0.2 * wide;
    const pts = profile(
      [
        [0.0, 0.0],
        [W * 1.0, 0.025],
        [W * 1.3 * (1 + 0.12 * m.barriga), H * 0.3],
        [W * 1.14, H * 0.56],
        [W * 0.6, H * 0.82],
        [W * 0.16, H * 0.97],
        [0.0, H * 1.0],
      ],
      64,
    );
    const g = new THREE.Group();
    const crust = mat(col.pele, "cloth", { roughness: 0.8, sheen: 0.5, sheenColor: new THREE.Color("#ffe2a8") });
    g.add(
      mesh(
        lathe(pts, (x, y, z, r) => {
          const q = (k: number) => vnoise(x * r * k + 11, y * k, z * r * k);
          return 1 + 0.035 * (q(28) - 0.5) + 0.022 * (q(70) - 0.5) + 0.01 * (q(150) - 0.5);
        }),
        crust,
      ),
    );
    const R = W * 1.26 * (1 + 0.12 * m.barriga);
    return {
      body: g,
      faceY: H * 0.34,
      h: { R, sx: 1, sy: 1.05, sz: 0.94 },
      eyePhi: 0.02,
      mouthPhi: -0.3,
      height: H,
      armY: H * 0.32,
      armX: W * 1.22,
      legX: W * 0.55,
      hatY: H * 0.8,
      hatR: W * 0.62,
      limbColor: shade(col.pele, 0.9).getStyle(),
      outfit: { body: makeBody(pts, 0.94, 0, 0, 1), y0: H * 0.02, y1: H * 0.22, neck: H * 0.12 },
    };
  },

  paodequeijo(c, tall, wide) {
    const col = c.colors;
    const H = 0.5 * tall;
    const W = 0.29 * wide;
    const pts = profile(
      [
        [0.0, 0.0],
        [W * 0.75, H * 0.03],
        [W * 1.0, H * 0.35],
        [W * 0.92, H * 0.7],
        [W * 0.55, H * 0.95],
        [0.0, H],
      ],
      56,
    );
    const g = new THREE.Group();
    const crust = mat(col.pele, "cloth", { roughness: 0.85, sheen: 0.6, sheenColor: new THREE.Color(col.detalhe) });
    g.add(
      mesh(
        lathe(pts, (x, y, z, r) => {
          const q = (k: number) => vnoise(x * r * k + 3, y * k, z * r * k);
          // Casca com bolhas grandes e rachadinhas.
          return 1 + 0.05 * (q(9) - 0.5) + 0.02 * (q(30) - 0.5);
        }),
        crust,
      ),
    );
    // Rachaduras claras no alto.
    const crack = mat(col.detalhe, "cloth");
    for (let k = 0; k < 5; k++) {
      const a = k * 1.26 + 0.4;
      const p = V(Math.sin(a) * W * 0.45, H * 0.93, Math.cos(a) * W * 0.45 * 0.94);
      const s = mesh(sweep([p, p.clone().multiplyScalar(0.6).setY(H * 0.98), V(0, H * 1.0, 0)], taper(0.008, 0.5, 0.3), { seg: 12, radial: 8 }), crack);
      g.add(s);
    }
    return {
      body: g,
      faceY: H * 0.46,
      h: { R: W * 0.98, sx: 1, sy: 0.85, sz: 0.94 },
      eyePhi: 0.1,
      mouthPhi: -0.28,
      eyeScale: 1.0,
      lift: 0.03,
      height: H,
      armY: H * 0.42,
      armX: W * 1.0,
      legX: W * 0.45,
      hatY: H * 0.88,
      hatR: W * 0.55,
      frameK: 0.82,
      limbColor: shade(col.pele, 0.9).getStyle(),
      outfit: { body: makeBody(pts, 0.94, 0, 0, 1), y0: H * 0.04, y1: H * 0.3, neck: H * 0.2, bib: 0.45 },
    };
  },

  brigadeiro(c, tall, wide) {
    const col = c.colors;
    const W = 0.26 * wide;
    const cupH = 0.12 * tall;
    const g = new THREE.Group();
    // Forminha de papel pregueada.
    const cupPts = profile([
      [W * 0.72, 0],
      [W * 0.82, cupH * 0.5],
      [W * 0.98, cupH],
    ]);
    const cup = mesh(
      lathe(cupPts, (x, y, z) => 1 + 0.06 * Math.abs(Math.sin(Math.atan2(x, z) * 14)), 1, 168),
      mat(col.detalhe, "cloth", { side: THREE.DoubleSide, roughness: 0.7 }),
    );
    g.add(cup);
    const ballR = W * 0.98 * (0.92 + 0.16 * tall - 0.14);
    const cy = cupH * 0.15 + ballR;
    const choco = mat(col.pele, "plain", { roughness: 0.55 });
    g.add(mesh(sphere(ballR, 64, 48), choco, [0, cy, 0], [1, 0.95, 0.95]));
    // Granulado: bastõezinhos espalhados (fora do rosto), em tons de chocolate.
    const tones = [shade(col.pele, 0.6).getStyle(), shade(col.pele, 0.85).getStyle(), shade(col.pele, 1.25).getStyle()];
    const mats = tones.map((t) => mat(t, "glossy"));
    const rod = capsule(ballR * 0.025, ballR * 0.08);
    for (let i = 0; i < 260; i++) {
      const y = 1 - (i / 259) * 1.6;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const a = i * 2.39996;
      const p = V(Math.sin(a) * r, y, Math.cos(a) * r);
      // Rosto livre: frente, entre a testa e o queixo.
      if (p.z > 0.55 && Math.abs(p.x) < 0.72 && p.y > -0.62 && p.y < 0.5) continue;
      const s = mesh(rod, mats[i % 3], [p.x * ballR * 1.005, cy + p.y * ballR * 0.95, p.z * ballR * 0.95]);
      s.lookAt(s.position.clone().add(p));
      s.rotateX(Math.PI / 2);
      s.rotateY(hash(i) * Math.PI);
      s.rotateZ(Math.PI / 2 + (hash(i * 3.3) - 0.5));
      s.castShadow = false;
      g.add(s);
    }
    const H = cy + ballR * 0.95;
    return {
      body: g,
      faceY: cy,
      h: { R: ballR, sx: 1, sy: 0.95, sz: 0.95 },
      eyePhi: 0.08,
      mouthPhi: -0.3,
      lift: 0.01,
      height: H,
      armY: cy - ballR * 0.1,
      armX: ballR * 0.97,
      legX: W * 0.4,
      hatY: cy + ballR * 0.7,
      hatR: ballR * 0.62,
      whiteEyes: true,
      limbColor: shade(col.pele, 1.1).getStyle(),
    };
  },

  sorvete(c, tall, wide) {
    const col = c.colors;
    const W = 0.2 * wide;
    const coneH = 0.32 * tall;
    const g = new THREE.Group();
    // Casquinha com xadrez de waffle (textura pintada).
    const waffle = canvasTexture(256, 256, (ctx) => {
      ctx.fillStyle = col.detalhe;
      ctx.fillRect(0, 0, 256, 256);
      ctx.strokeStyle = `#${shade(col.detalhe, 0.72).getHexString()}`;
      ctx.lineWidth = 7;
      for (let k = -256; k < 512; k += 42) {
        ctx.beginPath();
        ctx.moveTo(k, 0);
        ctx.lineTo(k + 256, 256);
        ctx.moveTo(k + 256, 0);
        ctx.lineTo(k, 256);
        ctx.stroke();
      }
    });
    if (waffle) {
      waffle.wrapS = THREE.RepeatWrapping;
      waffle.wrapT = THREE.RepeatWrapping;
      waffle.repeat.set(3, 2);
    }
    const coneGeo = new THREE.ConeGeometry(W * 1.02, coneH, 48, 8, true);
    coneGeo.rotateX(Math.PI);
    const cone = mesh(coneGeo, mat(waffle ? "#ffffff" : col.detalhe, "plain", { map: waffle ?? undefined, roughness: 0.8, side: THREE.DoubleSide }), [0, coneH / 2, 0]);
    g.add(cone);
    const scoopR = W * 1.3;
    const cy = coneH + scoopR * 0.62;
    const cream = mat(col.pele, "skin", { roughness: 0.5, sheen: 0.4, clearcoat: 0.15 });
    g.add(mesh(sphere(scoopR, 64, 48), cream, [0, cy, 0], [1, 0.92, 0.95]));
    // Barrado de sorvete escorrendo na borda da casquinha.
    const drip = gridGeometry(96, 6, (u, v) => {
      const a = u * Math.PI * 2 + Math.PI;
      const wob = 0.5 + 0.5 * Math.sin(a * 7) * Math.sin(a * 3 + 1);
      const y = coneH - 0.005 - v * (0.03 + 0.04 * wob * wob);
      const r = W * 1.1 * (1 - v * 0.15) + 0.004;
      return V(Math.sin(a) * r, y, Math.cos(a) * r);
    }, { wrap: true });
    g.add(mesh(drip, cream));
    const lip = mesh(smoothNormals(new THREE.TorusGeometry(W * 1.06, W * 0.12, 16, 64)), cream, [0, coneH + 0.004, 0]);
    lip.rotation.x = Math.PI / 2;
    g.add(lip);
    const cherry = mat("#c81e3a", "glossy");
    g.add(mesh(sphere(scoopR * 0.17, 28, 20), cherry, [0, cy + scoopR * 0.95, 0]));
    g.add(mesh(sweep([V(0, cy + scoopR * 1.08, 0), V(0.01, cy + scoopR * 1.22, -0.005), V(0.03, cy + scoopR * 1.3, -0.01)], () => 0.004, { radial: 6, seg: 10 }), mat("#4b6b2a", "plain")));
    return {
      body: g,
      faceY: cy,
      h: { R: scoopR, sx: 1, sy: 0.92, sz: 0.95 },
      eyePhi: 0.08,
      mouthPhi: -0.3,
      lift: 0.01,
      height: cy + scoopR * 1.05,
      armY: coneH + 0.01,
      armX: W * 1.0,
      legX: W * 0.3,
      hatY: cy + scoopR * 0.55,
      hatR: scoopR * 0.8,
      limbColor: shade(col.detalhe, 0.9).getStyle(),
    };
  },

  cafe(c, tall, wide) {
    const col = c.colors;
    const W = 0.26 * wide;
    const H = 0.44 * tall;
    const g = new THREE.Group();
    const pts = profile([
      [W * 0.78, 0],
      [W * 0.86, H * 0.08],
      [W * 0.97, H * 0.6],
      [W * 1.0, H * 0.97],
      [W * 1.02, H],
    ]);
    const cupM = mat(col.pele, "glossy", { roughness: 0.25, clearcoat: 0.6 });
    g.add(mesh(lathe([new THREE.Vector2(0.0005, 0), ...pts], undefined, 1, 96), cupM));
    // Borda grossa e o café com espuma por dentro.
    const rim = mesh(smoothNormals(new THREE.TorusGeometry(W * 1.0, W * 0.05, 16, 64)), cupM, [0, H, 0]);
    rim.rotation.x = Math.PI / 2;
    g.add(rim);
    const coffee = mesh(new THREE.CircleGeometry(W * 0.97, 48), mat(col.detalhe, "glossy", { roughness: 0.2 }), [0, H * 0.94, 0]);
    coffee.rotation.x = -Math.PI / 2;
    g.add(coffee);
    const foam = mat(mix(col.detalhe, "#ffffff", 0.75), "cloth");
    const heart = mesh(sphere(W * 0.3, 24, 16), foam, [0, H * 0.945, 0], [1, 0.08, 0.8]);
    g.add(heart);
    // Alça.
    const handle = mesh(smoothNormals(new THREE.TorusGeometry(W * 0.32, W * 0.08, 16, 40, Math.PI * 1.25)), cupM, [W * 1.08, H * 0.52, 0]);
    handle.rotation.z = -Math.PI * 0.62;
    g.add(handle);
    // Faixa da marca na xícara (bordado vira estampa).
    const ink = col.avental;
    const band = mesh(
      gridGeometry(64, 2, (u, v) => {
        const a = (u - 0.5) * 1.6;
        const y = H * (0.16 + v * 0.1);
        const r = W * (0.88 + 0.12 * ((y / H - 0.08) / 0.52)) * 1.012;
        return V(Math.sin(a) * r, y, Math.cos(a) * r);
      }),
      decalMaterial(badgeTexture(c.logoText ?? "", ink, 4.2, mix(col.pele, "#ffffff", 0.2)) ?? new THREE.Texture()),
    );
    if (c.logoText) g.add(band);
    return {
      body: g,
      faceY: H * 0.56,
      h: { R: W * 0.98, sx: 1, sy: 0.75, sz: 1.0 },
      eyePhi: 0.12,
      mouthPhi: -0.32,
      lift: 0.0,
      eyeScale: 1.0,
      height: H * 1.02,
      armY: H * 0.5,
      armX: W * 0.97,
      legX: W * 0.42,
      hatY: H - W * 0.85 * 0.45,
      hatR: W * 0.85,
      frameK: 0.85,
      limbColor: shade(col.pele, 0.85).getStyle(),
    };
  },

  acai(c, tall, wide) {
    const col = c.colors;
    const W = 0.25 * wide;
    const H = 0.42 * tall;
    const g = new THREE.Group();
    const pts = profile([
      [W * 0.72, 0],
      [W * 0.8, H * 0.1],
      [W * 0.96, H * 0.8],
      [W * 1.0, H],
    ]);
    const cupM = mat("#fbf7f2", "glossy", { roughness: 0.35 });
    g.add(mesh(lathe([new THREE.Vector2(0.0005, 0), ...pts], undefined, 1, 96), cupM));
    // Faixa roxa do copo e o açaí em cúpula por cima.
    const stripe = mat(col.pele, "glossy");
    g.add(mesh(lathe(profile([[W * 0.79, H * 0.06], [W * 0.82, H * 0.17]], 4).map((p) => p.clone().setX(p.x * 1.012)), undefined, 1, 96), stripe));
    const purple = mat(col.pele, "skin", { roughness: 0.45, clearcoat: 0.2 });
    g.add(mesh(sphere(W * 1.0, 48, 24, ), purple, [0, H * 0.98, 0], [1, 0.38, 1]));
    // Coberturas: banana em rodelas e granola.
    const banana = mat(col.detalhe, "skin", { roughness: 0.6 });
    for (let k = 0; k < 5; k++) {
      const a = k * 1.25 + 0.3;
      const s = mesh(new THREE.CylinderGeometry(W * 0.17, W * 0.17, W * 0.05, 24), banana, [Math.sin(a) * W * 0.5, H * 0.98 + W * 0.3, Math.cos(a) * W * 0.5 - W * 0.05]);
      s.rotation.set(0.35 * Math.cos(a), 0, -0.35 * Math.sin(a));
      g.add(s);
    }
    const granola = mat("#b5803f", "cloth");
    for (let k = 0; k < 18; k++) {
      const a = k * 2.4;
      const r = W * (0.2 + 0.6 * hash(k));
      g.add(mesh(sphere(W * 0.05, 10, 8), granola, [Math.sin(a) * r, H * 0.98 + W * (0.36 - 0.25 * (r / W) ** 2), Math.cos(a) * r]));
    }
    return {
      body: g,
      faceY: H * 0.52,
      h: { R: W * 0.95, sx: 1, sy: 0.75, sz: 1.0 },
      eyePhi: 0.12,
      mouthPhi: -0.32,
      lift: 0.0,
      eyeScale: 1.0,
      height: H + W * 0.42,
      armY: H * 0.5,
      armX: W * 0.92,
      legX: W * 0.4,
      hatY: H + W * 0.2,
      hatR: W * 0.85,
      frameK: 0.85,
      limbColor: mix(col.pele, "#ffffff", 0.2),
    };
  },

  hamburguer(c, tall, wide) {
    const col = c.colors;
    const W = 0.3 * wide;
    const k = tall;
    const g = new THREE.Group();
    const bun = mat(col.pele, "cloth", { roughness: 0.55, sheen: 0.5, sheenColor: new THREE.Color("#ffd9a0"), clearcoat: 0.2 });
    // Pão de baixo, carne, queijo, alface e pão de cima (cúpula alta, onde vai o rosto).
    g.add(mesh(lathe(profile([[0.0005, 0], [W * 0.92, 0.004 * k], [W * 1.02, 0.035 * k], [W * 0.98, 0.07 * k], [0.0005, 0.075 * k]], 20), undefined, 1, 96), bun));
    const patty = mat(col.detalhe, "cloth", { roughness: 0.9 });
    g.add(mesh(lathe(profile([[0.0005, 0.07 * k], [W * 1.04, 0.072 * k], [W * 1.1, 0.1 * k], [W * 1.04, 0.13 * k], [0.0005, 0.132 * k]], 12), (x, y, z) => 1 + 0.03 * (vnoise(x * 20, y * 40, z * 20) - 0.5), 1, 96), patty));
    const cheese = mat("#f7c531", "glossy", { roughness: 0.35, side: THREE.DoubleSide });
    const cheeseGeo = gridGeometry(32, 32, (u, v) => {
      const x = (u - 0.5) * 2 * W * 0.98;
      const z = (v - 0.5) * 2 * W * 0.98;
      const d = Math.max(0, Math.hypot(x, z) - W * 0.95);
      return V(x, 0.137 * k - Math.min(d, 0.07) * 1.3, z);
    }, { flip: true });
    const slice = mesh(cheeseGeo, cheese);
    slice.rotation.y = Math.PI / 4;
    g.add(slice);
    const lettuce = mat("#5fb34a", "cloth", { side: THREE.DoubleSide });
    g.add(
      mesh(
        gridGeometry(128, 3, (u, v) => {
          const a = u * Math.PI * 2;
          const r = W * (1.0 + 0.12 * v) + Math.sin(a * 11) * 0.008 * v;
          return V(Math.sin(a) * r, 0.148 * k - v * 0.02 + Math.sin(a * 9) * 0.006 * v, Math.cos(a) * r);
        }, { wrap: true }),
        lettuce,
      ),
    );
    const topY = 0.15 * k;
    const topH = 0.36 * k;
    const pts = profile([[W * 1.04, 0], [W * 1.06, topH * 0.2], [W * 0.95, topH * 0.55], [W * 0.6, topH * 0.88], [0.0, topH]], 40);
    const top = new THREE.Group();
    top.position.y = topY;
    top.add(mesh(lathe([new THREE.Vector2(0.0005, 0), ...pts], undefined, 1, 96), bun));
    // Gergelim no alto (fora do rosto).
    const seed = mat("#fff3d2", "glossy");
    for (let i = 0; i < 26; i++) {
      const y = 1 - (i / 25) * 0.8;
      const a = i * 2.39996;
      const rr = Math.sqrt(1 - y * y);
      const yy = topH * (0.55 + 0.45 * y);
      const r = (pts.find((p) => p.y >= yy)?.x ?? W * 0.5) * 1.0;
      const pos = V(Math.sin(a) * r * Math.min(1, rr * 2), yy, Math.cos(a) * r * Math.min(1, rr * 2));
      if (pos.z > W * 0.45 && pos.y < topH * 0.78) continue;
      const s = mesh(sphere(W * 0.04, 10, 8), seed, pos.toArray() as [number, number, number], [0.55, 0.35, 1]);
      s.lookAt(pos.clone().multiplyScalar(2));
      s.castShadow = false;
      top.add(s);
    }
    g.add(top);
    const H = topY + topH;
    return {
      body: g,
      faceY: topY + topH * 0.36,
      faceZ: 0,
      h: { R: W * 0.98, sx: 1.04, sy: topH / W / 1.4, sz: 1.0 },
      eyePhi: 0.32,
      mouthPhi: -0.12,
      lift: 0.02,
      eyeScale: 0.95,
      height: H,
      armY: 0.11 * k,
      armX: W * 1.08,
      legX: W * 0.45,
      hatY: H - topH * 0.2,
      hatR: W * 0.62,
      frameK: 0.8,
      limbColor: shade(col.pele, 0.85).getStyle(),
    };
  },

  pizza(c, tall, wide) {
    const col = c.colors;
    const W = 0.25 * wide;
    const H = 0.48 * tall;
    const T = 0.06;
    const g = new THREE.Group();
    // Fatia em pé: ponta para baixo, borda (crosta) em cima. Triângulo arredondado extrudado.
    const s = new THREE.Shape();
    s.moveTo(0, 0.02);
    s.quadraticCurveTo(-0.012, 0, -0.03, 0.04);
    s.lineTo(-W, H - 0.02);
    s.quadraticCurveTo(0, H + 0.04, W, H - 0.02);
    s.lineTo(0.03, 0.04);
    s.quadraticCurveTo(0.012, 0, 0, 0.02);
    const geo = new THREE.ExtrudeGeometry(s, { depth: T, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 4, curveSegments: 24 });
    geo.translate(0, 0, -T / 2);
    const cheese = mat(col.pele, "skin", { roughness: 0.45, sheen: 0.3, clearcoat: 0.25 });
    g.add(mesh(geo, cheese));
    const crust = mat(mix(col.pele, "#b8742c", 0.7), "cloth", { roughness: 0.8 });
    const crustPts: THREE.Vector3[] = [];
    for (let k = 0; k <= 20; k++) {
      const u = k / 20;
      const x = lerp(-W * 1.04, W * 1.04, u);
      crustPts.push(V(x, H - 0.02 + 0.06 * (1 - (2 * u - 1) ** 2) - 0.004, 0));
    }
    g.add(mesh(sweep(crustPts, (t) => 0.05 * (0.75 + 0.25 * Math.sin(t * Math.PI)), { ref: V(0, 0, 1), flat: 1, seg: 40 }), crust));
    // Pepperoni (fora do rosto) e pingos de queijo derretido.
    const pep = mat(col.detalhe, "glossy", { roughness: 0.45 });
    for (const [x, y, r] of [
      [-0.6, 0.84, 0.05],
      [0.62, 0.83, 0.045],
      [0.05, 0.22, 0.032],
      [-0.12, 0.1, 0.022],
    ] as const) {
      const p = mesh(new THREE.CylinderGeometry(r, r, 0.012, 28), pep, [x * W, y * H, T / 2 + 0.012]);
      p.rotation.x = Math.PI / 2;
      g.add(p);
    }
    for (const [x, y] of [
      [-0.62, 0.62],
      [0.5, 0.5],
    ] as const)
      g.add(mesh(capsule(0.016, 0.05), cheese, [x * W * 0.82, y * H, T / 2 - 0.004]));
    return {
      body: g,
      faceY: H * 0.6,
      // Cabeça achatada logo atrás da face da fatia: o rosto fica quase plano, rente ao queijo.
      faceZ: T / 2 + 0.012 - W * 0.92 * 0.3 * 0.9,
      h: { R: W * 0.92, sx: 1, sy: 1, sz: 0.3 },
      eyePhi: 0.12,
      mouthPhi: -0.36,
      lift: 0.06,
      eyeScale: 1.05,
      height: H + 0.06,
      armY: H * 0.55,
      armX: W * 0.58,
      legX: 0.035,
      hatY: H + 0.03,
      hatR: W * 0.62,
      hatZ: 0,
      limbColor: mix(col.pele, "#b8742c", 0.55),
    };
  },
};
