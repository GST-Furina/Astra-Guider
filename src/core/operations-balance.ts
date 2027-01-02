import type { State } from "./operations.ts";

export const scale = 10n ** 15n;
export const cr = (n: number) => BigInt(Math.round(n * 1e9)) * 1000000n;
export function display(n: bigint, digits = 15) {
  const v = n < 0n ? -n : n,
    k = 10n ** BigInt(digits);
  return (
    (n < 0n ? "-" : "") +
    v / k +
    ("." + String(v % k).padStart(digits, "0"))
      .replace(/0+$/, "")
      .replace(/\.$/, "")
  );
}

export function available(s: State) {
  return s.balance - (s.yardOrders ?? []).reduce((sum,o)=>sum+o.fee,0n) - (s.portOrders ?? []).reduce((sum,o)=>sum+o.price,0n) - s.jobs.reduce((x, j) => x + j.fee + (j.work?.fee??0n), 0n) - (s.rescues ?? []).reduce((x,r) => x+r.hold, 0n);
}
