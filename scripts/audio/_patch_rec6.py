import io
p = r"C:\Users\samcz\Documents\deepseek-harness\default-workspace\ink-museum\scripts\audio\build_audio.py"
s = io.open(p, encoding="utf-8").read()
def rep(old, new):
    global s
    assert old in s, "NOT FOUND: " + old[:90]
    s = s.replace(old, new, 1)

rep('''def _soft_limit(x, ceiling_dbfs=-3.5, knee=0.25):
    """静态软限幅：只压接近满刻度的尖峰（无时间变化，不破坏循环首尾一致性）。"""
    thr = 10 ** (ceiling_dbfs / 20.0)
    a = np.abs(x)
    over = a > thr
    if not np.any(over):
        return x
    span = 1.0 - thr
    y = x.copy()
    y[over] = np.sign(x[over]) * (thr + span * np.tanh((a[over] - thr) / (span * knee)) * knee)
    return y''',
'''def _soft_limit(x, ceiling_dbfs=-4.0):
    """静态软限幅（tanh，瞬时、无时间变化）：渐近上限 = ceiling_dbfs，不破坏循环首尾一致性。
    小信号近似线性（|x|<<C 时 tanh(x/C)≈x/C），只对接近上限的尖峰压缩。"""
    C = 10 ** (ceiling_dbfs / 20.0)
    return (C * np.tanh(np.asarray(x, dtype=np.float32) / C)).astype(np.float32)''')

rep('        if abs(i - target_i) <= 0.3 and peak <= tp + 0.2:',
    '        if abs(i - target_i) <= 0.3 and peak <= tp - 0.5:')
rep('        x = _soft_limit(x, ceiling_dbfs=tp - 1.8)',
    '        x = _soft_limit(x, ceiling_dbfs=tp - 1.0)')

io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("tanh limiter patch done")
