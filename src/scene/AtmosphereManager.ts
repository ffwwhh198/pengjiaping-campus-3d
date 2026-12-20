import * as THREE from 'three';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import {
  ATMOSPHERE_PRESETS,
  type AtmosphereConfig,
  type AtmospherePresetId,
} from '../data/campusData';

export type QualityTier = 'ultra' | 'balanced' | 'fast';

interface PhysicalSkyParams {
  turbidity: number;
  rayleigh: number;
  mieCoefficient: number;
  mieDirectionalG: number;
  elevationDeg: number;
  azimuthDeg: number; // 0 = -Z (North), 90 = +X (East), -90 = -X (West)
  envIntensity: number;
}

const SKY_PARAMS: Record<AtmospherePresetId, PhysicalSkyParams> = {
  // True cinematic Lanzhou autumn golden-hour sunset (low 2.4° sun -> rich amber-crimson horizon & cobalt twilight zenith!)
  sunset: {
    turbidity: 10.5,
    rayleigh: 3.35,
    mieCoefficient: 0.0095,
    mieDirectionalG: 0.89,
    elevationDeg: 2.4,
    azimuthDeg: -10, // NNW/N horizon: fiery golden sunset sky glows right behind Wendingtang & reflects across Yihai Lake!
    envIntensity: 0.72,
  },
  autumn: {
    turbidity: 2.5,
    rayleigh: 1.55,
    mieCoefficient: 0.004,
    mieDirectionalG: 0.78,
    elevationDeg: 38,
    azimuthDeg: -128,
    envIntensity: 0.78,
  },
  dawn: {
    turbidity: 11.0,
    rayleigh: 2.6,
    mieCoefficient: 0.012,
    mieDirectionalG: 0.86,
    elevationDeg: 4.5,
    azimuthDeg: 104,
    envIntensity: 0.68,
  },
  night: {
    turbidity: 2.0,
    rayleigh: 0.35,
    mieCoefficient: 0.002,
    mieDirectionalG: 0.7,
    elevationDeg: -6,
    azimuthDeg: 40,
    envIntensity: 0.62,
  },
};

/**
 * Photorealistic Physical Atmosphere & IBL Manager:
 * - Official Three.js `Sky` Preetham physical atmospheric scattering dome (day/sunset/dawn)
 * - Dedicated twilight-indigo moonlit sky dome + starfield for Night mode
 * - Real-time `PMREMGenerator` baking of the active sky into `scene.environment` for true IBL reflections
 * - High-res 4096x4096 (Ultra) / 2048x2048 (Balanced) PCFSoftShadowMap dynamically tracking the player
 */
export class AtmosphereManager {
  public currentPresetId: AtmospherePresetId = 'sunset';
  public currentConfig: AtmosphereConfig = ATMOSPHERE_PRESETS.sunset;
  public currentQuality: QualityTier = 'balanced';
  public readonly sunDirection = new THREE.Vector3();

  private scene: THREE.Scene;
  private renderer: THREE.WebGLRenderer;
  private fog: THREE.FogExp2;

  private sunLight: THREE.DirectionalLight;
  private fillLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private ambientLight: THREE.AmbientLight;

  private sky: Sky;
  private nightDome: THREE.Mesh;
  private nightUniforms: {
    uTopColor: { value: THREE.Color };
    uHorizonColor: { value: THREE.Color };
    uMoonDir: { value: THREE.Vector3 };
  };
  private starPoints: THREE.Points;
  private starMat: THREE.PointsMaterial;

  private pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private envScene: THREE.Scene;
  private envSky: Sky;
  private envNightSphere: THREE.Mesh;

  private shadowTarget = new THREE.Object3D();
  private tmpCamDir = new THREE.Vector3();

  constructor(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
    this.scene = scene;
    this.renderer = renderer;

    this.fog = new THREE.FogExp2(this.currentConfig.fogColor, this.currentConfig.fogDensity);
    this.scene.fog = this.fog;

    // 1. Primary Sun / Moon DirectionalLight (2048x2048 tight-frustum PCFSoftShadowMap; 1024 in fast mode)
    this.sunLight = new THREE.DirectionalLight('#FFB86C', 3.4);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    this.sunLight.shadow.camera.near = 15;
    this.sunLight.shadow.camera.far = 1150;
    this.sunLight.shadow.bias = -0.0003;
    this.sunLight.shadow.normalBias = 0.035;
    this.scene.add(this.sunLight);
    this.scene.add(this.shadowTarget);
    this.sunLight.target = this.shadowTarget;

    // Soft cool atmospheric bounce light from opposite sky quadrant
    this.fillLight = new THREE.DirectionalLight('#86B0E6', 0.42);
    this.fillLight.position.set(280, 170, 260);
    this.scene.add(this.fillLight);

    this.hemiLight = new THREE.HemisphereLight('#F6B888', '#524036', 0.72);
    this.scene.add(this.hemiLight);

    this.ambientLight = new THREE.AmbientLight('#755B64', 0.2);
    this.scene.add(this.ambientLight);

    // 2. Official Three.js Physical Sky Shader
    this.sky = new Sky();
    this.sky.scale.setScalar(4500);
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);

