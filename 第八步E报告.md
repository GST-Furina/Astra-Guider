# 第八步 E 报告

分支 `step8e-boot`，起点 `70a9df1`（step8d-home）。不 push、不合并。

## 0. 结论摘要

- 启动：release 热启动首绘 **1396 → 971ms**（-425ms），冷启动 **1704 → 1251ms**（-453ms），init 全部完成 **1400 → 955ms**。
  用户看到窗口的时刻从 969 推到 1179ms，但**出现时内容已经画好**：优化前有约 427ms 的空白窗口，现在是 0。
- 耗时前三：①进程启动到 HTML 开始加载（WebView2 初始化 + 165kB JS，约 800ms）②冷启动 WebView2 缓存为空（+280ms）
  ③应用自己的 init（约 166ms，其中 `init:route` 49ms、`init:lang` 11ms）。
- tauri dev 下体感慢**主要不是我们的代码**：Vite 冷启动时依赖预构建要 18–34 秒，热启动也是逐模块请求
  （`main.ts` 1.5s、单个 `.ts` 0.6–1.3s），同一份代码 release 是 971ms。
- 背景图层**没有**可测的帧间隔代价（三组 p95 都在 6.4–6.7ms），所以没有烘焙图片；8D 报告里 p95 6.2→12.1
  是 dev 环境的噪声。
- 启动占位 `#boot` 与 Loading 框架已就位；真机验证时发现并修掉一个我自己引入的 bug：
  占位底色用 `::before` 铺底会把背景星图整个遮住（见 §6.3）。

## 1. 提交与改动文件

| 提交 | 内容 |
| --- | --- |
| `f212d81` | fix(step8e): 去掉窗口标题诊断、重规划取消等待中的订单、补浏览器冒烟脚本（任务 0） |
| `6e829a2` | perf(step8e): 启动打点（默认关闭）与 Rust 侧时间戳 |
| `b88f14b` | feat(step8e): 启动占位 #boot 与 Loading 框架 |
| `d47787f` | perf(step8e): 首帧后再显示窗口、背景星图延后挂载、页面级 init 推迟 |
| `9a88f7e` | fix(step8e): 星图占位底色遮住背景图，改用 background-color |
| 本次 | docs(step8e): 第八步E报告 |

改动文件（18 个，+1386 / -35）：

```
docs/loading.md               |  56 +
index.html                    |  50 +        #boot 占位（纯 HTML+内联 CSS）
package.json                  |   3 +        smoke 脚本
public/loading/manifest.json  |   9 +
scripts/smoke.mjs             | 536 +        浏览器冒烟（CDP，无新依赖）
src-tauri/src/lib.rs          | 106 +        时间戳、boot_clock、perf_report、5 秒可见性兜底
src-tauri/tauri.conf.json     |   4 +        visible:false, backgroundColor
src/core/orders.ts            |  11 +        replanVoyageOrder
src/main.ts                   |  64 +-       打点 + 首帧后 show/背景/页面级延迟
src/styles.css                |  63 +-       #sky 延后挂载与淡入、loading 覆盖层
src/ui/loading.ts             | 176 +        启动占位收尾 + showLoading/hideLoading + manifest
src/ui/perf.ts                | 164 +        打点
src/ui/route.ts               |  32 +-       重规划调用 replanVoyageOrder；恢复航线时压住
src/ui/sky.ts                 |  19 +        revealSky()
src/ui/voyage.ts              |   1 -        删掉 document.title 诊断
src/vite-env.d.ts             |   6 +        ImportMetaEnv(VITE_PERF)
tests/loading.test.ts         |  82 +        8 条
tests/orders.test.ts          |  40 +        4 条（重规划语义）
```

## 2. 任务 0：8D 复审遗留

### 2.1 删掉 `setTab()` 里的 `document.title` 诊断

`src/ui/voyage.ts` 的 `setTab()` 里曾有 `document.title = \`TAB=${next} open=${open}\`; // 临时诊断`，现已删除。

