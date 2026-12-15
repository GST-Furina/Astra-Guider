# 启动占位与 Loading 素材

两件事分开放：

- **启动占位 `#boot`**：写在 `index.html` 里的纯 HTML + 内联 CSS，深色底 + 一圈缓慢旋转的细环 + 一颗小星点。
  它在浏览器解析到那几行时就能画出来，不依赖 JS、字体或任何外部文件；也是 Tauri 窗口先隐藏、
  首帧画完再显示时用户看到的第一眼内容。首帧之后由 `src/ui/loading.ts` 的 `bootReady()` 淡出（200ms）并移除。
- **局部 Loading（`showLoading` / `hideLoading`）**：留给以后「某个区域在等数据」用的覆盖层。
  这一版只提供能力，没有接进任何功能。`showLoading` 显示时会读取 manifest（整个会话只读一次并缓存）：
  `kind` 为 `svg` / `image` 时用 `<img>`（`decoding="async"`，`alt` 走 `t()`，宽高取 manifest 的
  `width` / `height`）替换内置 CSS 圆环；`loop` 与 `durationMs` 描述的动画由素材自身负责，不额外加 CSS。
  读取失败、字段不合法、未知 kind、图片触发 `error` 都回退到 CSS 圆环，不抛错。
  **素材目前只影响 `showLoading` 覆盖层**：启动占位 `#boot` 始终是纯 CSS 圆环，不读 manifest。

## 怎么替换 Loading 素材

1. 把素材放进 `public/loading/`（会原样出现在 `dist/loading/` 下，URL 即 `/loading/<文件名>`）。
2. 改 `public/loading/manifest.json` 描述它。字段：

   | 字段 | 类型 | 说明 |
   | --- | --- | --- |
   | `kind` | `"css" \| "svg" \| "image" \| "video"` | 素材类型。`css` 表示用内置的 CSS 占位，不需要 `src` |
   | `src` | string | 素材路径，`/loading/xxx`。`kind: "css"` 时留空 |
   | `width` / `height` | number | 素材的原始像素尺寸，用来占位防止跳动；`css` 时为 0 |
   | `loop` | boolean | 是否循环播放（`css` 分支也会保留显式 `false`） |
   | `durationMs` | number | 一轮时长（毫秒）。`loop: true` 时必须给；仅作素材信息透传 |
   | `label` | string（可选） | 无障碍文案，会进 `role="status"` 的 `aria-live` 区域 |

3. 默认就是我们自己的 CSS 占位：

   ```json
   { "kind": "css", "src": "", "width": 0, "height": 0, "loop": true, "durationMs": 1150, "label": "载入中" }
   ```

**读不到 / 坏 JSON / 缺字段 / 未知 `kind`** 一律回退到 CSS 占位，不报错、不阻塞启动
（解析规则见 `parseManifest`，`tests/loading.test.ts` 覆盖了这些情况）。

`video` 目前只做了解析与接口，没有实现渲染（`showLoading` 遇到 `video` 仍用 CSS 圆环）。

## 格式建议

优先 **SVG / CSS 动画**，其次 **WebM**（体积小、可透明）：

- SVG/CSS 是矢量的，任何缩放都清晰，不需要解码，启动时零等待。
- WebM 适合确实需要视频质感的场合，但要多一次解码和内存占用。
- 不推荐 **Lottie**：要额外带一个运行时库，为一个占位动画引入依赖不划算。
- 不推荐 **GIF**：256 色调色板会出色带，文件还比同效果的 WebM 大好几倍。

## 无障碍与主题

- 覆盖层带 `role="status"`、`aria-live="polite"`、`aria-busy="true"`。
- `prefers-reduced-motion: reduce` 时启动占位的旋转动画停止（不转仍能表示「在等」）。
- 启动占位固定深色 `#0b0f17`：这时候主题还没应用，写死才不会闪一下浅色再变深。

## 最短显示时间

避免「闪一下就没」：

- 等待不足 **150ms** 的调用根本不显示（`shouldReveal`）。
- 一旦显示，至少保持 **400ms**（`remainShowMs`），哪怕数据提前回来也等满再收。
