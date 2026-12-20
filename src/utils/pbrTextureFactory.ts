import * as THREE from 'three';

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

export interface PbrTextureSet {
  map: THREE.CanvasTexture;
  normalMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
  emissiveMap?: THREE.CanvasTexture;
}

function finalizeTexture(
  canvas: HTMLCanvasElement,
  repeatX: number,
  repeatY: number,
  isColor: boolean,
  anisotropy: number
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.anisotropy = anisotropy;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  if (isColor) {
    tex.colorSpace = THREE.SRGBColorSpace;
  }
  tex.needsUpdate = true;
  return tex;
}

/**
 * Converts a grayscale heightmap canvas into a seamless toroidal tangent-space
 * RGB normal map via 3x3 Sobel filtering (downsampled to <=512px for instant startup with crisp mipmapped normals).
 */
export function heightCanvasToNormalCanvas(
  heightCanvas: HTMLCanvasElement,
  strength = 2.4
): HTMLCanvasElement {
  const maxDim = 512;
  let w = heightCanvas.width;
  let h = heightCanvas.height;
  let sampleCanvas = heightCanvas;
  if (w > maxDim || h > maxDim) {
    w = Math.min(w, maxDim);
    h = Math.min(h, maxDim);
    const down = document.createElement('canvas');
    down.width = w;
    down.height = h;
    const dCtx = down.getContext('2d')!;
    dCtx.drawImage(heightCanvas, 0, 0, w, h);
    sampleCanvas = down;
  }

  const hCtx = sampleCanvas.getContext('2d')!;
  const src = hCtx.getImageData(0, 0, w, h).data;

  const outCanvas = document.createElement('canvas');
  outCanvas.width = w;
  outCanvas.height = h;
  const outCtx = outCanvas.getContext('2d')!;
  const outImg = outCtx.createImageData(w, h);
  const dst = outImg.data;

  const sample = (x: number, y: number): number => {
    const wx = ((x % w) + w) % w;
    const wy = ((y % h) + h) % h;
    return src[(wy * w + wx) * 4] / 255;
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const tl = sample(x - 1, y - 1);
      const t = sample(x, y - 1);
      const tr = sample(x + 1, y - 1);
      const l = sample(x - 1, y);
      const r = sample(x + 1, y);
      const bl = sample(x - 1, y + 1);
      const b = sample(x, y + 1);
      const br = sample(x + 1, y + 1);

      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength;
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength;
      const dz = 1.0;
      const invLen = 1 / Math.hypot(dx, dy, dz);

      const idx = (y * w + x) * 4;
      dst[idx] = Math.round((-dx * invLen * 0.5 + 0.5) * 255);
      dst[idx + 1] = Math.round((dy * invLen * 0.5 + 0.5) * 255);
      dst[idx + 2] = Math.round((dz * invLen * 0.5 + 0.5) * 255);
      dst[idx + 3] = 255;
    }
  }

  outCtx.putImageData(outImg, 0, 0);
  return outCanvas;
}

/**
 * 1024x1024 Architectural Ashlar Stone / Dry-Hang Sandstone PBR Tri-Channel Set
 * with mortar groove normals, mineral grain, and subtle rain weathering.
 */
