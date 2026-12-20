import { CENTERED, composeFace, FaceSkin, type FaceMaps, type FaceSource, type FaceTuning } from './FaceTextureCompositor';
import { FacePreview } from './FacePreview';

interface SavedFace { photo: Blob; tuning: FaceTuning }
interface Entry {
  skin: FaceSkin;
  tile: number;
  base?: FaceSource;
  custom?: FaceSource;
  tuning: FaceTuning;
  maps?: FaceMaps;
}

const tiles: Record<string, number> = {
  player: 0, npc_zhang: 2, npc_linxi: 3, npc_chenmo: 1, npc_maayi: 5, npc_zhaoming: 1, npc_ajie: 0,
  npc_suqing: 4, npc_laozhou: 2, npc_xiaopang: 0, npc_lili: 5, npc_xiaoyu: 3, npc_laopan: 1,
};

function openStore(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open('pengjiaping-portraits', 1);
    req.onupgradeneeded = () => req.result.createObjectStore('faces');
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function access(id: string, change?: SavedFace | null): Promise<SavedFace | undefined> {
  const db = await openStore();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction('faces', change === undefined ? 'readonly' : 'readwrite');
      const store = tx.objectStore('faces');
      const read = change === undefined ? store.get(id) : null;
      if (change === null) store.delete(id);
      else if (change) store.put(change, id);
      tx.oncomplete = () => resolve(read?.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally { db.close(); }
}

export async function decodePhoto(blob: Blob) {
  const bitmap = await createImageBitmap(blob);
  if (Math.max(bitmap.width, bitmap.height) <= 1280) return bitmap;
  const scale = 1280 / Math.max(bitmap.width, bitmap.height);
  try {
    return await createImageBitmap(bitmap, {
      resizeWidth: Math.max(1, Math.round(bitmap.width * scale)),
      resizeHeight: Math.max(1, Math.round(bitmap.height * scale)), resizeQuality: 'high'
    });
  } finally { bitmap.close(); }
}

async function loadFile(name: string) {
  const res = await fetch('./textures/faces/' + encodeURIComponent(name));
  if (!res.ok) throw new Error(name);
  return name === 'students.png' ? createImageBitmap(await res.blob()) : decodePhoto(await res.blob());
}

/** One owner per private texture pair. The six stock pairs are shared across all rigs. */
export class FaceLibrary {
  private entries = new Map<string, Entry>();
  private stock: FaceMaps[] = [];
  private atlas?: ImageBitmap;
  private disposed = false;
  preview?: FacePreview;
  readonly ready = this.initialize();

  bind(id: string, color: string, tile = tiles[id] ?? 0) {
    const skin = new FaceSkin(color);
    const entry: Entry = { skin, tile, tuning: CENTERED };
    this.entries.set(id, entry);
    if (this.stock[tile]) skin.set(this.stock[tile]);
    return skin;
  }

  private async initialize() {
    const [atlas, config] = await Promise.all([
      loadFile('students.png'),
      fetch('./textures/faces/faces.json').then(r => r.json() as Promise<Record<string, string | null>>).catch(() => null)
    ]);
    if (this.disposed) { atlas.close(); return; }
    this.atlas = atlas;
    for (let i = 0; i < 6; i++) this.stock.push(composeFace({ image: atlas, tile: i }, CENTERED));
    await Promise.all(Array.from(this.entries, async ([id, entry]) => {
      entry.skin.set(this.stock[entry.tile]);
      if (!(id in tiles)) return;
      const name = config?.[id];
      if (name) {
        const image = await loadFile(name).catch(() => null);
        if (image) {
          if (this.disposed) { image.close(); return; }
          entry.base = { image };
          this.apply(entry);
        }
      }
      const saved = await access(id).catch(() => null);
      if (!saved || this.disposed) return;
      const image = await decodePhoto(saved.photo).catch(() => null);
      if (!image) return;
      if (this.disposed) { image.close(); return; }
      entry.custom = { image };
      entry.tuning = saved.tuning;
      this.apply(entry);
    }));
    if (!this.disposed) this.preview = new FacePreview(this.stock[0]);
  }

  private apply(entry: Entry) {
    const src = entry.custom ?? entry.base;
    const old = entry.maps;
    entry.maps = src ? composeFace(src, entry.tuning) : undefined;
    entry.skin.set(entry.maps ?? this.stock[entry.tile]);
    old?.dispose();
  }

  hasPhoto(id: string) {
    const e = this.entries.get(id);
    return !!(e?.custom || e?.base);
  }

  read(id: string) {
    const entry = this.entries.get(id)!;
    return {
      source: entry.custom ?? entry.base ?? { image: this.atlas!, tile: entry.tile },
      maps: entry.maps ?? this.stock[entry.tile],
      tuning: entry.tuning, custom: !!entry.custom,
    };
  }

  async save(id: string, source: FaceSource, tuning: FaceTuning) {
    const entry = this.entries.get(id)!;
    const surface = document.createElement('canvas');
    const img = source.image;
    surface.width = img.width;
    surface.height = img.height;
    surface.getContext('2d')!.drawImage(img, 0, 0);
    const photo = await new Promise<Blob>((resolve, reject) =>
      surface.toBlob(blob => blob ? resolve(blob) : reject(), 'image/webp', 0.96));
    await access(id, { photo, tuning });
    const image = await decodePhoto(photo);
    if (this.disposed) { image.close(); return; }
    entry.custom?.image.close();
    entry.custom = { image };
    entry.tuning = tuning;
    this.apply(entry);
  }

  async reset(id: string) {
    await access(id, null);
    if (this.disposed) return;
    const entry = this.entries.get(id)!;
    entry.custom?.image.close();
    entry.custom = undefined;
    entry.tuning = CENTERED;
    this.apply(entry);
  }

  dispose() {
    this.disposed = true;
    this.preview?.dispose();
    for (const e of this.entries.values()) {
      e.maps?.dispose();
      e.base?.image.close();
      e.custom?.image.close();
      e.skin.material.dispose();
    }
    this.atlas?.close();
    for (const maps of this.stock) maps.dispose();
  }
}
