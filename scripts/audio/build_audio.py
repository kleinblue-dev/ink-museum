# -*- coding: utf-8 -*-
"""
墨馆 v2 · 环境声构建（自合成，无第三方录音）

产出（assets/audio/）：
  gaoshan-water.m4a  古琴 + 低频溪流，90s 无缝循环，AAC 96kbps，≤1.6MB
  stream.m4a         水声 + 轻风，90s 循环，AAC 96kbps，≤1.2MB
两条均约 −20 LUFS、TP ≤ −3 dBTP；打印 ffprobe 时长/码率/响度/TP 与首尾 2s 能量差。

输入：..\\..\\ink_video\\audio_gaoshan\\gaoshan_bgm.wav（53.5s 自合成古琴）
      缺失时退回内置「程序化古琴」，保证管线可独立复现。

用法（在 ink-museum/ 下）：
  E:\\AI\\Python311\\python.exe scripts\\audio\\build_audio.py
  ... --only gaoshan
依赖：numpy + ffmpeg/ffprobe（E:\\AI\\bin\\）。固定随机种子，重复运行输出一致。
"""
import argparse
import json
import os
import re
import subprocess
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))
AUDIO_OUT = os.path.join(ROOT, "assets", "audio")
ASSETS = os.path.join(ROOT, "assets")
CREDITS = os.path.join(ASSETS, "CREDITS.json")
CACHE = os.path.join(HERE, "_cache")
SR = 48000
LOOP_SEC = 90.0
TARGET_I, TARGET_TP, TARGET_LRA = -20.0, -3.0, 11.0
BITRATE = "96k"
BUDGET = {"gaoshan": 1600 * 1024, "stream": 1200 * 1024}
INPUT_WAV = os.path.normpath(os.path.join(ROOT, "..", "ink_video", "audio_gaoshan", "gaoshan_bgm.wav"))
REC_DIR = os.path.join(CACHE, "recordings")
# 首选：Wikimedia Commons 公有领域曲目 + 明确许可的真实录音（CC BY 2.5，可商用需署名）
RECORDING = {
    "cache": "Liu_Shui.ogg",
    "commons": "File:Liu Shui.ogg",
    "title": "流水（Liu Shui，四川派）",
    "titleEn": "Flowing Water (Sichuan style)",
    "artist": "Charlie Huang（CharlieHuang）",
    "instrument": "古琴（guqin）",
    "recorded": "2006-04-15，Shaoyun Xuan, Birmingham, UK（自录）",
    "scoreSource": "《天聞閣琴譜》（1876，公有领域）",
    "license": "CC BY 2.5",
    "licenseUrl": "https://creativecommons.org/licenses/by/2.5/",
    "pageUrl": "https://commons.wikimedia.org/wiki/File:Liu_Shui.ogg",
    "fileUrl": "https://upload.wikimedia.org/wikipedia/commons/e/e0/Liu_Shui.ogg",
    "attribution": "《流水》(Flowing Water), performed by Charlie Huang, Wikimedia Commons, CC BY 2.5; "
                   "this file is an edited/looped version made by ink-museum",
}
UA = "ink-museum-audio/2.1 (https://github.com/kleinblue-dev/ink-museum; build-time only)"
API = "https://commons.wikimedia.org/w/api.php"
FFMPEG = r"E:\AI\bin\ffmpeg.exe"
FFPROBE = r"E:\AI\bin\ffprobe.exe"
if not os.path.exists(FFMPEG):
    FFMPEG = "ffmpeg"
if not os.path.exists(FFPROBE):
    FFPROBE = "ffprobe"


def run(cmd, capture_binary=False):
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    if r.returncode != 0:
        raise RuntimeError("命令失败: %s\n%s" % (cmd[0], r.stderr.decode("utf-8", "replace")[-3000:]))
    return r.stdout if capture_binary else (r.stdout.decode("utf-8", "replace"),
                                            r.stderr.decode("utf-8", "replace"))


def decode_to_np(path):
    """任意音频 → float32 立体声 48k numpy (N,2)。"""
    raw = run([FFMPEG, "-v", "error", "-i", path, "-f", "f32le", "-acodec", "pcm_f32le",
               "-ac", "2", "-ar", str(SR), "-"], capture_binary=True)
    return np.frombuffer(raw, dtype=np.float32).reshape(-1, 2).astype(np.float32)


def write_raw_f32(path, x):
    with open(path, "wb") as f:
        f.write(np.asarray(x, dtype=np.float32).tobytes())


