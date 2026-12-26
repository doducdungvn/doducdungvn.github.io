#![windows_subsystem = "windows"]
//! Z-Server Pro — Native Windows Desktop App (Zero external crates)
//! - Embeds Z-Server Pro PNG icon and creates Win32 HICON for System Tray
//! - Single-instance mutex guard
//! - Spawns & manages hidden `node zserver-agent.js` child process (no CMD flash)
//! - Opens standalone app window (Edge/Chrome --app=...) with fallback to default browser
//! - Vietnamese System Tray menu: Open App, Browser, Data Dir, Auto-Start Registry, Restart, Exit
//! - Supports `--check` CLI flag for automated verification

use std::ffi::c_void;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::net::TcpStream;
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::thread;
use std::time::{Duration, Instant};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;
const ICON_PNG: &[u8] = include_bytes!("../../../icon-192.png");
const DEFAULT_PORT: u16 = 9090;

// Win32 Constants
const WM_USER: u32 = 0x0400;
const WM_TRAYICON: u32 = WM_USER + 100;
const WM_DESTROY: u32 = 0x0002;
const WM_COMMAND: u32 = 0x0111;
const WM_LBUTTONDBLCLK: u32 = 0x0203;
const WM_RBUTTONUP: u32 = 0x0205;
const WM_NULL: u32 = 0x0000;

const NIM_ADD: u32 = 0x0000_0000;
const NIM_DELETE: u32 = 0x0000_0002;
const NIF_MESSAGE: u32 = 0x0000_0001;
const NIF_ICON: u32 = 0x0000_0002;
const NIF_TIP: u32 = 0x0000_0004;
const NIF_INFO: u32 = 0x0000_0010;
const NIIF_INFO: u32 = 0x0000_0001;

const MF_STRING: u32 = 0x0000_0000;
const MF_CHECKED: u32 = 0x0000_0008;
const MF_SEPARATOR: u32 = 0x0000_0800;
const TPM_RIGHTBUTTON: u32 = 0x0002;
const TPM_BOTTOMALIGN: u32 = 0x0020;

const SW_SHOWNORMAL: i32 = 1;
const LR_DEFAULTCOLOR: u32 = 0x0000_0000;
const ERROR_ALREADY_EXISTS: u32 = 183;

const HKEY_CURRENT_USER: isize = -2147483647; // 0x80000001
const KEY_READ: u32 = 0x20019;
const KEY_WRITE: u32 = 0x20006;
const REG_SZ: u32 = 1;
const MB_OK: u32 = 0;
const MB_ICONERROR: u32 = 0x10;
const ATTACH_PARENT_PROCESS: u32 = u32::MAX;

// Menu Command IDs
const IDM_OPEN_APP: usize = 1001;
const IDM_OPEN_BROWSER: usize = 1002;
const IDM_OPEN_DATA: usize = 1003;
const IDM_AUTOSTART: usize = 1004;
const IDM_RESTART: usize = 1005;
const IDM_EXIT: usize = 1006;

type Handle = *mut c_void;
type Hwnd = *mut c_void;
type Hicon = *mut c_void;
type Hmenu = *mut c_void;
type Hinstance = *mut c_void;
type WndProc = Option<unsafe extern "system" fn(Hwnd, u32, usize, isize) -> isize>;

#[repr(C)]
struct Point {
    x: i32,
    y: i32,
}

#[repr(C)]
struct Msg {
    hwnd: Hwnd,
    message: u32,
    w_param: usize,
    l_param: isize,
    time: u32,
    pt: Point,
    l_private: u32,
}

#[repr(C)]
struct WndClassW {
    style: u32,
    lpfn_wnd_proc: WndProc,
    cb_cls_extra: i32,
    cb_wnd_extra: i32,
    h_instance: Hinstance,
    h_icon: Hicon,
    h_cursor: Handle,
    hbr_background: Handle,
    lpsz_menu_name: *const u16,
    lpsz_class_name: *const u16,
}

#[repr(C)]
struct Guid {
    data1: u32,
    data2: u16,
    data3: u16,
    data4: [u8; 8],
}

