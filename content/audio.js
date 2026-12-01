// content/audio.js —— 环境声曲目与播放文案（音频文件由 scripts/audio/build_audio.py 生成）
export const AUDIO = {
  version: '2.0.0',
  credit: '声音为程序化合成（古琴采样合成 + 溪流噪声），无第三方录音版权。',
  tracks: [
    { id: 'gaoshan', name: '高山流水', desc: '琴与溪声', src: 'assets/audio/gaoshan-water.m4a', volume: 0.42 },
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
