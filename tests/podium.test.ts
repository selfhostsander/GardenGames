import * as THREE from 'three';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { garden } from '../src/maps/garden';
import { roundMaps } from '../src/maps/rounds';
import type { GameMap } from '../src/maps/types';
import { yardLayout as layout } from '../src/maps/yardLayout';
import { GuestRoom } from '../src/net/guestRoom';
import { HostRoom } from '../src/net/hostRoom';
import type { Room } from '../src/net/room';
import { PodiumShow } from '../src/podiumShow';
import type { SceneView } from '../src/render/scene';
import type { Sounds } from '../src/audio/sounds';
import { NO_INPUT, PIGEON_HEIGHT, STEP } from '../src/sim/pigeon';
import {
  BURST_PAUSE, CROWD, CROWD_SPACE, Ceremony, DEPTH, TURN_ROOM, WIDEST, bursts, burstsFor, placeAt, shootPodium, standsOn, stepsFor, type Frame,
} from '../src/sim/podium';
import { isOver } from '../src/sim/shape';
import { PODIUM_TIME, type TournamentInfo } from '../src/sim/tournament';
import { fakeCanvas } from './fakeCanvas';
import { line } from './line';
import { seeded } from './seeded';

const scoresOf = (...places: number[]) => places.map((place, player) => ({ player, place, points: 10 - place }));
const guest = (player: number) => ({ name: `Dier ${player}`, animal: 'frog' as const });
const gardens = [...new Map(Object.entries(roundMaps).map(([mode, map]) => [('bare' in map ? map.bare : map) as GameMap & typeof map, mode]))].map(([map, mode]) => [mode, map] as const);
const party = (map: (typeof gardens)[number][1], ...places: number[]) => new Ceremony(map, map.podium, scoresOf(...places), guest);

/** Een gewone stand, twee spelers, gelijke plaatsen, en alle acht op dezelfde trede. */
const STANDS = [[1, 2, 3, 4, 5], [1, 2], [1, 1], [1, 2, 2, 4], [1, 1, 3, 4, 5, 6, 7, 8], [1, 2, 3, 4, 5, 6, 7, 8], Array<number>(8).fill(1)];

/** Een pc, een staande en een liggende telefoon, elk met het paneel aan de rand. */
const TALL = Math.tan((65 * Math.PI) / 360);
const FRAMES: readonly Frame[] = [
  { width: 1600, height: 900, tall: TALL, free: { left: 0, top: 0, right: 1240, bottom: 900 } },
  { width: 393, height: 852, tall: TALL, free: { left: 0, top: 0, right: 393, bottom: 540 } },
  { width: 852, height: 393, tall: TALL, free: { left: 0, top: 0, right: 570, bottom: 393 } },
];

describe('het podium', () => {
  it('zet 2 links en 3 rechts van de winnaar', () => {
    const steps = stepsFor(scoresOf(1, 2, 3, 4));
    expect(steps.map(({ place, players }) => [place, players])).toEqual([[2, [1]], [1, [0]], [3, [2]]]);
    expect(steps[1]!.height).toBeGreaterThan(steps[0]!.height);
    expect(steps[0]!.height).toBeGreaterThan(steps[2]!.height);
  });

  it('laat bij 2 spelers trede 3 leeg', () => {
    expect(stepsFor(scoresOf(1, 2)).map(({ players }) => players)).toEqual([[1], [0], []]);
  });

  it('zet wie een plaats deelt samen op dezelfde trede, zonder elkaar te raken', () => {
    for (const places of STANDS) {
      const steps = stepsFor(scoresOf(...places));
      expect(steps.reduce((sum, { width }) => sum + width, 0)).toBeLessThanOrEqual(WIDEST + 0.001);
      for (const step of steps) {
        expect(step.players).toHaveLength(places.filter((place) => place === step.place).length);
        const stands = standsOn(step);
        for (const at of stands) {
          expect(Math.abs(at.side - step.side)).toBeLessThan(step.width / 2 - 0.1);
          expect(Math.abs(at.front)).toBeLessThan(DEPTH / 2 - 0.1);
          for (const other of stands) if (other !== at) expect(Math.hypot(at.side - other.side, at.front - other.front)).toBeGreaterThan(0.4);
        }
      }
    }
  });
});

