import io
p = r"C:\Users\samcz\Documents\deepseek-harness\default-workspace\ink-museum\scripts\audio\build_audio.py"
s = io.open(p, encoding="utf-8").read()
def rep(old, new):
    global s
    assert old in s, "NOT FOUND: " + old[:100]
    s = s.replace(old, new, 1)

start = s.index("def main():")
end = s.index('if __name__ == "__main__":')
new_main = '''def main():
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
            label = "%s（录音循环）" % RECORDING["title"]
        else:
            guqin, src = load_guqin()
            print("  古琴素材: %s %.2fs（自合成 fallback）" % (src, guqin.shape[0] / SR))
            mix = make_gaoshan(guqin)
            cinfo = None
            label = "高山流水（自合成 fallback）"
        path = os.path.join(AUDIO_OUT, "gaoshan-water.m4a")
        encode_m4a(mix, path)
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
    print("\\n完成。")


'''
s = s[:start] + new_main + s[end:]
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("main patched OK")
