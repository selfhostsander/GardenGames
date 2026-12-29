import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { wheatLayout } from '../maps/wheatLayout';
import { barkMaterial, limb } from './foliage';
import { board, lathe } from './joinery';
import { drum, inMetres, slab } from './metric';
import { quality } from './quality';
import { closeMiddles, softGround } from './softGround';
import { finish, plain, surface } from './surface';
import { TextBoard, seededRandom } from './textures';

/** Alles wat stilstaat in de Tarwetuin, behalve het graan en het meisje. */
const { bounds, hall, corner, gate, doors, girl, tree, house, towers, tower, clock, startLine, finishLine } = wheatLayout;
const HALF_TURN = Math.PI / 2;
const { lerp } = THREE.MathUtils;

type Add = (geometry: THREE.BufferGeometry, material: THREE.Material, name: string) => THREE.Mesh;

/** Zo groot is een geschilderd paneel. */
const PANEL = { wide: 2.44, tall: 3.2 };

/**
 * Het decor: lucht, wolken, bomen en graan, met de kwast op panelen gezet. Elk paneel is net iets anders van kleur en de
 * wolken sluiten op de naden niet helemaal aan, zodat je ziet dat het nep is.
 */
const scenery = () => plain('#ffffff', 0.82, 0, {
  patches: 0.05, key: 'geschilderd decor',
  extend: (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float along;\nvarying float vAlong;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAlong = along;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */`#include <common>
        varying float vAlong;
        float luckOf( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
        /* Ronde kruinen op een rij. */
        float crowns( float a, float seed, float low, float more ) {
          float top = 0.0;
          for ( int i = - 1; i <= 1; i ++ ) {
            float which = floor( a ) + float( i ), luck = luckOf( vec2( which, seed ) );
            float aside = ( a - which - 0.25 - 0.5 * luck ) / ( 0.5 + 0.35 * luck );
            if ( luck > 0.2 ) top = max( top, ( low + more * luck ) * sqrt( max( 0.0, 1.0 - aside * aside ) ) );
          }
          return top;
        }`)
      .replace('#include <color_fragment>', /* glsl */`#include <color_fragment>
        vec2 at = vec2( vAlong, vPlace.y );
        vec2 size = vec2( ${PANEL.wide}, ${PANEL.tall} );
        vec2 panel = floor( at / size ), inside = fract( at / size ) * size;
        float own = luckOf( panel );
        /* Het schilderwerk verspringt een paar centimeter per paneel. */
        vec2 p = at + ( vec2( own, luckOf( panel + 7.0 ) ) - 0.5 ) * vec2( 0.16, 0.12 );
        float stroke = placeNoise( vec3( p.x * 1.7, p.y * 13.0, 3.0 ) );
        float fine = placeNoise( vec3( p.x * 9.0, p.y * 60.0, 8.0 ) );
        vec3 paint = mix( vec3( 0.42, 0.66, 0.8 ), vec3( 0.06, 0.24, 0.56 ), smoothstep( 0.8, 9.6, p.y + stroke * 0.7 ) );

        /* Dikke wolken met een vlakke onderkant. */
        float puff = placeNoise( vec3( p.x * 0.21, p.y * 0.42, 1.0 ) ) * 0.62 + placeNoise( vec3( p.x * 0.8, p.y * 1.1, 4.0 ) ) * 0.26 + placeNoise( vec3( p.x * 2.6, p.y * 3.0, 6.0 ) ) * 0.12;
        float higher = placeNoise( vec3( p.x * 0.21, ( p.y + 0.5 ) * 0.42, 1.0 ) ) * 0.62 + placeNoise( vec3( p.x * 0.8, ( p.y + 0.5 ) * 1.1, 4.0 ) ) * 0.26 + 0.06;
        float cloud = smoothstep( 0.535, 0.6, puff ) * smoothstep( 2.6, 4.0, p.y );
        vec3 white = mix( vec3( 0.5, 0.6, 0.7 ), vec3( 0.93, 0.92, 0.88 ), smoothstep( - 0.05, 0.09, puff - higher + ( stroke - 0.5 ) * 0.1 ) );
        paint = mix( paint, white, cloud * 0.95 );

        /* Heuvels, twee rijen bomen en het graan dat doorloopt. */
        float ragged = ( placeNoise( vec3( p * 3.2, 5.0 ) ) - 0.5 ) * 0.5 + ( placeNoise( vec3( p * 9.0, 2.0 ) ) - 0.5 ) * 0.25;
        float hill = 1.75 + 0.5 * sin( p.x * 0.21 ) + 0.28 * sin( p.x * 0.5 + 1.0 );
        paint = mix( paint, vec3( 0.2, 0.36, 0.34 ) * ( 0.85 + 0.3 * stroke ), step( p.y, hill ) );
        float back = 1.5 + crowns( p.x * 0.42, 1.0, 0.5, 1.3 ) + ragged, near = 1.2 + crowns( p.x * 0.27 + 4.0, 5.0, 0.7, 2.4 ) + ragged;
        float leafy = placeNoise( vec3( p * 5.0, 9.0 ) );
        paint = mix( paint, mix( vec3( 0.045, 0.12, 0.05 ), vec3( 0.16, 0.27, 0.09 ), smoothstep( 1.0, 0.0, back - p.y ) * ( 0.5 + leafy ) ), step( p.y, back ) );
        paint = mix( paint, mix( vec3( 0.02, 0.06, 0.02 ), vec3( 0.15, 0.24, 0.05 ), smoothstep( 1.6, 0.0, near - p.y ) * ( 0.4 + leafy ) ), step( p.y, near ) );
        float field = 1.36 + 0.07 * sin( p.x * 0.6 ) + 0.08 * placeNoise( vec3( p.x * 14.0, 1.0, 1.0 ) );
        float ears = placeNoise( vec3( p.x * 30.0, p.y * 5.0, 1.0 ) );
        paint = mix( paint, mix( vec3( 0.34, 0.17, 0.035 ), vec3( 0.76, 0.48, 0.12 ), ears * 0.7 + 0.35 * smoothstep( 0.6, 1.4, p.y ) ), step( p.y, field ) );

        /* De kwast, en elk paneel uit een andere pot verf. */
        paint *= ( 0.9 + 0.2 * fine ) * ( 0.94 + 0.1 * own );
        /* Naden, spijkers, en druipsporen van de regen. */
        vec2 edge = min( inside, size - inside );
        float seam = min( edge.x, edge.y );
        float wide = max( fwidth( at.x ) + fwidth( at.y ), 0.004 );
        /* Van ver is een naad dunner dan een beeldpunt, en dus lichter. */
        paint *= 1.0 - 0.6 * min( 1.0, 0.016 / wide ) * ( 1.0 - smoothstep( 0.005, 0.007 + wide, seam ) );
        paint *= 1.0 - 0.1 * smoothstep( 0.16, 0.0, seam );
        vec2 nail = vec2( edge.x - 0.07, mod( inside.y, 0.4 ) - 0.2 );
        paint = mix( paint, vec3( 0.12, 0.08, 0.06 ), ( 1.0 - smoothstep( 0.011, 0.011 + wide, length( nail ) ) ) * 0.8 * min( 1.0, 0.012 / wide ) );
        float drip = smoothstep( 0.62, 0.8, placeNoise( vec3( at.x * 6.0, at.y * 0.28, 12.0 ) ) ) * smoothstep( 0.25, 1.0, inside.y / size.y );
        paint *= 1.0 - 0.2 * drip;
        /* Hier en daar bladdert het af tot op het hout. */
        float flake = placeNoise( vec3( at * 3.0, 17.0 ) ) * 0.6 + placeNoise( vec3( at * 13.0, 19.0 ) ) * 0.4 + 0.13 * smoothstep( 0.3, 0.0, seam ) + 0.05 * smoothstep( 3.0, 0.0, at.y );
        float bare = smoothstep( 0.835, 0.845, flake );
        paint = mix( paint, vec3( 0.36, 0.27, 0.18 ) * ( 0.6 + 0.8 * fine ), bare );
        diffuseColor.rgb *= paint;`);
  },
});

