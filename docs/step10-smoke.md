# Step 10 严格冒烟记录

Windows，Edge headless，SMOKE_REQUIRE_BROWSER=1 npm run smoke。每次先检查 5179 无监听。无旧 Vite 或冒烟浏览器需清理，无复用、探测挂起或清理超时。

临时克隆逐项从原 CSS 注入。to、from 分别从绽开选择器排除对应 data-side。只移除第 1959 行局部规则仍为 55/55，再移除第 657 行全局规则仍为 55/55。最后同时去除第 2951 行图标规则对动画的抑制，验证 reduced-motion 的实际行为。

严格模式故障分别用不监听的 Node 定时器替代 Vite，等待完整 90 秒，以及移除 Edge 调试端口参数，等待完整 25 秒。

## clean1

~~~text
55/55 通过，用时 76.6s
exit=0
~~~

## clean2

~~~text
55/55 通过，用时 73.1s
exit=0
~~~

## to

~~~text
  ✘ 出口 动画名 · 期望 "worm-bloom"，实际 "none"
  ✘ 出口 活动动画 · {"name":"none","active":[]}
53/55 通过，用时 22.6s
exit=1
~~~

## from

~~~text
  ✘ 入口 动画名 · 期望 "worm-bloom"，实际 "none"
  ✘ 入口 活动动画 · {"name":"none","active":[]}
53/55 通过，用时 21.9s
exit=1
~~~

## reducedAll

~~~text
  ✘ reduced-motion 入口 动画名 · 期望 "none"，实际 "worm-bloom"
  ✘ reduced-motion 入口 活动动画 · {"name":"worm-bloom","active":["worm-bloom"]}
  ✘ reduced-motion 出口 动画名 · 期望 "none"，实际 "worm-bloom"
  ✘ reduced-motion 出口 活动动画 · {"name":"worm-bloom","active":["worm-bloom"]}
51/55 通过，用时 23.2s
exit=1
~~~

## timeout

~~~text
开发服务器 90 秒内没起来，跳过浏览器冒烟。
exit=1
~~~

## noport

~~~text
浏览器没写出调试端口（DevToolsActivePort），跳过浏览器冒烟。
exit=1
~~~
