// 墨馆后端 · 配置解析（零依赖，v2.0）
// 环境变量：PORT / HOST / DATA_DIR / PUBLIC_DIR / TRUST_PROXY
//          SAVE_LIMIT_MAX / SAVE_LIMIT_WINDOW_MS / READ_LIMIT_MAX / READ_LIMIT_WINDOW_MS / RATE_LIMIT
//          ADMIN_TOKEN / CLIENT_HASH_PEPPER / AGENT_MODE / LLM_BASE_URL / LLM_API_KEY / LLM_MODEL / LLM_TIMEOUT_MS
//          CONSENT_VERSION / RETENTION_DAYS
// 命令行：--no-static（只跑 API）
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SERVER_DIR = path.dirname(fileURLToPath(import.meta.url));

export const SERVER_VERSION = '2.0.0';
/** 项目根（server/ 的上一级） */
export const PROJECT_ROOT = path.resolve(SERVER_DIR, '..');
/** 默认数据目录 server/data（已在 .gitignore 中） */
export const SERVER_DATA_DIR = path.join(SERVER_DIR, 'data');

export const MB = 1024 * 1024;

/** 开发用 pepper：仅当 CLIENT_HASH_PEPPER 未配置时使用，启动日志会警告 */
export const DEV_CLIENT_HASH_PEPPER = 'ink-museum-dev-pepper-change-me';

const AGENT_MODES = new Set(['scripted', 'auto']);

export const DEFAULTS = Object.freeze({
  port: 8790,
  host: '127.0.0.1',
  dataDir: SERVER_DATA_DIR,
  publicDir: PROJECT_ROOT,
  trustProxy: false,
  noStatic: false,
  rateLimitEnabled: true,
  adminToken: '',
  clientHashPepper: DEV_CLIENT_HASH_PEPPER,
  clientHashPepperIsDev: true,
  agentMode: 'scripted',
  llmBaseUrl: '',
  llmApiKey: '',
  llmModel: '',
  llmTimeoutMs: 20000,
  consentVersion: '2.0.0',
  retentionDays: 365,
  maxBodyBytes: 4 * MB, // 画卷 POST 请求体上限（4MB）
  maxReportBodyBytes: 256 * 1024, // 报告 POST 请求体上限（256KB）
  maxImageBytes: Math.floor(2.5 * MB), // 图片解码后上限
  maxInkValue: 600000, // ink 三字段上限（10 分钟；含 ms，能容纳 5–8 分钟动线的 30–48 万毫秒）
  maxNestedDepth: 4, // JSON 嵌套深度上限（防深嵌套炸弹）
  defaultListLimit: 24,
  maxListLimit: 60,
  defaultReportsLimit: 20,
  maxReportsLimit: 60,
  maxMessageCount: 20, // agent 对话历史条数上限
  maxMessageLength: 500, // 单条消息字符上限
  maxNoteLength: 80, // 筛查/旅程备注字符上限（与 ASSESSMENT.maxNoteLength 一致）
  saveLimit: Object.freeze({ max: 6, windowMs: 10 * 60 * 1000 }), // 画卷保存：6 次 / 10 分钟 / IP（v1 兼容）
  reportLimit: Object.freeze({ max: 30, windowMs: 10 * 60 * 1000 }), // 报告保存：30 次 / 10 分钟 / IP（SPEC §4.4）
  agentLimit: Object.freeze({ max: 20, windowMs: 10 * 60 * 1000 }), // agent：20 次 / 10 分钟 / IP
  readLimit: Object.freeze({ max: 120, windowMs: 60 * 1000 }), // 读：120 次 / 分钟 / IP
  shutdownTimeoutMs: 5000
});

const CONFIG_OVERRIDE_KEYS = new Set([
  'port', 'host', 'dataDir', 'publicDir', 'trustProxy', 'noStatic', 'rateLimitEnabled',
  'maxBodyBytes', 'maxReportBodyBytes', 'maxImageBytes', 'maxInkValue', 'maxNestedDepth',
  'defaultListLimit', 'maxListLimit', 'defaultReportsLimit', 'maxReportsLimit',
  'maxMessageCount', 'maxMessageLength', 'maxNoteLength',
  'saveLimit', 'reportLimit', 'agentLimit', 'readLimit', 'shutdownTimeoutMs',
  'adminToken', 'clientHashPepper', 'agentMode',
  'llmBaseUrl', 'llmApiKey', 'llmModel', 'llmTimeoutMs',
  'consentVersion', 'retentionDays'
]);

const LIMIT_KEYS = new Set(['saveLimit', 'reportLimit', 'agentLimit', 'readLimit']);

function readBool(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value).trim().toLowerCase();
  if (['1', 'true', 'yes', 'on'].includes(text)) return true;
  if (['0', 'false', 'no', 'off'].includes(text)) return false;
  return undefined;
}

