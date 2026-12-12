# 第八步C3报告：折跃舰载化、虫洞常驻图标与阶段表细化

分支 `step8c3-fx`（基于 `step8c2-system` 的 `6af2cb9`），未 push、未合并。

## 一、提交号

| 任务 | 提交 | 说明 |
| --- | --- | --- |
| 任务 0 | `4be1f95` | 修 C2 遗留的过渡期 HUD、抵达文案与 km 记数 |
| 任务 1 | `8735a17` | 虫洞常驻图标（螺旋 + 范围环 + 悬停提示） |
| 任务 4 | `4505d47` | 舰载护盾与尾焰配色（`core/shipfx.ts` + 单测） |
| 任务 2 | `35055d0` | 折跃改到舰上表现（蓄能 / 拉伸消失 / 橙线 / 出现） |
| 任务 3 | `2208c46` | 虫洞穿越的屏幕表现与图标亮起 |
| 任务 5 | `845db52` | 阶段名细分、航段类型标注与折跃/虫洞 SVG 图标 |
| 存档 | `7105f27` | 第八步C2报告与补丁（C2 时生成、未入库） |

`HEAD` = `7105f27`，代码提交止于 `845db52`。

## 二、改动文件

- `src/core/shipfx.ts`（新增，65 行）：`shipFxOf(frame, peakSpeed, active)` → `{ tail, tailColor, shield }`。
- `src/ui/starmap.ts`：折跃/虫洞的舰上表现、虫洞常驻图标（11 个恒星的螺旋 + 范围环）、图标亮起、白闪。
- `src/ui/route.ts`：阶段名表、HUD 航段类型标注、图例与方案卡的 SVG 图标、`shipFxOf` 接线、C2 遗留修正。
- `src/ui/index.html`：无改动。
- `src/core/units.ts`：`formatSystemDistance` 的 km 写法改成千分位 / 「x.xx 亿 km」。
- `src/styles.css`：护盾、蓄能环、折跃细线、虫洞图标（旋转/呼吸/绽开）、小图标，以及 reduced-motion 分支。
- `tests/shipfx.test.ts`（新增）、`tests/route-state.test.ts`、`tests/system.test.ts`：新增 7 个用例（154 → 161）。
- `src/core/flight.ts`：**未改**。折跃与虫洞的阶段时长沿用 C1，不需要调。

## 三、npm test / npm run build 原始结尾

```
ℹ tests 161
ℹ suites 0
ℹ pass 161
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 23305.1025
```

```
dist/index.html                  11.50 kB │ gzip:  3.20 kB
dist/assets/index-D1hoF08I.css   28.35 kB │ gzip:  6.10 kB
dist/assets/index-CBVJl6RX.js   149.98 kB │ gzip: 49.98 kB

✓ built in 225ms
```

## 四、帧间隔（Tauri 真机，前后对比）

方法：`WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9223` 打开 debug 版 Tauri（WebView2，1100×720，dpr 1.25），在页面里用 `requestAnimationFrame` 记录帧间隔，
跑「太阳 → 天狼星、虫洞开启、折跃优先方案（1 次折跃 + 4 次虫洞，共 6 段）」整趟飞行，取样不含截图操作。

| 版本 | 帧数 | p50 | p95 | p99 | max | >50ms |
| --- | --- | --- | --- | --- | --- | --- |
| C1 二次修复后（`166897c`，独立 worktree + 同一 exe） | 2490 | 6.1 ms | 6.2 ms | 6.3 ms | 11.8 ms | 0 |
| C3（`845db52`） | 2476 | 6.1 ms | 6.2 ms | 6.3 ms | 18.2 ms | 0 |

结论：p95 与 p50 完全一致（6.1/6.2 ms，约 160 fps，WebView2 未锁垂直同步），没有变差。
（第一次 C3 采样顺带在测量期间抓了 15 张截图，出现过一次 236.5 ms 的离群值，去掉截图后 max 为 18.2 ms。）

## 五、手动验证过的项

