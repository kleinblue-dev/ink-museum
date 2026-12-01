import io
p = r"C:\Users\samcz\Documents\deepseek-harness\default-workspace\ink-museum\scripts\audio\build_audio.py"
s = io.open(p, encoding="utf-8").read()
def rep(old, new):
    global s
    assert old in s, "NOT FOUND: " + old[:90]
    s = s.replace(old, new, 1)
# 限幅留出 AAC 编码过冲余量（AAC 之后 TP 会比样本峰值高约 0.3-0.8dB）
rep('        x = _soft_limit(x, ceiling_dbfs=tp - 0.5)', '        x = _soft_limit(x, ceiling_dbfs=tp - 1.2)')
# 验收断言按任务要求 TP ≤ -3
rep('    assert l["TP"] is not None and l["TP"] <= -2.5, name + " TP 超 -3 dBTP"',
    '    assert l["TP"] is not None and l["TP"] <= -3.0, name + " TP 超 -3 dBTP"')
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("tp margin patch done")
