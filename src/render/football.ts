import * as THREE from 'three';
import { goals, pot, slate } from '../maps/football';
import { garden, layout } from '../maps/garden';
import type { BallView } from '../net/ball';
import { BALL_RADIUS } from '../sim/football';
import { softBall } from './craft';
import type { LawnPatch } from './lawnMap';
import { board, craft, lathe, shaded, stand } from './joinery';
import { markLoose } from './loose';
import { plants } from './plants';
import { FONT } from './palette';
import { quality } from './quality';
import { finish, plain, surface } from './surface';
import { contactShadow, seededRandom } from './textures';

/** De voetbal, de twee omgevallen bloempotten en het krijtbord. Plek en botsvorm van de laatste twee komen uit src/maps/football.ts. */

const { clamp, lerp, smoothstep } = THREE.MathUtils;
const isRich = () => quality().detail > 0.5;

/** Op het veldje is het gras korter, en in het midden en voor de potten is het platgetrapt. */
export function pitchPatches(): LawnPatch[] {
  const { x, z, length, width } = layout.pitch;
  const worn = (atX: number, r: number): LawnPatch => ({ area: { kind: 'circle', x: atX, z, r }, height: 0.017, density: 0.62, dryness: 0.55, soft: 0.28 });
  return [
    { area: { kind: 'box', x, z, halfW: length / 2, halfD: width / 2 }, height: 0.026, soft: 0.25 },
    worn(x, 0.16), ...goals.map((goal) => worn(goal.x + Math.sin(goal.turn) * 0.2, 0.16)),
  ];
}

// --- De potten ---

function pottery(): THREE.BufferGeometry {
  const { mouth, foot, length, wall } = pot;
  const collar = 0.105;
  const slope = (y: number) => lerp(foot, mouth - 0.034, y / (length - collar));
  // Van de bodem langs de buitenkant omhoog, over de dikke rand, en vanbinnen weer omlaag.
  const outside = [[0, 0.004], [foot - 0.03, 0.004], [foot - 0.022, 0], [foot - 0.006, 0], [foot, 0.007], [slope(0.2), 0.2], [slope(length - collar - 0.012), length - collar - 0.012], [slope(length - collar), length - collar], [mouth - 0.026, length - collar + 0.001], [mouth - 0.01, length - collar + 0.003], [mouth - 0.002, length - collar + 0.012], [mouth, length - 0.03], [mouth - 0.002, length - 0.011], [mouth - 0.012, length - 0.001], [mouth - 0.026, length], [mouth - wall + 0.004, length - 0.006], [mouth - wall, length - 0.016]] as const;
  const inside = [[slope(length - collar) - 0.026, length - collar - 0.02], [slope(0.3) - 0.03, 0.3], [slope(0.1) - 0.03, 0.1]] as const;
  const shape = lathe([...outside, ...inside], isRich() ? 64 : 28);
  const random = seededRandom(58);
  const spots = Array.from({ length: 9 }, () => ({ angle: random() * 6.28, y: random() * length, r: 0.05 + random() * 0.09, green: random() < 0.4 }));
  const deep = outside.length;
  const { position } = shape.attributes;
  let i = 0;
  return shaded(shape, (x, y, z) => {
    const row = i++ % (outside.length + inside.length);
    // Met de hand gedraaid, dus met flauwe ringen.
    const tone = new THREE.Color().setScalar(row >= deep ? lerp(0.34, 0.8, y / length) : 0.97 + 0.05 * Math.sin(y * 70));
    const [angle, r] = [Math.atan2(z, x), Math.hypot(x, z)];
    if (row >= deep || !position) return tone;
    for (const spot of spots) {
      const away = Math.hypot(Math.atan2(Math.sin(angle - spot.angle), Math.cos(angle - spot.angle)) * r, y - spot.y);
      // Witte kalk en groene aanslag, zoals op elke pot die een winter buiten stond.
      tone.lerp(spot.green ? new THREE.Color(0.55, 0.62, 0.42) : new THREE.Color(1.22, 1.3, 1.36), 0.5 * (1 - smoothstep(away, spot.r * 0.3, spot.r)));
    }
    return tone;
  });
}

