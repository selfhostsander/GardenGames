/** Eén stap op de ladder van mooi naar snel. Wat er niet staat, is uit. */
export interface Step {
  /** Zo groot wordt het beeld getekend, als deel van het scherpste. Grover dan één beeldpunt per pixel van de pagina wordt het niet. */
  share: number;
  /** Zo veel grover dan dat toch, als er niets anders meer helpt. */
  under?: number;
  /** Zonnestralen in de lucht. */
  shafts?: boolean;
  /** Schaduw in hoeken en onder dingen. */
  occlusion?: boolean;
  /** Zoveel metingen per beeldpunt houden randen glad. */
  samples?: number;
  /** Een tikje onscherp wat ver weg of vlak voor de camera is. */
  blur?: boolean;
  /** Gloed om felle dingen. */
  glow?: boolean;
}

/** Het scherpste beeld waar een ladder mee begint. */
export interface Finest {
  /** Zoveel beeldpunten per pixel van de pagina, hoogstens. */
  ratio: number;
  /**
   * Met zoveel beeldpunten begint een groot of heel fijn scherm, en het rekt dat een beetje op. Is dat minder dan één
   * beeldpunt per pixel van de pagina, dan mag het tot de tweede grens, want daaronder wordt het echt vaag.
   */
  pixels: readonly [many: number, most: number];
}

const full = { shafts: true, occlusion: true, samples: 4, blur: true, glow: true };
/** Een telefoon of tablet heeft geen nabewerking, dus daar telt alleen de scherpte. */
export const PHONE_STEPS: readonly Step[] = [{ share: 1 }, { share: 0.75 }, { share: 0.575 }];
/** Een computer gaat eerst grover tekenen en zet daarna onderdelen uit: eerst wat je het minst mist. */
export const COMPUTER_STEPS: readonly Step[] = [
  ...[1, 0.9, 0.8, 0.7, 0.6, 0.5].map((share) => ({ ...full, share })),
  { ...full, share: 0.5, blur: false },
  { ...full, share: 0.5, blur: false, shafts: false },
  { ...full, share: 0.5, blur: false, shafts: false, samples: 2 },
  { ...full, share: 0.5, blur: false, shafts: false, samples: 2, under: 0.85 },
  { ...full, share: 0.5, blur: false, shafts: false, samples: 2, under: 0.85, occlusion: false },
  { share: 0.5, under: 0.7, samples: 2 },
];

/** Een snelle videokaart begint op elk scherm tot en met 4K zo scherp als het scherm zelf. Zie `resize` in src/render/scene.ts. */
export const SHARPEST: Finest = { ratio: 2, pixels: [8_400_000, 8_400_000] };
/** Een telefoon, en een videokaart waarvan we niet weten hoe snel hij is. */
export const USUAL_FINEST: Finest = { ratio: 2, pixels: [3_000_000, 4_000_000] };
/** Een eenvoudige videokaart. */
export const MODEST_FINEST: Finest = { ratio: 1.5, pixels: [3_000_000, 4_000_000] };
/** Met zoveel beeldpunten is een beeld nog goed genoeg om licht en schaduw aan te laten staan. */
const PLENTY = 3_000_000;

/** Duurt een beeld langer dan dit, dan hapert het. */
export const PHONE_SLOW = 0.028;
/** Een computer hoort 60 beelden per seconde te halen. */
export const COMPUTER_SLOW = 0.022;
/** Zoveel beelden telt hij mee, of zoveel seconden als het heel traag gaat. Bij dit deel trage beelden gaat hij omlaag. */
const WINDOW = 90;
const [LONG_ENOUGH, LEAST] = [1, 20];
const TOO_MANY = 0.5;
/** Probeert hij iets mooiers, dan mag er bijna niets haperen, en dan kijkt hij korter. Zo merk je bijna niets van een mislukte poging. */
const HARDLY_ANY = 0.1;
const GLANCE = 30;
/** Zoveel stappen tegelijk mag hij omlaag. Bij de keer daarna weet hij beter hoeveel er nodig is. */
const LEAP = 3;
/** Zoveel beelden na het laden van een tuin tellen niet mee, want dan moet er nog van alles klaargezet worden. */
const LOADING = 45;

