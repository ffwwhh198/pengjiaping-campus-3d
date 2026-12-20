import * as THREE from 'three';
import {
  createArchitecturalFacadePbrSet,
  createAsphaltPbrSet,
  createBarkPbrSet,
  createFoliageClusterTexture,
  createGranitePlazaPbrSet,
  createSeamlessWaterNormalTexture,
  createStonePbrSet,
  createWoodDeckPbrSet,
  heightCanvasToNormalCanvas,
  type PbrTextureSet,
} from '../utils/pbrTextureFactory';

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class TextureFactory {
  public readonly emissiveWindowMaterials: { mat: THREE.MeshStandardMaterial; baseScale: number }[] = [];
  public readonly glassMaterials: THREE.MeshPhysicalMaterial[] = [];

  private cache = new Map<string, THREE.Texture>();
  private pbrCache = new Map<string, PbrTextureSet>();
  private maxAnisotropy: number;

  constructor(renderer?: THREE.WebGLRenderer) {
    this.maxAnisotropy = renderer ? Math.min(12, renderer.capabilities.getMaxAnisotropy()) : 8;
  }

  /**
   * Generates a 1024x1024 tri-channel (map + normalMap + roughnessMap + emissiveMap) architectural facade material.
   */
  public createFacadeMaterial(opts: {
    key: string;
    wallColor: string;
    wallAccent?: string;
    trimColor: string;
    glassTop: string;
    glassBottom: string;
    cols: number;
    rows: number;
    litChance: number;
    emissiveScale?: number;
    ribbonStyle?: boolean;
    seed?: number;
    brickPattern?: boolean;
    repeatX?: number;
    repeatY?: number;
  }): THREE.MeshStandardMaterial {
    const pbr = createArchitecturalFacadePbrSet({
      wallHex: opts.wallColor,
      trimHex: opts.trimColor,
      glassTop: opts.glassTop,
      glassBottom: opts.glassBottom,
      cols: opts.cols,
      rows: opts.rows,
      litChance: opts.litChance,
      brickStyle: opts.brickPattern !== false,
      ribbonStyle: opts.ribbonStyle,
      seed: opts.seed,
      anisotropy: this.maxAnisotropy,
    });

    const rx = opts.repeatX ?? 1;
    const ry = opts.repeatY ?? 1;
    pbr.map.repeat.set(rx, ry);
    pbr.normalMap.repeat.set(rx, ry);
    pbr.roughnessMap.repeat.set(rx, ry);
    pbr.emissiveMap?.repeat.set(rx, ry);

    const mat = new THREE.MeshStandardMaterial({
      map: pbr.map,
      normalMap: pbr.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: pbr.roughnessMap,
      roughness: 1.0,
      metalness: 0.14,
      envMapIntensity: 1.15,
      emissive: new THREE.Color('#FFD28A'),
      emissiveMap: pbr.emissiveMap,
      emissiveIntensity: 0.35,
    });

    this.emissiveWindowMaterials.push({ mat, baseScale: opts.emissiveScale ?? 1.0 });
    return mat;
  }

  /**
   * Creates a photorealistic MeshPhysicalMaterial architectural curtain-wall glass
   * with high reflectivity, clearcoat, IBL sky reflections, interior depth & night emissive reading light.
   */
  public createPhysicalGlassCurtainMaterial(opts: {
    key: string;
    tintHex?: string;
    cols?: number;
    rows?: number;
    litChance?: number;
    emissiveScale?: number;
    seed?: number;
    repeatX?: number;
    repeatY?: number;
  }): THREE.MeshPhysicalMaterial {
    // Keep 1024px crispness for hero Wendingtang curtain walls; 512px with mipmaps for secondary glass!
    const isHeroGlass = opts.key.includes('wendingtang');
    const size = isHeroGlass ? 1024 : 512;
    const cols = opts.cols ?? 6;
    const rows = opts.rows ?? 6;
    const rng = mulberry32(opts.seed ?? 2026);

    const diffC = document.createElement('canvas');
    diffC.width = size;
    diffC.height = size;
    const ctx = diffC.getContext('2d')!;

    const hC = document.createElement('canvas');
    hC.width = size;
    hC.height = size;
    const hCtx = hC.getContext('2d')!;

    const rC = document.createElement('canvas');
    rC.width = size;
    rC.height = size;
    const rCtx = rC.getContext('2d')!;

    const emC = document.createElement('canvas');
    emC.width = size;
    emC.height = size;
    const eCtx = emC.getContext('2d')!;

    // Deep slate-teal interior backing behind reflective glass panes
    ctx.fillStyle = opts.tintHex ?? '#1C3040';
    ctx.fillRect(0, 0, size, size);
    hCtx.fillStyle = '#555555';
    hCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#141414'; // ultra-glossy mirror glass (~0.08 roughness)
    rCtx.fillRect(0, 0, size, size);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, size, size);

    const cw = size / cols;
    const ch = size / rows;

    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x0 = c * cw;
        const y0 = r * ch;

        // Subtle interior room ceiling & desk/curtain depth shading
        const g = ctx.createLinearGradient(x0, y0, x0, y0 + ch);
        g.addColorStop(0, '#2B4A60');
        g.addColorStop(0.28, '#1A3142');
        g.addColorStop(1, '#0F1F2C');
        ctx.fillStyle = g;
        ctx.fillRect(x0 + 6, y0 + 6, cw - 12, ch - 12);

        // Interior Venetian shade variation
        if (rng() > 0.45) {
          const drop = ch * (0.18 + rng() * 0.25);
          ctx.fillStyle = 'rgba(205, 215, 224, 0.14)';
          ctx.fillRect(x0 + 8, y0 + 8, cw - 16, drop);
        }

        // Raised aluminum curtain-wall mullions
        ctx.fillStyle = '#2A333C';
        ctx.fillRect(x0, y0, cw, 11);
        ctx.fillRect(x0, y0, 9, ch);
        hCtx.fillStyle = '#DFDFDF';
        hCtx.fillRect(x0, y0, cw, 11);
        hCtx.fillRect(x0, y0, 9, ch);
        rCtx.fillStyle = '#6A6A6A';
        rCtx.fillRect(x0, y0, cw, 11);
        rCtx.fillRect(x0, y0, 9, ch);

        // Warm reading hall illumination in emissive map
        if (rng() < (opts.litChance ?? 0.8)) {
          // Interior warm reading-room lighting (rich amber gradient + subtle ceiling bar, zero glare blowout!)
          const warm = rng() < 0.65 ? '#E5A852' : '#D99442';
          const deep = rng() < 0.65 ? '#B86E28' : '#9E5820';
          const eg = eCtx.createLinearGradient(x0, y0 + 14, x0, y0 + ch - 10);
          eg.addColorStop(0, warm);
          eg.addColorStop(0.75, deep);
          eg.addColorStop(1, '#4C2A10');
          eCtx.fillStyle = eg;
          eCtx.fillRect(x0 + 14, y0 + 14, cw - 24, ch - 24);

          eCtx.fillStyle = '#FFE6A8';
          eCtx.fillRect(x0 + 22, y0 + 18, cw - 40, 5);
        }
      }
    }

    const normalC = heightCanvasToNormalCanvas(hC, 2.2);
    const rx = opts.repeatX ?? 1;
    const ry = opts.repeatY ?? 1;

    const makeT = (c: HTMLCanvasElement, isColor: boolean) => {
      const t = new THREE.CanvasTexture(c);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      t.anisotropy = this.maxAnisotropy;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      if (isColor) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };

    const mat = new THREE.MeshPhysicalMaterial({
      map: makeT(diffC, true),
      normalMap: makeT(normalC, false),
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: makeT(rC, false),
      roughness: 0.72,
      metalness: 0.18,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.05,
      envMapIntensity: 1.85,
      emissive: new THREE.Color('#FFD28A'),
      emissiveMap: makeT(emC, true),
      emissiveIntensity: 0.35,
    });

    this.emissiveWindowMaterials.push({ mat, baseScale: opts.emissiveScale ?? 1.25 });
    this.glassMaterials.push(mat);
    return mat;
  }

  public getStonePbrMaterial(opts: {
    key: string;
    baseHex: string;
    mortarHex?: string;
    cols?: number;
    rows?: number;
    repeatX?: number;
    repeatY?: number;
    normalStrength?: number;
    weathering?: number;
    roughness?: number;
    seed?: number;
  }): THREE.MeshStandardMaterial {
    let set = this.pbrCache.get(opts.key);
    if (!set) {
      const isHeroStone = opts.key.includes('wendingtang') || opts.key.includes('gate_sandstone');
      set = createStonePbrSet({
        baseHex: opts.baseHex,
        mortarHex: opts.mortarHex,
        cols: opts.cols,
        rows: opts.rows,
        repeatX: opts.repeatX,
        repeatY: opts.repeatY,
        normalStrength: opts.normalStrength,
        weathering: opts.weathering,
        seed: opts.seed,
        anisotropy: this.maxAnisotropy,
        size: isHeroStone ? 1024 : 512,
      });
      this.pbrCache.set(opts.key, set);
    }

    return new THREE.MeshStandardMaterial({
      map: set.map,
      normalMap: set.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: set.roughnessMap,
      roughness: opts.roughness ?? 1.0,
      metalness: 0.04,
      envMapIntensity: 0.9,
    });
  }

  public getAsphaltPbrSet(): PbrTextureSet {
    let set = this.pbrCache.get('asphalt_pbr');
    if (!set) {
      set = createAsphaltPbrSet(this.maxAnisotropy);
      this.pbrCache.set('asphalt_pbr', set);
    }
    return set;
  }

  public getGranitePlazaPbrSet(repeatX = 16, repeatY = 16): PbrTextureSet {
    // Share 2 canonical repeat buckets ('narrow_path' vs 'plaza') to prevent 5x duplicate GPU PBR texture allocations!
    const isNarrow = repeatX <= 4;
    const rx = isNarrow ? 2 : 16;
    const ry = isNarrow ? 10 : 12;
    const key = isNarrow ? 'granite_path_pbr' : 'granite_plaza_pbr';
    let set = this.pbrCache.get(key);
    if (!set) {
      set = createGranitePlazaPbrSet(rx, ry, this.maxAnisotropy);
      this.pbrCache.set(key, set);
    }
    return set;
  }

  public getWoodDeckPbrSet(): PbrTextureSet {
    let set = this.pbrCache.get('wood_deck_pbr');
    if (!set) {
      set = createWoodDeckPbrSet(this.maxAnisotropy);
      this.pbrCache.set('wood_deck_pbr', set);
    }
    return set;
  }

  public getBarkPbrSet(): PbrTextureSet {
    let set = this.pbrCache.get('bark_pbr');
    if (!set) {
      set = createBarkPbrSet(this.maxAnisotropy);
      this.pbrCache.set('bark_pbr', set);
    }
    return set;
  }

  public getSeamlessWaterNormals(): THREE.DataTexture {
    const key = 'seamless_water_normals';
    if (!this.cache.has(key)) {
      this.cache.set(key, createSeamlessWaterNormalTexture(512));
    }
    return this.cache.get(key) as THREE.DataTexture;
  }

  public getFoliageClusterTexture(kind: 'ginkgo' | 'willow' | 'pine' | 'redWillow'): THREE.CanvasTexture {
    const key = `foliage_${kind}`;
    if (!this.cache.has(key)) {
      this.cache.set(key, createFoliageClusterTexture(kind, this.maxAnisotropy));
    }
    return this.cache.get(key) as THREE.CanvasTexture;
  }

  public getBronzeReliefPbrSet(): PbrTextureSet {
    const key = 'bronze_relief_pbr';
    if (this.pbrCache.has(key)) return this.pbrCache.get(key)!;

    const w = 512;
    const h = 1024;
    const rng = mulberry32(1919);

    const diffC = document.createElement('canvas');
    diffC.width = w;
    diffC.height = h;
    const ctx = diffC.getContext('2d')!;

    const hC = document.createElement('canvas');
    hC.width = w;
    hC.height = h;
    const hCtx = hC.getContext('2d')!;

    const rC = document.createElement('canvas');
    rC.width = w;
    rC.height = h;
    const rCtx = rC.getContext('2d')!;

    const grad = ctx.createLinearGradient(0, 0, w, 0);
    grad.addColorStop(0, '#543018');
    grad.addColorStop(0.28, '#9A6238');
    grad.addColorStop(0.5, '#C48852');
    grad.addColorStop(0.75, '#8A5330');
    grad.addColorStop(1, '#492713');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, w, h);
    rCtx.fillStyle = '#7A7A7A';
    rCtx.fillRect(0, 0, w, h);

    for (let y = 0; y < h; y += 64) {
      ctx.fillStyle = 'rgba(28, 14, 6, 0.5)';
      ctx.fillRect(16, y, w - 32, 6);
      hCtx.fillStyle = '#282828';
      hCtx.fillRect(16, y, w - 32, 6);

      for (let i = 0; i < 8; i++) {
        const rx = 28 + rng() * (w - 110);
        const ry = y + 10 + rng() * 28;
        const rw = 26 + rng() * 54;
        const rh = 12 + rng() * 26;
        const raised = rng() > 0.45;
        ctx.fillStyle = raised ? 'rgba(235, 185, 122, 0.28)' : 'rgba(34, 16, 6, 0.36)';
        ctx.fillRect(rx, ry, rw, rh);
        hCtx.fillStyle = raised ? '#D8D8D8' : '#404040';
        hCtx.fillRect(rx, ry, rw, rh);
        rCtx.fillStyle = raised ? '#555555' : '#A8A8A8';
        rCtx.fillRect(rx, ry, rw, rh);
      }
    }

    const normalC = heightCanvasToNormalCanvas(hC, 3.2);
    const makeT = (c: HTMLCanvasElement, isColor: boolean) => {
      const t = new THREE.CanvasTexture(c);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(1, 2);
      t.anisotropy = this.maxAnisotropy;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      if (isColor) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };

    const set: PbrTextureSet = {
      map: makeT(diffC, true),
      normalMap: makeT(normalC, false),
      roughnessMap: makeT(rC, false),
    };
    this.pbrCache.set(key, set);
    return set;
  }

  public getGrassPbrSet(): PbrTextureSet {
    const key = 'campus_grass_pbr';
    if (this.pbrCache.has(key)) return this.pbrCache.get(key)!;

    const size = 512;
    const rng = mulberry32(2025);

    const diffC = document.createElement('canvas');
    diffC.width = size;
    diffC.height = size;
    const ctx = diffC.getContext('2d')!;

    const hC = document.createElement('canvas');
    hC.width = size;
    hC.height = size;
    const hCtx = hC.getContext('2d')!;

    const rC = document.createElement('canvas');
    rC.width = size;
    rC.height = size;
    const rCtx = rC.getContext('2d')!;

    // Authentic Northwest Lanzhou autumn meadow tones (muted olive-sage + dry loess patches)
    ctx.fillStyle = '#4B613E';
    ctx.fillRect(0, 0, size, size);
    hCtx.fillStyle = '#808080';
    hCtx.fillRect(0, 0, size, size);
    rCtx.fillStyle = '#E6E6E6';
    rCtx.fillRect(0, 0, size, size);

    for (let i = 0; i < 3800; i++) {
      const x = rng() * size;
      const y = rng() * size;
      const rad = 2 + rng() * 11;
      const p = rng();
      ctx.fillStyle =
        p < 0.36
          ? 'rgba(92, 114, 62, 0.22)'
          : p < 0.72
            ? 'rgba(56, 78, 46, 0.24)'
            : 'rgba(136, 120, 68, 0.18)';
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fill();

      const hv = Math.round(90 + rng() * 80);
      hCtx.fillStyle = `rgba(${hv},${hv},${hv},0.35)`;
      hCtx.fillRect(x, y, 3, 3);
    }

    const normalC = heightCanvasToNormalCanvas(hC, 1.4);
    const makeT = (c: HTMLCanvasElement, isColor: boolean) => {
      const t = new THREE.CanvasTexture(c);
      t.wrapS = THREE.RepeatWrapping;
      t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(36, 36);
      t.anisotropy = this.maxAnisotropy;
      t.generateMipmaps = true;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      if (isColor) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };

    const set: PbrTextureSet = {
      map: makeT(diffC, true),
      normalMap: makeT(normalC, false),
      roughnessMap: makeT(rC, false),
    };
    this.pbrCache.set(key, set);
    return set;
  }

  public getGrassTexture(): THREE.CanvasTexture {
    return this.getGrassPbrSet().map;
  }

  public getPlazaTileTexture(repeatX = 16, repeatY = 16): THREE.CanvasTexture {
    return this.getGranitePlazaPbrSet(repeatX, repeatY).map;
  }

  public getAshlarStoneTexture(baseHex = '#E4DFD5', repeatX = 4, repeatY = 2): THREE.CanvasTexture {
    const key = `ashlar_tex_${baseHex}_${repeatX}_${repeatY}`;
    let set = this.pbrCache.get(key);
    if (!set) {
      set = createStonePbrSet({
        baseHex,
        repeatX,
        repeatY,
        anisotropy: this.maxAnisotropy,
      });
      this.pbrCache.set(key, set);
    }
    return set.map;
  }

  public getSoccerPitchTexture(): THREE.CanvasTexture {
    const key = 'soccer_pitch';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;

    const w = 512;
    const h = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    const stripes = 16;
    const sh = h / stripes;
    for (let i = 0; i < stripes; i++) {
      ctx.fillStyle = i % 2 === 0 ? '#447A36' : '#4E873E';
      ctx.fillRect(0, i * sh, w, sh);
    }

    ctx.strokeStyle = 'rgba(250, 252, 255, 0.92)';
    ctx.lineWidth = 5;
    const padX = 28;
    const padY = 32;
    const fw = w - padX * 2;
    const fh = h - padY * 2;
    ctx.strokeRect(padX, padY, fw, fh);

    ctx.beginPath();
    ctx.moveTo(padX, h / 2);
    ctx.lineTo(w - padX, h / 2);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 68, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 5, 0, Math.PI * 2);
    ctx.fill();

    const penW = 240;
    const penH = 120;
    const goalW = 110;
    const goalH = 44;
    ctx.strokeRect((w - penW) / 2, padY, penW, penH);
    ctx.strokeRect((w - goalW) / 2, padY, goalW, goalH);
    ctx.strokeRect((w - penW) / 2, h - padY - penH, penW, penH);
    ctx.strokeRect((w - goalW) / 2, h - padY - goalH, goalW, goalH);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.needsUpdate = true;
    this.cache.set(key, tex);
    return tex;
  }

  public getTrackTexture(): THREE.CanvasTexture {
    const key = 'running_track';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;

    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const ctx = canvas.getContext('2d')!;
    const rng = mulberry32(400);

    ctx.fillStyle = '#AE4834';
    ctx.fillRect(0, 0, 512, 512);

    for (let i = 0; i < 5000; i++) {
      ctx.fillStyle = rng() > 0.5 ? 'rgba(220,120,90,0.14)' : 'rgba(90,30,20,0.16)';
      ctx.fillRect(rng() * 512, rng() * 512, 3, 3);
    }

    ctx.fillStyle = 'rgba(255, 255, 255, 0.86)';
    const lanes = 8;
    for (let i = 0; i <= lanes; i++) {
      const x = (i / lanes) * 512;
      ctx.fillRect(x - 1.5, 0, 3, 512);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.needsUpdate = true;
    this.cache.set(key, tex);
    return tex;
  }

  public createSignTexture(opts: {
    title: string;
    subtitle?: string;
    bgColor?: string;
    textColor?: string;
    subColor?: string;
    borderColor?: string;
    width?: number;
    height?: number;
    transparentBg?: boolean;
  }): THREE.CanvasTexture {
    const w = opts.width ?? 1024;
    const h = opts.height ?? 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    if (!opts.transparentBg) {
      ctx.fillStyle = opts.bgColor ?? '#1E293B';
      ctx.fillRect(0, 0, w, h);
    }

    if (opts.borderColor) {
      ctx.strokeStyle = opts.borderColor;
      ctx.lineWidth = Math.max(4, h * 0.035);
      ctx.strokeRect(8, 8, w - 16, h - 16);
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    ctx.shadowColor = 'rgba(20, 12, 4, 0.72)';
    ctx.shadowBlur = 5;
    ctx.shadowOffsetX = 2;
    ctx.shadowOffsetY = 3;

    const titleSize = opts.subtitle ? Math.round(h * 0.44) : Math.round(h * 0.52);
    ctx.font = `700 ${titleSize}px "Noto Serif SC", "PingFang SC", "Microsoft YaHei", serif`;
    ctx.fillStyle = opts.textColor ?? '#F6D379';
    ctx.fillText(opts.title, w / 2, opts.subtitle ? h * 0.39 : h * 0.52);

    if (opts.subtitle) {
      ctx.shadowBlur = 4;
      const subSize = Math.round(h * 0.17);
      ctx.font = `600 ${subSize}px "Inter", "Segoe UI", Arial, sans-serif`;
      ctx.fillStyle = opts.subColor ?? '#E8C56C';
      ctx.fillText(opts.subtitle, w / 2, h * 0.77);
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.needsUpdate = true;
    return tex;
  }

  public getEmblemTexture(): THREE.CanvasTexture {
    const key = 'lut_emblem';
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;

    const s = 512;
    const canvas = document.createElement('canvas');
    canvas.width = s;
    canvas.height = s;
    const ctx = canvas.getContext('2d')!;

    ctx.clearRect(0, 0, s, s);
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, 236, 0, Math.PI * 2);
    ctx.fillStyle = '#184A8C';
    ctx.fill();
    ctx.lineWidth = 20;
    ctx.strokeStyle = '#E5BE67';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(s / 2, s / 2, 172, 0, Math.PI * 2);
    ctx.lineWidth = 8;
    ctx.strokeStyle = '#F2D68A';
    ctx.stroke();

    ctx.fillStyle = '#F2D68A';
    ctx.fillRect(s / 2 - 44, s / 2 - 72, 32, 144);
    ctx.fillRect(s / 2 + 8, s / 2 - 96, 40, 168);
    ctx.fillRect(s / 2 - 76, s / 2 + 48, 152, 24);

    ctx.font = '700 44px "Microsoft YaHei", sans-serif';
    ctx.fillStyle = '#F8E3A6';
    ctx.textAlign = 'center';
    ctx.fillText('1919', s / 2, s / 2 + 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.needsUpdate = true;
    this.cache.set(key, tex);
    return tex;
  }

  public getGlowSpriteTexture(innerColor = '#FFF2C8', midColor = '#FF9F38'): THREE.CanvasTexture {
    const key = `glow_${innerColor}_${midColor}`;
    if (this.cache.has(key)) return this.cache.get(key) as THREE.CanvasTexture;

    const s = 128;
    const canvas = document.createElement('canvas');
    canvas.width = s;
    canvas.height = s;
    const ctx = canvas.getContext('2d')!;

    const grad = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
    grad.addColorStop(0, innerColor);
    grad.addColorStop(0.28, midColor);
    grad.addColorStop(0.65, 'rgba(255, 160, 60, 0.14)');
    grad.addColorStop(1, 'rgba(255, 140, 40, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, s, s);

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.needsUpdate = true;
    this.cache.set(key, tex);
    return tex;
  }

  public updateWindowEmissive(multiplier: number, isNight = false): void {
    for (const item of this.emissiveWindowMaterials) {
      item.mat.emissiveIntensity = multiplier * item.baseScale;
    }
    for (const gm of this.glassMaterials) {
      gm.envMapIntensity = isNight ? 1.15 : 1.95;
    }
  }

  public dispose(): void {
    for (const tex of this.cache.values()) {
      tex.dispose();
    }
    this.cache.clear();
    for (const set of this.pbrCache.values()) {
      set.map.dispose();
      set.normalMap.dispose();
      set.roughnessMap.dispose();
      set.emissiveMap?.dispose();
    }
    this.pbrCache.clear();
  }
}
