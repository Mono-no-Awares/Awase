use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::atomic::{AtomicU16, AtomicU8, Ordering};
use std::sync::OnceLock;
use std::time::{Duration, Instant};

use parking_lot::Mutex;
use reqwest::Client;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

static BYPASS_MODE: AtomicU8 = AtomicU8::new(1);
static LOCAL_PORT: AtomicU16 = AtomicU16::new(0);
static PROXY_URL: OnceLock<Mutex<String>> = OnceLock::new();
static BYPASS_CLIENT: OnceLock<Mutex<Option<Client>>> = OnceLock::new();
static SERVER_STARTED: OnceLock<Mutex<bool>> = OnceLock::new();
static DNS_CACHE: OnceLock<Mutex<HashMap<String, (Instant, Vec<SocketAddr>)>>> = OnceLock::new();

pub const MODE_OFF: u8 = 0;
pub const MODE_DPI: u8 = 1;
pub const MODE_PROXY: u8 = 2;

fn proxy_url_store() -> &'static Mutex<String> {
    PROXY_URL.get_or_init(|| Mutex::new(String::new()))
}

fn client_store() -> &'static Mutex<Option<Client>> {
    BYPASS_CLIENT.get_or_init(|| Mutex::new(None))
}

fn server_started_store() -> &'static Mutex<bool> {
    SERVER_STARTED.get_or_init(|| Mutex::new(false))
}

pub fn get_mode() -> u8 {
    BYPASS_MODE.load(Ordering::Relaxed)
}

pub fn get_proxy_url() -> String {
    proxy_url_store().lock().clone()
}

pub fn get_local_port() -> u16 {
    LOCAL_PORT.load(Ordering::Relaxed)
}

pub fn configure(mode: u8, proxy_url: Option<&str>) {
    BYPASS_MODE.store(mode.min(2), Ordering::Relaxed);
    if let Some(u) = proxy_url {
        *proxy_url_store().lock() = u.trim().to_string();
    }
    if mode == MODE_DPI {
        ensure_dpi_server();
    }
    *client_store().lock() = None;
}

pub fn ensure_dpi_server() {
    let mut started = server_started_store().lock();
    if *started {
        return;
    }
    if let Ok(std_listener) = std::net::TcpListener::bind("127.0.0.1:0") {
        if let Ok(addr) = std_listener.local_addr() {
            let _ = std_listener.set_nonblocking(true);
            LOCAL_PORT.store(addr.port(), Ordering::Relaxed);
            *started = true;
            if let Ok(handle) = tokio::runtime::Handle::try_current() {
                handle.spawn(async move {
                    if let Ok(listener) = TcpListener::from_std(std_listener) {
                        run_socks5_server(listener).await;
                    }
                });
            } else {
                std::thread::spawn(move || {
                    if let Ok(rt) = tokio::runtime::Builder::new_current_thread()
                        .enable_all()
                        .build()
                    {
                        rt.block_on(async move {
                            if let Ok(listener) = TcpListener::from_std(std_listener) {
                                run_socks5_server(listener).await;
                            }
                        });
                    }
                });
            }
        }
    }
}

