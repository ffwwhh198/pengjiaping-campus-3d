import * as THREE from 'three';

export interface FaceTuning {
  x: number;
  y: number;
  zoom: number;
  warmth: number;
}

export const CENTERED: FaceTuning = { x: 0, y: 0, zoom: 1, warmth: 0 };
export interface FaceSource {
  image: ImageBitmap;
  tile?: number;
}

const SIZE = 512;

function canvas() {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  return c.getContext('2d', { willReadFrequently: true })!;
}

function cheeks(ctx: CanvasRenderingContext2D) {
  const pixel = ctx.getImageData(0, 0, SIZE, SIZE).data;
  let r = 0, g = 0, b = 0, n = 0;
  for (let y = 256; y < 322; y += 2) {
    for (let x = 95; x < 151; x += 2) {
      for (let side = 0; side < 2; side++) {
        const i = (y * SIZE + (side ? SIZE - x : x)) * 4;
        if (pixel[i + 3] < 245 || pixel[i] < 42 || pixel[i + 2] > pixel[i] * 1.25) continue;
        r += pixel[i];
        g += pixel[i + 1];
        b += pixel[i + 2];
        n++;
      }
    }
  }
  return n ? `rgb(${Math.round(r / n)},${Math.round(g / n)},${Math.round(b / n)})` : '#d6a182';
}

function ellipse(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(w, h);
  const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  fade.addColorStop(0, color);
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = fade;
  ctx.fillRect(-1, -1, 2, 2);
  ctx.restore();
}

/** Canonical eye line at 40%, interpupillary distance 30%, mouth at 74%. */
export function composeFace(source: FaceSource, tuning: FaceTuning) {
  const ctx = canvas();
  const { image, tile } = source;
  const w = image.width / (tile === undefined ? 1 : 3);
  const h = image.height / (tile === undefined ? 1 : 2);
  const scale = SIZE / Math.min(w, h) * tuning.zoom;
  ctx.drawImage(image, ((tile ?? 0) % 3) * w, Math.floor((tile ?? 0) / 3) * h, w, h,
    (0.5 + tuning.x) * SIZE - w * scale / 2, (0.5 + tuning.y) * SIZE - h * scale / 2, w * scale, h * scale);
  ctx.globalCompositeOperation = 'source-atop';
  ctx.globalAlpha = Math.abs(tuning.warmth) * 0.23;
  ctx.fillStyle = tuning.warmth < 0 ? '#95beee' : '#ffab67';
  ctx.fillRect(0, 0, SIZE, SIZE);
  ctx.globalAlpha = 1;
  const skin = cheeks(ctx);

  // The back, neck, ears and fingers all sample the same opaque outer texel.
  ctx.save();
  ctx.globalCompositeOperation = 'destination-in';
  ctx.translate(256, 260);
  ctx.scale(191, 233);
  const mask = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  mask.addColorStop(0, '#fff');
  mask.addColorStop(0.60, '#fff');
  mask.addColorStop(0.79, 'rgba(255,255,255,0.74)');
  mask.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(-2, -2, 4, 4);
  ctx.restore();
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = skin;
  ctx.fillRect(0, 0, SIZE, SIZE);

  const rough = canvas();
  rough.fillStyle = '#fff';
  rough.fillRect(0, 0, SIZE, SIZE);
  ellipse(rough, 179, 201, 55, 20, '#747474');
  ellipse(rough, 333, 201, 55, 20, '#747474');
  ellipse(rough, 256, 377, 77, 28, '#969696');
  ellipse(rough, 256, 299, 27, 24, '#bbbbbb');

  const map = new THREE.CanvasTexture(ctx.canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const roughnessMap = new THREE.CanvasTexture(rough.canvas);
  return { map, roughnessMap, skin, dispose() { map.dispose(); roughnessMap.dispose(); } };
}

export type FaceMaps = ReturnType<typeof composeFace>;

/** Expressions deform only the eye and lip UVs, with no texture uploads during animation. */
export class FaceSkin {
  readonly material: THREE.MeshPhysicalMaterial;
  readonly blink = { value: 0 };
  readonly speech = { value: 0 };

  constructor(color: string) {
    this.material = new THREE.MeshPhysicalMaterial({
      color, roughness: 0.52, sheen: 0.18, sheenColor: '#ffad83', sheenRoughness: 0.83, specularIntensity: 0.36
    });
    this.material.onBeforeCompile = shader => {
      shader.uniforms.uBlink = this.blink;
      shader.uniforms.uSpeech = this.speech;
      shader.fragmentShader = 'uniform float uBlink; uniform float uSpeech;\n' + shader.fragmentShader.replace(
        '#include <map_fragment>', `
        #ifdef USE_MAP
          vec2 f = vMapUv;
          vec2 e = vec2(abs(f.x-.5)-.15, f.y-.61);
          float lid = uBlink * (1.0 - smoothstep(.058,.112,abs(e.x)));
          float mask = 1.0 - smoothstep(.024,.071,abs(e.y));
          f.y += lid * mask * (e.y < -.009 ? -.056 : .055);
          float lips = 1.0 - smoothstep(.0,1.,length((f-vec2(.5,.265))*vec2(6.,9.)));
          f.y += uSpeech * lips * .016;
          diffuseColor *= texture2D(map, f);
          diffuseColor.rgb *= 1.0 - lid * .31 * (1.0-smoothstep(.001,.006,abs(e.y+.009)));
        #endif`);
    };
  }

  set(maps: FaceMaps) {
    const first = !this.material.map;
    this.material.color.set(0xffffff);
    this.material.map = maps.map;
    this.material.roughnessMap = maps.roughnessMap;
    if (first) this.material.needsUpdate = true;
  }
}
