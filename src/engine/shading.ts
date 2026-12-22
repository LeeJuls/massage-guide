import {
  CustomBlending, DepthTexture, Matrix4, Mesh, MeshNormalMaterial, NearestFilter, OneFactor, OrthographicCamera, PlaneGeometry, ShaderMaterial, SrcColorFactor,
  Vector2, WebGLRenderTarget, ZeroFactor, type Object3D, type PerspectiveCamera, type Scene, type Texture, type WebGLRenderer,
} from 'three';
import { SKIN_HEAD, type Bones } from './move/skin';

const quad = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4( position.xy, 0.0, 1.0 ); }';

/** How much of its surroundings each point can see, sampled in a spiral around it. After McGuire, "Scalable Ambient Obscurance". */
const occlusion = `
  varying vec2 vUv;
  uniform sampler2D tDepth, tNormal; uniform mat4 inverse; uniform vec2 size; uniform float scale;
  const float R = 0.075; const int N = 14;
  vec3 at( vec2 uv ) { vec4 p = inverse * vec4( vec3( uv, textureLod( tDepth, uv, 0.0 ).r ) * 2.0 - 1.0, 1.0 ); return p.xyz / p.w; }
  void main() {
    if ( textureLod( tDepth, vUv, 0.0 ).r >= 1.0 ) { gl_FragColor = vec4( 1.0 ); return; }
    vec3 p = at( vUv ), n = normalize( textureLod( tNormal, vUv, 0.0 ).xyz * 2.0 - 1.0 );
    float turn = 6.2832 * fract( 52.9829189 * fract( dot( gl_FragCoord.xy, vec2( 0.06711056, 0.00583715 ) ) ) );
    float reach = min( R * scale / -p.z, size.y * 0.12 ), sum = 0.0;
    for ( int i = 0; i < N; i ++ ) {
      float a = ( float( i ) + 0.5 ) / float( N ), t = turn + a * 25.1327;
      vec3 v = at( vUv + vec2( cos( t ), sin( t ) ) * reach * a / size ) - p;
      float vv = dot( v, v ), f = max( 1.0 - vv / ( R * R ), 0.0 );
      sum += f * f * f * max( ( dot( v, n ) - 0.002 ) * R / ( vv + 0.0004 ), 0.0 );
    }
    gl_FragColor = vec4( vec3( clamp( 1.0 - sum * 1.15 / float( N ), 0.0, 1.0 ) ), 1.0 );
  }`;

/** Smooths the 4 x 4 noise of the spiral without crossing edges, then multiplies the picture with it. */
const blend = `
  varying vec2 vUv;
  uniform sampler2D tShade, tDepth; uniform vec2 size; uniform float near, far;
  float z( vec2 uv ) { float d = textureLod( tDepth, uv, 0.0 ).r; return near * far / ( far - d * ( far - near ) ); }
  void main() {
    float here = z( vUv ), sum = 0.0, weight = 0.0;
    for ( int y = -2; y < 2; y ++ ) for ( int x = -2; x < 2; x ++ ) {
      vec2 uv = vUv + ( vec2( float( x ), float( y ) ) + 0.5 ) / size;
      float w = max( 0.001, 1.0 - abs( z( uv ) - here ) * 40.0 );
      sum += w * textureLod( tShade, uv, 0.0 ).r; weight += w;
    }
    gl_FragColor = vec4( mix( vec3( 0.36, 0.38, 0.42 ), vec3( 1.0 ), sum / weight ), 1.0 );
  }`;

/** Soft contact shading, laid over a finished frame at half resolution. It costs nothing while nothing is drawn. */
export class ContactShading {
  private readonly depth = new DepthTexture(1, 1);
  private readonly surface = new WebGLRenderTarget(1, 1, { depthTexture: this.depth, minFilter: NearestFilter, magFilter: NearestFilter });
  private readonly shade = new WebGLRenderTarget(1, 1, { depthBuffer: false });
  private readonly normals = new MeshNormalMaterial();
  private readonly camera = new OrthographicCamera();
  private readonly size = new Vector2(1, 1);
  private readonly gather: ShaderMaterial;
  private readonly lay: ShaderMaterial;
  private readonly quad: Mesh;

  constructor(private readonly renderer: WebGLRenderer, bones: Bones) {
    this.normals.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, bones);
      s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>${SKIN_HEAD}`)
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\ngatherBones(); objectNormal = turnedByBones( objectNormal );')
        .replace('#include <project_vertex>', '#include <project_vertex>\nif ( moving > 0.5 ) { mvPosition = viewMatrix * vec4( movedByBones( ( modelMatrix * vec4( transformed, 1.0 ) ).xyz ), 1.0 ); gl_Position = projectionMatrix * mvPosition; }');
    };
    const made = (fragmentShader: string, uniforms: Record<string, Texture | Vector2 | Matrix4 | number>) =>
      new ShaderMaterial({ vertexShader: quad, fragmentShader, depthTest: false, depthWrite: false, uniforms: Object.fromEntries(Object.entries(uniforms).map(([k, value]) => [k, { value }])) });
    this.gather = made(occlusion, { tDepth: this.depth, tNormal: this.surface.texture, inverse: new Matrix4(), size: this.size, scale: 1 });
    this.lay = made(blend, { tShade: this.shade.texture, tDepth: this.depth, size: this.size, near: 0.1, far: 10 });
    Object.assign(this.lay, { transparent: true, blending: CustomBlending, blendSrc: ZeroFactor, blendDst: SrcColorFactor, blendSrcAlpha: ZeroFactor, blendDstAlpha: OneFactor });
    this.quad = new Mesh(new PlaneGeometry(2, 2), this.gather);
    this.quad.frustumCulled = false;
  }

  resize(): void {
    this.renderer.getDrawingBufferSize(this.size).multiplyScalar(0.5).ceil();
    this.surface.setSize(this.size.x, this.size.y);
    this.shade.setSize(this.size.x, this.size.y);
  }

  /** Call right after the scene was drawn to the canvas. `skip` is left out: painted or see-through things, such as the shadow on the floor. */
  over(scene: Scene, camera: PerspectiveCamera, skip: readonly Object3D[]): void {
    const { renderer, quad: { material: before }, gather, lay } = this;
    gather.uniforms.inverse!.value = camera.projectionMatrixInverse;
    gather.uniforms.scale!.value = this.size.y / (2 * Math.tan((camera.fov * Math.PI) / 360));
    lay.uniforms.near!.value = camera.near; lay.uniforms.far!.value = camera.far;
    const hidden = skip.filter((o) => o.visible);
    for (const o of hidden) o.visible = false;
    scene.overrideMaterial = this.normals;
    renderer.setRenderTarget(this.surface);
    renderer.clear();
    renderer.render(scene, camera);
    scene.overrideMaterial = null;
    for (const o of hidden) o.visible = true;
    this.quad.material = gather;
    renderer.setRenderTarget(this.shade);
    renderer.render(this.quad, this.camera);
    this.quad.material = lay;
    renderer.setRenderTarget(null);
    renderer.autoClear = false;
    renderer.render(this.quad, this.camera);
    renderer.autoClear = true;
    this.quad.material = before;
  }

  dispose(): void {
    for (const x of [this.surface, this.shade, this.depth, this.normals, this.gather, this.lay, this.quad.geometry]) x.dispose();
  }
}