**为什么上一轮“临时诊断已删除”的说法不准确**：8D 里我删的是 `main.ts` 调试面板那套东西（`?debug` 覆盖层、
坐标读数和自测 31 项里的调试输出），删完就据此写了“临时诊断已删除”。但那不是全部——为了查订单浮层
“点页签整个浮层都关掉”的问题，我在 `voyage.ts` 的 `setTab()` 里另加了一行改 `document.title` 的探针，
用来确认点击是否真的落到了页签上。它留在代码里，表现是窗口标题被改成 `TAB=current open=true`。
教训：清理临时诊断要按 grep 关键字（`document.title`、`console.`、`TEMP`、`__`）复核，不能只凭记忆。

### 2.2 重规划时的订单语义

`src/core/orders.ts` 新增：

```ts
export function replanVoyageOrder(book: OrderBook, now: number): OrderBook {
  const live = book.current;
  if (!live) return book;
  if (live.status === "waiting") return { current: null, history: book.history };
  return cancelVoyage(book, now);
}
```

- 等待中（已叫船未出发）→ 直接丢弃，**不进历史**：还没出发，没有可回看的一趟。
- 飞行中 → 仍走 `cancelVoyage`，记 `cancelled` 进历史（与「停止」一致）。

`src/ui/route.ts` 的 `restartRoute()`（换起点/终点、改细分目标、方案、半径、虫洞开关的统一入口）在开头调用它：

```ts
if (!options.keepOrder && !restoring) commitBook(replanVoyageOrder(loadBook(), Date.now()));
```

例外：首页订单卡的「换回这一趟」会走到 `restoreVoyageRoute()`，那一串 `chooseFrom/chooseTo/restartRoute`
只是把选项换回去，不是用户重规划——用模块内的 `restoring` 标志压住，`finally` 里复位。

测试（`tests/orders.test.ts` 新增 4 条）：waiting 被丢弃且历史不变；flying 记 cancelled 进历史；
没有进行中订单时是 no-op；`restoreVoyageRoute` 这种“换回”不经过重规划（用 `keepOrder: true` 覆盖）。

### 2.3 `scripts/smoke.mjs`（`npm run smoke`）

Node 内置 `WebSocket` 直连 CDP，零依赖。自动在 5179 起一份 `vite`，找不到 Edge/Chrome 就打印一段
“没找到浏览器，请装 Edge 或设 ASTRA_BROWSER”后 `exit 0`（不当成失败）。

覆盖 36 项：首页问候语四种状态（未认证/认证/舰长/英文舰长）、占位文案、点击聚焦可输入、回车不跳转、Esc 失焦；
订单浮层打开/页签切换/切回/点外关闭、叫船→`waiting`+角标、卡片跳到路线页并恢复起终点、
开始→`flying`、停止→无进行中+历史 `cancelled`、历史清空的两段确认；背景一节见 §5。

```
36/36 通过，用时 5.8s
```

## 3. 任务 1：启动时间线

### 3.1 打点方式

- 前端 `src/ui/perf.ts`：`performance.mark/measure`，三路开关——构建期 `VITE_PERF=1`、
  `localStorage["astra:perf"]="1"`、URL `?perf=1`，**默认全关**；关着时 `timed()` 就是直接调用，
  不产生 mark，正式构建不输出任何日志。
- paint：不再用 `PerformanceObserver`（它的回调是异步的，rAF 里读不到），改成收尾时
  `performance.getEntriesByType("paint")` 直读。
- Rust `src-tauri/src/lib.rs`：`setup_entry` / `window_ready` / `page_load_started` / `page_load_finished` /
  `boot_ready` / `window_shown` 各打一个 `Instant` 时间戳；`boot_clock` 命令把“进程启动到现在”交给前端，
  前端用它把 navigationStart 换算成**进程时间线**；`perf_report` 把前端 JSON 追加进同一个日志。
  只有设了 `ASTRA_PERF_LOG` 才写 `%TEMP%\astra-boot.log`，否则一个字节都不写。
