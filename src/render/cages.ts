import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { garden } from '../maps/garden';
import { CAGE, NAME_BOARD, layout } from '../maps/layout';
import { CHOICES, choiceName, type GameChoice } from '../sim/modes';
import { boardFace, sharp, toned } from './bowls';
import type { BowlGlow } from './bowlGlow';
import { straws, strawTone } from './craft';
import type { Spot } from './foliage';
import { DISH } from './hens/hen';
import type { CageDoor } from './hens/world';
import { craft, lathe, screwHead, shaded, stand } from './joinery';
import { markLoose } from './loose';
import { drum, slab } from './metric';
import { FONT, PALETTE } from './palette';
import { quality } from './quality';
import { plain, surface } from './surface';
import { seededRandom } from './textures';

/** Bij elke kooi hoort een kleur: die van het voerbakje, het bordje en het hout. */
export const CAGE_COLORS: Record<GameChoice, string> = {
  impostor: PALETTE.steel, petryk: PALETTE.purple, hide: PALETTE.sage, ffa: PALETTE.pink, tag: PALETTE.orange, light: PALETTE.teal, race: PALETTE.olive, parkour: PALETTE.navy, tournament: PALETTE.burgundy,
};

/**
 * De opening waar de kip door naar buiten gaat, vanaf de bodem van de bak: breed en hoog. `hinge` is hoe hoog het deurtje
 * draait: aan de rand van het dak. Open ligt het plat op het dak, vóór het naambord.
 */
export const DOOR = { width: 0.56, height: 0.58, hinge: 0.807 } as const;

/** Wat een kooi laat horen. */
export type CageSound = 'slot' | 'deur-open' | 'deur-dicht';

// --- Bewegen ---

/** Zover draait het deurtje, in radialen: van recht naar beneden, over de top, tot het op het dak ligt. */
const WIDE = 4.61;
/** Vanaf deze hoek hangt er niets meer in de weg: het deurtje steekt dan vooruit en omhoog. Dat is `open` 0,7. */
export const FREE = 1.85;
/** Het deurtje is een staaf die aan één kant hangt. Zijn gewicht trekt hem naar beneden, met een veer in het scharnier. */
const WEIGHT = 21;
/** Een zet om open te gaan, die zwakker wordt, en daarna nog net genoeg om over de top te komen. */
const [PUSH, CARRY] = [48, 15];
/** De veer trekt het deurtje van het dak af. Vlak voor de lijst trekt hij nog een keer, anders blijft het lang klapperen. */
const [PULL, SHUT] = [36, 90];
const [DRAG, BOUNCE] = [3.2, 0.32];
/** Langzamer dan dit stuitert er niets meer. */
const STILL = 0.45;
/** Voor wie weinig beweging wil: gewoon open en dicht, zonder zwieper. */
const CALM = 5.5;
/** De veer van het beugeltje, en de slinger van het slotje aan zijn oog. */
const [SNAP, SNAP_DRAG] = [2600, 52];
const [SWAY, SWAY_DRAG] = [190, 3.4];
/** Zo lang zie je eerst alleen het slotje, voor het deurtje in beweging komt. */
const FIRST = 0.1;
const STEP = 1 / 240;

/** Eén kooi die beweegt: het slotje springt open en het deurtje klapt over het dak, of valt weer dicht. */
export class Cage implements CageDoor {
  wants = false;
  open = 0;
  /** Hoe ver het deurtje gedraaid is, hoe ver het beugeltje uit het slot is (0 tot 1) en hoe scheef het slotje hangt. */
  angle = 0;
  lock = 0;
  sway = 0;
  private speed = 0;
  private lockSpeed = 0;
  private swaySpeed = 0;
  private unlocked = false;
  private since = 0;
  private opens = false;
  private falls = false;
  private isNew = true;

  /** `show` zet het deurtje en het slotje neer zoals ze nu staan. */
  constructor(private readonly show: (cage: Cage) => void = () => {}) {
    show(this);
  }

  /** Meteen in de goede stand en zonder geluid, voor wie net binnenkomt. */
  snap(): void {
    this.unlocked = this.opens = this.wants;
    this.since = FIRST;
    [this.angle, this.lock, this.sway] = this.wants ? [WIDE, 1, 0] : [0, 0, 0];
    this.speed = this.lockSpeed = this.swaySpeed = 0;
    this.falls = this.isNew = false;
    this.settle();
  }