export function createStonePbrSet(opts: {
  baseHex: string;
  mortarHex?: string;
  cols?: number;
  rows?: number;
  repeatX?: number;
  repeatY?: number;
  normalStrength?: number;
  weathering?: number;
  seed?: number;
  anisotropy?: number;
  size?: number;
}): PbrTextureSet {
  const size = opts.size ?? 512;
  const rng = mulberry32(opts.seed ?? 501);
  const cols = opts.cols ?? 8;
  const rows = opts.rows ?? 16;
  const bw = size / cols;
  const bh = size / rows;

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

  const baseCol = new THREE.Color(opts.baseHex);
  ctx.fillStyle = opts.mortarHex ?? '#7C746B';
  ctx.fillRect(0, 0, size, size);

  hCtx.fillStyle = '#383838'; // recessed mortar height
  hCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = '#EAEAEA'; // rough mortar
  rCtx.fillRect(0, 0, size, size);

  const joint = 4;
  for (let row = 0; row < rows; row++) {
    const offset = (row % 2) * (bw * 0.5);
    for (let col = -1; col <= cols; col++) {
      const x = col * bw + offset;
      const y = row * bh;

      const c = baseCol.clone();
      c.offsetHSL((rng() - 0.5) * 0.015, (rng() - 0.5) * 0.04, (rng() - 0.5) * 0.055);
      ctx.fillStyle = `#${c.getHexString()}`;
      ctx.fillRect(x + joint / 2, y + joint / 2, bw - joint, bh - joint);

      // Subtle bevelled stone block relief in heightmap
      const hVal = Math.round(188 + (rng() - 0.5) * 28);
      hCtx.fillStyle = `rgb(${hVal},${hVal},${hVal})`;
      hCtx.fillRect(x + joint / 2 + 1, y + joint / 2 + 1, bw - joint - 2, bh - joint - 2);

      // Roughness variation per stone slab (0.64..0.82)
      const rVal = Math.round(176 + (rng() - 0.5) * 38);
      rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rCtx.fillRect(x + joint / 2, y + joint / 2, bw - joint, bh - joint);
    }
  }

  // Fine sandstone mineral grain across all three channels (area-scaled for fast startup!)
  const grainCount = size >= 1024 ? 10000 : 3600;
  for (let i = 0; i < grainCount; i++) {
    const gx = rng() * size;
    const gy = rng() * size;
    const gs = 1 + rng() * 2.4;
    const dark = rng() > 0.48;
    ctx.fillStyle = dark ? 'rgba(42,34,26,0.09)' : 'rgba(255,250,242,0.08)';
    ctx.fillRect(gx, gy, gs, gs);
    hCtx.fillStyle = dark ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.08)';
    hCtx.fillRect(gx, gy, gs, gs);
  }

  // Subtle vertical rainwater staining / weathering streaks
  const weather = opts.weathering ?? 0.32;
  if (weather > 0) {
    for (let i = 0; i < 42; i++) {
      const sx = rng() * size;
      const sw = 10 + rng() * 34;
      const sh = 140 + rng() * 420;
      const sy = rng() * size * 0.7;
      const g = ctx.createLinearGradient(sx, sy, sx, sy + sh);
      g.addColorStop(0, `rgba(48, 38, 30, ${(0.08 * weather).toFixed(3)})`);
      g.addColorStop(1, 'rgba(48, 38, 30, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(sx, sy, sw, sh);
    }
    // Lower damp plinth weathering band
    const baseGrad = ctx.createLinearGradient(0, size * 0.84, 0, size);
    baseGrad.addColorStop(0, 'rgba(42, 36, 30, 0)');
    baseGrad.addColorStop(1, `rgba(42, 36, 30, ${(0.24 * weather).toFixed(3)})`);
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, size * 0.84, size, size * 0.16);
  }

  const normalC = heightCanvasToNormalCanvas(hC, opts.normalStrength ?? 2.6);
  const aniso = opts.anisotropy ?? 8;

  return {
    map: finalizeTexture(diffC, opts.repeatX ?? 1, opts.repeatY ?? 1, true, aniso),
    normalMap: finalizeTexture(normalC, opts.repeatX ?? 1, opts.repeatY ?? 1, false, aniso),
    roughnessMap: finalizeTexture(rC, opts.repeatX ?? 1, opts.repeatY ?? 1, false, aniso),
  };
}

/**
 * 1024x1024 Architectural Facade PBR Tri-Channel + Emissive Generator
 * Builds realistic terracotta brick or stone cladding + deeply recessed windows + sills + cornices.
 */
