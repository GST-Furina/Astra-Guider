// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    astra_guider_lib::mark_process_start();
    // 0.3 测量开关：只在设了 ASTRA_PERF_LOG 时才认 ASTRA_NO_SPLASH=1（跳过原生启动画面）；
    // 正式运行（没设 ASTRA_PERF_LOG）不受影响。
    let perf_log = std::env::var_os("ASTRA_PERF_LOG").is_some();
    let no_splash = perf_log && std::env::var("ASTRA_NO_SPLASH").ok().as_deref() == Some("1");
    if !no_splash {
        astra_guider_lib::splash::show();
    }
    astra_guider_lib::run()
}
