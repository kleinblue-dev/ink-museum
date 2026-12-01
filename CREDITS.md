# 出处与授权 · CREDITS

「墨馆」的场景背景取自 **Wikimedia Commons 公有领域**（PD-old / PD-Art / CC0）的中国宋元水墨名作；
墨块取自《芥子园画传》（清代刻本，公有领域）；环境声为**古琴录音《流水》**（Charlie Huang 演奏，CC BY 2.5） + **程序自合成**溪山（水/风，无第三方录音）。
所有背景由 `scripts/assets/fetch_and_compose.py` 自动下载、裁切、调色、压缩；
环境声由 `scripts/audio/build_audio.py` 生成；两条管线均可复现，
产物清单与机器可读出处见 `assets/CREDITS.json`。

> 本项目不包含任何非公有领域图像素材；运行时零外部请求（只用本站资源）。

## 一、作品与出处

### 入馆 · 《富春山居图（无用师卷）》

- 作者：黄公望　朝代：元　年代：1347–1351　藏地：台北故宫博物院
- Commons 文件页：<https://commons.wikimedia.org/wiki/File:%E5%AF%8C%E6%98%A5%E5%B1%B1%E5%B1%85%E5%9C%96%28%E7%84%A1%E7%94%A8%E5%B8%AB%E5%8D%B7%29.jpg>
- 原始文件直链：<https://upload.wikimedia.org/wikipedia/commons/6/6d/%E5%AF%8C%E6%98%A5%E5%B1%B1%E5%B1%85%E5%9C%96%28%E7%84%A1%E7%94%A8%E5%B8%AB%E5%8D%B7%29.jpg>
- 许可证：**Public domain**（PD-old / PD-Art，公有领域；Commons 元数据声明 Public domain 或 CC0）
- 裁切 / 处理说明：卷首远岫与江面（tall）取同卷开卷段；wide 取卷中主峰与洲渚，右移 400px 避开扫描拼缝。
- 产物：
  - `assets/bg/entry-wide.webp` — 1600×900，192.6 KB
  - `assets/bg/entry-tall.webp` — 900×1440，161.9 KB
  - `assets/bg/entry-thumb.webp` — 640×420，56.6 KB

### 早春 · 《早春图》

- 作者：郭熙　朝代：北宋　年代：1072（熙宁五年）　藏地：台北故宫博物院
- Commons 文件页：<https://commons.wikimedia.org/wiki/File:Guo_Xi_-_Early_Spring%2C_upscaled.jpg>
- 原始文件直链：<https://upload.wikimedia.org/wikipedia/commons/7/72/Guo_Xi_-_Early_Spring%2C_upscaled.jpg>
- 许可证：**Public domain**（PD-old / PD-Art，公有领域；Commons 元数据声明 Public domain 或 CC0）
- 裁切 / 处理说明：wide 取中部山体与飞瀑横带；tall 为整幅竖轴（略去上下题印边缘）。裁掉四周藏印与乾隆题诗区域。
- 产物：
  - `assets/bg/spring-wide.webp` — 1600×900，197.3 KB
  - `assets/bg/spring-tall.webp` — 900×1440，170.7 KB
  - `assets/bg/spring-thumb.webp` — 640×420，56.8 KB

### 静水 · 《水图 · 秋水迥波》

- 作者：马远　朝代：南宋　年代：12–13 世纪　藏地：北京故宫博物院（册页）
- Commons 文件页：<https://commons.wikimedia.org/wiki/File:Ma_Yuan_-_Water_Album_-_The_Waving_Surface_of_the_Autumn_Flood.jpg>
- 原始文件直链：<https://upload.wikimedia.org/wikipedia/commons/2/2b/Ma_Yuan_-_Water_Album_-_The_Waving_Surface_of_the_Autumn_Flood.jpg>
- 许可证：**Public domain**（PD-old / PD-Art，公有领域；Commons 元数据声明 Public domain 或 CC0）
- 裁切 / 处理说明：裁去左侧题名与藏印；册页照片的 3 处竖向拼缝/折缝用邻近纹理羽化克隆修补。
- 产物：
  - `assets/bg/water-wide.webp` — 1600×900，198.8 KB
  - `assets/bg/water-tall.webp` — 900×1440，169.5 KB
  - `assets/bg/water-thumb.webp` — 640×420，56.4 KB

