use std::io::{self, Read, Seek, SeekFrom};
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::{Condvar, Mutex};
use reqwest::Client;

const MAX_STREAM_BYTES: usize = 36 * 1024 * 1024;
const PREBUFFER_BYTES: usize = 192 * 1024;
const AHEAD_LIMIT_BYTES: usize = 512 * 1024;

struct StreamState {
    data: Vec<u8>,
    downloaded: Vec<bool>,
    total_len: usize,
    chunk_size: usize,
    downloaded_chunks: usize,
    priority_chunk: usize,
    read_pos: usize,
    cancelled: bool,
    failed: Option<String>,
}

#[derive(Clone)]
pub struct StreamCancelHandle {
    inner: Arc<(Mutex<StreamState>, Condvar)>,
    cancel_flag: Arc<AtomicBool>,
}

impl StreamCancelHandle {
    pub fn cancel(&self) {
        self.cancel_flag.store(true, Ordering::SeqCst);
        let (lock, cvar) = &*self.inner;
        let mut st = lock.lock();
        st.cancelled = true;
        cvar.notify_all();
    }
}

pub struct StreamingBuffer {
    inner: Arc<(Mutex<StreamState>, Condvar)>,
    pub buffered_pct: Arc<AtomicU8>,
    pub cancel_flag: Arc<AtomicBool>,
}

pub struct StreamingReader {
    inner: Arc<(Mutex<StreamState>, Condvar)>,
    cancel_flag: Arc<AtomicBool>,
    pos: usize,
}

impl StreamingBuffer {
    pub fn cancel_handle(&self) -> StreamCancelHandle {
        StreamCancelHandle {
            inner: Arc::clone(&self.inner),
            cancel_flag: Arc::clone(&self.cancel_flag),
        }
    }

    pub fn reader(&self) -> StreamingReader {
        StreamingReader {
            inner: Arc::clone(&self.inner),
            cancel_flag: Arc::clone(&self.cancel_flag),
            pos: 0,
        }
    }
}

impl Read for StreamingReader {
    fn read(&mut self, buf: &mut [u8]) -> io::Result<usize> {
        if buf.is_empty() {
            return Ok(0);
        }
        if self.cancel_flag.load(Ordering::Relaxed) {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "Stream cancelled"));
        }
        let (lock, cvar) = &*self.inner;
        let deadline = Instant::now() + Duration::from_secs(5);
        let mut st = lock.lock();

        loop {
            if self.cancel_flag.load(Ordering::Relaxed) || st.cancelled {
                return Err(io::Error::new(io::ErrorKind::Interrupted, "Stream cancelled"));
            }
            if self.pos >= st.total_len {
                return Ok(0);
            }
            let chunk_idx = self.pos / st.chunk_size;
            if chunk_idx < st.downloaded.len() && st.downloaded[chunk_idx] {
                let mut end = (chunk_idx + 1) * st.chunk_size;
                let mut next = chunk_idx + 1;
                while next < st.downloaded.len() && st.downloaded[next] && end - self.pos < buf.len() {
                    end = (next + 1) * st.chunk_size;
                    next += 1;
                }
                end = end.min(st.total_len).min(self.pos + buf.len());
                let n = end - self.pos;
                buf[..n].copy_from_slice(&st.data[self.pos..end]);
                self.pos = end;
                st.read_pos = self.pos;
                return Ok(n);
            }
            if let Some(ref err) = st.failed {
                return Err(io::Error::new(io::ErrorKind::UnexpectedEof, err.clone()));
            }
            st.priority_chunk = chunk_idx;
            st.read_pos = self.pos;
            let now = Instant::now();
            if now >= deadline {
                return Err(io::Error::new(io::ErrorKind::TimedOut, "Stream buffer timeout"));
            }
            let wait_for = (deadline - now).min(Duration::from_millis(60));
            cvar.wait_for(&mut st, wait_for);
        }
    }
}

impl Seek for StreamingReader {
    fn seek(&mut self, style: SeekFrom) -> io::Result<u64> {
        if self.cancel_flag.load(Ordering::Relaxed) {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "Stream cancelled"));
        }
        let (lock, cvar) = &*self.inner;
        let mut st = lock.lock();
        if self.cancel_flag.load(Ordering::Relaxed) || st.cancelled {
            return Err(io::Error::new(io::ErrorKind::Interrupted, "Stream cancelled"));
        }
        let new_pos: i64 = match style {
            SeekFrom::Start(n) => n as i64,
            SeekFrom::End(n) => st.total_len as i64 + n,
            SeekFrom::Current(n) => self.pos as i64 + n,
        };
        if new_pos < 0 {
            return Err(io::Error::new(io::ErrorKind::InvalidInput, "Negative seek"));
        }
        let clamped = (new_pos as usize).min(st.total_len);
        self.pos = clamped;
        st.read_pos = clamped;
        let target_chunk = (clamped / st.chunk_size).min(st.downloaded.len().saturating_sub(1));
        if !st.downloaded.is_empty() && !st.downloaded[target_chunk] {
            st.priority_chunk = target_chunk;
            cvar.notify_all();
        }
        Ok(clamped as u64)
    }
}

