import * as THREE from 'three';
import { layout } from '../maps/layout';
import type { GameMap, RaceMap } from '../maps/types';
import type { BallView } from '../net/ball';
import type { AnimalKind } from '../sim/animals';
import type { LeafSpot, PetrykInfo } from '../sim/petryk';
import { shootPodium, type Ceremony, type Frame } from '../sim/podium';
import type { RaceInfo } from '../sim/race';
import type { CarState } from '../sim/raceCar';
import type { Weather } from '../sim/weather';
import { CameraRig } from '../sim/cameraRig';
import { groundHeight } from '../sim/pigeon';
import type { WashState } from '../sim/washing';
import { digs, isBathing, restInSand, shakeAt } from '../sim/sandBath';
import { createAnimal, shapeAnimals } from './animals';
import { crowdAt } from './animals/closeUp';
import { plumageMaterial } from './animals/plumage';
import { runShare, type AnimalModel, type AnimalPose, type Slope } from './animals/animal';
import type { DollView } from './doll';
import { buildFalcon } from './falcon';
import { Fallen } from './fallen';
import { FootballView } from './football';
import { freeShapes } from './freeShapes';
import { buildGarden, type GardenView } from './garden';
import { bakeGarden } from './bake';
import { forgetBones, withBones } from './bones';
import { bakeAgain, bakeFirst, bakeSome, isBaking, isBakingFirst } from './baker';
import { Daylight, SUNSHINE } from './daylight';
import { byDepth } from './drawOrder';
import { EXPOSURE } from './film';
import { soakAnimal } from './animals/soaked';
import { Coop, type CoopEars, type CoopState } from './hens/coop';
import { buildHideHouse } from './hideHouse';
import { HoseView } from './hose';
import { indoorsOf } from './houseRooms';
import { buildOrchard } from './orchard';
import { KITCHEN } from './kitchen';
import { createLeaf } from './leaf';
import { Reflections } from './mirror';
import { Motes } from './motes';
import { PetrykChild, type ChildNews } from './petrykChild';
import { PodiumView } from './podium';
import { Post } from './post';
import { Puff, warmFeather } from './puff';
import { quality, videoCard } from './quality';
import { buildRace } from './race';
import { RaceStage } from './raceStage';
import { fadeRooms, isLighting, lightRooms, relightRooms, setOutside, setRooms, shinePanes } from './rooms';
import { buildSail } from './sail';
import { SandSpray } from './sandSpray';
import { drawsFloats, SUN } from './sky';
import { shareCasters, translateShadow } from './shadowShaders';
import { Sharpness } from './sharpness';
import { MOST_FEET, WORLD, joinFamilies } from './surface';
import { WashView } from './wash/washView';
import { buildWheat } from './wheat';
import { LOOKS } from './weather';
import { WeatherView } from './weatherView';
import { buildYard } from './yard';

const FIELD_OF_VIEW = 62;
/** Zoveel graden wijder kijkt de camera op volle rensnelheid. */
const RUN_VIEW = 5;
/** Zoveel graden zie je in elk geval in de breedte, ook op een telefoon die je rechtop houdt. */
const MIN_WIDE_VIEW = 46;
/** Onder deze verhouding van breedte en hoogte is een scherm smal. */
const NARROW = 0.7;
/**
 * Met zoveel beeldpunten begint een groot of heel fijn scherm, en het rekt dat een beetje op. Is dat minder dan één
 * beeldpunt per pixel van de pagina, dan mag het tot de tweede grens, want daaronder wordt het echt vaag.
 */
const [MANY_PIXELS, MOST_PIXELS] = [3_000_000, 4_000_000];

/** Zo lang duurt het voor het stof dicht genoeg is om het nieuwe dier neer te zetten. */
const SWAP_TIME = 0.16;
const GROW_TIME = 0.28;
/** Zoveel seconden na het begin staat het nieuwe dier er helemaal. */
export const CHANGE_TIME = SWAP_TIME + GROW_TIME;

/** Zo vaak per seconde knippert een dier dat net geraakt is. */
const BLINKS = 5;
/** Zoveel seconden knippert een dier dat van de parkourbaan viel. */
const FALLEN_BLINK = 0.9;

/** Wie na een aanval opnieuw begint, komt van minder hoog en staat er dus sneller. */
const RESTART_TIME = 0.6;

/** Hierna zie je de tuin altijd, ook als er nog iets ontbreekt. */
const LONGEST_VEIL = 5;
const LOOK = new THREE.Matrix4();
/** Bij het podium hoor je de kippen niet. */
const QUIET: CoopEars = { play: () => {}, motor: () => {} };
/** Is alles wat in beeld is klaar, dan wacht de sluier nog zoveel seconden op de rest. Wat dan nog niet af is, volgt stukje bij beetje. */
const PATIENCE = 1.5;
/** Zoveel nieuwe materialen komen er achter de sluier per beeld bij. */
const NEW_PER_FRAME = 4;
/** En zoveel geven we er per beeld aan de browser om te vertalen. */
const TRANSLATED_PER_FRAME = 8;
/** En om de zoveel beelden daarna één van wat er buiten beeld staat. */
const LATER_EVERY = 3;
/** Zo diep staat het podium tijdens de uitslag: verder dan de camera kijkt. */
const UNDERGROUND = 1000;

interface Animal {
  kind: AnimalKind;
  model: AnimalModel;
  /** Seconden sinds het veranderen begon, of null als het dier gewoon rondloopt. */
  changing: number | null;
  swapped: boolean;
  /** Hoe het dier er bij het vorige beeld bij stond. */
  pose: AnimalView;
  /** Seconden dat een kip of konijn al stilstaat in de zandbak. */
  rest: number;
}

