# Step 10 真机帧采样

Windows，Node v24.18.0，release exe SHA256 为 98E3CE6881CD3764E3D70ADB7F4CCD6512EB42D32D5C3238B31EBD21E65A26C6。前端 npm run build 后用本机 MSVC 和 Windows SDK 执行 cargo build --release --manifest-path src-tauri/Cargo.toml --features tauri/custom-protocol。每轮单独启动 WebView2 新配置，9223 仅回环，检查可见主窗口句柄。已核查无 Vite、Cargo 或项目开发服务，1420、5179、9223 启动前无监听。保留无关桌面应用。

使用 node scripts/perf/frames.mjs 9223 run.json，第三轮追加 rift。原始文件在桌面报告同级 run1、run2、run3 子目录。星门两轮为 proxima → barnard，游隙为 luytens → uvcet。三轮均 arrived。n 为相邻 flying RAF 间隔数，采样点数为 n+1。单位 ms，分位数按排序后 floor(p × (n−1)) 取值。

|轮次|n|p50|p95|最大|>20 数量|最大间隔对应航段与阶段|
|---|---:|---:|---:|---:|---:|---|
|1|714|6.1|6.2|412.1|8|1/1 星门等待放行|
|2|725|6.1|6.2|478.6|6|1/1 星门等待放行|
|3|2377|6.1|6.2|418.1|10|1/? 游隙等待放行|

逐项复算 raw 与统计字段一致。raw[i] 两端的帧号为 i 和 i+1，各取 phases 中不晚于该帧的最后一条。全部超过 100 ms 的间隔共四个，阶段两端一致。三轮最大值均在 raw[2]，前两轮属于星门等待，第三轮属于游隙等待。第三轮另有 raw[1664] 为 127.2 ms，位于第 3/3 段巡航。第三轮星门在第 2/3 段，等待期未出现超过 100 ms 的间隔。尖峰根因未查清。
