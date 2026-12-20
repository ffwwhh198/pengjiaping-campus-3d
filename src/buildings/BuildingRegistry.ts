import * as THREE from 'three';
import { CAMPUS_BUILDINGS } from '../data/campusData';
import type { Collider } from './CollisionTypes';
import { buildHeroActivityCenter } from './HeroActivityCenterBuilder';
import { buildCampusGates } from './HeroGateBuilder';
import { buildHeroStadiumsAndCourts } from './HeroStadiumBuilder';
import { buildHeroWendingtang, type WendingtangInteriorInfo } from './HeroWendingtangBuilder';
import { buildOsmCampusBuildings } from './OsmExtrudeBuilder';
import type { TextureFactory } from './TextureFactory';

export interface BuildingAssembly {
  group: THREE.Group;
  colliders: Collider[];
  wendingtangInterior: WendingtangInteriorInfo;
}

export function buildAllCampusBuildings(textures: TextureFactory): BuildingAssembly {
  const group = new THREE.Group();
  group.name = 'AllCampusBuildings';
  const colliders: Collider[] = [];

  // 1. Hero Campus Gates (West Gate main entrance + East portal)
  const gates = buildCampusGates(textures);
  group.add(gates.group);
  colliders.push(...gates.colliders);

  // 2. Hero Wending Hall / Library (问鼎堂)
  const wendingtang = buildHeroWendingtang(textures);
  group.add(wendingtang.group);
  colliders.push(...wendingtang.colliders);

  // 3. Hero Student Activity Center (大学生活动中心)
  const activity = buildHeroActivityCenter(textures);
  group.add(activity.group);
  colliders.push(...activity.colliders);

  // 4. Hero Stadiums (West wavy-canopy stadium + East stadium + outdoor basketball courts)
  const stadiums = buildHeroStadiumsAndCourts(textures);
  group.add(stadiums.group);
  colliders.push(...stadiums.colliders);

  // 5. All 60+ real OSM extruded buildings (舒卷楼 double-courtyard, 观成/集贤/蔚云/抒望, 南北村公寓, 裕香/裕谷楼, etc.)
  const osmBuildings = buildOsmCampusBuildings(CAMPUS_BUILDINGS, textures);
  group.add(osmBuildings.group);
  colliders.push(...osmBuildings.colliders);

  return { group, colliders, wendingtangInterior: wendingtang.interior };
}