#[repr(C)]
struct NotifyIconDataW {
    cb_size: u32,
    h_wnd: Hwnd,
    u_id: u32,
    u_flags: u32,
    u_callback_message: u32,
    h_icon: Hicon,
    sz_tip: [u16; 128],
    dw_state: u32,
    dw_state_mask: u32,
    sz_info: [u16; 256],
    u_timeout_or_version: u32,
    sz_info_title: [u16; 64],
    dw_info_flags: u32,
    guid_item: Guid,
    h_balloon_icon: Hicon,
}

#[link(name = "kernel32")]
extern "system" {
    fn GetModuleHandleW(lp_module_name: *const u16) -> Hinstance;
    fn CreateMutexW(lp_mutex_attributes: *mut c_void, b_initial_owner: i32, lp_name: *const u16) -> Handle;
    fn GetLastError() -> u32;
    fn CloseHandle(h_object: Handle) -> i32;
    fn AttachConsole(dw_process_id: u32) -> i32;
}

#[link(name = "user32")]
extern "system" {
    fn RegisterClassW(lp_wnd_class: *const WndClassW) -> u16;
    fn CreateWindowExW(
        dw_ex_style: u32,
        lp_class_name: *const u16,
        lp_window_name: *const u16,
        dw_style: u32,
        x: i32,
        y: i32,
        n_width: i32,
        n_height: i32,
        h_wnd_parent: Hwnd,
        h_menu: Hmenu,
        h_instance: Hinstance,
        lp_param: *mut c_void,
    ) -> Hwnd;
    fn DefWindowProcW(hwnd: Hwnd, msg: u32, w_param: usize, l_param: isize) -> isize;
    fn GetMessageW(lp_msg: *mut Msg, h_wnd: Hwnd, min: u32, max: u32) -> i32;
    fn TranslateMessage(lp_msg: *const Msg) -> i32;
    fn DispatchMessageW(lp_msg: *const Msg) -> isize;
    fn PostQuitMessage(n_exit_code: i32);
    fn DestroyWindow(hwnd: Hwnd) -> i32;
    fn CreatePopupMenu() -> Hmenu;
    fn DestroyMenu(h_menu: Hmenu) -> i32;
    fn AppendMenuW(h_menu: Hmenu, u_flags: u32, u_id_new_item: usize, lp_new_item: *const u16) -> i32;
    fn TrackPopupMenu(h_menu: Hmenu, u_flags: u32, x: i32, y: i32, n_reserved: i32, hwnd: Hwnd, prc_rect: *const c_void) -> i32;
    fn SetForegroundWindow(hwnd: Hwnd) -> i32;
    fn GetCursorPos(lp_point: *mut Point) -> i32;
    fn PostMessageW(hwnd: Hwnd, msg: u32, w_param: usize, l_param: isize) -> i32;
    fn CreateIconFromResourceEx(
        presbits: *const u8,
        dw_res_size: u32,
        f_icon: i32,
        dw_ver: u32,
        cx_desired: i32,
        cy_desired: i32,
        flags: u32,
    ) -> Hicon;
    fn DestroyIcon(h_icon: Hicon) -> i32;
    fn MessageBoxW(hwnd: Hwnd, lp_text: *const u16, lp_caption: *const u16, u_type: u32) -> i32;
}

#[link(name = "shell32")]
extern "system" {
    fn Shell_NotifyIconW(dw_message: u32, lp_data: *const NotifyIconDataW) -> i32;
    fn ShellExecuteW(
        hwnd: Hwnd,
        lp_operation: *const u16,
        lp_file: *const u16,
        lp_parameters: *const u16,
        lp_directory: *const u16,
        n_show_cmd: i32,
    ) -> Handle;
}