### 任务 0（C2 遗留）
- 系内过渡 900ms 内：HUD 立即换成系内帧、主按钮置灰、`beginFlight`/`skipFlight` 直接 return（点下去不会整趟重飞）。
- 抵达后点「返回星图」：视图收起，抵达文案仍在；飞行中点它等同「停止」。
- km 单位下系内剩余距离：`formatSystemDistance(37.3, "km")` → `5.58 亿 km`，`1234.5` → `1,235 km`，不出现指数记数法。

### 任务 1（虫洞常驻图标）
- 虫洞开：11 个端点各一枚螺旋图标（12px），当前方案用到的 7 个为 `on`（更亮），其余 `dim`；关掉开关全部消失。
- 范围环半径 = `WORMHOLE_RANGE_LY(0.3) × camera.scale`：全图视图下 <10px 隐藏，放大后显示（实测 28.9px），缩放/拖动/窗口变化位置正确，不重建节点。
- 悬停 `title`：`虚构虫洞：蒂加登星 ↔ 吕坦星，跨度 13.9 ly`（英文 `Fictional wormhole: … ↔ …, span 13.9 ly`）。
- 深浅两色主题都截图核对：螺旋用 `--warp`，浅色下描边加到 2.1 仍清楚。

### 任务 2（折跃）
- 蓄能：舰体周围小橙环（0.72×舰长）脉动，尾焰转橙白。
- 消失：`#ship > g` 的 transform 从 `scale(0.940 1.151)` 变到 `scale(0.400 2.500)`（拉长变细），橙色细线 `stroke-dashoffset` 26.47 → 4.81 长到终点，舰体隐藏。
- 出现：终点处小橙环扩散（`.ship-burst`），细线淡出。
- 恒星上不再画光环（`updateEffects` 里 fold 分支已删）。镜头仍 `followEase` 跟随，无白闪。

### 任务 3（虫洞穿越）
- 阶段序列：接近虫洞 → 穿越虫洞 → 离开虫洞；入口图标在「接近」时先绽开，进入时两端同时亮 1 秒，出口再绽开一次。
- 星舰从口中心缩放：`进入虫洞` 时 scale 0.833 → 0.120 且位置钉在口中心 `translate(466.09 386.70)`；`出口` 时 0.12 → 0.97 并从中心漂出。
- 各阶段衔接的位置跳变（40ms 采样）：approach→entry 0px、switch→exit 1px、exit→settle 3px、settle→下一段 4px；switch 期间星舰 `display: none` 且白闪触发（`.map-flash` 显示）。
- 「穿越中」镜头直接切到出口星、白闪单次 ≤0.4 秒（沿用 C1），不再画贴近处的紫环。

### 任务 4（护盾与尾焰）
- `shipFxOf`：折跃蓄能 → `shield:"fold"`、`tailColor:"fold"`；虫洞全程 → `"worm"`；其余 `null`；隐藏帧 tail=0 但 shield 保留。
- 护盾椭圆 `rx = 0.75×舰长`、峰值不透明度 0.22（fold 0.20），0.3 秒淡入淡出 + 呼吸，reduced-motion 下不呼吸、固定 0.16。

### 任务 5（HUD、图例、方案卡）
- 阶段名（中/英）：折跃蓄能 / 折跃中 / 折跃完成（`Charging fold` / `Folding` / `Fold done`），接近虫洞 / 穿越虫洞 / 离开虫洞（`Approaching wormhole` / `In wormhole` / `Leaving wormhole`）。
- HUD 航段字段带类型：`5/6 · 折跃（舰载）`、`1/6 · 虫洞（虚构）`，巡航段不加后缀。
- 图例与方案卡用 SVG 小图标：折跃双箭头、虫洞螺旋（不用 emoji，深浅色下都清楚）。

### Tauri 真机（debug 构建，折跃与虫洞各完整看一遍）
整趟「太阳 → 天狼星 · 折跃优先」按 1× 跑完，逐阶段截图（`.tmp/tv-*.png`）：

