# tools

素材脚本，只在需要重新生成星舰贴图时手动跑一次；正常开发与构建都不依赖它。

## build-ship-sprites.py

把原图批量处理成 `public/ships/*.png` 与 `src/data/ship-sprites.json`
（抠底、左右双舰拆分、统一裁切框、计算锚点与舰身长度）。

- **依赖**：Python 3 与 Pillow（`pip install Pillow`），不需要其它库。
- **源图目录**：`D:\Astra-Guider001\Picture`，文件名按「舰种[-舰种]-名称[-版本].png」命名
  （清单在脚本的 `SHIPS` 里，改图要同步改这份清单）。
- **运行**（仓库根目录）：

  ```
  python tools/build-ship-sprites.py
  ```

- **输出**：覆盖写入 `public/ships/` 下的贴图，并重写 `src/data/ship-sprites.json`。
  跑完先看 `git status`，确认只改动了预期的文件再提交。
- **参数**：`MAX_SIDE`（输出边长上限，默认 360）、`WHITE_TOL`（抠白容差）、`PAD`（裁切留白）
  都在脚本顶部，一般不需要动。

处理规则写在脚本的模块 docstring 里（保留内部白色、待机/启动共用裁切框、锚点取实心舰身中心等），
改脚本前先读一遍。