#[link(name = "advapi32")]
extern "system" {
    fn RegOpenKeyExW(h_key: isize, lp_sub_key: *const u16, ul_options: u32, sam_desired: u32, phk_result: *mut isize) -> i32;
    fn RegQueryValueExW(
        h_key: isize,
        lp_value_name: *const u16,
        lp_reserved: *mut u32,
        lp_type: *mut u32,
        lp_data: *mut u8,
        lpcb_data: *mut u32,
    ) -> i32;
    fn RegSetValueExW(
        h_key: isize,
        lp_value_name: *const u16,
        reserved: u32,
        dw_type: u32,
        lp_data: *const u8,
        cb_data: u32,
    ) -> i32;
    fn RegDeleteValueW(h_key: isize, lp_value_name: *const u16) -> i32;
    fn RegCloseKey(h_key: isize) -> i32;
}

struct AppState {
    agent_path: PathBuf,
    work_dir: PathBuf,
    data_dir: PathBuf,
    port: u16,
    child: Option<Child>,
    tray_icon: usize, // Hicon as usize for Send
}

static APP_STATE: OnceLock<Mutex<AppState>> = OnceLock::new();

fn to_wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn copy_wide_fixed<const N: usize>(dest: &mut [u16; N], s: &str) {
    let wide: Vec<u16> = s.encode_utf16().collect();
    let len = wide.len().min(N - 1);
    dest[..len].copy_from_slice(&wide[..len]);
    dest[len] = 0;
}

fn find_agent() -> Option<(PathBuf, PathBuf)> {
    let mut candidates: Vec<PathBuf> = Vec::new();
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            candidates.push(dir.join("zserver-agent.js"));
            candidates.push(dir.join("..").join("..").join("zserver-agent.js"));
            candidates.push(dir.join("..").join("zserver-agent.js"));
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        candidates.push(cwd.join("zserver-agent.js"));
    }
    for c in candidates {
        if c.is_file() {
            let canon = fs::canonicalize(&c).unwrap_or(c);
            let dir = canon.parent().map(Path::to_path_buf).unwrap_or_else(|| PathBuf::from("."));
            return Some((canon, dir));
        }
    }
    None
}

fn find_node() -> Option<String> {
    let output = Command::new("where")
        .arg("node")
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    if output.status.success() {
        let s = String::from_utf8_lossy(&output.stdout);
        if let Some(line) = s.lines().next() {
            let trimmed = line.trim();
            if !trimmed.is_empty() {
                return Some(trimmed.to_string());
            }
        }
    }
    let fallback = Path::new(r"C:\Program Files\nodejs\node.exe");
    if fallback.is_file() {
        return Some(fallback.to_string_lossy().into_owned());
    }
    None
}

fn create_tray_icon() -> Hicon {
    unsafe {
        CreateIconFromResourceEx(
            ICON_PNG.as_ptr(),
            ICON_PNG.len() as u32,
            1,
            0x0003_0000,
            32,
            32,
            LR_DEFAULTCOLOR,
        )
    }
}

fn port_is_open(port: u16) -> bool {
    TcpStream::connect_timeout(
        &format!("127.0.0.1:{port}").parse().unwrap(),
        Duration::from_millis(250),
    )
    .is_ok()
}

fn wait_for_port(port: u16, timeout: Duration) -> bool {
    let start = Instant::now();
    while start.elapsed() < timeout {
        if port_is_open(port) {
            return true;
        }
        thread::sleep(Duration::from_millis(180));
    }
    false
}

fn spawn_engine(st: &mut AppState) -> Result<(), String> {
    if port_is_open(st.port) {
        return Ok(());
    }
    let node_bin = find_node().unwrap_or_else(|| "node".to_string());
    let child = Command::new(node_bin)
        .arg(&st.agent_path)
        .current_dir(&st.work_dir)
        .env("ZSERVER_PORT", st.port.to_string())
        .env("ZSERVER_DATA_DIR", &st.data_dir)
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW)
        .spawn()
        .map_err(|e| format!("Không thể khởi chạy Node.js engine: {e}"))?;
    st.child = Some(child);
    Ok(())
}

fn stop_engine(st: &mut AppState) {
    if let Some(mut c) = st.child.take() {
        let _ = c.kill();
        let _ = c.wait();
    }
}