  /** `say` laat iets horen bij deze kooi. */
  update(dt: number, calm: boolean, say: (sound: CageSound) => void): void {
    // Het eerste beeld klopt meteen: wie binnenkomt, ziet niet alsnog een deurtje opengaan.
    if (this.isNew) return this.snap();
    if (this.isStill) return;
    // Na een lange hapering hoeft niet alles nog ingehaald.
    const steps = Math.ceil(Math.min(dt, 0.25) / STEP);
    for (let i = 0; i < steps; i++) this.step(Math.min(dt, 0.25) / steps, calm, say);
    this.settle();
  }

  rattle(strength: number): void {
    this.swaySpeed = THREE.MathUtils.clamp(this.swaySpeed + strength * (this.swaySpeed < 0 ? -1.6 : 1.6), -5, 5);
  }

  private get isStill(): boolean {
    return this.unlocked === this.wants && this.lock === Number(this.wants) && this.angle === (this.wants ? WIDE : 0) && this.speed === 0 && this.sway === 0 && this.swaySpeed === 0;
  }

  private step(dt: number, calm: boolean, say: (sound: CageSound) => void): void {
    this.turnLock(dt, calm, say);
    if (!this.wants) this.opens = false;
    else if (!this.opens && this.since > FIRST) {
      this.opens = true;
      if (this.angle < FREE) say('deur-open');
    }
    if (this.angle === 0 && this.speed === 0 && !this.opens) return;
    const goal = this.opens ? WIDE : 0;
    if (calm) {
      this.speed += (CALM ** 2 * (goal - this.angle) - 2 * CALM * this.speed) * dt;
      this.angle += this.speed * dt;
      if (Math.abs(goal - this.angle) < 0.015) [this.angle, this.speed] = [goal, 0];
    } else {
      const { angle } = this;
      const spring = this.opens
        ? PUSH * Math.max(0, 1 - angle / 2.4) + CARRY
        : -PULL * THREE.MathUtils.clamp((angle - 1.5) / 1.5, 0, 1) - (angle < 0.6 ? SHUT * angle : 0);
      this.speed += (spring - WEIGHT * Math.sin(angle) - DRAG * this.speed) * dt;
      this.angle += this.speed * dt;
    }
    if (this.angle > 0.25) this.falls = true;
    if (this.angle <= 0) {
      if (this.falls) {
        say('deur-dicht');
        // De klap trekt aan het slotje.
        if (!calm) this.swaySpeed += this.speed * 0.25;
      }
      this.falls = false;
      this.angle = 0;
      this.speed = this.speed < -STILL ? -this.speed * BOUNCE : 0;
    } else if (this.angle >= WIDE) {
      this.angle = WIDE;
      this.speed = this.speed > STILL && this.opens ? -this.speed * BOUNCE : Math.min(0, this.speed);
      if (this.opens && this.speed > -STILL * BOUNCE) this.speed = 0;
    }
  }

  private turnLock(dt: number, calm: boolean, say: (sound: CageSound) => void): void {
    this.since += dt;
    if (this.wants && !this.unlocked) {
      this.unlocked = true;
      this.since = 0;
      say('slot');
      if (!calm) this.swaySpeed += 4.2;
    } else if (!this.wants && this.unlocked && this.angle === 0 && this.speed === 0) {
      this.unlocked = false;
      say('slot');
      if (!calm) this.swaySpeed -= 2.6;
    }
    const goal = Number(this.unlocked);
    this.lockSpeed += ((goal - this.lock) * SNAP - this.lockSpeed * (calm ? 2 * Math.sqrt(SNAP) : SNAP_DRAG)) * dt;
    this.lock += this.lockSpeed * dt;
    if (Math.abs(goal - this.lock) < 0.004 && Math.abs(this.lockSpeed) < 0.2) [this.lock, this.lockSpeed] = [goal, 0];
    this.swaySpeed -= (this.sway * SWAY + this.swaySpeed * SWAY_DRAG) * dt;
    this.sway += this.swaySpeed * dt;
    if (Math.abs(this.sway) < 0.004 && Math.abs(this.swaySpeed) < 0.05) this.sway = this.swaySpeed = 0;
  }