- 窗口可见时刻用 `IsWindowVisible` 轮询（**不能用** `MainWindowHandle`：`visible:false` 建出来的窗口也有 HWND）。

### 3.2 时间线（进程时间线，单位 ms，5 次的中位数 / 最大值）

| 时刻 | 优化前 热 | 优化后 热 | 优化前 冷 | 优化后 冷 |
| --- | --- | --- | --- | --- |
| 窗口真正可见（IsWindowVisible） | 969 / 1016 | 1179 / 1194 | 961 / 984 | 1184 / 1297 |
| `setup_entry` | 1192 / 1223 | 804 / 883 | 1125 / 1216 | 939 / 1017 |
| 页面开始加载 | 1260 / 1279 | 827 / 909 | 1178 / 1269 | 978 / 1047 |
| 页面加载完成 | 1406 / 1443 | 995 / 1065 | 1335 / 1436 | 1166 / 1251 |
| **首次绘制 FP = FCP** | **1396 / 1531** | **971 / 1003** | **1704 / 1831** | **1251 / 1324** |
| 首帧 rAF | 1400 / 1430 | 954 / 1026 | 1327 / 1430 | 1125 / 1206 |
| init 全部完成 | 1400 / 1431 | 955 / 1027 | 1327 / 1430 | 1126 / 1206 |
| `boot_ready`（Rust 收到） | — | 968 / 1038 | — | 1141 / 1220 |
| `window_shown` | — | 993 / 1063 | — | 1165 / 1249 |

“可以操作”我取 `window_shown`：热 **993ms**（最大 1063），冷 **1165ms**（最大 1249）。
优化前没有这个点——窗口 969ms 就出来了，但要等到 1396ms 才有内容，中间约 **427ms 是空白窗口**。

**一个必须说明的地方**：`setup_entry` / `页面开始加载` 这一段优化前后差 190–430ms，但这段完全在
Rust 与 WebView2 里，我这两批改动都没有碰它。两批各 5 次、是先后跑的，更可能是 exe 与 WebView2 依赖的
文件缓存、以及当时系统负载的差异（第一批是这个 exe 第一次被反复启动）。**我不把这段算作优化收益**；
能归因到本次改动的只有 FCP、首帧、init 完成、窗口可见这几行。

### 3.3 耗时前三

1. **进程启动 → HTML 开始加载，约 800ms（优化后）**：WebView2 运行时初始化 + 加载嵌入式静态包
   （`index.html` 13.9kB + JS 165.7kB）。这一段占了可操作时间的 80%，但不在我们能改的范围内
   （除非把 JS 包再切小，可数据不支持：解析 165kB 的耗时在 `app-start` 之前就已经包含，且
   `init` 总计才 166ms）。
2. **冷启动时 WebView2 缓存为空，约 +280ms**：FCP 971（热）→ 1251（冷）。
3. **应用自己的 init，约 166ms**：`init:route` 49ms（最大 72）、`init:lang` 11ms、`init:ships` 3ms，
   其余都在 1ms 以内。

### 3.4 tauri dev 的体感延迟主要来自 Vite

同一份代码，在 Vite dev 下用 CDP 量（`headless` Edge，1100×720）：

| 场景 | 结果 |
| --- | --- |
| Vite **冷**（删 `node_modules/.vite`，浏览器缓存清空） | `/@vite/client` 34.1s、`styles.css` 33.5s、`camera.ts` 18.8s、`wormhole-icon.ts` 18.8s、`ship-sprites.json` 18.8s；`domInteractive` 7.6s；整轮 45.0s；**没等到 FCP** |
| Vite **热**（同一服务，浏览器缓存清空） | `main.ts` 1.5s、`env.mjs` 1.3s、`account.ts` 675ms、`greeting.ts` 675ms、`starmap.ts` 630ms；`domInteractive` 8.6s、`loadEventEnd` 11.3s |
| **release** | FCP 971ms（热）/ 1251ms（冷），无逐模块请求 |