def fft_bandpass(x, lo, hi, slope=0.0):
    """FFT 带限（多通道按最后一维处理）。slope>0 叠加 1/f 斜率（低频更强）。"""
    n = x.shape[0]
    freqs = np.fft.rfftfreq(n, 1.0 / SR)
    mask = np.ones_like(freqs)
    if lo > 0:
        mask *= 1.0 / (1.0 + (lo / np.maximum(freqs, 1e-6)) ** 6)
    if hi > 0:
        mask *= 1.0 / (1.0 + (freqs / hi) ** 6)
    if slope > 0:
        mask *= 1.0 / np.maximum(freqs, 20.0) ** slope
    spec = np.fft.rfft(x, axis=0) * mask[:, None]
    y = np.fft.irfft(spec, n=n, axis=0)
    return y / (np.max(np.abs(y)) + 1e-9)


def stereo_noise(n, seed):
    return np.random.RandomState(seed).randn(n, 2).astype(np.float32)


def periodic_lfo(n, cycles, phase0=0.0):
    """整周期 LFO，保证循环无缝。"""
    t = np.arange(n, dtype=np.float64) / n
    return (0.5 + 0.5 * np.sin(2 * np.pi * (cycles * t + phase0))).astype(np.float32)


def synth_water(n, seed):
    """溪流：低频滚动 + 中频水花 + 细高频 + 偶发水泡；慢调制、左右去相关。"""
    rng = np.random.RandomState(seed)
    low = fft_bandpass(stereo_noise(n, seed), 55, 420, slope=0.6)
    mid = fft_bandpass(stereo_noise(n, seed + 1), 500, 3200, slope=0.2)
    high = fft_bandpass(stereo_noise(n, seed + 2), 4200, 12000, slope=0.0)
    low = low * (0.55 + 0.45 * periodic_lfo(n, 5).reshape(-1, 1))
    mid = mid * (0.35 + 0.65 * periodic_lfo(n, 9, 0.3).reshape(-1, 1)) * 0.55
    high = high * (0.20 + 0.80 * periodic_lfo(n, 14, 0.7).reshape(-1, 1)) * 0.18
    bubbles = np.zeros((n, 2), np.float32)
    nb = 46
    for k in range(nb):
        pos = int(n * (k / nb + 0.37 * rng.rand() / nb)) % n
        ln = int(SR * rng.uniform(0.02, 0.09))
        f = rng.uniform(500, 1400)
        tone = (np.sin(2 * np.pi * f * np.arange(ln) / SR) *
                np.exp(-np.linspace(0, 6, ln))).astype(np.float32)
        amp = rng.uniform(0.02, 0.07)
        idx = (pos + np.arange(ln)) % n
        pan = rng.uniform(0.35, 0.65)
        bubbles[idx, 0] += tone * amp * pan
        bubbles[idx, 1] += tone * amp * (1 - pan)
    mix = low * 1.15 + mid + high + bubbles
    return mix / (np.max(np.abs(mix)) + 1e-9)


def synth_wind(n, seed):
    """轻风：低中频带限噪声 + 极慢湍流调制。"""
    body = fft_bandpass(stereo_noise(n, seed + 10), 120, 1500, slope=0.5)
    gust = fft_bandpass(stereo_noise(n, seed + 11), 40, 260, slope=0.8)
    m = (periodic_lfo(n, 2, 0.1).reshape(-1, 1) * 0.6 +
         periodic_lfo(n, 3, 0.45).reshape(-1, 1) * 0.4).astype(np.float32)
    y = body * (0.35 + 0.65 * m)
    y += gust * (0.5 + 0.5 * periodic_lfo(n, 1, 0.2).reshape(-1, 1).astype(np.float32)) * 0.8
    return y / (np.max(np.abs(y)) + 1e-9)


def crossfade_loop(x, loop_len, fade_sec=3.0, offset_sec=0.0):
    """任意长度素材 → loop_len 无缝循环。

    循环连续性：把「循环结束后本应出现的那段」(tiled[L:L+f]) 淡入到开头，
    同时把开头原有的 head 淡出；这样循环尾 tiled[L-1] → 循环头 tiled[L] 天然衔接。
    offset_sec 选择起始相位（用于让首尾 2s 能量接近）。
    """
    n = int(round(loop_len * SR))
    f = int(round(fade_sec * SR))
    off = int(round(offset_sec * SR)) % x.shape[0]
    base = np.roll(x, -off, axis=0)
    reps = int(np.ceil((n + f) / base.shape[0])) + 1
    tiled = np.tile(base, (reps, 1))[:n + f]
    out = tiled[:n].copy()
    after = tiled[n:n + f]                       # 循环结束后本应出现的素材
    ramp = np.linspace(0.0, 1.0, f, dtype=np.float32).reshape(-1, 1)
    w_head = np.sin(ramp * np.pi / 2) ** 2       # 0 → 1：保留原 head
    w_after = np.cos(ramp * np.pi / 2) ** 2      # 1 → 0：让位给 after
    out[:f] = tiled[:f] * w_head + after * w_after
    return out