/** Een wand van `length` breed die naar +z kijkt. `from` is waar het schilderij op deze wand begint. */
function wall(length: number, from: number): THREE.BufferGeometry {
  const geometry = new THREE.PlaneGeometry(length, hall.height).translate(0, hall.height / 2, 0);
  geometry.deleteAttribute('uv');
  const { position } = geometry.attributes;
  geometry.setAttribute('along', new THREE.Float32BufferAttribute(Array.from({ length: position!.count }, (_, i) => from + length / 2 + position!.getX(i)), 1));
  return geometry;
}

/** Zet een vorm die naar +z kijkt op zijn plek. */
const put = (geometry: THREE.BufferGeometry, x: number, y: number, z: number, turn = 0) => geometry.rotateY(turn).translate(x, y, z);

function buildWalls(add: Add): void {
  const { minX, maxX, minZ, maxZ, height } = hall;
  const [long, wide] = [maxX - minX, maxZ - minZ];
  const [paint, wood] = [scenery(), surface('houtOud', { tint: '#a79a86' })];
  const sides = [
    { length: long, x: (minX + maxX) / 2, z: minZ, turn: 0 },
    { length: wide, x: maxX, z: 0, turn: -HALF_TURN },
    { length: long, x: (minX + maxX) / 2, z: maxZ, turn: Math.PI },
    { length: wide, x: minX, z: 0, turn: HALF_TURN },
  ];
  let from = 0;
  for (const { length, x, z, turn } of sides) {
    add(put(wall(length, from), x, 0, z, turn), paint, 'geschilderde muur').castShadow = false;
    from += length;
    // Achter het schilderwerk zit een houten wand, met een lat langs de bovenrand.
    add(put(slab(length + 0.4, height, 0.14).translate(0, height / 2, -0.09), x, 0, z, turn), wood, 'muur');
    add(put(slab(length + 0.5, 0.12, 0.34, 'long').translate(0, height + 0.05, -0.05), x, 0, z, turn), wood, 'muur');
  }
  // Staldeuren achter de start.
  const [red, iron] = [surface('geverfdHout', { tint: '#7f3a2a', grime: 0.4 }), surface('gietijzer')];
  const { width, height: tall } = doors;
  const door = (geometry: THREE.BufferGeometry, material: THREE.Material) => add(put(geometry, maxX, 0, 0, -HALF_TURN), material, 'staldeuren');
  for (const side of [-1, 1]) {
    const middle = (side * width) / 4;
    for (let i = 0; i < 8; i++) door(slab(width / 16 - 0.008, tall - 0.1, 0.05, 'up').translate(middle + (i - 3.5) * (width / 16), tall / 2, 0.03), red);
    for (const y of [0.35, tall - 0.4]) door(slab(width / 2 - 0.06, 0.16, 0.04, 'long').translate(middle, y, 0.075), red);
    const reach = Math.hypot(width / 2 - 0.2, tall - 0.95);
    door(slab(reach, 0.14, 0.035, 'long').rotateZ(side * Math.atan2(tall - 0.95, width / 2 - 0.2)).translate(middle, tall / 2 - 0.02, 0.072), red);
    door(slab(0.05, 0.34, 0.05).translate(side * 0.12, 1.25, 0.11), iron);
  }
  for (const side of [-1, 1]) door(slab(0.16, tall + 0.1, 0.14, 'up').translate(side * (width / 2 + 0.08), (tall + 0.1) / 2, 0.05), surface('hout'));
  door(slab(width + 0.5, 0.2, 0.16, 'long').translate(0, tall + 0.03, 0.06), surface('hout'));
}

