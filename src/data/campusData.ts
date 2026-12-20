import osmRaw from './osm_campus.json';

export type Vec2 = [number, number];
export type Vec3 = [number, number, number];

export type AtmospherePresetId = 'sunset' | 'autumn' | 'dawn' | 'night';

export type BuildingStyle =
  | 'hero_wendingtang'
  | 'hero_activity'
  | 'academic'
  | 'academic_courtyard'
  | 'dorm'
  | 'dining'
  | 'sports_hall'
  | 'modern_tower'
  | 'utility';

export interface CampusBuildingData {
  id: number;
  name: string;
  displayName: string;
  style: BuildingStyle;
  height: number;
  floors: number;
  center: Vec2;
  area: number;
  angle: number; // Principal axis orientation in radians (in X-Z plane)
  outers: Vec2[][];
  inners: Vec2[][];
  isHero: boolean;
  skipGenericExtrude?: boolean;
  zone: string;
}

export interface WaterData {
  id: number;
  name: string;
  center: Vec2;
  outer: Vec2[];
  islands: Vec2[][];
}

export interface RoadPolyline {
  id: number;
  highway: string;
  name: string;
  width: number;
  points: Vec2[];
}

export interface LeisureArea {
  id: number;
  leisure: string;
  sport: string;
  name: string;
  center: Vec2;
  area: number;
  points: Vec2[];
}

export interface LandmarkInfo {
  id: string;
  name: string;
  englishName: string;
  tag: string;
  zone: string;
  beaconPos: Vec2;       // Standing beacon position (guaranteed walkable, clear of geometry)
  teleportPos: Vec3;     // Teleport spawn position
  teleportLookAt: Vec3;  // Initial look target after teleport
  color: string;
  builtYear: string;
  summary: string;
  story: string;
}

export interface AtmosphereConfig {
  id: AtmospherePresetId;
  label: string;
  subtitle: string;
  skyTop: string;
  skyMid: string;
  skyHorizon: string;
  skyBottom: string;
  sunColor: string;
  sunIntensity: number;
  sunPosition: Vec3;
  sunGlowColor: string;
  hemiSky: string;
  hemiGround: string;
  hemiIntensity: number;
  ambientColor: string;
  ambientIntensity: number;
  fogColor: string;
  fogDensity: number;
  exposure: number;
  windowEmissive: number;
  lampIntensity: number;
  starOpacity: number;
  waterDeep: string;
  waterShallow: string;
  waterSunSpec: string;
  isNight: boolean;
}

export type DebugViewId =
  | 'player'
  | 'gate'
  | 'library'
  | 'lake'
  | 'aerial'
  | 'activity'
  | 'shujuan'
  | 'stadium'
  | 'gta_crowd'
  | 'gta_phone'
  | 'combat_wheel'
  | 'vehicle_ginkgo'
  | 'yihai_swim'
  | 'bench_gate'
  | 'bench_library_indoor'
  | 'bench_ginkgo'
  | 'bench_yihai';

export interface DebugViewConfig {
  id: DebugViewId;
  label: string;
  position: Vec3;
  lookAt: Vec3;
  defaultAtmosphere?: AtmospherePresetId;
  cameraMode?: 'third_person' | 'first_person' | 'drone';
  orbitDistance?: number;
}

// Campus world bounds (1:1 real OSM metric coordinates around Pengjiaping Campus center)
export const CAMPUS_BOUNDS = {
  minX: -480,
  maxX: 680,
  minZ: -450,
  maxZ: 620,
};

// Principal campus ceremonial axis angle (West Gate -> Red Willow Plaza -> Wendingtang -> Activity Center)
export const CAMPUS_AXIS_ANGLE = Math.atan2(108.91, 282.16); // ~0.368 rad (+21.1 deg)

export const WEST_GATE_POS: Vec2 = [-335.64, -189.26];
export const EAST_PORTAL_POS: Vec2 = [558, 92];

// Keep the spawn and forward path between the two moving lanes through the west gate.
export const PLAYER_SPAWN: { position: Vec3; lookAt: Vec3 } = {
  position: [-366, 0, -199.56],
  lookAt: [-270, 7.5, -165.23],
};

