import * as THREE from 'three';
import { CAGE } from '../../maps/layout';
import { wrapAngle } from '../../sim/pigeon';
import { clamp } from '../animals/flesh';
import { GameHen } from './hen';
import { gapTo, headingTo, type Spot } from './mover';
import { CAR, Drive, Planner, Ride, along, type Block, type Track } from './raceDrive';
import { Kart, Plank, helmet } from './raceGear';
import { MIDDLE } from './rig';
import { Flakes } from './tournamentGear';
import type { CageDoor, HenWorld } from './world';

const SIZE = 0.84;
/** Waar ze in de kuip zit, vanaf het midden van de auto. Haar poten zitten onder de rand. */
const SEAT = new THREE.Vector3(0, MIDDLE + 0.005, 0.055);
/** De stoel in de kooi: een stukje links van het midden, vrij van het voerbakje. */
const LANE = -0.08;

/** De vleugels als ze het stuur vasthoudt. */
const GRIP = { open: 0.72, flap: -0.26, reach: 1.75 } as const;

/** Wat ze bij Start aan het doen is. */
type Trick = 'rust' | 'rondje' | 'acht' | 'slip' | 'heen-en-weer' | 'vlucht' | 'naar-plek';
const ORDER: readonly Trick[] = ['rondje', 'heen-en-weer', 'acht', 'slip'];

/**
 * De racekip komt haar autootje nooit uit. Alles wat ze doet is dus rijden: ze loopt niet, ze springt niet, en ze draait nooit
 * op de plek. Haar plek volgt uit `drive`; de `walker` van een gewone kip krijgt alleen door waar ze is.
 */
export class RaceHen extends GameHen {
  protected override readonly pace = { out: 1.45, home: 1.55, ahead: 2.3 };
  readonly drive = new Drive();
  readonly ride = new Ride();
  private readonly planner = new Planner();
  private readonly kart = new Kart(SIZE);
  private readonly plank = new Plank(LANE);
  /** Gras dat in een slip achter de wielen vandaan spat. */
  private readonly turf = new Flakes({ count: 60, colors: ['#7d9a3c', '#93ab4e', '#5d7d2f', '#9c8a58'], size: [0.007, 0.034], falls: 1.5, sways: 0.03, lasts: 2.2 }, this.random);
  /** Zo hard wil ze nu, en waar het spoor voor is. */
  private wish = 0;
  private goal: 'start' | 'kooi' | 'weg' | 'spelen' | null = null;
  private trick: Trick = 'rust';
  private tricks = 0;
  /** Zoveel seconden rust ze nog. */
  private rest = 2;
  /** Zo lang staat er al iemand in de weg. */
  private stuck = 0;
  /** Toerental boven stationair, van 0 tot 1: gas geven terwijl ze stilstaat. */
  private revs = 0;
  private aim = 0;
  private running = false;
  private readonly tuft = new THREE.Vector3();

  constructor(door: CageDoor) {
    super('race', 'copper', door, SIZE);
    const { rig } = this;
    rig.walks = false;
    rig.shadowed = false;
    rig.wear('head', helmet());
    rig.stand.add(this.kart.car.root);
    this.props.add(this.plank.root, this.turf.mesh);
  }

  // --- Rijden ---

  private blocks(w: HenWorld): Block[] {
    return [...w.guests, ...w.others].map(({ x, z }) => ({ x, z, r: 0.17 }));
  }

  private take(track: Track | null, goal: typeof this.goal): void {
    this.drive.take(track);
    this.goal = track ? goal : null;
  }

  /** Ze staat nog te rollen de verkeerde kant op: eerst stilstaan, dan pas een spoor uitzetten. */
  private get rollsBack(): boolean {
    return this.drive.speed < -0.05;
  }