/** Zachte bulten van -1 tot 1, voor kleurverschil in de grond. */
const bumps = (x: number, z: number) => 0.6 * Math.sin(x * 0.9 + 1.7 * Math.sin(z * 0.6)) * Math.cos(z * 0.8 - x * 0.3) + 0.4 * Math.sin(x * 2.3 - z * 1.9);

function buildGround(root: THREE.Object3D): void {
  const step = quality().tier === 'laag' ? 1.2 : 0.5;
  const [wide, deep] = [hall.maxX - hall.minX, hall.maxZ - hall.minZ];
  const sand = new THREE.PlaneGeometry(wide, deep, Math.round(wide / step), Math.round(deep / step)).rotateX(-HALF_TURN).translate((hall.minX + hall.maxX) / 2, 0, 0);
  const { position, uv } = sand.attributes as Record<string, THREE.BufferAttribute>;
  const colors: number[] = [];
  const [dry, earth, pale] = ['#e9d6b8', '#ab8f6b', '#fbeccd'].map((c) => new THREE.Color(c)) as [THREE.Color, THREE.Color, THREE.Color];
  const tone = new THREE.Color();
  for (let i = 0; i < position!.count; i++) {
    const [x, z] = [position!.getX(i), position!.getZ(i)];
    uv!.setXY(i, x, -z);
    // Naar de kant toe donkerder aarde, in het midden platgelopen en licht.
    const side = Math.max(0, 1 - (bounds.maxZ - Math.abs(z)) / 3.2);
    tone.copy(dry).lerp(earth, Math.min(1, side * 0.75 + 0.22 * Math.max(0, bumps(x * 0.5, z * 0.5)))).lerp(pale, 0.35 * Math.max(0, bumps(x * 0.35 + 9, z * 0.6)));
    colors.push(tone.r, tone.g, tone.b);
  }
  sand.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const floor = new THREE.Mesh(sand, surface('zand', { vertexColors: true, patches: 0.22, relief: 0.8 }));
  floor.name = 'zand';
  floor.receiveShadow = true;
  root.add(floor);

  const soil = new THREE.Group();
  soil.name = 'grond';
  soil.userData.apart = true;
  root.add(soil);
  // Dor gras kruipt vanaf de kant de baan op.
  for (const side of [-1, 1]) {
    const [a, b] = [side * (bounds.maxZ - 1.8), side * bounds.maxZ];
    soil.add(softGround('grasgrond', {
      minX: bounds.minX, maxX: corner.minX, minZ: Math.min(a, b), maxZ: Math.max(a, b), step: step * 0.6, terrain: () => 0,
      inward: (x, z) => 0.55 + 0.75 * bumps(x * 0.8, side * 3) - (bounds.maxZ - Math.abs(z)),
      lift: () => 0.006, tone: () => tone.setRGB(2.3, 1.7, 0.95),
    }, { soft: 0.5, wild: 0.9 }));
  }
  // De start- en de finishlijn zijn met kalk getrokken.
  for (const x of [startLine, finishLine]) {
    soil.add(softGround('stucwerk', {
      minX: x - 0.16, maxX: x + 0.16, minZ: bounds.minZ, maxZ: bounds.maxZ, step: 0.08, terrain: () => 0,
      inward: (px, z) => 0.1 + 0.012 * Math.sin(z * 3) - Math.abs(px - x), lift: () => 0.01,
    }, { soft: 0.05, wild: 0.07 }));
  }
  closeMiddles(soil);
}

