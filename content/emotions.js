// content/emotions.js —— 情绪分型、墨境映射、色调的唯一来源（前台/后端/报告共用）
// 六个状态各自对应一幅画 + 一套色调；分类算法在 js/assessment/emotion.js（纯函数，有单测）。

export const MOOD_CHECK = {
  sign: '心境',
  title: '此刻，心里是什么天色',
  hint: '凭第一感觉，两个都点一下',
  valence: {
    key: 'valence',
    question: '此刻的心情',
    options: [
      { value: 1, label: '沉' },
      { value: 2, label: '平' },
      { value: 3, label: '明' }
    ]
  },
  sleep: {
    key: 'sleep',
    question: '昨夜睡得',
    options: [
      { value: 1, label: '浅' },
      { value: 2, label: '中' },
      { value: 3, label: '沉' }
    ]
  },
  next: '看看墨境',
  change: '换一处',
  recommended: '合此刻'
};

// 优先级用于同分时定夺（越靠前越优先），顺序与 EMOTIONS 一致
export const EMOTIONS = [
  {
    id: 'low',
    name: '沉郁',
    label: '沉',
    sceneId: 'coldforest',
    toneId: 'low',
    toneName: '冷灰',
    line: '天色低一点，也没关系。',
    summary: '心境偏低，颜色像是淡了一层。',
    agentLead: '今天不用急着好起来。'
  },
  {
    id: 'tense',
    name: '紧绷',
    label: '紧',
    sceneId: 'spring',
    toneId: 'tense',
    toneName: '冷墨',
    line: '山立得很直，你可以不用。',
    summary: '紧绷感比较明显，像一张拉满的弓。',
    agentLead: '先把肩膀放下来一点，再说别的。'
  },
  {
    id: 'weary',
    name: '疲惫',
    label: '倦',
    sceneId: 'pavilion',
    toneId: 'weary',
    toneName: '暖灰',
    line: '亭子空着，正适合坐一会儿。',
    summary: '疲惫更突出，力气像被抽走了一些。',
    agentLead: '累了就先坐，不必解释。'
  },
  {
    id: 'adrift',
    name: '纷乱',
    label: '乱',
    sceneId: 'bamboo',
    toneId: 'adrift',
    toneName: '淡青',
    line: '竹叶很多，风只走一条。',
    summary: '念头比较散，注意力不容易停在一处。',
    agentLead: '只挑眼前这一件事就好。'
  },
  {
    id: 'bright',
    name: '明快',
    label: '明',
    sceneId: 'clearpeak',
    toneId: 'bright',
    toneName: '晴翠',
    line: '山色正好，走走看看。',
    summary: '心境偏亮，身体也相对轻。',
    agentLead: '今天的光可以多用一点。'
  },
  {
    id: 'still',
    name: '静水',
    label: '静',
    sceneId: 'water',
    toneId: 'still',
    toneName: '素墨',
    line: '水面平，风也轻。',
    summary: '偏向平静，身体和念头都不算紧绷。',
    agentLead: '就这样待一会儿，也很好。'
  }
];

export const EMOTION_FALLBACK = 'still';

// 六个色调只描述氛围，视觉实现见 css/tones.css（改色不改算法）
export const TONES = [
  { id: 'low', name: '冷灰', note: '偏冷的灰蓝，暗部更深' },
  { id: 'tense', name: '冷墨', note: '高对比冷墨，边缘更利' },
  { id: 'weary', name: '暖灰', note: '低对比暖灰，像旧纸' },
  { id: 'adrift', name: '淡青', note: '去饱和的淡青，略干' },
  { id: 'bright', name: '晴翠', note: '提亮的暖纸与青绿' },
  { id: 'still', name: '素墨', note: '素纸本色，最轻' }
];

export default EMOTIONS;
