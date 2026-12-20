import * as THREE from 'three';
import { NAMED_NPC_PROFILES } from '../npc/NpcProfiles';
import { FaceSkin, type FaceMaps } from './FaceTextureCompositor';
import { appearance, createHumanoid, PLAYER_OUTFIT, type Humanoid } from './Humanoid';

/** One on-demand portrait canvas. Warm its shaders with the other campus assets. */
export class FacePreview {
  private readonly renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  readonly canvas = this.renderer.domElement;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(29, 584 / 372, 0.02, 5);
  private readonly skin = new FaceSkin(PLAYER_OUTFIT.skin);
  private rig?: Humanoid;

  constructor(initial: FaceMaps) {
    this.renderer.setSize(584, 372, false);
    this.canvas.style.width = '100%';
    this.canvas.setAttribute('aria-label', '三维头部预览');
    this.camera.position.set(0, 1.571, 0.78);
    this.camera.lookAt(0, 1.568, 0);
    const key = new THREE.DirectionalLight('#fff5eb', 1.95);
    key.position.set(1.3, 2.3, 2);
    const rim = new THREE.DirectionalLight('#b1dcff', 2.7);
    rim.position.set(-2, 1.8, -1.6);
    this.scene.add(key, rim, new THREE.HemisphereLight('#f8fbff', '#fff1e0', 1.86));
    this.canvas.onpointerdown = e => this.canvas.setPointerCapture(e.pointerId);
    this.canvas.onpointermove = e => {
      if (!this.canvas.hasPointerCapture(e.pointerId)) return;
      this.rig!.root.rotation.y += e.movementX * 0.015;
      this.render();
    };
    this.canvas.ondblclick = () => { this.rig!.root.rotation.y = 0; this.render(); };
    this.select('player');
    this.render(initial);
    // A detached canvas may defer its first draw until the phone is opened.
    this.renderer.getContext().flush();
  }

  select(id: string) {
    if (this.rig) {
      this.scene.remove(this.rig.root);
      this.rig.skeleton.dispose();
    }
    const index = NAMED_NPC_PROFILES.findIndex(p => p.id === id);
    const outfit = NAMED_NPC_PROFILES[index]?.outfit ?? PLAYER_OUTFIT;
    const style = appearance(id, index);
    this.rig = createHumanoid(this.skin, outfit, style.hair, style.weave);
    this.rig.root.scale.setScalar(1);
    this.scene.add(this.rig.root);
  }

  render(maps?: FaceMaps) {
    if (maps) this.skin.set(maps);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.rig?.skeleton.dispose();
    this.skin.material.dispose();
    this.renderer.dispose();
  }
}
