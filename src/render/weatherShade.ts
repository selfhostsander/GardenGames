import * as THREE from 'three';

/**
 * Wat het weer doet met alles in de tuin. Elk materiaal kent dit, bij elk weer. Zo hoeft de videokaart niets nieuws te
 * vertalen als het gaat regenen, en in de zon slaat hij het over.
 */

const nothing = (texture: THREE.Texture): THREE.Texture => {
  texture.needsUpdate = true;
  return texture;
};

export const WEATHER = {
  /** Hoe nat de tuin is, en hoe hard het regent. Bij rustig beeld zijn er minder kringen dan regen. */
  worldWet: { value: 0 },
  worldRain: { value: 0 },
  /** Hoe hoog een druppel neerkomt, van bovenaf gezien. Zie src/render/rainMap.ts. */
  rainMap: { value: nothing(new THREE.DataTexture(new Uint8Array(4), 1, 1)) },
  /** Van een plek in de wereld naar de kaart: eerst erbij, dan maal. */
  rainPlace: { value: new THREE.Vector4(0, 0, 0, 0) },
  /** Licht van lampen, op een raster door de tuin. Zie src/render/lampField.ts. */
  lampShine: { value: 0 },
  lampMap: { value: nothing(new THREE.Data3DTexture(new Uint8Array(4), 1, 1, 1)) },
  lampFrom: { value: new THREE.Vector3() },
  lampSize: { value: new THREE.Vector3(1, 1, 1) },
  /** Licht van de hemel op stof, druppels en natte vacht, vergeleken met een zonnige dag. */
  worldAir: { value: new THREE.Vector3(1, 1, 1) },
  /** Hoe donker het buiten is. Dan gaan er in huizen lampen aan. */
  worldNight: { value: 0 },
  /** Hoe ver de wind alles al heeft meegenomen, in meters. Zo springt er niets als de wind aantrekt. */
  worldDrift: { value: new THREE.Vector2() },
};

export const AIR_LIGHT_GLSL = 'uniform vec3 worldAir;';

/** Hoort bij `placeNoise`. Mag ook in een vertexshader, zodat gras plat ligt waar een plas is. */
export const PUDDLE_GLSL = /* glsl */`
uniform float worldWet;
float placeNoise( vec3 x );
/** Waar het water blijft staan, van 0 tot 1. Hoe hoger \`rare\`, hoe minder plassen: gras drinkt het meeste op. */
float puddleAt( vec2 at, float rare ) {
  float low = placeNoise( vec3( at * 0.42, 2.7 ) ) * 0.72 + placeNoise( vec3( at * 1.6, 6.1 ) ) * 0.28;
  return smoothstep( 0.61, 0.67, low - rare );
}`;