### 疏竹 · 《墨竹图》

- 作者：文同　朝代：北宋　年代：11 世纪　藏地：台北故宫博物院
- Commons 文件页：<https://commons.wikimedia.org/wiki/File:Wen_Tong_Babmbuk.jpg>
- 原始文件直链：<https://upload.wikimedia.org/wikipedia/commons/d/de/Wen_Tong_Babmbuk.jpg>
- 许可证：**Public domain**（PD-old / PD-Art，公有领域；Commons 元数据声明 Public domain 或 CC0）
- 裁切 / 处理说明：裁去上部王直/王鏊题跋；wide 取竹枝横段（右上留白压字），tall 竖裁竹枝主体。
- 产物：
  - `assets/bg/bamboo-wide.webp` — 1600×900，195.1 KB
  - `assets/bg/bamboo-tall.webp` — 900×1440，170.7 KB
  - `assets/bg/bamboo-thumb.webp` — 640×420，56.7 KB

### 空亭 · 《容膝斋图》

- 作者：倪瓒　朝代：元　年代：1372（洪武五年）　藏地：台北故宫博物院
- Commons 文件页：<https://commons.wikimedia.org/wiki/File:Ni_Zan._The_Rongxi_Studio.1372._74%2C7x35%2C3._National_Palace_Museum%2C_Taipei.jpg>
- 原始文件直链：<https://upload.wikimedia.org/wikipedia/commons/0/09/Ni_Zan._The_Rongxi_Studio.1372._74%2C7x35%2C3._National_Palace_Museum%2C_Taipei.jpg>
- 许可证：**Public domain**（PD-old / PD-Art，公有领域；Commons 元数据声明 Public domain 或 CC0）
- 裁切 / 处理说明：裁去上部倪瓒自题与四周藏印；wide 取疏林、空亭、水面（右侧留白），tall 保持竖轴空亭。
- 产物：
  - `assets/bg/pavilion-wide.webp` — 1600×900，189.0 KB
  - `assets/bg/pavilion-tall.webp` — 900×1440，168.1 KB
  - `assets/bg/pavilion-thumb.webp` — 640×420，54.0 KB

### 寒林 · 《寒林平野图》

- 作者：李成（传）　朝代：北宋　年代：11 世纪　藏地：台北故宫博物院
- Commons 文件页：<https://commons.wikimedia.org/wiki/File:%E5%AF%92%E6%9E%97%E5%B9%B3%E9%87%8E%E5%9B%BE%E8%BD%B4.%E4%BC%A0%E5%AE%8B.%E6%9D%8E%E6%88%90%E7%BB%98.%E7%BB%A2%E6%9C%AC%E6%B0%B4%E5%A2%A8.%E5%8F%B0%E5%8C%97%E6%95%85%E5%AE%AB%E5%8D%9A%E7%89%A9%E9%99%A2%E8%97%8F.jpg>
- 原始文件直链：<https://upload.wikimedia.org/wikipedia/commons/7/7a/%E5%AF%92%E6%9E%97%E5%B9%B3%E9%87%8E%E5%9B%BE%E8%BD%B4.%E4%BC%A0%E5%AE%8B.%E6%9D%8E%E6%88%90%E7%BB%98.%E7%BB%A2%E6%9C%AC%E6%B0%B4%E5%A2%A8.%E5%8F%B0%E5%8C%97%E6%95%85%E5%AE%AB%E5%8D%9A%E7%89%A9%E9%99%A2%E8%97%8F.jpg>
- 许可证：**Public domain**（PD-old / PD-Art，公有领域；Commons 元数据声明 Public domain 或 CC0）
- 裁切 / 处理说明：v2.0 新展厅（情绪「沉郁」）。源图 3840×7541 绢本；裁掉右上题名诗堂与四周藏印；wide 取寒林枝干+平野远山，tall 竖裁寒林主体（下移裁切避开顶部诗堂残字）。因绢丝针叶熵极高，wide/tall 出图前加强末道柔化以压进预算（194/164KB）。
- 产物：
  - `assets/bg/coldforest-wide.webp` — 1600×900，194.0 KB
  - `assets/bg/coldforest-tall.webp` — 900×1440，163.8 KB
  - `assets/bg/coldforest-thumb.webp` — 640×420，56.1 KB

