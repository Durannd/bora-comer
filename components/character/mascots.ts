// Mascotes procedurais (frente D8): bichos e comidas no mesmo estilo 3D fofo do boneco, com o mesmo rosto
// (olhos, sobrancelhas, boca que abre) de rig-parts.ts. Lógica pura de cena.
import * as THREE from "three";
import type { CharacterConfig } from "@/convex/lib/contracts/character";
import { lerp, smooth, vnoise, shade, mat, mesh, sphere, capsule, smoothNormals, profile, gridGeometry, sweep, taper, canvasTexture, place, headGeometry, buildFace, lock, addGlasses, addHat, addFlower, makeBody, bodyGeometry, bodyPatch, apronSurface, apronTexture, badgeTexture, decalMaterial, type CharacterModel, type Head, type Body, type ApronOpts } from "./rig-parts";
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

export function buildMascote(c: CharacterConfig): CharacterModel {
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

