import { beforeEach, describe, expect, it } from 'vitest';
import { goals } from '../src/maps/football';
import { garden, layout } from '../src/maps/garden';
import type { GameMap } from '../src/maps/types';
import { BallPost, parseBall, packBall } from '../src/net/ball';
import { GuestRoom } from '../src/net/guestRoom';
import { HostRoom } from '../src/net/hostRoom';
import { parseHostMessage } from '../src/net/protocol';
import type { Channel } from '../src/net/room';
import { AWAY_TIME, BALL_RADIUS, Football, GOAL_TIME, canShoot, freshBall, isInPlay, isStill, pushBall, shoot, stepBall, type Ball, type Mover } from '../src/sim/football';
import { CHOICES } from '../src/sim/modes';
import { NO_INPUT, PIGEON_RADIUS, STEP, groundHeight, pushOut, spawnPigeon, stepPigeon, type PigeonInput } from '../src/sim/pigeon';
import { Visitors } from '../src/sim/visitors';

const { pitch } = layout;
const RIGHT = -Math.PI / 2;
const flat: GameMap = { ...garden, colliders: [], interactables: [], terrain: () => 0, bounds: { minX: -50, maxX: 50, minZ: -50, maxZ: 50 } };
/** Een helling van 1 op 4 die naar rechts omlaag loopt. */
const hill: GameMap = { ...flat, terrain: (x) => -x / 4 };

const animal = (x: number, z: number, yaw = RIGHT, extra: Partial<Mover> = {}): Mover => ({ ...spawnPigeon(garden, 0), id: 1, x, z, y: garden.terrain(x, z), yaw, ...extra });
const at = (x: number, z: number, extra: Partial<Ball> = {}): Ball => ({ ...freshBall(garden), x, z, y: garden.terrain(x, z), ...extra });

function roll(ball: Ball, seconds: number, map = garden, movers: readonly Mover[] = [], watch?: (ball: Ball) => void): Ball {
  let now = ball;
  for (let i = 0; i < Math.round(seconds / STEP); i++) {
    now = stepBall(now, movers, map);
    watch?.(now);
  }
  return now;
}
/** Past hier een bal op de grond? */
const isFree = (x: number, z: number) => garden.colliders.every((c) => {
  const y = garden.terrain(x, z);
  if (c.height < y + 0.05 || (c.base ?? 0) > y + 2 * BALL_RADIUS) return true;
  const free = pushOut(x, z, BALL_RADIUS, c);
  return free.x === x && free.z === z;
});
const total = ({ left, right }: { left: number; right: number }) => left + right;
const fromMiddle = ({ x, z }: { x: number; z: number }) => Math.hypot(x - pitch.x, z - pitch.z);