### 晴岚 · 《千里江山图（局部）》

- 作者：王希孟　朝代：北宋　年代：1113（政和三年）　藏地：北京故宫博物院
- Commons 文件页：<https://commons.wikimedia.org/wiki/File:Wang_Ximeng._A_Thousand_Li_of_Rivers_and_Mountains._%28Complete%2C_51%2C3x1191%2C5_cm%29._1113._Palace_museum%2C_Beijing.jpg>
- 原始文件直链：<https://upload.wikimedia.org/wikipedia/commons/3/37/Wang_Ximeng._A_Thousand_Li_of_Rivers_and_Mountains._%28Complete%2C_51%2C3x1191%2C5_cm%29._1113._Palace_museum%2C_Beijing.jpg>
- 许可证：**Public domain**（PD-old / PD-Art，公有领域；Commons 元数据声明 Public domain 或 CC0）
- 裁切 / 处理说明：v2.0 新展厅（情绪「明快」）。完整长卷 39974×1600；wide 取主峰与开阔江天段（x≈10100-12944），tall 竖裁主峰/村落/水面（x≈11400-12400）；裁掉卷首卷尾题跋藏印。调色用 Lab 青绿保色模式（L 走暖纸双色调、a/b 保留矿物色并去纸地底色，sat=0.70）。
- 产物：
  - `assets/bg/clearpeak-wide.webp` — 1600×900，198.2 KB
  - `assets/bg/clearpeak-tall.webp` — 900×1440，164.9 KB
  - `assets/bg/clearpeak-thumb.webp` — 640×420，55.6 KB

## 二、环境声

### 2.1 高山流水 · 古琴《流水》（真实录音，CC BY 2.5）

- 曲目：**《流水》（Liu Shui，四川派）**，古琴独奏（传统曲目，曲谱出自《天聞閣琴譜》1876，公有领域）
- 演奏 / 录音：**Charlie Huang（CharlieHuang）**，2006-04-15 自录于 Shaoyun Xuan, Birmingham, UK
- 来源文件页：<https://commons.wikimedia.org/wiki/File:Liu_Shui.ogg>
- 原始文件直链：<https://upload.wikimedia.org/wikipedia/commons/e/e0/Liu_Shui.ogg>
- 许可证：**CC BY 2.5（Creative Commons Attribution 2.5；可商用，需署名 Charlie Huang）**　<https://creativecommons.org/licenses/by/2.5/>
- 处理（衍生改动，ink-museum 制作）：在 493s 录音中自动选取安静且首尾能量接近的 90s 段（起始 381.0s，交叉淡化 4.0s）；段首与循环末尾等功率交叉淡化；叠极轻溪流（约 −26dB）；静态增益 + 软限幅归一化（避免动态 loudnorm 破坏循环首尾能量）；AAC 96kbps/48kHz 立体声。
- **剪辑与循环为墨馆改动（ink-museum edited/looped version）；墨馆不是该录音的原始发布者。**
- 署名建议（可直接引用）：*《流水》(Flowing Water), performed by Charlie Huang, Wikimedia Commons, CC BY 2.5; edited/looped version by ink-museum.*

### 2.2 溪山（水 + 轻风，程序合成，无第三方录音）