export function createArchitecturalFacadePbrSet(opts: {
  wallHex: string;
  trimHex: string;
  glassTop: string;
  glassBottom: string;
  cols: number;
  rows: number;
  litChance: number;
  brickStyle?: boolean;
  ribbonStyle?: boolean;
  seed?: number;
  anisotropy?: number;
  size?: number;
}): PbrTextureSet {
  const size = opts.size ?? 512;
  const rng = mulberry32(opts.seed ?? 1919);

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

  const wallCol = new THREE.Color(opts.wallHex);

  // Base masonry layer
  ctx.fillStyle = '#6E5F58';
  ctx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#505050';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#D8D8D8';
  rCtx.fillRect(0, 0, size, size);
  eCtx.fillStyle = '#000000';
  eCtx.fillRect(0, 0, size, size);

  if (opts.brickStyle !== false) {
    const courseH = Math.max(8, Math.round(size / 64));
    const brickW = Math.max(24, Math.round(size / 21.3));
    for (let y = 0; y < size; y += courseH) {
      const off = ((y / courseH) % 2) * (brickW / 2);
      for (let x = -brickW; x < size + brickW; x += brickW) {
        const c = wallCol.clone();
        c.offsetHSL((rng() - 0.5) * 0.015, (rng() - 0.5) * 0.06, (rng() - 0.5) * 0.065);
        ctx.fillStyle = `#${c.getHexString()}`;
        ctx.fillRect(x + off + 1.5, y + 1.5, brickW - 3, courseH - 3);

        const hv = Math.round(182 + (rng() - 0.5) * 24);
        hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
        hCtx.fillRect(x + off + 2, y + 2, brickW - 4, courseH - 4);

        const rv = Math.round(196 + (rng() - 0.5) * 32);
        rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
        rCtx.fillRect(x + off + 1.5, y + 1.5, brickW - 3, courseH - 3);
      }
    }
  } else {
    const bw = 128;
    const bh = 64;
    for (let y = 0; y < size; y += bh) {
      for (let x = 0; x < size; x += bw) {
        const c = wallCol.clone();
        c.offsetHSL(0, (rng() - 0.5) * 0.02, (rng() - 0.5) * 0.04);
        ctx.fillStyle = `#${c.getHexString()}`;
        ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);

        const hv = Math.round(192 + (rng() - 0.5) * 16);
        hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
        hCtx.fillRect(x + 2, y + 2, bw - 4, bh - 4);

        const rv = Math.round(170 + (rng() - 0.5) * 28);
        rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
        rCtx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
      }
    }
  }

  // Fine masonry grain
  const facadeGrain = size >= 1024 ? 8000 : 2800;
  for (let i = 0; i < facadeGrain; i++) {
    const gx = rng() * size;
    const gy = rng() * size;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,245,235,0.06)' : 'rgba(25,18,14,0.08)';
    ctx.fillRect(gx, gy, 2, 2);
  }

  const cellW = size / opts.cols;
  const cellH = size / opts.rows;

  // Projecting horizontal concrete spandrel cornices (high relief in heightmap!)
  for (let r = 0; r < opts.rows; r++) {
    const y0 = r * cellH;
    const bandH = Math.max(18, cellH * 0.13);
    ctx.fillStyle = opts.trimHex;
    ctx.fillRect(0, y0, size, bandH);
    // Underside shadow & weathering drip streaks below concrete ledge
    const drip = ctx.createLinearGradient(0, y0 + bandH, 0, y0 + bandH + 22);
    drip.addColorStop(0, 'rgba(28, 22, 18, 0.34)');
    drip.addColorStop(1, 'rgba(28, 22, 18, 0)');
    ctx.fillStyle = drip;
    ctx.fillRect(0, y0 + bandH, size, 22);

    hCtx.fillStyle = '#ECECEC'; // raised concrete belt course
    hCtx.fillRect(0, y0, size, bandH);

    rCtx.fillStyle = '#C8C8C8';
    rCtx.fillRect(0, y0, size, bandH);
  }

  // Deeply recessed realistic windows with projecting concrete surround, interior blinds & specular glass
  for (let r = 0; r < opts.rows; r++) {
    const y0 = r * cellH;
    for (let c = 0; c < opts.cols; c++) {
      const x0 = c * cellW;
      const padX = opts.ribbonStyle ? cellW * 0.04 : cellW * 0.13;
      const padTop = cellH * 0.21;
      const padBot = cellH * 0.13;
      const wx = x0 + padX;
      const wy = y0 + padTop;
      const ww = cellW - padX * 2;
      const wh = cellH - padTop - padBot;

      // Projecting concrete window surround & sill
      ctx.fillStyle = opts.trimHex;
      ctx.fillRect(wx - 7, wy - 7, ww + 14, wh + 14);
      hCtx.fillStyle = '#E0E0E0';
      hCtx.fillRect(wx - 7, wy - 7, ww + 14, wh + 14);
      // Heavy protruding bottom sill
      ctx.fillStyle = '#D7D2C8';
      ctx.fillRect(wx - 10, wy + wh + 5, ww + 20, 9);
      hCtx.fillStyle = '#FFFFFF';
      hCtx.fillRect(wx - 10, wy + wh + 5, ww + 20, 9);
      // Soft ambient shadow under sill
      const sillDrop = ctx.createLinearGradient(0, wy + wh + 14, 0, wy + wh + 32);
      sillDrop.addColorStop(0, 'rgba(20, 15, 12, 0.36)');
      sillDrop.addColorStop(1, 'rgba(20, 15, 12, 0)');
      ctx.fillStyle = sillDrop;
      ctx.fillRect(wx - 8, wy + wh + 14, ww + 16, 18);

      // Deeply recessed window hole in heightmap!
      hCtx.fillStyle = '#181818';
      hCtx.fillRect(wx, wy, ww, wh);

      // Glossy smooth glass in roughnessMap (reflects real IBL sky!)
      rCtx.fillStyle = '#101010';
      rCtx.fillRect(wx, wy, ww, wh);

      // Realistic multi-layered dark glass with interior curtain/blinds depth hint
      const gGrad = ctx.createLinearGradient(wx, wy, wx, wy + wh);
      gGrad.addColorStop(0, opts.glassTop);
      gGrad.addColorStop(0.55, opts.glassBottom);
      gGrad.addColorStop(1, '#101C26');
      ctx.fillStyle = gGrad;
      ctx.fillRect(wx, wy, ww, wh);

      // Subtle interior Venetian blinds / ceiling recess depth
      const blindDrop = rng() * wh * 0.42;
      if (blindDrop > 10) {
        ctx.fillStyle = 'rgba(215, 220, 224, 0.12)';
        ctx.fillRect(wx + 4, wy + 4, ww - 8, blindDrop);
      }

      // Subtle oblique reflection band across glass
      ctx.fillStyle = 'rgba(225, 240, 255, 0.11)';
      ctx.beginPath();
      ctx.moveTo(wx, wy);
      ctx.lineTo(wx + ww * 0.62, wy);
      ctx.lineTo(wx, wy + wh * 0.72);
      ctx.closePath();
      ctx.fill();

      // Dark anodized aluminum mullions (raised slightly above glass pane)
      ctx.fillStyle = '#2B333C';
      hCtx.fillStyle = '#585858';
      rCtx.fillStyle = '#5A5A5A';
      // Vertical center & quarter mullions
      ctx.fillRect(wx + ww * 0.5 - 3, wy, 6, wh);
      hCtx.fillRect(wx + ww * 0.5 - 3, wy, 6, wh);
      rCtx.fillRect(wx + ww * 0.5 - 3, wy, 6, wh);
      // Horizontal transom bar
      ctx.fillRect(wx, wy + wh * 0.3, ww, 5);
      hCtx.fillRect(wx, wy + wh * 0.3, ww, 5);
      rCtx.fillRect(wx, wy + wh * 0.3, ww, 5);

      // Realistic randomized night interior illumination
      if (rng() < opts.litChance) {
        const temp = rng();
        const cTop = temp < 0.52 ? '#FFE1A2' : temp < 0.82 ? '#FFF0CE' : '#FFC478';
        const cBot = temp < 0.52 ? '#E89B42' : temp < 0.82 ? '#D9AD6A' : '#CF7A2B';
        const eg = eCtx.createLinearGradient(wx, wy, wx, wy + wh);
        eg.addColorStop(0, cTop);
        eg.addColorStop(1, cBot);
        eCtx.fillStyle = eg;
        eCtx.fillRect(wx + 4, wy + 4, ww - 8, wh - 8);

        // Soft dimmed upper curtain band & dark mullion silhouette over lit interior
        if (blindDrop > 12) {
          eCtx.fillStyle = 'rgba(40, 28, 18, 0.32)';
          eCtx.fillRect(wx + 4, wy + 4, ww - 8, blindDrop);
        }
        eCtx.fillStyle = '#0D0C0B';
        eCtx.fillRect(wx + ww * 0.5 - 3, wy, 6, wh);
        eCtx.fillRect(wx, wy + wh * 0.3, ww, 5);
      }
    }
  }

  const normalC = heightCanvasToNormalCanvas(hC, 3.0);
  const aniso = opts.anisotropy ?? 8;

  return {
    map: finalizeTexture(diffC, 1, 1, true, aniso),
    normalMap: finalizeTexture(normalC, 1, 1, false, aniso),
    roughnessMap: finalizeTexture(rC, 1, 1, false, aniso),
    emissiveMap: finalizeTexture(emC, 1, 1, true, aniso),
  };
}

