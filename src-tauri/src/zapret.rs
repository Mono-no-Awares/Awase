use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use serde::Serialize;

const MUSIC_DOMAINS: &[&str] = &[
    "soundcloud.com",
    "www.soundcloud.com",
    "m.soundcloud.com",
    "api.soundcloud.com",
    "api-v2.soundcloud.com",
    "api-auth.soundcloud.com",
    "sndcdn.com",
    "i1.sndcdn.com",
    "a-v2.sndcdn.com",
    "cf-media.sndcdn.com",
    "cf-hls-media.sndcdn.com",
    "cf-hls-opus-media.sndcdn.com",
    "cloudfront.net",
    "playback.media-streaming.soundcloud.cloud",
];

static MANAGED_PID: AtomicU32 = AtomicU32::new(0);
static EXT_RUNNING_CACHE: std::sync::OnceLock<parking_lot::Mutex<(std::time::Instant, bool)>> =
    std::sync::OnceLock::new();

pub fn is_external_running() -> bool {
    let cache = EXT_RUNNING_CACHE.get_or_init(|| {
        parking_lot::Mutex::new((
            std::time::Instant::now()
                .checked_sub(std::time::Duration::from_secs(10))
                .unwrap_or_else(std::time::Instant::now),
            false,
        ))
    });
    {
        let g = cache.lock();
        if g.0.elapsed() < std::time::Duration::from_secs(5) {
            return g.1;
        }
    }
    let managed = MANAGED_PID.load(Ordering::Relaxed);
    let ext = win::list_winws_pids().iter().any(|&p| p != managed);
    *cache.lock() = (std::time::Instant::now(), ext);
    ext
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ZapretStatus {
    pub external_running: bool,
    pub awase_managed_running: bool,
    pub configured_dir: String,
    pub has_valid_binaries: bool,
    pub binary_name: String,
    pub domains_injected: bool,
}

#[cfg(target_os = "windows")]
mod win {
    use std::ffi::OsStr;
    use std::os::windows::ffi::OsStrExt;
    use std::path::Path;

    const TH32CS_SNAPPROCESS: u32 = 0x00000002;
    const PROCESS_TERMINATE: u32 = 0x0001;
    const PROCESS_QUERY_LIMITED_INFORMATION: u32 = 0x1000;
    const STILL_ACTIVE: u32 = 259;
    const SEE_MASK_NOCLOSEPROCESS: u32 = 0x00000040;
    const SW_HIDE: i32 = 0;

    #[repr(C)]
    struct ProcessEntry32W {
        dw_size: u32,
        cnt_usage: u32,
        th32_process_id: u32,
        th32_default_heap_id: usize,
        th32_module_id: u32,
        cnt_threads: u32,
        th32_parent_process_id: u32,
        pc_pri_class_base: i32,
        dw_flags: u32,
        sz_exe_file: [u16; 260],
    }

    #[repr(C)]
    struct ShellExecuteInfoW {
        cb_size: u32,
        f_mask: u32,
        hwnd: isize,
        lp_verb: *const u16,
        lp_file: *const u16,
        lp_parameters: *const u16,
        lp_directory: *const u16,
        n_show: i32,
        h_inst_app: isize,
        lp_id_list: *mut std::ffi::c_void,
        lp_class: *const u16,
        hkey_class: isize,
        dw_hot_key: u32,
        h_icon: isize,
        h_process: isize,
    }

    extern "system" {
        fn CreateToolhelp32Snapshot(dw_flags: u32, th32_process_id: u32) -> isize;
        fn Process32FirstW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn Process32NextW(h_snapshot: isize, lppe: *mut ProcessEntry32W) -> i32;
        fn CloseHandle(h_object: isize) -> i32;
        fn OpenProcess(dw_desired_access: u32, b_inherit_handle: i32, dw_process_id: u32) -> isize;
        fn GetExitCodeProcess(h_process: isize, lp_exit_code: *mut u32) -> i32;
        fn TerminateProcess(h_process: isize, u_exit_code: u32) -> i32;
        fn GetProcessId(h_process: isize) -> u32;
        fn ShellExecuteExW(p_exec_info: *mut ShellExecuteInfoW) -> i32;
    }

    fn to_wide(s: &str) -> Vec<u16> {
        OsStr::new(s).encode_wide().chain(std::iter::once(0)).collect()
    }

    pub fn list_winws_pids() -> Vec<u32> {
        let mut pids = Vec::new();
        unsafe {
            let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if snap == -1 || snap == 0 {
                return pids;
            }
            let mut entry: ProcessEntry32W = std::mem::zeroed();
            entry.dw_size = std::mem::size_of::<ProcessEntry32W>() as u32;
            if Process32FirstW(snap, &mut entry) != 0 {
                loop {
                    let len = entry
                        .sz_exe_file
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.sz_exe_file.len());
                    let name = String::from_utf16_lossy(&entry.sz_exe_file[..len])
                        .to_ascii_lowercase();
                    if name == "winws.exe" || name == "winws2.exe" {
                        pids.push(entry.th32_process_id);
                    }
                    if Process32NextW(snap, &mut entry) == 0 {
                        break;
                    }
                }
            }
            CloseHandle(snap);
        }
        pids
    }

    pub fn is_pid_alive(pid: u32) -> bool {
        if pid == 0 {
            return false;
        }
        unsafe {
            let h = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if h == 0 {
                return false;
            }
            let mut code: u32 = 0;
            let ok = GetExitCodeProcess(h, &mut code) != 0 && code == STILL_ACTIVE;
            CloseHandle(h);
            ok
        }
    }

    pub fn kill_pid(pid: u32) {
        if pid == 0 {
            return;
        }
        unsafe {
            let h = OpenProcess(PROCESS_TERMINATE, 0, pid);
            if h != 0 {
                let _ = TerminateProcess(h, 0);
                CloseHandle(h);
            }
        }
    }

    pub fn launch_elevated(exe: &Path, args: &str, work_dir: &Path) -> Result<u32, String> {
        let verb_w = to_wide("runas");
        let file_w = to_wide(&exe.to_string_lossy());
        let args_w = to_wide(args);
        let dir_w = to_wide(&work_dir.to_string_lossy());

        unsafe {
            let mut info: ShellExecuteInfoW = std::mem::zeroed();
            info.cb_size = std::mem::size_of::<ShellExecuteInfoW>() as u32;
            info.f_mask = SEE_MASK_NOCLOSEPROCESS;
            info.lp_verb = verb_w.as_ptr();
            info.lp_file = file_w.as_ptr();
            info.lp_parameters = args_w.as_ptr();
            info.lp_directory = dir_w.as_ptr();
            info.n_show = SW_HIDE;

            if ShellExecuteExW(&mut info) == 0 {
                return Err("UAC elevation cancelled or failed to launch winws".to_string());
            }
            let pid = if info.h_process != 0 {
                let id = GetProcessId(info.h_process);
                CloseHandle(info.h_process);
                id
            } else {
                0
            };
            Ok(pid)
        }
    }
}

