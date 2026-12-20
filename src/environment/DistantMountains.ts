import * as THREE from 'three';

/**
 * Creates a continuous 360-degree distant silhouette ring representing Lanzhou's
 * signature Loess Plateau North & South Mountains (南北两山 / 皋兰山意象), giving authentic
 * Northwest China geographical horizon depth around Pengjiaping Campus.
 */
export function buildDistantMountains(): THREE.Group {
  const group = new THREE.Group();
  group.name = 'LanzhouDistantMountains';

  const makeRidgeRing = (
    radius: number,
    baseHeight: number,
    amp1: number,
    amp2: number,
    colorHex: string,
    seed: number
  ) => {
    const segs = 128;
    const geo = new THREE.CylinderGeometry(radius, radius + 120, baseHeight, segs, 4, true);
    const pos = geo.attributes.position;

    for (let i = 0; i < pos.count; i++) {
      const y = pos.getY(i);
      if (y > -baseHeight * 0.4) {
        const x = pos.getX(i);
        const z = pos.getZ(i);
        const ang = Math.atan2(z, x);
        // Sculpted flat-topped Loess Plateau terrace ridges (黄土高原梁峁地貌)
        const wave =
          Math.sin(ang * 5 + seed) * amp1 +
          Math.cos(ang * 11 - seed * 1.7) * amp2 +
          Math.sin(ang * 19 + seed * 2.3) * (amp2 * 0.45);
        const normalizedY = (y + baseHeight / 2) / baseHeight;
        // Gently clamp peaks to mimic Lanzhou's characteristic mesa-like loess ridges
        const ridgeLift = Math.max(-18, Math.min(amp1 * 1.15, wave));
        pos.setY(i, y + ridgeLift * normalizedY);
      }
    }
    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      roughness: 0.96,
      metalness: 0.0,
      side: THREE.DoubleSide,
    });

    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = baseHeight * 0.42;
    return mesh;
  };

  // Nearer foothills (warm dusty loess brown-ochre)
  group.add(makeRidgeRing(1180, 95, 42, 18, '#8E7563', 1.2));
  // Higher background mountain chain (Gaolan Mountain silhouette)
  group.add(makeRidgeRing(1560, 165, 68, 28, '#7A6860', 3.7));

  return group;
}