/**
 * 1024x1024 Asphalt Road PBR Tri-Channel Set
 * Includes fine aggregate normal bumps, tire-worn gloss bands, weathered lane markings & subtle cracks.
 */
export function createAsphaltPbrSet(anisotropy = 8): PbrTextureSet {
  const size = 512;
  const rng = mulberry32(9091);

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

  ctx.fillStyle = '#383C42';
  ctx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#D4D4D4'; // ~0.83 base asphalt roughness
  rCtx.fillRect(0, 0, size, size);

  // Subtle longitudinal tire-worn sheen lanes (slightly darker & smoother -> catches sunset reflections!)
  const wheelCenters = [size * 0.24, size * 0.4, size * 0.6, size * 0.76];
  for (const wx of wheelCenters) {
    const wg = ctx.createLinearGradient(wx - 75, 0, wx + 75, 0);
    wg.addColorStop(0, 'rgba(20,22,26,0)');
    wg.addColorStop(0.5, 'rgba(20,22,26,0.22)');
    wg.addColorStop(1, 'rgba(20,22,26,0)');
    ctx.fillStyle = wg;
    ctx.fillRect(wx - 75, 0, 150, size);

    const rg = rCtx.createLinearGradient(wx - 75, 0, wx + 75, 0);
    rg.addColorStop(0, 'rgba(204,204,204,0)');
    rg.addColorStop(0.5, 'rgba(176,176,176,0.72)'); // subtle dry tire-track sheen (~0.69 roughness, zero wet blotches!)
    rg.addColorStop(1, 'rgba(204,204,204,0)');
    rCtx.fillStyle = rg;
    rCtx.fillRect(wx - 75, 0, 150, size);
  }

  // Edge dust along curb shoulders
  for (const edge of [0, size - 70]) {
    const eg = ctx.createLinearGradient(edge, 0, edge + 70, 0);
    eg.addColorStop(edge === 0 ? 0 : 1, 'rgba(136, 126, 114, 0.24)');
    eg.addColorStop(edge === 0 ? 1 : 0, 'rgba(136, 126, 114, 0)');
    ctx.fillStyle = eg;
    ctx.fillRect(edge, 0, 70, size);
  }

  // Fine crisp mineral aggregate grain across diffuse & heightmap
  for (let i = 0; i < 8500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 0.8 + rng() * 1.4;
    const v = Math.floor(46 + rng() * 52);
    ctx.fillStyle = `rgba(${v},${v + 1},${v + 3},0.3)`;
    ctx.fillRect(x, y, s, s);

    const hv = Math.floor(104 + rng() * 52);
    hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
    hCtx.fillRect(x, y, s, s);
  }

  // Subtle tar crack lines
  ctx.strokeStyle = 'rgba(22, 24, 28, 0.32)';
  hCtx.strokeStyle = 'rgba(72, 72, 72, 0.45)';
  ctx.lineWidth = 1.4;
  hCtx.lineWidth = 1.4;
  for (let k = 0; k < 5; k++) {
    let cx = 80 + rng() * (size - 160);
    let cy = rng() * size;
    ctx.beginPath();
    hCtx.beginPath();
    ctx.moveTo(cx, cy);
    hCtx.moveTo(cx, cy);
    for (let step = 0; step < 10; step++) {
      cx += (rng() - 0.5) * 34;
      cy += 18 + rng() * 28;
      ctx.lineTo(cx, cy);
      hCtx.lineTo(cx, cy);
    }
    ctx.stroke();
    hCtx.stroke();
  }

  // Slightly weathered painted white shoulder lines & dashed amber centerline
  ctx.fillStyle = 'rgba(230, 232, 235, 0.78)';
  ctx.fillRect(36, 0, 16, size);
  ctx.fillRect(size - 52, 0, 16, size);

  ctx.fillStyle = 'rgba(232, 190, 88, 0.82)';
  for (let y = 32; y < size; y += 128) {
    ctx.fillRect(size / 2 - 7, y, 14, 72);
  }

  const normalC = heightCanvasToNormalCanvas(hC, 1.15);
  return {
    map: finalizeTexture(diffC, 1, 1, true, anisotropy),
    normalMap: finalizeTexture(normalC, 1, 1, false, anisotropy),
    roughnessMap: finalizeTexture(rC, 1, 1, false, anisotropy),
  };
}