  protected override travel(w: HenWorld, path: Spot[], pace: number): boolean {
    const { drive, planner, where } = this;
    const goal = where === 'heen' ? 'start' : where === 'terug' ? 'kooi' : 'weg';
    this.wish = pace;
    if (this.goal !== goal) {
      if (this.rollsBack && goal !== 'kooi') {
        this.wish = 0;
        return false;
      }
      const blocks = this.blocks(w);
      const plan = (around: Block[]) => (goal === 'start' ? planner.to(drive, planner.start, w.map, around) : goal === 'kooi' ? planner.back(drive, w.map, around) : planner.past(drive, path, w.map));
      this.take(plan(blocks) ?? plan([]), goal);
      if (!this.goal) return false;
    }
    if (drive.left > 0.02 || Math.abs(drive.speed) > 0.06) return false;
    this.take(null, null);
    if (goal === 'weg') path.length = 0;
    this.rest = 2.5 + this.random() * 2;
    this.trick = 'rust';
    return true;
  }

  protected override become(where: typeof this.where): void {
    super.become(where);
    this.goal = null;
  }

  // --- Bij Start ---

  protected override atStart(w: HenWorld): void {
    const { drive, planner } = this;
    if (this.goal === 'spelen') {
      this.wish = this.trick === 'slip' ? 1.95 : this.trick === 'vlucht' ? 1.7 : this.trick === 'heen-en-weer' ? 0.9 : w.calm ? 0.8 : 1.4;
      this.lookAhead();
      if (drive.left > 0.02 || Math.abs(drive.speed) > 0.06) return;
      this.take(null, null);
      this.rest = this.trick === 'vlucht' || this.trick === 'heen-en-weer' ? 0.7 : (w.calm ? 9 : 3.5) + this.random() * (w.calm ? 6 : 4);
      this.trick = 'rust';
    }
    this.wish = 0;
    // Na een schrik eerst weer terug naar haar plek.
    if (gapTo(drive, planner.start) > 0.12) {
      this.rest -= w.dt;
      if (this.rest > 0 || this.rollsBack) return;
      this.trick = 'naar-plek';
      this.take(planner.to(drive, planner.start, w.map, this.blocks(w)), 'spelen');
      if (!this.goal) this.rest = 0.6;
      return;
    }
    // Bij het aftellen zit ze diep over haar stuur, klaar om weg te schieten.
    if (w.count !== null) {
      Object.assign(this.rig.pose, { bow: 0.12, nod: -0.1, lift: -0.004 });
      return;
    }
    const guest = this.nearest(w, 1.7);
    if (guest) {
      this.gaze(guest.x, guest.y + 0.3, guest.z);
      if (this.once('groet', 7)) this.honk(w, 2);
    } else this.idle(w);
    this.rest -= w.dt;
    if (this.rest > 0 || this.cheering > 0) return;
    this.play(w);
  }

  /** Begint aan het volgende rondje. */
  private play(w: HenWorld): void {
    const { drive, planner } = this;
    const { start } = planner;
    const next = ORDER[this.tricks % (w.calm ? 2 : ORDER.length)]!;
    this.tricks++;
    // Naast haar plek ligt een baan van twee cirkels, naar rechts toe. Iets ruimer dan haar krapste bocht.
    const side = (lanes: number, turned: boolean) => {
      const far = lanes * 2 * 0.875;
      return { x: start.x + Math.cos(start.yaw) * far, z: start.z - Math.sin(start.yaw) * far, yaw: wrapAngle(start.yaw + (turned ? Math.PI : 0)) };
    };
    const laps = { rondje: [side(1, true), start], slip: [side(1, true), start], acht: [side(1, true), side(2, false), side(1, true), start] } as const;
    const track = next === 'heen-en-weer' ? planner.nudge(drive, -0.45, w.map) : planner.through(drive, laps[next as keyof typeof laps] ?? laps.rondje, w.map, this.blocks(w));
    if (!track) {
      this.rest = 1.5;
      return;
    }
    // De slip: op het laatste halve rondje breekt de achterkant uit, en die komt net voor het einde weer recht.
    if (next === 'slip') track.slide = { from: track.length * 0.6, to: track.length - 0.75, angle: -0.85 };
    this.trick = next;
    this.take(track, 'spelen');
  }