describe.each(gardens)('de plek in de tuin van %s', (_, map) => {
  it('is vlak en vrij, ook voor het breedste podium', () => {
    const { ground } = party(map, 1, 2, 3);
    for (let side = -WIDEST / 2; side <= WIDEST / 2; side += 0.1) for (let front = -DEPTH / 2; front <= DEPTH / 2; front += 0.1) {
      const { x, z } = placeAt(map.podium, { side, front });
      expect(map.colliders.filter((c) => isOver(c, x, z, 0.05)), `${side.toFixed(1)}, ${front.toFixed(1)}`).toEqual([]);
      expect(Math.abs(map.terrain(x, z) - ground)).toBeLessThan(0.15);
    }
  });

  it('heeft altijd genoeg publiek, dat niets raakt', () => {
    for (const places of STANDS) {
      const { creatures, map: withPodium } = party(map, ...places);
      expect(new Set(creatures.map(({ id }) => id)).size).toBe(creatures.length);
      for (const { player } of scoresOf(...places)) expect(creatures.some(({ id }) => id === player), `speler ${player}`).toBe(true);
      const crowd = creatures.filter(({ place }) => !place);
      expect(crowd.length, places.join()).toBeGreaterThanOrEqual(CROWD - 2);
      for (const { x, z } of crowd) {
        expect(withPodium.colliders.filter((c) => isOver(c, x, z, TURN_ROOM - 0.01))).toEqual([]);
        for (const other of crowd) if (other.x !== x || other.z !== z) expect(Math.hypot(other.x - x, other.z - z)).toBeGreaterThanOrEqual(CROWD_SPACE - 0.001);
      }
    }
  });

  it('heeft een vrije camera die het hele podium ziet, op elk scherm', () => {
    for (const places of STANDS) {
      const ceremony = party(map, ...places);
      for (const frame of FRAMES) for (let time = 0; time < 44; time += 4) {
        const { x, y, z, yaw, pitch, wanted, distance } = shootPodium(ceremony, frame, time, false);
        expect(distance, `${places} op ${frame.width}`).toBeCloseTo(wanted, 2);
        const camera = new THREE.PerspectiveCamera(65, frame.width / frame.height, 0.05, 100);
        camera.position.set(x, y, z);
        camera.rotation.set(pitch, yaw, 0, 'YXZ');
        camera.updateMatrixWorld();
        for (const { x: px, y: py, z: pz } of ceremony.creatures.filter(({ place }) => place)) for (const up of [0, PIGEON_HEIGHT]) {
          const at = new THREE.Vector3(px, py + up, pz).project(camera);
          const [sx, sy] = [((at.x + 1) / 2) * frame.width, ((1 - at.y) / 2) * frame.height];
          expect(sx).toBeGreaterThan(frame.free.left);
          expect(sx).toBeLessThan(frame.free.right);
          expect(sy).toBeGreaterThan(frame.free.top + 40);
          expect(sy).toBeLessThan(frame.free.bottom);
        }
      }
    }
  });

  it('laat het publiek de top 3 nooit afdekken', () => {
    for (const places of STANDS) {
      const ceremony = party(map, ...places);
      const stage = ceremony.creatures.filter(({ place }) => place);
      for (const frame of FRAMES) for (const time of [0, 11, 33]) {
        const lens = shootPodium(ceremony, frame, time, false);
        for (const one of stage) for (const other of ceremony.creatures.filter(({ place }) => !place)) {
          const [dx, dz] = [one.x - lens.x, one.z - lens.z];
          const along = ((other.x - lens.x) * dx + (other.z - lens.z) * dz) / (dx * dx + dz * dz);
          if (along <= 0 || along >= 1) continue;
          const beside = Math.hypot(lens.x + dx * along - other.x, lens.z + dz * along - other.z);
          // Of hij staat ernaast, of je kijkt over hem heen.
          if (beside < 0.25) expect(lens.y + (one.y + 0.05 - lens.y) * along).toBeGreaterThan(other.y + PIGEON_HEIGHT);
        }
      }
    }
  });
});

it('zet in de schuurtjestuin niemand in de vijver', () => {
  const { minX, maxX, minZ, maxZ } = layout.pond;
  for (const places of STANDS) for (const { x, z } of party(roundMaps.ffa, ...places).creatures) expect(x > minX + 0.1 && x < maxX - 0.1 && z > minZ + 0.1 && z < maxZ - 0.1).toBe(false);
});