/** Lage planken tussen de baan en het graan. Ze liggen net buiten de tuin, dus daar loop je tegenaan. */
function buildEdges(add: Add): void {
  const random = seededRandom(61);
  const wood = surface('houtOud', { vertexColors: true, tint: '#b3a184' });
  const edge = (fromX: number, fromZ: number, toX: number, toZ: number) => {
    const length = Math.hypot(toX - fromX, toZ - fromZ);
    const count = Math.max(1, Math.round(length / 2.4));
    const turn = Math.atan2(-(toZ - fromZ), toX - fromX);
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < count; i++) {
      const long = length / count;
      const x = -length / 2 + (i + 0.5) * long;
      for (const y of [0.07, 0.205]) parts.push(board(long - 0.012, 0.128, 0.035, random, 0.3).rotateZ((random() - 0.5) * 0.008).translate(x, y, 0));
      parts.push(board(0.075, 0.36 + random() * 0.05, 0.075, random, 0.3).translate(x - long / 2 + 0.04, 0.17, 0));
    }
    add(mergeGeometries(parts).rotateY(turn).translate((fromX + toX) / 2, 0, (fromZ + toZ) / 2), wood, 'rand');
  };
  const { minX, maxX, minZ, maxZ } = bounds;
  const out = 0.05;
  edge(minX - out, minZ - out, corner.minX, minZ - out);
  edge(minX - out, maxZ + out, corner.minX, maxZ + out);
  edge(minX - out, minZ - out, minX - out, maxZ + out);
  for (const side of [-1, 1]) {
    edge(corner.minX + out, side * maxZ, corner.minX + out, side * corner.inside);
    edge(corner.minX + out, side * (corner.inside + out), maxX, side * (corner.inside + out));
  }
}

