# 彭家坪校园漫游

[**电脑浏览器直接试玩**](https://weihao-fang.github.io/pengjiaping-campus-3d/)　·　[看 32 秒宣传片](https://weihao-fang.github.io/pengjiaping-campus-3d/trailer/)　·　[下载离线版](https://github.com/weihao-fang/pengjiaping-campus-3d/releases/download/v1.0.0/pengjiaping-play.zip)　·　[发布文案](docs/发布文案.md)

[![彭家坪校园漫游 · 点击播放宣传片](docs/cover.jpg)](https://weihao-fang.github.io/pengjiaping-campus-3d/trailer/)

下课了，从兰州理工大学彭家坪校区西门出发。骑车穿过银杏林，进问鼎堂坐一趟电梯，再去宜海看日落。也可以换上滑板，去田径场找阿杰打场擂台。

这是个人制作的非官方 3D 校园游戏。场景经过艺术化处理，人物和情节均为虚构。建议在支持 WebGL 2 的电脑浏览器中使用键盘和鼠标。进入后点击画面，按 **WASD** 移动，靠近单车按 **F**，按 **M** 打开传送，按 **R** 回西门。

基于 Vite、React、TypeScript 和 Three.js。校园地图保留了校门、问鼎堂室内和电梯、银杏林、宜海、宿舍区与运动场。源码和网页都使用内置学生。

## 下载和分享

在 [GitHub Releases](https://github.com/weihao-fang/pengjiaping-campus-3d/releases/latest) 下载 `pengjiaping-play.zip`，全部解压，使用 Chrome 或 Edge 打开 `彭家坪校园漫游.html`。无需安装 Node.js，可以离线漫游。发布页还提供 [1080p 宣传片](https://github.com/weihao-fang/pengjiaping-campus-3d/releases/download/v1.0.0/pengjiaping-trailer.mp4)、[封面](docs/cover.jpg)和源码压缩包。

## 从源码启动

建议使用 Node.js 22，按锁文件安装依赖 `npm ci`。开发时运行 `npm run dev`，在浏览器中打开终端给出的本机地址。检查和试玩生产版可用以下命令。

```powershell
npx tsc --noEmit
npm run build
npm run preview
```

在固定的主机名和端口上试玩可复用浏览器中的本地设置。进入游戏前会准备默认照片、材质和首帧。默认开启「均衡推荐」和「稳帧」。按 `F3` 查看或收起性能面板，上面显示最近 3 秒的平均帧率和 P95 帧耗时。P95 为 33 毫秒意味着 95% 的帧用时不超过约 33 毫秒。

## 操作

| 场景 | 按键与效果 |
| --- | --- |
| 步行 | WASD 移动，Shift 疾跑，Space 跳跃或翻越，E 互动、打卡、坐下或乘电梯，G 打开动作轮盘 |
| 视角 | 移动鼠标观察，滚轮调节第三人称距离，V 切换第三人称、第一人称、无人机。无人机 Q 降低，E 或 Space 升高 |
| 手机和传送 | ↑ 或 B 打开手机，WASD 慢走，B、F 或 Esc 收起。M 打开传送。对着可交互角色按住右键，用 1～4 选择菜单项 |
| 格斗 | 按住 Tab 选徒手并松开，连续点击左键打出刺拳、后手直拳、摆拳、上勾拳。按住左键约 0.32 秒听到提示后松开可蓄力破防 |
| 田径场擂台 | 步行时靠近阿杰，徒手按住右键，再按 4 开赛。离开开赛点 28 米会退出比赛 |
| 防守 | 战斗中按住右键锁定附近目标，按住 Q 格挡，来拳前约 0.22 秒内按 Q 触发弹反和快反 |
| 闪避 | Ctrl 或 Alt 前滚，搭配 A 或 D 侧滚，搭配 S 后撤。迎着来拳时机闪避可触发短暂慢动作 |
| 上下车与拦停 | 步行靠近停放车辆或速度不超过 6 米/秒的车辆，距离中心 3.8 米内按 F。自动接近和上车时可按 F、Esc 或重新按 WASD 中断。驾驶中 F 下车 |
| 通用驾驶 | W 前进，S 减速，除滑板外停稳后可倒车。A/D 转向，Shift 加速，V 切换车内或追尾视角 |
| 共享单车 | Shift 站立摇车，H 车铃 |
| 小电驴 | H 电喇叭，L 切灯。快速转向时车身压弯 |
| 街头滑板 | W 蹬地，松开后滑行，S 减速，Space 豚跳越过低矮障碍 |
| 观光摆渡车、通勤车 | Space 手刹漂移，H 鸣笛，L 循环切换自动、近光、远光和关闭。通勤车低速或停车时 Z/X 独立开关左右门 |
| 游泳和脱困 | 入水自动游泳，WASD 划水，Shift 冲刺，靠岸按 Space 爬出。R 中断当前动作并回到西门，单击画面重新锁定鼠标。输入框内先按 Esc 退出编辑 |

接管有人驾驶的载具会引起目击者和原车主反应。部分车主会追上来拉人下车。空车不会触发夺车警报。从无星状态接管有人车辆会引来 1～2 星关注。进入问鼎堂、银杏林或甩开巡逻员视线，连续保持约 15 秒可消星。

## 真人照片与角色模型

- **游戏内**　按 B 或 ↑ →「角色形象」→ 选择玩家或 12 位核心 NPC →「上传真人照片贴膜」。支持 JPG、PNG、WebP。使用有权使用的正脸近照，眼睛水平、光线均匀，避免遮挡五官。微调上下、左右、缩放和冷暖，拖动预览旋转，双击回正，点「保存形象」。
- **保存与恢复**　保存到该浏览器当前站点的 IndexedDB。游戏内上传不会发送照片到服务器。切换浏览器或端口会使用另一份存储，清除站点数据会丢失本地设置。「恢复默认」清除当前角色的本地替换，优先回到静态配置。
- **静态配置**　照片放在 [public/textures/faces/](public/textures/faces/)，修改 [faces.json](public/textures/faces/faces.json) 中对应的值，例如将 `"player": null` 改为 `"player": "player_face.jpg"`，将 `"npc_linxi": null` 改为 `"npc_linxi": "linxi.png"`。保留其他键，文件名大小写须一致。使用生产版时重新构建。此目录随站点公开发布，私照宜使用游戏内上传。
- **外部骨骼**　默认显示可贴脸的内置学生。公开版不附带外部模型。可将有权使用的人形 GLB 放到 `public/models/player.glb`，重新启动开发服务或重新构建，在网址末尾加 `?avatar=glb`。优先使用自带的基础动画，按常见骨骼名称映射上身和格斗动作。外部模型的骨骼命名、绑定姿势和面部 UV 会影响适配。配置玩家照片后会使用内置人形以保证贴图位置正确。

- **可选对话接口**　游戏可以直接游玩。若自行在游戏手机中填写外部对话接口和密钥，配置会保存在当前浏览器的本地存储中，发起对话时会向指定服务发送请求。请勿在公用电脑上保存密钥。

## 画质与帧率

智能稳帧以 60 帧为目标。持续掉帧时逐级降低场景分辨率、远处人群和落叶数量，稳定一段时间再恢复。均衡档的智能模式将输出像素总量控制在约 1440×810 以内，阴影图为 1280²，最忙时按 62% 线性比例绘制三维场景。文字和操作界面保留浏览器分辨率。关闭稳帧可恢复该档默认分辨率和 2048² 阴影。极速档省略后期处理，极致档保留全套光照和环境遮蔽。

## 实现位置

| 功能 | 主要文件 |
| --- | --- |
| 角色和照片 | `src/character/Humanoid.ts`、`Fabric.ts`、`FaceMotion.ts`、`FaceTextureCompositor.ts`、`FaceLibrary.ts`、`FacePreview.ts`、`src/ui/gta/FaceEditor.tsx` |
| 动画和格斗 | `src/animation/HumanoidAnimator.ts`、`StrikeMotion.ts`、`GlbRetargeter.ts`、`src/combat/CombatSystem.ts` |
| 载具和夺车 | `src/vehicles/BaseVehicle.ts`、`VehicleModels.ts`、`TrafficLane.ts`、`VehicleHijackSystem.ts`、`src/sandbox/VehicleManager.ts` |
| 角色反应与追截 | `src/npc/NpcCharacters.ts`、`NpcPopulationManager.ts`、`WantedSystem.ts` |
| 稳帧 | `src/core/PerformanceGovernor.ts`、`src/scene/PostProcessingManager.ts`、`src/scene/CampusApp.ts` |

## 机位与调试

追加以下参数可直接进入场景，便于比较画面和帧率。

- `?debugView=player&time=sunset&quality=balanced` 西门，按住 Shift + W 向前跑
- `?debugView=vehicle_ginkgo&time=sunset&quality=balanced` 银杏林驾驶，按住 W 加速
- `?debugView=bench_ginkgo&time=sunset&quality=balanced` 银杏林步行
- `?debugView=bench_library_indoor&time=autumn&quality=balanced` 问鼎堂一楼
- `?debugView=bench_yihai&time=sunset&quality=balanced` 宜海倒影
- `?debugView=gta_crowd&time=sunset&quality=balanced` 西门人群
- `?debugView=aerial&time=autumn&quality=ultra` 全校航拍

控制台可通过 `window.__CAMPUS_DEBUG__` 调用 `setView`、`setAtmosphere`、`setQuality`、`setCameraMode`、`teleport`、`listViews` 和 `getStats`。

## 素材与数据

地图数据 © [OpenStreetMap 贡献者](https://www.openstreetmap.org/copyright)，按 ODbL 1.0 提供。仓库附有[处理后的地图](src/data/osm_campus.json)、[数据脚本](scripts/fetch_osm.mjs)和[第三方许可说明](public/NOTICE.txt)。[默认头像图集](public/textures/faces/students.png)由 ImageGen 生成，包含六张虚构的成年人面孔。

## 开发机帧率记录

发布前在本机生产预览页复测约 24 秒，模拟 125% 缩放。骑车、格斗、跑动和问鼎堂换层全程平均 58.4 帧，最慢一秒 43 帧，P95 为 16.8 毫秒，最长一帧 99.8 毫秒。首次加载 12.7 秒。

以下为开发阶段的历史采样，仅供参考，实际表现取决于显卡、浏览器和分辨率。八个分场景采样早于湖区预加载调整。测试使用 Windows 电脑，AMD Radeon Vega 8，60 Hz。测试使用本机 Chrome 无头模式和默认显卡设置，确认 WebGL 使用硬件 D3D11。显示区域为 1920×1080，使用「均衡推荐」和稳帧，三维场景分辨率随负载调整。按浏览器动画帧回调间隔统计，最慢一秒取所有约一秒滑动窗口中的最低帧率。最长帧用于检查短时卡顿。后台负载、其他显卡和画质档位会影响结果。

| 测试场景 | 平均帧率 | 最慢一秒 | P95 帧耗时（毫秒） | 最长帧（毫秒） |
| --- | ---: | ---: | ---: | ---: |
| 连续跑图与转视角，123.5 秒 | 58.0 | 44.3 | 16.8 | 100.0 |
| 进场后连续操作，模拟 125% 缩放 | 58.2 | 45.0 | 16.8 | 83.2 |
| 进场后连续操作，模拟 100% 缩放 | 58.3 | 41.0 | 16.8 | 133.2 |
| 西门 | 56.3 | 46.0 | 33.2 | 66.6 |
| 西门起跑 | 58.7 | 49.2 | 16.8 | 36.3 |
| 银杏林驾驶 | 60.0 | 59.8 | 16.8 | 20.4 |
| 银杏林步行机位 | 59.6 | 57.0 | 16.8 | 33.4 |
| 问鼎堂一楼 | 60.0 | 60.0 | 16.8 | 17.1 |
| 宜海岸边 | 59.9 | 58.9 | 16.8 | 33.3 |
| 西门人群 | 60.0 | 58.8 | 16.8 | 33.5 |
| 宜海游泳 | 60.0 | 59.0 | 16.8 | 33.4 |
| 夜间拦停轿车 | 47.8 | 45.0 | 33.5 | 83.1 |
| 夜间拦停小电驴 | 54.2 | 49.0 | 33.4 | 34.1 |
| 夜间拦停单车 | 59.5 | 57.0 | 16.8 | 33.5 |
| 夜间拦停滑板 | 58.0 | 45.0 | 16.8 | 200.0 |
| 夜间拦停摆渡车 | 60.0 | 59.8 | 16.8 | 19.9 |

连续跑图使用本机试玩页，模拟 125% 缩放，从进入后开始计时。先上单车、转向、切视角、下车、出拳、格挡和闪避。按 R 后重新点击画面，接着在西门、银杏林、问鼎堂一楼和三楼、宜海、田径场、舒卷楼、裕香楼等地点进行 10 次传送、疾跑和转视角。计入途中切换和重置，记录 7163 个帧间隔，超过 42 毫秒的有 9 个。首次加载用时 14.4 秒，单独计时。

两轮进场操作从点击进入后的首个动画帧开始，每轮约 24 秒，包含骑行、格斗、疾跑和进入问鼎堂、换楼层及返回西门。八个分场景各采样 17.5 秒，从首个场景就绪开始，后续切换机位后等 2.4 秒，沿用上个场景的稳帧档位。夜间测试在生产包的测试副本中接入只供测试的场景访问入口，靠近五种行驶中的载具并按 F，检查接管、驾驶和下车。

从手机打开「角色形象」、切换 18 次角色并旋转预览，平均 58.9 帧，最慢一秒 48.0 帧，最长单帧 50.0 毫秒。

优化过程中的同机对照覆盖西门、银杏林驾驶、银杏林步行、问鼎堂一楼和宜海。两版使用相同的均衡预设与显示尺寸，每处预热 4.6 秒，再采样 11.5 秒。优化前后最慢一秒从 22.6 帧提高到 47.2 帧，超过 40 毫秒的帧从 76 个减少到 1 个。此项对照早于最后的预加载调整，场景内部渲染分辨率和远景细节随稳帧策略变化。