export const WEATHER_GLSL = /* glsl */`
${PUDDLE_GLSL}
uniform float worldRain;
uniform sampler2D rainMap;
uniform vec4 rainPlace;
uniform float lampShine;
uniform mediump sampler3D lampMap;
uniform vec3 lampFrom;
uniform vec3 lampSize;
uniform float worldNight;
uniform vec2 worldDrift;
${AIR_LIGHT_GLSL}
/** Zoveel water staat er op dit punt. Onder water zie je geen kieren meer. */
float wetPool = 0.0;
/** Een gazon rekent zijn eigen plassen uit. Onder nul doet de rest het. */
float lawnWater = - 1.0;
/** Een natte spiegel laat de hemel zien zoals hij is, en niet met het extra licht dat we in de schaduw geven. */
float wetMirror = 1.0;
/** Komt hier regen? Onder een dak niet. \`outward\` is de kant waar het oppervlak naar kijkt. */
float rainedOn( vec3 place, vec3 outward ) {
  vec3 before = place + outward * 0.12;
  float lands = textureLod( rainMap, ( before.xz + rainPlace.xy ) * rainPlace.zw, 0.0 ).r;
  return smoothstep( lands - 0.32, lands - 0.12, before.y );
}
/** Kringen van druppels: hoe scheef het water hier staat. */
vec2 dropRings( vec2 at, float time ) {
  vec2 sum = vec2( 0.0 );
  for ( int k = 0; k < 2; k ++ ) {
    vec2 q = at * ( 5.5 + float( k ) * 2.9 ) + float( k ) * 17.3, cell = floor( q );
    float odd = placeHash( vec3( cell, float( k ) + 0.5 ) ), life = time * 1.5 + odd * 7.0, turn = floor( life ), age = life - turn;
    vec2 off = q - cell - 0.32 - 0.36 * vec2( placeHash( vec3( cell, turn + 3.5 ) ), placeHash( vec3( cell.yx, turn + 9.5 ) ) );
    float r = length( off ), wave = ( r - age * 0.42 ) * 22.0;
    sum += off / max( r, 0.01 ) * sin( wave ) * exp( - wave * wave * 0.12 ) * ( 1.0 - age ) * step( placeHash( vec3( cell, turn + 20.5 ) ), worldRain * 0.9 );
  }
  return sum;
}
/** Licht van alle lampen op een vlak dat naar \`outward\` kijkt. */
vec3 lampLight( vec3 place, vec3 outward ) {
  vec3 at = ( place + outward * 0.08 - lampFrom ) / lampSize;
  vec3 edge = min( at, 1.0 - at );
  if ( min( edge.x, edge.z ) < 0.0 ) return vec3( 0.0 );
  vec4 field = textureLod( lampMap, at, 0.0 );
  // \`xyz\` wijst naar de lampen, \`w\` is al het licht samen. Licht van alle kanten komt overal een beetje.
  float hits = 0.16 * field.w + max( 0.0, dot( field.xyz, outward ) );
  return vec3( 1.0, 0.56, 0.24 ) * hits * lampShine * smoothstep( 0.0, 0.04, min( edge.x, edge.z ) ) * smoothstep( 1.0, 0.85, at.y );
}`;

/** Hoort na `lights_fragment_maps`. Een plas spiegelt ook recht van boven wat lucht, anders lijkt hij op asfalt. */
export const MIRROR_GLSL = `radiance *= wetMirror;
        material.specularColorBlended = mix( material.specularColorBlended, vec3( 0.2 ), wetPool );`;

/** Komt vlak voor \`lights_physical_fragment\`. \`ownLight\` haalt het er bij water en glas weer uit. */
export const WET_BEGIN = '// nat begin';
export const WET_END = '// nat eind';
export const wetSurface = (thin: boolean) => /* glsl */`${WET_BEGIN}
  if ( worldWet > 0.0 ) {
    ${thin ? /* glsl */`
      // Gras en blad staan altijd buiten.
      diffuseColor.rgb *= 1.0 - 0.28 * worldWet;
      roughnessFactor *= 1.0 - 0.3 * worldWet;` : /* glsl */`
      vec3 wetOut = inverseTransformDirection( nonPerturbedNormal, viewMatrix );
      float soaks = worldWet * rainedOn( vPlace, wetOut ) * ( 0.4 + 0.6 * smoothstep( - 0.1, 0.5, wetOut.y ) );
      if ( soaks > 0.0 ) {
        diffuseColor.rgb *= 1.0 - soaks * 0.5 * ( 1.0 - metalnessFactor );
        roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.45, soaks );
        float level = smoothstep( 0.97, 0.995, wetOut.y );
        // Stof zuigt het water op.
        wetPool = lawnWater >= 0.0 ? lawnWater : level > 0.0 && fuzz <= 0.0 ? level * soaks * puddleAt( vPlace.xz, 0.0 ) : 0.0;
        wetMirror = 1.0 - 0.38 * soaks - 0.17 * wetPool;
        if ( wetPool > 0.0 ) {
          diffuseColor.rgb *= 1.0 - 0.5 * wetPool;
          roughnessFactor = mix( roughnessFactor, 0.05, wetPool );
          vec2 rings = worldRain > 0.0 ? dropRings( vPlace.xz, worldTime ) * 0.22 : vec2( 0.0 );
          normal = normalize( mix( normal, normalize( ( viewMatrix * vec4( rings.x, 1.0, rings.y, 0.0 ) ).xyz ), wetPool ) );
        }
      }`}
  }
${WET_END}
`;
