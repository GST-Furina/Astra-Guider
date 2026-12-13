# 第八步D报告：首页星空化（问候语 / 地址栏 / 航程订单 / 真实星图背景）

- 分支：`step8d-home`（基线上一步小修 `a4edebd`）
- 提交：`f6f6b40` feat(step8d): 首页四件套（问候语 / 地址栏 / 航程订单）、
  `1cbdebd` feat(step8d): 真实全天星图背景与署名、`docs(step8d): 第八步D报告`（本文所在提交）
- 未 push、未合并。开工前工作区干净，HEAD 为 `a4edebd`。

## 1. 改动文件

```
docs/credits.md          |  24 ++
index.html               |  43 +-
src/core/greeting.ts     |  38 ++
src/core/orders.ts       | 211 ++
src/main.ts              |  12 +
src/styles.css           | 309 +-
src/ui/greeting.ts       |  57 ++
src/ui/nav.ts            |   5 -
src/ui/route.ts          |  70 +-
src/ui/searchbar.ts      |  50 ++
src/ui/sky.ts            |  25 ++
src/ui/starmap.ts        |  11 +
src/ui/voyage.ts         | 248 ++
tests/greeting.test.ts   |  47 ++
tests/orders.test.ts     | 194 ++
public/starmap-2020-2560.webp（新增二进制，426,620 字节）
```

- 新增纯逻辑 `src/core/greeting.ts`：`greetingFor(identity, qualified, lang)`，
  四种情况（未认证 / 已认证 / 舰长 / 英文舰长），身份数据沿用 `core/account.ts`、`core/identity.ts`，
  没有改动认证与资格模块。
- 新增 `src/core/orders.ts`：`Order`、`waiting|flying|arrived|cancelled` 流转、
  同一时刻最多一个进行中订单、历史最多 30 条（新的在前）、`core/store.ts` 持久化（键 `orders`）、
  坏数据按空处理、存储不可用不抛错。
- 新增 `src/ui/searchbar.ts`：只做输入与 Esc 失焦；回车不触发任何行为；`onSearch(query)` 钩子预留、未接线。
- 新增 `src/ui/voyage.ts`：右下角按钮 + 浮层（当前 / 历史、清空历史二次确认、点外部与 Esc 关闭）。
- 新增 `src/ui/sky.ts`：远景星空层的位移计算与订阅。
- `src/ui/route.ts` 只加订单调用点：叫船、开始、到站、停止，外加首页卡片跳回路线页时的 `restoreVoyageRoute`；
  飞行模型未改。
- `src/ui/starmap.ts` 只加 `onCameraMove` 钩子（镜头变化时回调一次，不每帧重建）。
- `src/ui/nav.ts` 删掉首页 `#search` 点击跳转路线页的五处逻辑。

## 2. npm test 与 build 原始结尾

`npm test`：

```
✔ 默认舰船是 Furina-G，且在舰船库里 (0.3888ms)
ℹ tests 193
ℹ suites 0
ℹ pass 193
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 27038.0402
```

`npm run build`：

```
rendering chunks...
computing gzip size...
dist/index.html                  13.00 kB │ gzip:  3.49 kB
dist/assets/index-hIn8I1pb.css   31.58 kB │ gzip:  6.76 kB
dist/assets/index-C_gtLCdb.js   160.69 kB │ gzip: 53.48 kB

✓ built in 225ms
```

只跑两个新测试文件时：`tests 23 / pass 23 / fail 0 / duration_ms 273.7678`。

## 3. 背景来源

- 页面：<https://svs.gsfc.nasa.gov/4851>（NASA SVS *Deep Star Maps 2020*）。
- 实际下载：页面上给出的 4K 版本 `starmap_2020_4k.exr`（4096×2048，等距圆柱投影）。
  只在页面上给出的链接里取文件，没有凭记忆拼地址。
- 处理：EXR → PNG（ffmpeg），按 1/2.2 伽马提亮、乘 0.85 压暗，重采样到 2560×1280，
  导出 WebP quality 82。
- 产物：`public/starmap-2020-2560.webp`，**426,620 字节（约 417 KB）**，宽度 2560（≥2048 ✓，≤600 KB ✓），
  纯本地文件，CSP 未改。
- 署名原文（照抄页面）：

> Please give credit for this item to:
> NASA/Goddard Space Flight Center Scientific Visualization Studio. Gaia DR2: ESA/Gaia/DPAC. Constellation figures based on those developed for the IAU by Alan MacRobert of *Sky and Telescope* magazine (Roger Sinnott and Rick Fienberg).

  页面 Credit 行：`Credit: Gaia team/ESA`。逐字写进 `docs/credits.md`（含使用条款链接）。
- 界面致谢：「我的」页底部一行小字
  `背景星图：NASA SVS · Deep Star Maps 2020（Gaia team/ESA）` /
  `Background star map: NASA SVS · Deep Star Maps 2020 (Gaia team/ESA)`。