fn open_app_window(port: u16) {
    let url = format!("http://127.0.0.1:{port}/");
    let app_arg = format!("--app={url}");
    let browser_candidates = [
        r"C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Microsoft\Edge\Application\msedge.exe",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ];
    for bin in browser_candidates {
        if Path::new(bin).is_file() {
            if Command::new(bin)
                .arg(&app_arg)
                .arg("--window-size=1280,820")
                .spawn()
                .is_ok()
            {
                return;
            }
        }
    }
    open_in_browser(&url);
}

fn open_in_browser(url: &str) {
    let op = to_wide("open");
    let target = to_wide(url);
    unsafe {
        ShellExecuteW(std::ptr::null_mut(), op.as_ptr(), target.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL);
    }
}

fn open_folder(dir: &Path) {
    let _ = fs::create_dir_all(dir);
    let op = to_wide("open");
    let target = to_wide(&dir.to_string_lossy());
    unsafe {
        ShellExecuteW(std::ptr::null_mut(), op.as_ptr(), target.as_ptr(), std::ptr::null(), std::ptr::null(), SW_SHOWNORMAL);
    }
}

const RUN_SUBKEY: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_VALUE: &str = "ZServerPro";

fn is_autostart_enabled() -> bool {
    let subkey = to_wide(RUN_SUBKEY);
    let valname = to_wide(RUN_VALUE);
    let mut hkey: isize = 0;
    unsafe {
        if RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_READ, &mut hkey) != 0 {
            return false;
        }
        let mut data_len: u32 = 0;
        let rc = RegQueryValueExW(hkey, valname.as_ptr(), std::ptr::null_mut(), std::ptr::null_mut(), std::ptr::null_mut(), &mut data_len);
        RegCloseKey(hkey);
        rc == 0 && data_len > 0
    }
}

fn set_autostart(enable: bool) {
    let subkey = to_wide(RUN_SUBKEY);
    let valname = to_wide(RUN_VALUE);
    let mut hkey: isize = 0;
    unsafe {
        if RegOpenKeyExW(HKEY_CURRENT_USER, subkey.as_ptr(), 0, KEY_WRITE, &mut hkey) != 0 {
            return;
        }
        if enable {
            if let Ok(exe) = std::env::current_exe() {
                let cmd = format!("\"{}\"", exe.to_string_lossy());
                let wide = to_wide(&cmd);
                let byte_len = (wide.len() * 2) as u32;
                RegSetValueExW(hkey, valname.as_ptr(), 0, REG_SZ, wide.as_ptr() as *const u8, byte_len);
            }
        } else {
            RegDeleteValueW(hkey, valname.as_ptr());
        }
        RegCloseKey(hkey);
    }
}

fn show_error(msg: &str) {
    let text = to_wide(msg);
    let title = to_wide("Z-Server Pro");
    unsafe {
        MessageBoxW(std::ptr::null_mut(), text.as_ptr(), title.as_ptr(), MB_OK | MB_ICONERROR);
    }
}

fn zero_notify_data(hwnd: Hwnd, icon: Hicon) -> NotifyIconDataW {
    NotifyIconDataW {
        cb_size: std::mem::size_of::<NotifyIconDataW>() as u32,
        h_wnd: hwnd,
        u_id: 1,
        u_flags: NIF_MESSAGE | NIF_ICON | NIF_TIP,
        u_callback_message: WM_TRAYICON,
        h_icon: icon,
        sz_tip: [0; 128],
        dw_state: 0,
        dw_state_mask: 0,
        sz_info: [0; 256],
        u_timeout_or_version: 0,
        sz_info_title: [0; 64],
        dw_info_flags: 0,
        guid_item: Guid { data1: 0, data2: 0, data3: 0, data4: [0; 8] },
        h_balloon_icon: std::ptr::null_mut(),
    }
}

