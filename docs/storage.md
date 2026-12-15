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
| `astra:orders` | JSON 数组 | 航程订单列表（订单簿）；订单含 `planKind`，游隙冒险路线额外写可选 `landedAt`（实际落点恒星 id），旧数据缺省兼容。 | `src/core/orders.ts` |
| `astra:pins` | JSON 数组 | 星图上固定/收藏的坐标点，最多保留最近若干条。 | `src/core/pins.ts` |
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
