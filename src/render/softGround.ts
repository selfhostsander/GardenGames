import * as THREE from 'three';
import type { Terrain } from '../maps/terrain';
import { drawAs } from './drawOrder';
import { surface, type SurfaceOptions } from './surface';
import type { SurfaceName } from './surfaces';

/**
 * Grond die zonder harde rand in het gazon overgaat: een pad, een border, een strook zand. Hij ligt een paar millimeter
 * boven het gras en wordt naar de rand toe grillig doorzichtig. Hij wordt na alle vaste dingen getekend en vóór de
 * schaduw onder een dier, dus zet deze vormen in een groep met `userData.apart`, en roep daarna `closeMiddles` aan.
 */

/** Na het gazon, voor de ronde schaduw onder een dier (zie `ABOVE_SHADOW`). */
export const ORDER = 0.5;

export interface SoftOptions extends SurfaceOptions {
  /** Over zoveel meter wordt de grond doorzichtig. */
  soft?: number;
  /** Zo ver springt de rand heen en weer, in meters. */
  wild?: number;
}

const made = new Map<string, THREE.MeshStandardMaterial>();
/** Per materiaal: zoveel meter van de rand is de grond overal helemaal dicht. */
const closedFrom = new WeakMap<THREE.Material, number>();

/** De vorm heeft per hoekpunt `inward` nodig: meters tot de rand. */
export function softSurface(name: SurfaceName, { soft = 0.07, wild = 0.16, ...options }: SoftOptions): THREE.MeshStandardMaterial {
  const key = JSON.stringify([name, soft, wild, options]);
  const known = made.get(key);
  if (known) return known;
  const material = surface(name, {
    ...options, vertexColors: true, key: 'zachte rand',
    extend: (shader) => {
      Object.assign(shader.uniforms, { edgeSoft: { value: soft }, edgeWild: { value: wild } });
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float inward;\nvarying float vInward;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvInward = inward;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vInward;\nuniform float edgeSoft;\nuniform float edgeWild;')
        .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
          // Verder van de rand is alles dicht, wat er ook uit de ruis komt.
          float ragged = 1.0;
          if ( vInward < edgeSoft * 2.5 + edgeWild * 0.5 ) ragged = placeNoise( vPlace * 5.0 ) * 0.45 + placeNoise( vPlace * 17.0 + 3.0 ) * 0.33 + placeNoise( vPlace * 61.0 + 7.0 ) * 0.22;
          float shown = smoothstep( 0.0, edgeSoft, vInward + ( ragged - 0.5 ) * edgeWild );
          if ( shown < 0.01 ) discard;
          diffuseColor.a = shown;
          // Langs de rand is de grond vochtig en donker.
          diffuseColor.rgb *= mix( 0.62, 1.0, smoothstep( 0.0, edgeSoft * 2.5, vInward + ( ragged - 0.5 ) * edgeWild ) );`);
    },
  });
  material.depthWrite = false;
  // Van heel ver ligt dit voor de videokaart even hoog als het gazon. Het kleinste stapje is genoeg om dan te winnen.
  Object.assign(material, { polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -1 });
  // Mengt met het gazon eronder, maar telt niet als doorzichtig: dan kwam hij pas na de dieren. Zie groundShadow.ts.
  Object.assign(material, { blending: THREE.CustomBlending, blendSrc: THREE.SrcAlphaFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor });
  closedFrom.set(material, soft * 2.5 + wild / 2);
  made.set(key, material);
  return material;
}

export interface Ground {
  minX: number; maxX: number; minZ: number; maxZ: number;
  /** Afstand tussen twee punten. */
  step: number;
  terrain: Terrain;
  /** Meters tot de rand: positief op deze grond, negatief ernaast. */
  inward: (x: number, z: number) => number;
  /** Hoogte boven het gras, in meters. Houd het onder 0.03, dan loop je eroverheen. */
  lift?: (x: number, z: number) => number;
  tone?: (x: number, z: number) => THREE.Color;
}

const PLAIN = new THREE.Color(1, 1, 1);

/** Een stuk grond als een raster van punten. Alleen de vakjes die je ziet, worden getekend. */
export function softGround(name: SurfaceName, { minX, maxX, minZ, maxZ, step, terrain, inward, lift = () => 0.008, tone = () => PLAIN }: Ground, options: SoftOptions = {}): THREE.Mesh {
  const [columns, rows] = [Math.ceil((maxX - minX) / step), Math.ceil((maxZ - minZ) / step)];
  const reach = (options.wild ?? 0.16) / 2;
  const [position, uv, color, edge, index]: [number[], number[], number[], number[], number[]] = [[], [], [], [], []];
  for (let row = 0; row <= rows; row++) {
    for (let column = 0; column <= columns; column++) {
      const [x, z] = [minX + (column / columns) * (maxX - minX), minZ + (row / rows) * (maxZ - minZ)];
      position.push(x, terrain(x, z) + lift(x, z), z);
      uv.push(x, -z);
      edge.push(inward(x, z));
      const { r, g, b } = tone(x, z);
      color.push(r, g, b);
    }
  }
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const a = row * (columns + 1) + column;
      const [b, c, d] = [a + 1, a + columns + 1, a + columns + 2];
      if (Math.max(edge[a]!, edge[b]!, edge[c]!, edge[d]!) > -reach) index.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  for (const [key, values, size] of [['position', position, 3], ['uv', uv, 2], ['color', color, 3], ['inward', edge, 1]] as const) geometry.setAttribute(key, new THREE.Float32BufferAttribute(values, size));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, softSurface(name, options));
  mesh.name = `grond: ${name}`;
  mesh.receiveShadow = true;
  mesh.renderOrder = ORDER;
  return mesh;
}

const middles = new Map<THREE.Material, THREE.Material>();
/** Hetzelfde materiaal en dezelfde shader, maar wat erachter ligt hoeft niet getekend te worden. */
function middleOf(material: THREE.Material): THREE.Material {
  const known = middles.get(material);
  if (known) return known;
  const middle = material.clone();
  Object.assign(middle, { onBeforeCompile: material.onBeforeCompile, customProgramCacheKey: material.customProgramCacheKey, depthWrite: true });
  middles.set(material, middle);
  return drawAs(middle, 'pad');
}

type Layer = THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
/** Zo groot zijn de vakjes waarin we kijken wat er over elkaar ligt, in meters. */
const CELL = 0.1;
const [corner, spot] = [new THREE.Vector3(), new THREE.Box3()];

/**
 * Het midden van een pad is helemaal dicht, maar omdat de rand mengt met het gazon, werd ook daar eerst het hele gazon
 * eronder uitgerekend. Dit maakt van elk midden een eigen vorm, die vóór het gazon getekend wordt. Je ziet er niets van.
 *
 * Waar lagen over elkaar liggen kan dat alleen bij de onderste, en als wat later getekend wordt ook hoger ligt.
 */
export function closeMiddles(soil: THREE.Object3D): void {
  soil.updateMatrixWorld(true);
  const layers: Layer[] = [];
  soil.traverse((object) => {
    if (object instanceof THREE.Mesh && closedFrom.has(object.material as THREE.Material)) layers.push(object as Layer);
  });
  // In de volgorde waarin ze getekend worden.
  layers.sort((a, b) => a.renderOrder - b.renderOrder || a.id - b.id);
  /** Per vakje: welke lagen er liggen, en hoe laag. */
  const cells = new Map<string, Map<number, number>>();
  const under = (layer: Layer, first: number, visit: (key: string) => boolean): boolean => {
    const { index, attributes: { position } } = layer.geometry;
    spot.makeEmpty();
    for (let k = 0; k < 3; k++) spot.expandByPoint(corner.fromBufferAttribute(position!, index!.getX(first + k)).applyMatrix4(layer.matrixWorld));
    const [left, right, back, front] = [spot.min.x, spot.max.x, spot.min.z, spot.max.z].map((v) => Math.floor(v / CELL)) as [number, number, number, number];
    for (let x = left; x <= right; x++) for (let z = back; z <= front; z++) if (!visit(`${x} ${z}`)) return false;
    return true;
  };
  layers.forEach((layer, order) => {
    for (let i = 0; i < layer.geometry.index!.count; i += 3) {
      under(layer, i, (key) => {
        const cell = cells.get(key) ?? new Map<number, number>();
        cells.set(key, cell);
        cell.set(order, Math.min(cell.get(order) ?? Infinity, spot.min.y));
        return true;
      });
    }
  });
  layers.forEach((layer, order) => {
    const { geometry, material } = layer;
    const from = closedFrom.get(material)!;
    const [edge, middle]: [number[], number[]] = [[], []];
    for (let i = 0; i < geometry.index!.count; i += 3) {
      const three = [0, 1, 2].map((k) => geometry.index!.getX(i + k));
      const isClosed = three.every((k) => geometry.attributes.inward!.getX(k) > from) && under(layer, i, (key) => {
        for (const [other, low] of cells.get(key)!) if (other < order || (other > order && low <= spot.max.y)) return false;
        return true;
      });
      (isClosed ? middle : edge).push(...three);
    }
    if (middle.length === 0) return;
    const part = new THREE.BufferGeometry();
    for (const [name, attribute] of Object.entries(geometry.attributes)) part.setAttribute(name, attribute);
    part.setIndex(middle);
    geometry.setIndex(edge);
    const inner = new THREE.Mesh(part, middleOf(material));
    inner.name = `${layer.name}, midden`;
    inner.receiveShadow = true;
    layer.add(inner);
  });
}
