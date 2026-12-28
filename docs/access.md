# 虫洞与星门通行规则

导航按当前已认证账户的航务记录筛选路线。限制级通行需要账户号与记录所有者一致、已获得 U 级资格、已持有并启用 U 级卡，且该卡未挂失。读取失败、切换账户和未登录时不授予限制级通行。旧导航不会拿测试控制台的资格替代本人资格。

| 类型 | 导航可用范围 | 航务直达订单 |
| --- | --- | --- |
| `stable` 稳定星门 | 可参与默认规划 | 直连星系之间可报价 |
| `restricted` 限制级 | 通过资格检查后可参与默认规划 | 下单时重新核对本档有效 U 卡 |
| `maintenance` 检修门 | 维护期间关闭 | 不可下单 |
| `natural` 游隙 | 可指定冒险方案，默认方案不选 | 不作为直达星门出售 |

导航在页面切入、航务变更或窗口重新获得焦点后更新资格。已在执行的模拟航程保留当前方案。官方舰队授权尚未接入，`isOfficialFleet` 保持关闭。测试控制台可以在其专用档案内演练 U 级下单。

## 开发环境模拟

为了手工测试「有权限的限制级虫洞」，仅当 Vite 开发构建（`import.meta.env.DEV === true`）时，
`hasGradeU` 会读取 `localStorage.getItem("astra:dev-grade")`，等于 `"U"` 就当作拥有 U 级执舰资格。

```js
localStorage.setItem("astra:dev-grade", "U"); // 开发环境
localStorage.removeItem("astra:dev-grade");   // 取消模拟
```

正式构建里 `DEV` 被 Vite 折叠成 `false`，读取 localStorage 的分支不会进入产物。

## 验证

运行 `node --test tests/access.test.ts` 可复核挂失、换卡、账户不符和维护状态。旧导航使用 `defaultRouteWormholes` 过滤输入，规划器本身不访问账户或本地存储。