async fn fetch_chunk(
    client: &Client,
    url: &str,
    start: usize,
    end: usize,
    close_conn: bool,
) -> Result<(u16, Option<usize>, Vec<u8>), String> {
    let range_hdr = format!("bytes={}-{}", start, end);
    let timeout = if close_conn {
        Duration::from_millis(3500)
    } else {
        Duration::from_secs(7)
    };
    let mut last_err = String::new();
    for attempt in 0..3 {
        let mut req = client.get(url).header("Range", &range_hdr).timeout(timeout);
        if close_conn {
            req = req.header("Connection", "close");
        }
        match req.send().await {
            Ok(resp) => {
                let code = resp.status().as_u16();
                if code == 200 || code == 206 {
                    let total = resp
                        .headers()
                        .get("content-range")
                        .and_then(|v| v.to_str().ok())
                        .and_then(|s| s.rsplit('/').next())
                        .and_then(|n| n.trim().parse::<usize>().ok());
                    match resp.bytes().await {
                        Ok(b) => return Ok((code, total, b.to_vec())),
                        Err(e) => last_err = e.to_string(),
                    }
                } else {
                    last_err = format!("HTTP {}", code);
                }
            }
            Err(e) => last_err = e.to_string(),
        }
        if attempt < 2 {
            tokio::time::sleep(Duration::from_millis(80)).await;
        }
    }
    Err(last_err)
}

