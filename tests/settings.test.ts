import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadSettings, saveSettings } from '../src/settings';
import { CAMERA_DISTANCE } from '../src/sim/cameraRig';

let saved: string | null = null;
beforeEach(() => {
  saved = null;
  vi.stubGlobal('localStorage', { getItem: () => saved, setItem: (_key: string, value: string) => (saved = value) });
});
afterEach(() => vi.unstubAllGlobals());

describe('schouder', () => {
  it('begint rechts en onthoudt links', () => {
    expect(loadSettings().settings.shoulder).toBe('right');
    saveSettings({ ...loadSettings().settings, shoulder: 'left' });
    expect(loadSettings().settings.shoulder).toBe('left');
  });
});

describe('sturen in de race', () => {
  it('begint met kantelen en onthoudt de stuurbalk', () => {
    expect(loadSettings().settings.steerWith).toBe('tilt');
    saveSettings({ ...loadSettings().settings, steerWith: 'thumb' });
    expect(loadSettings().settings.steerWith).toBe('thumb');
    saved = JSON.stringify({ name: 'Player', steerWith: 'voeten' });
    expect(loadSettings().settings.steerWith).toBe('tilt');
  });

  it('stuurt gewoon, en onthoudt of je het rustiger of feller wilt', () => {
    expect(loadSettings().settings.steerFeel).toBe('normal');
    saveSettings({ ...loadSettings().settings, steerFeel: 'calm' });
    expect(loadSettings().settings.steerFeel).toBe('calm');
    saved = JSON.stringify({ name: 'Player', steerFeel: 'razend' });
    expect(loadSettings().settings.steerFeel).toBe('normal');
  });
});

describe('camera-afstand', () => {
  it('begint gewoon en onthoudt je keuze', () => {
    expect(loadSettings().settings.distance).toBe(CAMERA_DISTANCE.normal);
    saveSettings({ ...loadSettings().settings, distance: 1.9 });
    expect(loadSettings().settings.distance).toBe(1.9);
  });

  it.each([[0, CAMERA_DISTANCE.min], [50, CAMERA_DISTANCE.max], ['ver', CAMERA_DISTANCE.normal]])('blijft binnen de grenzen: %j', (distance, kept) => {
    saved = JSON.stringify({ name: 'Player', distance });
    expect(loadSettings().settings.distance).toBe(kept);
  });
});

describe('gekozen dier', () => {
  it('begint als duif', () => expect(loadSettings().settings.animal).toBe('pigeon'));

  it('onthoudt je keuze', () => {
    saveSettings({ ...loadSettings().settings, animal: 'hedgehog' });
    expect(loadSettings().settings.animal).toBe('hedgehog');
  });

  it.each(['draak', 3, null])('wordt een duif bij een onbekend dier: %j', (animal) => {
    saved = JSON.stringify({ name: 'Sander', animal });
    expect(loadSettings().settings.animal).toBe('pigeon');
  });
});

describe('beeldkwaliteit', () => {
  it('kiest eerst zelf', () => expect(loadSettings().settings.quality).toBe('auto'));

  it.each(['laag', 'middel', 'hoog', 'auto'] as const)('onthoudt %s', (quality) => {
    saveSettings({ ...loadSettings().settings, quality });
    expect(loadSettings().settings.quality).toBe(quality);
  });

  it.each(['ultra', 2, null, 'constructor'])('kiest zelf bij een onbekende stand: %j', (quality) => {
    saved = JSON.stringify({ name: 'Sander', quality });
    expect(loadSettings().settings.quality).toBe('auto');
  });
});
