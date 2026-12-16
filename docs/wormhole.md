# 虫洞（第 10 步）

虫洞是本作里的虚构结构，不占真实天文数据。所有虫洞数据在 `src/data/wormholes.json`，由 `src/data/wormholes.ts` 的 `sanitizeWormholes` 校验后经 `src/data/catalog.ts` 导出。视觉示例图在 `design/wormhole/types/`。

## 四种类型

| kind | 名称 | 图标（示例图遮罩 + 类型色） | 可用性 |
| --- | --- | --- | --- |
| `stable` | 星门 / Star Gate | `星门.png`：近侧视黑洞 + 斜穿宽环带 | 人人可用，进默认方案 |
| `natural` | 游隙 / Drift Rift | `游隙.png`：多臂漩涡吸积流 | 人人可进；固定出口未知，只在自选序列末尾 |
| `maintenance` | 检修门 / Maintenance Gate | `检修中.png`：正侧视黑洞 + 水平吸积盘，降不透明度 | 维护中，一律不可用 |
| `restricted` | 限制级虫洞 / Restricted Wormhole | `限制级虫洞.png`：细环 + 斜向光刃，无权限时右下角小锁 | 需要 U 级执舰资格或官方舰队（当前占位，恒为否） |

图标库在 `src/ui/wormhole-icon.ts`（`wormholeIconOf(type)` → 图片地址，`createWormholeSvg(type, { size, locked?, title? })`）：图形来自 `design/wormhole/types/` 的四张示例图，裁掉白框、按内容居中裁成正方形并转成透明底（亮度→alpha）后放在 `public/wormhole/{stable,natural,maintenance,restricted}.png`；渲染时把图片当 SVG `<mask>` 用、盖一块矩形上色，颜色仍走 CSS 变量（`--warp` / `--wh-natural` / `--wh-maintenance` / `--wh-restricted`），不写死。星图上每条虫洞常驻显示：固定两端各一个图标，游隙只在入口一个；悬停 `title` 给出中英文名称、端点与状态。

## 数据格式

固定两端的类型：

```json
{ "id": "sun-sirius", "kind": "stable", "from": "sun", "to": "sirius", "cost": 0.1, "condition": "normal", "fictional": true }
```

游隙（没有 `to`，`exits` 是 ≥3 个互不相同、不含入口本身的候选出口恒星 id 数组）：

```json
{ "id": "tyc-drift", "kind": "natural", "from": "altair", "exits": ["vega", "deneb", "sun"], "cost": 0.3, "condition": "normal", "fictional": true }
```

`sanitizeWormholes` 坏条目静默丢弃：必需字段不合法、id 重复、`from === to`、`condition` 非法、`fictional !== true`、非游隙缺 `to`、游隙写了 `to`、`exits` 不足 3 个或含入口自身等都会被丢掉。`condition` 缺省 `"normal"`（保留字段 `busy` / `congested` 暂未使用）。

## 通行成本与权限

- 虫洞成本 = 数据里的 `cost` × `CONDITION_COST[condition]`（`normal: 1`、`busy: 1.5`、`congested: 2.5`，集中在 `src/core/router.ts`）。
- 权限在 `src/core/access.ts`：`canUseWormhole(kind, account)` → `{ ok, reason? }`；`hasGradeU` / `isOfficialFleet` 是第 12 步接入真正等级/舰队前的占位（恒 false）。仅 `import.meta.env.DEV` 下可用 `astra:dev-grade=U` 模拟 U 级。详见 `docs/access.md`。
- 默认方案（`planRoutes`）由调用方传入可用虫洞：`defaultRouteWormholes` 只给 `stable` 与有权限的 `restricted`；`maintenance` 与 `natural` 不进默认方案。不再有全局虫洞勾选。
- 默认方案照旧出 `recommended` / `cruise-shortest` / `wormhole` / `fewest` / `fold` / `supply` / `sightseeing` / `alternative` 等，标签与实际构成一致。方案卡上的“已避开 N 个不可用虫洞”口径：起终点之间存在一条被排除（维护或无权限）的虫洞，且单独用它比本方案更省成本。

## 自选虫洞路线（`planWithWormholes`）

纯函数 `planWithWormholes(stars, fromId, toId, selection, options)`：

- `selection` 是有序 `{ wormholeId, entry: "from" | "to" }`，最多 4 条；游隙必须在末位且只能从入口进。
- 路线结构：起点 → 到第 1 个入口 → 虫洞 1 → 出口到第 2 个入口 → … → 终点；连接段用 `findRoute` 按现有规则找最优。内部尝试三种连接变体：①连接段只允许巡航；②允许折跃；③连接段还允许用其他可用星门（排除本次已指定的虫洞）。
- 去重沿用 70% 重合规则；同一颗星重复经过的绕圈直接拒绝。最终至多返回三条 `kind: "custom"` 路线（实测当前星表下所有单门/双门选择最多只有 2 条，见下方统计说明）；做不到时 `{ plans: [], reason }`，`reason` 取值 `empty | tooMany | unknown | unavailable | maintenance | restricted | naturalNotLast | unreachable | loop`。
- 检修门与无权限的限制级被拒绝；确定性（同样输入同样输出）。
- 为什么是“至多三条”：三种连接变体仍沿用 70% 去重，单门/双门枚举中大量结果重合。实测（半径 9 ly、仅默认星门可用）：单门选择 16 种入口端 × 650 组有序起终点 = 10,400 组，产出 0 条 6,108 组、1 条 3,094 组、2 条 1,198 组、3 条 0 组；双门选择（224 种有序双门+入口端组合 × 650 组起终点）= 145,600 组，产出 0 条 133,574、1 条 10,486、2 条 1,540、3 条 0。没有出现 3 条，所以界面与文档只承诺“至多三条”；内部仍保留三种尝试，不夸大结果。