pub async fn start_progressive_download(
    client: Client,
    url: String,
    cache_path: PathBuf,
    use_small_chunks: bool,
    play_seq: Arc<std::sync::atomic::AtomicU64>,
    my_seq: u64,
) -> Result<StreamingBuffer, String> {
    let chunk_size = if use_small_chunks { 14336 } else { 65536 };
    let close_conn = use_small_chunks;

    let (code, total_opt, first_bytes) =
        fetch_chunk(&client, &url, 0, chunk_size - 1, close_conn).await?;
    if code != 206 {
        return Err("NO_RANGE".to_string());
    }
    let Some(total_len) = total_opt else {
        return Err("NO_RANGE".to_string());
    };
    if total_len == 0 || total_len > MAX_STREAM_BYTES {
        return Err("INVALID_LEN".to_string());
    }

    let num_chunks = total_len.div_ceil(chunk_size);
    let mut data = vec![0u8; total_len];
    let copy_len = first_bytes.len().min(total_len);
    data[..copy_len].copy_from_slice(&first_bytes[..copy_len]);
    let mut downloaded = vec![false; num_chunks];
    let mut downloaded_chunks = 0usize;
    if copy_len > 0 {
        downloaded[0] = true;
        downloaded_chunks = 1;
    }

    let last_idx = num_chunks.saturating_sub(1);
    let in_flight_init = {
        let mut v = vec![false; num_chunks];
        if copy_len > 0 {
            v[0] = true;
        }
        v
    };

    if num_chunks > 1 && !downloaded[last_idx] {
        let tail_start = last_idx * chunk_size;
        let tail_end = total_len - 1;
        if let Ok((_, _, tail_bytes)) = fetch_chunk(&client, &url, tail_start, tail_end, close_conn).await {
            let n = tail_bytes.len().min(total_len - tail_start);
            if n > 0 {
                data[tail_start..tail_start + n].copy_from_slice(&tail_bytes[..n]);
                downloaded[last_idx] = true;
                downloaded_chunks += 1;
            }
        }
    }

    let pct_init = ((downloaded_chunks * 100) / num_chunks).min(100) as u8;
    let buffered_pct = Arc::new(AtomicU8::new(pct_init));
    let cancel_flag = Arc::new(AtomicBool::new(false));
    let inner = Arc::new((
        Mutex::new(StreamState {
            data,
            downloaded,
            total_len,
            chunk_size,
            downloaded_chunks,
            priority_chunk: 1.min(last_idx),
            read_pos: 0,
            cancelled: false,
            failed: None,
        }),
        Condvar::new(),
    ));

    let mut fl_vec = in_flight_init;
    if num_chunks > 1 {
        let tail_ok = inner.0.lock().downloaded[last_idx];
        if tail_ok {
            fl_vec[last_idx] = true;
        }
    }
    let in_flight = Arc::new(Mutex::new(fl_vec));

    let worker_count = 2usize;
    for _ in 0..worker_count {
        let c = client.clone();
        let u = url.clone();
        let state_arc = Arc::clone(&inner);
        let flight = Arc::clone(&in_flight);
        let pct_arc = Arc::clone(&buffered_pct);
        let cancel_arc = Arc::clone(&cancel_flag);
        let seq_arc = Arc::clone(&play_seq);
        let dest = cache_path.clone();

        tokio::spawn(async move {
            loop {
                if cancel_arc.load(Ordering::Relaxed) || seq_arc.load(Ordering::Relaxed) != my_seq {
                    let (lock, cvar) = &*state_arc;
                    lock.lock().cancelled = true;
                    cvar.notify_all();
                    break;
                }

                let pick = {
                    let (lock, _) = &*state_arc;
                    let st = lock.lock();
                    if st.cancelled || st.downloaded_chunks >= num_chunks {
                        PickResult::Done
                    } else {
                        let start_c = st.priority_chunk.min(num_chunks - 1);
                        let mut fl = flight.lock();
                        let mut found = None;
                        for offset in 0..num_chunks {
                            let idx = (start_c + offset) % num_chunks;
                            if !st.downloaded[idx] && !fl[idx] {
                                let read_chunk = st.read_pos / st.chunk_size;
                                let dist = idx.saturating_sub(read_chunk) * st.chunk_size;
                                fl[idx] = true;
                                found = Some((idx, st.chunk_size, st.total_len, dist > AHEAD_LIMIT_BYTES));
                                break;
                            }
                        }
                        match found {
                            Some(item) => PickResult::Chunk(item),
                            None => PickResult::Wait,
                        }
                    }
                };

                let (idx, cs, tot, far_ahead) = match pick {
                    PickResult::Done => break,
                    PickResult::Wait => {
                        tokio::time::sleep(Duration::from_millis(50)).await;
                        continue;
                    }
                    PickResult::Chunk(item) => item,
                };

                if far_ahead {
                    tokio::time::sleep(Duration::from_millis(65)).await;
                }

                let start_b = idx * cs;
                let end_b = (start_b + cs - 1).min(tot - 1);
                match fetch_chunk(&c, &u, start_b, end_b, close_conn).await {
                    Ok((_, _, bytes)) => {
                        let (lock, cvar) = &*state_arc;
                        let finished_data = {
                            let mut st = lock.lock();
                            if !st.cancelled && !st.downloaded[idx] {
                                let n = bytes.len().min(st.total_len - start_b);
                                st.data[start_b..start_b + n].copy_from_slice(&bytes[..n]);
                                st.downloaded[idx] = true;
                                st.downloaded_chunks += 1;
                                let pct = ((st.downloaded_chunks * 100) / num_chunks).min(100) as u8;
                                pct_arc.store(pct, Ordering::Relaxed);
                                cvar.notify_all();
                                if st.downloaded_chunks >= num_chunks {
                                    Some(st.data.clone())
                                } else {
                                    None
                                }
                            } else {
                                None
                            }
                        };
                        if let Some(full) = finished_data {
                            let tmp = dest.with_extension("tmp");
                            if std::fs::write(&tmp, &full).is_ok() {
                                let _ = std::fs::remove_file(&dest);
                                let _ = std::fs::rename(&tmp, &dest);
                            }
                        }
                    }
                    Err(err) => {
                        flight.lock()[idx] = false;
                        let (lock, cvar) = &*state_arc;
                        let mut st = lock.lock();
                        if !st.cancelled && st.downloaded_chunks < num_chunks {
                            st.failed = Some(err);
                            cvar.notify_all();
                        }
                        break;
                    }
                }
            }
        });
    }

    let target_bytes = PREBUFFER_BYTES.min(total_len);
    let wait_deadline = Instant::now() + Duration::from_secs(10);
    loop {
        if play_seq.load(Ordering::Relaxed) != my_seq {
            cancel_flag.store(true, Ordering::SeqCst);
            let (lock, cvar) = &*inner;
            lock.lock().cancelled = true;
            cvar.notify_all();
            return Err("PLAY_CANCELLED".to_string());
        }
        let (ready, err_opt) = {
            let (lock, _) = &*inner;
            let st = lock.lock();
            let mut cont_bytes = 0usize;
            for &ok in &st.downloaded {
                if ok {
                    cont_bytes += st.chunk_size;
                } else {
                    break;
                }
            }
            (cont_bytes.min(total_len) >= target_bytes || st.downloaded_chunks >= num_chunks, st.failed.clone())
        };
        if ready {
            break;
        }
        if let Some(e) = err_opt {
            return Err(e);
        }
        if Instant::now() >= wait_deadline {
            return Err("Prebuffer timeout".to_string());
        }
        tokio::time::sleep(Duration::from_millis(35)).await;
    }

    Ok(StreamingBuffer {
        inner,
        buffered_pct,
        cancel_flag,
    })
}

enum PickResult {
    Done,
    Wait,
    Chunk((usize, usize, usize, bool)),
}
