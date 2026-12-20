import fs from 'node:fs';
import path from 'node:path';

const USER_AGENT = 'LUT-Pengjiaping-3D-Campus/1.0 (campus-research)';

// Verified via Nominatim for 兰州理工大学彭家坪校区 (西校区)
const CAMPUS_CENTER = { lat: 36.0569807, lon: 103.7321148 };
const CAMPUS_BBOX = {
  south: 36.0512,
  north: 36.0626,
  west: 103.7258,
  east: 103.7384,
};

async function fetchJson(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 30000);
  try {
    const res = await fetch(url, {
      ...options,
      signal: controller.signal,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        ...(options.headers || {}),
      },
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} ${res.statusText}`);
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

function latLonToLocal(lat, lon, center) {
  const cosLat = Math.cos((center.lat * Math.PI) / 180);
  const x = (lon - center.lon) * 111320 * cosLat; // East = +X
  const z = -(lat - center.lat) * 110540;         // North = -Z, South = +Z
  return [Number(x.toFixed(2)), Number(z.toFixed(2))];
}

function polygonArea(pts) {
  if (!pts || pts.length < 3) return 0;
  let area = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    area += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
  }
  return Math.abs(area / 2);
}

function centroid(pts) {
  if (!pts || pts.length === 0) return [0, 0];
  let sx = 0;
  let sz = 0;
  const n = pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1]
    ? pts.length - 1
    : pts.length;
  for (let i = 0; i < n; i++) {
    sx += pts[i][0];
    sz += pts[i][1];
  }
  return [Number((sx / n).toFixed(2)), Number((sz / n).toFixed(2))];
}

async function fetchOsmElements() {
  const { west, south, east, north } = CAMPUS_BBOX;
  const mapUrl = `https://api.openstreetmap.org/api/0.6/map.json?bbox=${west},${south},${east},${north}`;
  try {
    console.log(`Fetching OSM 0.6 map API: ${mapUrl}`);
    const data = await fetchJson(mapUrl);
    if (Array.isArray(data.elements)) {
      console.log(`OSM 0.6 map API succeeded: ${data.elements.length} elements`);
      return { source: 'osm-api-0.6', elements: data.elements };
    }
  } catch (err) {
    console.warn(`OSM 0.6 map API failed: ${err.message}`);
  }

  // Fallback Overpass
  const bboxStr = `${south},${west},${north},${east}`;
  const query = `[out:json][timeout:25];(way["building"](${bboxStr});way["natural"="water"](${bboxStr});way["water"](${bboxStr});way["highway"](${bboxStr});way["leisure"](${bboxStr});way["amenity"="university"](${bboxStr});node["name"](${bboxStr}););(._;>;);out body;`;
  for (const ep of ['https://overpass-api.de/api/interpreter', 'https://overpass.private.coffee/api/interpreter']) {
    try {
      console.log(`Fallback Overpass: ${ep}`);
      const data = await fetchJson(ep, {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: 'data=' + encodeURIComponent(query),
      });
      if (Array.isArray(data.elements)) {
        return { source: ep, elements: data.elements };
      }
    } catch (err) {
      console.warn(`Overpass ${ep} failed: ${err.message}`);
    }
  }
  throw new Error('All OSM endpoints failed');
}