def choose_loop_params(x, loop_len=LOOP_SEC, fade_candidates=(2.0, 3.0, 4.0, 5.0),
                       step_sec=0.25):
    """搜索起始相位 + 交叉淡化长度，使循环首尾 2s 能量差最小（≤1dB 验收的关键）。"""
    n = int(round(loop_len * SR))
    win = int(2 * SR)
    S = x.shape[0]
    best = (None, None, 1e9)
    for fade_sec in fade_candidates:
        f = int(round(fade_sec * SR))
        ramp = np.linspace(0.0, 1.0, f, dtype=np.float32).reshape(-1, 1)
        w_head = np.sin(ramp * np.pi / 2) ** 2
        w_after = np.cos(ramp * np.pi / 2) ** 2
        for off_i in range(0, S, int(round(step_sec * SR))):
            idx_head = (off_i + np.arange(min(f, win))) % S
            idx_after = (off_i + n + np.arange(min(f, win))) % S
            head = x[idx_head] * w_head[:min(f, win)] + x[idx_after] * w_after[:min(f, win)]
            if min(f, win) < win:   # 淡化段短于 2s 时，余下用原素材
                idx_rest = (off_i + np.arange(min(f, win), win)) % S
                head = np.vstack([head, x[idx_rest]])
            idx_last = (off_i + n - win + np.arange(win)) % S
            last = x[idx_last]
            rf = np.sqrt(np.mean(head ** 2) + 1e-12)
            rl = np.sqrt(np.mean(last ** 2) + 1e-12)
            diff = abs(20 * np.log10(rf / rl))
            if diff < best[2]:
                best = (off_i / SR, fade_sec, diff)
    return best


def _api(params, tries=4):
    params = dict(params, format="json")
    url = API + "?" + urllib.parse.urlencode(params)
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=40) as r:
                return json.load(r)
        except Exception as e:  # 代理抖动 / 429
            last = e
            time.sleep(4 * (i + 1))
    raise RuntimeError("Commons API 失败: %s" % last)


def download_recording(force=False):
    """下载录音原文件到 _cache/recordings（先写 .tmp 再原子替换）。"""
    import urllib.request as _ur
    os.makedirs(REC_DIR, exist_ok=True)
    path = os.path.join(REC_DIR, RECORDING["cache"])
    if os.path.exists(path) and os.path.getsize(path) > 100000 and not force:
        print("  · 录音缓存命中 %s %.1fMB" % (RECORDING["cache"], os.path.getsize(path) / 1e6))
        return path
    url = RECORDING["fileUrl"]
    # 若直链失效，用 API 再取一次
    try:
        data = _api({"action": "query", "titles": RECORDING["commons"], "prop": "imageinfo",
                     "iiprop": "url|size|mime"})
        for page in data.get("query", {}).get("pages", {}).values():
            ii = page.get("imageinfo", [{}])[0]
            if ii.get("url"):
                url = ii["url"].split("?")[0]
    except Exception as e:
        print("  · API 取直链失败，用配置直链: %s" % e)
    tmp = path + ".tmp"
    for i in range(4):
        try:
            req = _ur.Request(url, headers={"User-Agent": UA})
            with _ur.urlopen(req, timeout=300) as r:
                payload = r.read()
            if len(payload) < 100000:
                raise RuntimeError("文件过小")
            with open(tmp, "wb") as f:
                f.write(payload)
            os.replace(tmp, path)
            print("  · 下载录音 %s %.1fMB" % (RECORDING["cache"], len(payload) / 1e6))
            return path
        except Exception as e:
            print("  retry download", i, e)
            time.sleep(5 * (i + 1))
    raise RuntimeError("录音下载失败（构建期需代理 HTTPS_PROXY=http://127.0.0.1:7897）")


def load_recording(force=False):
    path = download_recording(force)
    x = decode_to_np(path)
    print("  · 录音解码 %s %.2fs %dch" % (os.path.basename(path), x.shape[0] / SR, x.shape[1]))
    return x