/** In de spaarstand tekent een browser precies zo vaak, ook als de computer meer kan. */
const SAVING = 1 / 30;
/** Is dit deel van de beelden daar precies even lang, dan lijkt het op de spaarstand. */
const EVEN = 0.85;

/** Zit er zoveel seconden tussen twee beelden, dan stond het spel stil, bijvoorbeeld omdat er een ander venster voor staat. */
const PAUSE = 0.5;

/** Zo vaak per seconde is vaak genoeg, ook als het scherm nog sneller kan. */
const PLENTY_FAST = 1 / 100;
/** Zoveel langer mag een beeld duren na een stap mooier, want een klein beetje is ruis. */
const ROOM = 1.03;
/** Een scherm dat vaker ververst dan dit, noemen we snel. */
const SWIFT = 1 / 85;

/** Zoveel seconden moet een stap goed gaan voordat we hem onthouden. Daarna telt één slechte seconde niet meer. */
const PROVEN = 15;
/** Na zoveel seconden zonder haperen probeert hij een stap mooier. Lukt dat niet, dan wacht hij de keer daarna twee keer zo lang. */
const [CALM, LONGEST] = [30, 480];

/** Onthoudt op dit apparaat welke stap goed ging, zodat het de volgende keer niet eerst hapert. */
export interface Memory {
  read(): { step: number; saves: boolean } | null;
  write(known: { step: number; saves: boolean }): void;
}

/**
 * Tekent eenvoudiger als een telefoon of computer het niet bijhoudt. Dat is na een seconde al te zien, en hoe trager het
 * gaat, hoe meer stappen hij tegelijk zet. Gaat het daarna een tijd goed, dan probeert hij het steeds mooier: misschien was
 * het maar even druk. Bij een andere tuin doet hij dat meteen, want dan hangt de sluier ervoor en ziet niemand het.
 *
 * Precies 30 beelden per seconde kan de spaarstand van de browser zijn. Dan kijkt hij even of de onderste stap sneller is.
 * Zo niet, dan ligt het niet aan het tekenen en blijft alles aan.
 *
 * Op een snel scherm (`chases`) mikt hij op 100 beelden per seconde. Daar levert hij wel wat scherpte voor in, maar geen
 * licht of schaduw: is dat niet genoeg, dan is hij tevreden met een gewoon tempo.
 */
export class Sharpness {
  private at = 0;
  private times: number[] = [];
  private time = 0;
  private skip = 0;
  /** Waar het haperen begon, en hoelang een beeld toen duurde. */
  private origin: { at: number; time: number } | null = null;
  /** Staat hij onderaan om te kijken of de browser het tempo laag houdt? */
  private isProbing = false;
  /** Houdt de browser het tempo laag? Dan is 30 beelden per seconde gewoon. */
  private saves = false;
  /** Hielp de hele ladder niets? Dan laat hij haperen met rust, tot het weer een tijd goed gaat of er een andere tuin komt. */
  private isSettled = false;
  /** Zoveel seconden gaat deze stap al goed. */
  private proven = 0;
  /** De stap waar hij vandaan kwam toen hij iets mooiers probeerde, en hoelang een beeld daar duurde. */
  private tried: { at: number; time: number } | null = null;
  /** Zoveel seconden moet het goed gaan voordat hij iets mooiers probeert. */
  private wait = CALM;
  /** Zoveel pogingen achter elkaar lukten. Dan is het drukke moment voorbij: de volgende komt sneller en gaat twee keer zo ver. */
  private streak = 0;
  /** Haalde de laatste reeks beelden de 100 niet? */
  private isBehind = false;
  /** Zoveel reeksen achter elkaar ging het nu te traag. */
  private bad = 0;
  /** Hoelang een beeld gemiddeld duurde, de laatste keer dat het goed ging. */
  private usual = Infinity;
  /** Zo snel ververst dit scherm, in seconden per beeld. Het kortste dat we een paar keer achter elkaar zagen. */
  private pace = Infinity;
  private readonly recent: number[] = [];
  private isChasing: boolean;
  /** De stap waar het mikken op 100 begon, en hoelang een beeld toen duurde. */
  private chase: { at: number; time: number } | null = null;
  /** Zo groot is het canvas op de pagina, in pixels van de pagina. */
  page = 1;

