import { findTarget } from "../data/systems.ts";
import { STARS } from "../data/catalog.ts";
import type { OrderStatus } from "../core/orders.ts";
import { isEnglish, t } from "./lang.ts";

const STAR_NAME = new Map(STARS.map((star) => [star.id, star]));

const STATUS_LABELS: Record<OrderStatus, { zh: string; en: string }> = {
  waiting: { zh: "等待出发", en: "Waiting for departure" },
  flying: { zh: "航行中", en: "In flight" },
  arrived: { zh: "已抵达", en: "Arrived" },
  cancelled: { zh: "已取消", en: "Cancelled" },
};

export function starName(id: string): string {
  if (id === "home") return "HOME";
  const star = STAR_NAME.get(id) ?? findTarget(id);
  if (!star) return t({ zh: "未知恒星", en: "Unknown star" });
  return isEnglish() ? star.nameEn : star.nameZh;
}
export function statusName(status: OrderStatus): string {
  return t(STATUS_LABELS[status]);
}