describe('de bal', () => {
  it('rolt uit op het gras en komt helemaal stil te liggen', () => {
    const speeds: number[] = [];
    const end = roll({ ...freshBall(flat), z: 5, vx: 3 }, 4, flat, [], ({ vx }) => speeds.push(vx));
    speeds.slice(1).forEach((speed, i) => expect(speed).toBeLessThanOrEqual(speeds[i]!));
    expect(isStill(end)).toBe(true);
    expect(end.x - pitch.x).toBeGreaterThan(1.5);
    expect(end.x - pitch.x).toBeLessThan(5);
  });

  it('rolt een helling af', () => {
    const end = roll({ ...freshBall(hill), y: hill.terrain(pitch.x, pitch.z) }, 1, hill, [animal(pitch.x - 0.2, pitch.z, RIGHT, { y: hill.terrain(pitch.x - 0.2, pitch.z) })]);
    expect(end.vx).toBeGreaterThan(0.5);
    expect(end.y).toBeCloseTo(hill.terrain(end.x, end.z), 2);
  });

  it('kaatst van een voorwerp en van de schutting terug', () => {
    const map: GameMap = { ...flat, colliders: [{ kind: 'box', x: 1, z: pitch.z, halfW: 0.2, halfD: 1, height: 1, turn: 0 }] };
    const end = roll({ ...freshBall(map), vx: 5 }, 0.8, map, [], ({ x }) => expect(x).toBeLessThanOrEqual(0.8 - BALL_RADIUS + 1e-6));
    expect(end.vx).toBeLessThan(0);
    const fence = roll({ ...freshBall(flat), x: 49, vx: 5 }, 0.6, flat, [], ({ x }) => expect(x).toBeLessThanOrEqual(50 - BALL_RADIUS + 1e-6));
    expect(fence.vx).toBeLessThan(0);
  });

  it('gaat bij een schot even omhoog en vliegt naar waar het dier kijkt', () => {
    const from = animal(pitch.x - 0.3, pitch.z, RIGHT, { head: 0.4 });
    let highest = 0;
    const end = roll(shoot(freshBall(flat), from), 0.5, flat, [], ({ y }) => (highest = Math.max(highest, y)));
    expect(highest).toBeGreaterThan(0.08);
    expect(highest).toBeLessThan(0.4);
    expect(Math.atan2(-(end.x - pitch.x), -(end.z - pitch.z))).toBeCloseTo(RIGHT + 0.4, 2);
    expect(end.kicks).toBe(1);
  });

  it('rolt voor een lopend dier uit, en het dier merkt er niets van', () => {
    let [ball, withBall, alone] = [freshBall(garden), spawnPigeon(garden, 0), spawnPigeon(garden, 0)];
    withBall = alone = { ...alone, x: pitch.x - 0.8, z: pitch.z + 0.04, y: 0, yaw: RIGHT };
    for (let i = 0; i < 45; i++) {
      const input = { ...NO_INPUT, moveX: 1, yaw: RIGHT };
      [withBall, alone] = [stepPigeon(withBall, input, garden), stepPigeon(alone, input, garden)];
      const mover = Object.freeze({ ...withBall, id: 1 });
      ball = stepBall(ball, [mover], garden);
    }
    expect(withBall).toEqual(alone);
    expect(ball.x).toBeGreaterThan(withBall.x + PIGEON_RADIUS);
    expect(ball.x - withBall.x).toBeLessThan(1);
    expect(ball.by).toBe(1);
  });

  it('krijgt een zet van iets anders dan een dier, behalve in een doel', () => {
    expect(roll(pushBall(freshBall(garden), 1.5, 0), 0.5).x).toBeGreaterThan(pitch.x + 0.3);
    const scored = at(goals[1].x + 0.2, goals[1].z, { mode: 'goal' });
    expect(pushBall(scored, -3, 0)).toBe(scored);
  });
});

describe('een doelpunt', () => {
  it.each([['links', 0, 'left'], ['rechts', 1, 'right']] as const)('telt %s, en daarna rolt de bal terug', (_, i, side) => {
    const goal = goals[i];
    const way = i ? 1 : -1;
    const start = at(goal.x - way * 1.2, goal.z);
    const scored = roll(shoot(start, animal(start.x - way * 0.3, start.z, i ? RIGHT : -RIGHT)), 1);
    expect(scored).toMatchObject({ mode: 'goal', [side]: 1 });
    expect(total(scored)).toBe(1);
    const back = roll(scored, GOAL_TIME + 6);
    expect(back).toMatchObject({ mode: 'free', [side]: 1 });
    expect(total(back)).toBe(1);
    expect(fromMiddle(back)).toBeLessThan(0.1);
    expect(isStill(back)).toBe(true);
  });

  it('telt niet van achteren of van opzij', () => {
    for (const goal of goals) for (const [dx, dz] of [[0, 1], [0, -1], [goal.x > 0 ? 1 : -1, 0]] as const) {
      const center = { x: goal.x - Math.sin(goal.turn) * 0.3, z: goal.z - Math.cos(goal.turn) * 0.3 };
      const ball = at(center.x + dx * 0.75, center.z + dz * 0.75, { vx: -dx * 5, vz: -dz * 5, vy: 1.5 });
      expect(total(roll(ball, 1)), `${goal.x} ${dx} ${dz}`).toBe(0);
    }
  });

  it('komt ook terug als er iemand voor de pot blijft staan', () => {
    const goal = goals[1];
    const keeper = animal(goal.x - 0.35, goal.z, RIGHT);
    const end = roll(at(goal.x + 0.2, goal.z, { mode: 'goal', right: 1 }), 20, garden, [keeper]);
    expect(end.right).toBe(1);
    expect(fromMiddle(end)).toBeLessThan(1.2);
  });
});

