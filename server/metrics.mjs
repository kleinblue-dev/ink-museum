// 墨馆后端 · 进程内指标（零依赖，环形缓冲）
// 只存计数与耗时，不存路径、IP、请求体或任何业务字段。
const BUCKETS = Object.freeze(['read', 'save', 'report', 'agent', 'adminAuth']);

function percentile(sorted, q) {
  if (sorted.length === 0) return 0;
  const index = Math.max(0, Math.min(sorted.length - 1, Math.ceil(q * sorted.length) - 1));
  return Math.round(sorted[index]);
}

/**
 * @param {{windowMs?: number, capacity?: number, now?: () => number}} [options]
 */
export function createMetrics({ windowMs = 10 * 60 * 1000, capacity = 1024, now = Date.now } = {}) {
  const size = Math.max(1, Math.floor(Number(capacity) || 1024));
  const samples = Array(size).fill(null);
  let cursor = 0;
  let recorded = 0;
  const blockedByBucket = { read: 0, save: 0, report: 0, agent: 0, adminAuth: 0 };
  let authFailed = 0;

  function recordHttp({ status = 200, ms = 0 } = {}) {
    samples[cursor] = { ts: now(), status: Number(status) || 200, ms: Math.max(0, Number(ms) || 0) };
    cursor = (cursor + 1) % size;
    recorded += 1;
  }

  function recordRateLimit(bucket) {
    const key = BUCKETS.includes(bucket) ? bucket : 'read';
    blockedByBucket[key] += 1;
  }

  function recordAdminAuthFailure() {
    authFailed += 1;
  }

  /** @param {{uptimeSec?: number, dbStats?: any, safetyEventsTotal?: number, now?: number}} [input] */
  function snapshot({ uptimeSec = 0, dbStats = null, safetyEventsTotal = 0, now: snapshotNow = now() } = {}) {
    const cutoff = snapshotNow - windowMs;
    const recent = [];
    const byStatus = { '2xx': 0, '4xx': 0, '5xx': 0 };
    const latencies = [];
    for (const sample of samples) {
      if (sample === null || sample.ts < cutoff) continue;
      recent.push(sample);
      const group = `${Math.floor(sample.status / 100)}xx`;
      if (Object.prototype.hasOwnProperty.call(byStatus, group)) byStatus[group] += 1;
      latencies.push(sample.ms);
    }
    latencies.sort((a, b) => a - b);
    return {
      time: new Date(snapshotNow).toISOString(),
      uptimeSec: Number(uptimeSec) || 0,
      http: {
        requests: recent.length,
        totalRecorded: recorded,
        byStatus,
        latencyMs: {
          p50: percentile(latencies, 0.5),
          p95: percentile(latencies, 0.95),
          max: latencies.length > 0 ? Math.round(latencies[latencies.length - 1]) : 0
        }
      },
      rateLimit: { blockedByBucket: { ...blockedByBucket } },
      admin: { authFailed },
      safety: { eventsTotal: Number(safetyEventsTotal) || 0 },
      dbStats: dbStats ?? null,
      memory: {
        rssBytes: process.memoryUsage().rss,
        heapUsedBytes: process.memoryUsage().heapUsed,
        heapTotalBytes: process.memoryUsage().heapTotal,
        externalBytes: process.memoryUsage().external
      }
    };
  }

  return { recordHttp, recordRateLimit, recordAdminAuthFailure, snapshot, reset() {
    samples.fill(null);
    cursor = 0;
    recorded = 0;
    for (const key of BUCKETS) blockedByBucket[key] = 0;
    authFailed = 0;
  } };
}
