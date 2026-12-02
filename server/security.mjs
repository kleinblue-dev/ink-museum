// 墨馆后端 · 安全响应头（所有响应，含静态与错误）
// v2：media-src 允许 'self' data: blob:（本机自选音频用 URL.createObjectURL 生成 blob:，仅本页对象，无外链/不上传）；
//     base-uri/form-action 收紧为 'none'（本产品无表单提交）。
export const CSP_POLICY = "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self'; media-src 'self' data: blob:; base-uri 'none'; form-action 'none'";
export const PERMISSIONS_POLICY = 'geolocation=(), microphone=(), camera=(), payment=(), usb=(), magnetometer=(), gyroscope=(), accelerometer=()';

export const SECURITY_HEADERS = Object.freeze({
  'Content-Security-Policy': CSP_POLICY,
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': PERMISSIONS_POLICY
});

/**
 * @param {import('node:http').ServerResponse} res
 * @param {string} [reportUri] 非空时给 CSP 追加 report-uri（观察期用）
 */
export function applySecurityHeaders(res, reportUri = '') {
  for (const [key, value] of Object.entries(SECURITY_HEADERS)) res.setHeader(key, value);
  if (typeof reportUri === 'string' && reportUri.trim().length > 0) {
    res.setHeader('Content-Security-Policy', `${CSP_POLICY}; report-uri ${reportUri.trim()}`);
  }
}