async fn run_socks5_server(listener: TcpListener) {
    loop {
        match listener.accept().await {
            Ok((stream, _)) => {
                tokio::spawn(async move {
                    let _ = handle_socks5_client(stream).await;
                });
            }
            Err(_) => {
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
        }
    }
}

fn is_disallowed_ip(ip: std::net::IpAddr) -> bool {
    match ip {
        std::net::IpAddr::V4(v4) => {
            v4.is_loopback()
                || v4.is_unspecified()
                || v4.is_private()
                || v4.is_link_local()
                || v4.is_multicast()
                || v4.is_broadcast()
                || v4.is_documentation()
        }
        std::net::IpAddr::V6(v6) => {
            let seg0 = v6.segments()[0];
            v6.is_loopback()
                || v6.is_unspecified()
                || v6.is_multicast()
                || (seg0 & 0xfe00) == 0xfc00
                || (seg0 & 0xffc0) == 0xfe80
        }
    }
}

async fn connect_target(target: &str) -> std::io::Result<TcpStream> {
    let cache = DNS_CACHE.get_or_init(|| Mutex::new(HashMap::new()));
    let cached_addrs = {
        let mut guard = cache.lock();
        if let Some((ts, addrs)) = guard.get(target) {
            if ts.elapsed() < Duration::from_secs(300) && !addrs.is_empty() {
                Some(addrs.clone())
            } else {
                guard.remove(target);
                None
            }
        } else {
            None
        }
    };

    if let Some(addrs) = cached_addrs {
        if let Ok(s) = race_connect(&addrs).await {
            return Ok(s);
        }
        cache.lock().remove(target);
    }

    let resolved = tokio::time::timeout(Duration::from_millis(2500), tokio::net::lookup_host(target))
        .await
        .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "dns timeout"))??;
    let mut addrs: Vec<SocketAddr> = resolved
        .filter(|a| !is_disallowed_ip(a.ip()))
        .collect();
    addrs.sort_by_key(|a| if a.is_ipv4() { 0u8 } else { 1u8 });

    if !addrs.is_empty() {
        let mut guard = cache.lock();
        if guard.len() >= 256 {
            guard.retain(|_, (ts, _)| ts.elapsed() < Duration::from_secs(300));
            if guard.len() >= 256 {
                if let Some(oldest_key) = guard
                    .iter()
                    .min_by_key(|(_, (ts, _))| *ts)
                    .map(|(k, _)| k.clone())
                {
                    guard.remove(&oldest_key);
                }
            }
        }
        guard.insert(target.to_string(), (Instant::now(), addrs.clone()));
    }

    race_connect(&addrs).await
}

async fn race_connect(addrs: &[SocketAddr]) -> std::io::Result<TcpStream> {
    if addrs.is_empty() {
        return Err(std::io::Error::new(std::io::ErrorKind::ConnectionRefused, "no addresses"));
    }
    let mut set = tokio::task::JoinSet::new();
    for &addr in addrs.iter().take(4) {
        set.spawn(async move {
            tokio::time::timeout(Duration::from_millis(2500), TcpStream::connect(addr))
                .await
                .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "connect timeout"))?
        });
    }
    let mut last_err = std::io::Error::new(std::io::ErrorKind::ConnectionRefused, "connect failed");
    while let Some(res) = set.join_next().await {
        match res {
            Ok(Ok(stream)) => {
                set.abort_all();
                return Ok(stream);
            }
            Ok(Err(e)) => last_err = e,
            Err(_) => {}
        }
    }
    Err(last_err)
}

fn find_tls_sni_midpoint(payload: &[u8]) -> Option<usize> {
    if payload.len() < 46 || payload[0] != 0x16 || payload[1] != 0x03 || payload[5] != 0x01 {
        return None;
    }
    let mut pos = 43usize;
    if pos >= payload.len() {
        return None;
    }
    let sid_len = payload[pos] as usize;
    pos += 1 + sid_len;
    if pos + 2 > payload.len() {
        return None;
    }
    let cs_len = u16::from_be_bytes([payload[pos], payload[pos + 1]]) as usize;
    pos += 2 + cs_len;
    if pos >= payload.len() {
        return None;
    }
    let comp_len = payload[pos] as usize;
    pos += 1 + comp_len;
    if pos + 2 > payload.len() {
        return None;
    }
    let ext_total = u16::from_be_bytes([payload[pos], payload[pos + 1]]) as usize;
    pos += 2;
    let ext_end = (pos + ext_total).min(payload.len());
    while pos + 4 <= ext_end {
        let ext_type = u16::from_be_bytes([payload[pos], payload[pos + 1]]);
        let ext_len = u16::from_be_bytes([payload[pos + 2], payload[pos + 3]]) as usize;
        pos += 4;
        if pos + ext_len > ext_end {
            break;
        }
        if ext_type == 0x0000 && ext_len >= 5 {
            let name_len = u16::from_be_bytes([payload[pos + 3], payload[pos + 4]]) as usize;
            let name_start = pos + 5;
            if name_start + name_len <= pos + ext_len && name_len >= 2 {
                return Some(name_start + name_len / 2);
            }
        }
        pos += ext_len;
    }
    None
}

