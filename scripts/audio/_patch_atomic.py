import io
p = r"C:\Users\samcz\Documents\deepseek-harness\default-workspace\ink-museum\scripts\audio\build_audio.py"
s = io.open(p, encoding="utf-8").read()
old = '''    run([FFMPEG, "-y", "-v", "error", "-i", tmp_wav, "-af", af, "-ar", str(SR),
         "-c:a", "aac", "-b:a", BITRATE, "-movflags", "+faststart", out_path])
    return meas'''
new = '''    # 先写临时文件、成功后再原子替换：避免「重跑窗口内目标文件 0 字节」被门禁/人工撞见
    tmp_out = out_path + ".tmp.m4a"
    run([FFMPEG, "-y", "-v", "error", "-i", tmp_wav, "-af", af, "-ar", str(SR),
         "-c:a", "aac", "-b:a", BITRATE, "-movflags", "+faststart", tmp_out])
    if os.path.getsize(tmp_out) < 100 * 1024:
        raise RuntimeError("编码输出过小，疑似失败: " + tmp_out)
    os.replace(tmp_out, out_path)
    return meas'''
assert old in s
s = s.replace(old, new, 1)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("atomic write patch done")
