# 启动性能：A/B 测量、800ms 拆解与原生启动画面

本文记录第九步的启动测量方法、数据与结论。所有数字来自本机实测，测量脚本入库在
`scripts/perf/measure-startup.ps1`。只改应用自身，没有修改系统安全设置、WebView2 运行时或用户数据目录。

## 1. 测试环境与口径

- 机器：Windows 11 家庭版 10.0.26300，AMD Ryzen 7 7445H（6 核 12 线程），15.3 GB 内存。
- WebView2 Runtime：**158.0.4370.61**。
- WebView2 用户数据目录：`C:\Users\15K\AppData\Local\com.gstfurina.astraguider\EBWebView`（只记录，不改）。
- 构建：`npm run tauri build -- --no-bundle`，设置 `VITE_PERF=1`（前端打点）与 `ASTRA_PERF_LOG=1`（Rust 打点）。
- 两个版本交替运行（A/B/A/B…），每个版本 **10 次**，记录中位数、四分位距（Q1–Q3）与最大值。
- **热启动（warm）**：保留 WebView2 用户数据目录；脚本启动前已完整运行过一次。
- **冷启动（cold）**：每次运行前删除 WebView2 用户数据目录（`EBWebView`）。这不是重启级的“系统冷启动”：
  Windows 文件缓存、驱动缓存与杀毒软件状态仍然热，因此这里的数据是“清空 WebView 配置的冷启动”，
  不等同于刚开机的第一次启动。任务书要求的“做不到就说明做法”指的就是这一点。
- 轮询窗口可见时只认本进程的可见顶层窗口（主窗口类 `Tauri Window` 且矩形 ≥ 200×120），
  避免把 Tauri 的 14×14 事件线程窗口或其它 Tauri 应用窗口误判为已显示主窗口。
- 计时原点与分段：
  `spawn → main() → setup_entry → page_load_started → boot_ready → 主窗口可见`。
  前端报告里有 `first-frame`（每轮必有）与 `FCP`（浏览器可能不报告）。**Cargo 配置对比使用 `first-frame`**，
  因为少数 run 的 FCP 为空，用 FCP 会把慢启动丢掉、造成选择偏差。

用法示例：

```powershell
powershell -NoProfile -File scripts/perf/measure-startup.ps1 `
  -Exe builds\head.exe -ExeB builds\base.exe -Mode warm -Runs 10 -OutFile warm.json