fn fragment_tls_client_hello(payload: &[u8], split_at: usize) -> Option<(Vec<u8>, Vec<u8>)> {
    if payload.len() < 10 || payload[0] != 0x16 || payload[1] != 0x03 {
        return None;
    }
    let rec_len = u16::from_be_bytes([payload[3], payload[4]]) as usize;
    if 5 + rec_len > payload.len() || split_at <= 5 || split_at >= 5 + rec_len {
        return None;
    }
    let p1 = &payload[5..split_at];
    let p2 = &payload[split_at..5 + rec_len];
    let tail = &payload[5 + rec_len..];

    let mut rec1 = Vec::with_capacity(5 + p1.len());
    rec1.extend_from_slice(&[0x16, payload[1], payload[2], (p1.len() >> 8) as u8, (p1.len() & 0xFF) as u8]);
    rec1.extend_from_slice(p1);

    let mut rec2 = Vec::with_capacity(5 + p2.len() + tail.len());
    rec2.extend_from_slice(&[0x16, payload[1], payload[2], (p2.len() >> 8) as u8, (p2.len() & 0xFF) as u8]);
    rec2.extend_from_slice(p2);
    rec2.extend_from_slice(tail);

    Some((rec1, rec2))
}

async fn handle_socks5_client(mut client: TcpStream) -> std::io::Result<()> {
    let _ = client.set_nodelay(true);
    let io_timeout = Duration::from_secs(10);
    let mut ver_nmethods = [0u8; 2];
    tokio::time::timeout(io_timeout, client.read_exact(&mut ver_nmethods))
        .await
        .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
    if ver_nmethods[0] != 0x05 {
        return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "bad socks version"));
    }
    let nmethods = ver_nmethods[1] as usize;
    let mut methods = vec![0u8; nmethods];
    if nmethods > 0 {
        tokio::time::timeout(io_timeout, client.read_exact(&mut methods))
            .await
            .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
    }
    client.write_all(&[0x05, 0x00]).await?;

    let mut req_hdr = [0u8; 4];
    tokio::time::timeout(io_timeout, client.read_exact(&mut req_hdr))
        .await
        .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
    if req_hdr[0] != 0x05 || req_hdr[1] != 0x01 {
        let _ = client.write_all(&[0x05, 0x07, 0x00, 0x01, 0, 0, 0, 0, 0, 0]).await;
        return Err(std::io::Error::new(std::io::ErrorKind::Unsupported, "unsupported cmd"));
    }

    let target: String = match req_hdr[3] {
        0x01 => {
            let mut ip = [0u8; 4];
            tokio::time::timeout(io_timeout, client.read_exact(&mut ip))
                .await
                .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
            let mut port_b = [0u8; 2];
            tokio::time::timeout(io_timeout, client.read_exact(&mut port_b))
                .await
                .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
            let port = u16::from_be_bytes(port_b);
            format!("{}.{}.{}.{}:{}", ip[0], ip[1], ip[2], ip[3], port)
        }
        0x03 => {
            let mut len_b = [0u8; 1];
            tokio::time::timeout(io_timeout, client.read_exact(&mut len_b))
                .await
                .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
            let len = len_b[0] as usize;
            let mut domain_b = vec![0u8; len];
            tokio::time::timeout(io_timeout, client.read_exact(&mut domain_b))
                .await
                .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
            let mut port_b = [0u8; 2];
            tokio::time::timeout(io_timeout, client.read_exact(&mut port_b))
                .await
                .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
            let port = u16::from_be_bytes(port_b);
            let domain = String::from_utf8_lossy(&domain_b);
            format!("{}:{}", domain, port)
        }
        0x04 => {
            let mut ip = [0u8; 16];
            tokio::time::timeout(io_timeout, client.read_exact(&mut ip))
                .await
                .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
            let mut port_b = [0u8; 2];
            tokio::time::timeout(io_timeout, client.read_exact(&mut port_b))
                .await
                .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
            let port = u16::from_be_bytes(port_b);
            let addr = std::net::Ipv6Addr::from(ip);
            SocketAddr::from((addr, port)).to_string()
        }
        _ => {
            let _ = client.write_all(&[0x05, 0x08, 0x00, 0x01, 0, 0, 0, 0, 0, 0]).await;
            return Err(std::io::Error::new(std::io::ErrorKind::InvalidData, "bad atyp"));
        }
    };

    let mut upstream = match connect_target(&target).await {
        Ok(s) => s,
        Err(_) => {
            let _ = client.write_all(&[0x05, 0x05, 0x00, 0x01, 0, 0, 0, 0, 0, 0]).await;
            return Err(std::io::Error::new(std::io::ErrorKind::ConnectionRefused, "connect failed"));
        }
    };
    let _ = upstream.set_nodelay(true);

    client.write_all(&[0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]).await?;

    let mut first_buf = vec![0u8; 4096];
    let n = tokio::time::timeout(io_timeout, client.read(&mut first_buf))
        .await
        .map_err(|_| std::io::Error::new(std::io::ErrorKind::TimedOut, "socks timeout"))??;
    if n == 0 {
        return Ok(());
    }

    let payload = &first_buf[..n];
    if payload.len() > 20 && payload[0] == 0x16 && payload[1] == 0x03 {
        let split_at = find_tls_sni_midpoint(payload)
            .unwrap_or_else(|| (payload.len() / 2).max(6))
            .clamp(6, payload.len() - 1);
        if let Some((rec1, rec2)) = fragment_tls_client_hello(payload, split_at) {
            upstream.write_all(&rec1).await?;
            upstream.flush().await?;
            tokio::task::yield_now().await;
            upstream.write_all(&rec2).await?;
            upstream.flush().await?;
        } else {
            upstream.write_all(&payload[..split_at]).await?;
            upstream.flush().await?;
            tokio::task::yield_now().await;
            upstream.write_all(&payload[split_at..]).await?;
            upstream.flush().await?;
        }
    } else {
        upstream.write_all(payload).await?;
        upstream.flush().await?;
    }

    let _ = tokio::io::copy_bidirectional_with_sizes(&mut client, &mut upstream, 65536, 65536).await;
    Ok(())
}