/** Een tuin voor een ronde, met een schuur waarvan de deur open kan. */
interface RoundGarden {
  root: THREE.Group;
  setDoor(open: boolean): void;
  update(dt: number): void;
  /** Zet de parkourbaan neer of haalt hem weg. */
  setCourse?(shown: boolean): void;
  /** Alleen in de Tarwetuin: het meisje bij de boom, en de klok aan de muur. */
  girl?: DollView;
  setClock?(text: string, isRed?: boolean): void;
}

/** Hoe je de tuin van een ronde bouwt, op het id van de map. Alle andere maps gebruiken de lobbytuin. */
const ROUND_GARDENS = { orchard: buildOrchard, yard: buildYard, falcon: buildFalcon, wheat: buildWheat, sail: buildSail, race: buildRace } satisfies Record<string, () => RoundGarden>;
const isRoundGarden = (id: string): id is keyof typeof ROUND_GARDENS => id in ROUND_GARDENS;

/** Zonder `kind` is het een duif. */
export type AnimalView = AnimalPose & { id: number; kind?: AnimalKind; /** Dit dier zit in een RC-auto. */ car?: CarState };

export interface ScreenPoint {
  x: number;
  y: number;
}

/** Een materiaal dat nog nooit getekend is, met alles wat ervan gemaakt is. */
interface Newcomer {
  material: THREE.Material;
  objects: THREE.Object3D[];
  /** Hoe ver de browser is met de shader. */
  state: 'nieuw' | 'bezig' | 'klaar';
}

/** Alles wat zichtbaar is, op materiaal gesorteerd. */
function newcomersIn(root: THREE.Object3D): Newcomer[] {
  const all = new Map<THREE.Material, Newcomer>();
  root.traverseVisible((object) => {
    const { material } = object as Partial<THREE.Mesh>;
    for (const one of Array.isArray(material) ? material : material ? [material] : []) if (one.visible) {
      const newcomer = all.get(one) ?? { material: one, objects: [], state: 'nieuw' };
      all.set(one, newcomer);
      newcomer.objects.push(object);
    }
  });
  return [...all.values()];
}

/** Laat iets nieuws zo veel mogelijk shaders delen met wat er al staat. */
function fewShaders(object: THREE.Object3D): void {
  joinFamilies(object);
  shareCasters(object);
}

export class SceneView {
  readonly garden: GardenView;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(FIELD_OF_VIEW, 1, 0.03, 90);
  private readonly animals = new Map<number, Animal>();
  private readonly daylight: Daylight;
  private readonly reflections: Reflections;
  /** Nabewerking, alleen als de computer dat aankan. */
  private readonly post: Post | null;
  /** De tuinen die al gebouwd zijn, en die waar nu gespeeld wordt. */
  private readonly roundGardens = new Map<string, RoundGarden>();
  private roundGarden: RoundGarden | null = null;
  /** De kamers achter de binnendeur, alleen bij Hide & seek. */
  private hideHouse: THREE.Group | null = null;
  private child: PetrykChild | null = null;
  /** Het slablaadje als het los ligt. */
  private leaf: THREE.Mesh | null = null;
  private leafSpot: LeafSpot | null = null;
  private time = 0;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  /** De kippen uit de kooien. */
  readonly coop: Coop;
  /** Wat de kippen het laatst hoorden van het spel, en of ze dit beeld al bewogen hebben. */
  private coopState: CoopState | null = null;
  private isCoopMoved = false;
  private readonly frustum = new THREE.Frustum();
  private readonly ball = new THREE.Sphere();
  private readonly football = new FootballView();
  private readonly spray: SandSpray;
  /** De kraan en de tuinslang in de lobbytuin. */
  readonly hose: HoseView;
  /** De waslijn in de lobbytuin, en wat iemand daarvan aanheeft. */
  readonly wash: WashView;
  private readonly motes = new Motes();
  /** Regen, storm en wat daarbij hoort. */
  readonly weather: WeatherView;
  /** Alles wat door de lucht zweeft. Dat hoort niet stil op een foto te staan. */
  private readonly adrift = new THREE.Group();
  /** Het feest na een toernooi, en de tuin zoals die ervoor was. */
  private readonly stage = new RaceStage();
  private podium: { ceremony: Ceremony; view: PodiumView; before: GameMap | null; parts: readonly Newcomer[] } | null = null;
  private puffs: Puff[] = [];
  private fallen: Fallen[] = [];
  /** Dieren die knipperen, en tot welk moment. */
  private readonly blinking = new Map<number, number>();
  private readonly rig = new CameraRig();
  private view = FIELD_OF_VIEW;
  private width = 0;
  private height = 0;
  private readonly sharpness = new Sharpness(window.devicePixelRatio, quality().steps, quality().slowFrame, quality().post);
  /** Telt beelden, want niet alles hoeft elk beeld opnieuw. */
  private frames = 0;
  /** Wanneer het vorige beeld begon, in milliseconden. */
  private drawnAt = performance.now();
  /** Zoveel seconden mag de sluier nog blijven. */
  private veil = 0;
  /** En zoveel daarvan voor wat niet in beeld is. */
  private patience = 0;
  /** Zijn de shaders van de nabewerking vertaald? */
  private isPostReady = false;
  /** Is van deze tuin al bekend wat er nog nooit getekend is? */
  private isSorted = false;
  /** Hoeveel er achter de sluier nog te doen was toen die ervoor kwam. Telt voor het balkje op het laadscherm. */
  private toDraw = 0;
  /** Materialen die nog nooit getekend zijn en wel in beeld. Die komen achter de sluier een paar tegelijk aan de beurt. */
  private unseen: Newcomer[] = [];
  /** Materialen buiten beeld. Die volgen als de sluier weg is. */
  private later: Newcomer[] = [];