## 统计口径（`scripts/step10-stats.mjs`）

- 第 2 组标签“零权限：仅星门（stable）可用”：`defaultRouteWormholes(WORMHOLES, null)` 在当前占位权限下只放行 stable，因此含虫洞方案占比 **55.3%** 是“零权限（仅星门）”的下界，不是 U 级或含限制级的上限。
- 第 3 组标签“星门 + 限制级（stable + restricted）”：把限制级也放入默认规划，仅作对照，不做实际权限校验。
- 另加“模拟 U 级”一组：与开发环境 `astra:dev-grade=U` 时的默认方案一致（stable + restricted）；当前占位下它与第 3 组数值相同（含虫洞方案 55.8%），接入真正等级系统后才会分化。

## 游隙冒险路线

- 选中含游隙（末位）的序列时，额外生成一条 `kind: "adventure"` 路线：`plan.segments` 是到游隙入口的前缀，`plan.adventure = { naturalId, entryId, naturalLegIndex, candidates }`，每个候选是 `{ exitId, segments }`（前缀、游隙段和出口之后的完整路线）。卡片显示“出口未知（候选 N 个）”“有风险”和预计耗时范围（最短–最长，来自各候选整条路线的时间线时长）。
- 出发时（点开始）以出发时间作为种子调用 `resolveNaturalExit(wormhole, seed, canReach)`，只在能到达终点的候选出口里加权随机（`NATURAL_EXIT_WEIGHTS` 缺省全相等，可调）。整条路线在出发时确定，揭晓前用前缀和零跨度入口生成独立时间线，按 naturalLegIndex 在 worm-switch 结束时切入完整时间线的 worm-exit 首帧。重新出发（停止后再开始）重抽；暂停/继续不重抽。
- 揭晓前星图只画到入口（`plan.segments`），入口旁有 “?” 标记（`StarMapHandle.setUnknownExit`）；穿越完成（`worm-exit` 帧）瞬间揭晓：星图补上出口之后的路线、清掉 ?，并弹出“游隙把你送到了 {恒星名}”提示（星图 toast）。HUD 航段显示“虫洞（游隙）”。
- 航程订单记 `planKind: "adventure"`，揭晓时写入可选 `landedAt`（实际落点恒星 id）；旧订单没有该字段仍可读。

## 界面（路线页）

- 点击星图虫洞图标：选中并以点击端为入口；点同一条的另一端换方向（保持顺序位置）；再点同一端取消。选中的图标高亮并显示顺序数字。点检修门或无权限的限制级不选中，状态行提示原因。
- 路线面板“虫洞序列”区：每行 [序号][图标][名称 A→B][换方向][上移][下移][移除]，最多 4 条；“添加虫洞”下拉是键盘/触屏替代入口；“按所选虫洞生成路线”“清除选择”按钮。游隙加入时自动排末位，上移越过其他虫洞会给提示。改起点/终点会清空选择并在状态行说明。
- 指定虫洞路线单独成组：标题“指定虫洞路线（N）/ Custom wormhole routes (N)”，卡片标签“指定虫洞”，同样可点选、可开始导航，飞行中锁定规则与默认方案一致。
- 方案卡虫洞统计：“虫洞 N 次（星门 a、游隙 b…）”；HUD / 航段 / 图例使用具体类型名（虫洞（星门）/（游隙）/（限制级虫洞））。图例列出四种虫洞图标与名称。

## 第十步二次复算

运行 `node scripts/step10-stats.mjs`。半径 9 ly，26 颗恒星有 650 对不同的有序起终点。仅统计默认可用的 6 条星门，每条可从两端进入。双洞有先后顺序，第二洞排除第一洞的两个方向。下表只计指定虫洞方案。

|序列|组合数|无方案|一条|两条|三条|
|---|---:|---:|---:|---:|---:|
|单洞|12 × 650 = 7,800|3,508|3,094|1,198|0|
|双洞|12 × 10 × 650 = 78,000|65,974|10,486|1,540|0|

这两组穷举均满足至多三条的上限，实际最多两条。原统计误纳入额外入口，旧数字作废。

揭晓前 HUD 标注“到游隙入口 / To Rift entrance”，显示前缀剩余距离。空前缀时距离为零，取景以入口为中心。揭晓后 HUD 恢复全程剩余距离，卡片、统计行、航段及订单同步更新。