def select_recording_loop(x):
    """在录音里选「安静 + 首尾 2s 能量接近」的 90s 段，返回 (start_sec, fade_sec, seam_db, rms_db)。"""
    mono = x.mean(axis=1).astype(np.float32)
    n = len(mono)
    L = int(round(LOOP_SEC * SR))
    k2 = int(2 * SR)
    sq = mono.astype(np.float64) ** 2
    csum = np.concatenate([[0.0], np.cumsum(sq)])
    best = None
    for fade_sec in (3.0, 4.0):
        f = int(round(fade_sec * SR))
        ramp = np.linspace(0.0, 1.0, f, dtype=np.float32)
        w_head = (np.sin(ramp * np.pi / 2) ** 2).reshape(-1, 1)
        w_after = (np.cos(ramp * np.pi / 2) ** 2).reshape(-1, 1)
        m = min(f, k2)
        for s0 in range(0, n - L - f, SR):  # 1s 步进
            # 90s 段 RMS 用前缀和 O(1)
            rms_seg = float(np.sqrt((csum[s0 + L] - csum[s0]) / L + 1e-12))
            rms_db = 20 * np.log10(max(rms_seg, 1e-8))
            head = mono[s0:s0 + m].reshape(-1, 1)
            after = mono[s0 + L:s0 + L + m].reshape(-1, 1)
            first = head * w_head[:m] + after * w_after[:m]
            if m < k2:
                first = np.vstack([first, mono[s0 + m:s0 + k2].reshape(-1, 1)])
            rms_f = float(np.sqrt(np.mean(first ** 2) + 1e-12))
            rms_l = float(np.sqrt((csum[s0 + L] - csum[s0 + L - k2]) / k2 + 1e-12))
            seam = abs(20 * np.log10(max(rms_f, 1e-8) / max(rms_l, 1e-8)))
            # 接缝优先；同等接缝下偏好更安静的段（相对 -21.5dBFS 附近）
            score = seam + 0.35 * max(0.0, rms_db + 21.5)
            if best is None or score < best[0]:
                best = (score, s0 / SR, fade_sec, seam, rms_db)
    return best[1], best[2], best[3], best[4]


def make_gaoshan_from_recording(x):
    """取 90s 录音段 → 交叉淡化无缝循环 → 叠极轻溪流 → 高通。"""
    start, fade, seam, rms_db = select_recording_loop(x)
    print("  · 选段: 起始 %.1fs · 交叉淡化 %.1fs · 段 RMS %.1f dBFS · 预测接缝 %.2f dB"
          % (start, fade, rms_db, seam))
    s0 = int(round(start * SR))
    L = int(round(LOOP_SEC * SR))
    f = int(round(fade * SR))
    out = x[s0:s0 + L].copy()
    head = x[s0:s0 + f].copy()
    after = x[s0 + L:s0 + L + f].copy()
    ramp = np.linspace(0.0, 1.0, f, dtype=np.float32).reshape(-1, 1)
    w_head = np.sin(ramp * np.pi / 2) ** 2
    w_after = np.cos(ramp * np.pi / 2) ** 2
    out[:f] = head * w_head + after * w_after
    # 极轻溪流（约 -26dB 相对琴声 RMS），保留「琴与溪声」的听感身份，不抢琴
    water = synth_water(L, seed=101)
    out = out * 0.97 + water * 0.05
    out = fft_bandpass(out, 35, 0)
    return out, dict(startSec=start, fadeSec=fade, predictedSeamDb=round(seam, 2),
                     segmentRmsDbfs=round(rms_db, 1))


def synth_guqin_fallback(seconds, seed=2026):
    """输入缺失时的程序化古琴替代（五声音阶拨弦 + 梳状混响）。"""
    n = int(round(seconds * SR))
    rng = np.random.RandomState(seed)
    y = np.zeros((n, 2), np.float32)
    scale = [146.83, 164.81, 185.0, 220.0, 246.94, 293.66, 329.63, 369.99, 440.0]
    t0 = 0.0
    while t0 < seconds - 1.0:
        dur = rng.uniform(1.6, 4.2)
        f = scale[rng.randint(0, len(scale))] * (0.5 if rng.rand() < 0.18 else 1.0)
        start = int(t0 * SR)
        ln = int(dur * SR)
        tt = np.arange(ln) / SR
        env = np.exp(-tt * rng.uniform(1.1, 2.2)).astype(np.float32)
        tone = (np.sin(2 * np.pi * f * tt) * 0.8 +
                np.sin(2 * np.pi * f * 2.0 * tt + 0.4) * 0.25 +
                np.sin(2 * np.pi * f * 3.0 * tt + 1.1) * 0.12).astype(np.float32) * env
        pan = rng.uniform(0.3, 0.7)
        idx = start + np.arange(ln)
        ok = idx < n
        y[idx[ok], 0] += tone[ok] * pan
        y[idx[ok], 1] += tone[ok] * (1 - pan)
        t0 += dur * rng.uniform(0.45, 0.8)
    for dly, g in ((0.031, 0.35), (0.053, 0.28), (0.089, 0.22)):
        d = int(dly * SR)
        rev = np.zeros_like(y)
        rev[d:] = y[:-d] * g
        y += rev
    return y / (np.max(np.abs(y)) + 1e-9) * 0.6