结论：`tauri dev` 下那几秒“点了没反应”，主要是 Vite 的依赖预构建与逐模块转换（外加未压缩、
HMR 运行时），不是应用代码变慢。同一份代码打成 release 后冷启动也在 1.3s 内出首绘。
8D 报告的帧间隔数据也能对上：dev 下 p95 12.1ms，release 下 6.4ms。

## 4. 任务 2：按数据做的优化（每项前后对比）

### 4.1 窗口先隐藏创建，首帧后 show（`tauri.conf.json` + `main.ts` + `loading.ts`）

`visible:false` + `backgroundColor:"#0b0f17"`；`bootReady()` 里 `invoke("boot_ready")` 才 `window.show()`。
Rust 侧另有 5 秒兜底线程：若到那时窗口仍不可见就强行 show 并打 `window_shown_by_fallback`。

| | 优化前 | 优化后 |
| --- | --- | --- |
| 窗口可见 | 969ms | 1179ms |
| 那一刻有内容吗 | 没有（FCP 1396） | 有（FCP 971） |
| 空白窗口时长 | **约 427ms** | **0** |

代价是窗口晚出现约 210ms，换来的是“出现即内容”。这是任务书要求的取舍。

### 4.2 背景星图首帧后再挂、解码完淡入（`sky.ts` + `styles.css`）

`#sky` 不再在 CSS 里直接贴 `starmap-2020-2560.webp`；首帧后 `revealSky()` 用 `new Image()` +
`decoding="async"` + `decode()`，成功才置 `data-ready="1"`（`transition: opacity 260ms`），
失败也置位回退（不报错）。占位底色是 `background-color: var(--bg)`。

| | 优化前 | 优化后 |
| --- | --- | --- |
| 冷启动 FCP 与首帧的差 | +377ms（1327 → 1704） | +126ms（1125 → 1251） |
| 热启动 FCP | 1396ms | 971ms |
| 首屏是否等 2560 图解码 | 是 | 否 |

### 4.3 `initMe / initWallet / initPay / initIdentity` 挪到首帧后的空闲回调

`requestIdleCallback`（超时 1200ms），没有就 `setTimeout(60)`。四项合计 **2.8ms**（me 1.9 / wallet 0.9 /
pay 0.1 / identity 0）。**这项收益 <3ms，结构上更对，数据上可以忽略**——如实记下来，不当成绩报。

### 4.4 没做的项（以及为什么）

- **重量级模块动态 import（钱包/支付/认证/舰船库）**：数据不支持。这四块 init 合计 2.8ms，
  改动态 import 会多一次网络往返 + 模块解析，首次进入那几页只会更慢。
- **星图布局 / 虫洞图标构建推迟到首帧后**：首帧必须有星图，推迟等于首帧空白，与 4.1 的目标相反。
  `init:route` 的 49ms 里大头是星表装载与 SVG 构建，推迟它不会让“可操作”更早。
- **舰船贴图缩小版**：`public/ships` 共 1.6MB，但运行时只给当前舰船设 `image.src`
  （`ships.ts:151/230`），其余不请求；`init:ships` 2.9ms。换缩小版要新增二进制素材、重编码，
  却没有测量显示解码成本在关键路径上，所以不做。
- **`decoding="async"` 用在背景**：已包含在 4.2 的 `new Image()` + `decode()` 里。

## 5. 任务 3：背景图帧间隔回归（release 真机，4× 飞行，每组 3 趟）

| 组 | p50 | p95（三趟） | max（三趟） | >20ms 帧数 |
| --- | --- | --- | --- | --- |
| ① 完全移除 `#sky` | 6.1 | 6.4 / 6.7 / 6.4 | 131.4 / 13.5 / 7.4 | 2 / 0 / 0 |
| ② 保留 `#sky`，视差为 0（`transform:none !important`） | 6.1 | 6.4 / 6.7 / 6.4 | 7.1 / 12 / 7 | 0 |
| ③ 现状（视差 + 淡入完成） | 6.1 | 6.6 / 6.5 / 6.4 | 15.9 / 7.1 / 9.7 | 0 |