// Raw OSM typing helpers
interface RawBuilding {
  id: number;
  type: 'way' | 'relation';
  name: string;
  building: string;
  levels: number | null;
  height?: number | null;
  center: Vec2;
  area: number;
  points?: Vec2[];
  outers?: Vec2[][];
  inners?: Vec2[][];
}

interface RawWater {
  id: number;
  name: string;
  center: Vec2;
  points?: Vec2[];
  outers?: Vec2[][];
  inners?: Vec2[][];
}

interface RawHighway {
  id: number;
  highway: string;
  name: string;
  points: Vec2[];
}

interface RawLeisure {
  id: number;
  leisure: string;
  sport: string;
  name: string;
  center: Vec2;
  area: number;
  points: Vec2[];
}

function computePrincipalAngle(pts: Vec2[]): number {
  if (!pts || pts.length < 2) return CAMPUS_AXIS_ANGLE;
  let bestLen = 0;
  let bestAngle = CAMPUS_AXIS_ANGLE;
  for (let i = 0; i < pts.length - 1; i++) {
    const dx = pts[i + 1][0] - pts[i][0];
    const dz = pts[i + 1][1] - pts[i][1];
    const len = Math.hypot(dx, dz);
    if (len > bestLen) {
      bestLen = len;
      bestAngle = Math.atan2(dz, dx);
    }
  }
  return bestAngle;
}

function isInsideCampusZone(x: number, z: number, name: string): boolean {
  // Exclude off-campus buildings west of Pengjiaping Rd or outside south/north edge
  if (x < -445 || x > 665 || z < -425 || z > 590) return false;
  // Exclude off-campus residential/commercial blocks far outside campus footprint
  if (name.includes('家属楼') && z > 580) return false;
  if (x > 575 && z > 240) return false; // off-campus large block id=409744723
  if (x < -460) return false;
  if (x > 410 && z > 500) return false;
  if (z < -410 && x < -260) return false;
  return true;
}

function classifyBuilding(raw: RawBuilding): {
  style: BuildingStyle;
  height: number;
  floors: number;
  displayName: string;
  isHero: boolean;
  skipGenericExtrude: boolean;
  zone: string;
} {
  const n = raw.name || '';
  const [cx, cz] = raw.center;

  // Stadium grandstand structure (replaced by HeroStadiumBuilder)
  if (raw.id === 443602424) {
    return {
      style: 'sports_hall',
      height: 14,
      floors: 3,
      displayName: '西区体育场看台',
      isHero: true,
      skipGenericExtrude: true,
      zone: '体育运动区',
    };
  }

  if (n === '问鼎堂') {
    return {
      style: 'hero_wendingtang',
      height: 29,
      floors: 6,
      displayName: '问鼎堂（图书馆）',
      isHero: true,
      skipGenericExtrude: true,
      zone: '中心图书馆区',
    };
  }

  if (n === '大学生活动中心') {
    return {
      style: 'hero_activity',
      height: 21,
      floors: 4,
      displayName: '大学生活动中心',
      isHero: true,
      skipGenericExtrude: true,
      zone: '文化活动区',
    };
  }

  if (n === '舒卷楼') {
    return {
      style: 'academic_courtyard',
      height: 22.5,
      floors: 5,
      displayName: '舒卷楼（东区教学群）',
      isHero: false,
      skipGenericExtrude: false,
      zone: '东区教学区',
    };
  }

  if (['观成楼', '集贤楼', '蔚云楼', '抒望楼'].includes(n)) {
    const isNorth = n === '蔚云楼' || n === '抒望楼';
    return {
      style: 'academic_courtyard',
      height: isNorth ? 23.5 : 21.5,
      floors: isNorth ? 6 : 5,
      displayName: n,
      isHero: false,
      skipGenericExtrude: false,
      zone: isNorth ? '北翼教学区' : '核心教学区',
    };
  }

  if (['石化楼', '田家炳科学实验楼', '文理楼', '机电楼', '格致楼', '敦雅楼'].includes(n)) {
    return {
      style: 'academic',
      height: 20.5,
      floors: 5,
      displayName: n,
      isHero: false,
      skipGenericExtrude: false,
      zone: n === '敦雅楼' ? '东区教学区' : '学院楼群',
    };
  }

  if (n === '裕香楼' || n === '裕谷楼' || n === '综合服务中心') {
    return {
      style: 'dining',
      height: 14.5,
      floors: 3,
      displayName:
        n === '裕香楼'
          ? '裕香楼（南村餐厅）'
          : n === '裕谷楼'
            ? '裕谷楼（北村餐厅）'
            : '东区综合服务中心',
      isHero: false,
      skipGenericExtrude: false,
      zone: n === '裕谷楼' ? '北村生活区' : '南村生活区',
    };
  }

  if (n === '体育训练馆') {
    return {
      style: 'sports_hall',
      height: 16.5,
      floors: 3,
      displayName: '体育训练馆',
      isHero: false,
      skipGenericExtrude: false,
      zone: '北村运动区',
    };
  }

  if (n === '延英楼') {
    return {
      style: 'modern_tower',
      height: 44,
      floors: 13,
      displayName: '延英楼（国际教育学院）',
      isHero: false,
      skipGenericExtrude: false,
      zone: '南翼国际教育区',
    };
  }

  // North/South Village Dormitories A-H and East 1-5号学生公寓
  if (/^[A-H]$/.test(n) || n.includes('学生公寓')) {
    const isNorth = cz < 0 && !n.includes('4号') && !n.includes('5号');
    const prefix = /^[A-H]$/.test(n) ? (cz < 0 ? `北村公寓 ${n} 栋` : `南村公寓 ${n} 栋`) : n;
    return {
      style: 'dorm',
      height: 21,
      floors: 6,
      displayName: prefix,
      isHero: false,
      skipGenericExtrude: false,
      zone: cx > 300 ? '东区公寓区' : isNorth ? '北村生活区' : '南村生活区',
    };
  }

  if (n.includes('家属楼')) {
    return {
      style: 'modern_tower',
      height: 26,
      floors: 8,
      displayName: n,
      isHero: false,
      skipGenericExtrude: false,
      zone: '东侧生活区',
    };
  }

  // Remaining campus support buildings (锅炉房, 洗浴中心, 北村综合楼, unnamed campus halls)
  return {
    style: raw.area > 1200 ? 'academic' : 'utility',
    height: raw.area > 1200 ? 17 : 10.5,
    floors: raw.area > 1200 ? 4 : 2,
    displayName: n || '校园配套建筑',
    isHero: false,
    skipGenericExtrude: false,
    zone: cz < 0 ? '北区校园' : '南区校园',
  };
}