describe('nooit kwijt', () => {
  it('komt van elke plek in de tuin en de keuken vanzelf terug, zonder te springen', { timeout: 60_000 }, () => {
    const { minX, maxX, minZ, maxZ } = garden.bounds;
    const lost: string[] = [];
    let places = 0;
    for (let x = minX + 0.12; x < maxX; x += 0.37) for (let z = minZ + 0.12; z < maxZ; z += 0.37) {
      if (!isFree(x, z)) continue;
      places++;
      let ball = at(x, z);
      let jump = 0;
      for (let t = 0; t < AWAY_TIME + 23 && !(isInPlay(ball) && isStill(ball) && ball.mode === 'free'); t += STEP) {
        const next = stepBall(ball, [], garden);
        jump = Math.max(jump, Math.hypot(next.x - ball.x, next.z - ball.z));
        ball = next;
      }
      if (!isInPlay(ball) || jump > 0.35) lost.push(`${x.toFixed(2)} ${z.toFixed(2)} -> ${ball.x.toFixed(2)} ${ball.z.toFixed(2)} sprong ${jump.toFixed(2)}`);
    }
    expect(places).toBeGreaterThan(300);
    expect(lost).toEqual([]);
  });

  it('komt terug na elk hard schot, ook als er dieren in de weg staan', { timeout: 60_000 }, () => {
    for (let i = 0; i < 120; i++) {
      const angle = i * 2.4;
      const ball = at(pitch.x + Math.sin(i) * 2, pitch.z + Math.cos(i * 1.7), { vx: Math.sin(angle) * 8, vz: Math.cos(angle) * 8, vy: 2.4 });
      const end = roll(ball, 40, garden, [animal(3.5, -1), animal(-4.3, -1.6)]);
      expect(isInPlay(end), `schot ${i}: ${end.x.toFixed(2)} ${end.z.toFixed(2)} ${end.mode}`).toBe(true);
    }
  });
});

describe('bij de voerbak Dier', () => {
  const bowl = garden.interactables.find(({ id }) => id === 'animal')!;

  it('blijft de bal nergens liggen: niet ervoor, niet erachter en niet erin', { timeout: 60_000 }, () => {
    for (let i = 0; i < 24; i++) for (const far of [0.1, 0.3, 0.45, 0.6]) for (const up of [0.01, 1]) {
      const [x, z] = [bowl.x + Math.sin((i * Math.PI) / 12) * far, bowl.z + Math.cos((i * Math.PI) / 12) * far];
      const end = roll(at(x, z, { y: garden.terrain(x, z) + up, vy: -0.1 }), 32);
      expect(isInPlay(end) && isStill(end), `${i} ${far} ${up}: ${end.x.toFixed(2)} ${end.z.toFixed(2)} ${end.mode}`).toBe(true);
    }
  });

  it('komt de bal er na een hard schot ertegenaan ook weer vandaan, terwijl er iemand bij staat te kiezen', { timeout: 60_000 }, () => {
    for (let i = 0; i < 24; i++) {
      const [sin, cos] = [Math.sin((i * Math.PI) / 12), Math.cos((i * Math.PI) / 12)];
      const start = at(bowl.x + sin * 0.8, bowl.z + cos * 0.8, { vx: -sin * 6, vz: -cos * 6, vy: 1.6 });
      const end = roll(start, 36, garden, [animal(bowl.x + 0.3, bowl.z + 0.4, 0.6)]);
      expect(isInPlay(end), `${i}: ${end.x.toFixed(2)} ${end.z.toFixed(2)} ${end.mode}`).toBe(true);
    }
  });
});

