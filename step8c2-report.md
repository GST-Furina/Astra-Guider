# 第八步C2报告：恒星系内视图与到站后续飞

分支 `step8c2-system`（基线 `step8c1-flight` @ `166897c`，开工时 HEAD 一致、工作区干净）。未 push、未合并。

## 1. 提交

| 提交 | 内容 | 文件 | 增删 |
| --- | --- | --- | --- |
| `57d2f02` | 任务0：航段朝向遇到未知星时保留占位项 | `src/core/heading.ts`、`src/ui/route.ts`、`tests/heading.test.ts` | +96 −14 |
| `e5c553e` | 任务1：细分目的地增加轨道半径与卫星归属字段 | `src/data/systems.json`、`src/data/systems.ts`、`tests/systems.test.ts` | +232 −18 |
| `32e66b8` | 任务2：恒星系视图布局与系内飞行模型 | `src/core/flight.ts`、`src/core/system.ts`、`src/core/units.ts`、`tests/system.test.ts` | +761 −3 |
| `6af2cb9` | 任务3：系内视图与到站后续飞 | `index.html`、`src/core/system.ts`、`src/data/sample.ts`、`src/styles.css`、`src/ui/route.ts`、`src/ui/starmap.ts` | +788 −22 |

合计 14 个文件，+1874 / −54。`step8c2.diff`（`git diff 166897c..HEAD`，2478 行）已生成在仓库根目录（未跟踪）。

## 2. 测试与构建

基线：`npm test` 133 项全过；`npm run build` 通过。收尾：154 项。

`npm test` 结尾（原文）：

```
ℹ tests 154
ℹ suites 0
ℹ pass 154
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 29522.616
```

`npm run build` 结尾（原文）：

```
vite v8.4.2 building client environment for production...
transforming...
✓ 50 modules transformed.
rendering chunks...
computing gzip size...
dist/index.html                  11.50 kB │ gzip:  3.20 kB
dist/assets/index-DziPvIwy.css   25.88 kB │ gzip:  5.57 kB
dist/assets/index-vY0fWS-w.js   142.01 kB │ gzip: 47.46 kB

✓ built in 292ms
```

`npx tsc --noEmit` 通过；未新增依赖，未改 CSP，无网络资源，无 `innerHTML`。

## 3. 数据层（任务1）

- `SystemTarget` 新增可选 `orbitAu`（AU，正数）、`parentId`（卫星指向行星）。
- 太阳系八大行星用任务书给的半长轴：水星 0.387、金星 0.723、地球 1.000、火星 1.524、木星 5.203、土星 9.537、天王星 19.19、海王星 30.07。
- 月球、木卫一至四、土卫六只填 `parentId`（`sun` / `jupiter`），不填 `orbitAu`。
- 虚构条目（天枢中转站 1.9、远星补给站 3.4、方舟号民用母舰 5.9、巴纳德补给站 0.6、天狼星中转站 2.4、南河三补给站 1.7、天仓五中转站 1.2、牛郎星补给站 3.9）自选 `orbitAu`，界面继续标「虚构」。
- 其他恒星的行星（比邻星 b/d、巴纳德 b、天苑四 b、拉朗德 b/c、Ross 128 b、GJ 1061 b/c/d、Teegarden b/c、YZ Cet b/c/d、卢坦 b）**一律不填 `orbitAu`**：这些条目只带 `source`，没有逐页核对半长轴，按「不许凭记忆编」处理；布局里它们按顺序等距排在外侧，显示距离用倒推的有效 AU。
- `sanitizeSystems`：`orbitAu` 必须是有限正数、`parentId` 必须指向本恒星内已存在的行星（`kind === "planet"` 且 `starId` 相同），非法条目整条丢弃；卫星缺 `parentId` 也丢弃。`tests/systems.test.ts` 覆盖正例、负数、0、NaN、字符串、指向月球/虚构站/别的恒星、卫星缺父级等。

## 4. 布局与飞行模型（任务2）

- `src/core/system.ts`（纯函数，无 DOM）：
  - `layoutSystem(starId, bodies, view, { selectedId, labelOf })`：轨道半径压缩映射 `r = rIn + b·log(1+AU)`，有 `orbitAu` 的按 AU 排序落位，没有的按顺序等距排在外侧；单天体系统按 `SINGLE_ORBIT_FRACTION = 0.66` 落在外圈（否则最内轨道占 0.14 太挤）；初始角度由天体 id 散列得到（确定性）；卫星画在所属行星周围固定小半径处。
  - 标签放置：候选人「方向 `[0, ±0.62, π, π±0.62]` × 距离倍数 `[1, 2.2]`」，先放选中目标再贪心避让，按 `LABEL_FONT_SIZE = 11` / `LABEL_HEIGHT = 17` / `LABEL_GAP = 13` 估算矩形；放不下就隐藏次要标签，选中目标恒显示。
  - `entryPoint(layout, { from, to, sameStar })`：同星返回恒星中心；跨星取星际来向反方向与视图边缘的交点，再夹进视口。
  - `auAtRadius(layout, r)`：像素半径反推 AU，供显示用。