// Parse OSM buildings
const rawBuildings = (osmRaw.buildings || []) as unknown as RawBuilding[];
export const CAMPUS_BUILDINGS: CampusBuildingData[] = rawBuildings
  .filter((b) => {
    if (!b.center) return false;
    if (!isInsideCampusZone(b.center[0], b.center[1], b.name || '')) return false;
    // Skip tiny sheds < 180m2 unless explicitly named
    if (b.area < 180 && !b.name) return false;
    return true;
  })
  .map((b) => {
    const outers: Vec2[][] = b.outers && b.outers.length > 0 ? b.outers : b.points ? [b.points] : [];
    const inners: Vec2[][] = b.inners || [];
    const cls = classifyBuilding(b);
    return {
      id: b.id,
      name: b.name || '',
      displayName: cls.displayName,
      style: cls.style,
      height: cls.height,
      floors: cls.floors,
      center: b.center,
      area: b.area,
      angle: computePrincipalAngle(outers[0] || []),
      outers,
      inners,
      isHero: cls.isHero,
      skipGenericExtrude: cls.skipGenericExtrude,
      zone: cls.zone,
    };
  });

// Parse Yihai Lake from OSM
const rawWater = ((osmRaw.waters || []) as unknown as RawWater[])[0];
export const YIHAI_LAKE: WaterData = {
  id: rawWater?.id || 6132194,
  name: '宜海',
  center: rawWater?.center || [-318.93, 250.87],
  outer: rawWater?.outers?.[0] || rawWater?.points || [],
  islands: rawWater?.inners || [],
};

// Parse OSM Campus Roads
function roadWidthForType(hw: string): number {
  switch (hw) {
    case 'secondary':
      return 16;
    case 'tertiary':
      return 12;
    case 'residential':
      return 9.5;
    case 'living_street':
      return 8.5;
    case 'service':
      return 7.2;
    case 'pedestrian':
      return 10;
    case 'footway':
    case 'path':
      return 3.8;
    default:
      return 6.5;
  }
}