  private settle(): void {
    const { angle } = this;
    this.open = angle < FREE ? (0.7 * angle) / FREE : 0.7 + (0.3 * (angle - FREE)) / (WIDE - FREE);
    // Wie net wisselt terwijl het deurtje nog valt, wacht tot het weer omhoog komt.
    if (this.wants && this.speed < 0 && angle < WIDE - 0.5) this.open = Math.min(this.open, 0.69);
    this.show(this);
  }
}

// --- Timmeren ---

const { width: W, depth: D, height: H, tray: TRAY } = CAGE;
/** Het dak loopt naar achteren iets op, zodat je het vanaf het kleed ziet en de regen naar voren loopt. */
const ROOF = { front: 0.405, back: -0.44, low: H - 0.005, high: 0.857, thick: 0.015 };
const SLOPE = (ROOF.high - ROOF.low) / (ROOF.front - ROOF.back);
const TILT = Math.atan(SLOPE);
/** De bovenkant van het dak. */
const roofAt = (z: number) => ROOF.low + (ROOF.front - z) * SLOPE;
const POST = { width: 0.05, depth: 0.042 };
/** De randen van de bak. Voor is hij laag, want daar stapt ze eruit. */
const RIM = { front: TRAY + 0.012, side: 0.128, thick: 0.02 };
/** Onderkant van de balk boven het deurtje. */
const LINTEL = TRAY + DOOR.height;
/**
 * Het naambord staat op twee paaltjes achter op het dak. Daar is plaats voor letters die je vanaf het kleed leest, je kijkt over
 * een open deurtje heen, en het staat niet voor een kip. Het heeft een lijst in de kleur van het spel, net als het bord van Start.
 */
const SIGN = { ...NAME_BOARD, rail: 0.022, post: 0.036, apart: 0.25 };
/** De plaat met de naam, binnen de lijst. De voorkant ligt op `z`. */
const PLATE = { width: SIGN.width - 2 * SIGN.rail + 0.004, height: SIGN.height - 2 * SIGN.rail + 0.004, y: SIGN.base + SIGN.height / 2, z: SIGN.thick / 2 - 0.006 - SIGN.back };
/** Het vlak van het deurtje. De armen vallen net over de palen. */
const PLANE = D / 2 + 0.018;
const ARM = 0.293;
/** Hier hangt het slotje: aan een oog in de rechterpaal, op de hoogte van een snavel. */
const EYE = { x: 0.316, y: 0.375, z: D / 2 + 0.026 };

const isRich = () => quality().detail > 0.5;

type Point = readonly [number, number, number];

/** Verzinkt draad van het ene punt naar het andere. */
function wire(from: Point, to: Point, r: number): THREE.BufferGeometry {
  const [a, b] = [new THREE.Vector3(...from), new THREE.Vector3(...to)];
  const way = b.clone().sub(a);
  const long = way.length();
  return drum(r, r, long, isRich() ? 6 : 4, true).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize())).translate(...a.add(b).multiplyScalar(0.5).toArray());
}

/** Het raster van een wand: rechte draden, en een paar dwarsdraden die er aan de buitenkant tegenaan gelast zijn. */
function mesh(count: number, crosses: readonly number[], at: (share: number, y: number | null, out: number) => Point, r: number): THREE.BufferGeometry[] {
  const rods = Array.from({ length: count }, (_, i) => (i + 1) / (count + 1)).map((share) => wire(at(share, RIM.side - 0.02, 0), at(share, null, 0), r));
  return [...rods, ...crosses.map((y) => wire(at(0, y, r * 1.6), at(1, y, r * 1.6), r))];
}

/** Dunner dan dit gaat een draad op een klein scherm flikkeren. */
const thin = () => (isRich() ? 0.0024 : 0.003);

