import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Controls } from '../src/input/controls';
import { Motion } from '../src/input/motion';
import { roundMaps } from '../src/maps/rounds';
import { placeOn, spotAt } from '../src/maps/track';
import { parseClientMessage } from '../src/net/protocol';
import { wrapAngle, NO_INPUT, STEP } from '../src/sim/pigeon';
import { NO_EMOTE } from '../src/sim/emotes';
import { DRIVE_SHARE, freshCar, stepCar, type Driving } from '../src/sim/raceCar';

/** Een nagebootste telefoon, liggend met de bovenkant links. */
let win: EventTarget & { listeners: Map<string, Set<unknown>> };
let doc: EventTarget & { hidden: boolean; pointerLockElement: null };
let canvas: EventTarget & { clientWidth: number };
let turned = 90;
let tapped = false;
let coarse = true;
let clock = 0;
const request = vi.fn<() => Promise<string>>();

const settle = () => new Promise((done) => setTimeout(done));
const send = (target: EventTarget, type: string, details: object = {}) => {
  for (const at of target === win ? [win] : [target, win]) {
    const event = Object.assign(new Event(type, { cancelable: true }), details);
    Object.defineProperty(event, 'timeStamp', { value: clock });
    at.dispatchEvent(event);
  }
};
/** De telefoon staat zoveel graden naar rechts gedraaid, een beetje achterover. */
const pose = (degrees: number) => send(win, 'deviceorientation', { beta: degrees, gamma: -50 });
const swing = () => send(win, 'devicemotion', { accelerationIncludingGravity: { x: 1, y: 2, z: 9 } });
const listening = () => (win.listeners.get('deviceorientation')?.size ?? 0) + (win.listeners.get('devicemotion')?.size ?? 0);
/** Speelt zoveel seconden, met 60 beelden per seconde. */
const play = (motion: Motion, seconds: number, each: () => void = () => {}) => {
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    clock += 1000 / 60;
    each();
    motion.frame(1 / 60);
  }
};

beforeEach(() => {
  [turned, tapped, coarse, clock] = [90, false, true, 0];
  request.mockReset();
  const listeners = new Map<string, Set<unknown>>();
  win = Object.assign(new EventTarget(), { listeners });
  const { addEventListener, removeEventListener } = win;
  win.addEventListener = (type: string, ...rest: [never]) => { listeners.set(type, (listeners.get(type) ?? new Set()).add(rest[0])); addEventListener.call(win, type, ...rest); };
  win.removeEventListener = (type: string, ...rest: [never]) => { listeners.get(type)?.delete(rest[0]); removeEventListener.call(win, type, ...rest); };
  doc = Object.assign(new EventTarget(), { hidden: false, pointerLockElement: null });
  canvas = Object.assign(new EventTarget(), { clientWidth: 800 });
  vi.stubGlobal('window', win);
  vi.stubGlobal('document', doc);
  vi.stubGlobal('matchMedia', () => ({ matches: coarse }));
  vi.stubGlobal('navigator', { userAgent: 'telefoon', get userActivation() { return { isActive: tapped }; } });
  vi.stubGlobal('screen', { orientation: { get angle() { return turned; } } });
  vi.stubGlobal('DeviceOrientationEvent', class {});
});
afterEach(() => vi.unstubAllGlobals());
const mustAsk = () => vi.stubGlobal('DeviceOrientationEvent', class { static requestPermission = request; });
/** Zoals een iPhone: zonder tik weigert hij de vraag, en met een tik beslist de speler. */
const answers = (answer: string) => request.mockImplementation(async () => {
  if (!tapped) throw new Error('NotAllowedError');
  return answer;
});