async function main() {
  const { source, elements } = await fetchOsmElements();

  const nodeMap = new Map();
  const wayMap = new Map();
  for (const el of elements) {
    if (el.type === 'node') nodeMap.set(el.id, el);
    if (el.type === 'way') wayMap.set(el.id, el);
  }

  const resolveWayPts = (way) => {
    const pts = [];
    for (const nid of way.nodes || []) {
      const n = nodeMap.get(nid);
      if (n) pts.push(latLonToLocal(n.lat, n.lon, CAMPUS_CENTER));
    }
    return pts;
  };

  const buildings = [];
  const waters = [];
  const highways = [];
  const leisure = [];
  const namedNodes = [];
  let campusOutline = null;

  for (const el of elements) {
    const tags = el.tags || {};
    if (el.type === 'node' && (tags.name || tags['name:zh'] || tags.entrance || tags.barrier === 'gate')) {
      const [x, z] = latLonToLocal(el.lat, el.lon, CAMPUS_CENTER);
      namedNodes.push({
        id: el.id,
        name: tags.name || tags['name:zh'] || tags.barrier || tags.entrance || '',
        tags,
        x,
        z,
      });
    } else if (el.type === 'way') {
      const pts = resolveWayPts(el);
      if (pts.length < 2) continue;
      if (tags.amenity === 'university') {
        campusOutline = {
          id: el.id,
          name: tags.name || tags['name:zh'] || '',
          tags,
          area: Math.round(polygonArea(pts)),
          points: pts,
        };
      } else if (tags.building) {
        buildings.push({
          id: el.id,
          type: 'way',
          name: tags.name || tags['name:zh'] || '',
          building: tags.building,
          levels: tags['building:levels'] ? Number(tags['building:levels']) : null,
          height: tags.height ? Number(String(tags.height).replace(/[^\d.]/g, '')) : null,
          tags,
          center: centroid(pts),
          area: Math.round(polygonArea(pts)),
          points: pts,
        });
      } else if (tags.natural === 'water' || tags.water) {
        waters.push({
          id: el.id,
          type: 'way',
          name: tags.name || tags['name:zh'] || '',
          tags,
          center: centroid(pts),
          area: Math.round(polygonArea(pts)),
          points: pts,
        });
      } else if (tags.highway) {
        highways.push({
          id: el.id,
          highway: tags.highway,
          name: tags.name || tags['name:zh'] || '',
          tags,
          points: pts,
        });
      } else if (tags.leisure) {
        leisure.push({
          id: el.id,
          leisure: tags.leisure,
          sport: tags.sport || '',
          name: tags.name || tags['name:zh'] || '',
          tags,
          center: centroid(pts),
          area: Math.round(polygonArea(pts)),
          points: pts,
        });
      }
    } else if (el.type === 'relation') {
      const outers = [];
      const inners = [];
      for (const m of el.members || []) {
        if (m.type === 'way') {
          const w = wayMap.get(m.ref);
          if (w) {
            const pts = resolveWayPts(w);
            if (pts.length >= 2) {
              if (m.role === 'inner') inners.push(pts);
              else outers.push(pts);
            }
          }
        }
      }
      if (outers.length > 0) {
        if (tags.building) {
          buildings.push({
            id: el.id,
            type: 'relation',
            name: tags.name || tags['name:zh'] || '',
            building: tags.building,
            levels: tags['building:levels'] ? Number(tags['building:levels']) : null,
            tags,
            center: centroid(outers[0]),
            area: Math.round(outers.reduce((s, p) => s + polygonArea(p), 0)),
            outers,
            inners,
          });
        } else if (tags.natural === 'water' || tags.water) {
          waters.push({
            id: el.id,
            type: 'relation',
            name: tags.name || tags['name:zh'] || '',
            tags,
            center: centroid(outers[0]),
            area: Math.round(outers.reduce((s, p) => s + polygonArea(p), 0)),
            outers,
            inners,
          });
        } else if (tags.amenity === 'university' && !campusOutline) {
          campusOutline = {
            id: el.id,
            type: 'relation',
            name: tags.name || tags['name:zh'] || '',
            tags,
            outers,
          };
        }
      }
    }
  }

  console.log('\n=== OSM CAMPUS DATA SUMMARY ===');
  console.log(`Source: ${source}`);
  console.log(`Campus outline: ${campusOutline ? `${campusOutline.name} (area ~${campusOutline.area || 'rel'} m^2)` : 'none'}`);
  console.log(`Buildings: ${buildings.length} (named: ${buildings.filter((b) => b.name).length})`);
  buildings.forEach((b) => {
    if (b.name || b.area > 800) {
      console.log(`  [B] id=${b.id} "${b.name}" type=${b.building} levels=${b.levels} area=${b.area}m2 center=(${b.center[0]}, ${b.center[1]})`);
    }
  });
  console.log(`Waters: ${waters.length}`);
  waters.forEach((w) => {
    console.log(`  [W] id=${w.id} "${w.name}" area=${w.area}m2 center=(${w.center[0]}, ${w.center[1]})`);
  });
  console.log(`Highways: ${highways.length}`);
  console.log(`Leisure: ${leisure.length}`);
  leisure.forEach((l) => {
    console.log(`  [L] id=${l.id} "${l.name}" ${l.leisure}/${l.sport} area=${l.area}m2 center=(${l.center[0]}, ${l.center[1]})`);
  });
  console.log(`Named/gate nodes: ${namedNodes.length}`);
  namedNodes.forEach((n) => {
    console.log(`  [N] "${n.name}" (${n.x}, ${n.z}) ${JSON.stringify(n.tags)}`);
  });

  const output = {
    fetchedAt: new Date().toISOString(),
    source,
    center: CAMPUS_CENTER,
    bbox: CAMPUS_BBOX,
    stats: {
      buildings: buildings.length,
      namedBuildings: buildings.filter((b) => b.name).length,
      waters: waters.length,
      highways: highways.length,
      leisure: leisure.length,
      namedNodes: namedNodes.length,
    },
    campusOutline,
    buildings,
    waters,
    highways,
    leisure,
    namedNodes,
  };

  const outDir = path.resolve('e:/3D/src/data');
  fs.mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, 'osm_campus.json');
  fs.writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf8');
  console.log(`\nSaved OSM data to ${outPath}`);
}

main().catch((err) => {
  console.error('OSM fetch failed:', err);
  process.exit(1);
});