const rawHighways = (osmRaw.highways || []) as unknown as RawHighway[];
export const CAMPUS_ROADS: RoadPolyline[] = rawHighways
  .filter((h) => {
    if (!h.points || h.points.length < 2) return false;
    if (h.highway === 'construction') return false;
    return h.points.some(
      (p) =>
        p[0] >= CAMPUS_BOUNDS.minX - 60 &&
        p[0] <= CAMPUS_BOUNDS.maxX + 40 &&
        p[1] >= CAMPUS_BOUNDS.minZ - 60 &&
        p[1] <= CAMPUS_BOUNDS.maxZ + 40
    );
  })
  .map((h) => ({
    id: h.id,
    highway: h.highway,
    name: h.name || '',
    width: roadWidthForType(h.highway),
    points: h.points,
  }));

// Parse OSM Leisure (stadium pitches, basketball courts, parks)
const rawLeisure = (osmRaw.leisure || []) as unknown as RawLeisure[];
export const CAMPUS_LEISURE: LeisureArea[] = rawLeisure.filter(
  (l) =>
    l.points &&
    l.points.length >= 3 &&
    l.center[0] >= CAMPUS_BOUNDS.minX &&
    l.center[0] <= CAMPUS_BOUNDS.maxX &&
    l.center[1] >= CAMPUS_BOUNDS.minZ &&
    l.center[1] <= CAMPUS_BOUNDS.maxZ
);

export const WEST_STADIUM_PITCH = CAMPUS_LEISURE.find((l) => l.id === 409744636);
export const EAST_STADIUM_PITCH = CAMPUS_LEISURE.find((l) => l.id === 409744637);
export const BASKETBALL_COURTS = CAMPUS_LEISURE.filter(
  (l) => l.leisure === 'pitch' && l.sport === 'basketball' && l.area < 1000
);