/**
 * 1024x1024 Flamed Granite Plaza Paving PBR Tri-Channel Set
 */
export function createGranitePlazaPbrSet(
  repeatX = 16,
  repeatY = 16,
  anisotropy = 8
): PbrTextureSet {
  const size = 512;
  const rng = mulberry32(773);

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

  ctx.fillStyle = '#7A756D';
  ctx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#363636';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#E6E6E6';
  rCtx.fillRect(0, 0, size, size);

  const grid = 8;
  const step = size / grid;
  const gap = 4;

  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const tone = Math.round(188 + (rng() - 0.5) * 26);
      const accent = (r === 0 || c === 0) && (r + c) % 2 === 0 ? -16 : 0;
      ctx.fillStyle = `rgb(${tone + 5 + accent}, ${tone + accent}, ${tone - 6 + accent})`;
      ctx.fillRect(c * step + gap / 2, r * step + gap / 2, step - gap, step - gap);

      const hv = Math.round(196 + (rng() - 0.5) * 20);
      hCtx.fillStyle = `rgb(${hv},${hv},${hv})`;
      hCtx.fillRect(c * step + gap / 2, r * step + gap / 2, step - gap, step - gap);

      // Moderate polished granite sheen (0.55..0.75) for lush sunset reflections!
      const rv = Math.round(154 + (rng() - 0.5) * 42);
      rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
      rCtx.fillRect(c * step + gap / 2, r * step + gap / 2, step - gap, step - gap);
    }
  }

  for (let i = 0; i < 4500; i++) {
    const x = rng() * size;
    const y = rng() * size;
    const s = 1 + rng() * 2;
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.09)' : 'rgba(38,34,30,0.09)';
    ctx.fillRect(x, y, s, s);
    hCtx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.07)';
    hCtx.fillRect(x, y, s, s);
  }

  const normalC = heightCanvasToNormalCanvas(hC, 2.2);
  return {
    map: finalizeTexture(diffC, repeatX, repeatY, true, anisotropy),
    normalMap: finalizeTexture(normalC, repeatX, repeatY, false, anisotropy),
    roughnessMap: finalizeTexture(rC, repeatX, repeatY, false, anisotropy),
  };
}

