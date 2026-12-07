use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use parking_lot::Mutex;
use tauri::{AppHandle, Emitter};

use crate::audio_engine::AudioEngine;

#[derive(Clone)]
pub struct TaskbarTrackInfo {
    pub title: String,
    pub artist: String,
    pub primary_rgb: [u8; 3],
    pub secondary_rgb: [u8; 3],
    pub cover_rgba: Option<Vec<u8>>,
}

impl Default for TaskbarTrackInfo {
    fn default() -> Self {
        Self {
            title: "Awase".to_string(),
            artist: String::new(),
            primary_rgb: [34, 211, 238],
            secondary_rgb: [168, 85, 247],
            cover_rgba: None,
        }
    }
}

pub struct TaskbarWidgetManager {
    #[allow(dead_code)]
    app: AppHandle,
    #[allow(dead_code)]
    engine: Arc<AudioEngine>,
    track: Arc<Mutex<TaskbarTrackInfo>>,
    enabled: Arc<AtomicBool>,
    position: Arc<Mutex<String>>,
    dirty: Arc<AtomicBool>,
    worker: Mutex<Option<std::thread::JoinHandle<()>>>,
}

impl TaskbarWidgetManager {
    pub fn new(app: AppHandle, engine: Arc<AudioEngine>) -> Arc<Self> {
        Arc::new(Self {
            app,
            engine,
            track: Arc::new(Mutex::new(TaskbarTrackInfo::default())),
            enabled: Arc::new(AtomicBool::new(false)),
            position: Arc::new(Mutex::new("left".to_string())),
            dirty: Arc::new(AtomicBool::new(true)),
            worker: Mutex::new(None),
        })
    }

    pub fn update_track(&self, info: TaskbarTrackInfo) {
        *self.track.lock() = info;
        self.dirty.store(true, Ordering::SeqCst);
    }

    pub fn set_config(&self, enabled: bool, position: String) {
        let norm_pos = if position == "right" {
            "right".to_string()
        } else {
            "left".to_string()
        };
        *self.position.lock() = norm_pos;
        self.dirty.store(true, Ordering::SeqCst);

        #[cfg(target_os = "windows")]
        {
            if enabled {
                let mut guard = self.worker.lock();
                if let Some(jh) = guard.as_ref() {
                    if jh.is_finished() {
                        let _ = guard.take();
                    }
                }
                if guard.is_none() {
                    self.enabled.store(true, Ordering::SeqCst);
                    let app = self.app.clone();
                    let engine = Arc::clone(&self.engine);
                    let track = Arc::clone(&self.track);
                    let enabled_flag = Arc::clone(&self.enabled);
                    let pos_arc = Arc::clone(&self.position);
                    let dirty_flag = Arc::clone(&self.dirty);
                    let jh = std::thread::spawn(move || {
                        win32_impl::run_loop(app, engine, track, enabled_flag, pos_arc, dirty_flag);
                    });
                    *guard = Some(jh);
                } else {
                    self.enabled.store(true, Ordering::SeqCst);
                }
            } else {
                self.enabled.store(false, Ordering::SeqCst);
                if let Some(jh) = self.worker.lock().take() {
                    let _ = jh.join();
                }
            }
        }
        #[cfg(not(target_os = "windows"))]
        {
            self.enabled.store(enabled, Ordering::SeqCst);
        }
    }
}

