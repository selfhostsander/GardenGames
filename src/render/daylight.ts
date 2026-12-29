import * as THREE from 'three';
import type { GameMap } from '../maps/types';
import { useHaze } from './haze';
import { quality } from './quality';
import { ShadowBlocks } from './shadowBlocks';
import { fitShadow, SUN_MAP, useSoftShadows } from './shadows';
import { bakeClouds, drawsFloats, lightFromSky, MOONLIGHT, SKY_WEATHER, skyMaterial, SUN } from './sky';
import { SkyLights } from './skyLights';
import { WORLD } from './surface';
import { hazeOf, LOOKS, type Look, type WeatherBlend } from './weather';

const SUN_COLOR = '#ffecd8';
const SUN_STRENGTH = 5.2;
const MOON_COLOR = '#c3d2ff';
const MOON_STRENGTH = 1.5;
/** Van een maan met een waas eromheen is de rand van een schaduw zachter. */
const MOON_SOFT = 2.4;
/** Zoveel lichter maakt de bliksem de schaduwkant even. */
const FLASH_LIGHT = 1.6;

/** Het licht van de zon op een mooie dag. */
export const SUNSHINE = new THREE.Color(SUN_COLOR).multiplyScalar(SUN_STRENGTH);
WORLD.sunColor.value.copy(SUNSHINE);

/** Zon of maan, hemel en nevel. */
export class Daylight {
  readonly sun = new THREE.DirectionalLight(SUN_COLOR, SUN_STRENGTH);
  private readonly dome: THREE.Mesh<THREE.SphereGeometry, THREE.ShaderMaterial>;
  private clouds: THREE.WebGLRenderTarget | null = null;
  private lights: SkyLights | null = null;
  /** Alleen als er geen licht uit een hemelplaatje kan komen. */
  private lamp: THREE.HemisphereLight | null = null;
  private map: GameMap | null = null;
  private look: Look = LOOKS.sun;
  /** Staat de lamp nu op de plek van de maan? */
  private isMoon = false;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly weather: WeatherBlend) {
    const { shadowTaps, tier } = quality();
    useSoftShadows(shadowTaps, tier !== 'laag');
    useHaze();
    const { sun } = this;
    sun.castShadow = true;
    sun.shadow.bias = -0.0001;
    sun.shadow.normalBias = 0.008;
    scene.add(sun, sun.target);
    if (tier !== 'laag') new ShadowBlocks(renderer, sun.shadow);

    this.dome = new THREE.Mesh(new THREE.SphereGeometry(1, 32, 16), skyMaterial(new THREE.Texture(), true));
    this.dome.name = 'hemel';
    this.dome.frustumCulled = false;
    // Na alles wat dicht is, dan hoeft de lucht alleen waar je hem ziet.
    this.dome.renderOrder = 900;
    scene.add(this.dome);
    scene.fog = new THREE.FogExp2('#ffffff', 0);
    // Een oog ziet in de schaduw meer dan een foto. Je moet er ook een dier kunnen vinden.
    scene.environmentIntensity = LOOKS.sun.shade;
    this.light();
    // Een telefoon gooit het beeld soms weg als je even iets anders doet.
    renderer.domElement.addEventListener('webglcontextrestored', () => this.light());
  }

  private light(): void {
    const { renderer, scene, dome } = this;
    this.clouds?.dispose();
    const low = quality().tier === 'laag';
    this.clouds = low ? bakeClouds(renderer, 1024, 0.03) : bakeClouds(renderer, 2048, 0.02);
    dome.material.uniforms.cloudMap!.value = this.clouds.texture;
    this.lights?.dispose();
    this.lights = drawsFloats(renderer) ? new SkyLights(renderer, this.clouds.texture, this.weather.weather) : null;
    if (this.lights) scene.environment = this.lights.at(this.weather.weather, 1);
    else this.lamp = lightFromSky(renderer, scene);
  }

  /** Er komt ander weer. Bij `instant` staat het er meteen. */
  turn(): void {
    if (!this.weather.isDone) this.lights?.leave(this.weather.weather);
  }

  /** Zet licht, lucht en nevel zoals ze nu zijn. `flash` is hoe licht de bliksem het maakt. */
  show(flash: number): void {
    const { scene, sun, renderer, weather: { look, weather, share, isDone } } = this;
    if (look !== this.look || !isDone) {
      this.look = look;
      if (this.lights) scene.environment = this.lights.at(weather, share);
      SKY_WEATHER.skyWeather.value.fromArray(look.sky);
      if (look.moon > 0 !== this.isMoon && look.moon + look.sun > 0) {
        this.isMoon = look.moon > 0;
        WORLD.sunDirection.value.copy(this.isMoon ? MOONLIGHT : SUN);
        if (this.map) this.cover(this.map);
      }
      sun.color.set(this.isMoon ? MOON_COLOR : SUN_COLOR);
      sun.intensity = this.isMoon ? MOON_STRENGTH * look.moon : SUN_STRENGTH * look.sun;
      WORLD.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity);
      const fog = scene.fog as THREE.FogExp2;
      fog.color.setRGB(...look.haze);
      if (this.map) fog.density = hazeOf(look, this.map);
    }
    // Zonder zon is er geen schaduw. De kaart niet tekenen scheelt een flink deel van elk beeld.
    renderer.shadowMap.autoUpdate = sun.intensity > 0;
    SKY_WEATHER.skyFlash.value = flash;
    scene.environmentIntensity = look.shade * (1 + FLASH_LIGHT * flash);
    if (this.lamp) this.lamp.intensity = 1.85 * scene.environmentIntensity * (this.isMoon ? 0.05 : look.air[1] * (look.sun + (1 - look.sun) * 0.6));
  }

  /** Vlak voor het tekenen. De schaduwkaart zelf is er pas na het eerste beeld. */
  update(): void {
    const { map, matrix } = this.sun.shadow;
    SUN_MAP.sunMap.value = map?.depthTexture ?? null;
    SUN_MAP.toSunMap.value = matrix;
  }

  /** Legt de schaduwkaart strak om de tuin, zodat er geen beeldpunt verloren gaat. */
  cover(map: GameMap): void {
    this.map = map;
    (this.scene.fog as THREE.FogExp2).density = hazeOf(this.weather.look, map);
    const { bounds: { minX, maxX, minZ, maxZ } } = map;
    const { sun } = this;
    const [x, z] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
    sun.target.position.set(x, 0, z);
    sun.position.copy(this.isMoon ? MOONLIGHT : SUN).multiplyScalar(20).add(sun.target.position);
    sun.updateMatrixWorld();
    sun.target.updateMatrixWorld();
    const toLight = new THREE.Matrix4().lookAt(sun.position, sun.target.position, new THREE.Vector3(0, 1, 0)).setPosition(sun.position).invert();
    const box = new THREE.Box3();
    // Een stukje buiten de tuin zie je de schaduw nog, en gevels tot deze hoogte ook.
    const margin = 2;
    for (const px of [minX - margin, maxX + margin]) for (const py of [0, 3.2]) for (const pz of [minZ - margin, maxZ + margin]) box.expandByPoint(new THREE.Vector3(px, py, pz).applyMatrix4(toLight));
    fitShadow(sun.shadow, box, quality().shadow, this.renderer.capabilities.maxTextureSize);
    if (this.isMoon) sun.shadow.radius *= MOON_SOFT;
    // Ook zonder zon moet er één keer een kaart zijn: een shader kan niet kijken in iets wat nog nooit getekend is.
    this.renderer.shadowMap.needsUpdate = true;
  }
}