- `src/core/flight.ts`：新增 `buildSystemFlight(distanceAu, seed, ends?)`，只有一段 `cruise`，复用星际巡航段的 ramp / ripple 形状（`SYSTEM_SECONDS_PER_AU = 0.45`，`SYSTEM_MIN_SECONDS = 6`、`SYSTEM_MAX_SECONDS = 20`），末端速度与抵达速度与星际段同源归零。星际段行为未改（C1 结果保持）。
- `src/core/units.ts`：新增 `formatSystemDistance(au, unit)`（`km` 时按 `AU_IN_KM = 1.495978707e8` 换算），`formatDistance` 一行未动。
- 新增测试共 21 项（133 → 154）：`tests/heading.test.ts` 4 → 7、`tests/systems.test.ts` 6 → 11、`tests/system.test.ts` 0 → 13。`tests/system.test.ts` 覆盖：确定性、全部天体在视口内、轨道半径严格递增、卫星贴在父星附近、标签不重叠且目标恒显示、`entryPoint` 同星/跨星、飞行时长落在 6–20 秒、位置单调、末端速度 `≤ 0%` 峰值（远低于 15%）、暂停不走表、倍速只影响推进速率、跳过直达；另有一条遍历全部恒星×全部目标生成布局。

## 5. 布局校验统计

遍历 `systems.json` 里所有有条目的恒星：**14 颗恒星、38 个目标**，逐目标生成布局后统计：

| 指标 | 结果 |
| --- | --- |
| 天体出视口 | 0 / 38 |
| 轨道半径非严格递增 | 0 / 38 |
| 目标不在布局里 | 0 / 38 |
| 抵达速度（实测 0% 峰值） | 0 / 38 |
| `pathT` 出现回退 | 0 / 38 |
| 飞行时长越界（6–20s） | 0 / 38 |
| 末端速度超峰值 15%（实测最差 1.54%） | 0 / 38 |

每颗恒星（天体数 / 轨道圈数 / 显示标签数）：
`sun` 17/11/15、`proxima` 2/2/2、`barnard` 2/2/2、`epseri` 1/1/1、`lalande` 2/2/2、`ross128` 1/1/1、`gj1061` 3/3/3、`teegarden` 2/2/2、`yzcet` 3/3/3、`luytens` 1/1/1、`sirius` 1/1/1、`procyon` 1/1/1、`taucet` 1/1/1、`altair` 1/1/1。

标签重叠用浏览器实测（1280×860，太阳系 11 个目标逐个切换，取真实 `getBoundingClientRect`）：相交 >1px 的标签对 **0**，标签跑到视图外或压到航线面板下的 **0**，显示 13–15/17（其余按过密规则隐藏）。

## 6. 系内飞行时长分布（38 个目标）

min **6.17 s**（水星 0.387 AU）／median **6.77 s**／max **19.53 s**（海王星 30.07 AU）。

太阳系样例：

| 目标 | AU | 时长 |
| --- | --- | --- |
| 水星 | 0.387 | 6.17 s |
| 金星 | 0.723 | 6.33 s |
| 地球 | 1.000 | 6.45 s |
| 火星 | 1.524 | 6.69 s |
| 木星 | 5.203 | 8.34 s |
| 土星 | 9.537 | 10.29 s |
| 天王星 | 19.19 | 14.64 s |
| 海王星 | 30.07 | 19.53 s |
| 月球 | 0.885（倒推） | 6.40 s |
| 木卫三 | 4.422（倒推） | 7.99 s |
| 土卫六 | 12.779（倒推） | 11.75 s |
| 天枢中转站（虚构） | 1.900 | 6.86 s |
| 方舟号民用母舰（虚构） | 5.900 | 8.66 s |

## 7. 手动验证过

用无头 Edge（`--remote-debugging-port`）+ CDP 直连本机 `http://127.0.0.1:1420/`，改 DOM 触发真实事件、读状态、截图；`Runtime.exceptionThrown` 与 console error 均为 0，中英文各跑一遍。