function walls(): THREE.BufferGeometry {
  const r = thin();
  const [side, back] = [W / 2 - 0.02, -D / 2 + 0.02];
  const crosses = [0.24, 0.6];
  return mergeGeometries([
    ...[-1, 1].flatMap((s) => mesh(9, crosses, (share, y, out) => {
      const z = THREE.MathUtils.lerp(back, D / 2 - 0.02, share);
      return [s * (side + out), y ?? roofAt(z) - ROOF.thick, z];
    }, r)),
    ...mesh(7, crosses, (share, y, out) => [THREE.MathUtils.lerp(-side, side, share), y ?? roofAt(back) - ROOF.thick, back - out], r),
    // De ogen waar het deurtje in draait, en het oog voor het slotje.
    ...[-0.2, 0.2].flatMap((x) => [[0, 0.008, 0], [0, -0.007, 0], [0, 0, 0.0085]].map(([, y, z]) => slab(0.02, z ? 0.016 : 0.0022, z ? 0.0022 : 0.022, 'flat', 0.0008).translate(x, DOOR.hinge + y!, PLANE + z! - (z ? 0 : 0.003)))),
    slab(0.03, 0.042, 0.003, 'flat', 0.001).translate(EYE.x, EYE.y, D / 2 + 0.0015),
    ...[-1, 1].map((s) => slab(0.0035, 0.005, 0.03, 'flat', 0.001).translate(EYE.x + s * 0.006, EYE.y + 0.001, D / 2 + 0.017)),
    slab(0.0155, 0.005, 0.0035, 'flat', 0.001).translate(EYE.x, EYE.y + 0.001, D / 2 + 0.0325),
  ]);
}

/** Het deurtje, hangend aan zijn scharnier. Van boven zitten er alleen twee armen aan: daartussen lees je het bordje. */
function doorShape(): THREE.BufferGeometry {
  const r = thin();
  const frame = r + 0.0014;
  const [top, bottom] = [LINTEL + 0.004 - DOOR.hinge, RIM.front + 0.008 - DOOR.hinge];
  const across = (y: number, thick: number, z = 0) => wire([-ARM, y, z], [ARM, y, z], thick);
  return mergeGeometries([
    across(0, frame), across(top, frame), across(bottom, frame),
    ...[-1, 1].map((s) => wire([s * ARM, 0, 0], [s * ARM, bottom, 0], frame)),
    // Een even aantal, dan zit er geen spijl midden voor haar gezicht.
    ...Array.from({ length: 6 }, (_, i) => ((i + 1) / 3.5 - 1) * ARM).map((x) => wire([x, top, 0], [x, bottom, 0], r)),
    // Niet op de hoogte van haar kop.
    ...[0.2, 0.57].map((y) => across(y - DOOR.hinge, r, r * 1.6)),
    // Het lipje dat over het oog van het slotje valt.
    ...[-1, 1].map((s) => slab(0.034, 0.004, 0.003, 'flat', 0.001).translate(ARM + 0.014, EYE.y + s * 0.0065 - DOOR.hinge, 0.002)),
    slab(0.004, 0.017, 0.003, 'flat', 0.001).translate(ARM + 0.031, EYE.y - DOOR.hinge, 0.002),
  ]);
}

const [BRASS, KEYHOLE, STEEL] = ['#d3a13c', '#221a10', '#c9ccd0'].map((tone) => new THREE.Color(tone)) as [THREE.Color, THREE.Color, THREE.Color];
const LOCK = { width: 0.05, height: 0.042, thick: 0.018, bow: 0.0135, legs: 0.02, wire: 0.0037 };

/** Het slotje in twee stukken. De oorsprong is waar het beugeltje over het oog hangt. */
function lockShapes(): [bow: THREE.BufferGeometry, body: THREE.BufferGeometry] {
  const { width, height, thick, bow, legs, wire: r } = LOCK;
  const [sides, around] = isRich() ? [8, 12] : [5, 6];
  const arch = new THREE.TorusGeometry(bow, r, sides, around, Math.PI).toNonIndexed().translate(0, -bow, 0);
  // Aan het linker pootje blijft het slotje hangen, dus dat is langer.
  const pins = [[-1, legs + 0.013], [1, legs]].map(([s, long]) => drum(r, r, long!, sides).translate(s! * bow, -bow - long! / 2, 0));
  const top = -bow - legs * 0.55;
  const body = [
    shaded(slab(width, height, thick, 'flat', 0.005), () => BRASS),
    // Een randje onder en boven, en een sleutelgat.
    ...[-1, 1].map((s) => shaded(slab(width + 0.002, 0.005, thick + 0.002, 'flat', 0.001).translate(0, s * height * 0.34, 0), () => BRASS.clone().multiplyScalar(0.8))),
    shaded(drum(0.0042, 0.0042, 0.001, 10).rotateX(Math.PI / 2).translate(0, 0.002, thick / 2 + 0.0004), () => KEYHOLE),
    shaded(slab(0.0036, 0.011, 0.001, 'flat', 0).translate(0, -0.004, thick / 2 + 0.0004), () => KEYHOLE),
  ];
  return [mergeGeometries([arch, ...pins].map((part) => shaded(part, () => STEEL))), mergeGeometries(body).translate(0, top - height / 2, 0)];
}

