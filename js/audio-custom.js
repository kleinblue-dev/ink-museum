// audio-custom.js — 本机自定义背景音乐（合法解法：用户自己设备里的音频，只存本机、不上传）。
// 存储：IndexedDB `ink-museum.audio` / store `files` / key `custom`，记录 {blob,name,size,type,savedAt}。
// 浏览器能力缺失（无 IndexedDB / 隐私模式 / 配额不足）一律静默降级：返回 null，不抛。
// 不内置任何第三方音频；不写死用户可见文案（文案由 AUDIO.labels 提供，本模块只回错误码）。

export const CUSTOM_AUDIO_DB = 'ink-museum.audio';
export const CUSTOM_AUDIO_STORE = 'files';
export const CUSTOM_AUDIO_KEY = 'custom';
export const CUSTOM_AUDIO_MAX_BYTES = 12 * 1024 * 1024;

// 校验：返回 null=可用；'unsupported'=类型不支持/空文件；'limit'=超过 12MB。
export function customAudioError(file) {
  if (!file || typeof file !== 'object') return 'unsupported';
  const type = typeof file.type === 'string' ? file.type : '';
  const size = Number(file.size);
  if (type.indexOf('audio/') !== 0) return 'unsupported';
  if (!Number.isFinite(size) || size <= 0) return 'unsupported';
  if (size > CUSTOM_AUDIO_MAX_BYTES) return 'limit';
  return null;
}

// 展示用文件名：去空、截断到 limit（默认 42 字符，末位用省略号）。
export function customAudioDisplayName(name, limit) {
  const raw = typeof name === 'string' ? name.trim() : '';
  if (!raw) return '';
  const max = Number.isFinite(Number(limit)) && Number(limit) > 8 ? Math.round(Number(limit)) : 42;
  return raw.length > max ? raw.slice(0, max - 1) + '…' : raw;
}

// 元数据（报告/设置页展示用）：name 截断展示、size 取整字节、sizeKb 取整 KB（>0 至少 1）。
export function customAudioMeta(file) {
  if (!file || typeof file !== 'object') return null;
  const size = Math.max(0, Math.round(Number(file.size) || 0));
  return {
    name: customAudioDisplayName(file.name),
    size,
    sizeKb: size >= 1024 ? Math.round(size / 1024) : size > 0 ? 1 : 0,
    type: typeof file.type === 'string' ? file.type : ''
  };
}

function openCustomDb() {
  return new Promise((resolve) => {
    try {
      const factory = typeof indexedDB !== 'undefined' ? indexedDB : null;
      if (!factory || typeof factory.open !== 'function') {
        resolve(null);
        return;
      }
      const request = factory.open(CUSTOM_AUDIO_DB, 1);
      request.onupgradeneeded = () => {
        try {
          const db = request.result;
          if (db && db.objectStoreNames && !db.objectStoreNames.contains(CUSTOM_AUDIO_STORE)) {
            db.createObjectStore(CUSTOM_AUDIO_STORE);
          }
        } catch (err) {
          /* ignore */
        }
      };
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
      request.onblocked = () => resolve(null);
    } catch (err) {
      resolve(null);
    }
  });
}

function transactionDone(tx) {
  return new Promise((resolve) => {
    try {
      tx.oncomplete = () => resolve(true);
      tx.onerror = () => resolve(false);
      tx.onabort = () => resolve(false);
    } catch (err) {
      resolve(false);
    }
  });
}

function closeDb(db) {
  try {
    if (db && typeof db.close === 'function') db.close();
  } catch (err) {
    /* ignore */
  }
}

// 保存：成功 → {name,size,type}；校验失败/无 IDB/写失败 → null（静默）。
export async function saveCustomAudio(file) {
  try {
    if (customAudioError(file)) return null;
    const db = await openCustomDb();
    if (!db) return null;
    const meta = customAudioMeta(file);
    const record = {
      blob: file,
      name: meta.name,
      size: meta.size,
      type: meta.type,
      savedAt: Date.now()
    };
    const tx = db.transaction(CUSTOM_AUDIO_STORE, 'readwrite');
    tx.objectStore(CUSTOM_AUDIO_STORE).put(record, CUSTOM_AUDIO_KEY);
    const ok = await transactionDone(tx);
    closeDb(db);
    return ok ? { name: meta.name, size: meta.size, type: meta.type } : null;
  } catch (err) {
    return null;
  }
}

// 读取：命中 → {blob,name,size,type,savedAt}；无记录/无 IDB/坏记录 → null。
export async function loadCustomAudio() {
  try {
    const db = await openCustomDb();
    if (!db) return null;
    const record = await new Promise((resolve) => {
      try {
        const tx = db.transaction(CUSTOM_AUDIO_STORE, 'readonly');
        const request = tx.objectStore(CUSTOM_AUDIO_STORE).get(CUSTOM_AUDIO_KEY);
        request.onsuccess = () => resolve(request.result || null);
        request.onerror = () => resolve(null);
        tx.onabort = () => resolve(null);
      } catch (err) {
        resolve(null);
      }
    });
    closeDb(db);
    if (!record || typeof record !== 'object' || !record.blob) return null;
    const size = Number(record.size) || Number(record.blob.size) || 0;
    if (!(size > 0) || size > CUSTOM_AUDIO_MAX_BYTES) return null;
    return {
      blob: record.blob,
      name: customAudioDisplayName(record.name),
      size: Math.round(size),
      type: typeof record.type === 'string' ? record.type : '',
      savedAt: Number(record.savedAt) || 0
    };
  } catch (err) {
    return null;
  }
}

// 清除：无 IDB 也返回 false；不抛。
export async function clearCustomAudio() {
  try {
    const db = await openCustomDb();
    if (!db) return false;
    const tx = db.transaction(CUSTOM_AUDIO_STORE, 'readwrite');
    tx.objectStore(CUSTOM_AUDIO_STORE).delete(CUSTOM_AUDIO_KEY);
    const ok = await transactionDone(tx);
    closeDb(db);
    return Boolean(ok);
  } catch (err) {
    return false;
  }
}