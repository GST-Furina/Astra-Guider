/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** 构建期开关：VITE_PERF=1 时打出来的包默认带启动打点（只在测启动时用）。 */
  readonly VITE_PERF?: string;
}

/** 构建期写入的应用版本（来自 package.json）。 */
declare const __APP_VERSION__: string;
