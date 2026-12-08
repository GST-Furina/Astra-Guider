// 第二步（空框架）：仅初始化 Tauri 应用，不注册任何插件、命令或业务逻辑。

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