    // 3. Dedicated Night Sky Dome (deep indigo zenith + soft horizon city glow + moon disc)
    this.nightUniforms = {
      uTopColor: { value: new THREE.Color('#050B1C') },
      uHorizonColor: { value: new THREE.Color('#1B2F59') },
      uMoonDir: { value: new THREE.Vector3(0.45, 0.56, -0.68).normalize() },
    };
    const nightMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      uniforms: this.nightUniforms,
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uTopColor;
        uniform vec3 uHorizonColor;
        uniform vec3 uMoonDir;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 col = mix(uHorizonColor, uTopColor, pow(h, 0.52));
          // Subtle warm Lanzhou city-horizon glow band
          float cityBand = exp(-abs(d.y) * 14.0) * 0.22;
          col += vec3(0.68, 0.45, 0.28) * cityBand;
          // Crisp moon disc + soft lunar halo
          float mDot = max(dot(d, normalize(uMoonDir)), 0.0);
          col += vec3(0.75, 0.86, 1.0) * (pow(mDot, 36.0) * 0.35 + smoothstep(0.9988, 0.9995, mDot) * 1.8);
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.nightDome = new THREE.Mesh(new THREE.SphereGeometry(2600, 32, 20), nightMat);
    this.nightDome.frustumCulled = false;
    this.nightDome.visible = false;
    this.scene.add(this.nightDome);