pub fn get_http_client() -> Client {
    let mut guard = client_store().lock();
    if let Some(c) = guard.as_ref() {
        return c.clone();
    }

    let mode = get_mode();
    let mut builder = Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
        .tcp_nodelay(true)
        .pool_max_idle_per_host(48)
        .pool_idle_timeout(Duration::from_secs(120))
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(25));

    if mode == MODE_DPI {
        drop(guard);
        ensure_dpi_server();
        guard = client_store().lock();
        if let Some(c) = guard.as_ref() {
            return c.clone();
        }
        let port = get_local_port();
        if port > 0 {
            if let Ok(proxy) = reqwest::Proxy::all(format!("socks5h://127.0.0.1:{}", port)) {
                builder = builder.proxy(proxy);
            }
        }
    } else if mode == MODE_PROXY {
        let raw = get_proxy_url();
        if !raw.is_empty() {
            let normalized = if raw.contains("://") {
                raw
            } else {
                format!("socks5h://{}", raw)
            };
            if let Ok(proxy) = reqwest::Proxy::all(&normalized) {
                builder = builder.proxy(proxy);
            }
        }
    }

    let built = builder.build().unwrap_or_else(|_| Client::new());
    *guard = Some(built.clone());
    built
}

pub fn build_dpi_only_client() -> Client {
    ensure_dpi_server();
    let mut builder = Client::builder()
        .user_agent("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")
        .tcp_nodelay(true)
        .connect_timeout(Duration::from_secs(4))
        .timeout(Duration::from_secs(8));
    let port = get_local_port();
    if port > 0 {
        if let Ok(proxy) = reqwest::Proxy::all(format!("socks5h://127.0.0.1:{}", port)) {
            builder = builder.proxy(proxy);
        }
    }
    builder.build().unwrap_or_else(|_| Client::new())
}
