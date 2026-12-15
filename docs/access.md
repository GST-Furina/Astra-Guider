# 虫洞权限占位（第 10 步）

`src/core/access.ts` 提供 `canUseWormhole(kind, account)`，用于决定某种类型的虫洞当前是否可用。
**这是占位实现，不是最终的权限系统。** 等级系统与官方舰队都还没做，第 12 步会用真正的等级/舰队模块替换这里。

| 类型 | 当前结果 | 原因 |
| --- | --- | --- |
| `stable` 星门 | 可用 | — |
| `natural` 游隙 | 可用 | — |
| `maintenance` 检修门 | 不可用 | `维护中` |
| `restricted` 限制级虫洞 | 不可用（等第 12 步） | `需要 U 级执舰资格` |

## 占位函数

- `hasGradeU(account)`：等级系统还没有，普通路径恒返回 `false`。
- `isOfficialFleet(account)`：官方舰队还没有，恒返回 `false`。

## 开发环境模拟

为了手工测试「有权限的限制级虫洞」，仅当 Vite 开发构建（`import.meta.env.DEV === true`）时，
`hasGradeU` 会读取 `localStorage.getItem("astra:dev-grade")`，等于 `"U"` 就当作拥有 U 级执舰资格。

```js
localStorage.setItem("astra:dev-grade", "U"); // 开发环境
localStorage.removeItem("astra:dev-grade");   // 取消模拟
```

正式构建里 `DEV` 被 Vite 折叠成 `false`，读取 localStorage 的分支不会进入产物。

## 默认方案过滤

`defaultRouteWormholes(wormholes, account)` 只返回默认方案可用的虫洞：

- `stable` 总是可用；
- `restricted` 仅在 `canUseWormhole` 通过时可用；
- `maintenance` 与 `natural` 不进默认方案。

调用方（路线页）把过滤结果传给 `planRoutes`；`planRoutes` 本身保持纯函数，不读 localStorage、不看账号。

## 未改动的东西

本步没有修改认证、资格（`boarding.ts` / `identity.ts`）、钱包、支付、订阅模块。