describe('de sensor', () => {
  it('luistert alleen tijdens een race', () => {
    const motion = new Motion();
    expect(listening()).toBe(0);
    motion.start();
    motion.start();
    expect([motion.state, listening()]).toEqual(['waiting', 2]);
    pose(0);
    expect(motion.state).toBe('on');
    motion.stop();
    expect([motion.state, listening()]).toEqual(['off', 0]);
  });

  it('vraagt op een iPhone pas toestemming na een tik, en daarna niet meer', async () => {
    mustAsk();
    answers('granted');
    const motion = new Motion();
    motion.start();
    play(motion, 0.5);
    await settle();
    expect([motion.state, listening()]).toEqual(['ask', 0]);
    tapped = true;
    motion.ask();
    await settle();
    pose(0);
    expect(motion.state).toBe('on');
    motion.stop();
    request.mockClear();
    motion.start();
    expect(motion.state).toBe('waiting');
    expect(request).not.toHaveBeenCalled();
  });

  it('overvalt je niet met de vraag als je net ergens anders op tikte', async () => {
    mustAsk();
    answers('granted');
    tapped = true;
    const motion = new Motion();
    motion.start();
    play(motion, 0.5);
    expect(request).not.toHaveBeenCalled();
  });

  it('slaat de knop over als het al mocht', async () => {
    mustAsk();
    request.mockResolvedValue('granted');
    const motion = new Motion();
    motion.start();
    play(motion, 0.1);
    await settle();
    expect(motion.state).toBe('waiting');
  });

  it.each(['denied', 'fout'])('valt terug op de stuurbalk bij %s', async (answer) => {
    mustAsk();
    tapped = true;
    if (answer === 'fout') request.mockRejectedValue(new Error('kapot'));
    else answers(answer);
    const motion = new Motion();
    motion.start();
    motion.ask();
    await settle();
    expect([motion.state, listening()]).toEqual(['refused', 0]);
  });

  it('gaat niet alsnog aan als het antwoord na de race komt', async () => {
    mustAsk();
    let answer: (text: string) => void = () => {};
    request.mockReturnValue(new Promise((done) => (answer = done)));
    const motion = new Motion();
    motion.start();
    motion.ask();
    motion.stop();
    answer('granted');
    await settle();
    expect([motion.state, listening()]).toEqual(['off', 0]);
  });

  it('merkt dat er geen sensor is', () => {
    const motion = new Motion();
    motion.start();
    // Een computer meldt één keer niets.
    send(win, 'deviceorientation', { beta: null, gamma: null });
    play(motion, 1);
    expect(motion.state).toBe('waiting');
    play(motion, 1);
    expect(motion.state).toBe('none');
    // Een telefoon die er lang over deed, mag alsnog.
    pose(0);
    expect(motion.state).toBe('on');
    vi.stubGlobal('DeviceOrientationEvent', undefined);
    const bare = new Motion();
    bare.start();
    expect(bare.state).toBe('none');
  });

  it('blijft werken als een telefoon doodstil ligt', () => {
    const motion = new Motion();
    motion.start();
    pose(10);
    play(motion, 10, swing);
    expect(motion.state).toBe('on');
  });

  it('merkt dat de sensor halverwege stopt, en wisselt dan niet steeds heen en weer', () => {
    const motion = new Motion();
    motion.start();
    pose(0);
    play(motion, 2);
    expect(motion.state).toBe('lost');
    pose(20);
    expect(motion.state).toBe('lost');
    // Kies je het zelf opnieuw, dan proberen we het weer.
    motion.ask();
    pose(0);
    expect(motion.state).toBe('on');
  });

  it('geeft een spel dat even hapert niet de schuld aan de sensor', () => {
    const motion = new Motion();
    motion.start();
    pose(0);
    motion.frame(5);
    pose(0);
    expect(motion.state).toBe('on');
  });
});

