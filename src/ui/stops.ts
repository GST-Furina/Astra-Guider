import { isEnglish } from "./lang.ts";
import { starName } from "./voyage-labels.ts";

export function stopEditor(host: HTMLElement, ids: string[], stops: string[], update: (next: string[]) => void, blocked = "") {
  const en = isEnglish();
  host.replaceChildren();
  host.classList.add("stops");
  if (blocked) {
    host.textContent = blocked;
    return;
  }
  const picker = document.createElement("select");
  const label = en ? "Add waypoint" : "添加途经点";
  picker.ariaLabel = label;
  picker.disabled = stops.length >= 12;
  picker.add(new Option(label + " · " + stops.length + "/12", ""));
  for (const id of ids) picker.add(new Option(starName(id), id));
  picker.onchange = () => {
    if (picker.value) update([...stops, picker.value]);
  };
  host.append(picker);
  stops.forEach((id, i) => {
    const row = document.createElement("div");
    const name = document.createElement("span");
    name.textContent = (i+1) + ". " + starName(id);
    row.append(name);
    for (const delta of [-1, 1, 0]) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "pick small";
      b.textContent = delta < 0 ? "↑" : delta ? "↓" : "×";
      b.ariaLabel = (delta < 0 ? (en ? "Move up " : "上移") : delta ? (en ? "Move down " : "下移") : (en ? "Remove " : "删除")) + name.textContent;
      b.disabled = !stops[i+delta];
      b.onclick = () => {
        const next = [...stops];
        next.splice(i, 1);
        if (delta) next.splice(i+delta, 0, id);
        update(next);
      };
      row.append(b);
    }
    host.append(row);
  });
}
