import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { GTAOPass } from 'three/examples/jsm/postprocessing/GTAOPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { AtmospherePresetId } from '../data/campusData';
import type { QualityTier } from './AtmosphereManager';

const CinematicGradeShader = {
  name: 'CinematicGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uSceneScale: { value: new THREE.Vector2(1,1) },
    uLastPixel: { value: new THREE.Vector2(1,1) },
    uWarmth: { value: 0.06 },
    uShadowCool: { value: 0.04 },
    uContrast: { value: 1.06 },
    uSaturation: { value: 1.08 },
    uVignette: { value: 0.24 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uSceneScale;
    uniform vec2 uLastPixel;
    uniform float uWarmth;
    uniform float uShadowCool;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uVignette;
    varying vec2 vUv;

    void main() {
      vec4 texel = texture2D(tDiffuse, min(vUv * uSceneScale,uLastPixel));
      vec3 col = max(texel.rgb, vec3(0.0));

      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float hiMask = smoothstep(0.25, 1.2, lum);
      float shMask = 1.0 - smoothstep(0.0, 0.45, lum);
      col += vec3(uWarmth, uWarmth * 0.45, -uWarmth * 0.35) * hiMask * col;
      col += vec3(-uShadowCool * 0.25, uShadowCool * 0.1, uShadowCool * 0.65) * shMask * (0.04 + col);

      col = pow(max(col, vec3(0.0001)) / 0.18, vec3(uContrast)) * 0.18;
      col = max(col, vec3(0.0));
      float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l2), col, uSaturation);

      vec2 distUv = (vUv - 0.5) * vec2(1.15, 1.0);
      float vig = 1.0 - smoothstep(0.46, 1.02, length(distUv)) * uVignette;
      col *= vig;

      gl_FragColor = vec4(col, texel.a);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }
  `,
};

/** Grade, ACES tone mapping and display conversion share the final full-screen pass. */
export class PostProcessingManager {
  public quality: QualityTier = 'balanced';
  public drsScale = 1.0;
  public lastSceneDrawCalls = 0;
  public lastSceneTriangles = 0;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private renderPass: RenderPass;
  private gtaoPass: GTAOPass;
  private bloomPass: UnrealBloomPass;
  private gradePass: ShaderPass;
  private smartDrs = true;
  private readonly size = new THREE.Vector2();

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.PerspectiveCamera,
    width: number,
    height: number
  ) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;

    const rt = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      format: THREE.RGBAFormat,
      colorSpace: THREE.LinearSRGBColorSpace,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.setPixelRatio(1);

    this.renderPass = new RenderPass(scene, camera);
    const origRender = this.renderPass.render.bind(this.renderPass);
    this.renderPass.render = (r, writeBuf, readBuf, deltaTime, maskActive) => {
      origRender(r, writeBuf, readBuf, deltaTime, maskActive);
      this.lastSceneDrawCalls = r.info.render.calls;
      this.lastSceneTriangles = r.info.render.triangles;
    };
    this.composer.addPass(this.renderPass);

    // Strict Half-Res (0.5x) GTAO with lean 6-sample kernel (Ultra tier ONLY!)
    const gtaoW = Math.max(256, Math.round(width * 0.5));
    const gtaoH = Math.max(160, Math.round(height * 0.5));
    this.gtaoPass = new GTAOPass(scene, camera, gtaoW, gtaoH);
    this.gtaoPass.output = GTAOPass.OUTPUT.Default;
    this.gtaoPass.blendIntensity = 0.58;
    this.gtaoPass.updateGtaoMaterial({
      radius: 1.3,
      distanceExponent: 1.45,
      thickness: 1.05,
      distanceFallOff: 0.9,
      scale: 1.0,
      samples: 6,
      screenSpaceRadius: false,
    });
    this.gtaoPass.updatePdMaterial({
      lumaPhi: 10,
      depthPhi: 2,
      normalPhi: 3,
      radius: 3,
      radiusExponent: 1,
      rings: 2,
      samples: 4,
    });
    // EffectComposer resizes all registered passes on every DPR change.
    const resizeAO=this.gtaoPass.setSize.bind(this.gtaoPass);
    this.gtaoPass.setSize=(w,h)=>resizeAO(Math.ceil(w/2),Math.ceil(h/2));
    this.composer.addPass(this.gtaoPass);

    // The first bloom mip is half the input size, or a quarter on Balanced.
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(Math.max(256, Math.round(width * 0.5)), Math.max(160, Math.round(height * 0.5))),
      0.32,
      0.48,
      0.92
    );
    const resizeBloom=this.bloomPass.setSize.bind(this.bloomPass);
    this.bloomPass.setSize=(w,h)=>{
      const scale=this.quality==='ultra'?1:0.5;
      resizeBloom(Math.max(64,Math.ceil(w*scale)),Math.max(64,Math.ceil(h*scale)));
    };
    this.composer.addPass(this.bloomPass);

    this.gradePass = new ShaderPass(CinematicGradeShader);
    this.gradePass.needsSwap=false;
    const bright=this.bloomPass.materialHighPassFilter;
    bright.uniforms.uSceneScale=this.gradePass.uniforms.uSceneScale;
    bright.vertexShader='uniform vec2 uSceneScale;\n'+bright.vertexShader.replace('vUv = uv;', 'vUv = uv * uSceneScale;');
    this.composer.addPass(this.gradePass);

    this.setQuality('balanced');
    this.applyAtmosphereTuning('sunset');
  }

  private getBaseDprCap(tier: QualityTier): number {
    const nativeDpr = window.devicePixelRatio || 1;
    if (tier === 'ultra') return Math.min(nativeDpr, 1.5);
    // Bloom and final grading still cover the whole output even at a smaller scene viewport.
    const {x,y}=this.renderer.getSize(this.size);
    const cap=this.smartDrs ? Math.sqrt((1440*810)/(x*y)) : Infinity;
    return Math.min(nativeDpr,tier==='balanced' ? 1 : 0.85,cap);
  }

  private applyEffectiveResolution(): void {
    const base=this.getBaseDprCap(this.quality);
    const effPr=base*(this.quality==='balanced'?1:this.drsScale);
    if (this.renderer.getPixelRatio()!==effPr) this.renderer.setPixelRatio(effPr);
    const {width,height}=this.renderer.domElement;
    this.composer.setSize(width,height);
    this.updateViewport();
  }

  // Balanced keeps the swap chain and HDR buffers allocated across DRS changes.
  // Both bloom extraction and the final display pass read the rendered rectangle.
  private updateViewport() {
    const scale=this.quality==='balanced'?this.drsScale:1;
    const {width,height}=this.composer.readBuffer;
    const w=Math.max(1,Math.round(width*scale)), h=Math.max(1,Math.round(height*scale));
    this.composer.readBuffer.viewport.set(0,0,w,h);
    this.composer.writeBuffer.viewport.set(0,0,w,h);
    this.gradePass.uniforms.uSceneScale.value.set(w/width,h/height);
    this.gradePass.uniforms.uLastPixel.value.set((w-0.5)/width,(h-0.5)/height);
  }

  public setDrsScale(scale: number): void {
    const clamped = Math.max(0.62, Math.min(1.0, scale));
    if (Math.abs(this.drsScale - clamped) < 0.01) return;
    this.drsScale = clamped;
    if (this.quality==='balanced') this.updateViewport();
    else this.applyEffectiveResolution();
  }

  public setQuality(tier: QualityTier, smartDrs = this.smartDrs): void {
    this.smartDrs=smartDrs;
    this.quality = tier;
    this.gtaoPass.enabled = tier === 'ultra';
    this.bloomPass.enabled = tier !== 'fast';
    this.gradePass.enabled = tier !== 'fast';
    this.applyEffectiveResolution();
  }

  public applyAtmosphereTuning(preset: AtmospherePresetId): void {
    const u = this.gradePass.uniforms;
    if (preset === 'sunset') {
      this.bloomPass.threshold = 0.96;
      this.bloomPass.strength = 0.28;
      this.bloomPass.radius = 0.48;
      u['uWarmth'].value = 0.095;
      u['uShadowCool'].value = 0.06;
      u['uContrast'].value = 1.06;
      u['uSaturation'].value = 1.1;
      u['uVignette'].value = 0.16;
    } else if (preset === 'autumn') {
      this.bloomPass.threshold = 0.98;
      this.bloomPass.strength = 0.18;
      this.bloomPass.radius = 0.4;
      u['uWarmth'].value = 0.025;
      u['uShadowCool'].value = 0.03;
      u['uContrast'].value = 1.06;
      u['uSaturation'].value = 1.08;
      u['uVignette'].value = 0.16;
    } else if (preset === 'dawn') {
      this.bloomPass.threshold = 0.94;
      this.bloomPass.strength = 0.26;
      this.bloomPass.radius = 0.52;
      u['uWarmth'].value = 0.05;
      u['uShadowCool'].value = 0.065;
      u['uContrast'].value = 1.04;
      u['uSaturation'].value = 1.05;
      u['uVignette'].value = 0.2;
    } else {
      this.bloomPass.threshold = 0.95;
      this.bloomPass.strength = 0.42;
      this.bloomPass.radius = 0.52;
      u['uWarmth'].value = 0.035;
      u['uShadowCool'].value = 0.055;
      u['uContrast'].value = 1.07;
      u['uSaturation'].value = 1.06;
      u['uVignette'].value = 0.25;
    }
  }

  public setSize(width: number, height: number): void {
    this.renderer.setSize(width,height);
    this.applyEffectiveResolution();
  }

  public prepareMaterials() {
    // Match the actual render target so the precompiled variants have the right output colour space.
    const r=this.renderer;
    const restore=r.getRenderTarget();
    if (this.quality!=='fast') r.setRenderTarget(this.composer.readBuffer);
    const compiling=r.compileAsync(this.scene,this.camera);
    r.setRenderTarget(restore);
    return compiling;
  }

  public render(): void {
    if (this.quality === 'fast') {
      // Zero post-processing passes! Direct ACESFilmic WebGL render for max FPS!
      this.renderer.render(this.scene, this.camera);
      this.lastSceneDrawCalls = this.renderer.info.render.calls;
      this.lastSceneTriangles = this.renderer.info.render.triangles;
      return;
    }
    this.composer.render();
  }

  public dispose(): void {
    this.gtaoPass.dispose();
    this.bloomPass.dispose();
    this.gradePass.dispose();
    this.composer.dispose();
  }
}