- 折跃（吕坦星 → 南河三，5/6）：HUD 显示 `折跃中 · 5/6 · 折跃（舰载）· 0.0 c · 5.26 ly`；蓄能时舰体一圈橙环，消失这一帧星舰不可见，两星之间留一段橙色短线（截图放大后能看清 `吕坦星 → 南河三` 的橙色竖线），出现时终点星上爆开一圈小橙环；全程没有整屏光环、没有白闪，镜头平滑跟过去。
- 虫洞（太阳 → 牛郎星，1/6 等四段）：HUD 依次 `接近虫洞 / 穿越虫洞 / 离开虫洞 · 1/6 · 虫洞（虚构）`；贴近时太阳上的螺旋明显放大绽开，进入的瞬间画面一白（单次、很轻），随后镜头直接落在出口星上，出口螺旋亮起、星舰从图标中心放大并漂出；穿过之后入口/出口在约 1 秒内恢复常态亮度。

## 六、没有验证 / 验证不到的项

- **reduced-motion 只做了 CSS 层核对**（`@keyframes` 的 `animation: none` 列表里已加 `.worm-glyph`、`.ship-charge`、`.ship-shield`、`.ship-burst`），没有在系统级打开「减少动态效果」后逐帧跑一遍整趟飞行。
- 浅色主题只核对了图例 / 方案卡 / 虫洞图标的对比度（截图 `.tmp/light.png`），没有跑完整飞行。
- 折跃航线在全图缩放下长度只有约 25px，橙色细线的「生长」过程肉眼几乎看不出（放大到近距离才明显）；没有为短航段单独做放大特写。
- Tauri 只跑了 debug 构建（`src-tauri/target/debug/astra-guider.exe`），没有打包 release、没有上真机 DPI/高分屏的第二档分辨率验证。
- 系内视图（C2）与折跃/虫洞的组合：系内没有折跃/虫洞段，未做交叉场景。
- 没有验证 webkit/其他渲染器；只覆盖 Chromium 内核（Chrome + WebView2）。

## 七、与任务书不一致的地方

1. **逼近虫洞的 48px 没有严格从口前 48px 起步。** 上一段巡航（或折跃）的终点正好落在恒星口中心，若一进 `worm-approach` 就把星舰拽到口前 48px，会看到一次 48px 的回跳。实际做法：前 16% 相位里缓出到约 -39px，再沿朝向漂进口中心；出口仍是严格的 48px，并在 0.4 秒「稳定」段把位移收回到航线上（衔接跳变实测 1–4px）。
2. **航段行（方案区的分段列表）没有加 SVG 图标**，只有图例和方案卡加了 —— 任务书写的是「图例和方案卡里」，我按字面执行。
3. **T3 与 T5 最初被合并在一个提交里**，发现后重写了分支历史拆成 `2208c46`（T3）与 `845db52`（T5），未 push，所以是可控的；同时在 `845db52` 里补了「虫洞图标浅色下描边 2.1」的小改动。
4. **`step8c2-report.md` / `step8c2.diff` 在 C3 分支上单独存了一次档**（`7105f27`，C2 当时漏提交）。因此 `step8c3.diff` 用
   `git diff 6af2cb9..HEAD -- . ':(exclude)step8c2*'` 生成（1425 行），否则会把 C2 那 2478 行 diff 一起塞进来。
5. **`src/core/flight.ts` 一行未改**：任务书说「如果为此需要调整阶段时长分配……要在报告里写明」，实际不需要调整，折跃/虫洞的时长沿用 C1，星际段的巡航速度、末端减速与 15–60 秒统计都不变。
6. 为了让虫洞图标在逐帧重绘里不丢「绽开」类，`paintWormholes` 改成把 `pulse` 合并进 class 且只在变化时写属性（性能与正确性兼顾），这是任务书没提的实现细节。

## 八、补丁

`step8c3.diff` = `git diff 6af2cb9..HEAD`（排除 `step8c2*` 存档文件），1425 行。