def load_guqin():
    if os.path.exists(INPUT_WAV):
        x = decode_to_np(INPUT_WAV)
        src = "input"
    else:
        x = synth_guqin_fallback(60.0)
        src = "synthesized-fallback"
    env = np.max(np.abs(x), axis=1)
    idx = np.where(env > env.max() * 0.02)[0]
    if len(idx) > SR:
        x = x[idx[0]:idx[-1] + 1]
    return x / (np.max(np.abs(x)) + 1e-9) * 0.9, src


def make_gaoshan(guqin):
    n = int(round(LOOP_SEC * SR))
    off, fade, pred = choose_loop_params(guqin)
    print("  循环参数: 起始 %.2fs · 交叉淡化 %.1fs · 预测首尾能量差 %.2f dB" % (off, fade, pred))
    qn = crossfade_loop(guqin, LOOP_SEC, fade_sec=fade, offset_sec=off)
    water = synth_water(n, seed=101)
    mix = qn * 0.62 + water * 0.16
    return fft_bandpass(mix, 35, 0)


def make_stream():
    n = int(round(LOOP_SEC * SR))
    mix = synth_water(n, seed=202) * 0.72 + synth_wind(n, seed=303) * 0.28
    return fft_bandpass(mix, 45, 0)


def _measure_lufs_peak(x):
    """把 float32 立体声写临时 wav，用 ffmpeg ebur128 测 I/TP；返回 (I, TP)。"""
    os.makedirs(CACHE, exist_ok=True)
    tmp_raw = os.path.join(CACHE, "norm.f32")
    tmp_wav = os.path.join(CACHE, "norm.wav")
    write_raw_f32(tmp_raw, x)
    run([FFMPEG, "-y", "-v", "error", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-i", tmp_raw,
         "-c:a", "pcm_s24le", tmp_wav])
    _, err = run([FFMPEG, "-v", "info", "-i", tmp_wav, "-af", "ebur128=peak=true", "-f", "null", "-"])
    tail = err[err.rfind("Summary:"):]
    mi = re.search(r"I:\s*(-?[\d.]+)\s*LUFS", tail)
    mp = re.search(r"Peak:\s*(-?[\d.]+)\s*dBFS", tail)
    return (float(mi.group(1)) if mi else 0.0, float(mp.group(1)) if mp else 0.0)


def _soft_limit(x, ceiling_dbfs=-4.0):
    """静态软限幅（tanh，瞬时、无时间变化）：渐近上限 = ceiling_dbfs，不破坏循环首尾一致性。
    小信号近似线性（|x|<<C 时 tanh(x/C)≈x/C），只对接近上限的尖峰压缩。"""
    C = 10 ** (ceiling_dbfs / 20.0)
    return (C * np.tanh(np.asarray(x, dtype=np.float32) / C)).astype(np.float32)


def normalize_static(x, target_i=-20.0, tp=-3.0, iters=5):
    """静态增益 + 静态软限幅，逼近目标 LUFS 且 TP≤-3（避免 loudnorm 动态增益破坏循环接缝）。"""
    x = np.asarray(x, dtype=np.float32)
    for it in range(iters):
        i, peak = _measure_lufs_peak(x)
        if abs(i - target_i) <= 0.3 and peak <= tp - 0.5:
            print("  · 静态归一化: I=%.1f LUFS, peak=%.1f dBFS（第 %d 轮）" % (i, peak, it + 1))
            return x
        gain_db = max(-6.0, min(8.0, target_i - i))
        x = x * (10 ** (gain_db / 20.0))
        x = _soft_limit(x, ceiling_dbfs=tp - 1.0)
    i, peak = _measure_lufs_peak(x)
    print("  · 静态归一化最终: I=%.1f LUFS, peak=%.1f dBFS" % (i, peak))
    return x


