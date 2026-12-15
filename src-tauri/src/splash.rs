//! 原生启动画面（仅 Windows）。
//! 在 WebView 尚未创建前，由独立线程立刻显示一个无边框深色小窗；主窗口显示后立刻销毁。
//! 任何一步失败都静默返回，不影响正常启动（最多就是没有启动画面）。

pub fn show() {
    #[cfg(windows)]
    imp::show();
}

pub fn destroy() {
    #[cfg(windows)]
    imp::destroy();
}

#[cfg(windows)]
mod imp {
    #![allow(unsafe_op_in_unsafe_fn)]

    use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
    use std::thread;

    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{COLORREF, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
    use windows::Win32::Graphics::Gdi::{
        BeginPaint, CreateSolidBrush, DeleteObject, EndPaint, FillRect, GetMonitorInfoW, MonitorFromPoint,
        Polygon, SelectObject, GetStockObject, HGDIOBJ, MONITORINFO, MONITOR_DEFAULTTOPRIMARY, NULL_PEN,
        PAINTSTRUCT, UpdateWindow,
    };
    use windows::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows::Win32::UI::HiDpi::GetDpiForSystem;
    use windows::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DestroyWindow, DispatchMessageW, GetClientRect, GetMessageW, PostMessageW,
        PostQuitMessage, RegisterClassExW, ShowWindow, TranslateMessage, MSG, SW_SHOWNOACTIVATE,
        WM_APP, WM_DESTROY, WM_ERASEBKGND, WM_PAINT, WNDCLASSEXW, WNDCLASS_STYLES, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        WS_EX_TOPMOST, WS_POPUP,
    };

    static SPLASH: AtomicIsize = AtomicIsize::new(0);
    static DISMISSED: AtomicBool = AtomicBool::new(false);

    const CLOSE_SPLASH: u32 = WM_APP + 1;
    const WIDTH_DIP: i32 = 340;
    const HEIGHT_DIP: i32 = 200;

    pub fn show() {
        DISMISSED.store(false, Ordering::SeqCst);
        thread::spawn(|| unsafe {
            let Some(hwnd) = create_window() else {
                return;
            };
            SPLASH.store(hwnd.0 as isize, Ordering::SeqCst);
            if DISMISSED.load(Ordering::SeqCst) {
                let _ = PostMessageW(Some(hwnd), CLOSE_SPLASH, WPARAM(0), LPARAM(0));
            }
            let mut msg = MSG::default();
            loop {
                let got = GetMessageW(&mut msg, None, 0, 0);
                if got.0 <= 0 {
                    break;
                }
                let _ = TranslateMessage(&msg);
                DispatchMessageW(&msg);
            }
        });
    }

    pub fn destroy() {
        DISMISSED.store(true, Ordering::SeqCst);
        let raw = SPLASH.swap(0, Ordering::SeqCst);
        if raw != 0 {
            unsafe {
                let hwnd = HWND(raw as *mut core::ffi::c_void);
                let _ = PostMessageW(Some(hwnd), CLOSE_SPLASH, WPARAM(0), LPARAM(0));
            }
        }
    }

    unsafe fn create_window() -> Option<HWND> {
        let class_name: Vec<u16> = "AstraGuiderSplash\0".encode_utf16().collect();
        let title: Vec<u16> = "Astra Guider\0".encode_utf16().collect();
        let module = GetModuleHandleW(None).ok()?;
        let instance = windows::Win32::Foundation::HINSTANCE(module.0);
        let background = CreateSolidBrush(COLORREF(0x0020_140c)); // #0c1420 深色底
        let class = WNDCLASSEXW {
            cbSize: std::mem::size_of::<WNDCLASSEXW>() as u32,
            style: WNDCLASS_STYLES(0x0003), // CS_HREDRAW | CS_VREDRAW
            lpfnWndProc: Some(wndproc),
            hInstance: instance,
            hbrBackground: background,
            lpszClassName: PCWSTR(class_name.as_ptr()),
            ..Default::default()
        };
        // 重复注册（错误 1410）不影响后面的 CreateWindowExW。
        RegisterClassExW(&class);

        let dpi = GetDpiForSystem().max(96) as i32;
        let width = WIDTH_DIP * dpi / 96;
        let height = HEIGHT_DIP * dpi / 96;
        let (x, y) = center_on_primary(width, height);
        let hwnd = CreateWindowExW(
            WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE,
            PCWSTR(class_name.as_ptr()),
            PCWSTR(title.as_ptr()),
            WS_POPUP,
            x,
            y,
            width,
            height,
            None,
            None,
            Some(instance),
            None,
        )
        .ok()?;
        let _ = ShowWindow(hwnd, SW_SHOWNOACTIVATE);
        let _ = UpdateWindow(hwnd);
        Some(hwnd)
    }

    /// 在含原点的显示器（主显示器）工作区居中，坐标与尺寸都是物理像素。
    unsafe fn center_on_primary(width: i32, height: i32) -> (i32, i32) {
        let monitor = MonitorFromPoint(POINT { x: 0, y: 0 }, MONITOR_DEFAULTTOPRIMARY);
        let mut info = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(monitor, &mut info).as_bool() {
            let work: RECT = info.rcWork;
            (
                work.left + (work.right - work.left - width) / 2,
                work.top + (work.bottom - work.top - height) / 2,
            )
        } else {
            (0, 0)
        }
    }

    unsafe fn paint(hwnd: HWND) {
        let mut ps = PAINTSTRUCT::default();
        let hdc = BeginPaint(hwnd, &mut ps);
        let mut client = RECT::default();
        let _ = GetClientRect(hwnd, &mut client);
        let background = CreateSolidBrush(COLORREF(0x0020_140c));
        FillRect(hdc, &client, background);
        let _ = DeleteObject(HGDIOBJ(background.0));

        // 中央静态四角星：不需要文字，也不依赖任何 WebView 资源。
        let accent = CreateSolidBrush(COLORREF(0x00f0_ce8a)); // #8acef0 浅蓝
        let old_brush = SelectObject(hdc, HGDIOBJ(accent.0));
        let old_pen = SelectObject(hdc, GetStockObject(NULL_PEN));
        let w = client.right - client.left;
        let h = client.bottom - client.top;
        let cx = client.left + w / 2;
        let cy = client.top + h / 2;
        let outer = (w.min(h) / 5).max(8);
        let inner = (outer * 30 / 100).max(2);
        let points = [
            POINT { x: cx, y: cy - outer },
            POINT { x: cx + inner, y: cy - inner },
            POINT { x: cx + outer, y: cy },
            POINT { x: cx + inner, y: cy + inner },
            POINT { x: cx, y: cy + outer },
            POINT { x: cx - inner, y: cy + inner },
            POINT { x: cx - outer, y: cy },
            POINT { x: cx - inner, y: cy - inner },
        ];
        let _ = Polygon(hdc, &points);
        let _ = SelectObject(hdc, old_pen);
        let _ = SelectObject(hdc, old_brush);
        let _ = DeleteObject(HGDIOBJ(accent.0));
        let _ = EndPaint(hwnd, &ps);
    }

    unsafe extern "system" fn wndproc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
        match message {
            WM_PAINT => {
                paint(hwnd);
                LRESULT(0)
            }
            WM_ERASEBKGND => LRESULT(1),
            CLOSE_SPLASH => {
                let _ = DestroyWindow(hwnd);
                LRESULT(0)
            }
            WM_DESTROY => {
                PostQuitMessage(0);
                LRESULT(0)
            }
            _ => DefWindowProcW(hwnd, message, wparam, lparam),
        }
    }
}
