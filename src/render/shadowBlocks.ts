import * as THREE from 'three';

/** Zoveel beeldpunten van de schaduwkaart breed is een blok. Een zachte rand reikt net zo ver, dus hooguit tot in de buren. */
const BLOCK = 8;
/** Verder kijkt een rand nooit, in beeldpunten van de schaduwkaart. */
const REACH = BLOCK - 1;

/** De kaart zelf. */
export const SUN_BLOCKS = { sunBlocks: { value: null as THREE.Texture | null } };
const withBlocks = new WeakSet<THREE.WebGLRenderer>();
/** Een andere tekenaar, zoals die van het dierenmenu, kent deze kaart niet. Voor hem is hij leeg, en dan staat alles in de schaduw. */
export const hasBlocks = (renderer: THREE.WebGLRenderer): boolean => withBlocks.has(renderer);

/**
 * Bijna overal is het gewoon licht of gewoon donker, en dat hoeft niet uit negen metingen te blijken. Per blok van de
 * schaduwkaart weten we wat er het dichtst bij de zon zit en wat het verst, in dit blok en in de buren. Ligt een plek
 * daarvoor of daarachter, dan is het antwoord zeker. Alleen langs een rand moet de shader nog echt kijken.
 *
 * Deze stukjes horen in `getShadow`. `spread` is hoeveel dieper of ondieper een meting op zijn rand kan liggen.
 */
export const BLOCKS_GLSL = /* glsl */`
#ifdef SUN_BLOCKS
  uniform highp sampler2D sunBlocks;
  /** 1 is zeker licht, 0 is zeker donker, en onder nul is het nog de vraag. */
  float surelyLit( vec3 spot, vec2 size, float spread ) {
    vec4 near = texelFetch( sunBlocks, ivec2( spot.xy * size / ${BLOCK}.0 ), 0 );
    vec2 ends = vec2( dot( near.xy, vec2( 65280.0, 255.0 ) ), dot( near.zw, vec2( 65280.0, 255.0 ) ) ) / 65535.0;
    return spot.z + spread < ends.x ? 1.0 : spot.z - spread > ends.y ? 0.0 : - 1.0;
  }
#endif`;
/** Hoort in `getShadow`, na de hoek van het oppervlak (`lean`). */
export const ASK_BLOCKS = (spread: string) => /* glsl */`
  #ifdef SUN_BLOCKS
    float sure = surelyLit( spot, shadowMapSize, ${spread} );
    if ( sure >= 0.0 ) return mix( 1.0, sure, shadowIntensity );
  #endif`;
/** Zoveel dieper of ondieper ligt een meting op `REACH` beeldpunten, met een stapje van de kaart erbij. */
export const SPREAD = `${REACH}.0 * dot( abs( lean ), texel ) + 0.00002`;

const quad = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>) =>
  new THREE.ShaderMaterial({ vertexShader: 'void main() { gl_Position = vec4( position.xy, 0.0, 1.0 ); }', fragmentShader, uniforms, depthTest: false, depthWrite: false, toneMapped: false, blending: THREE.NoBlending });

/** Acht bits per kleur, twee kleuren per getal: precies de zestien bits van de schaduwkaart. */
const PACK = /* glsl */`
vec2 packed16( float v ) { float n = floor( v * 65535.0 + 0.5 ), high = floor( n / 256.0 ); return vec2( high, n - high * 256.0 ) / 255.0; }`;

/** Alle punten van een blok, vier tegelijk en zonder lus: dat scheelt de videokaart een derde van de tijd. */
const READ_BLOCK = Array.from({ length: BLOCK ** 2 / 4 }, (_, i) => {
  const x = (i * 2) % BLOCK, y = Math.floor((i * 2) / BLOCK) * 2;
  return `four = vec4( ${[[x, y], [x + 1, y], [x, y + 1], [x + 1, y + 1]].map((at) => `texelFetch( map, min( corner + ivec2( ${at.join(', ')} ), last ), 0 ).r`).join(', ')} );
      low = min( low, four ); high = max( high, four );`;
}).join('\n      ');

