// content/audio.js —— 环境声曲目与播放文案（音频文件由 scripts/audio/build_audio.py 生成）
// 古琴曲《流水》：Wikimedia Commons，Charlie Huang 演奏，CC BY 2.5（署名）；墨馆剪辑/循环/混音。
export const AUDIO = {
  version: '2.0.0',
  credit: '环境声：古琴《流水》，Charlie Huang 演奏（Wikimedia Commons，CC BY 2.5）；墨馆剪辑、循环与混音。溪山为程序合成水声与风噪。',
  tracks: [
    { id: 'gaoshan', name: '高山流水', desc: '琴与溪声 · 古琴', src: 'assets/audio/gaoshan-water.m4a', volume: 0.42 },
    { id: 'stream', name: '溪山', desc: '水与风声', src: 'assets/audio/stream.m4a', volume: 0.38 }
  ],
  defaultTrack: 'gaoshan',
  labels: {
    on: '声 · 开',
    off: '声 · 关',
    title: '声音',
    play: '播放',
    pause: '暂停',
    volume: '音量',
    track: '曲目',
    unsupported: '这台设备暂时放不出声音。',
    hint: '点一下，声音才会开始。'
  }
};

export default AUDIO;
