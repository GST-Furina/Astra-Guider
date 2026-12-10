# tools

素材与数据脚本，只在需要重新生成资源时手动跑一次；正常开发与构建都不依赖它们。

## fetch-rates.mjs

生成 `src/data/rates.json`：2024-01-01 至 2026-11-30 的日均汇率，统一换算成
「1 单位该币种 = 多少 USD」，供应用离线换算使用。应用运行时不联网。

- **依赖**：Node.js 18+（用内置 `fetch`），不需要额外依赖。
- **数据源**：
  - 法币：Frankfurter API（`api.frankfurter.dev`）的 ECB 每日参考价，按日取 `1/rate` 再求平均；
  - 加密：Binance Vision（`data-api.binance.vision`）日 K 收盘价，1000 根/页向前翻页；
  - USDT / USDC 按 ≈1 USD 处理并写进 `meta.notes`，不取行情。
- **运行**（仓库根目录）：

  ```
  node tools/fetch-rates.mjs
  ```

- **输出**：覆盖写入 `src/data/rates.json`，含 `meta`（区间、生成日期、来源、实际样本天数、说明）、
  `usdPerUnit`、`missing`。取不到的币种只进 `missing`，不估算、不插值；界面显示「待补充」。
- **参数**：`--out <路径>` 可改输出位置。
- 自设币种（IUC）不在这个文件里，用 `src/data/currencies.ts` 的 `fixedUsdPerUnit`。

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

## with-msvc.sh

给 `npm run tauri build` 准备 MSVC 链接环境，只在 Windows 的 Git Bash / MSYS2 下用。

- **为什么需要**：本机 PATH 里有 winuxcmd 的 `link.exe` 占位脚本，cargo 会先找到它，报
  `error: linking with `link.exe` failed: exit code 127` / `winuxcmd: command not found: link`。
  脚本把 MSVC 的 `bin\Hostx64\x64` 顶到 PATH 最前，并按 x64 设置 `LIB`、`INCLUDE`。
- **依赖**：Windows + Git Bash（或 MSYS2）+ Visual Studio 的「使用 C++ 的桌面开发」工作负载
  + Windows SDK 10。不需要额外安装东西。
- **运行**（仓库根目录，不加参数时只打印探测结果，不执行命令）：

  ```
  bash tools/with-msvc.sh npm run tauri build
  ```

  也可以直接跑单条 cargo 命令：

  ```
  bash tools/with-msvc.sh cargo build --release --manifest-path src-tauri/Cargo.toml
  ```

- **自动探测**：`vswhere.exe` 找 VS 安装目录（这台机器上它返回空，脚本会退回扫
  `C:\Program Files\Microsoft Visual Studio\*\*`）→ 取 `VC/Tools/MSVC` 下版本最高、
  且带 `bin\Hostx64\x64\link.exe` 的工具集 → 取 `Windows Kits\10\Lib` 下版本最高、
  且带 `um\x64\kernel32.lib` 的 SDK。找不到就报错退出并说明缺什么，不猜路径。
- **手动覆盖**：`ASTRA_MSVC`（VS 根目录）、`ASTRA_WINSDK`（Windows Kits\10 目录），
  例如 `ASTRA_MSVC='/c/Program Files/Microsoft Visual Studio/18/Community' bash tools/with-msvc.sh ...`。
- **自检**：启动时打印探测到的 MSVC / SDK 版本；若 PATH 前置没生效会给出警告。