describe('in de auto', () => {
  const start = (steerWith: 'tilt' | 'thumb' = 'tilt') => {
    const controls = new Controls(canvas as unknown as HTMLCanvasElement);
    const [gas, brake, slide, item, back, wheel] = Array.from({ length: 6 }, () => Object.assign(new EventTarget(), { getBoundingClientRect: () => ({ left: 100, width: 200 }) }) as unknown as HTMLElement);
    const did: string[] = [];
    controls.onPeck = () => did.push('item');
    controls.onJump = () => did.push('terug');
    controls.addPedal(gas!, 'gas');
    controls.addPedal(brake!, 'brake');
    controls.addSlide(slide!);
    controls.addCenter(wheel!);
    controls.addButton(item!, 'peck');
    controls.addButton(back!, 'jump');
    controls.setCar(true, steerWith);
    const driven = () => {
      const { moveX, moveZ } = controls.driving();
      return { right: moveX * DRIVE_SHARE, gas: -moveZ * DRIVE_SHARE };
    };
    return { controls, did, driven, gas: gas!, brake: brake!, slide: slide!, item: item!, back: back!, wheel: wheel! };
  };
  const down = (target: EventTarget, pointerId: number, clientX = 0) => send(target, 'pointerdown', { pointerType: 'touch', pointerId, clientX, clientY: 0 });
  const slip = (pointerId: number, clientX: number) => send(win, 'pointermove', { pointerType: 'touch', pointerId, clientX, clientY: 0 });
  const up = (pointerId: number) => send(win, 'pointerup', { pointerType: 'touch', pointerId });
  const lean = (degrees: number) => { for (let i = 0; i < 60; i++) { clock += 1000 / 60; pose(degrees); } };

  it('doet alles tegelijk: gas, rem, item, terug en kantelen', () => {
    const { did, driven, gas, brake, item, back } = start();
    lean(0);
    down(gas, 1);
    lean(40);
    expect(driven()).toEqual({ right: 1, gas: 1 });
    down(item, 2);
    down(back, 3);
    expect(did).toEqual(['item', 'terug']);
    down(brake, 4);
    expect(driven()).toEqual({ right: 1, gas: -1 });
    up(4);
    up(2);
    lean(-40);
    expect(driven()).toEqual({ right: -1, gas: 1 });
    up(1);
    expect(driven().gas).toBeCloseTo(0);
    expect(did).toEqual(['item', 'terug']);
  });

  it('heeft geen joystick, en een tik naast een pedaal gebruikt je item niet', () => {
    const { controls, did } = start();
    down(canvas, 1, 100);
    slip(1, 20);
    expect(controls.pad.stick).toBeNull();
    up(1);
    down(canvas, 2, 700);
    up(2);
    expect(did).toEqual([]);
    controls.setCar(false, 'tilt');
    down(canvas, 3, 100);
    expect(controls.pad.stick).not.toBeNull();
    down(canvas, 4, 700);
    up(4);
    expect(did).toEqual(['item']);
  });

  it('zet het stuur recht met een tik', () => {
    const { driven, wheel } = start();
    lean(0);
    lean(8);
    expect(driven().right).toBeGreaterThan(0.05);
    down(wheel, 1);
    expect(driven().right).toBeCloseTo(0);
  });

  it('stuurt met de stuurbalk als kantelen niet kan, ook als dat halverwege gebeurt', () => {
    const { controls, driven, gas, slide } = start();
    lean(30);
    lean(0);
    down(gas, 1);
    play(controls.motion, 2);
    expect(controls.dashboard.tilt).toBe('lost');
    down(slide, 2, 290);
    expect(driven()).toEqual({ right: 1, gas: 1 });
    slip(2, 110);
    expect(driven().right).toBe(-1);
    up(2);
    expect(driven()).toEqual({ right: 0, gas: 1 });
  });

  it('luistert niet naar de sensor als je dat niet wilt, of als je op een laptop speelt', () => {
    expect(start('thumb').controls.dashboard.tilt).toBe('off');
    coarse = false;
    const { controls, gas } = start();
    down(gas, 1);
    controls.setCar(true, 'tilt');
    expect(controls.usesTouch).toBe(true);
    expect(controls.dashboard.tilt).toBe('off');
    expect(listening()).toBe(0);
  });

  it('stopt met luisteren zodra je uitstapt', () => {
    const { controls } = start();
    expect(listening()).toBeGreaterThan(0);
    controls.setCar(false, 'tilt');
    expect(listening()).toBe(0);
  });

  it.each([
    ['je het menu opent', (controls: Controls) => { controls.setActive(false); controls.setActive(true); }],
    ['het venster de aandacht verliest', () => send(win, 'blur')],
    ['je gebeld wordt', () => { doc.hidden = true; send(doc, 'visibilitychange'); }],
    ['het systeem je vingers overneemt', () => { for (const pointerId of [1, 2]) send(win, 'pointercancel', { pointerId }); }],
    ['je uitstapt', (controls: Controls) => controls.setCar(false, 'tilt')],
  ])('laat de pedalen los als %s', (_name, interrupt) => {
    const { controls, driven, gas, slide } = start('thumb');
    down(gas, 1);
    down(slide, 2, 290);
    expect(driven()).toEqual({ right: 1, gas: 1 });
    interrupt(controls);
    slip(2, 290);
    expect(Math.hypot(driven().right, driven().gas)).toBe(0);
  });

  it('laat een computer met rust', () => {
    coarse = false;
    const { controls, driven } = start();
    for (const code of ['KeyW', 'KeyD']) send(win, 'keydown', { code });
    expect(driven()).toEqual({ right: 1, gas: 1 });
    expect(controls.dashboard.tilt).toBe('off');
  });

  it('stuurt niets naar de host dan het stuur en het gas, en dat neemt hij altijd aan', () => {
    const { controls, gas } = start();
    down(gas, 1);
    for (let degrees = -80; degrees <= 80; degrees += 7) {
      lean(degrees);
      const input = { ...NO_INPUT, ...controls.driving() };
      expect(Object.keys(input).sort()).toEqual(Object.keys(NO_INPUT).sort());
      expect(parseClientMessage({ type: 'input', seq: 1, input })).not.toBeNull();
    }
  });

  it('is te rijden: met trage handen blijf je een hele ronde op de baan', () => {
    const map = roundMaps.race;
    const { track } = map;
    const { controls, gas } = start();
    lean(0);
    down(gas, 1);
    const from = spotAt(track.line, 2);
    let car: Driving = { x: from.x, z: from.z, y: map.terrain(from.x, from.z), yaw: from.yaw, head: 0, vx: 0, vz: 0, vy: 0, peckLeft: 0, pecks: 0, slowLeft: 0, carries: false, life: 0, stamina: null, ...NO_EMOTE, car: freshCar() };
    const plans: number[] = [];
    let [hands, off, gone] = [0, 0, 0];
    let along = placeOn(track, car.x, car.z).at;
    const steps = 40 / STEP;
    for (let i = 0; i < steps && gone < track.length; i++) {
      const goal = spotAt(track.line, (along + 3.2) % track.length);
      const turn = wrapAngle(Math.atan2(car.x - goal.x, car.z - goal.z) - car.yaw);
      plans.push(Math.max(-28, Math.min(28, (-turn / 0.55) * 25)));
      // Een mens reageert na 0,17 seconde, en draait hooguit 150 graden per seconde.
      const wanted = plans[Math.max(0, plans.length - 6)]!;
      for (let half = 0; half < 2; half++) {
        clock += (STEP * 1000) / 2;
        hands += Math.max(-2.5, Math.min(2.5, wanted - hands));
        pose(hands);
      }
      car = stepCar(car, { ...NO_INPUT, ...controls.driving() }, map);
      const place = placeOn(track, car.x, car.z);
      if (!place.isOn) off++;
      const step = place.at - along;
      gone += step < -track.length / 2 ? step + track.length : step > track.length / 2 ? step - track.length : step;
      along = place.at;
    }
    expect(gone).toBeGreaterThanOrEqual(track.length);
    expect(off / steps).toBeLessThan(0.05);
  });
});