fn show_tray_menu(hwnd: Hwnd) {
    unsafe {
        let menu = CreatePopupMenu();
        if menu.is_null() {
            return;
        }
        let add = |flags: u32, id: usize, label: &str| {
            let w = to_wide(label);
            AppendMenuW(menu, flags, id, w.as_ptr());
        };
        add(MF_STRING, IDM_OPEN_APP, "Mở Z-Server Pro (App)");
        add(MF_STRING, IDM_OPEN_BROWSER, "Mở trên Trình duyệt");
        add(MF_STRING, IDM_OPEN_DATA, "Mở thư mục dữ liệu (zserver-data)");
        AppendMenuW(menu, MF_SEPARATOR, 0, std::ptr::null());
        let auto_flags = if is_autostart_enabled() { MF_STRING | MF_CHECKED } else { MF_STRING };
        add(auto_flags, IDM_AUTOSTART, "Tự khởi động cùng Windows");
        add(MF_STRING, IDM_RESTART, "Khởi động lại Engine");
        AppendMenuW(menu, MF_SEPARATOR, 0, std::ptr::null());
        add(MF_STRING, IDM_EXIT, "Thoát Z-Server Pro");

        let mut pt = Point { x: 0, y: 0 };
        GetCursorPos(&mut pt);
        SetForegroundWindow(hwnd);
        TrackPopupMenu(menu, TPM_RIGHTBUTTON | TPM_BOTTOMALIGN, pt.x, pt.y, 0, hwnd, std::ptr::null());
        PostMessageW(hwnd, WM_NULL, 0, 0);
        DestroyMenu(menu);
    }
}

unsafe extern "system" fn wnd_proc(hwnd: Hwnd, msg: u32, w_param: usize, l_param: isize) -> isize {
    match msg {
        WM_TRAYICON => {
            let event = (l_param as u32) & 0xFFFF;
            if event == WM_LBUTTONDBLCLK {
                if let Some(m) = APP_STATE.get() {
                    let port = m.lock().unwrap().port;
                    open_app_window(port);
                }
            } else if event == WM_RBUTTONUP {
                show_tray_menu(hwnd);
            }
            0
        }
        WM_COMMAND => {
            let cmd = w_param & 0xFFFF;
            match cmd {
                IDM_OPEN_APP => {
                    if let Some(m) = APP_STATE.get() {
                        let port = m.lock().unwrap().port;
                        open_app_window(port);
                    }
                }
                IDM_OPEN_BROWSER => {
                    if let Some(m) = APP_STATE.get() {
                        let port = m.lock().unwrap().port;
                        open_in_browser(&format!("http://127.0.0.1:{port}/"));
                    }
                }
                IDM_OPEN_DATA => {
                    if let Some(m) = APP_STATE.get() {
                        let dir = m.lock().unwrap().data_dir.clone();
                        open_folder(&dir);
                    }
                }
                IDM_AUTOSTART => {
                    let cur = is_autostart_enabled();
                    set_autostart(!cur);
                }
                IDM_RESTART => {
                    if let Some(m) = APP_STATE.get() {
                        let mut st = m.lock().unwrap();
                        stop_engine(&mut st);
                        let _ = spawn_engine(&mut st);
                        wait_for_port(st.port, Duration::from_secs(6));
                    }
                }
                IDM_EXIT => {
                    DestroyWindow(hwnd);
                }
                _ => {}
            }
            0
        }
        WM_DESTROY => {
            if let Some(m) = APP_STATE.get() {
                let mut st = m.lock().unwrap();
                let nid = zero_notify_data(hwnd, st.tray_icon as Hicon);
                Shell_NotifyIconW(NIM_DELETE, &nid);
                stop_engine(&mut st);
                if st.tray_icon != 0 {
                    DestroyIcon(st.tray_icon as Hicon);
                    st.tray_icon = 0;
                }
            }
            PostQuitMessage(0);
            0
        }
        _ => DefWindowProcW(hwnd, msg, w_param, l_param),
    }
}

