// Runs inside the page, including tests which switch locale mid-scenario.
export function switchLanguage(value) {
  document.getElementById("astra-cog").click();
  const modal = document.getElementById("astra-preferences");
  const select = modal.querySelector("#settings-language");
  if (!modal.open || !select || document.getElementById("lang")) throw Error("Settings language entry");
  select.value = value;
  select.dispatchEvent(new Event("change", { bubbles: true }));
  if (document.documentElement.lang !== (value === "en" ? "en" : "zh-CN") ||
      modal.querySelector("#settings-language").value !== value) throw Error("Language change");
  modal.close();
}