    // 4. Starfield Points
    const starCount = 2600;
    const starPos = new Float32Array(starCount * 3);
    const starCol = new Float32Array(starCount * 3);
    const tmpCol = new THREE.Color();
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.06 + Math.random() * 0.94);
      const r = 2300;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const p = Math.random();
      tmpCol.set(p < 0.65 ? '#FFFFFF' : p < 0.85 ? '#C4DDFF' : '#FFE3B4');
      starCol[i * 3] = tmpCol.r;
      starCol[i * 3 + 1] = tmpCol.g;
      starCol[i * 3 + 2] = tmpCol.b;
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(starCol, 3));
    this.starMat = new THREE.PointsMaterial({
      size: 6.2,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0,
      fog: false,
      depthWrite: false,
    });
    this.starPoints = new THREE.Points(starGeo, this.starMat);
    this.starPoints.frustumCulled = false;
    this.scene.add(this.starPoints);

    // 5. Dedicated offscreen PMREM IBL scene (bakes Sky or Night dome into real PBR scene.environment!)
    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();
    this.envScene = new THREE.Scene();
    this.envSky = new Sky();
    this.envSky.scale.setScalar(100);
    this.envScene.add(this.envSky);

    this.envNightSphere = new THREE.Mesh(new THREE.SphereGeometry(80, 24, 16), nightMat.clone());
    this.envNightSphere.visible = false;
    this.envScene.add(this.envNightSphere);

    this.applyPreset('sunset');
  }

  public setQuality(quality: QualityTier, smartDrs: boolean): void {
    this.currentQuality = quality;
    const size = quality === 'fast' ? 1024 : quality==='balanced' && smartDrs ? 1280 : 2048;
    if (this.sunLight.shadow.mapSize.x !== size) {
      this.sunLight.shadow.mapSize.set(size, size);
      this.sunLight.shadow.map?.dispose();
      this.sunLight.shadow.map = null;
    }
  }

  private bakeEnvironmentIBL(isNight: boolean, envIntensity: number): void {
    this.envSky.visible = !isNight;
    this.envNightSphere.visible = isNight;

    // Bake Preetham Sky with calibrated ACES exposure so PMREM IBL stays rich golden/blue instead of overblown white!
    const prevToneMapping = this.renderer.toneMapping;
    const prevExposure = this.renderer.toneMappingExposure;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = isNight ? 1.0 : 0.42;
    const nextRT = this.pmremGenerator.fromScene(this.envScene, 0.035);
    this.renderer.toneMapping = prevToneMapping;
    this.renderer.toneMappingExposure = prevExposure;

    this.envRenderTarget?.dispose();
    this.envRenderTarget = nextRT;
    this.scene.environment = nextRT.texture;
    this.scene.environmentIntensity = envIntensity;
  }

  public applyPreset(presetId: AtmospherePresetId): AtmosphereConfig {
    const cfg = ATMOSPHERE_PRESETS[presetId] || ATMOSPHERE_PRESETS.sunset;
    if (this.envRenderTarget && cfg.id===this.currentPresetId) return cfg;
    const skyP = SKY_PARAMS[cfg.id];
    this.currentPresetId = cfg.id;
    this.currentConfig = cfg;

    // Compute physical solar / lunar direction vector
    if (cfg.isNight) {
      this.sunDirection.set(0.45, 0.56, -0.68).normalize();
      this.sky.visible = false;
      this.nightDome.visible = true;
    } else {
      const phi = THREE.MathUtils.degToRad(90 - skyP.elevationDeg);
      const theta = THREE.MathUtils.degToRad(skyP.azimuthDeg);
      // Azimuth 0 = -Z (North), +90 = +X (East), -90 = -X (West)
      this.sunDirection.set(
        Math.sin(phi) * Math.sin(theta),
        Math.cos(phi),
        -Math.sin(phi) * Math.cos(theta)
      ).normalize();

      const updateSkyUniforms = (s: Sky) => {
        const u = s.material.uniforms;
        u['turbidity'].value = skyP.turbidity;
        u['rayleigh'].value = skyP.rayleigh;
        u['mieCoefficient'].value = skyP.mieCoefficient;
        u['mieDirectionalG'].value = skyP.mieDirectionalG;
        u['sunPosition'].value.copy(this.sunDirection);
      };
      updateSkyUniforms(this.sky);
      updateSkyUniforms(this.envSky);

      this.sky.visible = true;
      this.nightDome.visible = false;
    }

    // Bake live physical sky into scene.environment IBL!
    this.bakeEnvironmentIBL(cfg.isNight, skyP.envIntensity);

    // Sync directional sun/moon light, fill, hemisphere, fog & exposure
    this.sunLight.color.set(cfg.sunColor);
    this.sunLight.intensity = cfg.sunIntensity;

    this.fillLight.color.set(cfg.isNight ? '#344E82' : '#96BCEB');
    this.fillLight.intensity = cfg.isNight ? 0.3 : 0.4;

    this.hemiLight.color.set(cfg.hemiSky);
    this.hemiLight.groundColor.set(cfg.hemiGround);
    this.hemiLight.intensity = cfg.hemiIntensity * 0.78; // IBL now contributes real sky fill!

    this.ambientLight.color.set(cfg.ambientColor);
    this.ambientLight.intensity = cfg.ambientIntensity * 0.65;

    this.fog.color.set(cfg.fogColor);
    this.fog.density = cfg.fogDensity;

    this.renderer.toneMappingExposure = cfg.exposure;
    this.starMat.opacity = cfg.starOpacity;
    this.starPoints.visible = cfg.starOpacity > 0.01;

    return cfg;
  }

  /**
   * Dynamically tightens the 4096x4096 shadow frustum around the player/focus point
   * for crisp contact shadows on ground, expanding smoothly in high aerial drone view.
   */
  public update(camera: THREE.PerspectiveCamera, focusPoint?: THREE.Vector3): void {
    this.sky.position.copy(camera.position);
    this.nightDome.position.copy(camera.position);
    this.starPoints.position.copy(camera.position);

    const camY = camera.position.y;
    const isHighAerial = camY > 85;
    const isMidAerial = camY > 22 && camY <= 85;
    const groundRadius = this.sunLight.shadow.mapSize.x<=1280 ? 36 : this.currentQuality === 'ultra' ? 44 : 42;
    const halfSize = isHighAerial ? 540 : isMidAerial ? 180 : groundRadius;

    let fx: number;
    let fz: number;
    if (isHighAerial) {
      fx = 45;
      fz = 5;
    } else if (focusPoint) {
      camera.getWorldDirection(this.tmpCamDir);
      const fwdPush = isMidAerial ? 55 : 14;
      fx = focusPoint.x + this.tmpCamDir.x * fwdPush;
      fz = focusPoint.z + this.tmpCamDir.z * fwdPush;
    } else {
      camera.getWorldDirection(this.tmpCamDir);
      fx = camera.position.x + this.tmpCamDir.x * 20;
      fz = camera.position.z + this.tmpCamDir.z * 20;
    }

    // Snap shadow target to texel grid to prevent shimmering shadow edges while walking
    const texelWorld = (halfSize * 2) / this.sunLight.shadow.mapSize.x;
    fx = Math.round(fx / texelWorld) * texelWorld;
    fz = Math.round(fz / texelWorld) * texelWorld;

    this.shadowTarget.position.set(fx, 0, fz);
    this.shadowTarget.updateMatrixWorld();

    const sunDist = 560;
    const elevY = Math.max(0.16, this.sunDirection.y);
    this.sunLight.position.set(
      fx + this.sunDirection.x * sunDist,
      elevY * sunDist,
      fz + this.sunDirection.z * sunDist
    );

    const sc = this.sunLight.shadow.camera;
    if (Math.abs(sc.right - halfSize) > 0.5) {
      sc.left = -halfSize;
      sc.right = halfSize;
      sc.top = halfSize;
      sc.bottom = -halfSize;
      sc.updateProjectionMatrix();
    }
  }

  public dispose(): void {
    this.envRenderTarget?.dispose();
    this.pmremGenerator.dispose();
  }
}
