// 第二步（空框架）：仅初始化 Tauri 应用，不注册插件或业务逻辑。
// 第八步E：加了启动时间戳与一个 boot_clock 命令，给前端把打点换算到「进程启动」这条时间线上。
// 时间戳只在设了 ASTRA_PERF_LOG 环境变量时才输出，正常启动不写任何日志。

pub mod splash;

use std::sync::OnceLock;
use std::time::Instant;

static START: OnceLock<Instant> = OnceLock::new();

fn elapsed_ms() -> f64 {
    START
        .get()
        .map(|t| t.elapsed().as_secs_f64() * 1000.0)
        .unwrap_or(0.0)
}

/// 打一条启动时间戳。只有 ASTRA_PERF_LOG=1 时才写（stderr + %TEMP%\astra-boot.log）。
fn boot_log(label: &str) {
    if std::env::var_os("ASTRA_PERF_LOG").is_none() {
        return;
    }
    let line = format!("{label}\t{:.1}ms\n", elapsed_ms());
    eprint!("[boot] {line}");
    let base = std::env::var("TEMP")
        .or_else(|_| std::env::var("TMP"))
        .unwrap_or_else(|_| ".".to_string());
    let path = std::path::Path::new(&base).join("astra-boot.log");
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        use std::io::Write;
        let _ = file.write_all(line.as_bytes());
    }
}

/// 进程启动到现在过了多少毫秒。前端在首帧后问一次，用来对齐两条时钟。
#[tauri::command]
fn boot_clock() -> f64 {
    elapsed_ms()
}

/// 前端首帧画完叫一声：把窗口显示出来（配置里 visible:false，避免白屏闪一下）。
/// 万一前端没跑到（脚本挂了），下面的保险定时器会在 5 秒后把窗口show出来。
#[tauri::command]
fn boot_ready(window: tauri::WebviewWindow) {
    boot_log("boot_ready");
    if let Err(err) = window.show() {
        eprintln!("[boot] show window failed: {err}");
    } else {
        // 主窗口已经出现，原生启动画面立刻退场。
        splash::destroy();
    }
    boot_log("window_shown");
}

/// 前端把打点结果交过来（只在开了 ASTRA_PERF_LOG 时写文件，否则什么都不做）。
#[tauri::command]
fn perf_report(text: String) {
    if std::env::var_os("ASTRA_PERF_LOG").is_none() {
        return;
    }
    let line = format!("frontend_report\t{}\n", text.replace('\n', " "));
    boot_log("frontend_report_begin");
    let base = std::env::var("TEMP")
        .or_else(|_| std::env::var("TMP"))
        .unwrap_or_else(|_| ".".to_string());
    let path = std::path::Path::new(&base).join("astra-boot.log");
    if let Ok(mut file) = std::fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(path)
    {
        use std::io::Write;
        let _ = file.write_all(line.as_bytes());
    }
}

/// 进程启动打点：main() 最前面调用，让 process_start 代表真实起点。
pub fn mark_process_start() {
    START.get_or_init(Instant::now);
    boot_log("process_start");
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    START.get_or_init(Instant::now);

    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![boot_clock, boot_ready, perf_report])
        .setup(|app| {
            use tauri::Manager;
            boot_log("setup_entry");
            if let Some(window) = app.get_webview_window("main") {
                boot_log("window_ready");
                // 窗口按配置先隐藏；前端首帧画完会调 boot_ready 来 show。
                // 保险：5 秒还没等到就自己显示，绝不让用户对着一片空白。
                let fallback = window.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(std::time::Duration::from_secs(5));
                    if !fallback.is_visible().unwrap_or(false) {
                        boot_log("window_shown_by_fallback");
                        let _ = fallback.show();
                    }
                    if fallback.is_visible().unwrap_or(false) {
                        splash::destroy();
                    }
                });
            }
            Ok(())
        })
        .on_page_load(|_window, payload| {
            // 页面开始加载时打个点：进程启动 → WebView 拿到 HTML 的间隔
            boot_log(if payload.event() == tauri::webview::PageLoadEvent::Started {
                "page_load_started"
            } else {
                "page_load_finished"
            });
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