describe('het feest', () => {
  const ceremony = party(roundMaps.tag, 1, 2, 3, 4);

  it('is voor iedereen gelijk, want alles volgt uit de stand en de klok', () => {
    expect(party(roundMaps.tag, 1, 2, 3, 4).poses(7.3, false)).toEqual(ceremony.poses(7.3, false));
  });

  it('laat het publiek springen en draaien, niet allemaal gelijk', () => {
    const crowd = (time: number) => ceremony.poses(time, false).filter((_, i) => !ceremony.creatures[i]!.place);
    const start = crowd(0);
    const [hops, turns] = [new Set<number>(), new Set<number>()];
    let mostAtOnce = 0;
    for (let time = 0; time < 12; time += 0.1) {
      const now = crowd(time);
      const up = now.filter(({ y }, i) => y > ceremony.creatures.find(({ id }) => id === now[i]!.id)!.y + 0.02);
      mostAtOnce = Math.max(mostAtOnce, up.length);
      for (const { id } of up) hops.add(id);
      now.forEach(({ id, yaw }, i) => { if (Math.abs(yaw - start[i]!.yaw) > 1) turns.add(id); });
      // Ze blijven op hun plek.
      now.forEach(({ x, z }, i) => expect([x, z]).toEqual([start[i]!.x, start[i]!.z]));
    }
    expect(hops.size).toBe(start.length);
    expect(turns.size).toBe(start.length);
    expect(mostAtOnce).toBeLessThan(start.length);
  });

  it('is rustig voor wie weinig beweging wil zien', () => {
    for (let time = 0; time < 20; time += 0.25) ceremony.poses(time, true).forEach(({ y }, i) => expect(y).toBe(ceremony.creatures[i]!.y));
    const at = (time: number) => shootPodium(ceremony, FRAMES[0]!, time, true);
    expect(at(20)).toEqual(at(0));
    expect(burstsFor(true).length).toBeLessThan(bursts.length / 3);
  });

  it('flitst nooit vaker dan 3 keer per seconde', () => {
    expect(BURST_PAUSE).toBeGreaterThan(1 / 3);
    bursts.forEach(({ at }, i) => { if (i) expect(at - bursts[i - 1]!.at).toBeGreaterThanOrEqual(BURST_PAUSE - 0.001); });
    expect(bursts.at(-1)!.at).toBeGreaterThan(PODIUM_TIME);
  });
});

// --- Wanneer het podium er staat ---

class FakeView {
  isCalm = false;
  ceremony: Ceremony | null = null;
  shown = 0;
  prepared = 0;
  preparePodium(ceremony: Ceremony) { this.endPodium(); this.ceremony = ceremony; this.prepared++; }
  showPodium() { this.shown++; }
  endPodium() { this.ceremony = null; this.shown = 0; }
  screenPoint(x: number, y: number) { return { x, y, scale: 1 }; }
}
const free = FRAMES[0]!.free;

function fakeRoom(info: Partial<TournamentInfo> | null, players = [0, 1, 2]): Room {
  const base = { games: [], game: 3, size: 3, phase: 'podium', left: PODIUM_TIME, scores: scoresOf(1, 2, 3), next: null };
  return {
    map: roundMaps.tag, tournament: info && { ...base, ...info },
    lobby: { players: players.map((id) => ({ id, name: `Speler ${id}`, animal: 'rooster' })) },
  } as unknown as Room;
}

function show() {
  const view = new FakeView();
  const sounds = { confetti: vi.fn(), firework: vi.fn() };
  return { view, sounds, podium: new PodiumShow(view as unknown as SceneView, sounds as unknown as Sounds) };
}

