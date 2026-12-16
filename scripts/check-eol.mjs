// 行尾守卫：对比工作区与 HEAD，已跟踪文件的主导行尾发生变化就报错并列出文件。
// 用法：npm run check:eol
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** 主导行尾：crlf / lf / mixed；无换行或二进制返回 null。 */
function dominantEol(buffer) {
  if (buffer.includes(0)) return null;
  let crlf = 0;
  let lf = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    if (buffer[i] !== 10) continue;
    if (i > 0 && buffer[i - 1] === 13) crlf += 1;
    else lf += 1;
  }
  if (crlf === 0 && lf === 0) return null;
  if (crlf === lf) return "mixed";
  return crlf > lf ? "crlf" : "lf";
}

const changed = git(["diff", "--name-only", "-z", "HEAD", "--"]).split("\0").filter(Boolean);
const bad = [];

for (const name of changed) {
  const worktreePath = join(root, name);
  if (!existsSync(worktreePath)) continue;
  const worktree = readFileSync(worktreePath);
  if (worktree.includes(0)) continue;

  let head;
  try {
    head = execFileSync("git", ["show", `HEAD:${name}`], { cwd: root, maxBuffer: 64 * 1024 * 1024 });
  } catch {
    continue; // 新增文件在 HEAD 里没有，无从比较
  }
  const before = dominantEol(head);
  const after = dominantEol(worktree);
  if (before && after && before !== after) bad.push({ name, before, after });
}

if (bad.length > 0) {
  console.error(`✘ 行尾检查失败：${bad.length} 个文件的主导行尾与 HEAD 不一致`);
  for (const item of bad) console.error(`  ${item.name}: ${item.before} -> ${item.after}`);
  console.error("请恢复原行尾（源码 LF；flight.ts 暂为 CRLF）后再提交。");
  process.exit(1);
}
console.log(`✔ 行尾检查通过：${changed.length} 个与 HEAD 有差异的已跟踪文件主导行尾未变`);