const ROOF = '#e2634a';

/** Speelgoedtorentjes met een rood puntdak en een donkergroen luik. */
function buildTowers(add: Add): void {
  const sides = quality().tier === 'laag' ? 16 : 32;
  const plaster = surface('pleister', { tint: '#e9e5da', grime: 0.55 });
  const [stone, tiles, green] = [surface('natuursteen'), surface('dakpan', { tint: ROOF }), surface('geverfdHout', { tint: '#24483a' })];
  const { tall, wide } = tower;
  const r = wide / 2;
  towers.forEach(({ x, z }, i) => {
    // Van elk torentje is de maat net iets anders.
    const size = 1 + 0.12 * Math.sin(i * 2.7);
    const place = (geometry: THREE.BufferGeometry, material: THREE.Material) => add(geometry.scale(size, size, size).rotateY(z < 0 ? 0 : Math.PI).translate(x, 0, z), material, 'torentje');
    place(drum(r * 0.94, r, tall, sides).translate(0, tall / 2, 0), plaster);
    place(drum(r * 1.05, r * 1.09, 0.3, sides).translate(0, 0.15, 0), stone);
    place(lathe([[r * 0.94, tall - 0.2], [r * 1.1, tall - 0.08], [r * 1.1, tall]], sides), plaster);
    // Een luifel die onderaan een beetje uitloopt.
    place(lathe([[r * 1.36, tall - 0.06], [r * 1.02, tall + 0.22], [r * 0.5, tall + 0.85], [0.03, tall + 1.45]], sides), tiles);
    place(lathe([[r * 0.9, tall - 0.02], [r * 1.36, tall - 0.06]], sides), plaster);
    place(new THREE.SphereGeometry(0.06, 12, 8).translate(0, tall + 1.48, 0), surface('brons'));
    const front = r * 0.97;
    place(slab(0.36, 0.5, 0.06, 'up').translate(0, 1.42, front - 0.02), green);
    place(drum(0.18, 0.18, 0.06, 20, false, HALF_TURN, Math.PI).rotateX(-HALF_TURN).translate(0, 1.67, front - 0.02), green);
    place(slab(0.46, 0.06, 0.12).translate(0, 1.14, front), stone);
    place(slab(0.02, 0.62, 0.01).translate(0, 1.47, front + 0.012), plain('#0f1d17', 0.8));
  });
}

