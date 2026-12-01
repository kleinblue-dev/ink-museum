import io
p = r"C:\Users\samcz\Documents\deepseek-harness\default-workspace\ink-museum\scripts\audio\build_audio.py"
s = io.open(p, encoding="utf-8").read()
def rep(old, new):
    global s
    assert old in s, "NOT FOUND: " + old[:100]
    s = s.replace(old, new, 1)

# 1) 新增：静态响度归一化（避免 loudnorm 动态模式破坏循环首尾能量）
rep('''def encode_m4a(raw_f32, out_path):''',
'''def _measure_lufs_peak(x):
    """把 float32 立体声写临时 wav，用 ffmpeg ebur128 测 I/TP；返回 (I, TP)。"""
    os.makedirs(CACHE, exist_ok=True)
    tmp_raw = os.path.join(CACHE, "norm.f32")
    tmp_wav = os.path.join(CACHE, "norm.wav")
    write_raw_f32(tmp_raw, x)
    run([FFMPEG, "-y", "-v", "error", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-i", tmp_raw,
         "-c:a", "pcm_s24le", tmp_wav])
    _, err = run([FFMPEG, "-v", "info", "-i", tmp_wav, "-af", "ebur128=peak=true", "-f", "null", "-"])
    tail = err[err.rfind("Summary:"):]
    mi = re.search(r"I:\\s*(-?[\\d.]+)\\s*LUFS", tail)
    mp = re.search(r"Peak:\\s*(-?[\\d.]+)\\s*dBFS", tail)
    return (float(mi.group(1)) if mi else 0.0, float(mp.group(1)) if mp else 0.0)


def _soft_limit(x, ceiling_dbfs=-3.5, knee=0.25):
    """静态软限幅：只压接近满刻度的尖峰（无时间变化，不破坏循环首尾一致性）。"""
    thr = 10 ** (ceiling_dbfs / 20.0)
    a = np.abs(x)
    over = a > thr
    if not np.any(over):
        return x
    span = 1.0 - thr
    y = x.copy()
    y[over] = np.sign(x[over]) * (thr + span * np.tanh((a[over] - thr) / (span * knee)) * knee)
    return y


def normalize_static(x, target_i=-20.0, tp=-3.0, iters=5):
    """静态增益 + 静态软限幅，逼近目标 LUFS 且 TP≤-3（避免 loudnorm 动态增益破坏循环接缝）。"""
    x = np.asarray(x, dtype=np.float32)
    for it in range(iters):
        i, peak = _measure_lufs_peak(x)
        if abs(i - target_i) <= 0.3 and peak <= tp + 0.2:
            print("  · 静态归一化: I=%.1f LUFS, peak=%.1f dBFS（第 %d 轮）" % (i, peak, it + 1))
            return x
        gain_db = max(-6.0, min(8.0, target_i - i))
        x = x * (10 ** (gain_db / 20.0))
        x = _soft_limit(x, ceiling_dbfs=tp - 0.5)
    i, peak = _measure_lufs_peak(x)
    print("  · 静态归一化最终: I=%.1f LUFS, peak=%.1f dBFS" % (i, peak))
    return x


def encode_m4a(raw_f32, out_path, loudnorm=True):''')

# 2) encode_m4a 支持跳过 loudnorm（静态归一化后直接编码）
rep('''    write_raw_f32(tmp_raw, raw_f32)
    run([FFMPEG, "-y", "-v", "error", "-f", "f32le", "-ac", "2", "-ar", str(SR), "-i", tmp_raw,
         "-c:a", "pcm_s24le", tmp_wav])
    _, err = run([FFMPEG, "-v", "info", "-i", tmp_wav, "-af",''',
'''    write_raw_f32(tmp_raw, raw_f32)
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
    _, err = run([FFMPEG, "-v", "info", "-i", tmp_wav, "-af",''')

# 3) main 录音分支：先静态归一化，再编码（跳过 loudnorm）
rep('''        if rec is not None:
            mix, cinfo = make_gaoshan_from_recording(rec)
            label = "%s（录音循环）" % RECORDING["title"]
        else:''',
'''        if rec is not None:
            mix, cinfo = make_gaoshan_from_recording(rec)
            mix = normalize_static(mix, target_i=TARGET_I, tp=TARGET_TP)
            label = "%s（录音循环）" % RECORDING["title"]
        else:''')
rep('''        path = os.path.join(AUDIO_OUT, "gaoshan-water.m4a")
        encode_m4a(mix, path)
        p, l, sm = report(label, path, BUDGET["gaoshan"])''',
'''        path = os.path.join(AUDIO_OUT, "gaoshan-water.m4a")
        encode_m4a(mix, path, loudnorm=(rec is None))
        p, l, sm = report(label, path, BUDGET["gaoshan"])''')

io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("normalization patch done")