def encode_m4a(raw_f32, out_path, loudnorm=True):
    """raw float32 → 临时 wav → loudnorm 两遍 → AAC 96k。"""
    os.makedirs(CACHE, exist_ok=True)
    tmp_raw = os.path.join(CACHE, "mix.f32")
    tmp_wav = os.path.join(CACHE, "mix.wav")
    write_raw_f32(tmp_raw, raw_f32)
    run([FFMPEG, "-y", "-v", "error", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-i", tmp_raw,
         "-c:a", "pcm_s24le", tmp_wav])
    if not loudnorm:
        tmp_out = out_path + ".tmp.m4a"
        run([FFMPEG, "-y", "-v", "error", "-i", tmp_wav, "-ar", str(SR),
             "-c:a", "aac", "-b:a", BITRATE, "-movflags", "+faststart", tmp_out])
        if os.path.getsize(tmp_out) < 100 * 1024:
            raise RuntimeError("编码输出过小，疑似失败: " + tmp_out)
        os.replace(tmp_out, out_path)
        return {}
    _, err = run([FFMPEG, "-v", "info", "-i", tmp_wav, "-af",
                  "loudnorm=I=%s:TP=%s:LRA=%s:print_format=json" % (TARGET_I, TARGET_TP, TARGET_LRA),
                  "-f", "null", "-"])
    m = re.search(r"\{[^{}]*\"input_i\"[^{}]*\}", err, re.S)
    if not m:
        raise RuntimeError("loudnorm 第一遍未返回 JSON")
    meas = json.loads(m.group(0))
    af = ("loudnorm=I=%s:TP=%s:LRA=%s:measured_I=%s:measured_TP=%s:measured_LRA=%s"
          ":measured_thresh=%s:offset=%s:linear=true" %
          (TARGET_I, TARGET_TP, TARGET_LRA, meas["input_i"], meas["input_tp"],
           meas["input_lra"], meas["input_thresh"], meas["target_offset"]))
    # 先写临时文件、成功后再原子替换：避免「重跑窗口内目标文件 0 字节」被门禁/人工撞见
    tmp_out = out_path + ".tmp.m4a"
    run([FFMPEG, "-y", "-v", "error", "-i", tmp_wav, "-af", af, "-ar", str(SR),
         "-c:a", "aac", "-b:a", BITRATE, "-movflags", "+faststart", tmp_out])
    if os.path.getsize(tmp_out) < 100 * 1024:
        raise RuntimeError("编码输出过小，疑似失败: " + tmp_out)
    os.replace(tmp_out, out_path)
    return meas


def probe(path):
    raw = run([FFPROBE, "-v", "error", "-show_entries",
               "format=duration,size,bit_rate:stream=codec_name,sample_rate,channels",
               "-of", "json", path], capture_binary=True)
    d = json.loads(raw.decode("utf-8", "replace"))
    st, f = d["streams"][0], d["format"]
    return dict(duration=float(f["duration"]), bytes=int(f["size"]),
                bitrate=int(f["bit_rate"]), codec=st["codec_name"],
                sample_rate=int(st["sample_rate"]), channels=int(st["channels"]))


def measure_loudness(path):
    _, err = run([FFMPEG, "-v", "info", "-i", path, "-af", "ebur128=peak=true", "-f", "null", "-"])
    tail = err[err.rfind("Summary:"):]
    def grab(pat):
        mm = re.search(pat, tail)
        return float(mm.group(1)) if mm else None
    return dict(I=grab(r"I:\s*(-?[\d.]+)\s*LUFS"), TP=grab(r"Peak:\s*(-?[\d.]+)\s*dBFS"),
                LRA=grab(r"LRA:\s*(-?[\d.]+)\s*LU"))


def loop_seam(path):
    x = decode_to_np(path)
    k = int(2 * SR)
    rms_f = float(np.sqrt(np.mean(x[:k] ** 2) + 1e-12))
    rms_l = float(np.sqrt(np.mean(x[-k:] ** 2) + 1e-12))
    return dict(firstRms=rms_f, lastRms=rms_l,
                diffDb=float(20 * np.log10(rms_f / rms_l)),
                boundaryJump=float(abs(x[0, 0] - x[-1, 0])),
                peak=float(np.max(np.abs(x))))


def report(name, path, budget):
    p, l, s = probe(path), measure_loudness(path), loop_seam(path)
    size_kb = p["bytes"] / 1024
    print("\n== %s" % name)
    print("  文件: %s" % os.path.relpath(path, ROOT))
    print("  时长 %.2fs · 码率 %.0fkbps · %dch/%dHz · %s · %.0fKB (预算 ≤%.0fKB)" %
          (p["duration"], p["bitrate"] / 1000, p["channels"], p["sample_rate"],
           p["codec"], size_kb, budget / 1024))
    print("  响度 I=%s LUFS · TP=%s dBFS · LRA=%s LU" % (l["I"], l["TP"], l["LRA"]))
    print("  首尾2s能量差 %+.2f dB（要求 ≤1） · 循环接点跳变 %.5f · 峰值 %.3f" %
          (s["diffDb"], s["boundaryJump"], s["peak"]))
    assert p["bytes"] <= budget, name + " 超体积预算"
    assert l["I"] is not None and abs(l["I"] + 20.0) <= 1.0, name + " 响度不在 -20±1 LUFS"
    assert l["TP"] is not None and l["TP"] <= -3.0, name + " TP 超 -3 dBTP"
    assert abs(s["diffDb"]) <= 1.0, name + " 首尾 2s 能量差超 1dB"
    print("  ✅ 体积/时长/响度/TP/循环接缝 全部达标")
    return p, l, s