/** Het witte huisje met een rood pannendak, tussen het graan naast de boom. */
function buildHouse(add: Add): void {
  const { x, z, wide, deep, tall } = house;
  const random = seededRandom(12);
  const [plaster, tiles, green, wood] = [surface('pleister', { tint: '#ece8dd', grime: 0.5 }), surface('dakpan', { tint: ROOF }), surface('geverfdHout', { tint: '#24483a' }), surface('hout', { tint: '#6f5a45' })];
  const place = (geometry: THREE.BufferGeometry, material: THREE.Material) => add(put(geometry, x, 0, z, HALF_TURN), material, 'huisje');
  place(slab(wide, tall, deep).translate(0, tall / 2, 0), plaster);
  place(slab(wide + 0.08, 0.32, deep + 0.08).translate(0, 0.16, 0), surface('natuursteen'));
  // Het dak: twee vlakken met een nok, en een driehoek in elke zijgevel.
  const [rise, over] = [1.15, 0.28];
  const slope = Math.atan2(rise, deep / 2);
  const run = Math.hypot(rise, deep / 2) + over;
  for (const side of [1, -1]) {
    place(inMetres(new THREE.PlaneGeometry(wide + 0.5, run), 'flat', false).translate(0, run / 2 - over, 0).rotateX(slope - HALF_TURN).translate(0, tall + 0.05, deep / 2).rotateY(side > 0 ? 0 : Math.PI), tiles);
    const gable = new THREE.Shape([new THREE.Vector2(-deep / 2, 0), new THREE.Vector2(deep / 2, 0), new THREE.Vector2(0, rise)]);
    place(inMetres(new THREE.ShapeGeometry(gable), 'flat', false).rotateY(side * HALF_TURN).translate(side * (wide / 2 - 0.01), tall - 0.01, 0), plaster);
    place(slab(wide + 0.5, 0.1, 0.05, 'long').translate(0, tall - 0.15, side * (deep / 2 + 0.2)), wood);
    for (const end of [-1, 1]) place(slab(run, 0.12, 0.04, 'long').rotateY(HALF_TURN).rotateX(side * slope).translate(end * (wide / 2 + 0.25), tall + rise / 2 - 0.12, side * (deep / 4 + 0.1)), wood);
  }
  place(drum(0.1, 0.1, wide + 0.52, 14).rotateZ(HALF_TURN).translate(0, tall + rise + 0.04, 0), tiles);
  place(slab(0.42, 1.3, 0.42).translate(0.85, tall + 1.1, -0.35), surface('baksteenRood'));
  place(slab(0.52, 0.09, 0.52).translate(0.85, tall + 1.78, -0.35), surface('natuursteen'));

  const front = deep / 2;
  for (let i = 0; i < 5; i++) place(slab(0.166, 1.75, 0.05, 'up').translate(-0.7 + i * 0.17, 0.9, front + 0.01), green);
  place(slab(1.02, 0.1, 0.1, 'long').translate(-0.36, 1.82, front + 0.02), wood);
  const glass = plain('#1d2a30', 0.12);
  place(slab(0.78, 0.78, 0.04).translate(0.85, 1.35, front), glass);
  for (const bar of [-0.41, 0, 0.41]) {
    place(slab(0.05, 0.86, 0.07, 'up').translate(0.85 + bar, 1.35, front + 0.01), wood);
    place(slab(0.86, 0.05, 0.07, 'long').translate(0.85, 1.35 + bar, front + 0.01), wood);
  }
  for (const side of [-1, 1]) for (let i = 0; i < 3; i++) place(slab(0.13, 0.86, 0.035, 'up').rotateY((random() - 0.5) * 0.03).translate(0.85 + side * (0.52 + i * 0.135), 1.35, front + 0.02), green);
}

