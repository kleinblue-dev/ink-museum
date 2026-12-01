import io
p = r"C:\Users\samcz\Documents\deepseek-harness\default-workspace\ink-museum\scripts\audio\build_audio.py"
s = io.open(p, encoding="utf-8").read()
def rep(old, new):
    global s
    assert old in s, "NOT FOUND: " + old[:80]
    s = s.replace(old, new, 1)

# 1) 修正交叉淡化方向（尾→头连续），并支持 loop 起始相位
rep('''def crossfade_loop(x, loop_len, fade_sec=3.0):
    """任意长度素材 → loop_len 无缝循环（等功率交叉淡化）。"""
    n = int(round(loop_len * SR))
    f = int(round(fade_sec * SR))
    reps = int(np.ceil((n + f) / x.shape[0])) + 1
    tiled = np.tile(x, (reps, 1))[:n + f]
    out = tiled[:n].copy()
    tail = tiled[n:n + f]
    ramp = np.linspace(0.0, 1.0, f, dtype=np.float32).reshape(-1, 1)
    a = np.cos(ramp * np.pi / 2) ** 2
    b = np.sin(ramp * np.pi / 2) ** 2
    out[:f] = out[:f] * a + tail * b
    return out''',
'''def crossfade_loop(x, loop_len, fade_sec=3.0, offset_sec=0.0):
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
    return best''')

# 2) make_gaoshan 使用搜索到的参数
rep('''def make_gaoshan(guqin):
    n = int(round(LOOP_SEC * SR))
    qn = crossfade_loop(guqin, LOOP_SEC, fade_sec=3.0)''',
'''def make_gaoshan(guqin):
    n = int(round(LOOP_SEC * SR))
    off, fade, pred = choose_loop_params(guqin)
    print("  循环参数: 起始 %.2fs · 交叉淡化 %.1fs · 预测首尾能量差 %.2f dB" % (off, fade, pred))
    qn = crossfade_loop(guqin, LOOP_SEC, fade_sec=fade, offset_sec=off)''')

io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("audio patched")