describe('bij de hangmat', () => {
  const { x, z, low } = garden.trampoline!;

  it('rolt er onderdoor en komt daarna terug', () => {
    let below = false;
    const start = at(x + 1, z, { vx: -4 });
    const end = roll(start, 20, garden, [], (ball) => (below ||= Math.hypot(ball.x - x, ball.z - z) < 0.3 && ball.y < 0.1));
    expect(below).toBe(true);
    expect(fromMiddle(end)).toBeLessThan(0.2);
  });

  it('blijft op het doek liggen als hij erop valt, en rolt er dan zelf af', () => {
    const lying = roll(at(x, z, { y: 1.4, vy: -0.1 }), 3);
    expect(lying.y).toBeCloseTo(low, 2);
    expect(isStill(lying)).toBe(true);
    expect(fromMiddle(roll(lying, 15))).toBeLessThan(0.2);
  });

  it('komt nooit vast te zitten, waar hij ook op of onder het doek komt', () => {
    for (let along = -1.7; along <= 1.7; along += 0.17) for (const across of [-0.6, -0.3, 0, 0.3, 0.6]) for (const up of [0.01, 1.6]) {
      const end = roll(at(x + across, z + along, { y: garden.terrain(x + across, z + along) + up, vy: -0.1 }), 40);
      expect(isInPlay(end), `${across} ${along} ${up}`).toBe(true);
    }
  });

  it('merkt niets van iemand die erboven veert, en wel van iemand die er op het doek tegenaan loopt', () => {
    const under = at(x, z);
    expect(stepBall(under, [animal(x + 0.1, z, RIGHT, { y: low + 0.4 })], garden)).toMatchObject({ x, z, vx: 0, vz: 0 });
    const above = { ...at(x, z), y: low };
    expect(stepBall(above, [animal(x, z + 0.2, 0, { y: low, vz: -1 })], garden).vz).toBeLessThan(-0.5);
  });

  it('is een pik ernaast een schot, en de bal onder het doek raak je niet vanaf het doek', () => {
    const ball = at(x + 0.75, z);
    expect(canShoot(garden, animal(x + 1.05, z, -RIGHT), ball)).toBe(true);
    expect(canShoot(garden, animal(x, z, RIGHT, { y: low }), at(x + 0.1, z))).toBe(false);
  });
});

