use std::io::{self, Read, Seek, SeekFrom};
use std::sync::atomic::{AtomicBool, AtomicU8, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use parking_lot::{Condvar, Mutex};

struct StreamState {
    data: Vec<u8>,
    downloaded: Vec<bool>,
    total_len: usize,
    chunk_size: usize,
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
                let mut end = ((chunk_idx + 1) * st.chunk_size).min(st.total_len);
                let mut next = chunk_idx + 1;
                while next < st.downloaded.len() && st.downloaded[next] && end - self.pos < buf.len() {
                    end = ((next + 1) * st.chunk_size).min(st.total_len);
                    next += 1;
                }
                let avail = end - self.pos;
                let n = avail.min(buf.len());
                buf[..n].copy_from_slice(&st.data[self.pos..self.pos + n]);
                self.pos += n;
                st.read_pos = self.pos;
                return Ok(n);
            }
            if let Some(ref err) = st.failed {
                return Err(io::Error::new(io::ErrorKind::Other, err.clone()));
            }
            st.priority_chunk = chunk_idx;
            cvar.notify_all();

            let now = Instant::now();
            if now >= deadline {
                return Err(io::Error::new(io::ErrorKind::TimedOut, "Stream chunk timed out"));
            }
            let wait = (deadline - now).min(Duration::from_millis(150));
            cvar.wait_for(&mut st, wait);
        }
    }
}

impl Seek for StreamingReader {
    fn seek(&mut self, pos: SeekFrom) -> io::Result<u64> {
        let (lock, cvar) = &*self.inner;
        let mut st = lock.lock();
        let target: i64 = match pos {
            SeekFrom::Start(v) => v as i64,
            SeekFrom::End(d) => st.total_len as i64 + d,
            SeekFrom::Current(d) => self.pos as i64 + d,
        };
        if target < 0 {
            return Err(io::Error::new(
                io::ErrorKind::InvalidInput,
                "Negative seek position",
            ));
        }
        let clamped = (target as usize).min(st.total_len);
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
