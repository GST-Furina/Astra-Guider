// 行尾守卫：直接检查工作区原始字节，避免 Git 换行规范化掩盖差异。
// 用法：npm run check:eol
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = execFileSync("git", ["rev-parse", "--show-toplevel"], { encoding: "utf8" }).trim();
const git = (args) => execFileSync("git", args, { cwd: root, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

/** 行尾：crlf / lf / mixed；无换行或二进制返回 null。 */
function rawEol(buffer, dominant) {
  if (buffer.includes(0)) return null;
  let crlf = 0;
  let lf = 0;
  for (let i = 0; i < buffer.length; i += 1) {
    if (buffer[i] !== 10) continue;
    if (i > 0 && buffer[i - 1] === 13) crlf += 1;
    else lf += 1;
  }
  if (crlf === 0 && lf === 0) return null;
  if (dominant) return lf > crlf ? "lf" : crlf > lf ? "crlf" : "mixed";
  if (crlf && lf) return "mixed";
  return crlf > lf ? "crlf" : "lf";
}

const paths = git(["ls-files", "-z"]);
const attrs = execFileSync("git", ["check-attr", "-z", "--stdin", "eol"],
  { cwd: root, input: paths, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 }).split("\0");
const bad = [];
let checked = 0;
for (let i = 0; i + 2 < attrs.length; i += 3) {
  const name = attrs[i], attr = attrs[i + 2];
  const implicit = attr !== "lf" && attr !== "crlf";
  const before = implicit ? "lf" : attr;
  const worktreePath = join(root, name);
  if (!existsSync(worktreePath)) continue;
  const worktree = readFileSync(worktreePath);
  if (worktree.includes(0)) continue;

  checked++;
  const after = rawEol(worktree, implicit);
  if (before && after && before !== after) bad.push({ name, before, after });
}

if (bad.length > 0) {
  console.error(`✘ 行尾检查失败：${bad.length} 个文件的行尾与行尾规则不一致`);
  for (const item of bad) console.error(`  ${item.name}: ${item.before} -> ${item.after}`);
  console.error("请恢复原行尾（源码 LF；flight.ts 暂为 CRLF）后再提交。");
  process.exit(1);
}
console.log(`✔ 行尾检查通过：${checked} 个已跟踪文件符合行尾规则`);
