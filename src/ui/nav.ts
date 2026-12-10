/* 导航：左栏分页、左栏收起、右栏展开收起、首页搜索框跳转。
   这里只管「切哪一页」，页面内部的逻辑由各自的模块负责——
   进入路线页时通过 hooks.onShowRoute 通知路线页重新摆一次飞船位置。 */

export interface NavHooks {
  /** 切到路线页之后调用（星图隐藏时算出的坐标需要重算）。 */
  onShowRoute: () => void;
}

export function initNav(hooks: NavHooks): void {
  const tabs = document.querySelectorAll<HTMLButtonElement>("[data-p]");

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => {
      const target = tab.dataset.p ?? "";

      tabs.forEach((other) => other.classList.toggle("on", other === tab));
      document
        .querySelectorAll<HTMLElement>("main section")
        .forEach((section) => section.classList.toggle("on", section.id === target));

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
  document.querySelectorAll<HTMLButtonElement>("aside .b:not(#more)").forEach((button) => {
    button.addEventListener("click", () => button.classList.toggle("on"));
  });

  // 右栏本身默认收起，点最上面那个展开；⋮ 只表示展开状态
  const more = document.querySelector<HTMLButtonElement>("#more");
  more?.addEventListener("click", () => {
    const aside = document.querySelector("aside");
    if (!aside) return;
    aside.classList.toggle("shut");
    const open = !aside.classList.contains("shut");
    more.classList.remove("on");
    more.setAttribute("aria-expanded", open ? "true" : "false");
  });
}