**结论：图层本身没有可测的开销。** 三组 p50 完全一致、p95 相差 <0.3ms；①组那次 131ms 是偶发尖峰
（连图层都没有也会出现），说明最大值受环境抖动支配，不能拿来比较。

因此**不做烘焙**：任务书写的是“若图层本身造成差异”才烘焙，数据不支持这个前提。
8D 报告里 p95 6.2→12.1 的升高，现在看是 dev 环境（Vite 逐模块 + HMR）与单次采样的噪声，
不是背景图造成的。顺带说明：本步之前“把视差系数设为 0 的 A/B”确实不够——它没排除图层本身，
所以这次补做了“整个移除”的对照。

## 6. 任务 4：启动占位与 Loading 框架

### 6.1 `#boot`

`index.html` body 后一段纯 HTML + 内联 `<style>`：`position:fixed; inset:0; z-index:9999;
background:#0b0f17`，中间 46px 细环（1px 边框，只有上边亮）+ 4px 星点，`boot-spin 1.15s linear infinite`。
不依赖 JS、字体或任何外部文件，浏览器解析到这几行就能画。`prefers-reduced-motion: reduce` 时停转。

CDP 实测（chromium，900×640，CPU 降速 20× 便于观察）：

```json
{"present":true,"leaving":null,"opacity":"1","background":"rgb(11, 15, 23)","zIndex":"9999",
 "box":[874,547],"ring":{"w":46,"border":"rgba(170, 205, 255, 0.85)","anim":"boot-spin","dur":"1.15s"},
 "star":true}
```

加载完成后：`{"boot":false,"canvas":true}`（占位已移除，星图在）。

### 6.2 `src/ui/loading.ts`

- `bootReady()`：`#boot` 加 `.boot-out`（`opacity 0`，200ms）→ 200ms 后 `remove()`，同时
  `invoke("boot_ready")` 显示窗口。
- `showLoading(container, { label })` / `hideLoading(container)`：等待 <150ms 不显示；一旦显示至少 400ms。
  `role="status"`、`aria-live="polite"`、`aria-busy="true"`，`prefers-reduced-motion` 下环不转。
  本步只提供能力，**没有接进任何功能**。
- `parseManifest()`：`kind` 必须是 `css|svg|image|video`；`css` 不需要 `src`/尺寸；其余必须有 `src`
  且 `width>0`、`height>0`；`loop:true` 必须 `durationMs>0`；类型不对按缺失处理、不抛错。
  坏 JSON / `fetch` 失败一律回退 CSS 占位。`video` 只解析不渲染。
- `public/loading/manifest.json` 默认是 `{"kind":"css", ..., "durationMs":1150, "label":"载入中"}`。
- `docs/loading.md`：放哪个目录、字段表、推荐 SVG/CSS > WebM、不推荐 Lottie（要额外带运行时）
  和 GIF（256 色出色带、体积大），以及无障碍与最短显示时间。

### 6.3 真机验证时发现并修掉的 bug（重要）

第一版用 `#sky::before { background: var(--bg) }` 铺占位底色。伪元素画在元素自己的背景图**之上**，
所以图挂上以后整个被盖住——真机上首页和路线页看不到银河，只有星点。浏览器冒烟当时只断言了
`background-image` 存在（DOM 里有），没断言“真的看得见”，所以放过了它。

改成 `#sky { background-color: var(--bg) }`：`background-image` 挂上后自然盖住底色。冒烟补了两条：
等 `data-ready="1"` 确认图真挂上；浅色主题下 0.13 且仍是同一张本地图。

## 7. 验证清单

**人工验证过（release 真机 + 浏览器）**