/** Een grote, dode boom met brede kronkelende takken. Alles onder de vijf meter zit in zijn stam. */
function buildTree(add: Add): void {
  const random = seededRandom(1907);
  const between = (from: number, to: number) => lerp(from, to, random());
  const bark = barkMaterial('schors', '#5d534b');
  const { tier } = quality();
  const deepest = tier === 'laag' ? 3 : 4;
  const parts: THREE.BufferGeometry[] = [];
  const sidesAt = tier === 'laag' ? [10, 6, 4, 3] : [16, 11, 7, 5, 4];

  const trunk = Array.from({ length: 9 }, (_, i) => {
    const t = i / 8;
    return new THREE.Vector3(0.07 * Math.sin(t * 5), t * 3.35 - 0.05, 0.09 * Math.sin(t * 4 + 1) - 0.08);
  });
  parts.push(limb(trunk, (i, angle) => {
    const t = i / 8;
    // Wortels onderaan, en een stam die als een touw gedraaid is.
    return lerp(0.44, 0.35, t) + 0.12 * (1 - t) ** 9 * (0.6 + 0.4 * Math.sin(angle * 5)) + 0.028 * Math.sin(angle * 4 + t * 5) + 0.015 * Math.sin(angle * 9 - t * 7);
  }, tier === 'laag' ? 16 : 36, bark));

  const branch = (from: THREE.Vector3, way: THREE.Vector3, length: number, thick: number, level: number) => {
    const steps = tier === 'laag' ? 5 : 8 - level;
    const [line, dir, bend] = [[from.clone()], way.clone().normalize(), new THREE.Vector3(between(-1, 1), between(-0.4, 0.8), between(-1, 1))];
    const kink = between(2.5, 4);
    for (let i = 1; i <= steps; i++) {
      // Elke tak kronkelt, en buigt aan het eind weer een beetje naar de lucht.
      dir.addScaledVector(bend, 0.32 * Math.sin((i / steps) * kink + level)).add(new THREE.Vector3(between(-0.2, 0.2), between(-0.12, 0.2), between(-0.2, 0.2))).normalize();
      const next = line.at(-1)!.clone().addScaledVector(dir, length / steps);
      // Niet door het decor of haar hoofd, en niet voor de klok langs.
      next.x = THREE.MathUtils.clamp(next.x, (hall.minX + 0.5 - tree.x) / tree.size, 3.4);
      const isOverGirl = Math.hypot(next.x - (girl.x - tree.x) / tree.size, next.z) < 0.85;
      next.y = THREE.MathUtils.clamp(next.y, isOverGirl ? 4.5 : 3.5, 4.6 + 1.2 * Math.max(0, Math.abs(next.z) - 2.4));
      line.push(next);
    }
    const end = thick * (level === deepest ? 0.25 : 0.5);
    const fine = level < 3 && tier !== 'laag' ? 3 : 1;
    const smooth = fine > 1 ? new THREE.CatmullRomCurve3(line).getPoints(steps * fine) : line;
    parts.push(limb(smooth, (i, angle) => lerp(thick, end, i / steps / fine) * (1 + (level < 2 ? 0.08 * Math.sin(angle * 3 + i / fine) : 0)), sidesAt[level]!, bark));
    if (level === deepest) return;
    const kids = level === 1 ? 4 : 3;
    for (let k = 0; k < kids; k++) {
      const t = k === 0 ? 1 : between(0.35, 0.92);
      const index = Math.min(steps, Math.round(t * steps));
      const at = line[index]!;
      const along = at.clone().sub(line[index - 1]!).normalize();
      const out = new THREE.Vector3(between(-1, 1), between(-0.35, 0.8), between(-1, 1)).normalize();
      branch(at, along.addScaledVector(out, k === 0 ? 0.5 : 1), length * between(0.45, 0.68), lerp(thick, end, index / steps) * between(0.55, 0.8), level + 1);
    }
  };
  const fork = trunk.at(-1)!;
  const mains = [[0.1, 0.62, 1], [0.05, 0.55, -1], [-0.7, 0.8, 0.55], [-0.5, 0.9, -0.75], [0.75, 0.75, 0.75], [0.7, 0.85, -0.7]];
  for (const [i, [x, y, z]] of mains.entries()) branch(fork.clone().add(new THREE.Vector3(x! * 0.1, -0.25 - (i % 3) * 0.12, z! * 0.1)), new THREE.Vector3(x, y, z), i < 2 ? 3.6 : 2.7, i < 2 ? 0.235 : 0.19, 1);
  add(mergeGeometries(parts).scale(tree.size, tree.size, tree.size).translate(tree.x, 0, tree.z), bark, 'boom');
}

