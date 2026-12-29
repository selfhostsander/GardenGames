import * as THREE from 'three';
import { isSheltered } from '../maps/shelter';
import type { WeatherHeard } from '../audio/weatherSounds';
import type { GameMap } from '../maps/types';
import { isWeather, type Weather } from '../sim/weather';
import { Bolt } from './bolt';
import { useLamps } from './lampField';
import { Lightning, type Strike } from './lightning';
import { lightsIn } from './lights';
import { NightLights } from './nightLights';
import { Rain } from './rain';
import { dryCoat, weatherCoat, type RainCoat } from './rainCoat';
import { useRainMap } from './rainMap';
import { WORLD } from './surface';
import { WeatherBlend, type Look } from './weather';
import { WEATHER } from './weatherShade';

/** Zo waait het op een zonnige dag. */
const WIND = WORLD.wind.value.clone();
/** Voor wie weinig beweging wil zien staat alles bijna stil. Helemaal nul heeft geen richting. */
const STILL = 0.02;

/** Uitproberen kan met `?weer=rain` in het adres. Dat gaat dan voor wat er in de tuin gekozen is. */
function forced(): Weather | null {
  const wanted = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('weer');
  return isWeather(wanted) ? wanted : null;
}

/** Waar een dier staat, met `y` de hoogte van zijn poten. */
type Wearer = { x: number; y: number; z: number };

/** Alles van het weer dat beweegt: regen, wind, bliksem, natte dieren, en welke lampen er aan gaan. */
export class WeatherView {
  readonly forced = forced();
  readonly blend = new WeatherBlend(this.forced ?? 'sun');
  /** Wat door de lucht vliegt. Hoort niet op een foto van de tuin. */
  readonly root = new THREE.Group();
  /** Lampjes die alleen 's avonds buiten staan. */
  readonly lights = new NightLights();
  /** Wordt aangeroepen als het dondert. */
  onThunder: ((strike: Strike) => void) | null = null;
  private readonly rain = new Rain();
  private readonly bolt = new Bolt();
  private readonly lightning = new Lightning();
  private coats = new WeakMap<object, RainCoat>();
  private map: GameMap;
  /** Is het rekenwerk voor deze tuin af? Dan komen regen en lamplicht op, van 0 tot 1. */
  private readonly ready = { rain: 0, lamps: 0 };

  constructor(map: GameMap) {
    this.map = map;
    this.root.add(this.rain.root, this.bolt.mesh);
  }

  get look(): Look {
    return this.blend.look;
  }

  /** Hoe licht de bliksem het nu maakt, van 0 tot 1. */
  get flash(): number {
    return this.lightning.flash;
  }

  cover(map: GameMap): void {
    this.map = map;
    this.lightning.clear();
    this.ready.rain = this.ready.lamps = 0;
    this.coats = new WeakMap();
  }

  /** Eén keer per beeld, vóór het tekenen. `scene` is waar de lampen hangen. */
  update(dt: number, scene: THREE.Scene, camera: THREE.Vector3, calm: boolean, isVeiled: boolean): void {
    this.blend.update(dt);
    const { look, map, lightning } = this;
    const { ready } = this;
    const { air, sky, sun, wind } = look;
    const thunder = lightning.update(dt, sky[2], calm);
    if (thunder) this.onThunder?.(thunder);
    const { flash } = lightning;
    const rises = (at: number, isDone: boolean) => (!isDone ? 0 : isVeiled ? 1 : Math.min(1, at + dt / 0.8));
    if (look.wet > 0) ready.rain = rises(ready.rain, useRainMap(map, isVeiled));
    const hasLights = this.lights.show(map, look.lamps, scene, isVeiled);
    if (look.lamps > 0) ready.lamps = rises(ready.lamps, hasLights && useLamps(map, () => [...lightsIn(scene), ...this.lights.glows], isVeiled));
    const [wet, rain, lamps] = [look.wet * ready.rain, look.rain * ready.rain, look.lamps * ready.lamps];
    WEATHER.worldWet.value = wet;
    WEATHER.worldRain.value = calm ? rain * 0.4 : rain;
    WEATHER.lampShine.value = lamps;
    WEATHER.worldNight.value = look.lamps;
    WEATHER.worldAir.value.fromArray(air).multiplyScalar(1 + 1.6 * flash);
    WORLD.wind.value.copy(WIND).multiplyScalar(calm ? STILL + (1 - STILL) * sun : wind);
    WEATHER.worldDrift.value.addScaledVector(WORLD.wind.value, dt);
    this.rain.update(dt, rain, sky[2] * ready.rain, WORLD.wind.value, calm, isVeiled);
    this.bolt.update(lightning.shown, camera, isVeiled);
  }

  /** Hoe het weer klinkt voor wie hier staat. */
  heardAt({ x, y, z }: Wearer): WeatherHeard {
    const { rain, wind, sky, moon, fog } = this.look;
    // Een gewone zomerse bries hoor je niet.
    return { rain, wind: Math.max(0, (wind - 1) / 1.6) * Math.max(rain, sky[2]), night: moon, mist: fog, isInside: isSheltered(this.map, x, y, z) };
  }

  /** Hoe nat dit dier van de regen is. Eén keer per beeld per dier. Met `isInside` zit het hoe dan ook droog, zoals in een kooi of een regenjas. */
  coat(animal: object, { x, y, z }: Wearer, dt: number, isInside = false): RainCoat | null {
    const { rain } = this.look;
    let coat = this.coats.get(animal);
    if (!coat) {
      if (rain <= 0) return null;
      coat = dryCoat(Math.random);
      // Wie buiten in beeld komt terwijl het al een tijd regent, is niet droog.
      if (this.blend.isDone && !isInside && !isSheltered(this.map, x, y, z)) coat = { ...coat, wet: 0.7, isHit: true };
    }
    coat = weatherCoat(coat, rain, isInside || isSheltered(this.map, x, y, z), dt, Math.random);
    if (coat.wet > 0 || rain > 0) this.coats.set(animal, coat);
    else this.coats.delete(animal);
    return coat;
  }
}