/** Hoe het stro in de bak ligt: ongeveer op de hoogte waar ze loopt, tegen de randen aan opgewaaid. */
function bedOf(random: () => number): (x: number, z: number) => number {
  const [a, b] = [random() * 6, random() * 6];
  return (x, z) => {
    const away = Math.min(W / 2 - 0.03 - Math.abs(x), z + D / 2 - 0.03);
    const ahead = D / 2 - 0.02 - z;
    // Opzij en achter ligt het hoog tegen de planken; naar voren toe loopt dat af tot aan de lage rand.
    const heap = 0.04 * Math.exp(-Math.max(0, away) * 22) * THREE.MathUtils.smoothstep(ahead, 0.02, 0.2);
    const lip = 0.009 * Math.exp(-Math.max(0, ahead) * 30);
    return TRAY - 0.004 + heap + lip + 0.0055 * Math.sin(x * 21 + a) * Math.cos(z * 17 + b) + 0.003 * Math.sin(x * 47 + z * 39 + b);
  };
}

function bedding(heightAt: (x: number, z: number) => number): THREE.BufferGeometry {
  const [columns, rows] = isRich() ? [22, 26] : [9, 10];
  const shape = new THREE.PlaneGeometry(W - 0.03, D - 0.04, columns, rows).rotateX(-Math.PI / 2);
  const { position, uv } = shape.attributes;
  const shift = heightAt(0, 0) * 90;
  for (let i = 0; i < position!.count; i++) {
    const [x, z] = [position!.getX(i), position!.getZ(i)];
    // De voorste rij hangt achter de plank naar beneden, dan kijk je nergens onder het stro.
    position!.setY(i, i >= position!.count - columns - 1 ? 0.03 : heightAt(x, z));
    uv!.setXY(i, x + shift, z + shift * 1.7);
  }
  shape.computeVertexNormals();
  return shaded(shape, (_, y) => new THREE.Color(1.3, 1.16, 0.88).multiplyScalar(0.96 + 5 * (y - TRAY)));
}

/** Losse sprieten: op het bed, over de rand heen en tussen het draad door. In de maten van de kooi. */
function sprigs(heightAt: (x: number, z: number) => number, random: () => number): Spot[] {
  const between = (a: number, b: number) => a + random() * (b - a);
  const inside = Array.from({ length: 46 }, (): Spot => {
    const [x, z] = [between(-0.29, 0.29), between(-0.36, 0.36)];
    return { at: new THREE.Vector3(x, heightAt(x, z) + 0.001, z), grow: new THREE.Vector3(between(-1, 1), between(0.02, 0.22), between(-1, 1)).normalize(), size: between(0.35, 0.9) };
  });
  const over = Array.from({ length: 72 }, (_, i): Spot => {
    // Vooral aan de voorkant, waar ze eruit springt.
    const isFront = i % 4 > 0;
    const s = random() < 0.5 ? -1 : 1;
    const at = isFront ? new THREE.Vector3(between(-0.28, 0.28), RIM.front + between(0, 0.005), D / 2 - between(0.02, 0.07)) : new THREE.Vector3(s * (W / 2 - 0.045), RIM.side - 0.004, between(-0.36, 0.34));
    // Bij een paal wijst het de andere kant op, anders steekt het door het hout.
    const out = isFront ? new THREE.Vector3(between(-0.9, 0.9) - at.x * 3.4, between(-0.05, 0.3), 1) : new THREE.Vector3(s * 0.25, between(0.05, 0.6), between(-1.4, 1.4));
    return { at, grow: out.normalize(), size: between(0.35, isFront ? 0.8 : 0.45) };
  });
  // Op het gras voor de kooi ligt wat ze er de vorige keer uit trapte.
  const spilt = Array.from({ length: 10 }, (): Spot => ({ at: new THREE.Vector3(between(-0.3, 0.3), 0.012, D / 2 + between(0.02, 0.2)), grow: new THREE.Vector3(between(-1, 1), between(0, 0.2), between(-1, 1)).normalize(), size: between(0.4, 0.9) }));
  return [...inside, ...over, ...spilt].map((spot) => ({ ...spot, spin: random() * 6.3, tint: strawTone(random) }));
}