/**
 * 512x512 Weathered Cedar Boardwalk Planks PBR Tri-Channel Set
 */
export function createWoodDeckPbrSet(anisotropy = 8): PbrTextureSet {
  const size = 512;
  const rng = mulberry32(414);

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

  ctx.fillStyle = '#3A2416';
  ctx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#202020';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#EAEAEA';
  rCtx.fillRect(0, 0, size, size);

  const planks = 12;
  const ph = size / planks;
  for (let i = 0; i < planks; i++) {
    const y = i * ph;
    const delta = Math.round((rng() - 0.5) * 28);
    ctx.fillStyle = `rgb(${136 + delta}, ${88 + Math.round(delta * 0.7)}, ${54 + Math.round(delta * 0.5)})`;
    ctx.fillRect(0, y + 2, size, ph - 4);

    hCtx.fillStyle = '#C8C8C8';
    hCtx.fillRect(0, y + 2, size, ph - 4);

    const rv = Math.round(168 + (rng() - 0.5) * 34);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(0, y + 2, size, ph - 4);

    // Longitudinal wood grain streaks
    for (let g = 0; g < 18; g++) {
      const gy = y + 3 + rng() * (ph - 6);
      ctx.fillStyle = rng() > 0.5 ? 'rgba(60,34,16,0.16)' : 'rgba(215,170,120,0.1)';
      ctx.fillRect(0, gy, size, 1.5);
      hCtx.fillStyle = 'rgba(155,155,155,0.22)';
      hCtx.fillRect(0, gy, size, 1.5);
    }
  }

  const normalC = heightCanvasToNormalCanvas(hC, 2.5);
  return {
    map: finalizeTexture(diffC, 1, 10, true, anisotropy),
    normalMap: finalizeTexture(normalC, 1, 10, false, anisotropy),
    roughnessMap: finalizeTexture(rC, 1, 10, false, anisotropy),
  };
}

/**
 * 512x512 Furrowed Tree Bark PBR Tri-Channel Set
 */
export function createBarkPbrSet(anisotropy = 4): PbrTextureSet {
  const size = 512;
  const rng = mulberry32(812);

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

  ctx.fillStyle = '#574434';
  ctx.fillRect(0, 0, size, size);
  hCtx.fillStyle = '#808080';
  hCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#E6E6E6';
  rCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 240; i++) {
    const x = rng() * size;
    const w = 3 + rng() * 9;
    const dark = rng() > 0.45;
    ctx.fillStyle = dark ? 'rgba(34,24,18,0.34)' : 'rgba(128,104,84,0.24)';
    ctx.fillRect(x, 0, w, size);
    hCtx.fillStyle = dark ? 'rgba(35,35,35,0.5)' : 'rgba(220,220,220,0.45)';
    hCtx.fillRect(x, 0, w, size);
  }

  const normalC = heightCanvasToNormalCanvas(hC, 3.0);
  return {
    map: finalizeTexture(diffC, 2, 3, true, anisotropy),
    normalMap: finalizeTexture(normalC, 2, 3, false, anisotropy),
    roughnessMap: finalizeTexture(rC, 2, 3, false, anisotropy),
  };
}