/** Oude potgrond achter in de pot, die er een beetje uit gezakt is. */
function soil(): THREE.BufferGeometry {
  const { foot, hollow, length } = pot;
  const long = length - hollow - 0.02;
  return softBall(1, isRich() ? 5 : 3, (point) => {
    const lump = 1 + 0.05 * Math.sin(point.x * 7 + point.y * 5) + 0.04 * Math.sin(point.y * 11 + point.z * 3);
    point.set(point.x * (foot + 0.02) * lump, point.y * (foot + 0.015) * lump, point.z * long * (point.y < 0 ? 1.2 : 0.75) * lump);
    // De bovenkant ligt binnen de wand, de onderkant plat op de bodem.
    const wide = Math.hypot(point.x, point.y);
    if (wide > foot - 0.012) point.multiply(new THREE.Vector3((foot - 0.012) / wide, (foot - 0.012) / wide, 1));
    point.z = Math.max(point.z, -0.015);
  });
}

function goalPosts(): THREE.Group {
  const root = new THREE.Group();
  const clay = surface('terracotta', { vertexColors: true, grime: 0.55, side: THREE.DoubleSide });
  const [shape, heap] = [pottery(), soil()];
  goals.forEach((goal, i) => {
    const { root: thing, add } = craft('omgevallen bloempot');
    // Hij rust op zijn zijkant, dus de as loopt schuin omlaag naar de bodem.
    const lying = new THREE.Group();
    lying.position.set(0, pot.mouth, 0);
    lying.rotation.x = -Math.asin((pot.mouth - pot.foot) / pot.length);
    const body = add(shape, clay, 0, 0, -pot.length);
    body.rotation.set(Math.PI / 2, 0, 0);
    // Elke pot is anders uitgerold.
    body.rotateY(1.1 + i * 2.6);
    const earth = add(heap, surface('aarde'), 0, 0, -pot.length + 0.03);
    // Het gat in de bodem.
    const hole = add(new THREE.CircleGeometry(0.024, 14).rotateY(Math.PI), plain('#1b1410', 0.95), 0, 0, -pot.length - 0.0045 + 0.0002);
    hole.castShadow = false;
    lying.add(body, earth, hole);
    thing.add(lying);
    root.add(stand(thing, goal, garden.terrain(goal.x, goal.z)));
  });
  // Wat er nog in de pot groeide, is naar het licht toe gegroeid. En er ligt een schep aarde in het gras.
  const random = seededRandom(91);
  const crumbs = goals.flatMap((goal) => Array.from({ length: isRich() ? 26 : 9 }, () => {
    const [out, aside, size] = [-0.3 + random() * 0.55, (random() - 0.5) * 0.42, 0.004 + random() ** 2 * 0.012];
    const [sin, cos] = [Math.sin(goal.turn), Math.cos(goal.turn)];
    const [x, z] = [goal.x + sin * out + cos * aside, goal.z + cos * out - sin * aside];
    return { x, z, size, y: garden.terrain(x, z) + (out < 0 ? pot.wall : 0) + size * 0.4 };
  }));
  const loose = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), plain('#4a3626', 0.95), crumbs.length);
  loose.name = 'omgevallen bloempot';
  loose.receiveShadow = true;
  const place = new THREE.Object3D();
  crumbs.forEach(({ x, y, z, size }, i) => {
    place.position.set(x, y, z);
    place.rotation.set(random() * 6, random() * 6, random() * 6);
    place.scale.set(size, size * 0.7, size * 1.2);
    place.updateMatrix();
    loose.setMatrixAt(i, place.matrix);
  });
  const sprigs = goals.flatMap((goal) => [-1, 0, 1].map((side) => {
    const [back, aside] = [-pot.length - 0.05, side * 0.17];
    const [sin, cos] = [Math.sin(goal.turn), Math.cos(goal.turn)];
    const [x, z] = [goal.x + sin * back + cos * aside, goal.z + cos * back - sin * aside];
    return { at: new THREE.Vector3(x, garden.terrain(x, z), z), size: 0.55 + random() * 0.4, spin: random() * 6 };
  }));
  root.add(loose, markLoose(plants('grasrand', sprigs), 'leaves'));
  return root;
}

// --- Het krijtbord ---

const CHALK = '#ece7da';

/** Een bord met krijt. Wat er eerder stond, zie je nog als een veeg. */
export class ScoreBoard {
  readonly root: THREE.Group;
  private readonly canvas = document.createElement('canvas');
  private readonly texture: THREE.CanvasTexture;
  private shown = '';