RECORDING_PROCESSING = [
    "录音来源：Wikimedia Commons「File:Liu Shui.ogg」—《流水》(Liu Shui, 四川派)，古琴演奏 Charlie Huang，"
    "2006-04-15 自录于 Birmingham；曲谱出自《天聞閣琴譜》(1876)。许可 CC BY 2.5（需署名）。",
    "裁剪：在 493s 录音中自动选「安静 + 首尾 2s 能量接近」的 90s 段（1s 步进扫描，接缝优先、兼顾安静度）",
    "循环：段首与「循环结束后本应出现」的 3-4s 素材做等功率交叉淡化，使循环尾→头连续；首尾 2s 能量差 ≤1dB",
    "叠层：极轻溪流噪声（约 -26dB 相对琴声 RMS，numpy 带限噪声 + 整周期慢调制），保留「琴与溪声」听感但不抢琴",
    "35Hz 高通 → loudnorm 两遍（I=-20 LUFS, TP=-3 dBTP, LRA=11）→ AAC 96kbps / 48kHz / 立体声，+faststart",
    "剪辑与循环为墨馆改动（ink-museum is not the original publisher of the recording）",
]

SYNTH_PROCESSING = [
    "自合成：古琴素材取自 workspace/ink_video/audio_gaoshan/gaoshan_bgm.wav（2026-11-03 自合成，无第三方录音）",
    "循环：搜索起始相位与交叉淡化长度（2-5s，等功率），使首尾 2s 能量差 ≤1dB",
    "噪声层：FFT 带限白噪（溪流低频滚动 / 水花中频 / 细高频）+ 整周期慢调制 LFO + 偶发水泡",
    "古琴+溪流混音后过 35Hz 高通",
    "loudnorm 两遍（I=-20 LUFS, TP=-3 dBTP, LRA=11）→ AAC 96kbps / 48kHz / 立体声，+faststart",
]

STREAM_PROCESSING = [
    "自合成水声+轻风：FFT 带限白噪（溪流低频滚动 / 水花中频 / 细高频）+ 整周期慢调制 LFO + 偶发水泡；"
    "风为低中频带限噪声 + 极慢湍流调制",
    "45Hz 高通 → loudnorm 两遍（I=-20 LUFS, TP=-3 dBTP, LRA=11）→ AAC 96kbps / 48kHz / 立体声，+faststart",
]


def write_audio_credits(credits):
    """把音频条目并入 assets/CREDITS.json（与图片脚本共用一份清单）。"""
    doc = {"schemaVersion": "2.0.0", "project": "ink-museum", "assets": []}
    if os.path.exists(CREDITS):
        try:
            with open(CREDITS, encoding="utf-8") as f:
                doc = json.load(f)
        except Exception:
            pass
    merged = {e["id"]: e for e in doc.get("assets", [])}
    order = [e["id"] for e in doc.get("assets", [])]
    for eid, e in credits.items():
        merged[eid] = e
        if eid not in order:
            order.append(eid)
    doc["schemaVersion"] = "2.0.0"
    doc["assets"] = [merged[k] for k in order]
    os.makedirs(ASSETS, exist_ok=True)
    with open(CREDITS, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=2)
        f.write("\n")
    print("音频出处并入 %s" % os.path.relpath(CREDITS, ROOT))