fn run_self_check() -> i32 {
    unsafe { AttachConsole(ATTACH_PARENT_PROCESS); }
    let node = find_node();
    let agent = find_agent();
    let icon = create_tray_icon();
    let icon_ok = !icon.is_null();
    if icon_ok {
        unsafe { DestroyIcon(icon); }
    }
    let autostart = is_autostart_enabled();
    let summary = format!(
        "ZSERVER_PC_CHECK node={} agent={} icon_ok={} autostart={}",
        node.as_deref().unwrap_or("MISSING"),
        agent.as_ref().map(|(p, _)| p.to_string_lossy().into_owned()).unwrap_or_else(|| "MISSING".to_string()),
        icon_ok,
        autostart
    );
    let _ = writeln!(std::io::stdout(), "{summary}");
    if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(std::env::temp_dir().join("zserver_pc_check.log")) {
        let _ = writeln!(f, "{summary}");
    }
    if node.is_some() && agent.is_some() && icon_ok { 0 } else { 1 }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--check") {
        std::process::exit(run_self_check());
    }

    let port: u16 = std::env::var("ZSERVER_PORT")
        .ok()
        .and_then(|s| s.parse().ok())
        .unwrap_or(DEFAULT_PORT);

    // Single-instance guard
    let mutex_name = to_wide("Local\\ZServerProAppMutex");
    let mutex = unsafe { CreateMutexW(std::ptr::null_mut(), 0, mutex_name.as_ptr()) };
    if unsafe { GetLastError() } == ERROR_ALREADY_EXISTS {
        open_app_window(port);
        if !mutex.is_null() {
            unsafe { CloseHandle(mutex); }
        }
        return;
    }

    if find_node().is_none() {
        show_error("Không tìm thấy Node.js!\nVui lòng cài đặt Node.js LTS tại https://nodejs.org/ rồi mở lại Z-Server Pro.");
        return;
    }

    let (agent_path, work_dir) = match find_agent() {
        Some(v) => v,
        None => {
            show_error("Không tìm thấy tệp zserver-agent.js bên cạnh ZServerPro.exe!");
            return;
        }
    };

    let data_dir = work_dir.join("zserver-data");
    let _ = fs::create_dir_all(&data_dir);

    let icon = create_tray_icon();
    let mut state = AppState {
        agent_path,
        work_dir,
        data_dir,
        port,
        child: None,
        tray_icon: icon as usize,
    };

    if let Err(e) = spawn_engine(&mut state) {
        show_error(&e);
        return;
    }
    let _ = wait_for_port(port, Duration::from_secs(6));
    let _ = APP_STATE.set(Mutex::new(state));

    unsafe {
        let h_inst = GetModuleHandleW(std::ptr::null());
        let cls_name = to_wide("ZServerProTrayClass");
        let wc = WndClassW {
            style: 0,
            lpfn_wnd_proc: Some(wnd_proc),
            cb_cls_extra: 0,
            cb_wnd_extra: 0,
            h_instance: h_inst,
            h_icon: icon,
            h_cursor: std::ptr::null_mut(),
            hbr_background: std::ptr::null_mut(),
            lpsz_menu_name: std::ptr::null(),
            lpsz_class_name: cls_name.as_ptr(),
        };
        RegisterClassW(&wc);

        let title = to_wide("Z-Server Pro");
        let hwnd = CreateWindowExW(
            0,
            cls_name.as_ptr(),
            title.as_ptr(),
            0,
            0,
            0,
            0,
            0,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            h_inst,
            std::ptr::null_mut(),
        );

        let mut nid = zero_notify_data(hwnd, icon);
        nid.u_flags = NIF_MESSAGE | NIF_ICON | NIF_TIP | NIF_INFO;
        copy_wide_fixed(&mut nid.sz_tip, &format!("Z-Server Pro — http://127.0.0.1:{port}"));
        copy_wide_fixed(&mut nid.sz_info_title, "Z-Server Pro đang chạy");
        copy_wide_fixed(&mut nid.sz_info, &format!("Bảng điều khiển: http://127.0.0.1:{port}\nNhấn đúp icon để mở lại."));
        nid.dw_info_flags = NIIF_INFO;
        Shell_NotifyIconW(NIM_ADD, &nid);

        open_app_window(port);

        let mut msg: Msg = std::mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }

        if !mutex.is_null() {
            CloseHandle(mutex);
        }
    }
}