/** De klok hoog op de achterwand. Wat erop staat, verandert met `write`. */
function buildClock(add: Add, root: THREE.Object3D): (text: string, isRed?: boolean) => void {
  const { y, wide, tall } = clock;
  const at = hall.minX + 0.12;
  const frame = surface('verfMetaal', { tint: '#1d1f22' });
  for (const side of [-1, 1]) {
    add(put(slab(wide + 0.3, 0.16, 0.22).translate(0, side * (tall / 2 + 0.07), 0), at, y, 0, HALF_TURN), frame, 'klok');
    add(put(slab(0.16, tall + 0.3, 0.22).translate(side * (wide / 2 + 0.07), 0, 0), at, y, 0, HALF_TURN), frame, 'klok');
  }
  const words = new TextBoard(768, 264, '#0b0c0d', '#ffb13a');
  const lit = finish(new THREE.MeshStandardMaterial({ map: words.texture, emissive: '#ffffff', emissiveMap: words.texture, emissiveIntensity: 2.2, roughness: 0.35 }), { patches: 0 });
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(wide, tall).rotateY(HALF_TURN), lit);
  screen.name = 'klok';
  screen.position.set(at + 0.04, y, 0);
  root.add(screen);
  const write = (text: string, isRed = false) => {
    words.write([{ text, size: 0.82 }]);
    lit.emissive.set(isRed ? '#ff2a10' : '#ffffff');
    lit.color.set(isRed ? '#ff3a20' : '#ffffff');
  };
  write('0:00');
  return write;
}

/** Het hek achter de startlijn, als los voorwerp: het zakt in de grond. */
function buildGate(root: THREE.Object3D): THREE.Group {
  const fence = new THREE.Group();
  fence.name = 'starthek';
  fence.position.set(gate.x, 0, 0);
  // Dunne stangen op paaltjes, want je moet het meisje erdoorheen kunnen zien.
  const wide = bounds.maxZ - bounds.minZ - 0.04;
  const sections = 7;
  const [white, red] = [plain('#efe9db', 0.5), plain('#b8402c', 0.5)];
  const add = (parts: THREE.BufferGeometry[], material: THREE.Material) => {
    const mesh = new THREE.Mesh(mergeGeometries(parts), material);
    mesh.name = 'starthek';
    mesh.castShadow = mesh.receiveShadow = true;
    fence.add(mesh);
  };
  const stripes = sections * 6;
  const rod = (i: number, y: number) => drum(0.016, 0.016, wide / stripes, 10).rotateX(HALF_TURN).translate(0, y, -wide / 2 + ((i + 0.5) * wide) / stripes);
  for (const [odd, material] of [[0, white], [1, red]] as const) {
    add(Array.from({ length: stripes }, (_, i) => i).filter((i) => i % 2 === odd).flatMap((i) => [rod(i, 0.22), rod(i, 0.76)]), material);
  }
  add(Array.from({ length: sections + 1 }, (_, i) => drum(0.026, 0.03, gate.height, 12).translate(0, gate.height / 2, THREE.MathUtils.clamp(-wide / 2 + (i * wide) / sections, -wide / 2 + 0.04, wide / 2 - 0.04))), white);
  root.add(fence);
  return fence;
}

/** Bouwt de hal. `fence` beweegt, dus voeg die niet samen met de rest. */
export function buildWheatHall(root: THREE.Object3D): { fence: THREE.Group; setClock(text: string, isRed?: boolean): void } {
  const add: Add = (geometry, material, name) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = name;
    mesh.castShadow = mesh.receiveShadow = true;
    root.add(mesh);
    return mesh;
  };
  buildGround(root);
  buildWalls(add);
  buildEdges(add);
  buildTowers(add);
  buildHouse(add);
  buildTree(add);
  return { fence: buildGate(root), setClock: buildClock(add, root) };
}