/**
 * 512x512 Mathematically Periodic & 100% Seamless Water Normal Map (DataTexture)
 * for Three.js `Water` planar mirror shader — zero external network links, zero tile seams!
 */
export function createSeamlessWaterNormalTexture(size = 512): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4);
  const TWO_PI = Math.PI * 2;

  // 14 periodic wave harmonics with integer (kx, ky) frequencies guarantee exact toroidal wrapping
  const waves: [number, number, number, number][] = [
    [2, 1, 0.24, 0.3],
    [-1, 3, 0.2, 1.4],
    [3, -2, 0.16, 2.1],
    [-4, -1, 0.14, 0.8],
    [4, 3, 0.11, 3.2],
    [-3, 5, 0.1, 4.1],
    [6, -4, 0.08, 1.9],
    [-7, 2, 0.075, 5.2],
    [5, 7, 0.065, 2.7],
    [-8, -5, 0.055, 0.4],
    [11, 4, 0.042, 3.8],
    [-9, 10, 0.038, 1.1],
    [14, -9, 0.03, 4.9],
    [-13, -11, 0.025, 2.3],
  ];

  const strength = 0.22;

  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      let dhdu = 0;
      let dhdv = 0;

      for (let i = 0; i < waves.length; i++) {
        const [kx, ky, amp, phase] = waves[i];
        const ang = TWO_PI * (kx * u + ky * v) + phase;
        const c = Math.cos(ang);
        dhdu += amp * kx * c;
        dhdv += amp * ky * c;
      }

      const nx = -dhdu * strength;
      const ny = -dhdv * strength;
      const nz = 1.0;
      const invLen = 1 / Math.hypot(nx, ny, nz);

      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * invLen * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * invLen * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * invLen * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }

  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Generates high-detail RGBA alphaTest leaf cluster cards for realistic multi-branch foliage
 * (Ginkgo fan-shaped autumn leaves, cascading Weeping Willow fronds, Northwest Pine sprays, Red Willow).
 */