  /** Staat met draaiende motor te wachten: kijkt rond, geeft eens gas, draait aan het stuur. */
  private idle(w: HenWorld): void {
    const { pose } = this.rig;
    pose.look = Math.sin(w.time * 0.7) * 0.7;
    pose.cock = Math.sin(w.time * 0.43) * 0.12;
    if (!w.calm && this.chance('gas', [3, 6], w.dt, 0.55)) this.revs = 1;
  }

  /** Kijkt naar waar ze over een halve meter is, en achteruit over haar schouder. */
  private lookAhead(): void {
    const { drive, rig: { pose } } = this;
    const { track } = drive;
    if (!track) return;
    if (drive.back) {
      const side = wrapAngle(this.where === 'terug' ? 1 : -1);
      Object.assign(pose, { look: side * 1.5, twist: side * 0.3, nod: 0.08 });
      return;
    }
    const at = track.at(Math.min(track.length, drive.done + 0.55));
    pose.look = clamp(wrapAngle(at.yaw - drive.yaw), -0.8, 0.8);
  }

  private honk(w: HenWorld, times = 1): void {
    this.say(w, 'toeter');
    this.honks = times - 1;
    this.beep = 0.24;
  }
  private honks = 0;
  private beep = 0;

  // --- In de kooi ---

  protected override inCage(w: HenWorld): void {
    const { rig: { pose } } = this;
    this.wish = 0;
    if (this.chance('poets', [4, 9], w.dt, 2.6)) {
      // Veegt met haar rechtervleugel over de motorkap, en kijkt of het al glimt.
      const rub = Math.sin(w.time * 9);
      Object.assign(pose, { open: 0.6, reachR: 1.05 + rub * 0.22, flapR: -0.42, ahead: 0.02, bow: 0.16, nod: 0.45, look: -0.18 + rub * 0.08, reachL: 0.6, flapL: -0.5 });
      this.polishing = true;
      return;
    }
    if (this.chance('stuur', [3, 8], w.dt, 2.8)) this.aim = Math.sin(this.clock * 3.4) * 0.4;
    else if (!w.calm && this.chance('grom', [14, 30], w.dt, 2.4)) {
      this.running = true;
      this.revs = Math.max(this.revs, Math.sin(w.time * 4) > 0.2 ? 0.9 : 0.1);
    }
    // Wipt op haar stoel, zodat de hele auto deint: is het al tijd?
    else if (this.chance('wippen', [7, 15], w.dt, 1.9)) {
      const beat = Math.sin(w.time * 13);
      pose.lift = 0.012 + beat * 0.012;
      if (this.once('deint', 0.48)) this.ride.heave.speed -= w.calm ? 0.1 : 0.24;
    }
    const guest = this.nearest(w, 3);
    if (guest) {
      this.gaze(guest.x, guest.y + 0.3, guest.z);
      pose.cock = Math.sin(w.time * 1.3) * 0.14;
    } else pose.look = Math.sin(w.time * 0.8) * 0.7;
  }
  private polishing = false;

  // --- Kleine dingen ---

  protected override cheer(w: HenWorld, left: number): void {
    const { pose } = this.rig;
    const beat = left * 1.5 * 17;
    // Eén vleugel de lucht in, de andere aan het stuur. De auto wipt mee op zijn veren.
    Object.assign(pose, { open: 0.95, flapL: 0.9 + Math.sin(beat) * 0.3, reachL: 0.1, nod: -0.25, lift: 0.02 });
    this.waving = true;
    this.revs = 0.8;
    if (!w.calm && this.once('wip', 0.3)) this.ride.heave.speed += 0.32;
    if (this.once('juich', 2)) this.honk(w, 3);
  }
  private waving = false;

  protected override tellDown(w: HenWorld, count: number): void {
    // Elke seconde een stoot gas: de neus komt omhoog en ze gaat er steeds meer voor zitten.
    this.revs = 1;
    this.ride.nose.speed += w.calm ? 0.3 : 1 + (5 - Math.min(5, count)) * 0.12;
    this.rig.kick('nod', 6);
    this.say(w, 'tel');
  }