describe('waar een pik voor is', () => {
  const start = garden.interactables.find(({ id }) => id === 'start')!;

  it('bij Start nooit voor de bal', () => {
    for (let angle = 0; angle < 6.28; angle += 0.4) {
      const from = animal(start.x + Math.sin(angle) * 0.6, start.z + Math.cos(angle) * 0.6);
      for (const yaw of [0, 1.5, 3, 4.5]) expect(canShoot(garden, { ...from, yaw }, at(from.x - Math.sin(yaw) * 0.3, from.z - Math.cos(yaw) * 0.3))).toBe(false);
    }
  });

  it('op het veldje wel, maar niet met je rug ernaartoe of van te ver', () => {
    const ball = freshBall(garden);
    expect(canShoot(garden, animal(ball.x - 0.35, ball.z), ball)).toBe(true);
    expect(canShoot(garden, animal(ball.x - 0.35, ball.z, -RIGHT), ball)).toBe(false);
    expect(canShoot(garden, animal(ball.x - 0.9, ball.z), ball)).toBe(false);
    expect(canShoot(garden, animal(ball.x - 0.35, ball.z), { ...ball, mode: 'goal' })).toBe(false);
  });

  it('voor de bak of kooi als je daarnaar kijkt', () => {
    for (const bowl of garden.interactables) {
      const from = animal(bowl.x, bowl.z + Math.min(0.5, bowl.reach * 0.9), 0);
      if (!isFree(from.x, from.z)) continue;
      expect(canShoot(garden, from, at(from.x + 0.2, from.z - 0.2)), bowl.id).toBe(false);
    }
  });

  it('bij Dier voor de bal als je naar de bal kijkt, en voor de bak als je naar de bak kijkt', () => {
    const { x, z } = garden.interactables.find(({ id }) => id === 'animal')!;
    for (let i = 0; i < 24; i++) {
      const angle = (i / 24) * Math.PI * 2;
      const from = animal(x + Math.sin(angle) * 0.55, z + Math.cos(angle) * 0.55);
      for (let k = 0; k < 24; k++) {
        const yaw = ((k + 0.5) / 24) * Math.PI * 2;
        const ahead = at(from.x - Math.sin(yaw) * 0.34, from.z - Math.cos(yaw) * 0.34);
        expect(canShoot(garden, { ...from, yaw }, ahead), `bal ${i} ${k}`).toBe(true);
      }
      const toBowl = Math.atan2(from.x - x, from.z - z);
      for (const side of [-0.5, 0.5]) {
        const beside = at(from.x - Math.sin(toBowl + side) * 0.34, from.z - Math.cos(toBowl + side) * 0.34);
        expect(canShoot(garden, { ...from, yaw: toBowl }, beside), `bak ${i} ${side}`).toBe(false);
      }
    }
  });

  it('bij een kooi voor de kooi, ook met de bal er recht voor', () => {
    for (const { id, x, z } of garden.interactables.filter((one) => CHOICES.some((choice) => choice === one.id))) {
      const from = animal(x, z + 0.45, 0);
      expect(canShoot(garden, from, at(x, z + 0.11)), id).toBe(false);
    }
  });

  it('eerst voor de bal en dan pas voor een ander dier', () => {
    const visitors = new Visitors(garden);
    for (const id of [1, 2]) visitors.add(id);
    visitors.get(1).state = { ...spawnPigeon(garden, 0), x: pitch.x - 0.32, z: pitch.z, y: 0, yaw: RIGHT };
    visitors.get(2).state = { ...spawnPigeon(garden, 0), x: pitch.x + 0.25, z: pitch.z, y: 0 };
    visitors.control(1, { ...NO_INPUT, yaw: RIGHT, peck: true });
    expect(visitors.football.ball.kicks).toBe(1);
    expect(visitors.get(2).state.x).toBeCloseTo(pitch.x + 0.25, 3);
  });
});

describe('de stand', () => {
  it('begint opnieuw na een ronde of als iedereen weg is', () => {
    const visitors = new Visitors(garden);
    for (const id of [0, 1, 2]) visitors.add(id);
    const score = () => total(visitors.football.ball);
    const set = () => (visitors.football.ball = { ...visitors.football.ball, left: 2, right: 1 });
    set();
    visitors.remove(2);
    expect(score()).toBe(3);
    visitors.remove(1);
    expect(score()).toBe(0);
    set();
    visitors.reset();
    expect(score()).toBe(0);
  });

  it('onthoudt het aantal schoten, zodat niemand een oud schot hoort', () => {
    const football = new Football(garden);
    football.peck(animal(pitch.x - 0.3, pitch.z));
    football.reset();
    expect(football.ball).toMatchObject({ kicks: 1, x: pitch.x });
  });
});

describe('het bericht', () => {
  const good = packBall({ ...freshBall(garden), vx: 1.23456, left: 2 });

  it('komt heel over', () => {
    expect(good.vx).toBe(1.235);
    expect(parseHostMessage(JSON.parse(JSON.stringify({ type: 'ball', ball: { ...good, extra: 1 } })))).toEqual({ type: 'ball', ball: good });
  });

  it.each([
    { x: null }, { x: 1e9 }, { z: '1' }, { y: undefined }, { vx: Infinity }, { vz: NaN }, { vy: 400 }, { mode: 'weg' }, { mode: 1 }, { left: -1 }, { left: 1.5 }, { right: 100 }, { kicks: -1 }, { kicks: 1e300 }, { by: 'x' }, { by: undefined }, { by: -2 },
  ])('is ongeldig met %o', (wrong) => expect(parseBall({ ...good, ...wrong })).toBeNull());

  it.each([null, undefined, 3, 'bal', []])('is ongeldig als het %o is', (wrong) => expect(parseHostMessage({ type: 'ball', ball: wrong })).toBeNull());

  it('gaat alleen de deur uit als er iets verandert', () => {
    const post = new BallPost();
    const ball = freshBall(garden);
    expect(post.next(ball)).not.toBeNull();
    expect(post.next({ ...ball, wait: 2 })).toBeNull();
    expect(post.next({ ...ball, x: ball.x + 0.1 })).not.toBeNull();
    post.forget();
    expect(post.next({ ...ball, x: ball.x + 0.1 })).not.toBeNull();
  });
});

