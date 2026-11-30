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
import { baseModelOf, normalizeConfig, type Expression } from "@/convex/lib/characterCatalog";
import type { CharacterConfig } from "@/convex/lib/contracts/character";
import { proceduralFace } from "@/convex/lib/characterFace";
import { headFromBone } from "@/convex/lib/characterFraming";
import { bindMorphs, morphWeights, mouthRigOf, shapesFromOpen, type MorphName } from "@/convex/lib/characterMouth";
import { buildMascote } from "./mascots";
import { onHead, clamp, lerp, smooth, hash, shade, mix, mat, mesh, sphere, capsule, smoothNormals, profile, gridGeometry, sweep, taper, place, headGeometry, LOW_OPEN, LOW_HAPPY, LOW_CLOSED, buildFace, faceShape, hairMaterial, curlyMaterial, addHair, beardShell, addGlasses, addHat, addFlower, addPencil, makeBody, bodyGeometry, bodyPatch, apronSurface, apronTexture, badgeTexture, decalMaterial, type ExpressionWeights, type Pose, type CharacterModel, type Head, type ApronOpts } from "./rig-parts";

export type { CharacterModel, ExpressionWeights, Pose } from "./rig-parts";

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

  if (c.parts.acessorio === "lenco") {
    // Lenço no pescoço: faixa em volta da gola e a ponta caindo na frente.
    const cloth = mat(col.avental, "cloth", { side: THREE.DoubleSide });
    const ring = mesh(smoothNormals(new THREE.TorusGeometry(neckR * 1.42, 0.017, 14, 48)), cloth, [0, torsoH * 1.0, 0]);
    ring.rotation.x = Math.PI / 2 - 0.12;
    torso.add(ring);
    const tip = mesh(new THREE.ConeGeometry(0.045, 0.085, 3), cloth);
    tip.position.copy(body.at(0, torsoH * 0.9, 0.018));
    tip.rotation.set(-0.15, 0, Math.PI);
    tip.scale.set(1, 1, 0.25);
    torso.add(tip);
  }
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
    // Cabelo que cai por cima das orelhas (chanel, longos): a orelha fica escondida (não atravessa o cabelo).
    if (["chanel", "franja", "longo", "longoFranja", "ondulado"].includes(c.parts.cabelo)) ear.visible = false;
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
  const bulky = ["topete", "black", "blackFaixa", "cacheado", "crespo", "coque", "coqueSamurai", "curto", "pixie", "undercut", "moicano", "degrade", "raboAlto"].includes(hair);
  addHair(head, h, hat !== "nenhum" && bulky ? "sobChapeu" : hair, hairCol, col);

  // Barba.
  const beard = c.parts.barba;
  if (beard === "cheia" || beard === "rala" || beard === "curta") {
    const bm =
      beard === "rala"
        ? mat(mix(col.pele, col.cabelo, 0.5), "skin", { transparent: true, opacity: 0.6, depthWrite: false, roughness: 0.9 })
        : mat(col.cabelo, "hair", { roughness: 0.7 });
    head.add(mesh(beardShell(h, beard === "rala" ? 0.004 : beard === "curta" ? 0.022 : 0.05, beard !== "rala", face.mouthPhi), beard === "rala" ? bm : curlyMaterial(col.cabelo)));
  }
  if (beard === "bigodao") {
    // Bigodão: volumoso, com as pontas enroladas para cima.
    for (const s of [1, -1]) {
      const g = new THREE.Group();
      place(g, h, 0, face.mouthPhi + 0.13, R * 0.025);
      const w = R * 0.26;
      g.add(
        mesh(
          sweep(
            [
              new THREE.Vector3(s * w * 0.02, 0, 0),
              new THREE.Vector3(s * w * 0.4, w * 0.02, -w * 0.02),
              new THREE.Vector3(s * w * 0.85, -w * 0.12, -w * 0.12),
              new THREE.Vector3(s * w * 1.1, w * 0.05, -w * 0.2),
              new THREE.Vector3(s * w * 1.02, w * 0.22, -w * 0.18),
            ],
            taper(R * 0.075, 0.3, 0.15),
            { flat: 0.6, radial: 12, seg: 40 },
          ),
          hairCol,
        ),
      );
      head.add(g);
    }
  }
  if (beard === "bigode" || beard === "cavanhaque" || beard === "cheia" || beard === "curta") {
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
  let chin: { obj: THREE.Object3D; drop: number } | undefined;
  if (beard === "cavanhaque") {
    // Cavanhaque: tufo moldado no queixo + fios finos que descem dos cantos do bigode até ele. Fica num grupo
    // que desce com a boca aberta (acompanha o queixo na fala).
    const goatee = new THREE.Group();
    head.add(goatee);
    const mp = face.mouthPhi;
    const patch = gridGeometry(24, 14, (u, v) => {
      const th = (u - 0.5) * 0.5 * (1 - 0.35 * v);
      const ph = lerp(mp - 0.62, mp - 0.13, v);
      const { p, n } = onHead(h, th, ph);
      const edge = (1 - smooth(0.75, 1, Math.abs(u - 0.5) * 2)) * (1 - smooth(0.85, 1, v) * 0.7);
      return p.addScaledVector(n, R * (0.006 + 0.045 * edge * (0.6 + 0.4 * Math.sin(v * Math.PI))));
    });
    goatee.add(mesh(patch, curlyMaterial(col.cabelo)));
    for (const s of [1, -1]) {
      const pts = [onHead(h, s * 0.2, mp + 0.06, R * 0.03).p, onHead(h, s * 0.23, mp - 0.08, R * 0.025).p, onHead(h, s * 0.2, mp - 0.24, R * 0.025).p, onHead(h, s * 0.12, mp - 0.36, R * 0.03).p];
      goatee.add(mesh(sweep(pts, taper(R * 0.028, 0.5, 0.5), { radial: 8, seg: 20 }), hairCol));
    }
    chin = { obj: goatee, drop: 0.07 };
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
      chin,
    },
  };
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
const AXIS_Z = new THREE.Vector3(0, 0, 1);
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

    // (D8) Rosto pela mesma lógica do kit e do GLB: formas de boca com peso, trilha de atuação e expressões.
    const f = proceduralFace({
      feliz: w.feliz,
      surpreso: w.surpreso,
      piscadinha: w.piscadinha,
      mouth: pose.mouthShapes ?? (open > 0.02 ? shapesFromOpen(open, t) : undefined),
      open,
      upper: pose.upper,
      blink: pose.blink ?? blink,
      smileBase: hd.smileBase,
      look: { x: lookX, y: lookY },
    });
    hd.eyes.forEach((eye, i) => {
      const closed = f.lids[i] ?? 0;
      const base = (eye.userData.baseScale as THREE.Vector3 | undefined) ?? (eye.userData.baseScale = eye.scale.clone());
      if (hd.lids) {
        eye.scale.set(base.x * (1 + f.wideEyes * 0.08), base.y * (1 + f.wideEyes * 0.12), base.z * (1 - closed * 0.12));
        const lid = hd.lids[i];
        lid.obj.rotation.x = lerp(lid.open - f.wideEyes * 0.25 + f.happyEyes * 0.12, lid.closed, clamp(closed));
        if (lid.low) lid.low.rotation.x = lerp(lerp(LOW_OPEN, LOW_HAPPY, f.happyEyes), LOW_CLOSED, clamp(closed));
        if (lid.glints) lid.glints.visible = closed < 0.55;
      } else {
        const sy = Math.max(0.06, (1 - closed) * (1 - f.happyEyes * 0.3) * (1 + f.wideEyes * 0.18));
        eye.scale.set(base.x * (1 + f.wideEyes * 0.1), base.y * sy, base.z);
      }
      const iris = hd.irises?.[i];
      if (iris && hd.irisShift) {
        const base0 = (iris.userData.base as THREE.Vector3 | undefined) ?? (iris.userData.base = iris.position.clone());
        iris.position.set(base0.x + f.look.x * hd.irisShift * 1.2, base0.y + f.look.y * hd.irisShift * 0.8, base0.z);
      }
    });
    hd.brows.forEach((brow, i) => {
      const base = brow.userData.base as THREE.Vector3;
      const up = brow.userData.up as THREE.Vector3;
      const side = brow.userData.side as number;
      const R = (brow.userData.R as number | undefined) ?? 0.2;
      const b = f.brows[side > 0 ? 0 : 1] ?? f.brows[i];
      brow.position.copy(base).addScaledVector(up, b.lift * R);
      const inward = brow.userData.inward as THREE.Vector3 | undefined;
      if (inward) brow.position.addScaledVector(inward, b.inward * R);
      const q0 = brow.userData.quat as THREE.Quaternion | undefined;
      if (q0) brow.quaternion.copy(q0).multiply(tmpQ.setFromAxisAngle(AXIS_Z, side * b.tilt));
      else brow.rotation.z = side * b.tilt;
    });

    const roundMouth = f.round > 0.5;
    hd.smile.visible = f.open < 0.07;
    hd.smile.scale.set((0.75 + f.smile * 0.45) * f.wide, 0.4 + f.smile * 1.0, 1);
    hd.mouth.visible = f.open >= 0.07 && !roundMouth;
    hd.mouth.scale.set(f.wide * (1 + f.smile * 0.25), 0.1 + f.open * 1.3, 1);
    const teeth = hd.mouth.getObjectByName("teeth");
    if (teeth) teeth.visible = f.teeth > 0.3;
    if (hd.mouthO) {
      hd.mouthO.visible = f.open >= 0.07 && roundMouth;
      hd.mouthO.scale.set(0.55 + f.open * 0.45, 0.5 + f.open * 0.75, 0.3);
    }
    if (hd.chin) hd.chin.obj.position.y = -f.open * hd.chin.drop * (model.headR ?? 0.2);
    if (hd.jaw) {
      hd.jaw.obj.rotation.x = f.open * hd.jaw.angle;
      // Bico: o de cima sobe um tico e o de baixo desce, para a abertura aparecer de frente.
      const y0 = (hd.jaw.obj.userData.y0 as number | undefined) ?? (hd.jaw.obj.userData.y0 = hd.jaw.obj.position.y);
      hd.jaw.obj.position.y = y0 - f.open * (hd.jaw.drop ?? 0);
      if (hd.jaw.upper) hd.jaw.upper.rotation.x = -f.open * 0.22;
    }
    hd.ears?.forEach((ear, i) => {
      const base = (ear.userData.baseRot as THREE.Euler | undefined) ?? (ear.userData.baseRot = ear.rotation.clone());
      const side = i === 0 ? 1 : -1;
      const b = f.brows[i] ?? f.brows[0];
      ear.rotation.set(base.x - b.lift * 2.2, base.y, base.z + side * (Math.sin(t * 1.3 + i) * 0.03 - b.lift * 0.8));
    });
    const cheek = clamp(hd.cheekBase * 0.6 + f.blush);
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
