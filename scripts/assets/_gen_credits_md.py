# -*- coding: utf-8 -*-
"""生成项目根 CREDITS.md（人读版出处，v2）。数据源：_cache/commons-meta.json + assets/CREDITS.json + 实际文件。"""
import json, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(os.path.dirname(HERE))  # ink-museum
meta = {}
mp = os.path.join(HERE, "_cache", "commons-meta.json")
if os.path.exists(mp):
    meta = json.load(open(mp, encoding="utf-8"))
credits = {}
cp = os.path.join(ROOT, "assets", "CREDITS.json")
if os.path.exists(cp):
    for e in json.load(open(cp, encoding="utf-8")).get("assets", []):
        credits[e["id"]] = e

WORKS = [
    dict(id="entry", scene="入馆", title="富春山居图（无用师卷）", en="Dwelling in the Fuchun Mountains",
         artist="黄公望", dynasty="元", year="1347–1351", museum="台北故宫博物院",
         commons="富春山居圖(無用師卷).jpg",
         note="卷首远岫与江面（tall）取同卷开卷段；wide 取卷中主峰与洲渚，右移 400px 避开扫描拼缝。"),
    dict(id="spring", scene="早春", title="早春图", en="Early Spring",
         artist="郭熙", dynasty="北宋", year="1072（熙宁五年）", museum="台北故宫博物院",
         commons="Guo Xi - Early Spring, upscaled.jpg",
         note="wide 取中部山体与飞瀑横带；tall 为整幅竖轴（略去上下题印边缘）。裁掉四周藏印与乾隆题诗区域。"),
    dict(id="water", scene="静水", title="水图 · 秋水迥波", en="Water Album: The Waving Surface of the Autumn Flood",
         artist="马远", dynasty="南宋", year="12–13 世纪", museum="北京故宫博物院（册页）",
         commons="Ma Yuan - Water Album - The Waving Surface of the Autumn Flood.jpg",
         note="裁去左侧题名与藏印；册页照片的 3 处竖向拼缝/折缝用邻近纹理羽化克隆修补。"),
    dict(id="bamboo", scene="疏竹", title="墨竹图", en="Ink Bamboo",
         artist="文同", dynasty="北宋", year="11 世纪", museum="台北故宫博物院",
         commons="Wen Tong Babmbuk.jpg",
         note="裁去上部王直/王鏊题跋；wide 取竹枝横段（右上留白压字），tall 竖裁竹枝主体。"),
    dict(id="pavilion", scene="空亭", title="容膝斋图", en="Rongxi Studio",
         artist="倪瓒", dynasty="元", year="1372（洪武五年）", museum="台北故宫博物院",
         commons="Ni Zan. The Rongxi Studio.1372. 74,7x35,3. National Palace Museum, Taipei.jpg",
         note="裁去上部倪瓒自题与四周藏印；wide 取疏林、空亭、水面（右侧留白），tall 保持竖轴空亭。"),
    dict(id="coldforest", scene="寒林", title="寒林平野图", en="Cold Forest on Level Plain",
         artist="李成（传）", dynasty="北宋", year="11 世纪", museum="台北故宫博物院",
         commons="寒林平野图轴.传宋.李成绘.绢本水墨.台北故宫博物院藏.jpg",
         note="v2.0 新展厅（情绪「沉郁」）。源图 3840×7541 绢本；裁掉右上题名诗堂与四周藏印；"
              "wide 取寒林枝干+平野远山，tall 竖裁寒林主体（下移裁切避开顶部诗堂残字）。"
              "因绢丝针叶熵极高，wide/tall 出图前加强末道柔化以压进预算（194/164KB）。"),
    dict(id="clearpeak", scene="晴岚", title="千里江山图（局部）", en="A Thousand Li of Rivers and Mountains",
         artist="王希孟", dynasty="北宋", year="1113（政和三年）", museum="北京故宫博物院",
         commons="Wang Ximeng. A Thousand Li of Rivers and Mountains. (Complete, 51,3x1191,5 cm). 1113. Palace museum, Beijing.jpg",
         note="v2.0 新展厅（情绪「明快」）。完整长卷 39974×1600；wide 取主峰与开阔江天段（x≈10100-12944），"
              "tall 竖裁主峰/村落/水面（x≈11400-12400）；裁掉卷首卷尾题跋藏印。"
              "调色用 Lab 青绿保色模式（L 走暖纸双色调、a/b 保留矿物色并去纸地底色，sat=0.70）。"),
]

def kb(path):
    return os.path.getsize(path) / 1024

def fmt_kb(path):
    return f"{kb(path):.1f} KB"