// 8 Iconic Check-in Landmarks (exact walkable plaza positions in front of each landmark)
export const LANDMARKS: LandmarkInfo[] = [
  {
    id: 'west_gate',
    name: '彭家坪校区西门',
    englishName: 'Pengjiaping West Gate',
    tag: '礼仪主入口',
    zone: '西门礼仪广场',
    beaconPos: [-322, -172],
    teleportPos: PLAYER_SPAWN.position,
    teleportLookAt: PLAYER_SPAWN.lookAt,
    color: '#F59E0B',
    builtYear: '2006年落成',
    summary: '彭家坪校区标志性双斜塔砂岩主校门，进门即见红柳广场与问鼎堂礼仪中轴。',
    story:
      '双侧内倾式梯形门塔以暖砂岩石材构筑，象征西北工科院校刚毅厚重的精神品格。门额之上鎏金校名熠熠生辉，清晨朝阳与黄昏落日在此拉出绵长光影，是无数兰理工学子入学报到与毕业合影的第一帧记忆。',
  },
  {
    id: 'wendingtang',
    name: '问鼎堂（图书馆）',
    englishName: 'Wending Hall · Library',
    tag: '校园视觉核心',
    zone: '中心图书馆区',
    beaconPos: [-144, -124],
    teleportPos: [-176, 1.75, -127],
    teleportLookAt: [-54, 15, -80],
    color: '#38BDF8',
    builtYear: '彭家坪地标中枢',
    summary: '对称三段式现代古典图书馆，前庭矗立通高古铜浮雕主题柱，夜间阅览室温暖通透。',
    story:
      '“问鼎堂”取义“求索真知、勇攀高峰”，坐落于西门至红柳广场礼仪轴线的视觉制高点。浅暖灰石材立面配以大尺度蓝灰玻璃幕墙与青碧色阶梯栏杆，前庭古铜浮雕柱镌刻理工薪火，每逢考试季夜晚灯火如昼，成为校园最温暖的灯塔。',
  },
  {
    id: 'yihai',
    name: '宜海（宜海清韵）',
    englishName: 'Yihai Lake',
    tag: '中心景观湖',
    zone: '宜海景观区',
    beaconPos: [-268, 217],
    teleportPos: [-264, 1.75, 200],
    teleportLookAt: [-325, 3, 255],
    color: '#2DD4BF',
    builtYear: '校园生态绿心',
    summary: '占地逾万平方米的自然曲面景观湖，湖心绿岛、石拱桥、亲水木栈道与岸周垂柳相映成趣。',
    story:
      '西北干旱高原上难得的灵动水景，湖畔石灯刻有“宜海清韵”四字。春夏垂柳依依拂水，深秋倒映红砖教学楼与漫天金霞。课余漫步亲水木栈道与石拱桥，听风吹柳丝，是彭家坪校区最具诗意的慢生活角落。',
  },
  {
    id: 'guancheng',
    name: '观成楼 & 红柳广场',
    englishName: 'Guancheng Hall & Red Willow Plaza',
    tag: '核心教学区',
    zone: '核心教学区',
    beaconPos: [-238, -110],
    teleportPos: [-252, 1.75, -138],
    teleportLookAt: [-216, 12, -45],
    color: '#FB7185',
    builtYear: '核心学院教学群',
    summary: '暖陶土红砖与灰白混凝土框架交织的围合式学院楼，紧邻红柳广场林荫中轴。',
    story:
      '校名“观成”源自《易经》“观乎人文，以化成天下”。红砖外立面、两层通高玻璃门厅与悬挑混凝土阳台勾勒出鲜明的工科校园美学；广场以扎根戈壁、坚韧不拔的“红柳精神”命名，凝聚着兰州理工大学百余年育人传统。',
  },
  {
    id: 'weiyun_ginkgo',
    name: '蔚云楼 & 银杏林',
    englishName: 'Weiyun Hall & Ginkgo Grove',
    tag: '深秋金色盛景',
    zone: '银杏林与北翼教学区',
    beaconPos: [-25, -268],
    teleportPos: [4, 1.75, -242],
    teleportLookAt: [-72, 11, -355],
    color: '#FBBF24',
    builtYear: '西北秋色名片',
    summary: '笔直行列式刷白树干银杏林与蔚云楼竖向玻璃立面交错，深秋铺就满地碎金。',
    story:
      '每年十月下旬至十一月初，兰州高爽晴空下，蔚云楼与北村公寓间的银杏林便化作金色海洋。刷白的树干整齐延伸，阳光斜穿扇形金叶在地面投下斑驳长影，吸引全校师生前来定格西北校园最浪漫的秋日瞬间。',
  },
  {
    id: 'activity_center',
    name: '大学生活动中心',
    englishName: 'Student Activity Center',
    tag: '红色现代地标',
    zone: '文化活动区',
    beaconPos: [148, -6],
    teleportPos: [118, 1.75, -20],
    teleportLookAt: [223, 12, 21],
    color: '#F97316',
    builtYear: '现代文化新中枢',
    summary: '深陶土红不对称几何斜顶建筑，配以深蓝玻璃中庭与开阔演出前广场。',
    story:
      '坐落于问鼎堂东侧中轴延长线上，以强烈雕塑感的折面体块打破传统对称布局。内部承载大型文艺汇演、学术报告、社团嘉年华与创新创业路演，是彭家坪校区最具青春活力的文化地标。',
  },
  {
    id: 'shujuanlou',
    name: '舒卷楼教学楼群',
    englishName: 'Shujuan Complex',
    tag: '双内天井连廊楼群',
    zone: '东区教学区',
    beaconPos: [425, 42],
    teleportPos: [392, 1.75, 28],
    teleportLookAt: [488, 12, 59],
    color: '#A78BFA',
    builtYear: '东区大型综合教学群',
    summary: '宏大的双内天井围合连廊式教学综合体，集公共教室、智慧课堂与专业实验室于一体。',
    story:
      '楼名“舒卷”取“去留无意，望天上云卷云舒”的从容治学气度。东西合围的双天井格局在寒风凛冽的西北冬日形成避风微气候，连廊四通八达，课间铃响时数千名学子穿行其中，书声琅琅。',
  },
  {
    id: 'stadium',
    name: '西区标准田径场',
    englishName: 'West Campus Track & Stadium',
    tag: '波浪挑檐看台',
    zone: '体育运动区',
    beaconPos: [-202, 260],
    teleportPos: [-210, 1.75, 245],
    teleportLookAt: [-185, 8, 345],
    color: '#34D399',
    builtYear: '运动活力主场',
    summary: '标准 400 米红塑胶跑道与绿茵足球场，西侧毗邻宜海，建有波浪多拱悬挑白色看台。',
    story:
      '傍晚时分，黄昏斜阳洒满红色跑道与绿茵场，西侧波浪形悬挑白色看台如展翅白鸥。田径运动会、校园足球联赛与夜跑荧光在这里交替上演，高杆球场灯点亮夜晚，见证青春挥洒汗水的每一刻。',
  },
];