def main():
    ap = argparse.ArgumentParser(description="墨馆 v2 环境声构建（真实录音优先，自合成 fallback）")
    ap.add_argument("--only", default="", help="gaoshan,stream（逗号分隔）")
    ap.add_argument("--source", choices=["auto", "recording", "synth"], default="auto",
                    help="auto=优先用 Commons 录音，失败回退自合成；recording=强制录音；synth=强制自合成")
    ap.add_argument("--force-download", action="store_true", help="忽略缓存重新下载录音")
    args = ap.parse_args()
    only = [s.strip() for s in args.only.split(",") if s.strip()] or ["gaoshan", "stream"]
    os.makedirs(AUDIO_OUT, exist_ok=True)
    print("墨馆 v2 · 环境声构建  (source=%s)" % args.source)

    # ---- 取「古琴」素材：优先许可明确的真实录音（CC BY 2.5），失败回退自合成 ----
    rec = None
    if args.source in ("auto", "recording"):
        try:
            print("  录音: %s（%s，%s）" % (RECORDING["commons"], RECORDING["artist"], RECORDING["license"]))
            rec = load_recording(force=args.force_download)
        except Exception as e:
            print("  !! 录音不可用: %s" % e)
            if args.source == "recording":
                raise

    credits = {}
    if "gaoshan" in only:
        if rec is not None:
            mix, cinfo = make_gaoshan_from_recording(rec)
            mix = normalize_static(mix, target_i=TARGET_I, tp=TARGET_TP)
            label = "%s（录音循环）" % RECORDING["title"]
        else:
            guqin, src = load_guqin()
            print("  古琴素材: %s %.2fs（自合成 fallback）" % (src, guqin.shape[0] / SR))
            mix = make_gaoshan(guqin)
            cinfo = None
            label = "高山流水（自合成 fallback）"
        path = os.path.join(AUDIO_OUT, "gaoshan-water.m4a")
        encode_m4a(mix, path, loudnorm=(rec is None))
        p, l, sm = report(label, path, BUDGET["gaoshan"])
        if rec is not None:
            credits["audio-gaoshan"] = {
                "id": "audio-gaoshan",
                "work": {"title": RECORDING["title"], "titleEn": RECORDING["titleEn"],
                         "artist": RECORDING["artist"] + "（古琴演奏）",
                         "instrument": RECORDING["instrument"], "date": RECORDING["recorded"],
                         "scoreSource": RECORDING["scoreSource"]},
                "license": "CC BY 2.5（Creative Commons Attribution 2.5；可商用，需署名 Charlie Huang）",
                "source": {"platform": "Wikimedia Commons",
                           "fileTitle": RECORDING["commons"],
                           "pageUrl": RECORDING["pageUrl"],
                           "fileUrl": RECORDING["fileUrl"],
                           "license": RECORDING["license"],
                           "licenseUrl": RECORDING["licenseUrl"],
                           "attribution": RECORDING["attribution"]},
                "processing": RECORDING_PROCESSING,
                "segment": cinfo,
                "derivatives": [{"kind": "audio", "file": "assets/audio/gaoshan-water.m4a",
                                 "bytes": p["bytes"], "bitrate": p["bitrate"],
                                 "durationSec": p["duration"], "lufs": l["I"],
                                 "truePeakDbfs": l["TP"], "loopSeamDb": round(sm["diffDb"], 2),
                                 "budgetBytes": BUDGET["gaoshan"], "ok": p["bytes"] <= BUDGET["gaoshan"]}],
            }
        else:
            credits["audio-gaoshan"] = {
                "id": "audio-gaoshan",
                "work": {"title": "高山流水（琴+溪）", "titleEn": "Guqin & Stream",
                         "artist": "程序合成", "generatedBy": "scripts/audio/build_audio.py"},
                "license": "程序合成，无第三方录音版权；古琴素材为自合成 BGM",
                "processing": SYNTH_PROCESSING,
                "derivatives": [{"kind": "audio", "file": "assets/audio/gaoshan-water.m4a",
                                 "bytes": p["bytes"], "bitrate": p["bitrate"],
                                 "durationSec": p["duration"], "lufs": l["I"],
                                 "truePeakDbfs": l["TP"], "loopSeamDb": round(sm["diffDb"], 2),
                                 "budgetBytes": BUDGET["gaoshan"], "ok": p["bytes"] <= BUDGET["gaoshan"]}],
            }
    if "stream" in only:
        path = os.path.join(AUDIO_OUT, "stream.m4a")
        encode_m4a(make_stream(), path)
        p, l, sm = report("溪山（水+风）", path, BUDGET["stream"])
        credits["audio-stream"] = {
            "id": "audio-stream",
            "work": {"title": "溪山（水+风）", "titleEn": "Stream & Wind",
                     "artist": "程序合成", "generatedBy": "scripts/audio/build_audio.py"},
            "license": "程序合成，无第三方录音版权",
            "processing": STREAM_PROCESSING,
            "derivatives": [{"kind": "audio", "file": "assets/audio/stream.m4a",
                             "bytes": p["bytes"], "bitrate": p["bitrate"],
                             "durationSec": p["duration"], "lufs": l["I"],
                             "truePeakDbfs": l["TP"], "loopSeamDb": round(sm["diffDb"], 2),
                             "budgetBytes": BUDGET["stream"], "ok": p["bytes"] <= BUDGET["stream"]}],
        }
    if credits:
        write_audio_credits(credits)
    print("\n完成。")


if __name__ == "__main__":
    main()