```

脚本失败时会打印临时日志末尾 10 行（日志路径见 JSON 的 `log_path`）。

## 2. B1：受控 A/B（当前 HEAD vs 70a9df1）

A 侧为当前 HEAD（带 `ASTRA_PERF_LOG` / `VITE_PERF` 打点），B 侧为重构前的 `70a9df1`。
注意：`70a9df1` 没有启动打点，且配置为 `visible: true`（窗口很早就显示、布局还没画），
所以它只有“spawn → 窗口可见”这一项外部可测数据，无法给出内部分段或内容就绪时间。
这里如实列出并把它当作“旧版窗口何时出现”的对照，不用它来计算“首帧何时画好”。

### 热启动（10 次，单位 ms）

| 分段 | 中位数 | Q1 | Q3 | 最大 |
| --- | ---: | ---: | ---: | ---: |
| spawn → main() | 13.2 | 12.4 | 14.4 | 146.5 |
| main() → setup_entry | 763.1 | 729.6 | 788.2 | 824.9 |
| setup_entry → page_load_started | 35.3 | 31.9 | 36.3 | 39.5 |
| page_load_started → boot_ready | 120.6 | 119.5 | 127.9 | 147.3 |
| boot_ready → 主窗口可见 | 76.7 | 70.4 | 81.1 | 88.7 |
| **spawn → 主窗口可见（合计）** | **1021.6** | 980.5 | 1047.6 | 1107.2 |
| spawn → FCP | 870.0 | 853.4 | 908.4 | 927.2 |
| spawn → first-frame | 895.2 | 867.5 | 917.3 | 973.7 |
| 其中 page_load_started → FCP | 72.1 | 58.1 | 83.4 | 160.4 |

### 冷启动（每次删除 EBWebView，10 次，单位 ms）

| 分段 | 中位数 | Q1 | Q3 | 最大 |
| --- | ---: | ---: | ---: | ---: |
| spawn → main() | 10.1 | 9.0 | 11.8 | 151.9 |
| main() → setup_entry | 956.9 | 939.7 | 985.7 | 1061.5 |
| setup_entry → page_load_started | 30.5 | 26.8 | 33.9 | 35.3 |
| page_load_started → boot_ready | 149.7 | 142.4 | 165.3 | 177.1 |
| boot_ready → 主窗口可见 | 61.1 | 57.8 | 65.4 | 70.2 |
| **spawn → 主窗口可见（合计）** | **1211.4** | 1183.1 | 1270.4 | 1404.7 |
| spawn → FCP | 1508.7 | 1471.3 | 1568.7 | 1586.6 |
| spawn → first-frame | 1122.8 | 1094.9 | 1165.1 | 1228.7 |
| 其中 page_load_started → FCP | 499.5 | 477.3 | 507.2 | 599.1 |

对照（只有外部可见时间，单位 ms）：

| 版本 | 热启动 spawn → 窗口可见（中位数，Q1–Q3，最大） | 冷启动 spawn → 窗口可见 |
| --- | --- | --- |
| 70a9df1 | 123.5（120.6–124.5，138.1） | 93.9（90.3–101.6，107.9） |
| 当前 HEAD | 1021.6（980.5–1047.6，1107.2） | 1211.4（1183.1–1270.4，1404.7） |

结论：旧版是“窗口先出现、内容后画”；当前版本把窗口显示推迟到首帧之后，所以窗口可见时间变晚，
但一出现就已经有内容（热启动 FCP 870ms 早于窗口可见 1022ms）。两者不是同一口径的“谁更快”，
不能拿 123ms 与 1021ms 直接比较。

## 3. B2：约 800ms 的黑盒拆解

用 B1 的 HEAD 分段，热启动从 spawn 到窗口可见约 1022ms，冷启动约 1211ms：

| 部分 | 热启动 | 冷启动 | 占窗口可见时间（热/冷） |
| --- | ---: | ---: | ---: |
| setup_entry 之前：spawn → main() + main() → setup_entry | 13.2 + 763.1 = **776.3ms** | 10.1 + 956.9 = **967.0ms** | 76% / 80% |
| setup_entry → page_load_started | **35.3ms** | **30.5ms** | 3.5% / 2.5% |
| 页面加载到 boot_ready（页面自身工作） | 120.6ms | 149.7ms | 12% / 12% |
| boot_ready → 窗口可见（show + 系统呈现） | 76.7ms | 61.1ms | 7.5% / 5% |

即“setup_entry 前的 Tauri/WebView2 初始化”是大头（热启动约 763ms、冷启动约 957ms），
`setup_entry` 到页面开始加载只有 30–35ms。800ms 里能归到页面代码的只有约 120–150ms。

### Cargo release 配置受控实验

每个配置单独构建 release exe，按 B1 相同的交替方法对 baseline（当前配置）各测 10 次热 + 10 次冷，
比较 **first-frame 中位数**（单位 ms）与 exe 大小：

| 配置 | exe 大小 (bytes) | 热启动 baseline → 实验（变化） | 冷启动 baseline → 实验（变化） | 计划次数 | 完成次数 | 失败次数 | 采用？ |
| --- | ---: | --- | --- | ---: | ---: | ---: | --- |
| baseline（本仓库当前配置） | 6,498,816 | — | — | 20 | 20 | 0 | — |
| `lto = "thin"` | 6,735,360 | 1073.6 → 1001.1（-6.8%） | 953.2 → 976.6（+2.5%） | 20 | 20 | 0 | 否（冷热不一致） |
| `codegen-units = 16` | 6,707,200 | 931.8 → 912.1（-2.1%） | 919.2 → 919.0（0.0%） | 20 | 20 | 0 | 否（<5%） |
| `opt-level = "s"` | 5,325,824 | 847.7 → 851.9（+0.5%） | 861.9 → 864.1（+0.3%） | 20 | 20 | 0 | 否（变慢） |
| `panic = "unwind"` | 10,494,464 | 1132.2 → 1106.7（-2.2%） | 1130.8 → 1116.2（-1.3%） | 20 | 20 | 0 | 否（<5%，体积大） |
| `strip = false` | 6,497,280 | 969.2 → 907.2（-6.4%） | 942.7 → 943.0（0.0%） | 20 | 20 | 0 | 否（冷启动无改善） |

口径：计划次数 = 热 10 + 冷 10；完成次数 = 拿到每轮必有 first-frame 并计入中位数的轮次；
失败次数 = 进程异常/未拿到 first-frame 的轮次（本轮 0）。FCP 缺样不计失败，单独在注中说明。

当前配置保持：`codegen-units = 1`、`lto = true`（fat）、`opt-level = 3`、`panic = "abort"`、`strip = true`。
注：若只看 FCP，`strip = false` 与 `lto = "thin"` 会出现 >5% 的“改善”，但它们的 FCP 样本数不足 10
（漏掉了较慢的 run），用每轮必有的 first-frame 复核后并不稳定，因此不采用。
结论：**没有配置在热、冷两种口径下都稳定改善 ≥5%**，不为了数字改 release 配置。

### 瓶颈归属

- 应用代码能控制的：前端首帧前的工作（`page_load_started → boot_ready` 约 120–150ms）、
  窗口显示时机（`after boot_ready` 约 60–77ms）、资源体积与解码顺序。第八步E已把背景图解码推迟到首帧之后，
  所以“窗口出现时内容已画好”。
- 应用控制不了的大头：`main() → setup_entry`（约 760–960ms）在 Tauri `Builder::run` 创建事件循环、
  创建 WebView2 运行时与初始化窗口的过程中，主要是 WebView2 Runtime 加载、进程/DLL 启动与系统调度。
  Cargo 配置实验也没有可复现的收益。
- 因此感知上的“启动快”主要来自：**窗口出现时不再有空白的 WebView**（隐藏窗口直到首帧），
  以及 B3 的原生启动画面在 WebView 初始化期间给用户一个立即可见的状态。它们不缩短底层初始化时间，
  但消除了“点了以后几百毫秒没有任何东西”的空白感。

### 第十步补充：最小 Tauri 空应用与原生启动画面 A/B（2026-12-15）

**0.3a 最小 Tauri 空应用**：在仓库外 `D:\Astra-Guider001\tauri-min-probe` 建了一个只做 Tauri 初始化的空应用
（tauri 2.13.0，同一 release profile，`cargo build --release --features tauri/custom-protocol`；不入库）。
`main()` 开头记 `process_start`，setup 闭包开头记 `setup_entry`，只在设了 `TMIN_PERF_LOG=1` 时写 `%TEMP%\tauri-min-boot.log`。
先预热 1 次；热启动保留 WebView2 数据目录（`%LOCALAPPDATA%\com.gstfurina.minprobe\EBWebView`），
冷启动每次运行前删除该目录；各 10 次（单位 ms）：

| 口径 | 中位数 | Q1 | Q3 | 最大 | 10 次排序 |
| --- | ---: | ---: | ---: | ---: | --- |
| 热（保留 EBWebView） | 881.4 | 826.0 | 904.5 | 937.8 | 791.3, 818.3, 826, 827.5, 845.4, 881.4, 890.1, 904.5, 916.4, 937.8 |
| 冷（每次删 EBWebView） | 1043.3 | 934.4 | 1060.4 | 1195.2 | 827.4, 847, 934.4, 939.3, 949.9, 1043.3, 1045.8, 1060.4, 1096.3, 1195.2 |

结论：最小空应用的 `main() → setup_entry` 也是约 0.8–1.0s（热 881ms / 冷 1043ms），
与 Astra-Guider 第九步的 763ms / 957ms 同一量级（甚至略高）。
说明这段耗时是本机 **Tauri/WebView2 初始化固有开销**，不是应用代码造成，不再追；
应用能改善的只有窗口显示时机（等首帧）与启动画面陪伴（B3）。

**0.3b 原生启动画面是否影响 `main() → setup_entry`**：`src-tauri/src/main.rs` 增加仅在 `ASTRA_PERF_LOG`
存在时才识别的 `ASTRA_NO_SPLASH=1`（正式运行不设 `ASTRA_PERF_LOG` 时行为不变）。
用 `measure_splash.tmp.ps1` 交替跑 10 轮 × [有启动画面, 无启动画面]（热启动，每次删日志后启动，读到 `window_shown` 或 10s 即杀掉），
记录 `process_start → setup_entry`（main_to_setup）与 `process_start → window_shown`（total）：

| 口径 | 有启动画面 | 无启动画面 | 差 |
| --- | ---: | ---: | ---: |
| main→setup 中位数 | 320.2 | 303.0 | +17.2（+5.7%） |
| window_shown 合计中位数 | 550.6 | 504.8 | +45.8（+8.3%） |

有画面 main→setup 排序：278.8, 282.7, 285.8, 295.7, 307.2, 333.1, 357.9, 376.2, 401, 448.7；
无画面：250.6, 254, 259.4, 269.3, 279.5, 326.4, 329.2, 334.9, 341, 356.6。
结论：启动画面本身代价很小（十几到几十 ms，含创建/销毁窗口与系统调度噪声），远不是瓶颈，保留。
注：本批数字在带 `custom-protocol` 的 release exe 上测得，热状态比 B1 更热，故 main→setup 绝对值（约 300ms）
低于 B1 的 763ms；两批不做横向比较，只用同批 A/B 的差值。另：普通 `cargo build --release` 不带
`--features tauri/custom-protocol` 时该 exe 会按 dev 模式去连 `devUrl`（127.0.0.1:1420），测发布版需注意。

### 杀毒软件影响（需要用户手动验证）

如果你怀疑杀毒软件/Defender 影响启动，可以自己手动做对照，本文和脚本**不会**改任何安全设置：

1. 记录当前版本 10 次热启动/冷启动中位数（`measure-startup.ps1`）。
2. 在 Windows 安全中心里临时给 `astra-guider.exe` 所在目录加排除项（仅测试用），再测 10 次。
3. 测试后删除排除项，比较两组中位数；不要长期关闭实时保护。

## 4. B3：原生启动画面

门槛：B2 得到 `main()` 到页面首帧的中位数 ≥ 400ms 才实现。实测热启动 FCP 870ms / first-frame 895ms，
冷启动 FCP 1509ms / first-frame 1123ms，均远大于 400ms，**通过门槛，已实现**。

实现（`src-tauri/src/splash.rs`，仅 `cfg(windows)`）：

- `main()` 最前面（`mark_process_start()` 之后）在独立线程创建无边框原生小窗；不依赖 WebView。
- `WS_POPUP` + `WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE`，不出现在任务栏、不抢焦点。
- 纯色深底 `#0c1420`，中央一个静态浅蓝四角星（GDI 绘制），没有文字、没有外部素材、没有新增 JS 依赖。
- 340×200 DIP，用 `GetDpiForSystem` 换算物理像素（高 DPI 下大小正确），在主显示器工作区居中
  （多显示器下定位到主屏；主窗口配置 `center: true`，同样在主屏）。
- `boot_ready` 里 `window.show()` 成功后立即销毁；5 秒 fallback 的 `show()` 成功后也销毁。
  任何创建/绘制/依赖失败都静默返回，没有启动画面也照常启动。
- 唯一新增的 Rust 直接依赖是 `windows = "0.62"`（与 Cargo.lock 已有传递依赖同版本），只开了
  Foundation / Gdi / LibraryLoader / HiDpi / WindowsAndMessaging 五个 feature。

本机验证（带打点 release 构建）：独立探测线程按进程 ID 跟踪窗口，启动画面约 230ms 出现，主窗口约 1165ms
可见，随后启动画面消失（`boot_ready` 957ms、`window_shown` 973ms；外部可见时间受轮询间隔影响）。
视觉与真机验证记录见《第九步报告》。
