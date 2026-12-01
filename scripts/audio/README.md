# scripts/audio · 环境声构建（自合成，无第三方录音）

本目录负责 V2_SPEC §7.2 的两条环境声：古琴+溪流（`gaoshan-water.m4a`）与水+轻风（`stream.m4a`），
全部自合成、无第三方录音版权；音频条目与图片一起并入 `assets/CREDITS.json`。

产物：

```
assets/audio/gaoshan-water.m4a   90s 无缝循环 · AAC 96kbps · 48kHz 立体声 · ≤1.6MB · −20 LUFS / TP≤−3
assets/audio/stream.m4a          90s 无缝循环 · AAC 96kbps · 48kHz 立体声 · ≤1.2MB · 同响度
```

## 用法（在 ink-museum/ 下）

```powershell
E:\AI\Python311\python.exe scripts\audio\build_audio.py
E:\AI\Python311\python.exe scripts\audio\build_audio.py --only gaoshan   # 只出一条
E:\AI\Python311\python.exe scripts\audio\build_audio.py --only stream
```

依赖：numpy + ffmpeg/ffprobe（`E:\AI\bin\`，PATH 里有 ffmpeg 也行）。固定随机种子，重复运行输出一致。

## 输入

`workspace/ink_video/audio_gaoshan/gaoshan_bgm.wav`（53.5s 自合成古琴，48kHz/24bit/立体声）。
文件缺失时脚本自动退回「程序化古琴」（五声音阶拨弦 + 梳状混响），保证管线可独立复现。

## 管线

1. ffmpeg 解码输入 → float32 立体声 48k numpy；去掉首尾静音、统一峰值。
2. **无缝循环**：搜索起始相位（0.25s 步进）与交叉淡化长度（2/3/4/5s，等功率），
   把「循环结束后本应出现的那段」淡入到开头，使循环尾→循环头天然衔接；以首尾 2s 能量差最小为准则。
   （冷知识：如果反过来把开头淡入，首尾 2s 能量差会到 2.5dB，验收会挂。）
3. **噪声层**（numpy）：
   - 溪流：低频滚动（55-420Hz，1/f^0.6）+ 中频水花（500-3200Hz）+ 细高频（4.2-12kHz），
     3 个整周期 LFO 慢调制 + 偶发短衰减水泡（周期性摆放，首尾安全），左右去相关。
   - 轻风：低中频带限噪声（120-1500Hz）+ 低频湍流（40-260Hz），2/3/1 整周期极慢调制。
   - 所有 LFO 用「整周期数」保证 90s 循环无缝。
4. 混音：gaoshan = 古琴 0.62 + 溪流 0.16；stream = 水 0.72 + 风 0.28；分别过 35Hz/45Hz 高通。
5. 写 float32 raw → ffmpeg 转 24bit WAV → **loudnorm 两遍**（I=−20 LUFS / TP=−3 dBTP / LRA=11，
   第二遍用第一遍 measured_* 线性归一化）→ AAC 96kbps + `+faststart`。
6. **验收打印**：ffprobe 时长/码率/声道/大小、ffmpeg ebur128 测 I/TP/LRA、解码后再算首尾 2s 能量差与循环接点跳变；
   体积/响度/TP/能量差任一不达标脚本以非 0 退出。

## 当前实测（2026-12-01）

| 文件 | 时长 | 码率 | 大小 | I (LUFS) | TP (dBFS) | 首尾 2s 差 |
|---|---|---|---|---|---|---|
| gaoshan-water.m4a | 90.00s | 98kbps | 1.05MB | −19.9 | −5.3 | +0.56dB |
| stream.m4a | 90.00s | 98kbps | 1.05MB | −20.0 | −7.6 | +0.73dB |

## 浏览器侧约定

- 只用 `<audio loop>` + AAC(.m4a)；失败静默隐藏，不自动播放（首次点击后才加载/播放，见 content/audio.js 与前端）。
- 声音版权：全部自合成，无第三方录音；替换录音时必须更新 CREDITS 并确认授权。

## 排错

- `命令失败: ffmpeg`：确认 `E:\AI\bin\ffmpeg.exe` 存在或 ffmpeg 在 PATH。
- 首尾 2s 能量差超标：`choose_loop_params` 会在 2/3/4/5s 淡化长度里择优；若仍超标，说明素材有明显强弱段，
  可换输入素材或调 `fade_candidates`/`step_sec`。
- 响度/TP 不达标：检查 loudnorm 第二遍是否拿到第一遍 JSON（脚本会打印 measured 值）；不要跳过两遍直接单遍。