// Extra quick-teleport destinations (also included in M menu)
export const EXTRA_TELEPORTS = [
  {
    id: 'wending_lobby',
    name: '问鼎堂 1F 挑高中庭',
    tag: '室内探索 · 李老师',
    teleportPos: [-54.4, 1.65, -80.7] as Vec3,
    teleportLookAt: [-34, 4.6, -72.8] as Vec3,
  },
  {
    id: 'wending_3f',
    name: '问鼎堂 3F 全景阅览廊',
    tag: '电梯直达 · 书架区',
    teleportPos: [-46, 11.15, -74] as Vec3,
    teleportLookAt: [-75, 11, -88] as Vec3,
  },
  {
    id: 'yuxianglou',
    name: '裕香楼（南村餐厅）',
    tag: '校园美食',
    teleportPos: [14, 1.75, 58] as Vec3,
    teleportLookAt: [60, 8, 66] as Vec3,
  },
  {
    id: 'north_dorms',
    name: '北村公寓 & 篮球场',
    tag: '北村生活区',
    teleportPos: [298, 1.75, -190] as Vec3,
    teleportLookAt: [215, 12, -225] as Vec3,
  },
];

// 4 Cinematic Atmosphere Presets
export const ATMOSPHERE_PRESETS: Record<AtmospherePresetId, AtmosphereConfig> = {
  sunset: {
    id: 'sunset',
    label: '黄昏大片',
    subtitle: '物理晚霞 · 电影长影',
    skyTop: '#2E4878',
    skyMid: '#BA655A',
    skyHorizon: '#FFAA5E',
    skyBottom: '#7E5042',
    sunColor: '#FFA452',
    sunIntensity: 3.1,
    sunPosition: [-125, 42, -520],
    sunGlowColor: '#FFCE85',
    hemiSky: '#F0A472',
    hemiGround: '#5A463B',
    hemiIntensity: 0.92,
    ambientColor: '#7A5D66',
    ambientIntensity: 0.36,
    fogColor: '#C47D5C',
    fogDensity: 0.00046,
    exposure: 0.58,
    windowEmissive: 0.45,
    lampIntensity: 0.78,
    starOpacity: 0.04,
    waterDeep: '#1B3042',
    waterShallow: '#485258',
    waterSunSpec: '#FFB868',
    isNight: false,
  },
  autumn: {
    id: 'autumn',
    label: '兰州秋日晴空',
    subtitle: '高通透蓝天 · 金黄银杏',
    skyTop: '#1658B8',
    skyMid: '#4E94E2',
    skyHorizon: '#C7E3FA',
    skyBottom: '#93A6B2',
    sunColor: '#FFF2DC',
    sunIntensity: 3.2,
    sunPosition: [-260, 390, 280],
    sunGlowColor: '#FFF8DF',
    hemiSky: '#98C4F2',
    hemiGround: '#6B5E4E',
    hemiIntensity: 0.76,
    ambientColor: '#7C9EC2',
    ambientIntensity: 0.24,
    fogColor: '#B5CEE8',
    fogDensity: 0.00032,
    exposure: 0.62,
    windowEmissive: 0.0,
    lampIntensity: 0.0,
    starOpacity: 0.0,
    waterDeep: '#1A4860',
    waterShallow: '#326A78',
    waterSunSpec: '#FFF5D8',
    isNight: false,
  },
  dawn: {
    id: 'dawn',
    label: '清晨薄雾',
    subtitle: '冷暖交织 · 晨光微雾',
    skyTop: '#314C78',
    skyMid: '#7C8EB2',
    skyHorizon: '#F2C6A4',
    skyBottom: '#8C8B94',
    sunColor: '#FFD0A0',
    sunIntensity: 2.35,
    sunPosition: [460, 95, -180],
    sunGlowColor: '#FFE0BA',
    hemiSky: '#B2C4DE',
    hemiGround: '#5C5960',
    hemiIntensity: 0.76,
    ambientColor: '#8496B2',
    ambientIntensity: 0.32,
    fogColor: '#C8B8B4',
    fogDensity: 0.00088,
    exposure: 0.58,
    windowEmissive: 0.14,
    lampIntensity: 0.28,
    starOpacity: 0.0,
    waterDeep: '#243F52',
    waterShallow: '#4E6D78',
    waterSunSpec: '#FFDCBA',
    isNight: false,
  },
  night: {
    id: 'night',
    label: '璀璨校园夜',
    subtitle: '星空穹顶 · 温暖灯火',
    skyTop: '#060D20',
    skyMid: '#102042',
    skyHorizon: '#233866',
    skyBottom: '#0E172B',
    sunColor: '#98B8F5',
    sunIntensity: 0.72,
    sunPosition: [260, 320, -340],
    sunGlowColor: '#CCE0FF',
    hemiSky: '#344E82',
    hemiGround: '#182032',
    hemiIntensity: 0.74,
    ambientColor: '#273A60',
    ambientIntensity: 0.42,
    fogColor: '#101B36',
    fogDensity: 0.0005,
    exposure: 0.94,
    windowEmissive: 1.15,
    lampIntensity: 1.45,
    starOpacity: 1.0,
    waterDeep: '#091529',
    waterShallow: '#162A48',
    waterSunSpec: '#FFCC82',
    isNight: true,
  },
};