lines = []
A = lines.append
A("# 出处与授权 · CREDITS")
A("")
A("「墨馆」的场景背景取自 **Wikimedia Commons 公有领域**（PD-old / PD-Art / CC0）的中国宋元水墨名作；")
A("墨块取自《芥子园画传》（清代刻本，公有领域）；环境声为**古琴录音《流水》**（Charlie Huang 演奏，CC BY 2.5） + **程序自合成**溪山（水/风，无第三方录音）。")
A("所有背景由 `scripts/assets/fetch_and_compose.py` 自动下载、裁切、调色、压缩；")
A("环境声由 `scripts/audio/build_audio.py` 生成；两条管线均可复现，")
A("产物清单与机器可读出处见 `assets/CREDITS.json`。")
A("")
A("> 本项目不包含任何非公有领域图像素材；运行时零外部请求（只用本站资源）。")
A("")
A("## 一、作品与出处")
A("")
for w in WORKS:
    m = meta.get(w["commons"], {})
    page = m.get("pageUrl") or ("https://commons.wikimedia.org/wiki/File:" + w["commons"].replace(" ", "_"))
    direct = m.get("fileUrl") or "（见 Commons 文件页）"
    lic = m.get("license") or "Public domain"
    A(f"### {w['scene']} · 《{w['title']}》")
    A("")
    A(f"- 作者：{w['artist']}　朝代：{w['dynasty']}　年代：{w['year']}　藏地：{w['museum']}")
    A(f"- Commons 文件页：<{page}>")
    A(f"- 原始文件直链：<{direct}>")
    A(f"- 许可证：**{lic}**（PD-old / PD-Art，公有领域；Commons 元数据声明 Public domain 或 CC0）")
    A(f"- 裁切 / 处理说明：{w['note']}")
    A(f"- 产物：")
    for kind, size in (("wide", "1600×900"), ("tall", "900×1440"), ("thumb", "640×420")):
        p = os.path.join(ROOT, "assets", "bg", f"{w['id']}-{kind}.webp")
        A(f"  - `assets/bg/{w['id']}-{kind}.webp` — {size}，{fmt_kb(p)}")
    A("")

A("## 二、环境声")
A("")
A("### 2.1 高山流水 · 古琴《流水》（真实录音，CC BY 2.5）")
A("")
ga = credits.get("audio-gaoshan", {})
src = ga.get("source", {})
seg = ga.get("segment", {})
A("- 曲目：**《流水》（Liu Shui，四川派）**，古琴独奏（传统曲目，曲谱出自《天聞閣琴譜》1876，公有领域）")
A("- 演奏 / 录音：**Charlie Huang（CharlieHuang）**，2006-04-15 自录于 Shaoyun Xuan, Birmingham, UK")
A(f"- 来源文件页：<{src.get('pageUrl', 'https://commons.wikimedia.org/wiki/File:Liu_Shui.ogg')}>")
A(f"- 原始文件直链：<{src.get('fileUrl', 'https://upload.wikimedia.org/wikipedia/commons/e/e0/Liu_Shui.ogg')}>")
A(f"- 许可证：**{ga.get('license', 'CC BY 2.5')}**　<{src.get('licenseUrl', 'https://creativecommons.org/licenses/by/2.5/')}>")
A(f"- 处理（衍生改动，ink-museum 制作）：在 493s 录音中自动选取安静且首尾能量接近的 90s 段"
  f"（起始 {seg.get('startSec', '—')}s，交叉淡化 {seg.get('fadeSec', '—')}s）；段首与循环末尾等功率交叉淡化；"
  f"叠极轻溪流（约 −26dB）；静态增益 + 软限幅归一化（避免动态 loudnorm 破坏循环首尾能量）；AAC 96kbps/48kHz 立体声。")
A("- **剪辑与循环为墨馆改动（ink-museum edited/looped version）；墨馆不是该录音的原始发布者。**")
A("- 署名建议（可直接引用）：*《流水》(Flowing Water), performed by Charlie Huang, Wikimedia Commons, CC BY 2.5; "
  "edited/looped version by ink-museum.*")
A("")
A("### 2.2 溪山（水 + 轻风，程序合成，无第三方录音）")
A("")
A("自合成：FFT 带限白噪（溪流低频滚动 / 水花中频 / 细高频）+ 整周期慢调制 LFO + 偶发水泡；"
  "风为低中频带限噪声 + 极慢湍流调制。不涉及任何第三方录音版权。")
A("")
A("### 实测（ffprobe + ebur128；文件由 `scripts/audio/build_audio.py` 生成）")
A("")
A("| 文件 | 时长 | 码率 | 大小 | 响度 I | 真峰 TP | 首尾 2s 能量差 |")
A("|---|---|---|---|---|---|---|")
for eid in ("audio-gaoshan", "audio-stream"):
    e = credits.get(eid)
    if not e:
        continue
    d = e["derivatives"][0]
    rel = d["file"]
    A(f"| `{rel}` | {d['durationSec']:.2f}s | {d['bitrate']/1000:.0f}kbps | "
      f"{d['bytes']/1024/1024:.2f}MB | {d['lufs']} LUFS | {d['truePeakDbfs']} dBFS | {d['loopSeamDb']:+.2f} dB |")