describe('wanneer het podium er staat', () => {
  it('bouwt alvast bij de laatste uitslag, en laat het pas zien bij het podium', () => {
    const { view, podium } = show();
    expect(podium.frame(fakeRoom({ phase: 'result', game: 2 }), free, 0.1)).toBeNull();
    expect(view.ceremony).toBeNull();
    expect(podium.frame(fakeRoom({ phase: 'result' }), free, 0.1)).toBeNull();
    expect(view.ceremony).not.toBeNull();
    expect(view.shown).toBe(0);
    const names = podium.frame(fakeRoom({}), free, 0.1)!;
    expect(view.shown).toBe(1);
    expect(view.prepared).toBe(1);
    expect([...names.values()].map(({ text }) => text).sort()).toEqual(['Speler 0', 'Speler 1', 'Speler 2']);
  });

  it('ruimt alles op als het toernooi voorbij is of je naar een andere tuin gaat', () => {
    const { view, podium } = show();
    podium.frame(fakeRoom({}), free, 0.1);
    expect(podium.isOpen).toBe(true);
    expect(podium.frame(fakeRoom(null), free, 0.1)).toBeNull();
    expect([view.ceremony, podium.isOpen]).toEqual([null, false]);
    podium.frame(fakeRoom({}), free, 0.1);
    podium.end();
    expect([view.ceremony, podium.isOpen]).toEqual([null, false]);
  });

  it('houdt plaats, naam en dier van wie tijdens het podium weggaat', () => {
    const { view, podium } = show();
    podium.frame(fakeRoom({}), free, 0.1);
    const { ceremony } = view;
    const names = podium.frame(fakeRoom({}, [1, 2]), free, 0.1)!;
    expect(view.ceremony).toBe(ceremony);
    expect(names.get('plaats 1')!.text).toBe('Speler 0');
    expect(ceremony!.creatures[1]).toMatchObject({ id: 0, kind: 'rooster' });
  });

  it('valt voor wie later binnenkomt midden in het feest, ook als er al iemand weg is', () => {
    const { view, sounds, podium } = show();
    const names = podium.frame(fakeRoom({ left: 12 }, [1, 2, 9]), free, 0.1)!;
    expect(names.get('plaats 1')!.text).toBe('Vertrokken speler');
    expect(view.shown).toBe(1);
    expect(sounds.confetti).not.toHaveBeenCalled();
  });

  it('laat elke vuurpijl één keer horen', () => {
    const { sounds, podium } = show();
    for (let i = 0; i < 100; i++) podium.frame(fakeRoom({}), free, 0.1);
    expect(sounds.confetti).toHaveBeenCalledTimes(1);
    expect(sounds.firework).toHaveBeenCalledTimes(bursts.filter(({ at }) => at <= 10).length);
  });
});

describe('het podium in 3D', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('geeft alles vrij na afloop', async () => {
    vi.stubGlobal('document', { createElement: fakeCanvas });
    const { PodiumView } = await import('../src/render/podium');
    const view = new PodiumView(party(roundMaps.tag, 1, 2, 3), false);
    const scene = new THREE.Scene().add(view.root);
    const [made, gone] = [new Set<unknown>(), new Set<unknown>()];
    view.root.traverse((part) => {
      if (!(part instanceof THREE.Mesh || part instanceof THREE.Points)) return;
      made.add(part.geometry);
      part.geometry.addEventListener('dispose', () => gone.add(part.geometry));
    });
    for (let time = 0; time < 40; time += 1.3) view.update(time, 900);
    view.dispose();
    expect(scene.children).toEqual([]);
    expect(made.size).toBeGreaterThan(5);
    expect(gone).toEqual(made);
  }, 20000);
});

describe('samen, met een host en gasten', () => {
  afterEach(() => vi.restoreAllMocks());

  it('blijft voor iedereen gelijk als er iemand weggaat, en is daarna opgeruimd', async () => {
    vi.spyOn(Math, 'random').mockImplementation(seeded(5));
    const host = new HostRoom(garden, 'Host');
    const enter = async (name: string) => {
      const [hostSide, guestSide] = line();
      host.accept(hostSide);
      return { room: await GuestRoom.join(guestSide, garden, name, 'frog', name), side: guestSide };
    };
    const [one, two] = [await enter('Een'), await enter('Twee')];
    let time = 0;
    const run = (seconds: number) => {
      for (let i = 0; i < Math.round(seconds / STEP); i++) {
        time += STEP;
        for (const { room } of [one, two]) room.step(NO_INPUT, time);
        host.step(NO_INPUT, time);
      }
    };
    host.setTournament(['tag', 'ffa', 'impostor']);
    for (const room of [host, one.room, two.room]) room.setReady(true);
    const [forHost, forTwo] = [show(), show()];
    const look = (dt: number) => [forHost.podium.frame(host, free, dt), forTwo.podium.frame(two.room, free, dt)] as const;
    for (let i = 0; i < 3000 && host.tournament?.phase !== 'podium'; i++) { run(0.5); look(0.5); }
    expect(host.tournament?.phase).toBe('podium');
    run(0.5);
    const [mine, theirs] = look(0.5);
    expect(theirs).toEqual(mine);
    expect(forTwo.view.ceremony!.creatures).toEqual(forHost.view.ceremony!.creatures);

    one.side.close();
    run(1);
    expect(host.lobby.players).toHaveLength(2);
    const [after] = look(1);
    expect(after).toEqual(mine);
    run(PODIUM_TIME);
    expect(host.tournament).toBeNull();
    look(1);
    expect([forHost.view.ceremony, forTwo.view.ceremony]).toEqual([null, null]);
  }, 120000);
});
