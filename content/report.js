// content/report.js —— 报告文案模板与筛查 UI 文案（确定性生成，不经大模型）
// 写法约束：只陈述分数与筛查含义，不做诊断、不做因果推断、不承诺疗效。

export const REPORT = {
  version: '2.0.0',
  title: '心迹',
  subtitle: '一次自我观察的记录',
  screeningTitle: '心迹报告',
  journeyTitle: '墨迹报告',
  generatedAt: '生成时间',
  dateFormat: 'YYYY 年 M 月 D 日 HH:mm',
  sections: {
    summary: '这一次',
    emotion: '心境',
    screening: '筛查',
    sleep: '睡眠',
    journey: '落墨',
    quality: '作答情况',
    trend: '最近几次',
    advice: '接下来',
    safety: '安全提醒',
    doctor: '如果去看医生',
    sources: '量表与边界',
    disclaimer: '说明'
  },
  labels: {
    phq9: 'PHQ-9 · 抑郁相关',
    gad7: 'GAD-7 · 焦虑相关',
    sleep: '睡眠影响',
    total: '总分',
    band: '区间',
    item9: '第 9 题',
    pre: '来时',
    post: '此刻',
    scene: '墨境',
    strokes: '落笔',
    stamps: '墨块',
    minutes: '停留',
    times: '次',
    minutesUnit: '分钟',
    reportId: '报告编号',
    note: '你的备注',
    noNote: '没有留下备注',
    firstTime: '这是第一次记录，暂时没有趋势。',
    trendLine: '共 {n} 次记录；PHQ-9 {delta1}，GAD-7 {delta2}。',
    trendSame: '与上次相比基本持平。',
    trendUp: '比上次高 {v} 分。',
    trendDown: '比上次低 {v} 分。',
    qualityFast: '本次作答较快，结果可能偏向参考。',
    qualityFlat: '有一组题目选项完全相同，建议下次按实际情况作答。',
    qualityOk: '作答完整，未见明显异常。',
    safetyFlag: '第 9 题不为 0，或备注中出现需要关注的内容。',
    noScreening: '本次没有做标准化筛查。',
    screeningHint: '想看更完整的筛查，约三分钟。',
    durationNone: '没有计时',
    durationUnderMinute: '不到一分钟'
  },
  emotion: {
    same: '来时与此刻都偏向「{name}」。',
    shifted: '来时像「{pre}」，此刻像「{post}」。',
    none: '这一次没有记录心境。',
    postOnly: '此刻偏向「{name}」。',
    note: '这只是此刻的自评，不是标签。'
  },
  journey: {
    line: '这一程，你落笔 {strokes} 次、用了 {stamps} 枚墨块，停留约 {minutes} 分钟。',
    underMinute: '停留不到一分钟。',
    noTimer: '没有计时记录。',
    noInk: '这一程你没有落墨，只是看了一会儿。',
    exploratory: '这些数字只描述你做了什么，不代表心理状态。'
  },
  phq: {
    minimal: '最近两周，抑郁相关的困扰很少（PHQ-9 {total} 分，{band}）。',
    mild: '最近两周，有一些轻度的抑郁相关信号（PHQ-9 {total} 分，{band}）。',
    moderate: '最近两周，抑郁相关困扰达到中度区间（PHQ-9 {total} 分，{band}），建议预约一次专业评估。',
    'moderately-severe': '最近两周，抑郁相关困扰比较明显（PHQ-9 {total} 分，{band}），建议尽快预约精神心理科评估。',
    severe: '最近两周，抑郁相关困扰很明显（PHQ-9 {total} 分，{band}），建议尽快预约精神心理科评估。'
  },
  gad: {
    minimal: '焦虑相关的困扰很少（GAD-7 {total} 分，{band}）。',
    mild: '有一些轻度的焦虑相关信号（GAD-7 {total} 分，{band}）。',
    moderate: '焦虑相关困扰达到中度区间（GAD-7 {total} 分，{band}），建议预约一次专业评估。',
    severe: '焦虑相关困扰比较明显（GAD-7 {total} 分，{band}），建议尽快预约精神心理科评估。'
  },
  sleep: {
    0: '睡眠对白天状态几乎没有影响。',
    1: '睡眠对白天状态有一点影响。',
    2: '睡眠对白天状态影响比较明显，值得先调整作息。',
    3: '睡眠对白天状态影响很明显，建议和医生谈一谈睡眠。'
  },
  advice: {
    self: ['保持固定的起床时间。', '每天留十分钟走一走。', '两周后再看一次，比较变化。'],
    watch: ['把睡眠和活动简单记下来。', '如果持续两周以上，预约一次心理咨询。', '两周后再做一次筛查。'],
    consult: ['预约精神心理科或专业心理咨询。', '把这份报告与备注带给医生。', '如果两周内加重，提前就诊。'],
    urgent: ['尽快预约精神心理科。', '请可信任的人陪你一起去。', '如果此刻难以支撑，先联系 12356 或去急诊。']
  },
  crisisAdvice: ['先联系 12356，或 120 / 110。', '不要独处，把锐器与药物交给可信任的人。', '请人陪你去最近的医院急诊。'],
  doctor: {
    text: '如果去看医生，可以带上这份报告。它记录了最近两周的自评分数、睡眠影响与本次的作答记录，能帮医生更快了解情况。',
    items: ['报告编号与生成时间', 'PHQ-9 / GAD-7 总分与区间', '备注与你关心的变化'],
    journeyItems: ['报告编号与生成时间', '你的备注', '这次的心情与落墨时间'],
    journeyHint: '想看完整筛查，去「心迹」做一次（约三分钟）。'
  },
  sources: {
    text: 'PHQ-9 与 GAD-7 是公开发表的筛查量表，可免费使用；本产品按原始条目计分，不做改写。',
    boundary: '筛查分数不是诊断，也不能代替专业访谈。是否患病、是否需要治疗，由有资质的专业人员判断。'
  },
  disclaimer: '本报告由自评问卷与操作记录生成，仅供自我了解与就医沟通参考，不作为诊断依据。'
};

