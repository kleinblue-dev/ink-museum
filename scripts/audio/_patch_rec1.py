# -*- coding: utf-8 -*-
"""task-18 补丁：build_audio.py 支持许可明确的真实古琴录音（《流水》CC BY 2.5），保留自合成 fallback。"""
import io
p = r"C:\Users\samcz\Documents\deepseek-harness\default-workspace\ink-museum\scripts\audio\build_audio.py"
s = io.open(p, encoding="utf-8").read()

def rep(old, new):
    global s
    assert old in s, "NOT FOUND: " + old[:100]
    s = s.replace(old, new, 1)

# 1) 输入配置：录音（首选）+ 原自合成（fallback）
rep('''INPUT_WAV = os.path.normpath(os.path.join(ROOT, "..", "ink_video", "audio_gaoshan", "gaoshan_bgm.wav"))''',
'''INPUT_WAV = os.path.normpath(os.path.join(ROOT, "..", "ink_video", "audio_gaoshan", "gaoshan_bgm.wav"))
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
API = "https://commons.wikimedia.org/w/api.php"''')

# 2) 录音下载 + 选段 + 循环构建（插在 synth_guqin_fallback 之前）
rep('''def synth_guqin_fallback(seconds, seed=2026):''',
'''def _api(params, tries=4):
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


def synth_guqin_fallback(seconds, seed=2026):''')

# 3) 处理说明拆分：录音版 / 自合成版 / 水声版
rep('''AUDIO_PROCESSING = [
    "自合成：古琴素材取自 workspace/ink_video/audio_gaoshan/gaoshan_bgm.wav（2026-11-03 自合成，无第三方录音）",
    "循环：搜索起始相位与交叉淡化长度（2-5s，等功率），使首尾 2s 能量差 ≤1dB",
    "噪声层：FFT 带限白噪（溪流低频滚动 / 水花中频 / 细高频）+ 整周期慢调制 LFO + 偶发水泡；风为低中频带限噪声 + 极慢湍流调制",
    "古琴+溪流混音后过 35Hz 高通；水声层过 45Hz 高通",
    "loudnorm 两遍（I=-20 LUFS, TP=-3 dBTP, LRA=11）→ AAC 96kbps / 48kHz / 立体声，+faststart",
]''',
'''RECORDING_PROCESSING = [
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
]''')

io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("patch A done")