  constructor(private readonly canvas: HTMLCanvasElement, private map: GameMap) {
    const { tier } = quality();
    // Met nabewerking komt de tuin in een eigen beeld, met gladde randen en diepte. De pagina krijgt dan alleen het resultaat.
    const isDirect = !quality().post || !videoCard().floats;
    // Three.js vraagt altijd om een doorzichtig beeld. Dit is dicht, en dan hoeft de browser het niet met de pagina te mengen.
    const context = canvas.getContext('webgl2', { alpha: false, depth: isDirect, stencil: false, antialias: isDirect, powerPreference: 'high-performance' });
    this.renderer = new THREE.WebGLRenderer({ canvas, ...(context && { context }) });
    const post = !isDirect && drawsFloats(this.renderer);
    // Fouten in een shader opvragen betekent wachten op de videokaart. De tests en `npm run dev` letten er al op.
    this.renderer.debug.checkShaderErrors = import.meta.env.DEV;
    this.renderer.setOpaqueSort(byDepth);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = post ? THREE.NoToneMapping : THREE.CustomToneMapping;
    this.renderer.toneMappingExposure = EXPOSURE;
    this.weather = new WeatherView(map);
    this.daylight = new Daylight(this.renderer, this.scene, this.weather.blend);
    this.tellRooms(true);
    this.post = post ? new Post(this.renderer, this.daylight.sun) : null;
    void Promise.resolve(this.post?.prepare()).then(() => { this.isPostReady = true; });
    this.daylight.cover(map);
    this.reflections = new Reflections(this.renderer, this.scene);
    this.reflections.cover(map);

    this.spray = new SandSpray(tier === 'laag');
    this.motes.cover(map);
    this.adrift.add(this.motes.root, this.weather.root);
    this.scene.addEventListener('childadded', ({ child }) => fewShaders(child));
    this.scene.add(this.spray.root, this.adrift, this.stage.root, this.football.root, warmFeather());
    this.garden = buildGarden();
    const { root: garden, innerDoor } = this.garden;
    bakeGarden(garden.getObjectByName(KITCHEN) as THREE.Group, [innerDoor]);
    bakeGarden(innerDoor as THREE.Group, []);
    this.coop = new Coop(this.garden.cages, undefined, (hen) => { fewShaders(hen); return this.translateWhole(hen); });
    this.hose = new HoseView(this.garden.bowlGlow);
    this.wash = new WashView(this.garden.bowlGlow);
    this.garden.root.add(this.hose.root, this.wash.root);
    this.scene.add(this.garden.root, this.coop.root, this.hose.water);
    // Eén keer per beeld is genoeg, zie `render`. Anders gebeurt het voor elk spiegelbeeld opnieuw.
    this.scene.matrixWorldAutoUpdate = false;
    // Bestelt meteen de plaatjes voor de veren.
    plumageMaterial();
    setRooms(indoorsOf(map));
    canvas.addEventListener('webglcontextrestored', () => {
      bakeAgain();
      relightRooms();
    });
    this.unveil(false);
    this.sharpness.rest();
    this.resize();
  }

  /**
   * Het weer in alle tuinen. Het schuift in een paar seconden over. Met `instant` is het er meteen, voor wie net binnenkomt.
   * Alleen beeld en geluid: aan de spelregels verandert niets.
   */
  setWeather(weather: Weather, instant = false): void {
    if (this.weather.forced || !this.weather.blend.set(weather, instant)) return;
    this.daylight.turn();
    this.tellRooms(instant);
    this.isTurning = true;
  }

  private isTurning = false;

  /** Hoeveel licht er nu door de ramen komt. */
  private tellRooms(instant: boolean): void {
    const { weather } = this.weather.blend;
    const { pane, sun } = LOOKS[weather];
    setOutside({ name: weather, pane, sunDirection: SUN, sunColor: SUNSHINE.clone().multiplyScalar(sun) }, instant);
  }

  /** Zet lucht, licht en regen zoals ze op dit moment zijn. */
  private updateWeather(dt: number): void {
    const { weather, daylight, post, reflections } = this;
    weather.update(dt, this.scene, this.camera.position, this.calm.matches, this.veil > 0);
    daylight.show(weather.flash);
    const { look, blend } = weather;
    shinePanes(look.pane);
    if (post) post.sunshine = Math.max(look.sun, look.moon);
    if (!this.isTurning || !blend.isDone) return;
    // Ramen en water spiegelen nog het vorige weer.
    this.isTurning = false;
    reflections.renew();
  }

  /** Is dit de tuin die je nu ziet? */
  isIn(map: GameMap): boolean {
    return map.id === this.map.id;
  }

  /** Wisselt van tuin. De grote tuin en de rest van het huis worden pas gebouwd als ze voor het eerst nodig zijn. */
  setMap(map: GameMap): void {
    if (map === this.map) return;
    const isSame = this.isIn(map);
    this.map = map;
    this.placeChild(map);
    // Dezelfde tuin, maar het kindje loopt of staat ergens anders, of de parkourbaan is weg.
    if (isSame) {
      this.roundGarden?.setCourse?.(map.course !== undefined);
      return;
    }
    const { id } = map;
    if (isRoundGarden(id) && !this.roundGardens.has(id)) {
      const built = ROUND_GARDENS[id]();
      this.roundGardens.set(id, built);
      this.scene.add(built.root);
    }
    this.roundGarden = this.roundGardens.get(id) ?? null;
    this.roundGarden?.setCourse?.(map.course !== undefined);
    for (const { root } of this.roundGardens.values()) {
      const isLeft = root.visible && root !== this.roundGarden?.root;
      root.visible = root === this.roundGarden?.root;
      // Na een toernooi stonden er op een telefoon anders zeven tuinen in het geheugen van de videokaart.
      if (isLeft && quality().tier === 'laag') freeShapes(root);
    }
    this.garden.root.visible = !this.roundGarden;
    const inHouse = map.hide !== undefined;
    if (inHouse && !this.hideHouse) {
      this.hideHouse = buildHideHouse();
      bakeGarden(this.hideHouse, []);
      this.scene.add(this.hideHouse);
    }
    if (this.hideHouse) this.hideHouse.visible = inHouse;
    this.garden.innerDoor.visible = !inHouse;
    setRooms(indoorsOf(map));
    this.showPetryk(null);
    this.daylight.cover(map);
    this.weather.cover(map);
    this.reflections.cover(map);
    this.motes.cover(map);
    this.unveil(false);
    this.sharpness.rest();
    this.clearAnimals();
  }