  override startle(w: HenWorld, from: Spot): void {
    if (this.fright > 0.3 || this.where === 'kooi') return;
    super.startle(w, from);
    [this.airborne, this.vy, this.path] = [false, 0, this.where === 'start' ? [] : this.path];
    this.rig.kick('lift', 1.1);
    this.ride.heave.speed += 0.4;
    this.honk(w, 1);
    if (this.where !== 'start') return;
    const { drive, planner } = this;
    // Vol gas de andere kant op dan waar de pik vandaan kwam.
    const ahead = Math.cos(wrapAngle(headingTo(drive, from) - drive.yaw)) > 0;
    const track = planner.nudge(drive, ahead ? -0.6 : 0.7, w.map) ?? planner.nudge(drive, ahead ? 0.7 : -0.6, w.map);
    this.trick = 'vlucht';
    this.rest = 0.6;
    this.take(track, 'spelen');
  }

  protected override scared(_w: HenWorld, left: number): void {
    const { pose } = this.rig;
    Object.assign(pose, { puff: left, nod: -0.3, open: 0.9, flapL: 0.5 + Math.sin(left * 38) * 0.6, flapR: 0.5 + Math.sin(left * 38) * 0.6, reachL: 0, reachR: 0 });
    this.waving = true;
  }

  // --- Elk beeld ---

  override settle(w: HenWorld, chosen: boolean): void {
    this.drive.put(chosen ? this.planner.start : this.planner.home);
    Object.assign(this, { goal: null, trick: 'rust', rest: 2 + this.random() * 2, stuck: 0, revs: 0, wish: 0, honks: 0 });
    this.plank.update(chosen ? 1 : 0, w.map.terrain(this.cage.x, this.cage.z));
    this.ride.settle(this.ground(w, 0));
    this.ride.front = this.ground(w, 0.36);
    super.settle(w, chosen);
  }

  /** Hoogte van wat er onder de auto ligt, zo ver voor de achteras. */
  private ground(w: HenWorld, far: number): number {
    const at = along(this.drive, 0, far);
    const { right, front } = this.planner.seen(at);
    if (Math.abs(right) < CAGE.width / 2 && Math.abs(front) < CAGE.depth / 2) return w.map.terrain(this.cage.x, this.cage.z) + CAGE.tray;
    const plank = Math.abs(right - LANE) < 0.2 ? this.plank.top(front) : null;
    return plank === null ? w.floor(at.x, at.z) : w.map.terrain(this.cage.x, this.cage.z) + plank;
  }

  protected override place(w: HenWorld): void {
    const { rig, walker, drive, ride, planner } = this;
    const { dt } = w;
    const inside = this.where === 'kooi';
    this.plank.update(this.door.open, w.map.terrain(this.cage.x, this.cage.z));
    const blocks = inside ? [] : this.blocks(w);
    const room = drive.room(blocks);
    if (this.goal) {
      drive.step(dt, this.wish, room);
      // Er staat iemand in de weg: toeteren, en na een tijdje een andere weg zoeken.
      this.stuck = room < 0.12 && this.wish > 0 ? this.stuck + dt : Math.max(0, this.stuck - dt * 3);
      if (this.stuck > 0.35 && this.once('weg-daar', 2.4)) this.honk(w, 2);
      if (this.stuck > 2 && Math.abs(drive.speed) < 0.02 && this.once('omweg', 1)) this.detour(w, blocks);
    } else {
      drive.aim = this.aim;
      drive.coast(dt);
    }
    this.aim = 0;
    const hit = ride.update(dt, drive, (far) => this.ground(w, far));
    if (hit > 0.35) {
      rig.kick('squash', hit * 2.4);
      rig.kick('lift', hit * -0.12);
      rig.kick('nod', hit * 1.2);
      if (hit > 0.7 && this.once('klap', 0.25)) this.say(w, 'plof', clamp(hit / 4, 0.15, 0.6));
    }
    const { x, z, yaw } = drive.middle;
    Object.assign(walker, { x, z, yaw, speed: Math.abs(drive.speed), turning: 0 });
    this.y = ride.height;
    Object.assign(rig, { x, z, yaw, floor: this.y, air: 0 });
    rig.stand.rotation.x = ride.slope;
    if (!planner.inLane(drive) && drive.slip < -0.3 && this.once('slip', 0.5)) this.say(w, 'piep-band', clamp(Math.abs(drive.speed) / 2));
    if (dt > 0 && Math.abs(drive.slip) > 0.25 && drive.speed > 0.5 && this.once('spat', w.simple ? 0.09 : 0.045)) {
      // De achterwielen graven zich in: het gras vliegt naar buiten, tegen de draai in.
      const out = Math.sign(drive.slip);
      const side = this.random() < 0.5 ? -1 : 1;
      this.tuft.set(x + Math.sin(yaw) * CAR.back + Math.cos(yaw) * side * CAR.half * 0.9, this.y + 0.02, z + Math.cos(yaw) * CAR.back - Math.sin(yaw) * side * CAR.half * 0.9);
      this.turf.toss(3, this.tuft, [Math.cos(yaw) * out * 0.7 + Math.sin(yaw) * 0.5, 0.9, -Math.sin(yaw) * out * 0.7 + Math.cos(yaw) * 0.5], 0.4);
    }
    this.turf.update(w);
    if (drive.speed < -0.12 && this.once('piept', 0.8)) this.say(w, 'achteruit', 0.6);
  }