自合成：FFT 带限白噪（溪流低频滚动 / 水花中频 / 细高频）+ 整周期慢调制 LFO + 偶发水泡；风为低中频带限噪声 + 极慢湍流调制。不涉及任何第三方录音版权。

### 实测（ffprobe + ebur128；文件由 `scripts/audio/build_audio.py` 生成）

| 文件 | 时长 | 码率 | 大小 | 响度 I | 真峰 TP | 首尾 2s 能量差 |
|---|---|---|---|---|---|---|
| `assets/audio/gaoshan-water.m4a` | 90.00s | 99kbps | 1.06MB | -20.2 LUFS | -4.9 dBFS | +0.17 dB |
| `assets/audio/stream.m4a` | 90.00s | 98kbps | 1.05MB | -20.0 LUFS | -7.6 dBFS | +0.73 dB |

管线与重建方式见 `scripts/audio/README.md`；音频条目机器可读版见 `assets/CREDITS.json`（id: audio-gaoshan / audio-stream）。

## 三、程序生成资产（无第三方权利）

| 文件 | 尺寸 | 大小 | 说明 |
|---|---|---|---|
| `assets/bg/scroll-wide.webp` | 1600×900 | 29.9 KB | 收卷底：宣纸纹理，供画卷预览叠墨迹 |
| `assets/bg/scroll-tall.webp` | 900×1440 | 26.2 KB | 同上，竖屏版 |
| `assets/paper-tile.webp` | 512×512 | 8.3 KB | 可无缝平铺纸纹 |
| `assets/icons/icon-192.png` | 192×192 | 34.8 KB | 朱砂印章「墨」PWA 图标 |
| `assets/icons/icon-512.png` | 512×512 | 198.1 KB | 同上，大尺寸 |
| `assets/icons/og-image.webp` | 1200×630 | 177.1 KB | 分享图：宣纸底 + 富春山居图横带 + 「墨馆」标题 + 朱砂小印 |

生成方式：FFT 低通噪声云斑 + 纸纤维线 + 轻暗角（宣纸底 / 纸纹）；
纸底 + 朱砂方章（随机磨损）+ 阴文「墨」（系统楷体渲染为位图）+ 轻微旋转（图标）；
分享图 = 宣纸底 + 已收录藏品（富春山居图）横带下缘渐隐 + 自有标题/副题 + 朱砂小印。
全部由 `scripts/assets/fetch_and_compose.py` 逐字节确定地生成，不含第三方图片素材；
图标文字用系统楷体渲染为位图（非再分发字体文件）。

## 四、最终文件清单