  /** Hoe ver de tuin klaar is, van 0 tot 1. Bij 1 kun je hem zien. */
  get ready(): number {
    if (this.veil <= 0) return 1;
    if (!this.isSorted) return 0;
    const left = this.unseen.length * 3 + this.later.length;
    this.toDraw = Math.max(this.toDraw, left);
    return 0.95 * (1 - left / Math.max(1, this.toDraw));
  }

  /** Een tuin waar de oppervlakken nog niet van klaar zijn, blijft even achter een sluier. */
  private unveil(ready: boolean): void {
    this.veil = ready ? 0 : LONGEST_VEIL;
    this.patience = PATIENCE;
    for (const { material } of [...this.unseen.splice(0), ...this.later]) material.visible = true;
    if (!ready) {
      this.isSorted = false;
      this.toDraw = 0;
      this.later = [];
    }
    this.canvas.classList.toggle('veiled', !ready);
  }

  /** Het kindje is er alleen als er Petryk gespeeld wordt. */
  private placeChild(map: GameMap): void {
    if (map.petryk && !this.child) {
      this.child = new PetrykChild();
      this.scene.add(this.child.root);
    }
    this.child?.enter(map);
  }

  /** Waar het slablaadje los ligt, en wat het kindje doet. */
  showPetryk(round: ChildNews & Pick<PetrykInfo, 'leaf'> | null): void {
    this.child?.tell(round);
    const leaf = (this.leafSpot = round?.leaf ?? null);
    if (leaf && !this.leaf) {
      this.leaf = createLeaf();
      this.leaf.scale.setScalar(1.4);
      this.scene.add(this.leaf);
    }
    if (this.leaf) this.leaf.visible = leaf !== null;
  }

  /** Laat een dier knipperen, omdat het net geraakt is. */
  blink(id: number, seconds: number): void {
    this.blinking.set(id, this.time + seconds);
  }

  private isBlinkedOut(id: number): boolean {
    const left = (this.blinking.get(id) ?? 0) - this.time;
    if (left <= 0) this.blinking.delete(id);
    return left > 0 && !this.calm.matches && (left * BLINKS) % 1 > 0.55;
  }

  /** De voerbak waar je nu bij staat, of null. */
  showNearBowl(id: string | null, dt: number): void {
    this.garden.bowlGlow.update(id, dt, this.calm.matches);
  }