export const SCREENING_UI = {
  title: '心迹',
  introTitle: '用三分钟，看一眼最近两周',
  introLines: [
    '两份标准化筛查：PHQ-9 与 GAD-7。',
    '按最近两周的实际情况作答；没有对错。',
    '结果是筛查分数，不是诊断。'
  ],
  start: '开始',
  back: '上一题',
  next: '下一题',
  submit: '生成报告',
  skip: '先不做',
  progress: '第 {i} 题，共 {n} 题',
  noteTitle: '留一句话',
  noteHint: '可以留空。不要写姓名、电话等个人信息。',
  consentStore: '把这次结果存在这台设备，方便下次比较',
  consentResearch: '允许以去标识方式用于研究（可选）',
  consentStoreHint: '不上传也可以得到完整报告；上传后可在其他设备用同一编号找回。',
  reportReady: '报告已生成',
  viewReport: '看报告',
  print: '打印 / 存为 PDF',
  exportJson: '导出 JSON',
  exportCsv: '导出 CSV',
  history: '心迹记录',
  historyEmpty: '还没有记录。',
  historyBack: '合上',
  historyTrend: '最近 {n} 次',
  deleted: '本机记录已清除',
  saveFailed: '暂时存不进云端，报告已留在本机。',
  copy: '复制摘要',
  copied: '已复制摘要',
  copyFail: '复制失败，可以手动选择文字。',
  exported: '已导出 JSON',
  exportFail: '导出失败，可以稍后再试。',
  incomplete: '还有题目没有作答。',
  uploadLabel: '把这份报告保存到云端（匿名编号，可选）',
  savedCloud: '已保存到云端，可凭本机编号找回。',
  confirmDelete: '再点一次确认',
  historyOpen: '看报告',
  historyDelete: '删除',
  historyLocal: '本机',
  historyCloud: '云端',
  historyCloudMissing: '还没连上云端记录。',
  historyCloudDeleted: '云端数据已删除',
  trendNote: '折线只表示分数变化，不是诊断。',

  reportMissing: '这份报告不在这台设备上。',
  offlineNote: '当前为本机模式，报告只存在这台设备。',
  serverNote: '当前为云端模式，报告保存后可凭本机编号找回。',
  printHint: '在打印对话框里选择「另存为 PDF」。'
};

export default REPORT;