#[cfg(not(target_os = "windows"))]
mod win {
    use std::path::Path;
    pub fn list_winws_pids() -> Vec<u32> {
        Vec::new()
    }
    pub fn is_pid_alive(_pid: u32) -> bool {
        false
    }
    pub fn kill_pid(_pid: u32) {}
    pub fn launch_elevated(_exe: &Path, _args: &str, _work_dir: &Path) -> Result<u32, String> {
        Err("Zapret integration is Windows-only".to_string())
    }
}

pub fn find_winws_binary(dir: &Path) -> Option<(PathBuf, bool)> {
    let candidates = [
        (dir.join("bin").join("winws2.exe"), true),
        (dir.join("bin").join("winws.exe"), false),
        (dir.join("winws2.exe"), true),
        (dir.join("winws.exe"), false),
    ];
    for (exe, is_v2) in candidates {
        if exe.is_file() {
            let sys_next = exe.parent().map(|p| p.join("WinDivert64.sys")).is_some_and(|p| p.is_file());
            if sys_next {
                return Some((exe, is_v2));
            }
        }
    }
    None
}

fn list_paths(dir: &Path) -> Vec<PathBuf> {
    let lists_dir = dir.join("lists");
    let user_list = lists_dir.join("list-general-user.txt");
    let general_list = lists_dir.join("list-general.txt");
    if general_list.is_file() && user_list.is_file() {
        vec![user_list, general_list]
    } else if user_list.is_file() {
        vec![user_list]
    } else if general_list.is_file() {
        vec![general_list]
    } else {
        vec![user_list]
    }
}

fn file_has_core_domains(path: &Path) -> bool {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return false;
    };
    let lines: std::collections::HashSet<String> = raw
        .lines()
        .map(|l| l.trim().to_ascii_lowercase())
        .filter(|l| !l.is_empty())
        .collect();
    ["soundcloud.com", "sndcdn.com", "cf-media.sndcdn.com"]
        .iter()
        .all(|d| lines.contains(*d))
}

pub fn are_domains_injected(dir: &Path) -> bool {
    list_paths(dir).iter().any(|p| file_has_core_domains(p))
}

fn inject_into_file(path: &Path) -> Result<usize, String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent).map_err(|e| e.to_string())?;
    }
    let existing_raw = std::fs::read_to_string(path).unwrap_or_default();
    let mut existing: std::collections::HashSet<String> = existing_raw
        .lines()
        .map(|l| l.trim().to_ascii_lowercase())
        .filter(|l| !l.is_empty())
        .collect();

    let mut to_add = Vec::new();
    for &d in MUSIC_DOMAINS {
        if existing.insert(d.to_string()) {
            to_add.push(d);
        }
    }
    if to_add.is_empty() {
        return Ok(0);
    }

    let mut out = existing_raw;
    if !out.is_empty() && !out.ends_with('\n') {
        out.push_str("\r\n");
    }
    for d in &to_add {
        out.push_str(d);
        out.push_str("\r\n");
    }
    std::fs::write(path, out).map_err(|e| e.to_string())?;
    Ok(to_add.len())
}

