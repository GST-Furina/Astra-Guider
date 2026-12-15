// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    astra_guider_lib::mark_process_start();
    astra_guider_lib::splash::show();
    astra_guider_lib::run()
}
