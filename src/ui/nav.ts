/* 导航：左栏分页、左栏收起、右栏展开收起、首页搜索框跳转、钱包入口。
 * 这里只管「切哪一页」，页面内部的逻辑由各自的模块负责——
 * 进入路线页时通过 hooks.onShowRoute 通知路线页重新摆一次飞船位置。 */

export interface NavHooks {
  /** 切到路线页之后调用（星图隐藏时算出的坐标需要重算）。 */
  onShowRoute: () => void;
  /** 点右栏硬币按钮：切到钱包页，并让钱包自己回到入口视图。 */
  onOpenWallet: () => void;
}

/** 切页：只认 main 里的 section id；有同名侧栏项就一起高亮 */
export function showPage(id: string): void {
  document
    .querySelectorAll<HTMLElement>("main section")
    .forEach((section) => section.classList.toggle("on", section.id === id));

  // 布局按当前页面切换：首页与路线页显示全屏星图，其他页照旧滚动
  const main = document.querySelector<HTMLElement>("main");
  if (main) main.dataset.page = id;

  document.querySelectorAll<HTMLButtonElement>("[data-p]").forEach((tab) => {
    tab.classList.toggle("on", tab.dataset.p === id);
  });

  // 让页面模块知道「自己被显示」，回到某页时重新读一遍本地状态
  document.dispatchEvent(new CustomEvent("astra:page", { detail: id }));
}

export function initNav(hooks: NavHooks): void {
  const tabs = document.querySelectorAll<HTMLButtonElement>("[data-p]");

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.p ?? "";

      showPage(target);
      // 左栏切页后，右栏的钱包高亮要撤掉
      document.querySelector("#wallet-open")?.classList.remove("on");

      if (target === "route") hooks.onShowRoute();
    });
  });

  // 首页那句「规划一条航线」等价于点侧栏的路线
  document.querySelector("#search")?.addEventListener("click", () => {
    document.querySelector<HTMLButtonElement>('[data-p="route"]')?.click();
  });

  // 左栏收起 / 展开
  document.querySelector("#fold")?.addEventListener("click", () => {
    document.querySelector("#nav")?.classList.toggle("mini");
  });

  // 右栏那排占位按钮：点一下高亮。#more 是「展开/收起」本身，不参与高亮，
  // 否则收起后 ⋮ 还亮着，看着像还有一页没关。
  document.querySelectorAll<HTMLButtonElement>("#rail .b:not(#more):not(#wallet-open)").forEach((button) => {
    button.addEventListener("click", () => button.classList.toggle("on"));
  });

  // 钱包：切页 + 高亮，并通知钱包回到入口视图
  const walletButton = document.querySelector<HTMLButtonElement>("#wallet-open");
  walletButton?.addEventListener("click", () => {
    showPage("wallet");
    walletButton.classList.add("on");
    hooks.onOpenWallet();
  });

  // 右栏本身默认收起，点最上面那个展开；⋮ 只表示展开状态
  const more = document.querySelector<HTMLButtonElement>("#more");
  const rail = document.querySelector<HTMLElement>("#rail");
  more?.addEventListener("click", () => {
    if (!rail) return;
    rail.classList.toggle("shut");
    const open = !rail.classList.contains("shut");
    more.classList.remove("on");
    more.setAttribute("aria-expanded", open ? "true" : "false");
  });
}