export function createFoliageClusterTexture(
  kind: 'ginkgo' | 'willow' | 'pine' | 'redWillow',
  anisotropy = 4
): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rng = mulberry32(
    kind === 'ginkgo' ? 111 : kind === 'willow' ? 222 : kind === 'pine' ? 333 : 444
  );

  ctx.clearRect(0, 0, size, size);

  if (kind === 'ginkgo') {
    // Draw delicate woody twiglets radiating from center-bottom
    ctx.strokeStyle = '#5B4330';
    ctx.lineCap = 'round';
    const twigs = 7;
    for (let t = 0; t < twigs; t++) {
      const ang = -Math.PI * 0.85 + (t / (twigs - 1)) * Math.PI * 0.7;
      const len = 140 + rng() * 85;
      ctx.lineWidth = 4.5 - rng() * 1.5;
      ctx.beginPath();
      ctx.moveTo(size * 0.5, size * 0.82);
      ctx.quadraticCurveTo(
        size * 0.5 + Math.cos(ang) * len * 0.5,
        size * 0.75 + Math.sin(ang) * len * 0.45,
        size * 0.5 + Math.cos(ang) * len,
        size * 0.72 + Math.sin(ang) * len
      );
      ctx.stroke();
    }

    // Scatter 95 authentic biloba fan-shaped autumn ginkgo leaves!
    const palette = ['#F4C63D', '#E6A420', '#FAD762', '#D88D18', '#ECC145', '#C97B14'];
    for (let i = 0; i < 110; i++) {
      const r = Math.pow(rng(), 0.58) * 198;
      const a = rng() * Math.PI * 2;
      const lx = size * 0.5 + Math.cos(a) * r;
      const ly = size * 0.49 + Math.sin(a) * r * 0.92;
      const leafSize = 24 + rng() * 24;
      const rot = rng() * Math.PI * 2;
      const col = palette[Math.floor(rng() * palette.length)];

      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rot);

      // Fan-shaped Ginkgo biloba silhouette with characteristic center cleft
      ctx.fillStyle = col;
      ctx.beginPath();
      ctx.moveTo(0, leafSize * 0.45);
      ctx.bezierCurveTo(-leafSize * 0.85, leafSize * 0.05, -leafSize * 0.82, -leafSize * 0.7, -leafSize * 0.08, -leafSize * 0.62);
      ctx.lineTo(0, -leafSize * 0.34);
      ctx.lineTo(leafSize * 0.08, -leafSize * 0.62);
      ctx.bezierCurveTo(leafSize * 0.82, -leafSize * 0.7, leafSize * 0.85, leafSize * 0.05, 0, leafSize * 0.45);
      ctx.closePath();
      ctx.fill();

      // Subtle sun-lit edge highlight & petiole stem
      ctx.strokeStyle = 'rgba(255, 245, 195, 0.28)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.restore();
    }
  } else if (kind === 'willow') {
    // Graceful dome-arched cascading weeping willow strands (organic rounded crown, zero flat square tops!)
    const greens = ['#5C843D', '#70984B', '#4B7032', '#7EA256', '#43642C'];
    const strands = 28;
    for (let s = 0; s < strands; s++) {
      const u = s / (strands - 1); // 0..1 across width
      const edgeDist = Math.abs(u - 0.5) * 2; // 0 at center, 1 at outer edges
      const sx = 46 + u * (size - 92) + (rng() - 0.5) * 14;
      // Parabolic dome arch across top so cluster silhouettes naturally into a weeping dome!
      const startY = 34 + edgeDist * edgeDist * 145 + rng() * 24;
      const endY = size - 24 - edgeDist * edgeDist * 95 - rng() * 54;
      if (endY <= startY + 60) continue;
      const sway = (rng() - 0.5) * 24;

      ctx.strokeStyle = '#5E723A';
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.moveTo(sx, startY);
      ctx.quadraticCurveTo(sx + sway, (startY + endY) * 0.5, sx + sway * 0.4, endY);
      ctx.stroke();

      const steps = 16;
      for (let k = 0; k < steps; k++) {
        const t = k / steps;
        const lx = sx + sway * 2 * t * (1 - t) + sway * 0.4 * t * t;
        const ly = startY + (endY - startY) * t;
        for (const side of [-1, 1] as const) {
          ctx.save();
          ctx.translate(lx, ly);
          ctx.rotate(side * (0.42 + rng() * 0.32));
          ctx.fillStyle = greens[Math.floor(rng() * greens.length)];
          ctx.beginPath();
          ctx.ellipse(side * 10, 4, 13.5, 3.2, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }
    }
  } else if (kind === 'pine') {
    // Layered evergreen pine needle starburst tufts
    const greens = ['#264B32', '#2F5B3C', '#1E3F29', '#3A6946', '#2C5336'];
    for (let i = 0; i < 65; i++) {
      const r = Math.pow(rng(), 0.6) * 185;
      const a = rng() * Math.PI * 2;
      const cx = size * 0.5 + Math.cos(a) * r;
      const cy = size * 0.5 + Math.sin(a) * r;
      const col = greens[Math.floor(rng() * greens.length)];
      ctx.strokeStyle = col;
      ctx.lineWidth = 3.2;
      const needles = 14;
      for (let n = 0; n < needles; n++) {
        const na = (n / needles) * Math.PI * 2 + rng() * 0.25;
        const nLen = 22 + rng() * 24;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(na) * nLen, cy + Math.sin(na) * nLen);
        ctx.stroke();
      }
    }
  } else {
    // Feathery Red Willow (红柳) rose-crimson & autumn-russet sprigs
    const reds = ['#B84452', '#C95D4B', '#993949', '#D47357', '#88433B'];
    for (let i = 0; i < 120; i++) {
      const r = Math.pow(rng(), 0.6) * 190;
      const a = rng() * Math.PI * 2;
      const lx = size * 0.5 + Math.cos(a) * r;
      const ly = size * 0.5 + Math.sin(a) * r * 0.85;
      ctx.save();
      ctx.translate(lx, ly);
      ctx.rotate(rng() * Math.PI * 2);
      ctx.fillStyle = reds[Math.floor(rng() * reds.length)];
      ctx.beginPath();
      ctx.ellipse(0, 0, 18 + rng() * 14, 6 + rng() * 4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}
