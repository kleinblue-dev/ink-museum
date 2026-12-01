import io
p = r"C:\Users\samcz\Documents\deepseek-harness\default-workspace\ink-museum\scripts\audio\build_audio.py"
s = io.open(p, encoding="utf-8").read()
old = '        x = _soft_limit(x, ceiling_dbfs=tp - 1.2)'
new = '        x = _soft_limit(x, ceiling_dbfs=tp - 1.8)'
assert old in s
s = s.replace(old, new, 1)
io.open(p, "w", encoding="utf-8", newline="\n").write(s)
print("ceiling -4.8 patch")
