/* 极小的本地存储封装：读不出来就当作没有（无 localStorage、隐私模式、被禁用都不炸）。
 * 另带一个本地 schema 版本号（astra:schema）与迁移注册表：当前所有键属于版本 1。 */

const PREFIX = "astra:";

export function readStored(key: string): string | null {
  try {
    return window.localStorage.getItem(PREFIX + key);
  } catch {
    return null;
  }
}

export function writeStored(key: string, value: string): void {
  try {
    window.localStorage.setItem(PREFIX + key, value);
  } catch {
    // 存不了就算了，界面照常用
  }
}

/** 读一个「只允许若干取值」的设置：值不在白名单里（老版本存的、手改过的）就退回默认值。 */
export function readStoredChoice<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  const stored = readStored(key);
  return stored !== null && (allowed as readonly string[]).includes(stored) ? (stored as T) : fallback;
}


/* ---------- schema 版本与迁移 ---------- */

export const SCHEMA_KEY = "schema";
export const CURRENT_SCHEMA_VERSION = 1;

/** 迁移：把数据从 toVersion-1 升到 toVersion（键名已去掉 astra: 前缀）。 */
export type Migration = () => void;

const migrations = new Map<number, Migration>();
let diagnosticSink: ((message: string) => void) | null = null;

/** 注册一个目标版本的迁移（例如版本 2 的迁移用 registerMigration(2, fn)）。 */
export function registerMigration(toVersion: number, migrate: Migration): void {
  if (!Number.isInteger(toVersion) || toVersion < 1) return;
  migrations.set(toVersion, migrate);
}

/** 诊断通道：存储层发现异常（如版本比程序新）时记一条，不弹提示。 */
export function setDiagnosticSink(sink: ((message: string) => void) | null): void {
  diagnosticSink = sink;
}

function readSchemaVersion(): number {
  const raw = readStored(SCHEMA_KEY);
  if (raw === null) return 0;
  const text = raw.trim();
  if (!/^\d+$/.test(text)) return 0;
  const version = Number(text);
  return Number.isSafeInteger(version) && version >= 0 ? version : 0;
}

/**
 * 检查并升级本地存储版本：
 *  - 缺失 / 损坏 按 0 处理，依次跑迁移后写入当前版本（首次运行写 1）；
 *  - 版本比程序新：不降级、不清数据，只通过诊断通道记一条；
 *  - 其余情况幂等。
 */
export function ensureSchema(): number {
  const found = readSchemaVersion();
  if (found > CURRENT_SCHEMA_VERSION) {
    diagnosticSink?.(
      `存储版本 ${found} 高于当前程序支持的 ${CURRENT_SCHEMA_VERSION}；保留数据不降级`,
    );
    return found;
  }
  let version = found;
  while (version < CURRENT_SCHEMA_VERSION) {
    const next = version + 1;
    const migrate = migrations.get(next);
    try {
      migrate?.();
    } catch (error) {
      diagnosticSink?.(`存储迁移到版本 ${next} 失败：${error instanceof Error ? error.message : String(error)}`);
      return version;
    }
    version = next;
  }
  if (found !== CURRENT_SCHEMA_VERSION) writeStored(SCHEMA_KEY, String(CURRENT_SCHEMA_VERSION));
  return CURRENT_SCHEMA_VERSION;
}
