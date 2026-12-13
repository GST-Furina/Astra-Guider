/* 飞行特效的「轮次」：一次 beginFlight 算一轮。

   旧做法是停止后开一个 250ms 的静默时间窗（starmap 里的 fxSilentUntil），
   用挂钟挡住停止瞬间的残留重摆船。它有两个毛病：

   1. 判据是时间而不是轮次：窗口一过，任何残留帧照样能把虫洞图标重新点亮；
   2. 窗口会误伤下一趟：「停止后 250ms 内重新开始」时，新一轮第一个虫洞口的
      绽开正好落在窗口里，被一起吞掉。

   现在只认轮次：停止时把当前轮次关掉，关着的轮次不渲染任何特效；重新开始时
   要么换新轮次（新的航程），要么把同一轮重新打开（暂停后继续，已经亮过的
   图标不会重复点亮）。整套判断不读挂钟，纯函数，可以直接测。
 */

export interface FxRunState {
  /** 轮次号：每次新的航程 +1，用来区分「上一轮的残留」与「本轮」 */
  run: number;
  /** 只有开着的轮次才渲染特效；停止/清空后为 false */
  open: boolean;
}

/** 空闲态：没有航程。 */
export const FX_IDLE: FxRunState = { run: 0, open: false };

/** 起飞：换一轮并打开。 */
export function beginFxRun(state: FxRunState): FxRunState {
  return { run: state.run + 1, open: true };
}

/** 停止/清空：关轮，保留轮次号，好让 resumeFxRun 认得出是同一轮。 */
export function endFxRun(state: FxRunState): FxRunState {
  return state.open ? { run: state.run, open: false } : state;
}

/** 暂停后继续：同一轮重新打开（图标「亮过」的记录不会被重置）。 */
export function resumeFxRun(state: FxRunState): FxRunState {
  return state.open ? state : { run: state.run, open: true };
}

export interface FxPulse {
  /** 阶段内唯一键：同一阶段重复渲染不会重复点亮 */
  key: string;
  /** 要点亮的虫洞口（恒星 id） */
  ids: string[];
}

export interface FxPulseFrame {
  legIndex: number;
  /** FlightFrame 的阶段名，这里只认虫洞相关的几个 */
  phase: string;
  from: string;
  to: string;
}

/**
 * 这一帧该点亮哪些虫洞口：
 * 关着的轮次一律不亮（属于上一轮的残留帧），
 * 进洞前亮入口、进洞时两端一起亮、出洞时亮出口（即「绽开」）。
 */
export function pulseFor(state: FxRunState, frame: FxPulseFrame): FxPulse | null {
  if (!state.open) return null;
  switch (frame.phase) {
    case "worm-approach":
      return { key: `${frame.legIndex}:approach`, ids: [frame.from] };
    case "worm-entry":
      return { key: `${frame.legIndex}:entry`, ids: [frame.from, frame.to] };
    case "worm-exit":
      return { key: `${frame.legIndex}:exit-bloom`, ids: [frame.to] };
    default:
      return null;
  }
}