  /** De kooien en hun kippen. Elk beeld aanroepen, ook tijdens een ronde: dan ruimen ze zichzelf op. */
  updateCoop(state: CoopState, ears: CoopEars, dt: number): void {
    const { camera, map, garden, frustum, ball } = this;
    this.coopState = state;
    this.isCoopMoved = true;
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(LOOK.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    this.coop.update(state, { map, dt, calm: this.calm.matches, camera: camera.position, sees: (x, y, z, around = 0) => {
      ball.center.set(x, y, z);
      ball.radius = around;
      return frustum.intersectsSphere(ball);
    } }, ears);
    // Een kip die los loopt wordt ook nat. In een kooi zit ze onder een dak.
    for (const { where, rig } of this.coop.visible) {
      const coat = this.weather.coat(rig, { x: rig.x, y: rig.floor + rig.air, z: rig.z }, dt, where === 'kooi');
      if (coat) soakAnimal(rig.stand, coat.wet);
    }
    if (!garden.root.visible) return;
    for (const [id, cage] of Object.entries(garden.cages) as [keyof typeof garden.cages, (typeof garden.cages)['tag']][]) {
      const { x, z } = layout.cages[id];
      cage.update(dt, this.calm.matches, (sound) => ears.play(sound, { x, y: 0.4, z }));
    }
  }

  /** De auto's, de nestkastjes en wat er op de baan ligt. Null ruimt alles op. */
  showRace(race: RaceInfo | null, map: RaceMap): void {
    this.stage.show(race, map);
  }

  /** De was, en wie er iets van aanheeft. Na `updateAnimals`. Geeft terug wat er net aan de lijn is teruggekomen. */
  showWash(state: WashState, dt: number): Weather[] {
    return this.wash.update(state, (id) => {
      const animal = this.animals.get(id);
      // Wie aan het veranderen is, krijgt zijn kleren aan zodra het nieuwe dier er staat.
      return animal && (animal.changing === null || animal.swapped) ? { model: animal.model, kind: animal.kind } : null;
    }, dt, this.calm.matches);
  }

  /** De voetbal in de lobbytuin en de stand op het krijtbord. Zonder bal is er een ronde bezig. */
  showBall(ball: BallView | null): void {
    this.football.show(ball);
    this.garden.score.write(ball?.left ?? 0, ball?.right ?? 0);
  }

  /** Een doelpunt in de pot die hier ligt: er stuiven stof en veertjes uit, en de kip bij Start juicht mee. */
  celebrateGoal({ x, z }: { x: number; z: number }): void {
    if (!this.calm.matches) this.puff({ id: 0, x, y: this.map.terrain(x, z), z, yaw: 0, speed: 0, pecks: 0 });
    this.coop.cheer();
  }

  hasMoleBehind(car: { id: number; x: number; z: number; yaw: number }): boolean {
    return this.stage.hasMoleBehind(car);
  }

  setShedDoor(open: boolean): void {
    this.roundGarden?.setDoor(open);
  }

  /** `turned` is 0 met haar gezicht naar de boom en 1 naar de spelers. `glow` is hoe fel haar ogen branden, van 0 tot 1. */
  setGirl(turned: number, glow: number): void {
    this.roundGarden?.girl?.turn(turned);
    this.roundGarden?.girl?.glow(glow);
  }

  /** Zet een tijd op de klok aan de achterwand, zoals `1:30`. Bij rood licht zijn de cijfers rood. */
  setWallClock(text: string, isRed = false): void {
    this.roundGarden?.setClock?.(text, isRed);
  }

  /**
   * Volgt de maat van het canvas zelf. Op een telefoon verandert die ook als de adresbalk verdwijnt, en op een computer
   * verandert de scherpte van het scherm als je het venster naar een ander scherm sleept.
   */
  private resize(): void {
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const page = Math.max(1, width * height);
    this.sharpness.deviceRatio = window.devicePixelRatio;
    this.sharpness.most = Math.max(Math.sqrt(MANY_PIXELS / page), Math.min(1, Math.sqrt(MOST_PIXELS / page)));
    const finest = Math.min(this.sharpness.deviceRatio, this.sharpness.most);
    if (this.post) this.post.share = this.reflections.share = this.sharpness.ratio / finest;
    const ratio = this.post ? finest : this.sharpness.ratio;
    if (width === this.width && height === this.height && ratio === this.renderer.getPixelRatio()) return;
    [this.width, this.height] = [width, height];
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / Math.max(1, height);
    this.applyView();
  }

  /** Op een smal scherm kijkt de camera hoger en lager, anders zie je opzij bijna niets. */
  private applyView(): void {
    const half = THREE.MathUtils.degToRad(MIN_WIDE_VIEW + this.view - FIELD_OF_VIEW) / 2;
    const tall = 2 * THREE.MathUtils.radToDeg(Math.atan(Math.tan(half) / this.camera.aspect));
    this.camera.fov = Math.max(this.view, tall);
    this.camera.updateProjectionMatrix();
  }

  /** Zet elk dier op zijn plek. Nieuwe dieren landen, vertrokken dieren verdwijnen. */
  updateAnimals(all: readonly AnimalView[], dt: number): void {
    // Wie in een auto zit, beweegt met die auto mee.
    this.stage.update(all.filter(({ car }) => car), dt, this.calm.matches);
    const poses = all.filter(({ car }) => !car);
    const present = new Set<number>();
    const { trampoline } = this.garden;
    trampoline.update(poses, this.map.trampoline, dt, this.calm.matches);
    for (const pose of poses) {
      const kind = pose.kind ?? 'pigeon';
      present.add(pose.id);
      let animal = this.animals.get(pose.id);
      const inLobby = this.map.id === 'garden';
      // In een ronde betekent een ander levensgetal alleen dat het dier is verplaatst.
      const restarts = inLobby && animal !== undefined && animal.pose.life !== pose.life;
      if (animal && restarts) {
        // Dit dier valt om waar je het net nog zag. De speler gaat verder met een nieuw dier.
        this.fallen.push(new Fallen(animal.model, animal.pose, groundHeight(animal.pose.x, animal.pose.z, animal.pose.y, this.map)));
        animal = undefined;
      }
      if (!animal) {
        animal = { kind, model: createAnimal(kind), changing: null, swapped: false, pose, rest: 0 };
        this.animals.set(pose.id, animal);
        // In een ronde landt niemand: iedereen staat er al.
        if (!inLobby) animal.model.settle();
        else if (restarts) animal.model.land(RESTART_TIME);
        this.scene.add(animal.model.root);
      } else if (animal.kind !== kind) {
        Object.assign(animal, { kind, changing: 0, swapped: false });
        this.puff(pose);
      }
      // Van de parkourbaan gevallen: weg in een wolkje, en knipperend terug op het controlepunt.
      if (this.map.course && animal.pose.life !== pose.life) {
        this.puff(animal.pose);
        this.puff(pose);
        this.blink(pose.id, FALLEN_BLINK);
      }
      if (animal.changing !== null) this.change(animal, dt);
      const floor = groundHeight(pose.x, pose.z, pose.y, this.map);
      animal.rest = restInSand(animal.rest, kind, animal.pose, pose, floor, this.map, dt);
      // Wie liever weinig beweging ziet, krijgt een kip die alleen rustig gaat liggen.
      const shake = this.calm.matches ? 0 : shakeAt(animal.rest);
      animal.model.bathe(isBathing(animal.rest), shake);
      animal.model.calm = this.calm.matches;
      if (shake > 0) this.spray.throw(pose.x, floor, pose.z, shake, dt, digs(kind) ? pose.yaw : undefined);
      animal.model.reach = this.coop.uproar.reachOf(pose.id);
      animal.model.update(pose, floor, dt, this.slope(pose.x, pose.z, floor));
      trampoline.carry(pose, animal.model.root);
      this.hose.soak(animal.model, pose, floor, dt, this.calm.matches, this.weather.coat(animal.model, pose, dt, animal.model.coated));
      animal.pose = pose;
    }
    this.pressGrass(all);
    this.spray.update(dt);
    this.fallen = this.fallen.filter((fallen) => {
      if (fallen.update(dt)) this.puff(fallen.pose);
      if (fallen.isGone) this.release(fallen.model);
      return !fallen.isGone;
    });
    this.puffs = this.puffs.filter((puff) => {
      const visible = puff.update(dt);
      if (!visible) puff.dispose();
      return visible;
    });
    for (const [id, { model }] of this.animals) {
      if (present.has(id)) continue;
      this.release(model);
      this.animals.delete(id);
    }
  }

  /** Vertelt de shaders waar dieren staan, zodat het gras daar platgaat. De dichtstbijzijnde tellen het eerst. */
  private pressGrass(animals: readonly AnimalView[]): void {
    const { x, z } = this.camera.position;
    const hens = this.coop.visible.filter(({ where }) => where !== 'kooi').map(({ rig }) => ({ x: rig.x, y: rig.floor + rig.air, z: rig.z, dead: false }));
    const poses = [...animals, ...hens, ...this.football.spots];
    const near = poses.length > MOST_FEET ? [...poses].sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z)) : poses;
    WORLD.feet.value.forEach((spot, i) => {
      const pose = near[i];
      if (pose) spot.set(pose.x, pose.y, pose.z, pose.dead ? 0.26 : 0.15);
      else spot.set(0, -99, 0, 0);
    });
  }

  /** Een wolk van stof en veren op de plek van een dier. */
  private puff({ x, y, z }: AnimalView): void {
    const puff = new Puff(x, y, z, (atX, atZ) => groundHeight(atX, atZ, y + 0.2, this.map));
    this.puffs.push(puff);
    this.scene.add(puff.root);
  }

  /** Hoe scheef het gras is. Boven op een voorwerp sta je altijd recht. */
  private slope(x: number, z: number, floor: number): Slope {
    const { terrain } = this.map;
    if (floor > terrain(x, z)) return { x: 0, z: 0 };
    const reach = 0.12;
    return {
      x: (terrain(x + reach, z) - terrain(x - reach, z)) / (2 * reach),
      z: (terrain(x, z + reach) - terrain(x, z - reach)) / (2 * reach),
    };
  }

  /** Het oude dier krimpt in het stof, het nieuwe springt eruit tevoorschijn. */
  private change(animal: Animal, dt: number): void {
    animal.changing! += dt;
    const time = animal.changing!;
    if (!animal.swapped && time >= SWAP_TIME) {
      const model = createAnimal(animal.kind);
      model.takeOver(animal.model);
      this.release(animal.model);
      this.scene.add(model.root);
      animal.model = model;
      animal.swapped = true;
    }
    const grown = Math.min(1, Math.max(0, (time - SWAP_TIME) / GROW_TIME));
    // Schiet even door de volle grootte heen, dat geeft een veerkrachtig effect.
    const size = animal.swapped ? 0.4 + 0.6 * (grown + Math.sin(grown * Math.PI) * 0.25) : 1 - 0.6 * (time / SWAP_TIME);
    animal.model.root.scale.setScalar(size);
    if (grown === 1) animal.changing = null;
  }

  /** Haalt een dier weg dat niet meer terugkomt. */
  private release({ root }: AnimalModel): void {
    this.scene.remove(root);
    forgetBones(root);
  }

  /** Voor een andere tuin: iedereen landt opnieuw. */
  clearAnimals(): void {
    this.coop.arrive();
    this.stage.clear();
    for (const { model } of this.animals.values()) this.release(model);
    this.animals.clear();
    this.blinking.clear();
    for (const { model } of this.fallen) this.release(model);
    this.fallen = [];
    for (const puff of this.puffs) puff.dispose();
    this.puffs = [];
    this.spray.clear();
    this.hose.clear();
    this.wash.clear();
  }

  /** Voor als je ineens ergens anders staat: de camera komt niet rustig bij, maar is er meteen. */
  jumpCamera(y: number): void {
    this.rig.jump(y);
  }

  // --- Het podium na een toernooi ---

  /** Wie liever weinig beweging ziet, heeft dat in zijn systeem ingesteld. */
  get isCalm(): boolean {
    return this.calm.matches;
  }

  /** Bouwt het podium alvast, onzichtbaar. De browser kan de shaders dan vertalen terwijl je nog naar de uitslag kijkt. */
  preparePodium(ceremony: Ceremony): void {
    this.endPodium();
    const view = new PodiumView(ceremony, this.calm.matches);
    const parts = newcomersIn(view.root);
    this.podium = { ceremony, view, before: null, parts };
    // Diep onder de grond ziet niemand het. Daar komt het stuk voor stuk alvast in beeld, anders staat het feest bij het begin stil.
    view.root.position.y -= UNDERGROUND;
    for (const object of parts.flatMap(({ objects }) => objects)) object.visible = false;
    this.scene.add(view.root);
    this.translate(parts);
    this.later.push(...parts);
  }

  /** Laat het feest zien zoals het na zoveel seconden is. `free` is het deel van het beeld waar geen paneel overheen staat. */
  showPodium(time: number, free: Frame['free'], dt: number): void {
    const { podium, camera } = this;
    if (!podium) return;
    const { ceremony, view } = podium;
    if (!podium.before) {
      podium.before = this.map;
      this.clearAnimals();
      this.setMap(ceremony.map);
      this.showPetryk(null);
      view.root.position.y += UNDERGROUND;
      for (const object of podium.parts.flatMap(({ objects }) => objects)) object.visible = true;
    }
    const calm = this.calm.matches;
    this.updateAnimals(ceremony.poses(time, calm), dt);
    view.update(time, this.canvas.height * (this.post?.share ?? 1));
    this.updateFieldOfView(0, dt);
    const { clientWidth: width, clientHeight: height } = this.canvas;
    const { x, y, z, yaw, pitch } = shootPodium(ceremony, { width, height, tall: Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2), free }, time, calm);
    camera.position.set(x, y, z);
    camera.rotation.set(pitch, yaw, 0, 'YXZ');
    this.lookAtCrowd(dt);
  }

  /** Ruimt het podium op. De tuin is daarna weer zoals hij was. */
  endPodium(): void {
    const { podium } = this;
    if (!podium) return;
    this.podium = null;
    podium.view.dispose();
    if (!podium.before) return;
    this.clearAnimals();
    this.setMap(podium.before);
  }

  /** Hoeveel meter de camera achter je dier staat. */
  set cameraDistance(distance: number) {
    this.rig.wanted = distance;
  }

  /** `side` is de schouder waar je overheen kijkt: -1 is links, 1 is rechts en 0 is recht erachter. */
  updateCamera(x: number, y: number, z: number, yaw: number, pitch: number, side: -1 | 0 | 1, dt: number): void {
    // Op een smal scherm minder opzij, anders loopt je dier bijna uit beeld.
    const share = Math.min(1, this.camera.aspect / NARROW);
    this.rig.update(this.map, { x, y, z }, yaw, pitch, side * share, dt);
    const { position } = this.camera;
    position.copy(this.rig.position);
    this.camera.rotation.set(this.rig.pitch, this.rig.yaw, 0, 'YXZ');
    this.lookAtCrowd(dt);
    this.stage.clearView(position, { x, z });
  }

  /** Een dier dichtbij krijgt meer haren en veren. Dieren die net geraakt zijn, knipperen. */
  private lookAtCrowd(dt: number): void {
    crowdAt([...[...this.animals.values()].map(({ model: { root } }) => root), ...this.stage.roots, ...this.coop.visible.map(({ rig }) => rig.stand)].map(({ position }) => position.distanceTo(this.camera.position)), dt);
    for (const id of [...this.blinking.keys()]) {
      const root = this.animals.get(id)?.model.root;
      // Is het knipperen klaar, dan staat het dier er weer.
      if (root) root.visible = !this.isBlinkedOut(id);
    }
  }

  /** Waar de camera staat en waar hij heen kijkt, ook om vanaf daar te luisteren. */
  get viewpoint(): { x: number; y: number; z: number; yaw: number } {
    const { x, y, z } = this.camera.position;
    return { x, y, z, yaw: this.camera.rotation.y };
  }

  /** Kijkt iets wijder als je rent, wat sneller aanvoelt. Niet voor wie beweging in zijn systeem heeft uitgezet. */
  updateFieldOfView(speed: number, dt: number, extra = 0): void {
    const wanted = FIELD_OF_VIEW + (this.calm.matches ? 0 : RUN_VIEW * runShare(speed) + extra);
    if (Math.abs(wanted - this.view) < 0.01) return;
    this.view += (wanted - this.view) * Math.min(1, dt * 5);
    this.applyView();
  }

  /** Plek op het scherm boven een dier, of null als dat achter de camera zit. */
  labelPoint(id: number): ScreenPoint | null {
    const riding = this.stage.positionOf(id);
    const position = riding ?? this.animals.get(id)?.model.root.position;
    return position ? this.screenPoint(position.x, position.y + (riding ? 0.85 : 0.58), position.z) : null;
  }

  /** Waar een plek in de wereld op het scherm staat, of null als die achter de camera zit. */
  screenPoint(x: number, y: number, z: number): ScreenPoint | null {
    const point = new THREE.Vector3(x, y, z).project(this.camera);
    if (point.z > 1) return null;
    return { x: (point.x * 0.5 + 0.5) * this.canvas.clientWidth, y: (0.5 - point.y * 0.5) * this.canvas.clientHeight };
  }

  /**
   * Zet op een rij wat er nog nooit getekend is. De videokaart maakt een materiaal pas echt klaar als hij het voor het eerst
   * tekent. Voor een hele tuin ineens duurt dat seconden, en al die tijd reageert ook het menu niet. Daarom een paar per
   * beeld: eerst wat je ziet, en de rest als de sluier weg is.
   */
  private sortNewcomers(): void {
    this.isSorted = true;
    this.camera.updateMatrixWorld();
    this.scene.updateMatrixWorld();
    const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse));
    const all = newcomersIn(this.scene);
    this.unseen = all.filter(({ objects }) => objects.some((object) => !object.frustumCulled || view.intersectsObject(object)));
    this.later = all.filter((newcomer) => !this.unseen.includes(newcomer));
    bakeFirst(new Set(this.unseen.flatMap(({ material }) => Object.values(material).filter((value) => value instanceof THREE.Texture))));
    // Ook wat nu buiten beeld staat: de camera draait achter de sluier nog bij, en de vijver ziet meer dan jij.
    for (const { material } of all) material.visible = false;
  }

  /** Laat de browser een paar shaders vertalen. Wie eerder tekent, wacht op elke shader apart, en dan staat de hele pagina stil. */
  private translateSome(): void {
    this.translate([...this.unseen, ...this.later].filter(({ state }) => state === 'nieuw').slice(0, TRANSLATED_PER_FRAME));
  }

  private translate(newcomers: readonly Newcomer[]): void {
    const translate = () => {
      for (const newcomer of newcomers) {
        newcomer.state = 'bezig';
        void Promise.all(newcomer.objects.map((object) => this.compile(object))).then(() => { newcomer.state = 'klaar'; });
      }
    };
    if (this.post) this.post.within(translate);
    else translate();
  }

  private compile(object: THREE.Object3D): Promise<unknown> {
    return Promise.all([this.renderer.compileAsync(object, this.camera, this.scene), translateShadow(this.renderer, object, this.camera, this.scene)]);
  }

  /** Laat de browser de shaders van iets nieuws vertalen, en wacht tot dat klaar is. */
  private translateWhole(object: THREE.Object3D): Promise<unknown> {
    let done: Promise<unknown> = Promise.resolve();
    const start = () => { done = this.compile(object); };
    if (this.post) this.post.within(start);
    else start();
    return done;
  }

  /** Haalt er een paar uit de rij die de browser vertaald heeft. */
  private takeReady(from: Newcomer[], count: number): Newcomer[] {
    const ready = from.filter(({ state }) => state === 'klaar').slice(0, count);
    for (const newcomer of ready) from.splice(from.indexOf(newcomer), 1);
    return ready;
  }

  /** Tekent één keer wat buiten beeld staat. Anders hapert het als je je voor het eerst omdraait. */
  private drawLater(newcomers: readonly Newcomer[]): () => void {
    const culled = newcomers.flatMap(({ objects }) => objects).filter(({ frustumCulled }) => frustumCulled);
    for (const object of culled) object.frustumCulled = false;
    return () => { for (const object of culled) object.frustumCulled = true; };
  }

  /** Met `hurry` wordt er nergens op gewacht: dan is dit beeld meteen af, hoe lang het ook duurt. */
  render(dt: number, hurry = false): void {
    const now = performance.now();
    if (dt > 0) this.sharpness.watch((now - this.drawnAt) / 1000);
    this.drawnAt = now;
    // Tijdens het podium stuurt het spel de kippen niet aan. In de tuin van het huis zie je ze dan nog wel.
    if (!this.isCoopMoved && this.coopState && this.garden.root.visible) this.updateCoop({ ...this.coopState, count: null, guests: [] }, QUIET, dt);
    this.isCoopMoved = false;
    // Achter de sluier merk je niet dat het maken van oppervlakken een beeld kost.
    bakeSome(this.veil > 0 ? 14 : 2, this.veil > 0);
    shapeAnimals(this.veil > 0 ? 10 : 2);
    this.updateWeather(dt);
    lightRooms(this.renderer, hurry, this.veil > 0);
    fadeRooms(this.renderer, dt);
    if (hurry) this.unveil(true);
    /** Wat er voor het eerst getekend wordt terwijl het buiten beeld staat. */
    let extra: Newcomer[] = [];
    let isReady = true;
    if (this.veil > 0) {
      this.veil -= dt;
      if (!this.isSorted) this.sortNewcomers();
      const fresh = this.isPostReady ? this.takeReady(this.unseen, NEW_PER_FRAME) : [];
      this.translateSome();
      isReady = this.isPostReady && (this.coop.isComplete || !this.coopState || !this.garden.root.visible) && this.unseen.length === 0 && !isBakingFirst() && !isLighting();
      if (isReady) {
        extra = this.takeReady(this.later, NEW_PER_FRAME);
        this.patience -= dt;
        isReady = this.patience <= 0 || (this.later.length === 0 && !isBaking());
      }
      for (const { material } of [...fresh, ...extra]) material.visible = true;
      // Achter de sluier heeft tekenen alleen zin als er iets nieuws bij komt.
      if (this.veil > 0 && !isReady && fresh.length + extra.length === 0) return;
      if (this.veil <= 0 || (isReady && !this.reflections.isMissing)) this.unveil(true);
    } else if (this.frames % LATER_EVERY === 0) {
      extra = this.takeReady(this.later, 1);
      for (const { objects } of extra.filter((part) => this.podium?.parts.includes(part))) for (const object of objects) object.visible = true;
    }
    const restore = this.drawLater(extra);
    // Zolang er nog dingen buiten beeld bij komen, zegt het tempo niets.
    if (this.later.length === 0 && !isBaking() && this.sharpness.frame(dt)) this.post?.use(this.sharpness.step);
    this.resize();
    // Het spiegelbeeld in de vijver mag op een snel scherm om het andere beeld. De schaduw niet: een dier dat loopt krijgt
    // dan steeds een beeld lang de schaduw van waar het net was, en dat knippert.
    const mirrors = hurry || !this.sharpness.isSwift || this.frames % 2 === 0;
    this.frames++;
    this.roundGarden?.update(dt);
    this.time += dt;
    WORLD.time.value = this.time;
    if (this.child?.root.visible) this.child.update(dt);
    if (this.leaf && this.leafSpot) {
      // Zweeft net boven het gras en draait rond, zodat het opvalt.
      const { x, y, z } = this.leafSpot;
      this.leaf.position.set(x, y + 0.05 + Math.sin(this.time * 2.5) * 0.025, z);
      this.leaf.rotation.set(-0.45, this.time * 1.2, 0, 'YXZ');
    }
    this.daylight.update();
    this.motes.update(this.time, this.canvas.height * (this.post?.share ?? 1), this.calm.matches || (this.weather.look.sun <= 0 && this.veil <= 0));
    // Een tuin die uit staat rekent Three.js anders gewoon mee, en aan het eind van een toernooi zijn dat er zes.
    for (const child of this.scene.children) if (child.visible) child.updateMatrixWorld();
    const moving = [...[...this.animals.values(), ...this.fallen].map(({ model }) => model.root), ...this.stage.roots, ...this.coop.visible.flatMap(({ rig, props }) => [rig.stand, ...props.children]), ...(this.child ? [this.child.root] : [])];
    withBones(this.renderer, moving, () => {
      this.reflections.update(this.camera, dt, this.adrift, isReady ? this.later.map(({ material }) => material) : null, mirrors);
      if (this.post) this.post.render(this.scene, this.camera);
      else this.renderer.render(this.scene, this.camera);
    });
    restore();
  }
}