export const ATMOSPHERE_LIST: AtmospherePresetId[] = ['sunset', 'autumn', 'dawn', 'night'];

// Debug camera presets for automated visual inspection (v2 Technical Art QA)
export const DEBUG_VIEWS: Record<DebugViewId, DebugViewConfig> = {
  player: {
    id: 'player',
    label: '① 第三人称人物背影（主校门大道）',
    position: PLAYER_SPAWN.position,
    lookAt: PLAYER_SPAWN.lookAt,
    defaultAtmosphere: 'sunset',
    cameraMode: 'third_person',
    orbitDistance: 4.5,
  },
  gate: {
    id: 'gate',
    label: '彭家坪校区西门入口平视',
    position: [-382, 5.4, -207],
    lookAt: [-270, 9.5, -163],
    defaultAtmosphere: 'sunset',
    cameraMode: 'drone',
  },
  library: {
    id: 'library',
    label: '② 问鼎堂近景仰拍 / ④ 夜景',
    position: [-156, 4.4, -120],
    lookAt: [-54, 15.8, -80],
    defaultAtmosphere: 'sunset',
    cameraMode: 'drone',
  },
  lake: {
    id: 'lake',
    label: '③ 宜海湖畔黄昏实时倒影',
    position: [-352, 7.2, 284],
    lookAt: [-175, 11.5, 86],
    defaultAtmosphere: 'sunset',
    cameraMode: 'drone',
  },
  aerial: {
    id: 'aerial',
    label: '全校无人机高空鸟瞰',
    position: [-545, 318, 425],
    lookAt: [45, 0, -18],
    defaultAtmosphere: 'autumn',
    cameraMode: 'drone',
  },
  activity: {
    id: 'activity',
    label: '大学生活动中心',
    position: [122, 12, -24],
    lookAt: [223, 11, 21],
    defaultAtmosphere: 'sunset',
    cameraMode: 'drone',
  },
  shujuan: {
    id: 'shujuan',
    label: '舒卷楼双天井教学群',
    position: [375, 42, -15],
    lookAt: [488, 10, 59],
    defaultAtmosphere: 'autumn',
    cameraMode: 'drone',
  },
  stadium: {
    id: 'stadium',
    label: '西区田径场与波浪看台',
    position: [-95, 28, 395],
    lookAt: [-210, 8, 330],
    defaultAtmosphere: 'sunset',
    cameraMode: 'drone',
  },
  gta_crowd: {
    id: 'gta_crowd',
    label: 'v3① 主干道 NPC 群像 + GTA 聚焦菜单与字幕',
    position: [-331, 0, -188.5],
    lookAt: [-265, 3.2, -162],
    defaultAtmosphere: 'sunset',
    cameraMode: 'third_person',
    orbitDistance: 4.9,
  },
  gta_phone: {
    id: 'gta_phone',
    label: 'v3② 右下角校园智能手机 + 活生生的 3D 校园',
    position: [-184, 0, -124],
    lookAt: [-64, 12.0, -82],
    defaultAtmosphere: 'sunset',
    cameraMode: 'third_person',
    orbitDistance: 5.0,
  },
  combat_wheel: {
    id: 'combat_wheel',
    label: 'v3③ 田径场格斗对峙 + Tab 子弹时间轮盘 + 围观路人',
    position: [-185, 0, 341],
    lookAt: [-176, 1.6, 338],
    defaultAtmosphere: 'sunset',
    cameraMode: 'third_person',
    orbitDistance: 5.2,
  },
  vehicle_ginkgo: {
    id: 'vehicle_ginkgo',
    label: 'v3④ 驾驶载具穿行深秋银杏林动态视角',
    position: [-10, 0, -234],
    lookAt: [38, 2.2, -234],
    defaultAtmosphere: 'sunset',
    cameraMode: 'third_person',
    orbitDistance: 6.4,
  },
  yihai_swim: {
    id: 'yihai_swim',
    label: 'v3⑤ 宜海湖自由游泳与水面涟漪 + 远景问鼎堂倒影',
    position: [-302, -1.5, 246],
    lookAt: [-145, 8.5, 45],
    defaultAtmosphere: 'sunset',
    cameraMode: 'third_person',
    orbitDistance: 5.4,
  },
  bench_gate: {
    id: 'bench_gate',
    label: '性能基准① 主校门大道人流',
    position: [-331, 0, -188.5],
    lookAt: [-265, 3.2, -162],
    defaultAtmosphere: 'sunset',
    cameraMode: 'third_person',
    orbitDistance: 4.9,
  },
  bench_library_indoor: {
    id: 'bench_library_indoor',
    label: '性能基准② 问鼎堂 1F 室内挑高中庭',
    position: [-54.4, 1.65, -80.7],
    lookAt: [-34, 4.6, -72.8],
    defaultAtmosphere: 'sunset',
    cameraMode: 'third_person',
    orbitDistance: 3.8,
  },
  bench_ginkgo: {
    id: 'bench_ginkgo',
    label: '性能基准③ 深秋银杏林深处',
    position: [-12, 0, -237.8],
    lookAt: [42, 3.4, -237.8],
    defaultAtmosphere: 'sunset',
    cameraMode: 'third_person',
    orbitDistance: 5.4,
  },
  bench_yihai: {
    id: 'bench_yihai',
    label: '性能基准④ 宜海湖畔倒影机位',
    position: [-285, 0.28, 245],
    lookAt: [-215, 8.5, 118],
    defaultAtmosphere: 'sunset',
    cameraMode: 'third_person',
    orbitDistance: 5.2,
  },
};