// --- Met een host en gasten ---

let time = 0;
let delay = 0;
/** Een lijn met vertraging, die onthoudt wat er binnenkwam. */
class Line implements Channel {
  onMessage: ((message: unknown) => void) | null = null;
  onClose: (() => void) | null = null;
  other!: Line;
  readonly inbox: { at: number; message: unknown }[] = [];
  readonly heard: { type: string; ball?: { left: number } }[] = [];
  send(message: unknown): void {
    this.other.inbox.push({ at: time + delay, message: JSON.parse(JSON.stringify(message)) });
  }
  close(): void {}
  deliver(): void {
    while (this.inbox[0] && this.inbox[0].at <= time + 1e-9) {
      const { message } = this.inbox.shift()!;
      this.heard.push(message as Line['heard'][number]);
      this.onMessage?.(message);
    }
  }
}

describe('met een host en gasten', () => {
  let lines: Line[] = [];
  beforeEach(() => {
    [time, delay, lines] = [0, 0, []];
  });

  async function visit(host: HostRoom, name: string): Promise<{ guest: GuestRoom; line: Line }> {
    const [hostSide, line] = [new Line(), new Line()];
    [hostSide.other, line.other] = [line, hostSide];
    lines.push(hostSide, line);
    const before = delay;
    delay = 0;
    host.accept(hostSide);
    const joining = GuestRoom.join(line, garden, name);
    hostSide.deliver();
    line.deliver();
    delay = before;
    return { guest: await joining, line };
  }

  function run(seconds: number, players: [HostRoom | GuestRoom, PigeonInput][], each?: () => void): void {
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
      time += STEP;
      for (const [room, input] of players) room.step(input, time);
      for (const line of lines) line.deliver();
      each?.();
    }
  }
  const inner = (host: HostRoom) => (host as unknown as { visitors: Visitors }).visitors;
  const put = (host: HostRoom, id: number, x: number, z: number, yaw = RIGHT) => {
    const visitor = inner(host).get(id);
    visitor.state = { ...visitor.state, x, z, y: groundHeight(x, z, 0.2, garden), yaw, vx: 0, vz: 0 };
  };

  it('stuurt niets zolang de bal stilligt, en stopt weer na een schot', async () => {
    const host = new HostRoom(garden, 'Host');
    const { guest, line } = await visit(host, 'Sander');
    const balls = () => line.heard.filter(({ type }) => type === 'ball').length;
    expect(balls()).toBe(1);
    run(8, [[host, NO_INPUT], [guest, NO_INPUT]]);
    expect(balls()).toBe(1);
    inner(host).football.push(2, 0);
    run(6, [[host, NO_INPUT], [guest, NO_INPUT]]);
    const sent = balls();
    expect(sent).toBeGreaterThan(5);
    expect(sent).toBeLessThan(80);
    run(5, [[host, NO_INPUT], [guest, NO_INPUT]]);
    expect(balls()).toBe(sent);
  });

  it('laat wie later binnenkomt meteen de bal en de stand zien', async () => {
    const host = new HostRoom(garden, 'Host');
    inner(host).football.ball = { ...freshBall(garden), x: 0.4, z: -0.6, left: 3, right: 5, kicks: 9 };
    const { guest } = await visit(host, 'Sander');
    const view = guest.ball(0, 1)!;
    expect(view).toMatchObject({ left: 3, right: 5, kicks: 9, mode: 'free' });
    expect(view.x).toBeCloseTo(0.4, 2);
    expect(view.z).toBeCloseTo(-0.6, 2);
  });

  it.each([0, 0.05, 0.15])('voelt een duw en een schot van een gast meteen, met %d s vertraging, en de bal schokt niet', async (late) => {
    delay = late;
    const host = new HostRoom(garden, 'Host');
    const { guest } = await visit(host, 'Sander');
    put(host, guest.selfId, pitch.x - 0.9, pitch.z);
    run(1, [[host, NO_INPUT], [guest, { ...NO_INPUT, yaw: RIGHT }]]);
    const walk: PigeonInput = { ...NO_INPUT, moveX: 1, yaw: RIGHT };
    let last = guest.ball(time, 1)!;
    let [back, most, touch] = [0, 0, 0];
    const watch = () => {
      const now = guest.ball(time, 1)!;
      back = Math.min(back, now.x - last.x);
      most = Math.max(most, Math.hypot(now.x - last.x, now.z - last.z));
      if (now.x > pitch.x + 0.02 && !touch) touch = guest.poses(time, 1).find(({ id }) => id === guest.selfId)!.x;
      last = now;
    };
    run(1.1, [[host, NO_INPUT], [guest, walk]], watch);
    // De bal rolt weg op het moment dat je hem raakt, niet een heen-en-weertje later.
    expect(touch).not.toBe(0);
    expect(pitch.x - touch).toBeGreaterThan(PIGEON_RADIUS + BALL_RADIUS - 0.2);
    expect(back).toBeGreaterThan(-0.035);
    const kicks = last.kicks;
    const from = last.x;
    run(STEP, [[host, NO_INPUT], [guest, { ...walk, peck: true }]], watch);
    expect(last.kicks).toBe(kicks + 1);
    run(0.2, [[host, NO_INPUT], [guest, walk]], watch);
    expect(last.x - from).toBeGreaterThan(0.6);
    expect(back).toBeGreaterThan(-0.035);
    expect(most).toBeLessThan(0.35);
    run(9, [[host, NO_INPUT], [guest, NO_INPUT]]);
    const real = inner(host).football.ball;
    expect(guest.ball(time, 1)!.x).toBeCloseTo(real.x, 1);
    expect(real.kicks).toBe(kicks + 1);
  });

  it('laat de andere gast een geduwde bal bij het duwende dier zien', async () => {
    delay = 0.08;
    const host = new HostRoom(garden, 'Host');
    const { guest } = await visit(host, 'Sander');
    const other = (await visit(host, 'Lotte')).guest;
    put(host, guest.selfId, pitch.x - 0.8, pitch.z);
    run(0.6, [[host, NO_INPUT], [guest, { ...NO_INPUT, yaw: RIGHT }], [other, NO_INPUT]]);
    const gaps: number[] = [];
    run(1.4, [[host, NO_INPUT], [guest, { ...NO_INPUT, moveX: 1, yaw: RIGHT }], [other, NO_INPUT]], () => {
      const [ball, pusher] = [other.ball(time, 1)!, other.poses(time, 1).find(({ id }) => id === guest.selfId)];
      if (pusher && ball.x > pitch.x + 0.1) gaps.push(ball.x - pusher.x);
    });
    expect(gaps.length).toBeGreaterThan(10);
    expect(Math.min(...gaps)).toBeGreaterThan(PIGEON_RADIUS);
    expect(Math.max(...gaps)).toBeLessThan(0.75);
  });

  /** Een gast veert op de hangmat. Geeft per stap waar hij bij zichzelf en bij de host is. */
  async function bouncing(play: (host: HostRoom, i: number) => void): Promise<{ guest: number[][]; host: number[][]; record: number }> {
    [time, delay, lines] = [0, 0.06, []];
    const host = new HostRoom(garden, 'Host');
    const { guest } = await visit(host, 'Sander');
    const { x, z, low } = garden.trampoline!;
    const visitor = inner(host).get(guest.selfId);
    visitor.state = { ...visitor.state, x, z, y: low, yaw: RIGHT };
    run(0.5, [[host, NO_INPUT], [guest, NO_INPUT]]);
    const seen: { guest: number[][]; host: number[][] } = { guest: [], host: [] };
    for (let i = 0; i < 300; i++) {
      play(host, i);
      run(STEP, [[host, NO_INPUT], [guest, { ...NO_INPUT, yaw: RIGHT, jump: i % 26 < 3 }]]);
      const self = guest.poses(time, 1).find(({ id }) => id === guest.selfId)!;
      const real = inner(host).get(guest.selfId).state;
      seen.guest.push([self.x, self.y, self.z]);
      seen.host.push([real.x, real.y, real.z]);
    }
    return { ...seen, record: inner(host).jumps.highest?.height ?? 0 };
  }

  it('laat wie op de hangmat veert met rust, bij de host en bij de gast precies gelijk', async () => {
    const { x, z } = garden.trampoline!;
    const alone = await bouncing(() => {});
    // De bal schiet er steeds onderdoor en komt er ook bovenop.
    const busy = await bouncing((host, i) => {
      const { football } = inner(host);
      if (i % 60 === 0) football.ball = at(x + 0.9, z + 0.1, { vx: -4 });
      if (i % 60 === 30) football.ball = at(x, z + 0.5, { y: 1.6, vy: -0.1 });
    });
    expect(alone.record).toBeGreaterThan(garden.trampoline!.low + 0.5);
    expect(busy).toEqual(alone);
    // De gast loopt alleen de vertraging voor op de host.
    const late = Array.from({ length: 12 }, (_, lag) => Math.max(...alone.guest.slice(0, -12).map(([, y], i) => Math.abs(y! - alone.host[i + lag]![1]!))));
    expect(Math.min(...late)).toBeLessThan(0.02);
  });

  it('is er niet tijdens een ronde, ook niet bij Hide & seek, en ligt daarna weer in het midden', async () => {
    const host = new HostRoom(garden, 'Host');
    const { guest, line } = await visit(host, 'Sander');
    inner(host).football.ball = { ...freshBall(garden), x: 0.5, left: 4 };
    host.setMode('hide');
    run(0.2, [[host, NO_INPUT], [guest, NO_INPUT]]);
    expect(guest.ball(time, 1)!.left).toBe(4);
    for (const room of [host, guest]) room.setReady(true);
    run(5.5, [[host, NO_INPUT], [guest, NO_INPUT]]);
    expect(host.round?.mode).toBe('hide');
    expect(host.ball(time, 1)).toBeNull();
    expect(guest.ball(time, 1)).toBeNull();
    const before = line.heard.length;
    run(3, [[host, NO_INPUT], [guest, NO_INPUT]]);
    expect(line.heard.slice(before).some(({ type }) => type === 'ball')).toBe(false);
    host.backToGarden();
    run(1, [[host, NO_INPUT], [guest, NO_INPUT]]);
    expect(host.round).toBeNull();
    for (const room of [host, guest]) expect(room.ball(time, 1)).toMatchObject({ x: pitch.x, z: pitch.z, left: 0, right: 0 });
  });

  it('houdt niemand van Start af: wie daar pikt, doet niets met de bal', () => {
    const visitors = new Visitors(garden);
    visitors.add(1);
    const { x, z } = garden.interactables.find(({ id }) => id === 'start')!;
    visitors.get(1).state = { ...spawnPigeon(garden, 0), x: x - 0.6, z, y: 0, yaw: RIGHT };
    visitors.football.ball = at(x - 0.35, z);
    visitors.control(1, { ...NO_INPUT, yaw: RIGHT, peck: true });
    expect(visitors.football.ball.kicks).toBe(0);
  });
});

it('de potten staan in de tuin op het gras, met hun opening naar elkaar', () => {
  expect(goals).toHaveLength(2);
  for (const goal of goals) {
    const out = { x: goal.x + Math.sin(goal.turn), z: goal.z + Math.cos(goal.turn) };
    expect(fromMiddle(out)).toBeLessThan(fromMiddle(goal));
    expect(isFree(goal.x + Math.sin(goal.turn) * 0.4, goal.z + Math.cos(goal.turn) * 0.4)).toBe(true);
  }
});