#[cfg(target_os = "windows")]
mod win32_impl {
    use super::*;
    use std::sync::atomic::AtomicU8;

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Point {
        x: i32,
        y: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Size {
        cx: i32,
        cy: i32,
    }

    #[repr(C)]
    #[derive(Clone, Copy)]
    struct Rect {
        left: i32,
        top: i32,
        right: i32,
        bottom: i32,
    }

    #[repr(C)]
    struct Msg {
        hwnd: isize,
        message: u32,
        wparam: usize,
        lparam: isize,
        time: u32,
        pt: Point,
    }

    #[repr(C)]
    struct WndClassExW {
        cb_size: u32,
        style: u32,
        lpfn_wnd_proc: unsafe extern "system" fn(isize, u32, usize, isize) -> isize,
        cb_cls_extra: i32,
        cb_wnd_extra: i32,
        h_instance: isize,
        h_icon: isize,
        h_cursor: isize,
        hbr_background: isize,
        lpsz_menu_name: *const u16,
        lpsz_class_name: *const u16,
        h_icon_sm: isize,
    }

    #[repr(C)]
    struct BitmapInfoHeader {
        bi_size: u32,
        bi_width: i32,
        bi_height: i32,
        bi_planes: u16,
        bi_bit_count: u16,
        bi_compression: u32,
        bi_size_image: u32,
        bi_x_pels_per_meter: i32,
        bi_y_pels_per_meter: i32,
        bi_clr_used: u32,
        bi_clr_important: u32,
    }

    #[repr(C)]
    struct BitmapInfo {
        bmi_header: BitmapInfoHeader,
        bmi_colors: [u32; 1],
    }

    #[repr(C)]
    struct BlendFunction {
        blend_op: u8,
        blend_flags: u8,
        source_constant_alpha: u8,
        alpha_format: u8,
    }

    #[repr(C)]
    struct TrackMouseEventStruct {
        cb_size: u32,
        dw_flags: u32,
        hwnd_track: isize,
        dw_hover_time: u32,
    }

    #[link(name = "user32")]
    extern "system" {
        fn RegisterClassExW(lpwcx: *const WndClassExW) -> u16;
        fn UnregisterClassW(lp_class_name: *const u16, h_instance: isize) -> i32;
        fn CreateWindowExW(
            dw_ex_style: u32,
            lp_class_name: *const u16,
            lp_window_name: *const u16,
            dw_style: u32,
            x: i32,
            y: i32,
            n_width: i32,
            n_height: i32,
            hwnd_parent: isize,
            h_menu: isize,
            h_instance: isize,
            lp_param: isize,
        ) -> isize;
        fn DestroyWindow(hwnd: isize) -> i32;
        fn DefWindowProcW(hwnd: isize, msg: u32, wparam: usize, lparam: isize) -> isize;
        fn PeekMessageW(lp_msg: *mut Msg, hwnd: isize, w_msg_filter_min: u32, w_msg_filter_max: u32, w_remove_msg: u32) -> i32;
        fn TranslateMessage(lp_msg: *const Msg) -> i32;
        fn DispatchMessageW(lp_msg: *const Msg) -> isize;
        fn LoadCursorW(h_instance: isize, lp_cursor_name: *const u16) -> isize;
        fn ShowWindow(hwnd: isize, n_cmd_show: i32) -> i32;
        fn SetWindowPos(hwnd: isize, hwnd_insert_after: isize, x: i32, y: i32, cx: i32, cy: i32, u_flags: u32) -> i32;
        fn FindWindowW(lp_class_name: *const u16, lp_window_name: *const u16) -> isize;
        fn FindWindowExW(hwnd_parent: isize, hwnd_child_after: isize, lpsz_class: *const u16, lpsz_window: *const u16) -> isize;
        fn GetWindowRect(hwnd: isize, lp_rect: *mut Rect) -> i32;
        fn GetClientRect(hwnd: isize, lp_rect: *mut Rect) -> i32;
        fn TrackMouseEvent(lp_event_track: *mut TrackMouseEventStruct) -> i32;
        fn GetWindowLongPtrW(hwnd: isize, n_index: i32) -> isize;
        fn SetWindowLongPtrW(hwnd: isize, n_index: i32, dw_new_long: isize) -> isize;
        fn GetDC(hwnd: isize) -> isize;
        fn ReleaseDC(hwnd: isize, hdc: isize) -> i32;
        fn UpdateLayeredWindow(
            hwnd: isize,
            hdc_dst: isize,
            ppt_dst: *const Point,
            psize: *const Size,
            hdc_src: isize,
            ppt_src: *const Point,
            cr_key: u32,
            pblend: *const BlendFunction,
            dw_flags: u32,
        ) -> i32;
        fn DrawTextW(hdc: isize, lpch_text: *const u16, cch_text: i32, lprc: *mut Rect, format: u32) -> i32;
    }

    #[link(name = "gdi32")]
    extern "system" {
        fn CreateCompatibleDC(hdc: isize) -> isize;
        fn DeleteDC(hdc: isize) -> i32;
        fn CreateDIBSection(
            hdc: isize,
            pbmi: *const BitmapInfo,
            usage: u32,
            ppv_bits: *mut *mut u8,
            h_section: isize,
            offset: u32,
        ) -> isize;
        fn SelectObject(hdc: isize, h: isize) -> isize;
        fn DeleteObject(ho: isize) -> i32;
        fn SetBkMode(hdc: isize, mode: i32) -> i32;
        fn SetTextColor(hdc: isize, color: u32) -> u32;
        fn CreateFontW(
            c_height: i32,
            c_width: i32,
            c_escapement: i32,
            c_orientation: i32,
            c_weight: i32,
            b_italic: u32,
            b_underline: u32,
            b_strike_out: u32,
            i_char_set: u32,
            i_out_precision: u32,
            i_clip_precision: u32,
            i_quality: u32,
            i_pitch_and_family: u32,
            psz_face_name: *const u16,
        ) -> isize;
    }

    extern "system" {
        fn GetModuleHandleW(lp_module_name: *const u16) -> isize;
    }

    const GWLP_USERDATA: i32 = -21;
    const WM_MOUSEMOVE: u32 = 0x0200;
    const WM_LBUTTONUP: u32 = 0x0202;
    const WM_MOUSELEAVE: u32 = 0x02A3;
    const WM_MOUSEACTIVATE: u32 = 0x0021;
    const MA_NOACTIVATE: isize = 3;
    const TME_LEAVE: u32 = 0x00000002;
    const WS_POPUP: u32 = 0x80000000;
    const WS_EX_TOPMOST: u32 = 0x00000008;
    const WS_EX_TOOLWINDOW: u32 = 0x00000080;
    const WS_EX_LAYERED: u32 = 0x00080000;
    const WS_EX_NOACTIVATE: u32 = 0x08000000;
    const HWND_TOPMOST: isize = -1;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SW_HIDE: i32 = 0;
    const SW_SHOWNOACTIVATE: i32 = 4;
    const ULW_ALPHA: u32 = 0x00000002;

    struct WindowContext {
        app: AppHandle,
        hovered: AtomicBool,
        hover_zone: AtomicU8,
        dirty: Arc<AtomicBool>,
        tracking_mouse: AtomicBool,
    }

    fn wide(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    fn hit_test_zone(x: i32, w: i32) -> u8 {
        let right_start = w - 84;
        if x < right_start {
            return 4;
        }
        let rel = x - right_start;
        if rel < 26 {
            1
        } else if rel < 54 {
            2
        } else if rel < 82 {
            3
        } else {
            4
        }
    }

    unsafe extern "system" fn wnd_proc(hwnd: isize, msg: u32, wparam: usize, lparam: isize) -> isize {
        let ptr = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *const WindowContext;
        if !ptr.is_null() {
            let ctx = &*ptr;
            match msg {
                WM_MOUSEACTIVATE => return MA_NOACTIVATE,
                WM_MOUSEMOVE => {
                    if !ctx.tracking_mouse.swap(true, Ordering::Relaxed) {
                        let mut tme = TrackMouseEventStruct {
                            cb_size: std::mem::size_of::<TrackMouseEventStruct>() as u32,
                            dw_flags: TME_LEAVE,
                            hwnd_track: hwnd,
                            dw_hover_time: 0,
                        };
                        TrackMouseEvent(&mut tme);
                    }
                    let mut rc = Rect { left: 0, top: 0, right: 0, bottom: 0 };
                    GetClientRect(hwnd, &mut rc);
                    let x = (lparam & 0xFFFF) as i16 as i32;
                    let zone = hit_test_zone(x, rc.right.max(1));
                    let prev_h = ctx.hovered.swap(true, Ordering::Relaxed);
                    let prev_z = ctx.hover_zone.swap(zone, Ordering::Relaxed);
                    if !prev_h || prev_z != zone {
                        ctx.dirty.store(true, Ordering::SeqCst);
                    }
                    return 0;
                }
                WM_MOUSELEAVE => {
                    ctx.tracking_mouse.store(false, Ordering::Relaxed);
                    let prev_h = ctx.hovered.swap(false, Ordering::Relaxed);
                    let prev_z = ctx.hover_zone.swap(0, Ordering::Relaxed);
                    if prev_h || prev_z != 0 {
                        ctx.dirty.store(true, Ordering::SeqCst);
                    }
                    return 0;
                }
                WM_LBUTTONUP => {
                    let mut rc = Rect { left: 0, top: 0, right: 0, bottom: 0 };
                    GetClientRect(hwnd, &mut rc);
                    let x = (lparam & 0xFFFF) as i16 as i32;
                    let zone = hit_test_zone(x, rc.right.max(1));
                    let action = match zone {
                        1 => "prev",
                        2 => "toggle",
                        3 => "next",
                        _ => "focus",
                    };
                    let _ = ctx.app.emit("awase://taskbar-action", action);
                    return 0;
                }
                _ => {}
            }
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    fn compute_rect(position: &str) -> Option<(i32, i32, i32, i32)> {
        let tb_cls = wide("Shell_TrayWnd");
        let tb_hwnd = unsafe { FindWindowW(tb_cls.as_ptr(), std::ptr::null()) };
        if tb_hwnd == 0 {
            return None;
        }
        let mut tb_rect = Rect { left: 0, top: 0, right: 0, bottom: 0 };
        if unsafe { GetWindowRect(tb_hwnd, &mut tb_rect) } == 0 {
            return None;
        }
        let tb_w = tb_rect.right - tb_rect.left;
        let tb_h = tb_rect.bottom - tb_rect.top;
        if tb_w < 320 || tb_h < 28 {
            return None;
        }
        let h = (tb_h - 6).clamp(30, 42);
        let w = 292.min((tb_w / 3).max(220));
        let y = tb_rect.top + (tb_h - h) / 2;
        let x = if position == "right" {
            let tray_cls = wide("TrayNotifyWnd");
            let tray_hwnd = unsafe {
                FindWindowExW(tb_hwnd, 0, tray_cls.as_ptr(), std::ptr::null())
            };
            let mut tray_rect = Rect { left: 0, top: 0, right: 0, bottom: 0 };
            if tray_hwnd != 0 && unsafe { GetWindowRect(tray_hwnd, &mut tray_rect) } != 0 {
                (tray_rect.left - w - 10).max(tb_rect.left + 8)
            } else {
                (tb_rect.right - w - 170).max(tb_rect.left + 8)
            }
        } else {
            tb_rect.left + 12
        };
        Some((x, y, w, h))
    }

    fn lerp_u8(a: u8, b: u8, t: f32) -> u8 {
        let tc = t.clamp(0.0, 1.0);
        ((a as f32) + ((b as f32) - (a as f32)) * tc).round().clamp(0.0, 255.0) as u8
    }

    fn blend_pixel(buf: &mut [u8], idx: usize, r: u8, g: u8, b: u8, a_f: f32) {
        let a = a_f.clamp(0.0, 1.0);
        if a <= 0.002 {
            return;
        }
        let inv = 1.0 - a;
        let db = buf[idx] as f32;
        let dg = buf[idx + 1] as f32;
        let dr = buf[idx + 2] as f32;
        let da = buf[idx + 3] as f32;
        buf[idx] = ((b as f32) * a + db * inv).round().clamp(0.0, 255.0) as u8;
        buf[idx + 1] = ((g as f32) * a + dg * inv).round().clamp(0.0, 255.0) as u8;
        buf[idx + 2] = ((r as f32) * a + dr * inv).round().clamp(0.0, 255.0) as u8;
        buf[idx + 3] = (255.0 * a + da * inv).round().clamp(0.0, 255.0) as u8;
    }

    fn sd_rounded_rect(px: f32, py: f32, x0: f32, y0: f32, x1: f32, y1: f32, r: f32) -> f32 {
        let cx = (x0 + x1) * 0.5;
        let cy = (y0 + y1) * 0.5;
        let hx = ((x1 - x0) * 0.5 - r).max(0.0);
        let hy = ((y1 - y0) * 0.5 - r).max(0.0);
        let dx = (px - cx).abs() - hx;
        let dy = (py - cy).abs() - hy;
        let ox = dx.max(0.0);
        let oy = dy.max(0.0);
        (ox * ox + oy * oy).sqrt() + dx.max(dy).min(0.0) - r
    }

    fn fill_rounded_rect(
        buf: &mut [u8],
        stride_w: i32,
        stride_h: i32,
        x0: f32,
        y0: f32,
        x1: f32,
        y1: f32,
        r: f32,
        color_fn: impl Fn(f32, f32) -> (u8, u8, u8, f32),
    ) {
        let min_x = (x0.floor() as i32 - 1).max(0);
        let min_y = (y0.floor() as i32 - 1).max(0);
        let max_x = (x1.ceil() as i32 + 1).min(stride_w - 1);
        let max_y = (y1.ceil() as i32 + 1).min(stride_h - 1);
        for y in min_y..=max_y {
            for x in min_x..=max_x {
                let d = sd_rounded_rect(x as f32 + 0.5, y as f32 + 0.5, x0, y0, x1, y1, r);
                let cov = (0.5 - d).clamp(0.0, 1.0);
                if cov > 0.002 {
                    let (cr, cg, cb, ca) = color_fn(x as f32 + 0.5, y as f32 + 0.5);
                    let idx = ((y * stride_w + x) * 4) as usize;
                    blend_pixel(buf, idx, cr, cg, cb, ca * cov);
                }
            }
        }
    }

    fn draw_cover_squircle(
        buf: &mut [u8],
        stride_w: i32,
        stride_h: i32,
        x0: f32,
        y0: f32,
        sz: f32,
        r: f32,
        rgba32: &[u8],
    ) {
        let x1 = x0 + sz;
        let y1 = y0 + sz;
        let min_x = (x0.floor() as i32 - 1).max(0);
        let min_y = (y0.floor() as i32 - 1).max(0);
        let max_x = (x1.ceil() as i32 + 1).min(stride_w - 1);
        let max_y = (y1.ceil() as i32 + 1).min(stride_h - 1);
        for y in min_y..=max_y {
            for x in min_x..=max_x {
                let px = x as f32 + 0.5;
                let py = y as f32 + 0.5;
                let d = sd_rounded_rect(px, py, x0, y0, x1, y1, r);
                let cov = (0.5 - d).clamp(0.0, 1.0);
                if cov > 0.002 {
                    let u = ((px - x0) / sz * 31.0).clamp(0.0, 31.0);
                    let v = ((py - y0) / sz * 31.0).clamp(0.0, 31.0);
                    let ix0 = u.floor() as usize;
                    let iy0 = v.floor() as usize;
                    let ix1 = (ix0 + 1).min(31);
                    let iy1 = (iy0 + 1).min(31);
                    let fx = u - ix0 as f32;
                    let fy = v - iy0 as f32;
                    let p00 = (iy0 * 32 + ix0) * 4;
                    let p10 = (iy0 * 32 + ix1) * 4;
                    let p01 = (iy1 * 32 + ix0) * 4;
                    let p11 = (iy1 * 32 + ix1) * 4;
                    let sample = |ch: usize| -> u8 {
                        let a00 = rgba32[p00 + ch] as f32;
                        let a10 = rgba32[p10 + ch] as f32;
                        let a01 = rgba32[p01 + ch] as f32;
                        let a11 = rgba32[p11 + ch] as f32;
                        let top = a00 + (a10 - a00) * fx;
                        let bot = a01 + (a11 - a01) * fx;
                        (top + (bot - top) * fy).round().clamp(0.0, 255.0) as u8
                    };
                    let idx = ((y * stride_w + x) * 4) as usize;
                    blend_pixel(buf, idx, sample(0), sample(1), sample(2), cov);
                    let rim_cov = (1.0 - (d + 0.5).abs()).clamp(0.0, 1.0) * 0.22;
                    if rim_cov > 0.005 {
                        blend_pixel(buf, idx, 255, 255, 255, rim_cov);
                    }
                }
            }
        }
    }

    fn draw_triangle(
        buf: &mut [u8],
        w: i32,
        h: i32,
        ax: f32,
        ay: f32,
        bx: f32,
        by: f32,
        cx: f32,
        cy: f32,
        r: u8,
        g: u8,
        b: u8,
        a: f32,
    ) {
        let min_x = (ax.min(bx).min(cx).floor() as i32 - 1).max(0);
        let max_x = (ax.max(bx).max(cx).ceil() as i32 + 1).min(w - 1);
        let min_y = (ay.min(by).min(cy).floor() as i32 - 1).max(0);
        let max_y = (ay.max(by).max(cy).ceil() as i32 + 1).min(h - 1);

        let edge = |x0: f32, y0: f32, x1: f32, y1: f32, px: f32, py: f32| -> f32 {
            let dx = x1 - x0;
            let dy = y1 - y0;
            let len = (dx * dx + dy * dy).sqrt().max(1e-4);
            (dx * (py - y0) - dy * (px - x0)) / len
        };
        let area_sign = if (bx - ax) * (cy - ay) - (by - ay) * (cx - ax) >= 0.0 {
            1.0
        } else {
            -1.0
        };

        for y in min_y..=max_y {
            for x in min_x..=max_x {
                let px = x as f32 + 0.5;
                let py = y as f32 + 0.5;
                let d1 = edge(ax, ay, bx, by, px, py) * area_sign;
                let d2 = edge(bx, by, cx, cy, px, py) * area_sign;
                let d3 = edge(cx, cy, ax, ay, px, py) * area_sign;
                let d = (-d1).max(-d2).max(-d3);
                let cov = (0.5 - d).clamp(0.0, 1.0);
                if cov > 0.002 {
                    let idx = ((y * w + x) * 4) as usize;
                    blend_pixel(buf, idx, r, g, b, a * cov);
                }
            }
        }
    }

    struct CanvasSurface {
        hdc_screen: isize,
        hdc_mem: isize,
        hbmp: isize,
        bits: *mut u8,
        hdc_txt: isize,
        hbmp_txt: isize,
        bits_txt: *mut u8,
        font_title: isize,
        font_artist: isize,
        w: i32,
        h: i32,
    }

    impl CanvasSurface {
        unsafe fn new(w: i32, h: i32) -> Option<Self> {
            let hdc_screen = GetDC(0);
            let hdc_mem = CreateCompatibleDC(hdc_screen);
            let hdc_txt = CreateCompatibleDC(hdc_screen);
            let bmi = BitmapInfo {
                bmi_header: BitmapInfoHeader {
                    bi_size: std::mem::size_of::<BitmapInfoHeader>() as u32,
                    bi_width: w,
                    bi_height: -h,
                    bi_planes: 1,
                    bi_bit_count: 32,
                    bi_compression: 0,
                    bi_size_image: 0,
                    bi_x_pels_per_meter: 0,
                    bi_y_pels_per_meter: 0,
                    bi_clr_used: 0,
                    bi_clr_important: 0,
                },
                bmi_colors: [0],
            };
            let mut bits: *mut u8 = std::ptr::null_mut();
            let hbmp = CreateDIBSection(hdc_mem, &bmi, 0, &mut bits, 0, 0);
            let mut bits_txt: *mut u8 = std::ptr::null_mut();
            let hbmp_txt = CreateDIBSection(hdc_txt, &bmi, 0, &mut bits_txt, 0, 0);
            if hbmp == 0 || hbmp_txt == 0 || bits.is_null() || bits_txt.is_null() {
                if hbmp != 0 { DeleteObject(hbmp); }
                if hbmp_txt != 0 { DeleteObject(hbmp_txt); }
                DeleteDC(hdc_mem);
                DeleteDC(hdc_txt);
                ReleaseDC(0, hdc_screen);
                return None;
            }
            SelectObject(hdc_mem, hbmp);
            SelectObject(hdc_txt, hbmp_txt);
            SetBkMode(hdc_txt, 1);
            SetTextColor(hdc_txt, 0x00FFFFFF);

            let face = wide("Segoe UI");
            let title_sz = if h <= 32 { -12 } else { -13 };
            let artist_sz = if h <= 32 { -10 } else { -11 };
            let font_title = CreateFontW(title_sz, 0, 0, 0, 600, 0, 0, 0, 1, 4, 0, 4, 0, face.as_ptr());
            let font_artist = CreateFontW(artist_sz, 0, 0, 0, 400, 0, 0, 0, 1, 4, 0, 4, 0, face.as_ptr());

            Some(Self {
                hdc_screen,
                hdc_mem,
                hbmp,
                bits,
                hdc_txt,
                hbmp_txt,
                bits_txt,
                font_title,
                font_artist,
                w,
                h,
            })
        }
    }

    impl Drop for CanvasSurface {
        fn drop(&mut self) {
            unsafe {
                if self.font_title != 0 { DeleteObject(self.font_title); }
                if self.font_artist != 0 { DeleteObject(self.font_artist); }
                if self.hbmp != 0 { DeleteObject(self.hbmp); }
                if self.hbmp_txt != 0 { DeleteObject(self.hbmp_txt); }
                if self.hdc_mem != 0 { DeleteDC(self.hdc_mem); }
                if self.hdc_txt != 0 { DeleteDC(self.hdc_txt); }
                if self.hdc_screen != 0 { ReleaseDC(0, self.hdc_screen); }
            }
        }
    }

    unsafe fn draw_text_line(
        surf: &CanvasSurface,
        buf: &mut [u8],
        text: &str,
        font: isize,
        x0: i32,
        y0: i32,
        x1: i32,
        y1: i32,
        r: u8,
        g: u8,
        b: u8,
        alpha: f32,
    ) {
        if text.is_empty() || x1 <= x0 {
            return;
        }
        let total = (surf.w * surf.h * 4) as usize;
        let txt_slice = std::slice::from_raw_parts_mut(surf.bits_txt, total);
        let min_x = x0.max(0);
        let max_x = x1.min(surf.w);
        let min_y = y0.max(0);
        let max_y = y1.min(surf.h);
        for y in min_y..max_y {
            let row_start = (y * surf.w + min_x) as usize * 4;
            let row_end = (y * surf.w + max_x) as usize * 4;
            txt_slice[row_start..row_end].fill(0);
        }

        SelectObject(surf.hdc_txt, font);
        let wtext: Vec<u16> = text.encode_utf16().collect();
        let mut rc = Rect { left: x0, top: y0, right: x1, bottom: y1 };
        DrawTextW(surf.hdc_txt, wtext.as_ptr(), wtext.len() as i32, &mut rc, 0x00000824);

        let fade_w = 16;
        let fade_start = (max_x - fade_w).max(min_x);
        for y in min_y..max_y {
            for x in min_x..max_x {
                let idx = ((y * surf.w + x) * 4) as usize;
                let cov_u8 = txt_slice[idx].max(txt_slice[idx + 1]).max(txt_slice[idx + 2]);
                if cov_u8 > 0 {
                    let edge_fade = if x >= fade_start {
                        ((max_x - x) as f32 / fade_w as f32).clamp(0.0, 1.0)
                    } else {
                        1.0
                    };
                    let cov = (cov_u8 as f32 / 255.0) * alpha * edge_fade;
                    blend_pixel(buf, idx, r, g, b, cov);
                }
            }
        }
    }

    pub fn run_loop(
        app: AppHandle,
        engine: Arc<AudioEngine>,
        track_arc: Arc<Mutex<TaskbarTrackInfo>>,
        enabled: Arc<AtomicBool>,
        position: Arc<Mutex<String>>,
        dirty: Arc<AtomicBool>,
    ) {
        let cls_name = wide("AwaseTaskbarWidgetClass");
        let win_name = wide("AwaseTaskbarWidget");
        let h_inst = unsafe { GetModuleHandleW(std::ptr::null()) };
        let cursor = unsafe { LoadCursorW(0, 32512 as *const u16) };

        let wc = WndClassExW {
            cb_size: std::mem::size_of::<WndClassExW>() as u32,
            style: 0,
            lpfn_wnd_proc: wnd_proc,
            cb_cls_extra: 0,
            cb_wnd_extra: 0,
            h_instance: h_inst,
            h_icon: 0,
            h_cursor: cursor,
            hbr_background: 0,
            lpsz_menu_name: std::ptr::null(),
            lpsz_class_name: cls_name.as_ptr(),
            h_icon_sm: 0,
        };
        unsafe { RegisterClassExW(&wc) };

        let ctx = Box::new(WindowContext {
            app: app.clone(),
            hovered: AtomicBool::new(false),
            hover_zone: AtomicU8::new(0),
            dirty: Arc::clone(&dirty),
            tracking_mouse: AtomicBool::new(false),
        });
        let ctx_ptr = Box::into_raw(ctx);

        let hwnd = unsafe {
            CreateWindowExW(
                WS_EX_LAYERED | WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE,
                cls_name.as_ptr(),
                win_name.as_ptr(),
                WS_POPUP,
                0,
                0,
                292,
                36,
                0,
                0,
                h_inst,
                0,
            )
        };
        if hwnd == 0 {
            unsafe {
                drop(Box::from_raw(ctx_ptr));
                UnregisterClassW(cls_name.as_ptr(), h_inst);
            }
            return;
        }
        unsafe { SetWindowLongPtrW(hwnd, GWLP_USERDATA, ctx_ptr as isize) };

        let mut surf_opt: Option<CanvasSurface> = None;
        let mut smoothed = [0.08f32; 12];
        let mut hover_anim = 0.0f32;
        let mut was_hidden = true;
        let mut last_rect = (0i32, 0i32, 0i32, 0i32);
        let mut last_tick = std::time::Instant::now();
        let mut last_pos_check = std::time::Instant::now() - std::time::Duration::from_secs(5);
        let mut msg = Msg {
            hwnd: 0,
            message: 0,
            wparam: 0,
            lparam: 0,
            time: 0,
            pt: Point { x: 0, y: 0 },
        };

        while enabled.load(Ordering::SeqCst) {
            unsafe {
                while PeekMessageW(&mut msg, 0, 0, 0, 1) != 0 {
                    TranslateMessage(&msg);
                    DispatchMessageW(&msg);
                }
            }

            let fullscreen = crate::commands::is_foreground_fullscreen_impl();
            let pos_str = position.lock().clone();
            let target_rect = if fullscreen { None } else { compute_rect(&pos_str) };

            let Some((tx, ty, tw, th)) = target_rect else {
                if !was_hidden {
                    unsafe { ShowWindow(hwnd, SW_HIDE) };
                    was_hidden = true;
                }
                std::thread::sleep(std::time::Duration::from_millis(40));
                continue;
            };

            if was_hidden || last_rect != (tx, ty, tw, th) || last_pos_check.elapsed().as_millis() >= 1000 {
                last_pos_check = std::time::Instant::now();
                if surf_opt.as_ref().map(|s| s.w != tw || s.h != th).unwrap_or(true) {
                    surf_opt = unsafe { CanvasSurface::new(tw, th) };
                    dirty.store(true, Ordering::SeqCst);
                }
                unsafe {
                    SetWindowPos(hwnd, HWND_TOPMOST, tx, ty, tw, th, SWP_NOACTIVATE);
                    if was_hidden {
                        ShowWindow(hwnd, SW_SHOWNOACTIVATE);
                    }
                }
                was_hidden = false;
                last_rect = (tx, ty, tw, th);
            }

            let tel = engine.get_telemetry();
            let is_hovered = unsafe { (*ctx_ptr).hovered.load(Ordering::Relaxed) };
            let hover_zone = unsafe { (*ctx_ptr).hover_zone.load(Ordering::Relaxed) };
            let is_dirty = dirty.swap(false, Ordering::SeqCst);

            let hover_target = if is_hovered { 1.0f32 } else { 0.0f32 };
            let hover_moving = (hover_anim - hover_target).abs() > 0.004;
            if hover_moving {
                hover_anim += (hover_target - hover_anim) * 0.28;
                if (hover_anim - hover_target).abs() <= 0.004 {
                    hover_anim = hover_target;
                }
            }

            let bars_settling = !tel.is_playing && smoothed.iter().any(|&v| v > 0.145);
            let should_draw = is_dirty || tel.is_playing || hover_moving || bars_settling || last_tick.elapsed().as_millis() >= 180;
            if should_draw {
                last_tick = std::time::Instant::now();
                if let Some(surf) = surf_opt.as_ref() {
                    let info = track_arc.lock().clone();
                    let [pr, pg, pb] = info.primary_rgb;
                    let [sr, sg, sb] = info.secondary_rgb;
                    let total = (surf.w * surf.h * 4) as usize;
                    let buf = unsafe { std::slice::from_raw_parts_mut(surf.bits, total) };
                    buf.fill(0);

                    let wf = surf.w as f32;
                    let hf = surf.h as f32;
                    let pill_r = (hf * 0.27).clamp(8.0, 11.0);

                    fill_rounded_rect(buf, surf.w, surf.h, 1.0, 1.0, wf - 1.0, hf - 1.0, pill_r, |px, _| {
                        let glow_l = (1.0 - (px / 115.0)).max(0.0).powi(2) * (0.18 + tel.peak * 0.14);
                        let glow_r = ((px - (wf - 95.0)) / 95.0).clamp(0.0, 1.0).powi(2) * 0.10;
                        let base_boost = hover_anim * 6.0;
                        let r = (9.0 + base_boost + pr as f32 * glow_l + sr as f32 * glow_r).min(255.0) as u8;
                        let g = (10.0 + base_boost + pg as f32 * glow_l + sg as f32 * glow_r).min(255.0) as u8;
                        let b = (15.0 + base_boost + pb as f32 * glow_l + sb as f32 * glow_r).min(255.0) as u8;
                        let alpha = 0.90 + hover_anim * 0.06;
                        (r, g, b, alpha)
                    });

                    for y in 0..surf.h {
                        for x in 0..surf.w {
                            let px = x as f32 + 0.5;
                            let py = y as f32 + 0.5;
                            let d = sd_rounded_rect(px, py, 1.0, 1.0, wf - 1.0, hf - 1.0, pill_r);
                            let border_cov = (1.0 - (d + 0.5).abs()).clamp(0.0, 1.0);
                            if border_cov > 0.01 {
                                let t = (px / wf).clamp(0.0, 1.0);
                                let br = lerp_u8(255, lerp_u8(pr, sr, t), hover_anim);
                                let bg = lerp_u8(255, lerp_u8(pg, sg, t), hover_anim);
                                let bb = lerp_u8(255, lerp_u8(pb, sb, t), hover_anim);
                                let ba = 0.14 + hover_anim * 0.24;
                                let idx = ((y * surf.w + x) * 4) as usize;
                                blend_pixel(buf, idx, br, bg, bb, ba * border_cov);
                            }
                        }
                    }

                    fill_rounded_rect(buf, surf.w, surf.h, 10.0, hf - 2.6, wf - 10.0, hf - 1.1, 0.75, |_, _| {
                        (255, 255, 255, 0.07)
                    });
                    if tel.duration_ms > 0 {
                        let ratio = (tel.position_ms as f32 / tel.duration_ms as f32).clamp(0.0, 1.0);
                        let prog_w = (wf - 20.0) * ratio;
                        if prog_w > 1.5 {
                            fill_rounded_rect(buf, surf.w, surf.h, 10.0, hf - 2.6, 10.0 + prog_w, hf - 1.1, 0.75, |px, _| {
                                let t = ((px - 10.0) / (wf - 20.0)).clamp(0.0, 1.0);
                                (lerp_u8(pr, sr, t), lerp_u8(pg, sg, t), lerp_u8(pb, sb, t), 0.94)
                            });
                        }
                    }

                    let badge_sz = (hf - 9.0).clamp(20.0, 29.0);
                    let bx0 = 7.0;
                    let by0 = (hf - badge_sz) * 0.5 - 0.5;
                    let badge_r = (badge_sz * 0.25).clamp(5.0, 7.5);
                    if let Some(ref rgba) = info.cover_rgba {
                        if rgba.len() == 4096 {
                            draw_cover_squircle(buf, surf.w, surf.h, bx0, by0, badge_sz, badge_r, rgba);
                        }
                    } else {
                        let b_cx = bx0 + badge_sz * 0.5;
                        let b_cy = by0 + badge_sz * 0.5;
                        fill_rounded_rect(
                            buf,
                            surf.w,
                            surf.h,
                            bx0,
                            by0,
                            bx0 + badge_sz,
                            by0 + badge_sz,
                            badge_r,
                            |px, py| {
                                let t = ((px - bx0 + py - by0) / (badge_sz * 2.0)).clamp(0.0, 1.0);
                                (lerp_u8(pr, sr, t), lerp_u8(pg, sg, t), lerp_u8(pb, sb, t), 0.95)
                            },
                        );
                        if tel.is_playing {
                            for k in 0..3 {
                                let bar_h = match k {
                                    0 => 5.0 + tel.peak * 4.0,
                                    1 => 8.0 + tel.peak * 5.0,
                                    _ => 4.0 + tel.peak * 4.5,
                                };
                                let lx = b_cx - 4.5 + (k as f32) * 3.8;
                                fill_rounded_rect(buf, surf.w, surf.h, lx, b_cy - bar_h * 0.5, lx + 2.0, b_cy + bar_h * 0.5, 1.0, |_, _| (8, 9, 12, 0.92));
                            }
                        } else {
                            draw_triangle(buf, surf.w, surf.h, b_cx - 2.6, b_cy - 4.2, b_cx - 2.6, b_cy + 4.2, b_cx + 4.4, b_cy, 8, 9, 12, 0.92);
                        }
                    }

                    let text_x0 = (bx0 + badge_sz + 8.0).round() as i32;
                    let text_x1 = surf.w - 86;
                    unsafe {
                        if info.artist.is_empty() {
                            draw_text_line(surf, buf, &info.title, surf.font_title, text_x0, 2, text_x1, surf.h - 3, 248, 250, 252, 0.96);
                        } else {
                            let mid_y = surf.h / 2;
                            draw_text_line(surf, buf, &info.title, surf.font_title, text_x0, 2, text_x1, mid_y + 1, 248, 250, 252, 0.96);
                            draw_text_line(surf, buf, &info.artist, surf.font_artist, text_x0, mid_y - 1, text_x1, surf.h - 4, 165, 175, 192, 0.84);
                        }
                    }

                    let right_x0 = (surf.w - 84) as f32;
                    let cy = hf * 0.5 - 0.5;
                    let viz_alpha = 1.0 - hover_anim;
                    let btn_alpha = hover_anim;

                    let bars = 12usize;
                    let bar_w = 2.6f32;
                    let gap = 3.2f32;
                    let start_x = right_x0 + 6.0;
                    let max_h = (hf - 13.0).max(12.0);
                    for i in 0..bars {
                        let bin = (i * 2).min(tel.spectrum.len().saturating_sub(1));
                        let raw = if tel.is_playing {
                            (tel.spectrum.get(bin).copied().unwrap_or(0.0) * 1.48 + tel.peak * 0.22).clamp(0.12, 1.0)
                        } else {
                            0.14
                        };
                        let spd = if raw > smoothed[i] { 0.36 } else { 0.14 };
                        smoothed[i] += (raw - smoothed[i]) * spd;
                        if viz_alpha > 0.01 {
                            let bh = (smoothed[i] * max_h).max(3.2);
                            let x0 = start_x + (i as f32) * (bar_w + gap);
                            let t = (i as f32) / ((bars - 1) as f32);
                            let cr = lerp_u8(pr, sr, t);
                            let cg = lerp_u8(pg, sg, t);
                            let cb = lerp_u8(pb, sb, t);
                            fill_rounded_rect(buf, surf.w, surf.h, x0, cy - bh * 0.5, x0 + bar_w, cy + bh * 0.5, bar_w * 0.5, |_, _| (cr, cg, cb, 0.92 * viz_alpha));
                        }
                    }

                    if btn_alpha > 0.01 {
                        let zones = [(1u8, right_x0 + 13.0), (2u8, right_x0 + 40.0), (3u8, right_x0 + 67.0)];
                        for &(z, zx) in &zones {
                            let hot = hover_zone == z;
                            if hot || z == 2 {
                                fill_rounded_rect(
                                    buf,
                                    surf.w,
                                    surf.h,
                                    zx - 11.0,
                                    cy - 11.0,
                                    zx + 11.0,
                                    cy + 11.0,
                                    11.0,
                                    |_, _| {
                                        if z == 2 {
                                            if hot { (255, 255, 255, 0.98 * btn_alpha) } else { (255, 255, 255, 0.88 * btn_alpha) }
                                        } else {
                                            (255, 255, 255, 0.15 * btn_alpha)
                                        }
                                    },
                                );
                            }
                            if z == 1 {
                                let c = if hot { 255 } else { 220 };
                                fill_rounded_rect(buf, surf.w, surf.h, zx - 5.2, cy - 4.4, zx - 3.6, cy + 4.4, 0.6, |_, _| (c, c, c, 0.95 * btn_alpha));
                                draw_triangle(buf, surf.w, surf.h, zx + 4.6, cy - 4.5, zx + 4.6, cy + 4.5, zx - 2.4, cy, c, c, c, 0.95 * btn_alpha);
                            } else if z == 2 {
                                if tel.is_playing {
                                    fill_rounded_rect(buf, surf.w, surf.h, zx - 3.5, cy - 4.4, zx - 1.3, cy + 4.4, 0.8, |_, _| (8, 9, 12, 0.95 * btn_alpha));
                                    fill_rounded_rect(buf, surf.w, surf.h, zx + 1.3, cy - 4.4, zx + 3.5, cy + 4.4, 0.8, |_, _| (8, 9, 12, 0.95 * btn_alpha));
                                } else {
                                    draw_triangle(buf, surf.w, surf.h, zx - 2.6, cy - 4.6, zx - 2.6, cy + 4.6, zx + 4.8, cy, 8, 9, 12, 0.95 * btn_alpha);
                                }
                            } else {
                                let c = if hot { 255 } else { 220 };
                                draw_triangle(buf, surf.w, surf.h, zx - 4.6, cy - 4.5, zx - 4.6, cy + 4.5, zx + 2.4, cy, c, c, c, 0.95 * btn_alpha);
                                fill_rounded_rect(buf, surf.w, surf.h, zx + 3.6, cy - 4.4, zx + 5.2, cy + 4.4, 0.6, |_, _| (c, c, c, 0.95 * btn_alpha));
                            }
                        }
                    }

                    let pt_dst = Point { x: tx, y: ty };
                    let sz_dst = Size { cx: surf.w, cy: surf.h };
                    let pt_src = Point { x: 0, y: 0 };
                    let blend = BlendFunction {
                        blend_op: 0,
                        blend_flags: 0,
                        source_constant_alpha: 255,
                        alpha_format: 1,
                    };
                    unsafe {
                        UpdateLayeredWindow(
                            hwnd,
                            surf.hdc_screen,
                            &pt_dst,
                            &sz_dst,
                            surf.hdc_mem,
                            &pt_src,
                            0,
                            &blend,
                            ULW_ALPHA,
                        );
                    }
                }
            }

            let sleep_ms = if tel.is_playing || hover_moving || bars_settling { 16 } else { 60 };
            std::thread::sleep(std::time::Duration::from_millis(sleep_ms));
        }

        drop(surf_opt);
        unsafe {
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            DestroyWindow(hwnd);
            drop(Box::from_raw(ctx_ptr));
            UnregisterClassW(cls_name.as_ptr(), h_inst);
        }
    }
}
