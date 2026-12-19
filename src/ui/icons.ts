/* 线条图标：与左栏 / 右栏同一视觉语言（24×24 视框、线宽 1.8、圆角端点、无填充）。
 */
const BODY: Record<string, string> = {
  card: '<rect x="2.5" y="6" width="19" height="12" rx="2.6"/><path d="M2.5 10.4h19"/>',
  "card-chip":
    '<rect x="2.5" y="6" width="19" height="12" rx="2.6"/><rect x="7" y="12" width="4.6" height="3.6" rx="0.8"/><path d="M9.3 12v3.6M7 13.8h4.6"/>',
  "card-globe":
    '<rect x="2.5" y="6" width="19" height="12" rx="2.6"/><circle cx="16.2" cy="12" r="3.1"/><path d="M13.1 12h6.2M16.2 8.9v6.2"/>',
  "card-contactless":
    '<rect x="2.5" y="6" width="19" height="12" rx="2.6"/><path d="M7.4 11.2a3.4 3.4 0 0 1 0 1.6M9.8 10.2a5.6 5.6 0 0 1 0 3.6"/>',
  // 卫星链路：星体 + 两侧太阳翼 + 上行信号弧
  starnet:
    '<rect x="9.4" y="8.8" width="5.2" height="6.4" rx="1.3"/><path d="M9.4 12H5.6M14.6 12h3.8"/>' +
    '<rect x="2.2" y="9.9" width="3.4" height="4.2" rx="0.8"/><rect x="18.4" y="9.9" width="3.4" height="4.2" rx="0.8"/>' +
    '<path d="M12 8.8V6.2"/><path d="M9.8 4.9a3.1 3.1 0 0 1 4.4 0"/><path d="M8 3.2a5.6 5.6 0 0 1 8 0"/>',
  blackhole:
    '<circle cx="12" cy="12" r="3.2"/><ellipse cx="12" cy="12" rx="9.6" ry="4" transform="rotate(-18 12 12)"/><path d="M17.6 7.4l4-2.6M6.4 16.6l-4 2.6"/>',
  btcex: '<path d="M12 2.8 20 7.4v9.2L12 21.2 4 16.6V7.4z"/><path d="M8.6 12.2l2.6 2.6 4.4-4.8"/>',
  wallet:
    '<rect x="3" y="6.5" width="18" height="12" rx="3"/><path d="M3 10h12.5"/><circle cx="18" cy="14" r="1.1"/>',
  chat: '<path d="M4 6.4h16v9.2H9.6L5.4 19v-3.4H4z"/>',
  chip: '<rect x="7" y="7" width="10" height="10" rx="1.6"/><path d="M9.5 7V4.5M14.5 7V4.5M9.5 19.5V17M14.5 19.5V17M7 9.5H4.5M7 14.5H4.5M19.5 9.5H17M19.5 14.5H17"/>',
  transfer: '<path d="M4 9h13l-3-3M20 15H7l3 3"/>',
  swipe:
    '<rect x="2.8" y="7" width="12.4" height="10" rx="2.4"/><path d="M17.6 12h3.6m-1.6-1.6L21.2 12l-1.6 1.6"/>',
};

const FALLBACK = '<circle cx="12" cy="12" r="8"/><path d="M12 8.2v4.4M12 15.6v.4"/>';

export function iconSvg(id: string, size = 22): string {
  if (["visa", "mastercard", "unionpay", "jcb"].includes(id)) {
    const crop = id === "visa" ? "15 16 400 135" : id === "mastercard" ? "15 175 400 240" : "";
    const bounds =
      id === "visa" ? 'x="0" y="5.925" width="36" height="12.15"' : 'x="0" y="1.2" width="36" height="21.6"';
    const image = crop
      ? '<image href="/pay/networks.png" width="450" height="432"/>'
      : `<image href="/pay/${id}.png" width="36" height="24"/>`;
    return `<svg width="${size * 1.5}" height="${size}" viewBox="0 0 36 24" aria-hidden="true">${crop ? `<svg ${bounds} viewBox="${crop}" overflow="hidden" preserveAspectRatio="xMidYMid meet">${image}</svg>` : image}</svg>`;
  }
  if (id === "apple" || id === "google") {
    const mark =
      id === "apple"
        ? '<path d="M8 7C8 5 9 3 12 3c0 2-2 4-4 4Zm6 2c-3 2-2 6 1 7-3 7-4 3-7 3s-4 4-7-4C-1 9 3 6 6 8c3 1 5-3 8 1Z"/>'
        : '<path fill="none" stroke="currentColor" stroke-width="2.7" d="M14 7a7 7 0 1 0 1.6 5H9"/>';
    return `<svg viewBox="0 0 40 24" width="${size * 1.7}" height="${size}" fill="currentColor" aria-hidden="true">${mark}<text x="17" y="17" font-family="Arial" font-size="13" letter-spacing="-0.7">Pay</text></svg>`;
  }
  const body = BODY[id] ?? FALLBACK;
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${body}</svg>`;
}

/** 生成图标节点，供需要 DOM 元素的地方使用 */
export function iconEl(id: string, size = 22): SVGSVGElement {
  const host = document.createElement("div");
  host.innerHTML = iconSvg(id, size);
  return host.firstElementChild as SVGSVGElement;
}