/** RATE_LIMIT=off|0|false|disabled 关闭限流（仅本地/测试用） */
function readRateLimitEnabled(value) {
  if (value === undefined || value === null || value === '') return undefined;
  const text = String(value).trim().toLowerCase();
  if (['off', '0', 'false', 'no', 'disabled'].includes(text)) return false;
  if (['on', '1', 'true', 'yes', 'enabled'].includes(text)) return true;
  return undefined;
}

function readPort(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  const port = Number(value);
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`PORT 必须是 0..65535 的整数，收到：${JSON.stringify(String(value))}`);
  }
  return port;
}

function readPositiveInt(value, fallback, name) {
  if (value === undefined || value === null || value === '') return fallback;
  const number = Number(value);
  if (!Number.isInteger(number) || number <= 0) {
    throw new Error(`${name} 必须是正整数，收到：${JSON.stringify(String(value))}`);
  }
  return number;
}

function readString(value, fallback = '') {
  if (value === undefined || value === null) return fallback;
  const text = String(value).trim();
  return text.length > 0 ? text : fallback;
}

function readAgentMode(value) {
  const mode = readString(value, DEFAULTS.agentMode);
  if (!AGENT_MODES.has(mode)) throw new Error(`AGENT_MODE 只能是 scripted|auto，收到：${JSON.stringify(mode)}`);
  return mode;
}

/** 相对路径按 process.cwd() 解析；绝对路径保持不变 */
function readPath(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  return path.resolve(process.cwd(), String(value));
}

/**
 * 合并默认值 + 环境变量 + 命令行参数 + 测试覆盖项。
 * @param {{env?: Record<string,string|undefined>, argv?: string[], overrides?: Record<string, unknown>}} [input]
 */