  constructor() {
    const [w, h] = [slate.width - 0.07, slate.height - 0.15];
    this.canvas.width = isRich() ? 512 : 256;
    this.canvas.height = Math.round((this.canvas.width * h) / w);
    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 8;
    this.root = this.build(w, h);
    this.write(0, 0);
    if (document.fonts) void document.fonts.load('700 20px Fredoka').then(() => this.redraw(), () => {});
  }

  private left = 0;
  private right = 0;

  write(left: number, right: number): void {
    const key = `${left} ${right}`;
    if (key === this.shown) return;
    this.shown = key;
    [this.left, this.right] = [left, right];
    this.redraw();
  }

  private redraw(): void {
    const { width: w, height: h } = this.canvas;
    const ctx = this.canvas.getContext('2d')!;
    const random = seededRandom(400 + this.left * 7 + this.right * 13);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#2c312e';
    ctx.fillRect(0, 0, w, h);
    // Vegen van de wisser.
    ctx.strokeStyle = CHALK;
    ctx.lineCap = 'round';
    for (let i = 0; i < 26; i++) {
      ctx.globalAlpha = 0.012 + random() * 0.03;
      ctx.lineWidth = w * (0.03 + random() * 0.09);
      const [x, y] = [w * random(), h * (0.15 + random() * 0.75)];
      ctx.beginPath();
      ctx.moveTo(x - w * 0.3, y + h * 0.05 * random());
      ctx.quadraticCurveTo(x, y - h * 0.08 * random(), x + w * 0.3, y);
      ctx.stroke();
    }
    this.pot(ctx, w * 0.27, h * 0.22, -1, random);
    this.pot(ctx, w * 0.73, h * 0.22, 1, random);
    this.line(ctx, [[w * 0.5, h * 0.12], [w * 0.505, h * 0.5], [w * 0.497, h * 0.9]], random);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = CHALK;
    [this.left, this.right].forEach((count, i) => {
      ctx.save();
      ctx.translate(w * (i ? 0.745 : 0.255), h * 0.64);
      ctx.rotate((random() - 0.5) * 0.09);
      ctx.font = `700 ${h * (count > 9 ? 0.4 : 0.54)}px ${FONT}`;
      // Krijt dekt nooit helemaal: een paar dunne lagen die net niet op elkaar liggen.
      for (let layer = 0; layer < 3; layer++) {
        ctx.globalAlpha = 0.42;
        ctx.fillText(String(count), (random() - 0.5) * w * 0.012, (random() - 0.5) * w * 0.012);
      }
      ctx.restore();
    });
    // De korrel van de lei komt door het krijt heen.
    ctx.fillStyle = '#2c312e';
    for (let i = 0; i < 1500; i++) {
      ctx.globalAlpha = 0.25 + random() * 0.4;
      const size = w * (0.002 + random() * 0.004);
      ctx.fillRect(w * random(), h * random(), size * (1 + random() * 2), size);
    }
    ctx.globalAlpha = 1;
    this.texture.needsUpdate = true;
  }

  private line(ctx: CanvasRenderingContext2D, points: readonly (readonly [number, number])[], random: () => number): void {
    ctx.lineJoin = 'round';
    for (let layer = 0; layer < 2; layer++) {
      ctx.globalAlpha = 0.55;
      ctx.lineWidth = this.canvas.width * (0.012 + random() * 0.006);
      ctx.beginPath();
      points.forEach(([x, y], i) => {
        const [px, py] = [x + (random() - 0.5) * 3, y + (random() - 0.5) * 3];
        if (i) ctx.lineTo(px, py);
        else ctx.moveTo(px, py);
      });
      ctx.stroke();
    }
  }

  /** Een omgevallen potje van krijt, met zijn opening naar het midden. */
  private pot(ctx: CanvasRenderingContext2D, x: number, y: number, side: number, random: () => number): void {
    const s = this.canvas.width * 0.105;
    const at = (dx: number, dy: number) => [x + dx * side * s, y + dy * s] as const;
    this.line(ctx, [at(-0.6, -0.95), at(1.1, -0.62), at(1.1, 0.62), at(-0.6, 0.95)], random);
    this.line(ctx, [at(-0.6, -1.1), at(-1, -1.1), at(-1, 1.1), at(-0.6, 1.1), at(-0.6, -1.1)], random);
  }