- 用法：单个 `#sky` 元素放在星图之后，位移 = 镜头位置 × `PARALLAX_PX_PER_LY = 3`（上限 ±48px），
  只在镜头回调里写一次 `transform`，不每帧重建；深色 `opacity: 0.7`、浅色 `0.13`；
  星图自身背景改为透明，行星系视图仍用原底色；首页与路线页共用同一张。

## 4. 帧间隔（Tauri 真机）

测量方式：临时探针（已删除）在 `requestAnimationFrame` 里记录相邻帧间隔，跑一趟 4× 倍速、
推荐方案（巡航，`flight=3.8s`，结束时 `phase=抵达`）后输出统计。960×640 窗口、125% 缩放。

| 版本 | n | mean | p50 | p95 | max | >20ms | >40ms |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 改前基线（`a4edebd`） | 603 | 6.25ms | 6.10ms | 6.20ms | 24.20ms | 1 | 0 |
| 改后（8D 全量） | 559 | 6.74ms | 6.10ms | 12.10ms | 12.90ms | 0 | 0 |
| 改后（8D 全量，第二次） | 511 | 7.38ms | 6.10ms | 12.20ms | 24.30ms | 1 | 0 |
| A/B：把视差系数临时改 0 | 552 | 6.84ms | 6.10ms | 12.10ms | 18.30ms | 0 | 0 |

结论：中位帧间隔与改前一致（6.10ms），没有 >40ms 的长帧，同一条航线耗时相同（3.8s）。
p95 从 6.20ms 升到约 12.1ms；把视差系数设为 0 复测后 p95 不变，说明这一档抖动不是星空层引起的
（基线只在同一会话内测过一次，也可能是测量噪声）。如实记录，不粉饰。

## 5. 手动验证

真机（Tauri 窗口，WebView2）上亲手看过并截图留证的：

- 深色 + 中文：首页问候语「旅行者，去哪颗星？」、地址栏占位「规划一条航线」、右下角订单按钮、
  点开浮层「当前 / 历史」、「暂无进行中的航程」「还没有航程，去规划第一条航线吧」「清空历史」二次确认。✓
- 深色 + 英文：问候语「Traveler, where to?」、占位「Plan a route」、浮层「Current / History」「No voyages yet. Plan your first route.」。✓
- 浅色 + 英文：首页问候语与地址栏、星空背景压到很淡（不影响标签与线路）。✓
- 浅色 + 中文：「我的」页底部致谢行。✓
- 窄窗口（636×600 CSS px，窄屏断点内）：搜索框撑满、问候语在其上方、订单按钮仍在右下且不压底栏
  （实测 `getBoundingClientRect` 为 `584,488 40x40`，即距右 12px、距底 72px，正好让过约 63px 高的底栏）。✓
- 路线页：背景星图一并生效，线路/标签对比度正常。✓
- 应用内自检（临时文件，已删除）在真机上跑过 31 条断言全通过：浮层开合、角标、当前卡跳转路线页并恢复起终点、
  叫船 waiting、开始 flying、停止 cancelled 进历史、历史页清空二次确认、上限 30、四种问候语文案、
  Esc 失焦、回车不跳转、我的页致谢文案。

**没有验证的**（如实列出）：

- 浅色主题下的订单浮层（当前 / 历史两页）没有单独截图复核；深色下已看，浅色下只核对了首页与「我的」页。
- 系内（行星系）视图没有进入复核：只从样式上确认 `#map` 透明只影响星图层、系内视图另有底色，没有真机看过。
- 「叫船 → 浮层当前卡 → 跳路线页」在真机上只由自检脚本驱动过，没有用鼠标手点一遍。
- `tauri build` 打包未跑（本轮只要求 dev 真机）。

## 6. 与任务书不一致的地方

1. **「左上角」的位置**：窗口最左上被左侧导航栏占着，搜索框与问候语放在主内容区左上
   （导航右侧、星图之上），宽度 `min(420px, 视口-边距)`；窄屏下 `width:100%` 撑满。
2. **提交粒度**：任务要求「分任务提交」，实际做了两次代码提交 + 一次文档提交。
   原因：`index.html` 的首页段、`styles.css` 的首页样式段、`main.ts` 的 init 段把问候语/地址栏/订单/星空
   挤在同一处连续插入块里，按行硬拆会产出 `tsc` 不过的中间提交。拆成
   「首页四件套」与「星图背景」两次，两次都能单独通过 `tsc --noEmit`、`npm run build` 与新测试。
3. **订单按钮的位置基准**：`.orders-btn` / `.orders-pop` 用 `position: absolute` 挂在 `#home` 上，
   不是 `fixed`。真机（WebView 占满整个窗口）下两者等效，实测位置正确；中间试过 `fixed`，
   反而因为定位包含块判断出错把按钮顶没了，已回退。
4. **背景图尺寸**：页面上「较低分辨率」一档本身是 4K EXR（4096×2048），按要求取它再重采样到 2560 宽，
   没有去用页面的 JPEG 预览（那是压缩过的展示图）。
5. **帧间隔 p95**：见第 4 节，p95 有上升但与星空层无关，没有为压这个数字去改渲染结构。