| 文件 | 尺寸/时长 | 大小 | 对应作品 |
|---|---|---|---|
| `assets/bg/entry-wide.webp` | 1600×900 | 192.6 KB | 黄公望《富春山居图（无用师卷）》 |
| `assets/bg/entry-tall.webp` | 900×1440 | 161.9 KB | 黄公望《富春山居图（无用师卷）》 |
| `assets/bg/entry-thumb.webp` | 640×420 | 56.6 KB | 黄公望《富春山居图（无用师卷）》 |
| `assets/bg/spring-wide.webp` | 1600×900 | 197.3 KB | 郭熙《早春图》 |
| `assets/bg/spring-tall.webp` | 900×1440 | 170.7 KB | 郭熙《早春图》 |
| `assets/bg/spring-thumb.webp` | 640×420 | 56.8 KB | 郭熙《早春图》 |
| `assets/bg/water-wide.webp` | 1600×900 | 198.8 KB | 马远《水图 · 秋水迥波》 |
| `assets/bg/water-tall.webp` | 900×1440 | 169.5 KB | 马远《水图 · 秋水迥波》 |
| `assets/bg/water-thumb.webp` | 640×420 | 56.4 KB | 马远《水图 · 秋水迥波》 |
| `assets/bg/bamboo-wide.webp` | 1600×900 | 195.1 KB | 文同《墨竹图》 |
| `assets/bg/bamboo-tall.webp` | 900×1440 | 170.7 KB | 文同《墨竹图》 |
| `assets/bg/bamboo-thumb.webp` | 640×420 | 56.7 KB | 文同《墨竹图》 |
| `assets/bg/pavilion-wide.webp` | 1600×900 | 189.0 KB | 倪瓒《容膝斋图》 |
| `assets/bg/pavilion-tall.webp` | 900×1440 | 168.1 KB | 倪瓒《容膝斋图》 |
| `assets/bg/pavilion-thumb.webp` | 640×420 | 54.0 KB | 倪瓒《容膝斋图》 |
| `assets/bg/coldforest-wide.webp` | 1600×900 | 194.0 KB | 李成（传）《寒林平野图》 |
| `assets/bg/coldforest-tall.webp` | 900×1440 | 163.8 KB | 李成（传）《寒林平野图》 |
| `assets/bg/coldforest-thumb.webp` | 640×420 | 56.1 KB | 李成（传）《寒林平野图》 |
| `assets/bg/clearpeak-wide.webp` | 1600×900 | 198.2 KB | 王希孟《千里江山图（局部）》 |
| `assets/bg/clearpeak-tall.webp` | 900×1440 | 164.9 KB | 王希孟《千里江山图（局部）》 |
| `assets/bg/clearpeak-thumb.webp` | 640×420 | 55.6 KB | 王希孟《千里江山图（局部）》 |
| `assets/bg/scroll-wide.webp` | 1600×900 | 29.9 KB | 程序生成 |
| `assets/bg/scroll-tall.webp` | 900×1440 | 26.2 KB | 程序生成 |
| `assets/paper-tile.webp` | 512×512 | 8.3 KB | 程序生成 |
| `assets/icons/icon-192.png` | 192×192 | 34.8 KB | 程序生成 |
| `assets/icons/icon-512.png` | 512×512 | 198.1 KB | 程序生成 |
| `assets/icons/og-image.webp` | 1200×630 | 177.1 KB | 程序生成 |
| `assets/audio/gaoshan-water.m4a` | 90.00s / AAC | 1.06 MB | 流水（Liu Shui，四川派）（自合成） |
| `assets/audio/stream.m4a` | 90.00s / AAC | 1.05 MB | 溪山（水+风）（自合成） |

## 五、通用处理动作（图像）

1. 裁掉色卡 / 边框 / 装裱 / 题跋 / 藏印区域（精确裁切框见 `assets/CREDITS.json` 的 `derivatives[].crop`）。
2. 竖向扫描 / 册页拼缝以邻近纹理羽化克隆修补（水图册页）。
3. 亮度中值去噪（消扫描颗粒，保留墨线边缘）；低通光照场校正（去拼缝亮度台阶与光照不均）。
4. 暖纸白平衡 + 近单色双色调（纸白 `#f2e8d8` / 深墨 `#1c1813`）；
   v2.0 的 clearpeak 用 Lab 青绿保色模式（L 双色调、a/b 保留矿物色并去纸地底色，sat=0.70）。
5. 轻度锐化保墨线清晰；径向暗角 ≤12%；必要时末道柔化以压体积。
6. 二分质量编码 WebP（method=6），保证每张不超过预算。

**不在图上添加任何文字、水印或边框。** 原画中的藏印、纸色、绢纹等物质痕迹按博物馆展陈逻辑保留或裁除，
并在上表逐条注明。分享图 og-image 的标题文字是本项目自有文案（非作品题字）。

## 六、可复现

```powershell
$env:HTTPS_PROXY='http://127.0.0.1:7897'   # 首次下载源图
E:\AI\Python311\python.exe scripts\assets\fetch_and_compose.py
E:\AI\Python311\python.exe scripts\audio\build_audio.py
```

构建与换画说明见 `scripts/assets/README.md`；音频管线见 `scripts/audio/README.md`。