- 窗口先隐藏、出现即内容（截图：首页含问候语/搜索框/地图/右下订单按钮，背景银河可见）
- 启动占位：CDP 断言存在、尺寸/颜色/动画/星点齐全（截图），200ms 后移除；真机上因为窗口在首帧后
  才显示，肉眼看到的是它淡出的末段——0.18s 间隔抓了 24 帧，抓到的是窗口刚出现时的半透明帧，
  没有抓到整屏占位（这符合设计，不是故障）
- 首页四件套：问候语、地址栏搜索框、订单浮层（当前/历史两页签、空状态文案）、右下订单按钮
- 「我的」页（延迟 init）正常渲染；`切换深浅色` 可用；「扫星榜」正常
- 背景帧间隔三组 × 3 趟（§5）
- `npm run smoke` 36/36；`npm test` 205/205；`npm run build` 通过

**没验证**

- 冷启动的严格定义：没做到“重启电脑后的第一次”，用清空 WebView2 缓存（`EBWebView` 目录）近似
- 系内视图（应保持原样，未逐屏看）
- 逐页的中英文对照（浅色由冒烟断言覆盖，深色人工看过；英文只有问候语与订单文案被冒烟断言）
- 125% 之外的缩放、4K、多屏
- Tauri dev 下的人工体感（只给了 Vite 冷/热编译的量化数据）

## 8. 与任务书不一致的地方

1. **冷启动定义**：做不到“重启电脑后的第一次”，用清空 WebView2 缓存近似，§3.2 已标注。
2. **打点开关**：任务书说“例如 localStorage 或环境变量”，我做成三路（构建期 `VITE_PERF` + 运行时
   localStorage + `?perf=1`）。保留构建期一路是因为：没有构建期的 mark，运行时再打开也量不到起点。
   默认全关，正式构建不输出日志。
3. **任务 0 第三条**要求“覆盖……叫船→开始→停止→历史”的冒烟，实际多做了 36 项（含问候语四种状态、
   页签、Esc、点外关闭、清空两段确认、浅色低透明度、无外网请求）。没少做。
4. **背景帧间隔**：任务书假设可能是图层本身的问题，实测不是，因此**没有**做“压暗烘焙进图片”和
   “浅色预烘焙第二张图”。按“数据为准”处理，未改这两处。
5. **任务 2 的“可以考虑”的项**里动态 import、星图推迟、舰船缩小版都没做，理由在 §4.4。

## 9. 原始输出结尾

`npm test`：

```
ℹ tests 205
ℹ suites 0
ℹ pass 205
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 34761.6687
```

（基线 193 → 205：任务 0 的 orders 4 条 + loading 8 条。）

`npm run build`：

```
rendering chunks...
computing gzip size...
dist/index.html                  13.88 kB │ gzip:  4.01 kB
dist/assets/index-CGJ8oRyS.css   32.41 kB │ gzip:  6.95 kB
dist/assets/core-CwBWH9_g.js      2.87 kB │ gzip:  1.13 kB
dist/assets/index-2DRy1psO.js   165.74 kB │ gzip: 55.33 kB

✓ built in 420ms
```

（JS 160.69 → 165.74 kB：`perf.ts` + `loading.ts` 约 5kB。CSS 32.45 → 32.41 kB。）

`npm run smoke`（结尾）：

```
背景：只用本地星图文件
  ✔ #sky 存在且有背景图 · url("http://127.0.0.1:5179/starmap-2020-2560.webp")
  ✔ 深色下不透明度 0.7 · opacity=0.7
  ✔ 首帧后背景图挂上了 · true
  ✔ 浅色下不透明度 0.13 · opacity=0.13
  ✔ 浅色下还是同一张本地图 · url("http://127.0.0.1:5179/starmap-2020-2560.webp")
  ✔ 背景图被真实请求过 · [...]
  ✔ 没有任何外网请求 · []

清空冒烟留下的本地状态

36/36 通过，用时 5.8s
```