export function resolveConfig({ env = process.env, argv = [], overrides = {} } = {}) {
  const config = {
    port: readPort(env.PORT, DEFAULTS.port),
    host: (env.HOST && String(env.HOST).trim()) || DEFAULTS.host,
    dataDir: readPath(env.DATA_DIR, DEFAULTS.dataDir),
    publicDir: readPath(env.PUBLIC_DIR, DEFAULTS.publicDir),
    trustProxy: readBool(env.TRUST_PROXY) ?? DEFAULTS.trustProxy,
    noStatic: Array.isArray(argv) && argv.includes('--no-static'),
    rateLimitEnabled: readRateLimitEnabled(env.RATE_LIMIT) ?? DEFAULTS.rateLimitEnabled,
    adminToken: readString(env.ADMIN_TOKEN, DEFAULTS.adminToken),
    agentMode: readAgentMode(env.AGENT_MODE),
    llmBaseUrl: readString(env.LLM_BASE_URL, DEFAULTS.llmBaseUrl),
    llmApiKey: readString(env.LLM_API_KEY, DEFAULTS.llmApiKey),
    llmModel: readString(env.LLM_MODEL, DEFAULTS.llmModel),
    llmTimeoutMs: readPositiveInt(env.LLM_TIMEOUT_MS, DEFAULTS.llmTimeoutMs, 'LLM_TIMEOUT_MS'),
    consentVersion: readString(env.CONSENT_VERSION, DEFAULTS.consentVersion),
    retentionDays: readPositiveInt(env.RETENTION_DAYS, DEFAULTS.retentionDays, 'RETENTION_DAYS'),
    maxBodyBytes: DEFAULTS.maxBodyBytes,
    maxReportBodyBytes: DEFAULTS.maxReportBodyBytes,
    maxImageBytes: DEFAULTS.maxImageBytes,
    maxInkValue: DEFAULTS.maxInkValue,
    maxNestedDepth: DEFAULTS.maxNestedDepth,
    defaultListLimit: DEFAULTS.defaultListLimit,
    maxListLimit: DEFAULTS.maxListLimit,
    defaultReportsLimit: DEFAULTS.defaultReportsLimit,
    maxReportsLimit: DEFAULTS.maxReportsLimit,
    maxMessageCount: DEFAULTS.maxMessageCount,
    maxMessageLength: DEFAULTS.maxMessageLength,
    maxNoteLength: DEFAULTS.maxNoteLength,
    saveLimit: {
      max: readPositiveInt(env.SAVE_LIMIT_MAX, DEFAULTS.saveLimit.max, 'SAVE_LIMIT_MAX'),
      windowMs: readPositiveInt(env.SAVE_LIMIT_WINDOW_MS, DEFAULTS.saveLimit.windowMs, 'SAVE_LIMIT_WINDOW_MS')
    },
    reportLimit: {
      max: readPositiveInt(env.REPORT_LIMIT_MAX, DEFAULTS.reportLimit.max, 'REPORT_LIMIT_MAX'),
      windowMs: readPositiveInt(env.REPORT_LIMIT_WINDOW_MS, DEFAULTS.reportLimit.windowMs, 'REPORT_LIMIT_WINDOW_MS')
    },
    agentLimit: {
      max: readPositiveInt(env.AGENT_LIMIT_MAX, DEFAULTS.agentLimit.max, 'AGENT_LIMIT_MAX'),
      windowMs: readPositiveInt(env.AGENT_LIMIT_WINDOW_MS, DEFAULTS.agentLimit.windowMs, 'AGENT_LIMIT_WINDOW_MS')
    },
    readLimit: {
      max: readPositiveInt(env.READ_LIMIT_MAX, DEFAULTS.readLimit.max, 'READ_LIMIT_MAX'),
      windowMs: readPositiveInt(env.READ_LIMIT_WINDOW_MS, DEFAULTS.readLimit.windowMs, 'READ_LIMIT_WINDOW_MS')
    },
    shutdownTimeoutMs: DEFAULTS.shutdownTimeoutMs,
    clientHashPepper: readString(env.CLIENT_HASH_PEPPER, DEFAULTS.clientHashPepper),
    clientHashPepperIsDev: false
  };
  config.clientHashPepperIsDev = config.clientHashPepper === DEV_CLIENT_HASH_PEPPER;

  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value === undefined) continue;
    if (key === 'limits' && value && typeof value === 'object') {
      if (value.save && typeof value.save === 'object') config.saveLimit = { ...config.saveLimit, ...value.save };
      if (value.read && typeof value.read === 'object') config.readLimit = { ...config.readLimit, ...value.read };
      if (value.report && typeof value.report === 'object') config.reportLimit = { ...config.reportLimit, ...value.report };
      if (value.agent && typeof value.agent === 'object') config.agentLimit = { ...config.agentLimit, ...value.agent };
      continue;
    }
    if (!CONFIG_OVERRIDE_KEYS.has(key)) continue;
    if (LIMIT_KEYS.has(key)) {
      config[key] = { ...config[key], ...value };
      continue;
    }
    config[key] = value;
  }

  config.port = readPort(config.port, DEFAULTS.port);
  config.maxBodyBytes = readPositiveInt(config.maxBodyBytes, DEFAULTS.maxBodyBytes, 'maxBodyBytes');
  config.maxReportBodyBytes = readPositiveInt(config.maxReportBodyBytes, DEFAULTS.maxReportBodyBytes, 'maxReportBodyBytes');
  config.maxImageBytes = readPositiveInt(config.maxImageBytes, DEFAULTS.maxImageBytes, 'maxImageBytes');
  config.maxInkValue = readPositiveInt(config.maxInkValue, DEFAULTS.maxInkValue, 'maxInkValue');
  config.maxNestedDepth = readPositiveInt(config.maxNestedDepth, DEFAULTS.maxNestedDepth, 'maxNestedDepth');
  config.defaultListLimit = readPositiveInt(config.defaultListLimit, DEFAULTS.defaultListLimit, 'defaultListLimit');
  config.maxListLimit = readPositiveInt(config.maxListLimit, DEFAULTS.maxListLimit, 'maxListLimit');
  config.defaultReportsLimit = readPositiveInt(config.defaultReportsLimit, DEFAULTS.defaultReportsLimit, 'defaultReportsLimit');
  config.maxReportsLimit = readPositiveInt(config.maxReportsLimit, DEFAULTS.maxReportsLimit, 'maxReportsLimit');
  config.maxMessageCount = readPositiveInt(config.maxMessageCount, DEFAULTS.maxMessageCount, 'maxMessageCount');
  config.maxMessageLength = readPositiveInt(config.maxMessageLength, DEFAULTS.maxMessageLength, 'maxMessageLength');
  config.maxNoteLength = readPositiveInt(config.maxNoteLength, DEFAULTS.maxNoteLength, 'maxNoteLength');
  for (const key of LIMIT_KEYS) {
    config[key].max = readPositiveInt(config[key].max, DEFAULTS[key].max, `${key}.max`);
    config[key].windowMs = readPositiveInt(config[key].windowMs, DEFAULTS[key].windowMs, `${key}.windowMs`);
  }
  config.host = String(config.host || DEFAULTS.host);
  config.trustProxy = Boolean(config.trustProxy);
  config.noStatic = Boolean(config.noStatic);
  config.rateLimitEnabled = Boolean(config.rateLimitEnabled);
  config.agentMode = readAgentMode(config.agentMode);
  config.adminToken = String(config.adminToken ?? '').trim();
  config.clientHashPepper = String(config.clientHashPepper || DEV_CLIENT_HASH_PEPPER);
  config.clientHashPepperIsDev = config.clientHashPepper === DEV_CLIENT_HASH_PEPPER;
  config.llmTimeoutMs = readPositiveInt(config.llmTimeoutMs, DEFAULTS.llmTimeoutMs, 'llmTimeoutMs');
  config.dataDir = path.resolve(process.cwd(), String(config.dataDir));
  config.publicDir = path.resolve(process.cwd(), String(config.publicDir));
  /** LLM 是否真的可用（auto + baseUrl + model 齐全才启用） */
  config.llmConfigured = config.agentMode === 'auto' && config.llmBaseUrl.length > 0 && config.llmModel.length > 0;
  return config;
}