- 同星起终点（太阳→太阳，选火星）：方案区一张卡「系内直飞 / 火星 · 行星 · 系内 1.52 AU」，状态行「系内航行 · 1.52 AU」，航段「太阳 → 火星 · 行星　系内 1.52 AU」，不再显示「无需航行」；选「恒星本身」仍是「起点和终点是同一颗星，无需航行」。
- 同星系内飞行：HUD 阶段「恒星系内」、速度「0.25 AU/s（演示）」、剩余「1.19 AU」、段数「1/1」；约 7 秒后「已抵达太阳（火星）」，HUD 隐藏。
- 跨星（太阳→天狼星，选天狼星中转站）：星际段跳过 → 0.9 s 内淡入系内视图，HUD 变「恒星系内 / 2/2」（该站 orbitAu 2.4，中途快照 2.18 AU）；再跳过 →「已抵达天狼星（天狼星中转站，虚构）」，视图保留。自然到站（满速 4× 跑太阳→比邻星 b）同样从 1/1 接续到 2/2，第 11 秒给出「已抵达比邻星（比邻星 b）」。
- 倍速 / 暂停 / 停止 / 跳过：2× 下 1 秒内剩余 1.48 → 0.79 AU；暂停后剩余距离冻结、再点恢复；`停止` 后视图与 HUD 都隐藏；`跳过` 直达终点并给抵达文案。
- 切页暂停：飞行中切到首页再回路线页，`主按钮` 变「继续」、剩余距离不变（未自动恢复）。
- 「返回星图」按钮回星图；飞行中点它等同停止。
- 单位 km：剩余距离显示「6.66e+8 km」，方案区仍用 AU。
- reduced-motion（`Emulation.setEmulatedMedia`）：跳过星际段后直接切系内，无 `entering` 过渡。
- 英文界面：`In-system hop`、「In-system flight · 1.52 AU」、`In-system / 0.31 AU/s (mock)`、`Back to star map`、`Arrived at Sun (Mars)`、虚构标签 `Farside Supply Depot · Supply depot (fictional)`。
- 星舰沿直线飞行、朝向按屏幕坐标、尾焰在飞行中淡入；视图固定适配全部天体（无跟随镜头）。

## 8. 没验证

- **Tauri 真机未验证**：只在本机 vite dev（浏览器）跑过，没有 `npm run tauri dev` / 打包后的 WebView2 里点一遍；受此限制，Tauri 下的 `prefers-reduced-motion`、窗口缩放重排、`stop()` 时机都未实测。
- 移动端 / 触屏 / 窄窗口（<960px 侧栏折叠态）未验证。
- Firefox、Safari 未验证（只测了 Chromium 内核）。
- 其他 13 颗恒星的系内视图只做了算法层校验（第 5 节），没有逐个在界面上点开看视觉效果。
- 长时间连续多段航行的性能、以及系统视图与星图叠加时的内存回收未测。

## 9. 与任务书不一致处

1. **恒星数量**：任务书写「有条目的 10 颗恒星」，实际 `systems.json` 里有系内目标的恒星是 **14 颗**：`sun`、`proxima`、`barnard`、`epseri`、`lalande`、`ross128`、`gj1061`、`teegarden`、`yzcet`、`luytens`、`sirius`、`procyon`、`taucet`、`altair`。统计按 14 颗 × 38 个目标做。
2. **其他恒星的行星没有 `orbitAu`**：任务书说「source 页面明确给出半长轴时才填」，我按「没有逐页核对就一律不填」处理，所以 14 颗恒星里只有太阳系 8 颗行星带真实半长轴，其余行星、卫星都走倒推 AU。
3. **卫星的 AU**：任务书要求卫星不填 `orbitAu`、只画在行星附近。为了 HUD 的「剩余距离（AU）」与飞行时长，布局会给卫星一个由父星轨道倒推出的有效 AU（月球 0.885、木卫一 3.742、土卫六 12.779 等）。这个数是派生值，不写进数据文件。
4. **同星系内目标的视图时机**：任务书只说「到站后自动进入系内视图」。实现里同一颗恒星 + 选了系内目标时，一选中就把系内视图挂出来做预览（星舰停在出发点），按「开始」才飞——否则方案区说「系内航行」却还看着星图，状态自相矛盾。
5. **额外的小改动（任务书未提）**：单轨道系统把唯一的轨道放到外圈 0.66（否则天狼星这种一眼看着空）；布局的有效宽度会避开右侧航线面板，避免标签被面板压住；`src/data/sample.ts` 加了一条同星提示文案。
6. 关系：`src/core/system.ts` 在任务2 建立、任务3 里又改了两处（单轨道比例、以及 `layoutSystem` 的 `view` 支持窄宽度），因此两个提交都碰了这个文件。

## 备注

- 收尾时仓库里有一个未跟踪的 `.tmp/`（CDP 截图与临时 Edge profile）。PNG 与脚本已删，`edge-profile/lockfile` 被残留的 Edge 进程占着删不掉；已把它写进 `.git/info/exclude`（仅本地、不提交），等进程退出后可直接删除。
- 编辑过程中出现过一次行尾问题：Python 写文件把 `src/ui/route.ts`、`src/ui/starmap.ts` 的 LF 变成了 CRLF，已统一回 LF，diff 里没有整文件重写。
