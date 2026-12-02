// content/admin.js —— 管理后台文案（仅 server 模式；不进入 standalone）
export const ADMIN_CONTENT = {
  title: '墨馆 · 管理',
  notice: '去标识视图：不含匿名编号哈希、备注与对话原文',
  loginTitle: '管理端登录',
  loginHint: '令牌只存在当前标签页，关闭标签即失效。',
  tokenLabel: '管理令牌',
  loginButton: '进入',
  loginFailed: '令牌无效或没有这个接口。',
  logout: '退出',
  roleLabel: '角色',
  roles: { admin: '管理', viewer: '只读' },
  tabs: {
    overview: '概览',
    safety: '安全事件',
    audit: '审计',
    reports: '报告',
    export: '导出与清理'
  },
  overview: {
    reports: '报告',
    scrolls: '画卷',
    safetyEvents: '安全事件',
    sessions: '匿名会话',
    researchConsents: '研究同意',
    generatedAt: '统计时间'
  },
  safety: {
    empty: '暂无安全事件。',
    reasons: '原因'
  },
  audit: {
    empty: '暂无审计记录。',
    action: '动作',
    target: '目标',
    ipHashPrefix: '哈希前缀',
    time: '时间'
  },
  reports: {
    empty: '暂无报告。',
    phq9: 'PHQ-9',
    gad7: 'GAD-7',
    safety: '安全标记'
  },
  exportPanel: {
    title: '研究导出与清理',
    hint: '导出仅含研究同意的报告固定列；清理按生成时间删除报告，不可恢复。',
    exportJson: '导出 JSONL',
    exportCsv: '导出 CSV',
    purgeLabel: '清理截止时间（ISO 时间）',
    purgeConfirm: '我知道这不可恢复',
    purgeButton: '执行清理',
    purgeDisabled: '请先填写截止时间并勾选确认。',
    purged: '清理完成。',
    exported: '导出已开始。'
  },
  loadFailed: '读取失败。',
  retry: '再试一次'
};

export default ADMIN_CONTENT;
