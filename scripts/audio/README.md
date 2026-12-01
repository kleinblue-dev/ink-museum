# scripts/audio · 环境声构建（真实古琴录音 CC BY 2.5 + 程序合成溪山）

本目录负责 V2_SPEC §7.2 的两条环境声。**主干曲目已从「程序合成古琴」升级为许可明确的真实古琴录音**：

| 产物 | 来源 | 许可 |
|---|---|---|
| `assets/audio/gaoshan-water.m4a` | 《流水》(Liu Shui, 四川派) 古琴独奏，Charlie Huang 演奏（Wikimedia Commons `File:Liu Shui.ogg`） | **CC BY 2.5**（署名） |
| `assets/audio/stream.m4a` | 程序合成水声 + 轻风（numpy，自合成） | 无第三方录音版权 |

> 选曲原则：只用 **PD / CC0 / CC BY** 且可商用的录音；**绝不下载商业平台上的商业录音**。
> 曲目本身（传统琴曲）属公有领域，但录音另有许可；本目录只收许可明确的录音，并按 `assets/CREDITS.json` 记录。

## 用法（在 ink-museum/ 下）

```powershell
# 默认 auto：优先用录音，失败回退自合成
E:\AI\Python311\python.exe scripts\audio\build_audio.py
# 只重建古琴轨 / 只重建水声轨
E:\AI\Python311\python.exe scripts\audio\build_audio.py --only gaoshan
E:\AI\Python311\python.exe scripts\audio\build_audio.py --only stream
# 强制用录音 / 强制用自合成 fallback
E:\AI\Python311\python.exe scripts\audio\build_audio.py --only gaoshan --source recording
E:\AI\Python311\python.exe scripts\audio\build_audio.py --only gaoshan --source synth
# 忽略缓存重新下载录音（构建期需代理）
E:\AI\Python311\python.exe scripts\audio\build_audio.py --only gaoshan --source recording --force-download
```

依赖：numpy + ffmpeg/ffprobe（`E:\AI\bin\`，或 PATH 中有 `ffmpeg`）。
录音源文件缓存在 `scripts/audio/_cache/recordings/`（`.gitignore` 已忽略 `**/_cache/`）。
固定随机种子与确定性处理，重复运行输出一致。

## 输入与许可

- 首选录音：Wikimedia Commons **`File:Liu Shui.ogg`** — 《流水》(Liu Shui, 四川派)，古琴，**Charlie Huang** 演奏，
  2006-04-15 自录于 Shaoyun Xuan, Birmingham；曲谱出自《天聞閣琴譜》(1876)。
  文件页：<https://commons.wikimedia.org/wiki/File:Liu_Shui.ogg>；
  多许可 **GFDL / CC BY-SA 3.0 / CC BY 2.5**，本项目选择 **CC BY 2.5**（可商用，需署名）。
  直链：<https://upload.wikimedia.org/wikipedia/commons/e/e0/Liu_Shui.ogg>（约 5.1MB / 493s）。
- 若录音缺失或下载失败，`--source auto` 会回退到内置「程序化古琴」（五声音阶拨弦 + 梳状混响）；
  此时产物为自合成、无第三方录音，脚本会在 CREDITS 中如实标注。
- 水声轨（stream.m4a）始终为程序合成，无第三方录音。

## 管线（录音轨 gaoshan-water.m4a）

1. 下载/缓存录音原文件（先写 `.tmp` 再原子替换），ffmpeg 解码为 48kHz 立体声 float32。
2. **选段**：在 493s 录音中以 1s 步进扫描 90s 窗口（交叉淡化候选 3/4s），
   评分 = 首尾 2s 能量差 + 安静度权重，选「安静且循环接缝最小」的段（当前选到起始 381s）。
3. **无缝循环**：段首 4s 与「循环结束后本应出现」的素材做等功率交叉淡化（循环尾→头连续）。
4. **极轻溪流**：numpy 带限噪声（约 −26dB 相对琴声 RMS）叠加，保留「琴与溪声」听感但不抢琴。
5. **响度归一化（关键坑）**：**不能用 ffmpeg loudnorm 动态模式**——它会按时间变增益，
   把安静段抬高 ~6dB，导致循环首尾能量差从 0dB 变成 5.9dB（验收挂）。
   改为「静态增益 + tanh 软限幅」迭代到 I=−20 LUFS / TP≤−3（不留时间变化，接缝不破）。
6. 35Hz 高通 → AAC 96kbps / 48kHz / 立体声 + faststart（先写 `.tmp` 再原子替换）。
7. **验收打印**：ffprobe 时长/码率/声道/大小、ebur128 测 I/TP/LRA、解码后首尾 2s 能量差与接点跳变；
   体积/响度/TP/接缝任一不达标 → 非 0 退出。

## 管线（水声轨 stream.m4a）

自合成：FFT 带限白噪（溪流 55-420Hz 滚动 / 中频水花 / 4.2-12kHz 细高频）+ 整周期慢调制 LFO + 周期性水泡；
风为 120-1500Hz + 40-260Hz 湍流；45Hz 高通 → loudnorm 两遍 → AAC 96kbps。
（水声轨是平稳噪声，loudnorm 动态增益对它的循环接缝影响很小，仍用两遍 loudnorm。）

## 当前实测（2026-12-01）

| 文件 | 时长 | 码率 | 大小 | I (LUFS) | TP (dBFS) | 首尾 2s 差 |
|---|---|---|---|---|---|---|
| gaoshan-water.m4a | 90.00s | 99kbps | 1.06MB | −20.2 | −4.9 | +0.17dB |
| stream.m4a | 90.00s | 98kbps | 1.05MB | −20.0 | −7.6 | +0.73dB |

（录音轨 I/TP 以最终重跑打印为准；验收阈值：I=−20±1，TP≤−3，首尾 2s ≤1dB，大小 ≤1.6MB。）

## 浏览器侧约定

- `<audio loop>` + AAC(.m4a)；失败静默隐藏，不自动播放（首次点击后才加载/播放）。
- 声音版权：古琴录音 CC BY 2.5（需署名 Charlie Huang）；本文件为墨馆剪辑/循环衍生版本；
  水声轨为程序合成。替换录音时必须同步更新 `assets/CREDITS.json`、`CREDITS.md` 与 `content/audio.js`。

## 排错

- `录音下载失败`：构建期需 `$env:HTTPS_PROXY='http://127.0.0.1:7897'`；或先手动把 `Liu_Shui.ogg` 放到
  `scripts/audio/_cache/recordings/`；否则用 `--source synth` 回退自合成。
- 首尾 2s 能量差超标：多半是响度处理用了动态增益（loudnorm 动态模式）——必须用本脚本的静态归一化。
- 响度/TP 不达标：`normalize_static()` 会自动迭代；若仍不达标，检查限幅阈值的 AAC 过冲余量（约 0.5-0.8dB）。
- `命令失败: ffmpeg`：确认 `E:\AI\bin\ffmpeg.exe` 存在或在 PATH 中。