  /** `deviceRatio` verandert als je het venster naar een ander scherm sleept. */
  constructor(
    public deviceRatio: number,
    private readonly steps: readonly Step[] = PHONE_STEPS,
    private readonly slowFrame = PHONE_SLOW,
    private readonly chases = false,
    private readonly limit: Finest = SHARPEST,
    private readonly memory?: Memory,
  ) {
    this.isChasing = chases;
    const known = memory?.read();
    if (!known) return;
    this.saves = known.saves;
    // Eén stap mooier dan wat vorige keer nodig was. Was dat door een slecht moment, dan komt het zo vanzelf weer goed.
    const step = Math.min(this.steps.length - 1, known.step);
    if (step > 0) [this.tried, this.at] = [{ at: step, time: Infinity }, step - 1];
  }

  get step(): Step {
    return this.steps[this.at]!;
  }

  /** Beeldpunten per pixel van de pagina, zonder ladder. */
  get finest(): number {
    const { ratio, pixels: [many, most] } = this.limit;
    return Math.min(this.deviceRatio, ratio, Math.max(Math.sqrt(many / this.page), Math.min(1, Math.sqrt(most / this.page))));
  }

  get ratio(): number {
    return this.ratioOf(this.step);
  }

  private ratioOf({ share, under = 1 }: Step): number {
    const { finest } = this;
    return Math.min(finest, Math.max(finest * share, Math.min(1, Math.sqrt(PLENTY / this.page)))) * under;
  }

  /** Ververst dit scherm zo vaak dat je het niet ziet als iets maar om het andere beeld meebeweegt? */
  get isSwift(): boolean {
    return this.pace < SWIFT;
  }

  /** Haperen hoort er even bij, bijvoorbeeld omdat er iets geladen wordt. */
  rest(): void {
    this.times = [];
    this.time = 0;
    this.skip = LOADING;
  }

  /** Er komt een andere tuin in beeld. Daarna kan `step` anders zijn. */
  enter(): void {
    this.rest();
    this.bad = 0;
    this.isSettled = false;
    this.chaseAgain();
    // Ging iets mooiers pas nog mis, dan wacht hij gewoon zijn tijd af.
    if (this.proven >= (this.wait > CALM ? this.wait : PROVEN)) this.rise();
  }

  /** Mikt weer op 100, met een schone lei. */
  private chaseAgain(): void {
    this.isChasing = this.chases;
    this.chase = null;
  }

  /** Probeert een stap mooier. */
  private rise(): void {
    const up = this.isProbing ? null : this.better();
    if (up === null) return;
    this.tried = { at: this.at, time: this.usual };
    this.at = up;
    this.proven = 0;
    this.origin = null;
  }

  /** Kijkt hoe snel het scherm is, met de echte tijd sinds het vorige beeld. Hoort bij elk beeld, ook als er nog geladen wordt. */
  watch(dt: number): void {
    // Een browser tekent een venster dat je niet ziet soms maar één keer per seconde. Dat is geen trage computer.
    if (dt > PAUSE) this.rest();
    const { recent } = this;
    recent.push(dt);
    if (recent.length < 9) return;
    recent.shift();
    // Eén kort beeld komt soms na een lang beeld. Drie van de acht is geen toeval meer.
    this.pace = Math.min(this.pace, Math.max(0.003, [...recent].sort((a, b) => a - b)[2]!));
    // In de spaarstand komen er nooit snellere.
    if (this.pace < SAVING * 0.8) this.saves = false;
  }

