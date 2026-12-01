// content/instruments.js —— 标准化筛查量表、计分带、质量规则（前台/后端共用）
// PHQ-9 / GAD-7 中文条目采用公开临床版本；两者均可免费复制、翻译、展示，无需单独许可。
// 注意：这是筛查，不是诊断。改条目/阈值必须同步 js/assessment/scales.js 与全部金标准测试。

export const SCALE_OPTIONS = [
  { value: 0, label: '完全不会' },
  { value: 1, label: '好几天' },
  { value: 2, label: '一半以上的天数' },
  { value: 3, label: '几乎每天' }
];

export const PHQ9 = {
  id: 'phq9',
  name: 'PHQ-9',
  fullName: '患者健康问卷抑郁量表',
  instruction: '在过去两周里，您有多少时候受到以下问题的困扰？',
  options: SCALE_OPTIONS,
  items: [
    '做事时提不起劲或没有兴趣',
    '感到心情低落、沮丧或绝望',
    '入睡困难、睡不安稳或睡眠过多',
    '感觉疲倦或没有活力',
    '食欲不振或吃太多',
    '觉得自己很糟，或觉得自己很失败，或让自己或家人失望',
    '对事物专注有困难，例如阅读报纸或看电视时',
    '动作或说话速度缓慢到别人已经察觉？或正好相反——烦躁或坐立不安、动来动去的情况比平时更多',
    '有不如死掉或用某种方式伤害自己的念头'
  ],
  safetyItemIndex: 8,
  bands: [
    { id: 'minimal', label: '无或极轻', min: 0, max: 4, advice: 'self' },
    { id: 'mild', label: '轻度', min: 5, max: 9, advice: 'watch' },
    { id: 'moderate', label: '中度', min: 10, max: 14, advice: 'consult' },
    { id: 'moderately-severe', label: '中重度', min: 15, max: 19, advice: 'consult' },
    { id: 'severe', label: '重度', min: 20, max: 27, advice: 'urgent' }
  ],
  citation: 'Kroenke K, Spitzer RL, Williams JB. The PHQ-9. J Gen Intern Med. 2001;16(9):606-613.',
  license: '可免费复制、翻译、展示（phqscreeners.com），无需单独许可'
};

export const GAD7 = {
  id: 'gad7',
  name: 'GAD-7',
  fullName: '广泛性焦虑量表',
  instruction: '在过去两周里，您有多少时候受到以下问题的困扰？',
  options: SCALE_OPTIONS,
  items: [
    '感觉紧张、焦虑或急切',
    '不能够停止或控制担忧',
    '对各种各样的事情担忧过多',
    '很难放松下来',
    '由于不安而无法静坐',
    '变得容易烦恼或急躁',
    '感到似乎将有可怕的事情发生而害怕'
  ],
  safetyItemIndex: -1,
  bands: [
    { id: 'minimal', label: '无或极轻', min: 0, max: 4, advice: 'self' },
    { id: 'mild', label: '轻度', min: 5, max: 9, advice: 'watch' },
    { id: 'moderate', label: '中度', min: 10, max: 14, advice: 'consult' },
    { id: 'severe', label: '重度', min: 15, max: 21, advice: 'urgent' }
  ],
  citation: 'Spitzer RL, Kroenke K, Williams JB, Löwe B. The GAD-7. Arch Intern Med. 2006;166(10):1092-1097.',
  license: '可免费复制、翻译、展示（phqscreeners.com），无需单独许可'
};

export const SLEEP_ITEM = {
  id: 'sleep',
  question: '过去两周，睡眠对你白天状态的影响',
  options: [
    { value: 0, label: '没有' },
    { value: 1, label: '有一点' },
    { value: 2, label: '比较明显' },
    { value: 3, label: '很明显' }
  ]
};

export const ASSESSMENT = {
  version: '2.0.0',
  title: '心迹',
  subtitle: '两份标准化筛查，约三分钟',
  instruction: '按最近两周的实际情况作答。没有对错，请凭第一感觉。',
  estimatedMinutes: 3,
  maxNoteLength: 80,
  noteLabel: '想对医生或自己说的一句话（可留空）',
  quality: {
    minDurationMs: 45000,
    straightLineMinItems: 5
  },
  bandsByAdvice: {
    self: '目前没有明显升高的信号，可以继续保持作息与运动。',
    watch: '有一些轻度信号，值得留意；如果持续两周以上或影响生活，建议预约心理咨询。',
    consult: '分数已达到建议就诊的区间，建议预约精神心理科或专业心理咨询，做进一步评估。',
    urgent: '分数较高，建议尽快预约精神心理科；如果此刻难以支撑，请先联系可信任的人陪同就医。'
  },
  sources: [PHQ9.citation, GAD7.citation],
  disclaimer: '量表结果只表示最近两周的自我报告，不等同于临床诊断。'
};

const INSTRUMENTS = { PHQ9, GAD7, SLEEP_ITEM, ASSESSMENT };
export default INSTRUMENTS;