// Zone detection based on player (x, z)
export function getZoneNameAt(x: number, z: number): string {
  if (Math.hypot(x - WEST_GATE_POS[0], z - WEST_GATE_POS[1]) < 65) return '彭家坪校区西门';
  if (Math.hypot(x - -214, z - -143) < 75) return '红柳广场 · 礼仪中轴';
  if (Math.hypot(x - -53, z - -80) < 95) return '问鼎堂（图书馆）';
  if (Math.hypot(x - YIHAI_LAKE.center[0], z - YIHAI_LAKE.center[1]) < 105) return '宜海景观湖区';
  if (Math.hypot(x - -183, z - 343) < 105) return '西区标准田径场';
  if (Math.hypot(x - 223, z - 21) < 95) return '大学生活动中心';
  if (Math.hypot(x - 488, z - 59) < 105) return '舒卷楼教学群';
  if (Math.hypot(x - 343, z - 309) < 115) return '东区田径场';
  if (Math.hypot(x - 10, z - -255) < 85) return '银杏林大道';
  if (x > 100 && x < 340 && z < -100) return '北村生活与公寓区';
  if (x > 330 && z < -120) return '北村篮球场与运动区';
  if (x > -70 && x < 160 && z > 35 && z < 320) return '南村生活与裕香楼区';
  if (x < -120 && z < -250) return '北翼教学区（蔚云/抒望/石化）';
  if (x < -170 && z > -100 && z < 200) return '核心学院区（观成/文理/格致）';
  if (x > 250 && z > 360) return '东区学生公寓区';
  return '彭家坪校区漫游区';
}