  private build(w: number, h: number): THREE.Group {
    const { root, add } = craft('krijtbord');
    const random = seededRandom(27);
    const wood = surface('houtLicht', { tint: '#c39a68', vertexColors: true, grime: 0.4 });
    const { width, height, depth } = slate;
    const lean = Math.atan((depth / 2 - 0.02) / height);
    for (const side of [1, -1]) {
      const half = new THREE.Group();
      half.position.y = height - 0.01;
      half.rotation.set(side > 0 ? -lean : lean, side > 0 ? 0 : Math.PI, 0, 'YXZ');
      if (side < 0) half.rotation.set(-lean, Math.PI, 0, 'YXZ');
      const long = (height - 0.015) / Math.cos(lean);
      const put = (shape: THREE.BufferGeometry, material: THREE.Material, x: number, y: number, z: number) => {
        const mesh = add(shape, material, x, y, z);
        half.add(mesh);
        return mesh;
      };
      for (const edge of [-1, 1]) put(board(long, 0.036, 0.024, random, 0.12, 0.004).rotateZ(Math.PI / 2), wood, edge * (width / 2 - 0.018), -long / 2, 0.012);
      put(board(width - 0.072, 0.036, 0.022, random, 0.12, 0.004), wood, 0, -0.019, 0.012);
      put(board(width - 0.072, 0.036, 0.022, random, 0.12, 0.004), wood, 0, -h - 0.052, 0.012);
      const back = put(new THREE.PlaneGeometry(w, h), plain('#2c312e', 0.92), 0, -0.036 - h / 2, 0.004);
      back.castShadow = side > 0;
      if (side > 0) back.material = finish(new THREE.MeshStandardMaterial({ map: this.texture, roughness: 0.94 }), { patches: 0.05 });
      // Een randje waar het krijt op ligt.
      if (side > 0) {
        put(board(width - 0.08, 0.012, 0.04, random, 0.1, 0.003), wood, 0, -h - 0.03, 0.036);
        put(new THREE.CylinderGeometry(0.006, 0.006, 0.05, 7).rotateZ(Math.PI / 2 + 0.1), plain('#f0ebdf', 0.95), 0.11, -h - 0.018, 0.04);
      }
      root.add(half);
    }
    return stand(root, layout.scoreboard, garden.terrain(layout.scoreboard.x, layout.scoreboard.z));
  }
}

/** Alles van het veldje wat stilstaat. */
export function footballPitch(): { root: THREE.Group; score: ScoreBoard } {
  const score = new ScoreBoard();
  return { root: new THREE.Group().add(goalPosts(), score.root), score };
}

// --- De bal ---