  /** Geeft waar terug als `step` veranderd is. */
  frame(dt: number): boolean {
    if (this.skip > 0) {
      this.skip--;
      return false;
    }
    this.times.push(dt);
    this.time += dt;
    const { times, time, at } = this;
    if (times.length < (this.tried && this.proven === 0 ? GLANCE : WINDOW) && (time < LONG_ENOUGH || times.length < LEAST)) return false;
    this.times = [];
    this.time = 0;
    // Voor het gemiddelde telt één lang beeld hooguit als een traag beeld, anders weegt één hapering voor tien.
    if (this.judge(times, times.reduce((sum, dt) => sum + Math.min(dt, this.slowFrame), 0) / times.length)) this.remember(time);
    if (this.at === at) return false;
    this.proven = this.bad = 0;
    return true;
  }

  /** Kijkt naar één reeks beelden, en zet `at` op de stap die daarbij past. Geeft terug of het goed ging. */
  private judge(times: readonly number[], average: number): boolean {
    const over = (limit: number) => times.filter((dt) => dt > limit).length / times.length;
    // Wat gewoon is. Eén groot haperen telt zo niet voor tien beelden mee.
    const typical = [...times].sort((a, b) => a - b)[times.length >> 1]!;
    if (this.isProbing) {
      this.endProbe(typical);
      return false;
    }
    const { tried } = this;
    const slowFrame = this.saves ? Math.max(this.slowFrame, SAVING * 1.25) : this.slowFrame;
    const goal = Math.max(this.pace * ROOM, PLENTY_FAST);
    const isSlow = over(slowFrame) >= (tried ? HARDLY_ANY : TOO_MANY);
    const isBehind = (this.isBehind = this.chases && this.isSwift && average > goal);
    // Een volgende keer is het vast door iets anders druk, dus dan telt een nieuwe begintijd.
    if (!isBehind) this.chase = null;
    // Deze tuin kan het mooiere dus nog niet aan. De volgende keer wacht hij langer.
    if (tried && (isSlow || (isBehind && average > tried.time * ROOM))) {
      this.at = tried.at;
      this.tried = null;
      this.postpone();
      return false;
    }
    if (isSlow ? this.isSettled : !isBehind || !this.isChasing) {
      this.bad = 0;
      this.usual = average;
      return !isSlow;
    }
    // Wat al een tijd goed gaat, verandert niet door één slechte seconde.
    if (++this.bad < (isSlow ? (this.proven < PROVEN ? 1 : 2) : 3)) return false;
    // Wat eerder niet lukte, ging over een andere stap.
    this.streak = 0;
    this.wait = CALM;
    if (isSlow) this.fall(times, typical, slowFrame);
    else this.hurry(average, goal);
    return false;
  }

  /** Het loopt, maar op dit scherm kan het vloeiender. */
  private hurry(average: number, goal: number): void {
    this.chase ??= { at: this.at, time: average };
    const next = this.fit(average, goal * 0.97, true);
    if (next !== null) {
      this.at = next;
      return;
    }
    this.isChasing = false;
    // Heeft al dat grover tekenen bijna niets geholpen, dan was het zonde.
    if (average <= this.chase.time * 0.8 || this.at === this.chase.at) return;
    this.at = this.chase.at;
    this.postpone();
  }

  /** Dat hielp niet, dus de volgende poging duurt langer. Was het een grote sprong, dan probeert hij eerst een kleinere. */
  private postpone(): void {
    if (this.streak > 0) {
      this.streak--;
      return;
    }
    this.wait = Math.min(LONGEST, this.wait * 2);
  }