  /** Zoekt een weg om wie er stilstaat heen. */
  private detour(w: HenWorld, blocks: readonly Block[]): void {
    const { drive, planner } = this;
    const { goal } = this;
    const track = goal === 'kooi' ? planner.back(drive, w.map, blocks) : goal === 'weg' ? null : planner.to(drive, planner.start, w.map, blocks);
    if (track) this.take(track, goal);
  }

  protected override always(w: HenWorld): void {
    const { rig, drive, ride, kart } = this;
    const { dt, time } = w;
    if (this.where === 'heen' || this.where === 'terug' || this.where === 'weg') this.lookAhead();
    this.steerWith();
    // De tweede en derde toeter.
    if (this.beep > 0) this.beep -= dt;
    if (this.beep <= 0 && this.honks > 0) {
      this.honks--;
      this.beep = 0.24;
      this.say(w, 'toeter', 0.8);
    }
    const on = this.where !== 'kooi' || this.door.wants || this.running;
    this.running = false;
    this.revs *= Math.exp(-dt * 4.5);
    const shiver = on ? Math.sin(time * 71) * (0.0006 + this.revs * 0.0011) + Math.sin(time * 43) * 0.0004 : 0;
    const brakes = Math.abs(drive.speed) < 0.05 ? this.where !== 'kooi' : drive.thrust * drive.speed < -0.9;
    kart.update(dt, time, drive, ride, brakes, w.calm ? shiver * 0.4 : shiver);
    // Ze zit los in haar stoel: de auto beweegt, en zij komt er met haar eigen vering achteraan.
    const { pose } = rig;
    pose.lean += clamp(-ride.side.value * 2.2, -0.2, 0.2);
    pose.bow += clamp(-drive.thrust * 0.028, -0.12, 0.16);
    pose.cock -= pose.lean * 0.6;
    pose.tuck = 1;
    pose.liftL = pose.liftR = 0.05;
    rig.tip = -ride.nose.value;
    rig.roll = ride.side.value;
    kart.carry(rig['pivot'], SEAT);
    w.motor(on ? Math.abs(drive.speed) + this.revs * 1.3 : null, { x: rig.x, y: this.y + 0.1, z: rig.z });
  }

  /** Vleugels aan het stuur, die meedraaien. Alleen wie zwaait of poetst laat los. */
  private steerWith(): void {
    const { rig: { pose }, drive } = this;
    const turn = drive.wheels / 0.42;
    if (!this.waving && !this.polishing) Object.assign(pose, { open: GRIP.open, flapL: GRIP.flap - turn * 0.16, reachL: GRIP.reach + turn * 0.1 });
    if (!this.waving || this.cheering > 0) if (!this.polishing) Object.assign(pose, { open: Math.max(pose.open, GRIP.open), flapR: GRIP.flap + turn * 0.16, reachR: GRIP.reach - turn * 0.1 });
    this.waving = this.polishing = false;
  }
}