/** Naden, verf en vuil van een echte leren bal: twintig zeshoeken en twaalf vijfhoeken. */
function leather(): { color: THREE.CanvasTexture; relief: THREE.CanvasTexture } {
  const width = isRich() ? 512 : 256;
  const height = width / 2;
  const golden = (1 + Math.sqrt(5)) / 2;
  const five = [-1, 1].flatMap((a) => [-golden, golden].flatMap((b) => [[0, a, b], [a, b, 0], [b, 0, a]])).map(([x, y, z]) => new THREE.Vector3(x, y, z).normalize());
  const edge = five.map((one) => Math.max(...five.filter((other) => other !== one).map((other) => one.dot(other))))[0]!;
  const six: THREE.Vector3[] = [];
  five.forEach((a, i) => five.slice(i + 1).forEach((b, k) => five.slice(i + k + 2).forEach((c) => {
    if (Math.min(a.dot(b), b.dot(c), a.dot(c)) > edge - 0.01) six.push(a.clone().add(b).add(c).normalize());
  })));
  // De rand tussen een vijf- en een zeshoek ligt iets dichter bij het midden van de vijfhoek.
  const lead = 0.0185;
  const faces = [...five.map((n) => ({ n, dark: true, lead: -lead })), ...six.map((n) => ({ n, dark: false, lead: 0 }))];
  const paint = (tone: (x: number, y: number, z: number) => readonly [number, number, number]) => {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d')!;
    const image = ctx.createImageData(width, height);
    for (let row = 0; row < height; row++) for (let column = 0; column < width; column++) {
      const [phi, theta] = [((column + 0.5) / width) * Math.PI * 2, ((row + 0.5) / height) * Math.PI];
      image.data.set([...tone(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)), 255], (row * width + column) * 4);
    }
    ctx.putImageData(image, 0, 0);
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.anisotropy = 4;
    return texture;
  };
  const nearest = (x: number, y: number, z: number) => {
    let [best, second, dark] = [-2, -2, false];
    for (const face of faces) {
      const near = face.n.x * x + face.n.y * y + face.n.z * z + face.lead;
      if (near > best) [second, best, dark] = [best, near, face.dark];
      else if (near > second) second = near;
    }
    return { seam: smoothstep(best - second, 0.002, 0.018), dark };
  };
  const cloudy = (x: number, y: number, z: number) => Math.sin(x * 9 + y * 5) * Math.sin(y * 8 - z * 6) * Math.sin(z * 7 + x * 4);
  const [cream, brown, dirt] = [[236, 228, 208], [74, 50, 38], [134, 112, 78]] as const;
  const color = paint((x, y, z) => {
    const { seam, dark } = nearest(x, y, z);
    const soiled = clamp(0.1 + 0.3 * cloudy(x, y, z) + 0.12 * Math.sin(x * 41 + z * 37) * Math.sin(y * 43), 0, 0.4) + (1 - seam) * 0.45;
    return [0, 1, 2].map((i) => lerp(dark ? brown[i]! : cream[i]!, dirt[i]! * (dark ? 0.6 : 1), soiled) * lerp(0.5, 1, seam)) as unknown as readonly [number, number, number];
  });
  color.colorSpace = THREE.SRGBColorSpace;
  const relief = paint((x, y, z) => {
    const high = nearest(x, y, z).seam * 200 + 30 + 14 * Math.sin(x * 90) * Math.sin(y * 90) * Math.sin(z * 90);
    return [high, high, high];
  });
  return { color, relief };
}

/** De bal zelf. Hij rolt zover als hij verschoven is, dus daar hoeft niets over het netwerk voor. */
export class FootballView {
  readonly root = new THREE.Group();
  private readonly ball: THREE.Mesh;
  private readonly shade: THREE.Mesh | null = null;
  private readonly last = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private isNew = true;

  constructor() {
    this.root.name = 'voetbal';
    this.root.visible = false;
    const { color, relief } = leather();
    const material = finish(new THREE.MeshStandardMaterial({ map: color, bumpMap: relief, bumpScale: 1.4, roughness: 0.62 }), { patches: 0.05 });
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_RADIUS, isRich() ? 40 : 22, isRich() ? 28 : 15), material);
    this.ball.castShadow = this.ball.receiveShadow = true;
    this.ball.rotation.set(0.5, 0.3, 0.2);
    this.root.add(this.ball);
    if (quality().post) return;
    // Zonder nabewerking laat een zachte vlek hem op het gras liggen.
    this.shade = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: contactShadow(), transparent: true, opacity: 0.42, depthWrite: false }));
    this.root.add(this.shade);
  }

  /** Waar het gras plat moet, of niets als er geen bal is. */
  get spots(): { x: number; y: number; z: number; dead: boolean }[] {
    const { x, y, z } = this.last;
    return this.root.visible ? [{ x, y, z, dead: false }] : [];
  }

  show(view: BallView | null): void {
    this.root.visible = view !== null;
    if (!view) return void (this.isNew = true);
    const { x, y, z } = view;
    const [dx, dz] = [x - this.last.x, z - this.last.z];
    const far = Math.hypot(dx, dz);
    if (!this.isNew && far > 1e-6) this.ball.quaternion.premultiply(this.turn.setFromAxisAngle(this.axis.set(dz / far, 0, -dx / far), far / BALL_RADIUS));
    this.isNew = false;
    this.last.set(x, y, z);
    this.ball.position.set(x, y + BALL_RADIUS, z);
    if (!this.shade) return;
    const floor = garden.terrain(x, z);
    this.shade.position.set(x, floor + 0.012, z);
    (this.shade.material as THREE.MeshBasicMaterial).opacity = 0.42 * clamp(1 - (y - floor) * 3, 0.15, 1);
  }
}
