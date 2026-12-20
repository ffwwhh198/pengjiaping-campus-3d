import * as THREE from 'three';

export type Weave = 'denim' | 'cotton' | 'sport' | 'uniform';
const fabrics = new Map<Weave, ReturnType<typeof makeFabric>>();
const materials = new Map<string, THREE.MeshStandardMaterial>();

function makeFabric(kind: Weave) {
  const size = 128;
  const albedo = new Uint8Array(size * size * 4);
  const normal = new Uint8Array(albedo.length);
  const rough = new Uint8Array(albedo.length);
  const height = new Float32Array(size * size);
  const field = (x: number, y: number) => height[(x & 127) + (y & 127) * size];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = x * Math.PI / 4, v = y * Math.PI / 4;
      const fiber = kind === 'denim' ? Math.sin(u * 2 - v) + 0.32 * Math.cos(3 * v)
        : kind === 'sport' ? Math.sin(u) * Math.sin(v) - 1.4 * (x % 8 < 2 && y % 8 < 2 ? 1 : 0)
        : kind === 'uniform' ? 0.32 * Math.cos((u - v) * 2) + 0.42 * Math.cos(u * 4)
        : Math.cos(2 * u + Math.sin(v)) * 0.55 + Math.sin(v * 2) * 0.36;
      height[x + y * size] = fiber + (Math.random() - 0.5) * (kind === 'cotton' ? 1.1 : 0.42);
    }
  }
  for (let i = 0; i < height.length; i++) {
    const x = i % size, y = i >> 7, p = i * 4;
    albedo[p] = albedo[p + 1] = albedo[p + 2] = Math.min(255, 236 + height[i] * 13);
    normal[p] = 128 + 23 * (field(x - 1, y) - field(x + 1, y));
    normal[p + 1] = 128 + 23 * (field(x, y - 1) - field(x, y + 1));
    normal[p + 2] = 251;
    rough[p] = rough[p + 1] = rough[p + 2] = 221 + height[i] * 13;
    albedo[p + 3] = rough[p + 3] = normal[p + 3] = 255;
  }
  const tex = (data: typeof albedo) => {
    const t = new THREE.DataTexture(data, size, size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.repeat.set(6, 4);
    t.needsUpdate = true;
    return t;
  };
  const map = tex(albedo);
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: tex(normal), roughnessMap: tex(rough) };
}

export function fabric(kind: Weave, color: string) {
  const key = kind + color;
  let mat = materials.get(key);
  if (!mat) {
    if (!fabrics.has(kind)) fabrics.set(kind, makeFabric(kind));
    mat = new THREE.MeshStandardMaterial({
      ...fabrics.get(kind), color, vertexColors: true,
      roughness: kind === 'sport' ? 0.59 : kind === 'uniform' ? 0.75 : 0.96,
      normalScale: new THREE.Vector2(0.42, 0.42)
    });
    materials.set(key, mat);
  }
  return mat;
}

export function disposeFabrics() {
  for (const maps of fabrics.values()) for (const map of Object.values(maps)) map.dispose();
  for (const mat of materials.values()) mat.dispose();
  fabrics.clear();
  materials.clear();
}