/** Zo groot worden de letters hooguit, als deel van de hoogte van het bord, en zo ver staan twee regels uit elkaar. */
const LETTERS = { most: 0.62, room: 0.92, line: 0.49, apart: 0.44 } as const;

/** De naam op één of twee regels: wat de grootste letters geeft. `widthOf` is de breedte bij letters van één hoog, `wide` die van het bord. */
export function nameRows(name: string, wide: number, widthOf: (text: string) => number): { rows: string[]; size: number } {
  const words = name.split(' ');
  const options = words.map((_, i) => (i ? [words.slice(0, i).join(' '), words.slice(i).join(' ')] : [name]));
  return options.map((rows) => ({ rows, size: Math.min(rows.length > 1 ? LETTERS.line : LETTERS.most, (wide * LETTERS.room) / Math.max(...rows.map(widthOf))) }))
    .reduce((best, option) => (option.size > best.size * 1.05 ? option : best));
}

/** Alle namen onder elkaar op één plaatje, dan zijn negen borden samen één keer tekenen. */
function nameSheet(names: readonly string[]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  const tall = 152 * sharp();
  [canvas.width, canvas.height] = [Math.round((tall * PLATE.width) / PLATE.height), tall * names.length];
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  const draw = () => {
    const pen = canvas.getContext('2d')!;
    pen.fillStyle = PALETTE.parchment;
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.fillStyle = PALETTE.espresso;
    pen.textAlign = 'center';
    pen.textBaseline = 'middle';
    names.forEach((name, i) => {
      pen.font = `700 100px ${FONT}`;
      const { rows, size } = nameRows(name, canvas.width / tall, (text) => pen.measureText(text).width / 100);
      pen.font = `700 ${size * tall}px ${FONT}`;
      rows.forEach((text, n) => pen.fillText(text, canvas.width / 2, tall * (i + 0.53 + (n - (rows.length - 1) / 2) * LETTERS.apart)));
    });
    texture.needsUpdate = true;
  };
  draw();
  // Een canvas wacht niet op een lettertype, dus daarna nog een keer schrijven.
  if (document.fonts) void document.fonts.load('700 20px Fredoka').then(draw, () => {});
  return texture;
}

export interface CageRow {
  root: THREE.Group;
  cages: Record<GameChoice, Cage>;
  /** Alles wat beweegt, en dus niet met de rest van de tuin samengevoegd mag worden. */
  moving: THREE.Object3D[];
}

