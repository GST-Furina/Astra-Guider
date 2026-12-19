# 本地存储（localStorage）键一览

所有键都在 `astra:` 前缀下。`src/core/store.ts` 是唯一的读写入口；读不出来、值不合法、存储被禁用时都退回默认值，不抛错。本文件只描述格式，不含任何真实用户数据。

## 版本与迁移

| 键 | 格式 | 说明 |
| --- | --- | --- |
| `astra:schema` | 整数字符串（当前 `1`） | 本地存储版本号。应用启动时由 `ensureSchema()` 检查：缺失或损坏按 `0` 处理并升到 `1`（首次运行写入 `1`）；比程序支持的版本新时不降级、不清数据，只在诊断信息里记一条。迁移通过 `registerMigration(toVersion, fn)` 注册。 |

## 版本 1 的全部业务键

| 键 | 格式 | 用途 | 定义位置 |
| --- | --- | --- | --- |
| `astra:account` | JSON 对象（白名单字段） | 认证后的本地账户档案：`verified`、`role`（`user`/`captain`）、`accountNo`、`name`、`nationality` 等；只存白名单字段，`boarding` 等旧字段会被清理。 | `src/core/account.ts` |
| `astra:currency` | 币种代码字符串，如 `CNY` | 钱包当前选择的显示币种。 | `src/ui/wallet.ts` |
| `astra:lang` | `zh` / `en` | 界面语言。 | `src/ui/lang.ts` |
| `astra:orders` | JSON 对象 | current 与 history 构成订单簿。mode 为 official 或 simulation，旧版缺失时保持未分类。landedAt 是游隙出口，最终目的地使用 subId 或 toId。 | `src/core/orders.ts` |
| `astra:navigation:<账户号或guest>` | JSON 对象 | home 固定为 home，dock 是正式停靠点，simulatedDock 是模拟停靠点，lastView 保存星图中心、相对全图缩放倍率与投影。schematic 为 true 表示示意图，缺省按旧版俯视图恢复。 | `src/core/navigation.ts` |
| `astra:favorites:<账户号或guest>` | JSON 数组 | 13C 天体收藏，以目录对象 ID 保存，与两种投影的坐标收藏点独立。搜索历史和分享预览不写入。 | `src/ui/searchbar.ts` |
| `astra:pins:schematic` | JSON 数组 | 示意图收藏点，使用固定 32 × 18 示意平面坐标，最多 50 条。切换投影不改写另一组收藏。 | `src/core/pins.ts` |
| `astra:pins` | JSON 数组 | 俯视投影上的收藏点，坐标以光年计，最多 50 条。 | `src/core/pins.ts` |
| `astra:ship` | 舰船 id 字符串 | 当前选择的舰船。 | `src/ui/ships.ts` |
| `astra:shipSize` | `small` / `medium` / `large` | 星图上舰身显示大小。 | `src/ui/settings.ts` |
| `astra:subscribe-log` | JSON 数组 | 订阅/退订操作记录（演示）。 | `src/core/subscription-log.ts` |
| `astra:theme` | `dark` / `light` | 手动选择的主题；未设置时跟随系统。 | `src/ui/settings.ts` |
| `astra:unit` | `ly` / `km` | 距离单位。 | `src/ui/settings.ts` |
| `astra:errors` | JSON 数组，元素 `{ at: number, kind: "error"\|"rejection"\|"diagnostic", message: string }` | 全局错误环形缓冲，最多最近 20 条；消息截断到 300 字符，已去掉账户姓名/账号、邮箱与用户目录名。存储不可用时静默。 | `src/ui/errors.ts` |
| `astra:perf` | `1` 或不存在 | 为 `1` 时构建包（`VITE_PERF=1`）开启启动打点；默认不写此键。 | `src/ui/perf.ts` |

排序按用途分组，无优先级含义。`astra:schema` 与 `astra:errors` 是本步新增；`astra:perf` 是调试开关，不走 `store.ts` 的前缀封装，但键名仍在此前缀下。

## 不落盘的数据

- 支付密码只存在内存（`src/core/passcode.ts`）。
- 登舰资格只在本次运行内有效（`src/core/boarding.ts`），旧版本可能留在 `astra:account` 里的 `boarding` 会在启动时被清掉。

## 第十二步模拟账本

`astra:demo-wallet:<账户号>` 保存模拟余额、当前有效的虚构舰长卡、认证与支付流水。访客使用 guest，首次认证时转到新账户。换发保留旧卡等级、尾号、申请时间和版本，完整卡号与六位 CVV 仅保留当前卡。演示卡数据以明文存于本机，请勿填写真实支付资料。重置演示数据清空当前账本。密码仍只保存在本次运行内。

自动购汇先扣目标币余额，差额选一种余额足够的来源币。采用应用内置样本汇率。没有定价的订阅只登记模拟结果，不扣款。模拟消费入口位于钱包首页。账本以单窗口本地演示为使用场景，不提供跨设备同步。

### 卡背署名

当前有效卡的 signature 字段保存显示开关、语言、书体、墨色及可选署名写法。旧卡默认隐藏，英文、黑金，中文默认行书。署名写法留空时使用昵称，不调用在线翻译。关闭显示保留本机偏好。更改署名不重发卡片，也不写入历史流水。

## 第十三步 A · 兼容规则

沿用版本 1，新增键不要求重写旧订单。首次缺少导航记录时从 HOME 初始化，保留账户、订单簿、钱包及选船设置。后续读取已有停靠点，不从历史反推。高版本不初始化或写入导航记录。

订单簿仍为本机共享。按正式、模拟、旧版未分类各保留最近 30 条。历史订单显示正式及带旧版标识的记录，历史模拟订单仅显示 simulation。界面清空仅作用于模拟历史。自由起点航线写模拟订单，正式航行入口另行接入。到站才更新相应舰位，每次启动显示全图，手动恢复只改星图镜头。途中续飞尚未接入。

首页空闲显示偏好使用本机键 `astra:idle-map`。sky 为仅星空，stars 保留星图与名称，off 保留工具栏。

## 第十三步 D · 太阳系正式航行

正式航程使用现有订单簿，mode 为 official，planKind 为 solar，fromId 和 toId 直接保存停靠对象 ID（含 home）。owner 为启航账户号或 guest，elapsed 为暂停时已飞行的秒数。旧订单无需补字段。关闭近景、页面隐藏或正常离页时保存进度，重新打开后手动继续，不计算离线时间。异常退出可能回到上次保存点。模拟路线仍沿用原来的暂停逻辑。

正式起点读取当前账户 dock。规划和启航不改 dock，抵达后更新并复读，再归档订单。订单簿与导航记录仍为分键写入，不保证异常断电或多窗口并发下的原子性。正式航程未结束时模拟入口禁止启航或叫船，切换账户后需回到原账户继续。