/** Maakt de blokken, elke keer als de schaduwkaart opnieuw getekend is. */
export class ShadowBlocks {
  private readonly own = [0, 1].map(() => new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter, generateMipmaps: false })) as [THREE.WebGLRenderTarget, THREE.WebGLRenderTarget];
  private readonly mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  /** De schaduwkaart geeft gewoon ja of nee. Hiermee geeft hij de diepte. */
  private plain: WebGLSampler | null = null;

  /** Per blok het dichtste en het verste punt. */
  private readonly gather = quad(/* glsl */`
    uniform highp sampler2D map;
    ${PACK}
    void main() {
      ivec2 corner = ivec2( gl_FragCoord.xy ) * ${BLOCK}, last = textureSize( map, 0 ) - 1;
      vec4 low = vec4( 1.0 ), high = vec4( 0.0 ), four;
      ${READ_BLOCK}
      gl_FragColor = vec4( packed16( min( min( low.x, low.y ), min( low.z, low.w ) ) ), packed16( max( max( high.x, high.y ), max( high.z, high.w ) ) ) );
    }`, { map: { value: null } });

  /** Neemt de buren mee. */
  private readonly widen = quad(/* glsl */`
    uniform highp sampler2D map;
    ${PACK}
    void main() {
      ivec2 here = ivec2( gl_FragCoord.xy ), last = textureSize( map, 0 ) - 1;
      vec2 ends = vec2( 1.0, 0.0 );
      for ( int y = - 1; y <= 1; y ++ ) for ( int x = - 1; x <= 1; x ++ ) {
        vec4 near = texelFetch( map, clamp( here + ivec2( x, y ), ivec2( 0 ), last ), 0 );
        ends = vec2( min( ends.x, dot( near.xy, vec2( 65280.0, 255.0 ) ) / 65535.0 ), max( ends.y, dot( near.zw, vec2( 65280.0, 255.0 ) ) / 65535.0 ) );
      }
      gl_FragColor = vec4( packed16( ends.x ), packed16( ends.y ) );
    }`, { map: { value: this.own[0].texture } });

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly shadow: THREE.DirectionalLightShadow) {
    this.mesh.frustumCulled = false;
    SUN_BLOCKS.sunBlocks.value = this.own[1].texture;
    withBlocks.add(renderer);
    const { shadowMap } = renderer;
    const draw = shadowMap.render.bind(shadowMap);
    // Three.js tekent de schaduwkaart en de tuin in één opdracht. Dit moet daar precies tussen.
    shadowMap.render = (lights, scene, camera) => {
      const isDrawn = shadowMap.enabled && lights.length > 0 && (shadowMap.autoUpdate || shadowMap.needsUpdate);
      draw(lights, scene, camera);
      if (isDrawn) this.update();
    };
    renderer.domElement.addEventListener('webglcontextrestored', () => { this.plain = null; });
  }

  private update(): void {
    const { renderer, own: [first, wide], mesh, flat, gather, widen, shadow: { map } } = this;
    if (!map?.depthTexture) return;
    const [width, height] = [Math.ceil(map.width / BLOCK), Math.ceil(map.height / BLOCK)];
    for (const target of this.own) if (target.width !== width || target.height !== height) target.setSize(width, height);
    const gl = renderer.getContext() as WebGL2RenderingContext;
    if (!this.plain) {
      this.plain = gl.createSampler()!;
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_COMPARE_MODE, gl.NONE]] as const) gl.samplerParameteri(this.plain, name, value);
    }
    const before = renderer.getRenderTarget();
    const { autoClear } = renderer;
    renderer.autoClear = false;
    gather.uniforms.map!.value = map.depthTexture;
    mesh.material = gather;
    renderer.setRenderTarget(first);
    gl.bindSampler(0, this.plain);
    renderer.render(mesh, flat);
    gl.bindSampler(0, null);
    mesh.material = widen;
    renderer.setRenderTarget(wide);
    renderer.render(mesh, flat);
    renderer.autoClear = autoClear;
    renderer.setRenderTarget(before);
  }
}