pub fn inject_music_domains(dir: &Path) -> Result<usize, String> {
    let mut added = 0usize;
    for path in list_paths(dir) {
        added += inject_into_file(&path)?;
    }
    Ok(added)
}

pub fn get_status(configured_dir: Option<&str>) -> ZapretStatus {
    let mut managed_pid = MANAGED_PID.load(Ordering::Relaxed);
    if managed_pid != 0 && !win::is_pid_alive(managed_pid) {
        MANAGED_PID.store(0, Ordering::Relaxed);
        managed_pid = 0;
    }

    let all_pids = win::list_winws_pids();
    let awase_managed_running = managed_pid != 0;
    let external_running = all_pids.iter().any(|&p| p != managed_pid);

    let dir_str = configured_dir.unwrap_or("").trim().to_string();
    let (has_valid_binaries, binary_name, domains_injected) = if !dir_str.is_empty() {
        let dir_path = Path::new(&dir_str);
        match find_winws_binary(dir_path) {
            Some((exe, _)) => (
                true,
                exe.file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                are_domains_injected(dir_path),
            ),
            None => (false, String::new(), are_domains_injected(dir_path)),
        }
    } else {
        (false, String::new(), false)
    };

    ZapretStatus {
        external_running,
        awase_managed_running,
        configured_dir: dir_str,
        has_valid_binaries,
        binary_name,
        domains_injected,
    }
}

pub fn start_music_only(dir_str: &str, app_data_dir: &Path) -> Result<String, String> {
    let managed_pid = MANAGED_PID.load(Ordering::Relaxed);
    if managed_pid != 0 && win::is_pid_alive(managed_pid) {
        return Ok("already_running".to_string());
    }
    let all_pids = win::list_winws_pids();
    if all_pids.iter().any(|&p| p != managed_pid) {
        return Err("EXTERNAL_RUNNING".to_string());
    }

    let dir = Path::new(dir_str.trim());
    let (exe, is_v2) = find_winws_binary(dir)
        .ok_or_else(|| "winws2.exe / winws.exe with WinDivert64.sys not found in folder".to_string())?;
    let work_dir = exe.parent().unwrap_or(dir);

    let list_dir = app_data_dir.join("zapret");
    std::fs::create_dir_all(&list_dir).map_err(|e| e.to_string())?;
    let domains_file = list_dir.join("awase-music-domains.txt");
    let mut domains_content = String::new();
    for d in MUSIC_DOMAINS {
        domains_content.push_str(d);
        domains_content.push_str("\r\n");
    }
    std::fs::write(&domains_file, domains_content).map_err(|e| e.to_string())?;

    let args = if is_v2 {
        let lua_dir = dir.join("lua");
        let blobs = lua_dir.join("blobs.lua");
        let lib = lua_dir.join("zapret-lib.lua");
        let antidpi = lua_dir.join("zapret-antidpi.lua");
        if blobs.is_file() && lib.is_file() && antidpi.is_file() {
            format!(
                "--wf-tcp-out=443 --lua-init=@\"{}\" --lua-init=@\"{}\" --lua-init=@\"{}\" --filter-tcp=443 --hostlist=\"{}\" --payload=tls_client_hello --lua-desync=fake:blob=fake_default_tls:tls_mod=rnd,dupsid,sni=www.google.com:tcp_ts=-600000:ip_id=zero:repeats=6 --lua-desync=fakedsplit:pos=1,sld+1,midsld+1:tcp_ts=-600000:nofake4:ip_id=zero:repeats=5",
                blobs.to_string_lossy(),
                lib.to_string_lossy(),
                antidpi.to_string_lossy(),
                domains_file.to_string_lossy(),
            )
        } else {
            format!(
                "--wf-tcp-out=443 --filter-tcp=443 --hostlist=\"{}\"",
                domains_file.to_string_lossy(),
            )
        }
    } else {
        format!(
            "--wf-tcp=443 --hostlist=\"{}\" --dpi-desync=multisplit --dpi-desync-split-pos=1,midsld",
            domains_file.to_string_lossy(),
        )
    };

    let pid = win::launch_elevated(&exe, &args, work_dir)?;
    if pid != 0 {
        std::thread::sleep(std::time::Duration::from_millis(350));
        if !win::is_pid_alive(pid) {
            return Err("Zapret exited immediately after launch — check bin/ and lua/ folder".to_string());
        }
        MANAGED_PID.store(pid, Ordering::Relaxed);
    }
    Ok("started".to_string())
}

pub fn stop_managed() {
    let pid = MANAGED_PID.swap(0, Ordering::Relaxed);
    if pid != 0 {
        win::kill_pid(pid);
    }
}