A("")
A("管线与重建方式见 `scripts/audio/README.md`；音频条目机器可读版见 `assets/CREDITS.json`（id: audio-gaoshan / audio-stream）。")
A("")

A("## 三、程序生成资产（无第三方权利）")
A("")
A("| 文件 | 尺寸 | 大小 | 说明 |")
A("|---|---|---|---|")
prog = [
    ("assets/bg/scroll-wide.webp", "1600×900", "收卷底：宣纸纹理，供画卷预览叠墨迹"),
    ("assets/bg/scroll-tall.webp", "900×1440", "同上，竖屏版"),
    ("assets/paper-tile.webp", "512×512", "可无缝平铺纸纹"),
    ("assets/icons/icon-192.png", "192×192", "朱砂印章「墨」PWA 图标"),
    ("assets/icons/icon-512.png", "512×512", "同上，大尺寸"),
    ("assets/icons/og-image.webp", "1200×630", "分享图：宣纸底 + 富春山居图横带 + 「墨馆」标题 + 朱砂小印"),
]
for rel, size, desc in prog:
    p = os.path.join(ROOT, rel)
    A(f"| `{rel}` | {size} | {fmt_kb(p)} | {desc} |")
A("")
A("生成方式：FFT 低通噪声云斑 + 纸纤维线 + 轻暗角（宣纸底 / 纸纹）；")
A("纸底 + 朱砂方章（随机磨损）+ 阴文「墨」（系统楷体渲染为位图）+ 轻微旋转（图标）；")
A("分享图 = 宣纸底 + 已收录藏品（富春山居图）横带下缘渐隐 + 自有标题/副题 + 朱砂小印。")
A("全部由 `scripts/assets/fetch_and_compose.py` 逐字节确定地生成，不含第三方图片素材；")
A("图标文字用系统楷体渲染为位图（非再分发字体文件）。")
A("")

A("## 四、最终文件清单")
A("")
A("| 文件 | 尺寸/时长 | 大小 | 对应作品 |")
A("|---|---|---|---|")
rows = []
for w in WORKS:
    for kind, size in (("wide", "1600×900"), ("tall", "900×1440"), ("thumb", "640×420")):
        rel = f"assets/bg/{w['id']}-{kind}.webp"
        p = os.path.join(ROOT, rel)
        rows.append((rel, size, fmt_kb(p), f"{w['artist']}《{w['title']}》"))
for rel, size, desc in prog:
    p = os.path.join(ROOT, rel)
    rows.append((rel, size, fmt_kb(p), "程序生成"))
for eid in ("audio-gaoshan", "audio-stream"):
    e = credits.get(eid)
    if not e:
        continue
    d = e["derivatives"][0]
    rows.append((d["file"], f"{d['durationSec']:.2f}s / AAC", f"{d['bytes']/1024/1024:.2f} MB",
                 e["work"]["title"] + "（自合成）"))
for rel, size, kbv, work in rows:
    A(f"| `{rel}` | {size} | {kbv} | {work} |")
A("")
A("## 五、通用处理动作（图像）")
A("")
A("1. 裁掉色卡 / 边框 / 装裱 / 题跋 / 藏印区域（精确裁切框见 `assets/CREDITS.json` 的 `derivatives[].crop`）。")
A("2. 竖向扫描 / 册页拼缝以邻近纹理羽化克隆修补（水图册页）。")
A("3. 亮度中值去噪（消扫描颗粒，保留墨线边缘）；低通光照场校正（去拼缝亮度台阶与光照不均）。")
A("4. 暖纸白平衡 + 近单色双色调（纸白 `#f2e8d8` / 深墨 `#1c1813`）；")
A("   v2.0 的 clearpeak 用 Lab 青绿保色模式（L 双色调、a/b 保留矿物色并去纸地底色，sat=0.70）。")
A("5. 轻度锐化保墨线清晰；径向暗角 ≤12%；必要时末道柔化以压体积。")
A("6. 二分质量编码 WebP（method=6），保证每张不超过预算。")
A("")
A("**不在图上添加任何文字、水印或边框。** 原画中的藏印、纸色、绢纹等物质痕迹按博物馆展陈逻辑保留或裁除，")
A("并在上表逐条注明。分享图 og-image 的标题文字是本项目自有文案（非作品题字）。")
A("")
A("## 六、可复现")
A("")
A("```powershell")
A("$env:HTTPS_PROXY='http://127.0.0.1:7897'   # 首次下载源图")
A("E:\\AI\\Python311\\python.exe scripts\\assets\\fetch_and_compose.py")
A("E:\\AI\\Python311\\python.exe scripts\\audio\\build_audio.py")
A("```")
A("")
A("构建与换画说明见 `scripts/assets/README.md`；音频管线见 `scripts/audio/README.md`。")
A("")
out = os.path.join(ROOT, "CREDITS.md")
open(out, "w", encoding="utf-8", newline="\n").write("\n".join(lines))
print("wrote", out, len(lines), "lines")