/** De rij kooien, elk op zijn plek uit de map. `glow` laat oplichten waar je bij staat. */
export function cageRow(glow: BowlGlow): CageRow {
  const root = new THREE.Group();
  const random = seededRandom(907);
  const lit = glow.row(CHOICES);
  const paint = surface('geverfdHout', { vertexColors: true, pooled: true, ...lit });
  const [timber, zinc, straw] = [surface('hout', { tint: '#b8a78c', grime: 0.5 }), surface('zink'), surface('stro', { vertexColors: true, relief: 1.1 })];
  const steel = plain('#8d8378', 0.42, 0.75, { vertexColors: true });
  const holes = [-1, 1].flatMap((s) => [-1, 1].map((t) => [s * (PLATE.width / 2 - 0.017), t * (PLATE.height / 2 - 0.017)] as const));
  const face = boardFace(nameSheet(CHOICES.map(choiceName)), PLATE.width, PLATE.height, holes.map(([x, y]) => [x + PLATE.width / 2, y + PLATE.height / 2]), 31, CHOICES.length);

  const [door, [bow, body]] = [doorShape(), lockShapes()];
  const lamps = () => new THREE.InstancedBufferAttribute(Float32Array.from(CHOICES, (_, i) => i), 1);
  const brass = plain('#ffffff', 0.32, 0.8, { vertexColors: true, patches: 0.05, ...lit });
  const doors = markLoose(new THREE.InstancedMesh(door, zinc, CHOICES.length), 'hatch');
  const bows = new THREE.InstancedMesh(bow.setAttribute('lamp', lamps()), brass, CHOICES.length);
  const bodies = new THREE.InstancedMesh(body.setAttribute('lamp', lamps()), brass, CHOICES.length);
  const moving = [doors, bows, bodies];
  for (const part of moving) {
    part.name = 'kippenhok';
    part.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    part.receiveShadow = true;
    // Ruim om de hele rij heen, ook met een deurtje open.
    part.boundingSphere = new THREE.Sphere(new THREE.Vector3(layout.cages.tag.x, 0.6, layout.cages.tag.z), 4.2);
    root.add(part);
  }
  doors.castShadow = true;

  const loose: Spot[] = [];
  const cages = {} as Record<GameChoice, Cage>;
  CHOICES.forEach((id, i) => {
    const at = layout.cages[id];
    const { root: cage, add } = craft('kippenhok');
    stand(cage, at, garden.terrain(at.x, at.z));
    cage.updateMatrix();
    const tone = toned(CAGE_COLORS[id]);
    /** Een geverfde lat of plank. Geen twee zijn precies even licht. */
    const painted = (w: number, h: number, d: number, light = 1) => {
      const shape = slab(w, h, d, 'long', 0.004);
      const { count } = shape.attributes.position!;
      const color = tone.clone().multiplyScalar(light * (0.94 + 0.12 * random()));
      const fill = (values: readonly number[]) => new THREE.BufferAttribute(Float32Array.from({ length: count * values.length }, (_, n) => values[n % values.length]!), values.length);
      return shape.setAttribute('color', fill(color.toArray())).setAttribute('gloss', fill([1, 0, 0.12, 0.45])).setAttribute('lamp', fill([i]));
    };
    const wide = W - 2 * POST.width;
    const posts = [-1, 1].flatMap((sx) => [-1, 1].map((sz) => {
      const z = sz * ((D - POST.depth) / 2);
      const tall = roofAt(z) - ROOF.thick + 0.03;
      return painted(POST.width, tall, POST.depth).translate(sx * ((W - POST.width) / 2), tall / 2 - 0.03, z);
    }));
    const rails = [-1, 1].map((s) => painted(0.022, 0.034, D - 2 * POST.depth + 0.01).rotateX(TILT).translate(s * (W / 2 - 0.016), roofAt(0) - ROOF.thick - 0.018, 0));
    const lintel = roofAt(D / 2) - ROOF.thick - LINTEL + 0.004;
    const planks = Array.from({ length: 5 }, (_, n) => {
      // Elke plank ligt met zijn voorkant op de vorige, zoals dakpannen.
      const deep = (ROOF.front - ROOF.back) / 5;
      const z = ROOF.front - (n + 0.5) * deep - 0.004;
      return painted(W + 0.012, ROOF.thick, deep + 0.012, 1.06).rotateX(TILT - 0.022).rotateZ((random() - 0.5) * 0.003).translate(0, roofAt(z) - ROOF.thick / 2, z);
    });
    add(mergeGeometries([
      ...posts, ...rails, ...planks,
      painted(wide + 0.004, lintel, 0.026).translate(0, LINTEL + lintel / 2, D / 2 - 0.014),
      painted(wide + 0.004, 0.034, 0.022).translate(0, roofAt(-D / 2) - ROOF.thick - 0.018, -D / 2 + 0.016),
    ]), paint);

    // Het naambord: een lijst met een dichte achterkant, op twee paaltjes. Een eigen naam, want het heeft een eigen botsvorm.
    const { width, height, thick: deep, back, rail, post, apart } = SIGN;
    const { y, z } = PLATE;
    /** De paaltjes steken een stukje in het dak. */
    const stem = y + height * 0.3 - roofAt(-back - deep) + 0.012;
    const board = add(mergeGeometries([
      ...[-1, 1].map((s) => painted(width, rail, deep).translate(0, y + (s * (height - rail)) / 2, -back)),
      ...[-1, 1].map((s) => painted(rail, height - 2 * rail + 0.001, deep - 0.002).translate((s * (width - rail)) / 2, y, -back)),
      painted(width - rail, height - rail, deep * 0.5).translate(0, y, -back - deep * 0.18),
      ...[-1, 1].map((s) => painted(post, stem, post, 0.86).translate(s * apart, y + height * 0.3 - stem / 2, -back - (deep + post) / 2 + 0.004)),
    ]), paint);
    board.name = 'naambord op een kippenhok';

    // De bak: blank hout, een stukje in de grond.
    const { front, side, thick } = RIM;
    const boards = [
      slab(wide + 0.002, front + 0.03, thick, 'long', 0.005).translate(0, (front - 0.03) / 2, D / 2 - thick / 2 - 0.004),
      slab(wide + 0.002, side + 0.03, thick, 'long', 0.005).translate(0, (side - 0.03) / 2, -D / 2 + thick / 2 + 0.004),
      ...[-1, 1].map((s) => slab(thick, side + 0.03, D - 2 * POST.depth + 0.002, 'long', 0.005).translate(s * (W / 2 - thick / 2 - 0.004), (side - 0.03) / 2, 0)),
    ];
    add(mergeGeometries(boards), timber);

    const heightAt = bedOf(random);
    add(bedding(heightAt), straw).castShadow = false;
    loose.push(...sprigs(heightAt, random).map((spot) => ({ ...spot, at: spot.at.clone().applyMatrix4(cage.matrix), grow: spot.grow!.clone().transformDirection(cage.matrix) })));

    add(walls(), zinc);

    // Een bakje van geverfd blik, vol graan.
    const { radius: r, height: h, right, front: ahead } = DISH;
    const rich = isRich() ? 28 : 12;
    add(lathe([[0, 0.001], [r * 0.76, 0.001], [r * 0.8, 0.004], [r * 0.97, h - 0.004], [r, h - 0.001], [r * 0.985, h + 0.001], [r * 0.955, h - 0.002], [r * 0.9, h - 0.014]], rich), plain(tone, 0.34), right, TRAY - 0.004, ahead);
    add(new THREE.SphereGeometry(r * 2, rich, 3, 0, Math.PI * 2, 0, 0.475).translate(0, -r * 2, 0), surface('zaad', { tint: '#ffe2b0' }), right, TRAY + h - 0.004, ahead).castShadow = false;

    // Achterop hangt een drinkflesje, met zijn tuitje door het draad.
    const bottle = [-0.2, D / -2 - 0.03] as const;
    add(lathe([[0, 0], [0.024, 0], [0.03, 0.006], [0.03, 0.11], [0.024, 0.124], [0.012, 0.13], [0, 0.131]], isRich() ? 18 : 8), plain('#b9d3de', 0.12), bottle[0], 0.33, bottle[1]);
    add(lathe([[0, -0.022], [0.027, -0.022], [0.032, -0.018], [0.032, 0.008], [0.028, 0.012]], isRich() ? 18 : 8), plain(tone, 0.4), bottle[0], 0.33, bottle[1]);
    add(wire([bottle[0], 0.312, bottle[1]], [bottle[0], 0.27, bottle[1] + 0.085], 0.0045), zinc);

    const plate = new THREE.PlaneGeometry(PLATE.width, PLATE.height);
    const { uv } = plate.attributes;
    // Een haartje naar binnen, anders zie je aan de rand een streepje van de buren.
    const row = CHOICES.length - 1 - i;
    for (let n = 0; n < uv!.count; n++) uv!.setXY(n, uv!.getX(n) * PLATE.width, (row + 0.004 + uv!.getY(n) * 0.992) * PLATE.height);
    add(plate, face, 0, y, z).castShadow = false;
    add(mergeGeometries(holes.map(([x, up]) => screwHead(0.0062, random() * 3).translate(x, up, 0))), steel, 0, y, z + 0.0006).castShadow = false;
    root.add(cage);

    const [place, turn] = [new THREE.Matrix4(), new THREE.Matrix4()];
    const put = (part: THREE.InstancedMesh) => {
      part.setMatrixAt(i, place);
      part.instanceMatrix.needsUpdate = true;
    };
    cages[id] = new Cage(({ angle, lock, sway }) => {
      place.copy(cage.matrix).multiply(turn.makeRotationX(-angle).setPosition(0, DOOR.hinge, PLANE));
      put(doors);
      place.copy(cage.matrix).multiply(turn.makeRotationZ(sway).setPosition(EYE.x, EYE.y, EYE.z));
      put(bows);
      // Open zakt het slotje van het beugeltje af, en draait het om het lange pootje opzij.
      const { bow: leg } = LOCK;
      place.multiply(turn.makeTranslation(-leg, -0.0125 * lock, 0)).multiply(turn.makeRotationY(-0.95 * lock)).multiply(turn.makeTranslation(leg, 0, 0));
      put(bodies);
    });
  });
  root.add(straws(loose, false));
  return { root, cages, moving };
}
