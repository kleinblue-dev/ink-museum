import io
p = r"C:\Users\samcz\Documents\deepseek-harness\default-workspace\ink-museum\scripts\audio\build_audio.py"
s = io.open(p, encoding="utf-8").read()
def rep(old, new):
    global s
    assert old in s, "NOT FOUND: " + old[:90]
    s = s.replace(old, new, 1)

rep('''AUDIO_OUT = os.path.join(ROOT, "assets", "audio")
CACHE = os.path.join(HERE, "_cache")''',
'''AUDIO_OUT = os.path.join(ROOT, "assets", "audio")
ASSETS = os.path.join(ROOT, "assets")
CREDITS = os.path.join(ASSETS, "CREDITS.json")
CACHE = os.path.join(HERE, "_cache")''')

rep('''def main():''',
'''AUDIO_PROCESSING = [
    "自合成：古琴素材取自 workspace/ink_video/audio_gaoshan/gaoshan_bgm.wav（2026-11-03 自合成，无第三方录音）",
    "循环：搜索起始相位与交叉淡化长度（2-5s，等功率），使首尾 2s 能量差 ≤1dB",
    "噪声层：FFT 带限白噪（溪流低频滚动 / 水花中频 / 细高频）+ 整周期慢调制 LFO + 偶发水泡；风为低中频带限噪声 + 极慢湍流调制",
    "古琴+溪流混音后过 35Hz 高通；水声层过 45Hz 高通",
    "loudnorm 两遍（I=-20 LUFS, TP=-3 dBTP, LRA=11）→ AAC 96kbps / 48kHz / 立体声，+faststart",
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
        f.write("\\n")
    print("音频出处并入 %s" % os.path.relpath(CREDITS, ROOT))


def main():''')

rep('''    if "gaoshan" in only:
        path = os.path.join(AUDIO_OUT, "gaoshan-water.m4a")
        encode_m4a(make_gaoshan(guqin), path)
        report("高山流水（琴+溪）", path, BUDGET["gaoshan"])
    if "stream" in only:
        path = os.path.join(AUDIO_OUT, "stream.m4a")
        encode_m4a(make_stream(), path)
        report("溪山（水+风）", path, BUDGET["stream"])
    print("\\n完成。")''',
'''    credits = {}
    if "gaoshan" in only:
        path = os.path.join(AUDIO_OUT, "gaoshan-water.m4a")
        encode_m4a(make_gaoshan(guqin), path)
        p, l, sm = report("高山流水（琴+溪）", path, BUDGET["gaoshan"])
        credits["audio-gaoshan"] = {
            "id": "audio-gaoshan",
            "work": {"title": "高山流水（琴+溪）", "titleEn": "Guqin & Stream",
                     "artist": "程序合成", "generatedBy": "scripts/audio/build_audio.py"},
            "license": "程序合成，无第三方录音版权；古琴素材为自合成 BGM",
            "processing": AUDIO_PROCESSING,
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
            "processing": AUDIO_PROCESSING,
            "derivatives": [{"kind": "audio", "file": "assets/audio/stream.m4a",
                             "bytes": p["bytes"], "bitrate": p["bitrate"],
                             "durationSec": p["duration"], "lufs": l["I"],
                             "truePeakDbfs": l["TP"], "loopSeamDb": round(sm["diffDb"], 2),
                             "budgetBytes": BUDGET["stream"], "ok": p["bytes"] <= BUDGET["stream"]}],
        }
    if credits:
        write_audio_credits(credits)
    print("\\n完成。")''')

io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("audio credits patch done")