  /** Het hapert: ga zo ver omlaag als nodig lijkt. */
  private fall(times: readonly number[], typical: number, slowFrame: number): void {
    this.origin ??= { at: this.at, time: typical };
    const isEven = times.filter((dt) => Math.abs(dt - SAVING) < 0.003).length / times.length >= EVEN;
    if (isEven && !this.saves && this.fit(typical, 0) !== null) {
      this.isProbing = true;
      this.origin = { at: this.at, time: typical };
      this.at = this.steps.length - 1;
      return;
    }
    const next = this.fit(typical, slowFrame * 0.8);
    if (next !== null) {
      this.at = next;
      return;
    }
    if (typical <= this.origin.time * 0.9) return;
    // Helpt de hele ladder niets, dan ligt het niet aan het tekenen. Dan mag alles weer aan, en blijft het aan.
    this.isSettled = true;
    this.at = this.origin.at;
  }

  /** Was de onderste stap sneller dan de spaarstand? Dan is het gewoon een trage computer. */
  private endProbe(typical: number): void {
    const { at, time } = this.origin!;
    this.isProbing = false;
    this.at = at;
    if (typical > time * 0.9) this.saves = true;
    else this.at = this.fit(time, this.slowFrame * 0.8) ?? at;
  }

  /** Het ging weer zoveel seconden goed op deze stap. */
  private remember(seconds: number): void {
    const before = this.proven;
    this.proven += seconds;
    if (before < PROVEN && this.proven >= PROVEN) {
      // Lukt het mooiere wel, dan was het de vorige keer gewoon even druk.
      if (this.tried) [this.wait, this.streak] = [Math.max(CALM, this.wait / 2), this.streak + 1];
      this.tried = null;
      this.isSettled = false;
      this.memory?.write({ step: this.at, saves: this.saves });
    }
    if (this.proven < (this.streak > 0 ? PROVEN : this.wait) || this.tried) return;
    // Lukte 100 eerst niet, dan kan dat nu wel lukken. Mooier heeft dan nog geen zin.
    if (!this.isBehind) this.rise();
    else if (!this.isChasing) this.chaseAgain();
  }

  /**
   * De eerste stap hierna waar een beeld naar verwachting niet langer dan `goal` duurt, maar niet te ver weg. Slaat over
   * wat op dit scherm niets verandert. Null als we onderaan staan.
   */
  private fit(now: number, goal: number, keepsLook = false): number | null {
    let [last, leaps]: [number | null, number] = [null, 0];
    for (let i = this.at + 1; i < this.steps.length && leaps < LEAP; i++) {
      const step = this.steps[i]!;
      if (keepsLook && !sameLook(step, this.step)) break;
      if (!this.differs(i, last ?? this.at)) continue;
      last = i;
      leaps++;
      if ((now * this.work(step)) / this.work(this.step) <= goal) break;
    }
    return last;
  }

  /** Een stap mooier, of een paar tegelijk als het goed blijft gaan. Slaat over wat op dit scherm niets verandert. */
  private better(): number | null {
    let [best, leaps]: [number | null, number] = [null, 2 ** this.streak];
    for (let i = this.at - 1; i >= 0 && leaps > 0; i--) if (this.differs(i, best ?? this.at)) [best, leaps] = [i, leaps - 1];
    return best;
  }

  private differs(a: number, b: number): boolean {
    const [one, other] = [this.steps[a]!, this.steps[b]!];
    return Math.abs(this.ratioOf(one) - this.ratioOf(other)) > 1e-6 || !sameLook(one, other);
  }

  /** Hoeveel werk een beeld ongeveer is. Een deel hangt niet van de scherpte af, zoals de vormen zelf en de schaduwkaart. */
  private work(step: Step): number {
    const { shafts, occlusion, samples = 0, blur, glow } = step;
    const each = 1 + (shafts ? 0.04 : 0) + (occlusion ? 0.18 : 0) + (samples > 2 ? 0.1 : 0) + (blur ? 0.03 : 0) + (glow ? 0.08 : 0);
    return 4 + ((this.ratioOf(step) ** 2 * this.page) / 1e6) * each;
  }
}

const sameLook = (a: Step, b: Step) => a.shafts === b.shafts && a.occlusion === b.occlusion && a.samples === b.samples && a.blur === b.blur && a.glow === b.glow;
