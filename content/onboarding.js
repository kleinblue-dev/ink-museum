// content/onboarding.js —— 新手教程文案（首次进入播放；可从「关于」重看）
export const ONBOARDING = {
  version: '2.0.0',
  skip: '跳过',
  next: '继续',
  start: '开始',
  replay: '重新看一遍',
  firstRunHint: '第一次来？看一遍新手教程',
  steps: [
    {
      id: 'welcome',
      seal: '墨',
      title: '墨馆',
      lines: ['看一幅画，落一笔墨，收一卷自己的画。', '这里不打分，也不做诊断。'],
      primary: '继续',
      secondary: '跳过'
    },
    {
      id: 'how',
      title: '三步',
      items: [
        { seal: '一', label: '择境', line: '选一幅画待一会儿' },
        { seal: '二', label: '落墨', line: '用手画，不用画得像' },
        { seal: '三', label: '收卷', line: '留下一卷，可带走或存馆藏' }
      ],
      demoHint: '在纸上拖一笔试试',
      demoDone: '墨会自己晕开',
      primary: '继续'
    },
    {
      id: 'data',
      title: '你的数据',
      lines: ['作答与墨迹默认只留在这台设备。', '想做完整筛查，去「心迹」；报告可以打印，带给医生。'],
      audioLabel: '播放高山流水（可随时关闭）',
      primary: '开始'
    }
  ]
};

export default ONBOARDING;
