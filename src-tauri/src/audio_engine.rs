use std::f32::consts::PI;
use std::fs::File;
use std::io::BufReader;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, AtomicU8, Ordering};
use std::sync::mpsc::{self, RecvTimeoutError, Sender, SyncSender};
use std::sync::{Arc, OnceLock};
use std::time::Duration;

use cpal::traits::{DeviceTrait, HostTrait};
use parking_lot::Mutex;
use rodio::source::SeekError;
use rodio::{Decoder, OutputStream, Sink, Source};
use rustfft::{num_complex::Complex, FftPlanner};
use tauri::{AppHandle, Emitter};

use crate::models::{AudioDevice, AudioFrame, AudioTelemetry, EqualizerState};

const SPECTRUM_RING_SIZE: usize = 1024;
const BAND_FREQS: [f32; 5] = [85.0, 230.0, 910.0, 3600.0, 14000.0];

static HANN_WINDOW: OnceLock<[f32; SPECTRUM_RING_SIZE]> = OnceLock::new();
static SPECTRUM_BINS: OnceLock<[(usize, usize); 32]> = OnceLock::new();

fn hann_window() -> &'static [f32; SPECTRUM_RING_SIZE] {
    HANN_WINDOW.get_or_init(|| {
        let mut w = [0.0f32; SPECTRUM_RING_SIZE];
        let denom = SPECTRUM_RING_SIZE as f32 - 1.0;
        for (i, slot) in w.iter_mut().enumerate() {
            *slot = 0.5 * (1.0 - ((2.0 * PI * i as f32) / denom).cos());
        }
        w
    })
}

fn spectrum_bins() -> &'static [(usize, usize); 32] {
    SPECTRUM_BINS.get_or_init(|| {
        let half = SPECTRUM_RING_SIZE / 2;
        let min_bin = 1.0f32;
        let max_bin = (half - 1) as f32;
        let ratio = max_bin / min_bin;
        let mut bins = [(1usize, 1usize); 32];
        for (b, slot) in bins.iter_mut().enumerate() {
            let t0 = b as f32 / 32.0;
            let t1 = (b + 1) as f32 / 32.0;
            let start = (min_bin * ratio.powf(t0)).floor() as usize;
            let end = (min_bin * ratio.powf(t1)).ceil() as usize;
            *slot = (start.max(1), end.min(half - 1));
        }
        bins
    })
}

#[derive(Clone, Copy)]
struct BiquadCoeffs {
    b0: f32,
    b1: f32,
    b2: f32,
    a1: f32,
    a2: f32,
}

impl BiquadCoeffs {
    fn peaking(sample_rate: f32, freq: f32, q: f32, gain_db: f32) -> Self {
        if gain_db.abs() < 0.05 || freq >= sample_rate * 0.48 {
            return Self {
                b0: 1.0,
                b1: 0.0,
                b2: 0.0,
                a1: 0.0,
                a2: 0.0,
            };
        }
        let a = 10.0f32.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * freq / sample_rate;
        let cos_w0 = w0.cos();
        let alpha = w0.sin() / (2.0 * q);
        let b0 = 1.0 + alpha * a;
        let b1 = -2.0 * cos_w0;
        let b2 = 1.0 - alpha * a;
        let a0 = 1.0 + alpha / a;
        let a1 = -2.0 * cos_w0;
        let a2 = 1.0 - alpha / a;
        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }

    fn low_shelf(sample_rate: f32, freq: f32, gain_db: f32) -> Self {
        if gain_db.abs() < 0.05 || freq >= sample_rate * 0.48 {
            return Self {
                b0: 1.0,
                b1: 0.0,
                b2: 0.0,
                a1: 0.0,
                a2: 0.0,
            };
        }
        let a = 10.0f32.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * freq / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / 2.0 * 2.0f32.sqrt();
        let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;
        let b0 = a * ((a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha);
        let b1 = 2.0 * a * ((a - 1.0) - (a + 1.0) * cos_w0);
        let b2 = a * ((a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha);
        let a0 = (a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha;
        let a1 = -2.0 * ((a - 1.0) + (a + 1.0) * cos_w0);
        let a2 = (a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha;
        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }

    fn high_shelf(sample_rate: f32, freq: f32, gain_db: f32) -> Self {
        if gain_db.abs() < 0.05 || freq >= sample_rate * 0.48 {
            return Self {
                b0: 1.0,
                b1: 0.0,
                b2: 0.0,
                a1: 0.0,
                a2: 0.0,
            };
        }
        let a = 10.0f32.powf(gain_db / 40.0);
        let w0 = 2.0 * PI * freq / sample_rate;
        let cos_w0 = w0.cos();
        let sin_w0 = w0.sin();
        let alpha = sin_w0 / 2.0 * 2.0f32.sqrt();
        let two_sqrt_a_alpha = 2.0 * a.sqrt() * alpha;
        let b0 = a * ((a + 1.0) + (a - 1.0) * cos_w0 + two_sqrt_a_alpha);
        let b1 = -2.0 * a * ((a - 1.0) + (a + 1.0) * cos_w0);
        let b2 = a * ((a + 1.0) + (a - 1.0) * cos_w0 - two_sqrt_a_alpha);
        let a0 = (a + 1.0) - (a - 1.0) * cos_w0 + two_sqrt_a_alpha;
        let a1 = 2.0 * ((a - 1.0) - (a + 1.0) * cos_w0);
        let a2 = (a + 1.0) - (a - 1.0) * cos_w0 - two_sqrt_a_alpha;
        Self {
            b0: b0 / a0,
            b1: b1 / a0,
            b2: b2 / a0,
            a1: a1 / a0,
            a2: a2 / a0,
        }
    }
}

#[derive(Clone, Copy, Default)]
struct BiquadState {
    x1: f32,
    x2: f32,
    y1: f32,
    y2: f32,
}

impl BiquadState {
    #[inline]
    fn process(&mut self, input: f32, c: &BiquadCoeffs) -> f32 {
        let out = c.b0 * input + c.b1 * self.x1 + c.b2 * self.x2 - c.a1 * self.y1 - c.a2 * self.y2;
        if !out.is_finite() {
            self.x1 = 0.0;
            self.x2 = 0.0;
            self.y1 = 0.0;
            self.y2 = 0.0;
            return 0.0;
        }
        self.x2 = self.x1;
        self.x1 = input;
        self.y2 = self.y1;
        self.y1 = out;
        out
    }
}

struct CombFilter {
    buf: Vec<f32>,
    idx: usize,
    filter_store: f32,
}

impl CombFilter {
    fn new(size: usize) -> Self {
        Self {
            buf: vec![0.0; size.max(64)],
            idx: 0,
            filter_store: 0.0,
        }
    }

    #[inline]
    fn process(&mut self, input: f32, feedback: f32, damp: f32) -> f32 {
        let out = self.buf[self.idx];
        self.filter_store = out * (1.0 - damp) + self.filter_store * damp;
        self.buf[self.idx] = input + self.filter_store * feedback;
        self.idx += 1;
        if self.idx >= self.buf.len() {
            self.idx = 0;
        }
        out
    }

    fn clear(&mut self) {
        self.buf.fill(0.0);
        self.filter_store = 0.0;
    }
}

struct StereoReverb {
    combs: [[CombFilter; 4]; 2],
}

impl StereoReverb {
    fn new(sr: f32) -> Self {
        let scale = (sr / 44100.0).clamp(0.5, 4.0);
        let lens_l = [1117, 1301, 1483, 1667];
        let lens_r = [1140, 1324, 1506, 1690];
        let make_bank = |lens: [usize; 4]| -> [CombFilter; 4] {
            [
                CombFilter::new((lens[0] as f32 * scale) as usize),
                CombFilter::new((lens[1] as f32 * scale) as usize),
                CombFilter::new((lens[2] as f32 * scale) as usize),
                CombFilter::new((lens[3] as f32 * scale) as usize),
            ]
        };
        Self {
            combs: [make_bank(lens_l), make_bank(lens_r)],
        }
    }

    #[inline]
    fn process(&mut self, ch: usize, input: f32) -> f32 {
        let bank = &mut self.combs[ch.min(1)];
        let mut sum = 0.0f32;
        for c in bank.iter_mut() {
            sum += c.process(input, 0.78, 0.34);
        }
        sum * 0.22
    }

    fn clear(&mut self) {
        for bank in &mut self.combs {
            for c in bank.iter_mut() {
                c.clear();
            }
        }
    }
}

fn dsp_speed_for(effect: u8) -> f32 {
    match effect {
        1 => 0.84,
        2 => 1.18,
        _ => 1.0,
    }
}

struct SharedDspState {
    eq: EqualizerState,
    dsp_effect: u8,
    ring: [f32; SPECTRUM_RING_SIZE],
    ring_pos: usize,
    rms_left: f32,
    rms_right: f32,
    peak: f32,
    eq_dirty: bool,
    seek_fade_pending: bool,
    played_samples: u64,
    source_sample_rate: u32,
}

impl Default for SharedDspState {
    fn default() -> Self {
        Self {
            eq: EqualizerState::default(),
            dsp_effect: 0,
            ring: [0.0; SPECTRUM_RING_SIZE],
            ring_pos: 0,
            rms_left: 0.0,
            rms_right: 0.0,
            peak: 0.0,
            eq_dirty: true,
            seek_fade_pending: false,
            played_samples: 0,
            source_sample_rate: 48000,
        }
    }
}

struct DspSpectrumSource<S> {
    inner: S,
    shared: Arc<Mutex<SharedDspState>>,
    active_telemetry: Arc<AtomicBool>,
    ring_batch: [f32; 128],
    ring_batch_len: usize,
    coeffs: [BiquadCoeffs; 5],
    states: [[BiquadState; 5]; 2],
    reverb: StereoReverb,
    dsp_effect: u8,
    channel_cursor: u16,
    sample_rate_f: f32,
    acc_l: f32,
    acc_r: f32,
    acc_peak: f32,
    acc_count: usize,
    acc_frames: u64,
    fade_pos: u32,
    fade_total: u32,
    preamp: f32,
    spatial_phase: f32,
    spatial_lp: [f32; 2],
}

impl<S> DspSpectrumSource<S>
where
    S: Source<Item = f32>,
{
    fn new(inner: S, shared: Arc<Mutex<SharedDspState>>, active_telemetry: Arc<AtomicBool>) -> Self {
        let sr = inner.sample_rate().max(8000) as f32;
        let (eq, dsp_effect) = {
            let mut st = shared.lock();
            st.source_sample_rate = inner.sample_rate().max(8000);
            st.played_samples = 0;
            (st.eq.clone(), st.dsp_effect)
        };
        let (coeffs, preamp) = Self::compute_coeffs(sr, &eq);
        Self {
            inner,
            shared,
            active_telemetry,
            ring_batch: [0.0; 128],
            ring_batch_len: 0,
            coeffs,
            states: [[BiquadState::default(); 5]; 2],
            reverb: StereoReverb::new(sr),
            dsp_effect,
            channel_cursor: 0,
            sample_rate_f: sr,
            acc_l: 0.0,
            acc_r: 0.0,
            acc_peak: 0.0,
            acc_count: 0,
            acc_frames: 0,
            fade_pos: 0,
            fade_total: (sr * 0.015) as u32,
            preamp,
            spatial_phase: 0.0,
            spatial_lp: [0.0; 2],
        }
    }

    fn compute_coeffs(sr: f32, eq: &EqualizerState) -> ([BiquadCoeffs; 5], f32) {
        let mut out = [BiquadCoeffs::peaking(sr, 85.0, 0.9, 0.0); 5];
        let mut max_boost = 0.0f32;
        const Q_VALUES: [f32; 5] = [0.707, 0.9, 1.0, 0.9, 0.707];
        for i in 0..5 {
            let raw_band = eq.bands[i];
            let safe_band = if raw_band.is_finite() { raw_band } else { 0.0 };
            let gain = if eq.enabled { safe_band.clamp(-12.0, 15.0) } else { 0.0 };
            if gain > max_boost {
                max_boost = gain;
            }
            out[i] = match i {
                0 => BiquadCoeffs::low_shelf(sr, BAND_FREQS[0], gain),
                4 => BiquadCoeffs::high_shelf(sr, BAND_FREQS[4], gain),
                _ => BiquadCoeffs::peaking(sr, BAND_FREQS[i], Q_VALUES[i], gain),
            };
        }
        let preamp = 10.0f32.powf((-max_boost * 0.18) / 20.0);
        (out, preamp)
    }
}

impl<S> Iterator for DspSpectrumSource<S>
where
    S: Source<Item = f32>,
{
    type Item = f32;

    fn next(&mut self) -> Option<Self::Item> {
        let raw_sample = self.inner.next()?;
        let sample = if raw_sample.is_finite() { raw_sample } else { 0.0 };
        let channels = self.inner.channels().max(1);
        let ch = (self.channel_cursor % channels).min(1) as usize;
        let is_telemetry_active = self.active_telemetry.load(Ordering::Relaxed);

        if self.acc_count == 0 && is_telemetry_active {
            if let Some(mut st) = self.shared.try_lock() {
                if st.eq_dirty {
                    let (c, p) = Self::compute_coeffs(self.sample_rate_f, &st.eq);
                    self.coeffs = c;
                    self.preamp = p;
                    if self.dsp_effect != st.dsp_effect {
                        self.dsp_effect = st.dsp_effect;
                        self.reverb.clear();
                        self.spatial_lp = [0.0; 2];
                    }
                    st.eq_dirty = false;
                }
                if st.seek_fade_pending {
                    self.states = [[BiquadState::default(); 5]; 2];
                    self.reverb.clear();
                    self.spatial_lp = [0.0; 2];
                    self.fade_pos = 0;
                    self.acc_frames = 0;
                    st.seek_fade_pending = false;
                }
            }
        }

        let mut y = sample * self.preamp;
        for b in 0..5 {
            y = self.states[ch][b].process(y, &self.coeffs[b]);
        }
        if self.dsp_effect == 1 {
            let wet = self.reverb.process(ch, y);
            y = y * 0.84 + wet * 0.34;
        } else if self.dsp_effect == 3 {
            if self.channel_cursor % channels == 0 {
                let step = std::f32::consts::TAU * 0.14 / self.sample_rate_f;
                self.spatial_phase = (self.spatial_phase + step) % std::f32::consts::TAU;
            }
            let pan = self.spatial_phase.sin();
            let depth = self.spatial_phase.cos();
            let angle = (pan + 1.0) * 0.25 * std::f32::consts::PI;
            let pan_gain = if ch == 0 {
                0.22 + 0.78 * angle.cos()
            } else {
                0.22 + 0.78 * angle.sin()
            };
            let lp_alpha = if depth < 0.0 {
                0.32 + 0.68 * (1.0 + depth)
            } else {
                1.0
            };
            self.spatial_lp[ch] += lp_alpha * (y - self.spatial_lp[ch]);
            let wet = self.reverb.process(ch, self.spatial_lp[ch]);
            y = self.spatial_lp[ch] * pan_gain * 0.88 + wet * 0.22;
        }
        if self.fade_pos < self.fade_total {
            let gain = self.fade_pos as f32 / self.fade_total.max(1) as f32;
            y *= gain;
            if self.channel_cursor % channels == 0 {
                self.fade_pos += 1;
            }
        }
        let clamped = if y.is_finite() {
            (y / (1.0 + y.abs() * 0.08)).clamp(-1.0, 1.0)
        } else {
            self.states = [[BiquadState::default(); 5]; 2];
            self.reverb.clear();
            self.spatial_lp = [0.0; 2];
            0.0
        };

        if ch == 0 {
            self.acc_l += clamped * clamped;
        } else {
            self.acc_r += clamped * clamped;
        }
        let abs_v = clamped.abs();
        if abs_v > self.acc_peak {
            self.acc_peak = abs_v;
        }
        self.acc_count += 1;

        if self.channel_cursor % channels == 0 {
            self.acc_frames += 1;
            if is_telemetry_active {
                self.ring_batch[self.ring_batch_len] = clamped;
                self.ring_batch_len += 1;
                if self.ring_batch_len >= self.ring_batch.len() {
                    if let Some(mut st) = self.shared.try_lock() {
                        for &s in &self.ring_batch[..self.ring_batch_len] {
                            let pos = st.ring_pos;
                            st.ring[pos] = s;
                            st.ring_pos = (pos + 1) % SPECTRUM_RING_SIZE;
                        }
                    }
                    self.ring_batch_len = 0;
                }
            } else {
                self.ring_batch_len = 0;
            }
        }

        if self.acc_count >= 512 {
            if is_telemetry_active {
                let n = (self.acc_count / 2).max(1) as f32;
                let rms_l = (self.acc_l / n).sqrt().clamp(0.0, 1.0);
                let rms_r = if channels > 1 {
                    (self.acc_r / n).sqrt().clamp(0.0, 1.0)
                } else {
                    rms_l
                };
                if let Some(mut st) = self.shared.try_lock() {
                    st.rms_left = rms_l;
                    st.rms_right = rms_r;
                    st.peak = self.acc_peak;
                    st.played_samples = st.played_samples.saturating_add(self.acc_frames);
                    self.acc_frames = 0;
                }
            } else {
                self.acc_frames = 0;
            }
            self.acc_l = 0.0;
            self.acc_r = 0.0;
            self.acc_peak = 0.0;
            self.acc_count = 0;
        }

        self.channel_cursor = self.channel_cursor.wrapping_add(1);
        Some(clamped)
    }
}

impl<S> Source for DspSpectrumSource<S>
where
    S: Source<Item = f32>,
{
    fn current_frame_len(&self) -> Option<usize> {
        self.inner.current_frame_len()
    }

    fn channels(&self) -> u16 {
        self.inner.channels()
    }

    fn sample_rate(&self) -> u32 {
        self.inner.sample_rate()
    }

    fn total_duration(&self) -> Option<Duration> {
        self.inner.total_duration()
    }

    fn try_seek(&mut self, pos: Duration) -> Result<(), SeekError> {
        self.inner.try_seek(pos)
    }
}

enum AudioCommand {
    PlayFile {
        track_id: String,
        file_path: PathBuf,
        known_duration_ms: u64,
        codec_label: String,
        bitrate_kbps: u32,
        reply: SyncSender<Result<(), String>>,
    },
    PlaySource {
        track_id: String,
        source: Box<dyn Source<Item = f32> + Send>,
        sample_rate: u32,
        channels: u16,
        total_ms: u64,
        buffered_pct: Arc<AtomicU8>,
        cancel_handle: crate::streaming::StreamCancelHandle,
        codec_label: String,
        bitrate_kbps: u32,
        reply: SyncSender<Result<(), String>>,
    },
    Pause,
    Resume,
    Stop,
    Seek(u64, SyncSender<Result<(), String>>),
    SetVolume(f32),
    SetMuted(bool),
    SetDspEffect(u8),
    SetDevice(String, SyncSender<Result<(), String>>),
}

pub struct AudioEngine {
    cmd_tx: Mutex<Sender<AudioCommand>>,
    shared: Arc<Mutex<SharedDspState>>,
    is_playing: Arc<AtomicBool>,
    current_track_id: Arc<Mutex<Option<String>>>,
    position_ms: Arc<AtomicU64>,
    duration_ms: Arc<AtomicU64>,
    sample_rate_hz: Arc<AtomicU32>,
    channels: Arc<Mutex<u16>>,
    codec: Arc<Mutex<String>>,
    bitrate_kbps: Arc<AtomicU32>,
    device_name: Arc<Mutex<String>>,
    volume: Arc<Mutex<f32>>,
    muted: Arc<AtomicBool>,
    crossfade_secs: Arc<AtomicU8>,
    unreported_play_ms: Arc<AtomicU64>,
    buffered_pct: Arc<Mutex<Arc<AtomicU8>>>,
    meta_seq: Arc<AtomicU64>,
    fft_planner: Mutex<FftPlanner<f32>>,
    fft_scratch: Mutex<Vec<Complex<f32>>>,
}

fn fade_sink(s: &Sink, from: f32, to: f32, steps: u32, step_ms: u64) {
    if steps == 0 {
        s.set_volume(to);
        return;
    }
    for i in 1..=steps {
        let t = i as f32 / steps as f32;
        s.set_volume(from + (to - from) * t);
        std::thread::sleep(Duration::from_millis(step_ms));
    }
}

impl AudioEngine {
    pub fn new(
        app: AppHandle,
        initial_eq: EqualizerState,
        initial_volume: f32,
        initial_muted: bool,
    ) -> Arc<Self> {
        let shared = Arc::new(Mutex::new(SharedDspState {
            eq: initial_eq,
            ..Default::default()
        }));

        let initial_device = cpal::default_host()
            .default_output_device()
            .and_then(|d| d.name().ok())
            .unwrap_or_else(|| "Default WASAPI".to_string());

        let is_playing = Arc::new(AtomicBool::new(false));
        let current_track_id = Arc::new(Mutex::new(None));
        let position_ms = Arc::new(AtomicU64::new(0));
        let duration_ms = Arc::new(AtomicU64::new(0));
        let sample_rate_hz = Arc::new(AtomicU32::new(48000));
        let channels = Arc::new(Mutex::new(2u16));
        let codec = Arc::new(Mutex::new(String::from("READY")));
        let bitrate_kbps = Arc::new(AtomicU32::new(0));
        let device_name = Arc::new(Mutex::new(initial_device));
        let volume = Arc::new(Mutex::new(initial_volume.clamp(0.0, 1.0)));
        let muted = Arc::new(AtomicBool::new(initial_muted));
        let crossfade_secs = Arc::new(AtomicU8::new(0));
        let unreported_play_ms = Arc::new(AtomicU64::new(0));
        let buffered_pct = Arc::new(Mutex::new(Arc::new(AtomicU8::new(100))));
        let meta_seq = Arc::new(AtomicU64::new(1));

        let (tx, rx) = mpsc::channel::<AudioCommand>();

        let shared_t = Arc::clone(&shared);
        let is_playing_t = Arc::clone(&is_playing);
        let current_track_id_t = Arc::clone(&current_track_id);
        let position_ms_t = Arc::clone(&position_ms);
        let duration_ms_t = Arc::clone(&duration_ms);
        let sample_rate_hz_t = Arc::clone(&sample_rate_hz);
        let channels_t = Arc::clone(&channels);
        let codec_t = Arc::clone(&codec);
        let bitrate_kbps_t = Arc::clone(&bitrate_kbps);
        let device_name_t = Arc::clone(&device_name);
        let volume_t = Arc::clone(&volume);
        let muted_t = Arc::clone(&muted);
        let crossfade_t = Arc::clone(&crossfade_secs);
        let unreported_play_ms_t = Arc::clone(&unreported_play_ms);
        let buffered_pct_t = Arc::clone(&buffered_pct);
        let meta_seq_t = Arc::clone(&meta_seq);

        std::thread::spawn(move || {
            let mut follow_default = true;
            let mut active_device_name = cpal::default_host()
                .default_output_device()
                .and_then(|d| d.name().ok())
                .unwrap_or_default();
            let mut stream_pair = OutputStream::try_default().ok();
            let mut active_sink: Option<Arc<Sink>> = None;
            let mut active_telemetry_flag: Option<Arc<AtomicBool>> = None;
            let mut active_stream_cancel: Option<crate::streaming::StreamCancelHandle> = None;
            let fade_gen = Arc::new(AtomicU64::new(0));
            let mut ended_notified = true;
            let mut active_tick = std::time::Instant::now();
            let mut last_played_frames: u64 = 0;
            let mut last_frame_advance_at = std::time::Instant::now()
                .checked_sub(Duration::from_secs(5))
                .unwrap_or_else(std::time::Instant::now);

            let ensure_stream = |follow_def: bool,
                                 stream_pair: &mut Option<(OutputStream, rodio::OutputStreamHandle)>,
                                 active_sink: &mut Option<Arc<Sink>>,
                                 active_dev: &mut String,
                                 dev_name_store: &Arc<Mutex<String>>| {
                if follow_def {
                    let current_default = cpal::default_host()
                        .default_output_device()
                        .and_then(|d| d.name().ok())
                        .unwrap_or_default();
                    let changed = !current_default.is_empty() && current_default != *active_dev;
                    if stream_pair.is_none() || changed {
                        if let Some(old) = active_sink.take() {
                            old.stop();
                        }
                        *stream_pair = None;
                        if let Ok(pair) = OutputStream::try_default() {
                            *stream_pair = Some(pair);
                            if !current_default.is_empty() {
                                *active_dev = current_default.clone();
                                *dev_name_store.lock() = current_default;
                            }
                        }
                    }
                } else if stream_pair.is_none() {
                    if let Ok(pair) = OutputStream::try_default() {
                        *stream_pair = Some(pair);
                    }
                }
            };

            loop {
                match rx.recv_timeout(Duration::from_millis(60)) {
                    Ok(cmd) => match cmd {
                        AudioCommand::PlayFile {
                            track_id,
                            file_path,
                            known_duration_ms,
                            codec_label,
                            bitrate_kbps: br,
                            reply,
                        } => {
                            let res = (|| -> Result<(), String> {
                                ensure_stream(
                                    follow_default,
                                    &mut stream_pair,
                                    &mut active_sink,
                                    &mut active_device_name,
                                    &device_name_t,
                                );
                                let (_, handle) = stream_pair
                                    .as_ref()
                                    .ok_or_else(|| "No audio output stream available".to_string())?;
                                let is_aac = file_path
                                    .extension()
                                    .and_then(|e| e.to_str())
                                    .map(|e| e.eq_ignore_ascii_case("aac"))
                                    .unwrap_or(false);
                                let file = File::open(&file_path)
                                    .map_err(|e| format!("Cannot open audio file: {}", e))?;
                                let decoder = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                                    if is_aac {
                                        Decoder::new_aac(BufReader::new(file))
                                    } else {
                                        Decoder::new(BufReader::new(file))
                                    }
                                }))
                                .map_err(|_| "Audio decoder panicked on malformed stream".to_string())?
                                .or_else(|first_err| {
                                    if is_aac {
                                        let retry_file = File::open(&file_path)
                                            .map_err(|e| format!("Cannot open audio file: {}", e))?;
                                        std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
                                            Decoder::new(BufReader::new(retry_file))
                                        }))
                                        .map_err(|_| "Audio decoder panicked on malformed stream".to_string())?
                                        .map_err(|e| format!("Audio decode failed: {}", e))
                                    } else {
                                        Err(format!("Audio decode failed: {}", first_err))
                                    }
                                })?;
                                let sr = decoder.sample_rate();
                                let ch = decoder.channels();
                                let total_ms = decoder
                                    .total_duration()
                                    .map(|d| d.as_millis() as u64)
                                    .filter(|&v| v > 0)
                                    .unwrap_or(known_duration_ms);
                                let f32_src = decoder.convert_samples::<f32>();
                                if let Some(prev_flag) = active_telemetry_flag.take() {
                                    prev_flag.store(false, Ordering::Relaxed);
                                }
                                let next_telemetry_flag = Arc::new(AtomicBool::new(true));
                                let dsp_src = DspSpectrumSource::new(
                                    f32_src,
                                    Arc::clone(&shared_t),
                                    Arc::clone(&next_telemetry_flag),
                                );
                                let my_fade_gen = fade_gen.fetch_add(1, Ordering::SeqCst) + 1;
                                let cf_secs = crossfade_t.load(Ordering::Relaxed).min(8) as u64;
                                if let Some(prev_cancel) = active_stream_cancel.take() {
                                    prev_cancel.cancel();
                                }
                                if let Some(old) = active_sink.take() {
                                    let cur_vol = old.volume();
                                    if cf_secs > 0 && !old.is_paused() && cur_vol > 0.01 {
                                        let steps = (cf_secs * 25) as u32;
                                        std::thread::spawn(move || {
                                            fade_sink(&old, cur_vol, 0.0, steps, 40);
                                            old.stop();
                                        });
                                    } else {
                                        if !old.is_paused() && cur_vol > 0.01 {
                                            fade_sink(&old, cur_vol, 0.0, 5, 16);
                                        }
                                        old.stop();
                                    }
                                }
                                let sink = Arc::new(Sink::try_new(handle).map_err(|e| e.to_string())?);
                                let cur_effect = shared_t.lock().dsp_effect;
                                sink.set_speed(dsp_speed_for(cur_effect));
                                let eff_vol = if muted_t.load(Ordering::SeqCst) {
                                    0.0
                                } else {
                                    *volume_t.lock()
                                };
                                sink.set_volume(0.0);
                                sink.append(dsp_src);
                                if cf_secs > 0 && eff_vol > 0.01 {
                                    let fade_s = Arc::clone(&sink);
                                    let fade_g = Arc::clone(&fade_gen);
                                    let steps = (cf_secs * 25) as u32;
                                    std::thread::spawn(move || {
                                        for i in 1..=steps {
                                            if fade_g.load(Ordering::SeqCst) != my_fade_gen {
                                                return;
                                            }
                                            let t = i as f32 / steps as f32;
                                            fade_s.set_volume(eff_vol * t);
                                            std::thread::sleep(Duration::from_millis(40));
                                        }
                                    });
                                } else {
                                    fade_sink(&sink, 0.0, eff_vol, 5, 14);
                                }
                                *buffered_pct_t.lock() = Arc::new(AtomicU8::new(100));
                                active_sink = Some(sink);
                                active_telemetry_flag = Some(next_telemetry_flag);
                                last_played_frames = 0;
                                *current_track_id_t.lock() = Some(track_id);
                                position_ms_t.store(0, Ordering::SeqCst);
                                duration_ms_t.store(total_ms, Ordering::SeqCst);
                                sample_rate_hz_t.store(sr, Ordering::SeqCst);
                                *channels_t.lock() = ch;
                                *codec_t.lock() = codec_label.to_uppercase();
                                bitrate_kbps_t.store(br, Ordering::SeqCst);
                                meta_seq_t.fetch_add(1, Ordering::Relaxed);
                                is_playing_t.store(true, Ordering::SeqCst);
                                ended_notified = false;
                                Ok(())
                            })();
                            let _ = reply.send(res);
                        }
                        AudioCommand::PlaySource {
                            track_id,
                            source: f32_src,
                            sample_rate: sr,
                            channels: ch,
                            total_ms,
                            buffered_pct: buf_pct_arc,
                            cancel_handle,
                            codec_label,
                            bitrate_kbps: br,
                            reply,
                        } => {
                            let res = (|| -> Result<(), String> {
                                ensure_stream(
                                    follow_default,
                                    &mut stream_pair,
                                    &mut active_sink,
                                    &mut active_device_name,
                                    &device_name_t,
                                );
                                let (_, handle) = stream_pair
                                    .as_ref()
                                    .ok_or_else(|| "No audio output stream available".to_string())?;
                                if let Some(prev_flag) = active_telemetry_flag.take() {
                                    prev_flag.store(false, Ordering::Relaxed);
                                }
                                if let Some(prev_cancel) = active_stream_cancel.take() {
                                    prev_cancel.cancel();
                                }
                                let next_telemetry_flag = Arc::new(AtomicBool::new(true));
                                let dsp_src = DspSpectrumSource::new(
                                    f32_src,
                                    Arc::clone(&shared_t),
                                    Arc::clone(&next_telemetry_flag),
                                );
                                let my_fade_gen = fade_gen.fetch_add(1, Ordering::SeqCst) + 1;
                                let cf_secs = crossfade_t.load(Ordering::Relaxed).min(8) as u64;
                                if let Some(old) = active_sink.take() {
                                    let cur_vol = old.volume();
                                    if cf_secs > 0 && !old.is_paused() && cur_vol > 0.01 {
                                        let steps = (cf_secs * 25) as u32;
                                        std::thread::spawn(move || {
                                            fade_sink(&old, cur_vol, 0.0, steps, 40);
                                            old.stop();
                                        });
                                    } else {
                                        if !old.is_paused() && cur_vol > 0.01 {
                                            fade_sink(&old, cur_vol, 0.0, 5, 16);
                                        }
                                        old.stop();
                                    }
                                }
                                let sink = Arc::new(Sink::try_new(handle).map_err(|e| e.to_string())?);
                                let cur_effect = shared_t.lock().dsp_effect;
                                sink.set_speed(dsp_speed_for(cur_effect));
                                let eff_vol = if muted_t.load(Ordering::SeqCst) {
                                    0.0
                                } else {
                                    *volume_t.lock()
                                };
                                sink.set_volume(0.0);
                                sink.append(dsp_src);
                                if cf_secs > 0 && eff_vol > 0.01 {
                                    let fade_s = Arc::clone(&sink);
                                    let fade_g = Arc::clone(&fade_gen);
                                    let steps = (cf_secs * 25) as u32;
                                    std::thread::spawn(move || {
                                        for i in 1..=steps {
                                            if fade_g.load(Ordering::SeqCst) != my_fade_gen {
                                                return;
                                            }
                                            let t = i as f32 / steps as f32;
                                            fade_s.set_volume(eff_vol * t);
                                            std::thread::sleep(Duration::from_millis(40));
                                        }
                                    });
                                } else {
                                    fade_sink(&sink, 0.0, eff_vol, 5, 14);
                                }
                                *buffered_pct_t.lock() = buf_pct_arc;
                                active_stream_cancel = Some(cancel_handle);
                                active_sink = Some(sink);
                                active_telemetry_flag = Some(next_telemetry_flag);
                                last_played_frames = 0;
                                *current_track_id_t.lock() = Some(track_id);
                                position_ms_t.store(0, Ordering::SeqCst);
                                duration_ms_t.store(total_ms, Ordering::SeqCst);
                                sample_rate_hz_t.store(sr, Ordering::SeqCst);
                                *channels_t.lock() = ch;
                                *codec_t.lock() = codec_label.to_uppercase();
                                bitrate_kbps_t.store(br, Ordering::SeqCst);
                                meta_seq_t.fetch_add(1, Ordering::Relaxed);
                                is_playing_t.store(true, Ordering::SeqCst);
                                ended_notified = false;
                                Ok(())
                            })();
                            let _ = reply.send(res);
                        }
                        AudioCommand::Pause => {
                            fade_gen.fetch_add(1, Ordering::SeqCst);
                            if let Some(s) = active_sink.as_ref() {
                                let cur_vol = s.volume();
                                if !s.is_paused() && cur_vol > 0.01 {
                                    fade_sink(s, cur_vol, 0.0, 6, 18);
                                }
                                s.pause();
                                s.set_volume(cur_vol);
                                is_playing_t.store(false, Ordering::SeqCst);
                            }
                        }
                        AudioCommand::Resume => {
                            fade_gen.fetch_add(1, Ordering::SeqCst);
                            if let Some(s) = active_sink.as_ref() {
                                let target_vol = if muted_t.load(Ordering::SeqCst) {
                                    0.0
                                } else {
                                    *volume_t.lock()
                                };
                                s.set_volume(0.0);
                                s.play();
                                fade_sink(s, 0.0, target_vol, 6, 16);
                                is_playing_t.store(true, Ordering::SeqCst);
                            }
                        }
                        AudioCommand::Stop => {
                            fade_gen.fetch_add(1, Ordering::SeqCst);
                            if let Some(prev_flag) = active_telemetry_flag.take() {
                                prev_flag.store(false, Ordering::Relaxed);
                            }
                            if let Some(prev_cancel) = active_stream_cancel.take() {
                                prev_cancel.cancel();
                            }
                            *buffered_pct_t.lock() = Arc::new(AtomicU8::new(100));
                            ended_notified = true;
                            if let Some(s) = active_sink.take() {
                                let cur_vol = s.volume();
                                if !s.is_paused() && cur_vol > 0.01 {
                                    fade_sink(&s, cur_vol, 0.0, 5, 16);
                                }
                                s.stop();
                            }
                            last_played_frames = 0;
                            position_ms_t.store(0, Ordering::SeqCst);
                            meta_seq_t.fetch_add(1, Ordering::Relaxed);
                            is_playing_t.store(false, Ordering::SeqCst);
                        }
                        AudioCommand::Seek(pos_ms, reply) => {
                            let spd = {
                                let mut st = shared_t.lock();
                                st.seek_fade_pending = true;
                                dsp_speed_for(st.dsp_effect)
                            };
                            let sink_seek_ms = ((pos_ms as f64) / (spd.max(0.1) as f64)).round() as u64;
                            let res = if let Some(s) = active_sink.as_ref() {
                                s.try_seek(Duration::from_millis(sink_seek_ms))
                                    .map_err(|e| format!("Seek unsupported: {:?}", e))
                            } else {
                                Ok(())
                            };
                            if res.is_ok() {
                                let mut st = shared_t.lock();
                                let sr = st.source_sample_rate.max(8000) as u64;
                                let new_frames = (pos_ms.saturating_mul(sr)) / 1000;
                                st.played_samples = new_frames;
                                last_played_frames = new_frames;
                                position_ms_t.store(pos_ms, Ordering::SeqCst);
                            } else {
                                shared_t.lock().seek_fade_pending = false;
                            }
                            let _ = reply.send(res);
                        }
                        AudioCommand::SetVolume(vol) => {
                            fade_gen.fetch_add(1, Ordering::SeqCst);
                            if let Some(s) = active_sink.as_ref() {
                                s.set_volume(vol);
                            }
                        }
                        AudioCommand::SetMuted(is_muted) => {
                            fade_gen.fetch_add(1, Ordering::SeqCst);
                            let eff = if is_muted { 0.0 } else { *volume_t.lock() };
                            if let Some(s) = active_sink.as_ref() {
                                s.set_volume(eff);
                            }
                        }
                        AudioCommand::SetDspEffect(effect) => {
                            if let Some(s) = active_sink.as_ref() {
                                s.set_speed(dsp_speed_for(effect));
                            }
                        }
                        AudioCommand::SetDevice(name, reply) => {
                            let res = (|| -> Result<(), String> {
                                let trimmed = name.trim();
                                if trimmed.is_empty()
                                    || trimmed == "__default__"
                                    || trimmed.eq_ignore_ascii_case("System Default")
                                {
                                    let host = cpal::default_host();
                                    let def_name = host
                                        .default_output_device()
                                        .and_then(|d| d.name().ok())
                                        .unwrap_or_else(|| "Default WASAPI".to_string());
                                    let new_pair = OutputStream::try_default()
                                        .map_err(|e| e.to_string())?;
                                    if let Some(old_sink) = active_sink.take() {
                                        std::thread::spawn(move || {
                                            old_sink.stop();
                                            drop(old_sink);
                                        });
                                    }
                                    if let Some(old_pair) = stream_pair.replace(new_pair) {
                                        drop(old_pair);
                                    }
                                    follow_default = true;
                                    active_device_name = def_name.clone();
                                    *device_name_t.lock() = def_name;
                                    meta_seq_t.fetch_add(1, Ordering::Relaxed);
                                    is_playing_t.store(false, Ordering::SeqCst);
                                    ended_notified = true;
                                    return Ok(());
                                }
                                let host = cpal::default_host();
                                let devs: Vec<_> = host
                                    .output_devices()
                                    .map_err(|e| e.to_string())?
                                    .collect();
                                let target_dev = devs
                                    .iter()
                                    .find(|d| d.name().ok().as_deref() == Some(trimmed))
                                    .or_else(|| {
                                        devs.iter().find(|d| {
                                            d.name()
                                                .ok()
                                                .map(|n| n.trim().eq_ignore_ascii_case(trimmed))
                                                .unwrap_or(false)
                                        })
                                    });
                                if let Some(dev) = target_dev {
                                    let resolved_name = dev
                                        .name()
                                        .unwrap_or_else(|_| trimmed.to_string());
                                    let new_pair = OutputStream::try_from_device(dev)
                                        .map_err(|e| e.to_string())?;
                                    if let Some(old_sink) = active_sink.take() {
                                        std::thread::spawn(move || {
                                            old_sink.stop();
                                            drop(old_sink);
                                        });
                                    }
                                    if let Some(old_pair) = stream_pair.replace(new_pair) {
                                        drop(old_pair);
                                    }
                                    follow_default = false;
                                    active_device_name = resolved_name.clone();
                                    *device_name_t.lock() = resolved_name;
                                    meta_seq_t.fetch_add(1, Ordering::Relaxed);
                                    is_playing_t.store(false, Ordering::SeqCst);
                                    ended_notified = true;
                                    return Ok(());
                                }
                                Err("Audio device not found".to_string())
                            })();
                            let _ = reply.send(res);
                        }
                    },
                    Err(RecvTimeoutError::Timeout) => {}
                    Err(RecvTimeoutError::Disconnected) => break,
                }

                let mut frames_advanced = false;
                if let Some(s) = active_sink.as_ref() {
                    if !s.empty() {
                        let (frames, sr) = {
                            let st = shared_t.lock();
                            (st.played_samples, st.source_sample_rate.max(8000) as u64)
                        };
                        if frames > last_played_frames {
                            frames_advanced = true;
                            last_played_frames = frames;
                            last_frame_advance_at = std::time::Instant::now();
                        }
                        let pos_ms = frames.saturating_mul(1000) / sr;
                        position_ms_t.store(pos_ms, Ordering::Relaxed);
                    } else if !ended_notified {
                        ended_notified = true;
                        is_playing_t.store(false, Ordering::SeqCst);
                        let _ = app.emit("awase://track-ended", ());
                    }
                }
                let tick_elapsed = active_tick.elapsed().as_millis() as u64;
                active_tick = std::time::Instant::now();
                let frames_recent = frames_advanced
                    || last_frame_advance_at.elapsed() < Duration::from_millis(600);
                let actively_playing = frames_recent
                    && is_playing_t.load(Ordering::Relaxed)
                    && !muted_t.load(Ordering::Relaxed)
                    && *volume_t.lock() > 0.001
                    && active_sink.as_ref().map(|s| !s.empty()).unwrap_or(false);
                if actively_playing && tick_elapsed > 0 {
                    unreported_play_ms_t.fetch_add(tick_elapsed.min(500), Ordering::Relaxed);
                }
            }
        });

        Arc::new(Self {
            cmd_tx: Mutex::new(tx),
            shared,
            is_playing,
            current_track_id,
            position_ms,
            duration_ms,
            sample_rate_hz,
            channels,
            codec,
            bitrate_kbps,
            device_name,
            volume,
            muted,
            crossfade_secs,
            unreported_play_ms,
            buffered_pct,
            meta_seq,
            fft_planner: Mutex::new(FftPlanner::new()),
            fft_scratch: Mutex::new(vec![Complex::new(0.0, 0.0); SPECTRUM_RING_SIZE]),
        })
    }

    pub fn list_devices() -> Vec<AudioDevice> {
        let host = cpal::default_host();
        let default_name = host
            .default_output_device()
            .and_then(|d| d.name().ok())
            .unwrap_or_default();
        let mut list = Vec::new();
        if let Ok(devs) = host.output_devices() {
            for dev in devs {
                if let Ok(name) = dev.name() {
                    list.push(AudioDevice {
                        is_default: name == default_name,
                        name,
                    });
                }
            }
        }
        list
    }

    pub fn set_output_device(&self, name: &str) -> Result<(), String> {
        let (tx, rx) = mpsc::sync_channel(1);
        self.cmd_tx
            .lock()
            .send(AudioCommand::SetDevice(name.to_string(), tx))
            .map_err(|e| e.to_string())?;
        rx.recv_timeout(Duration::from_secs(4))
            .map_err(|_| "Audio engine timeout".to_string())?
    }

    pub fn play_source(
        &self,
        track_id: &str,
        source: Box<dyn Source<Item = f32> + Send>,
        sample_rate: u32,
        channels: u16,
        total_ms: u64,
        buffered_pct: Arc<AtomicU8>,
        cancel_handle: crate::streaming::StreamCancelHandle,
        codec_label: &str,
        bitrate_kbps: u32,
    ) -> Result<(), String> {
        let (tx, rx) = mpsc::sync_channel(1);
        self.cmd_tx
            .lock()
            .send(AudioCommand::PlaySource {
                track_id: track_id.to_string(),
                source,
                sample_rate,
                channels,
                total_ms,
                buffered_pct,
                cancel_handle,
                codec_label: codec_label.to_string(),
                bitrate_kbps,
                reply: tx,
            })
            .map_err(|e| e.to_string())?;
        rx.recv_timeout(Duration::from_secs(4))
            .map_err(|_| "Audio engine timeout".to_string())?
    }

    pub fn play_file(
        &self,
        track_id: &str,
        file_path: PathBuf,
        known_duration_ms: u64,
        codec_label: &str,
        bitrate_kbps: u32,
    ) -> Result<(), String> {
        let (tx, rx) = mpsc::sync_channel(1);
        self.cmd_tx
            .lock()
            .send(AudioCommand::PlayFile {
                track_id: track_id.to_string(),
                file_path,
                known_duration_ms,
                codec_label: codec_label.to_string(),
                bitrate_kbps,
                reply: tx,
            })
            .map_err(|e| e.to_string())?;
        rx.recv_timeout(Duration::from_secs(4))
            .map_err(|_| "Audio engine timeout".to_string())?
    }

    pub fn pause(&self) {
        let _ = self.cmd_tx.lock().send(AudioCommand::Pause);
    }

    pub fn resume(&self) {
        let _ = self.cmd_tx.lock().send(AudioCommand::Resume);
    }

    pub fn stop(&self) {
        let _ = self.cmd_tx.lock().send(AudioCommand::Stop);
    }

    pub fn seek(&self, position_ms: u64) -> Result<(), String> {
        let (tx, rx) = mpsc::sync_channel(1);
        self.cmd_tx
            .lock()
            .send(AudioCommand::Seek(position_ms, tx))
            .map_err(|e| e.to_string())?;
        rx.recv_timeout(Duration::from_secs(4))
            .map_err(|_| "Audio engine timeout".to_string())?
    }

    pub fn set_volume(&self, volume: f32) {
        let clamped = volume.clamp(0.0, 1.0);
        *self.volume.lock() = clamped;
        self.muted.store(false, Ordering::SeqCst);
        let _ = self.cmd_tx.lock().send(AudioCommand::SetVolume(clamped));
    }

    pub fn set_muted(&self, muted: bool) {
        self.muted.store(muted, Ordering::SeqCst);
        let _ = self.cmd_tx.lock().send(AudioCommand::SetMuted(muted));
    }

    pub fn update_equalizer(&self, eq: EqualizerState) {
        let mut st = self.shared.lock();
        st.eq = eq;
        st.eq_dirty = true;
    }

    pub fn set_dsp_effect(&self, effect: u8) {
        let clamped = effect.min(3);
        {
            let mut st = self.shared.lock();
            st.dsp_effect = clamped;
            st.eq_dirty = true;
        }
        let _ = self.cmd_tx.lock().send(AudioCommand::SetDspEffect(clamped));
    }

    pub fn get_dsp_effect(&self) -> u8 {
        self.shared.lock().dsp_effect
    }

    pub fn set_crossfade_secs(&self, secs: u8) {
        self.crossfade_secs.store(secs.min(8), Ordering::Relaxed);
    }

    pub fn get_crossfade_secs(&self) -> u8 {
        self.crossfade_secs.load(Ordering::Relaxed)
    }

    pub fn take_unreported_play_ms(&self) -> u64 {
        self.unreported_play_ms.swap(0, Ordering::SeqCst)
    }

    pub fn current_track_id(&self) -> Option<String> {
        self.current_track_id.lock().clone()
    }

    pub fn get_audio_frame(&self, need_spectrum: bool) -> AudioFrame {
        let playing = self.is_playing.load(Ordering::Relaxed);
        let (rms_l, rms_r, peak, spectrum) = if playing {
            if need_spectrum {
                let (ring_copy, ring_pos, rms_l, rms_r, peak) = {
                    let st = self.shared.lock();
                    (st.ring, st.ring_pos, st.rms_left, st.rms_right, st.peak)
                };
                let spec = self.compute_spectrum(&ring_copy, ring_pos);
                (rms_l, rms_r, peak, spec)
            } else {
                let st = self.shared.lock();
                (st.rms_left, st.rms_right, st.peak, Vec::new())
            }
        } else {
            (0.0, 0.0, 0.0, Vec::new())
        };

        AudioFrame {
            is_playing: playing,
            meta_seq: self.meta_seq.load(Ordering::Relaxed),
            position_ms: self.position_ms.load(Ordering::Relaxed),
            duration_ms: self.duration_ms.load(Ordering::Relaxed),
            volume: *self.volume.lock(),
            muted: self.muted.load(Ordering::Relaxed),
            peak,
            rms_left: rms_l,
            rms_right: rms_r,
            buffered_pct: self.buffered_pct.lock().load(Ordering::Relaxed),
            spectrum,
        }
    }

    pub fn get_telemetry(&self) -> AudioTelemetry {
        let playing = self.is_playing.load(Ordering::SeqCst);
        let (ring_copy, ring_pos, rms_l, rms_r, peak) = {
            let st = self.shared.lock();
            (st.ring, st.ring_pos, st.rms_left, st.rms_right, st.peak)
        };

        let spectrum = if playing {
            self.compute_spectrum(&ring_copy, ring_pos)
        } else {
            vec![0.0; 32]
        };

        AudioTelemetry {
            is_playing: playing,
            current_track_id: self.current_track_id.lock().clone(),
            position_ms: self.position_ms.load(Ordering::Relaxed),
            duration_ms: self.duration_ms.load(Ordering::SeqCst),
            volume: *self.volume.lock(),
            muted: self.muted.load(Ordering::SeqCst),
            sample_rate_hz: self.sample_rate_hz.load(Ordering::SeqCst),
            channels: *self.channels.lock(),
            codec: self.codec.lock().clone(),
            bitrate_kbps: self.bitrate_kbps.load(Ordering::SeqCst),
            device_name: self.device_name.lock().clone(),
            spectrum,
            rms_left: if playing { rms_l } else { 0.0 },
            rms_right: if playing { rms_r } else { 0.0 },
            peak: if playing { peak } else { 0.0 },
            buffered_pct: self.buffered_pct.lock().load(Ordering::Relaxed),
        }
    }

    fn compute_spectrum(&self, ring: &[f32; SPECTRUM_RING_SIZE], ring_pos: usize) -> Vec<f32> {
        let window = hann_window();
        let bins = spectrum_bins();
        let mask = SPECTRUM_RING_SIZE - 1;
        let fft = {
            let mut planner = self.fft_planner.lock();
            planner.plan_fft_forward(SPECTRUM_RING_SIZE)
        };
        let mut buf = self.fft_scratch.lock();
        for i in 0..SPECTRUM_RING_SIZE {
            let idx = (ring_pos + i) & mask;
            buf[i] = Complex::new(ring[idx] * window[i], 0.0);
        }
        fft.process(&mut buf);

        let mut bands = Vec::with_capacity(32);
        for &(start, end) in bins.iter() {
            let mut sum = 0.0f32;
            let mut count = 0usize;
            for item in &buf[start..=end] {
                sum += item.norm();
                count += 1;
            }
            let avg = if count > 0 { sum / count as f32 } else { 0.0 };
            let scaled = (avg / 38.0).powf(0.62).clamp(0.0, 1.0);
            bands.push((scaled * 1000.0).round() * 0.001);
        }
        bands
    }
}
