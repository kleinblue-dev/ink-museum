// content/content.js —— 墨馆唯一内容源（Lead 维护）
// 改文案 / 换场景 / 调墨色，只改这一个文件；前台与后端都从这里读。
// v2.0 起另拆出 safety / emotions / instruments / report / agent / onboarding / audio 模块，均按需 import。

export const CONTENT = {
  version: '2.0.0',

  museum: {
    title: '墨馆',
    subtitle: '一馆山水，一卷自己。',
    kicker: '宋元水墨 · 数字小馆',
    enter: '入馆',
    enterHint: '点一下，就进去',
    checkup: '心迹',
    checkupHint: '两份筛查，约三分钟',
    history: '记录',
    museumLabel: '馆藏',
    aboutLabel: '关于',
    tutorialLabel: '新手教程',
    soundOn: '声 · 开',
    soundOff: '声 · 关'
  },

  ethics: {
    short: '一段与自己的相处 · 不是医疗建议',
    long: '这是一段自我陪伴的练习，不是医疗建议，也不替代专业支持。引导语是提前写好的，不评价你、不诊断你。「心迹」提供的是标准化筛查分数，不是诊断；是否需要就医，请由专业人员判断。墨侍是一段程序，不是医生。你随时可以离开，关掉页面就好。',
    privacy: '作答与墨迹默认只留在这台设备。只有你主动保存或上传时，才会把匿名编号、筛查分数与画卷传到服务器；不含姓名、手机号等身份信息。对话默认不上传。',
    credits: '背景取自宋元名作，均属公有领域；墨块取自《芥子园画传》（清代刻本，公有领域）。环境声：古琴《流水》，Charlie Huang 演奏（Wikimedia Commons，CC BY 2.5）；墨馆剪辑、循环与混音。出处与授权见关于页。'
  },

  entry: {
    bg: { wide: 'assets/bg/entry-wide.webp', tall: 'assets/bg/entry-tall.webp', position: '50% 46%' },
    credit: '富春山居图 · 黄公望',
    hint: '点一下，就进去'
  },

  pre: {
    sign: '来时',
    title: '先看一眼此刻',
    hint: '三处都碰一下',
    items: [
      { key: 'tight', label: '紧' },
      { key: 'tired', label: '累' },
      { key: 'scattered', label: '乱' }
    ],
    ends: ['不', '很'],
    next: '看看心境'
  },

  scene: {
    sign: '择境',
    title: '想在哪里待一会儿',
    hint: '亮着的那幅，合此刻',
    back: '返回'
  },

  line: {
    sign: '一句',
    next: '落墨',
    replies: [
      { key: 'look', label: '看一看' },
      { key: 'stay', label: '待一会儿' },
      { key: 'silent', label: '不语' }
    ]
  },

  ink: {
    sign: '落墨',
    title: '让手先安静下来',
    hint: '不必画得像什么',
    finish: '收笔',
    noInk: '也可以不落墨'
  },

  post: {
    sign: '此刻',
    title: '再看一眼',
    hint: '凭第一感觉',
    moodLabel: '此刻，像什么？',
    moods: [
      { key: 'quiet', label: '静' },
      { key: 'loose', label: '松' },
      { key: 'far', label: '远' },
      { key: 'empty', label: '空' }
    ],
    next: '收卷'
  },

  scenes: [
    {
      id: 'spring',
      name: '早春',
      work: { title: '早春图', artist: '郭熙', dynasty: '北宋' },
      bg: {
        wide: 'assets/bg/spring-wide.webp',
        tall: 'assets/bg/spring-tall.webp',
        thumb: 'assets/bg/spring-thumb.webp',
        position: '50% 42%'
      },
      opening: ['山还在长，不必现在就好。'],
      closing: ['看着它长，也算陪着。'],
      ink: { palette: ['#24201a', '#6d5638', '#96402f'], defaultColor: 0 }
    },
    {
      id: 'water',
      name: '静水',
      work: { title: '水图', artist: '马远', dynasty: '南宋' },
      bg: {
        wide: 'assets/bg/water-wide.webp',
        tall: 'assets/bg/water-tall.webp',
        thumb: 'assets/bg/water-thumb.webp',
        position: '50% 50%'
      },
      opening: ['水没有要赶去的地方。'],
      closing: ['你也一样。'],
      ink: { palette: ['#1e2426', '#485a5e', '#8f4a36'], defaultColor: 0 }
    },
    {
      id: 'bamboo',
      name: '疏竹',
      work: { title: '墨竹图', artist: '文同', dynasty: '北宋' },
      bg: {
        wide: 'assets/bg/bamboo-wide.webp',
        tall: 'assets/bg/bamboo-tall.webp',
        thumb: 'assets/bg/bamboo-thumb.webp',
        position: '50% 40%'
      },
      opening: ['竹叶之间，都是空。'],
      closing: ['空着，也很好。'],
      ink: { palette: ['#20241f', '#4a5b45', '#9a3d2c'], defaultColor: 0 }
    },
    {
      id: 'pavilion',
      name: '空亭',
      work: { title: '容膝斋图', artist: '倪瓒', dynasty: '元' },
      bg: {
        wide: 'assets/bg/pavilion-wide.webp',
        tall: 'assets/bg/pavilion-tall.webp',
        thumb: 'assets/bg/pavilion-thumb.webp',
        position: '50% 48%'
      },
      opening: ['亭子空着，风可以进来。'],
      closing: ['坐一会儿，不必做什么。'],
      ink: { palette: ['#23201b', '#5c5346', '#a03f2f'], defaultColor: 0 }
    },
    {
      id: 'coldforest',
      name: '寒林',
      work: { title: '寒林平野图', artist: '李成', dynasty: '北宋' },
      bg: {
        wide: 'assets/bg/coldforest-wide.webp',
        tall: 'assets/bg/coldforest-tall.webp',
        thumb: 'assets/bg/coldforest-thumb.webp',
        position: '50% 44%'
      },
      opening: ['寒林落尽了叶，也挺得住。'],
      closing: ['不必急着发芽。'],
      ink: { palette: ['#1c2229', '#41505c', '#8b4a3a'], defaultColor: 0 }
    },
    {
      id: 'clearpeak',
      name: '晴岚',
      work: { title: '千里江山图', artist: '王希孟', dynasty: '北宋' },
      bg: {
        wide: 'assets/bg/clearpeak-wide.webp',
        tall: 'assets/bg/clearpeak-tall.webp',
        thumb: 'assets/bg/clearpeak-thumb.webp',
        position: '50% 46%'
      },
      opening: ['江天开阔，风也轻。'],
      closing: ['走出去看看。'],
      ink: { palette: ['#1f2a26', '#3f6152', '#9c5a36'], defaultColor: 0 }
    }
  ],

  scroll: {
    sign: '收卷',
    title: '这一卷',
    seal: '墨馆',
    footer: '二〇二六 · kleinblue-dev',
    save: '存进馆藏',
    saved: '已存进馆藏',
    saveLocal: '已存本机馆藏',
    saveFail: '暂存本机',
    download: '带走画卷',
    again: '再走一厅',
    hint: '长按或右键可保存',
    restored: '墨已干，重走一厅吧',
    changeLabel: '来时 → 此刻',
    noChange: '没有变化，也是一种答案',
    journeyReport: '看这一程',
    screeningOffer: '做一次心迹筛查',
    screeningHint: '约三分钟，可打印给医生'
  },

  gallery: {
    title: '馆藏',
    subtitle: '众手所留',
    empty: '还没有人留下画卷。',
    localTag: '本机',
    remoteTag: '馆藏',
    close: '合上',
    loadError: '馆藏暂不可见',
    cardHint: '点开看看'
  },

  about: {
    title: '关于',
    close: '合上',
    what: '「墨馆」把一段相处放进宋元画里：看一眼此刻，选一幅画待一会儿，落一笔墨，收成一卷。「心迹」提供 PHQ-9 与 GAD-7 两份标准化筛查，生成可打印的报告；墨侍是一段陪聊的程序。这里不打分、不评级、不做诊断。',
    how: '建议戴耳机，慢慢来。入馆约五到八分钟；心迹筛查约三分钟。',
    privacy: '作答、墨迹、报告与对话默认只留在这台设备。只有你主动点保存时，才会以匿名编号存到服务器；不含姓名、手机号等身份信息。你可以随时清除本机记录。',
    credits: '背景取自宋元名作（公有领域）：富春山居图·黄公望、早春图·郭熙、水图·马远、墨竹图·文同、容膝斋图·倪瓒、寒林平野图·李成、千里江山图·王希孟。墨块取自《芥子园画传》白描页（清代刻本，公有领域）。环境声：古琴《流水》，Charlie Huang 演奏（Wikimedia Commons，CC BY 2.5）；墨馆剪辑、循环与混音。整理、程序与整体设计：kleinblue-dev。',
    contactTitle: '联系与反馈',
    contactText: '遇到问题时，可以把关于页底部的诊断信息一并附上。',
    feedbackUrl: 'https://github.com/kleinblue-dev/ink-museum/issues',
    contactEmail: '',
    privacyPolicyUrl: '',
    feedbackLabel: '问题与建议',
    emailLabel: '邮件',
    privacyPolicyLabel: '隐私说明',
    prevTitle: '前身',
    prev: [
      { name: '墨间', url: 'https://kleinblue-dev.github.io/mojian/' },
      { name: '墨心', url: 'https://kleinblue-dev.github.io/ink-mind/' }
    ],
    sourceTitle: '源码',
    repo: 'https://github.com/kleinblue-dev/ink-museum',
    clearLabel: '清空本机记录',
    cleared: '已清空',
    tutorialReplay: '重看新手教程',
    version: 'v2.1.1'
  },

  errors: {
    network: '连接不上，请检查网络后再试。',
    server: '服务暂时不可用，请稍后再试（编号 {rid}）。',
    rateLimited: '操作太频繁，请 {sec} 秒后再试。',
    payloadTooLarge: '内容太多，请精简后再试。',
    unexpected: '刚才出了点状况，已记下诊断信息。',
    localMode: '本机模式下没有这项操作。'
  },

  feedback: {
    better: ['松了一点。', '轻了一点。', '松了一寸。'],
    same: ['还是那样，也没关系。'],
    worse: ['今天不松，也可以。']
  },

  settings: {
    title: '设置',
    tutorialTitle: '新手教程',
    tutorialHint: '从第一步重新播放，不影响已有记录。',
    dataTitle: '本机数据',
    dataHint: '报告、画卷、对话与本次会话会被清除；教程完成状态与设置会保留。',
    privacyTitle: '隐私',
    versionTitle: '版本',
    cloudDelete: '删除云端数据',
    cloudDeleted: '云端数据已删除',
    localCountsLine: '本机：报告 {reports} 份 · 画卷 {scrolls} 幅',
    cloudTitle: '云端（{state}）',
    cloudStates: {
      connected: '已连接',
      unreachable: '暂不可见',
      disconnected: '未连接'
    },
    cloudCountsLine: '报告 {reports} 份 · 画卷 {scrolls} 幅 · 安全事件 {safetyEvents} 条',
    cloudCounts: {
      reports: '报告 {n} 份',
      scrolls: '画卷 {n} 幅',
      safetyEvents: '安全事件 {n} 条'
    },
    cloudHint: '云端以匿名编号保存，不含身份信息；诊断信息不属于用户内容，清空本机记录后仍可复制。',
    exportLocal: '导出本机数据',
    exportRemote: '导出云端数据',
    cloudUnreachable: '云端暂不可见。',
    cloudRetry: '再试一次',
    confirmCloudTitle: '删除云端数据',
    confirmCloudLead: '将删除这台设备对应匿名编号下的：',
    confirmCloudBody: '删除后无法恢复。本机记录不受影响。',
    confirmDelete: '确认删除',
    cloudDeleteFailed: '没删成。请稍后再试，或联系我们（编号 {rid}）。',
    localExported: '本机数据已导出。',
    cloudExported: '云端数据已导出。',
    contactRow: '联系与反馈',
    aboutButton: '关于墨馆',
    diagCopy: '复制诊断信息',
    diagCopied: '诊断信息已复制。'
  },

  ui: {
    back: '返回',
    cancel: '取消',
    undo: '撤销',
    clear: '重来',
    brush: '笔',
    stamp: '墨块',
    tone: ['淡', '中', '浓'],
    size: '大小',
    rotate: '转',
    more: '更多',
    done: '好了',
    close: '合上',
    retry: '再试一次',
    off: '关',
    on: '开',
    report: '报告',
    history: '记录',
    settings: '设置',
    tutorial: '新手教程',
    audio: '声音'
  },

  stamps: [
    { id: 'w-wave', label: '水纹', group: '远景' },
    { id: 'g-tupo', label: '土坡', group: '中景' },
    { id: 't-liu', label: '柳', group: '中景' },
    { id: 'h-maowu', label: '茅屋', group: '点缀' },
    { id: 'h-trellis', label: '花架', group: '点缀' },
    { id: 'f-zaocha', label: '煎茶', group: '点缀' },
    { id: 'f-xizhan', label: '洗盏', group: '点缀' },
    { id: 'f-baoxi', label: '抱膝', group: '点缀' },
    { id: 'f-xiyao', label: '洗药', group: '点缀' },
    { id: 'f-yuweng', label: '垂钓', group: '点缀' },
    { id: 'f-banzeng', label: '扳罾', group: '点缀' }
  ],

  paletteNames: ['墨', '赭', '青', '朱']
};

export default CONTENT;
