#!/usr/bin/env bash
# tools/with-msvc.sh —— 在 Git Bash / MSYS2 里准备 Rust(MSVC) 的链接环境，然后执行命令。
#
# 为什么需要它：某些环境的 PATH 里有 winuxcmd 的 link.exe 占位脚本，cargo 会先找到它，
# 于是 `npm run tauri build` 报：
#   error: linking with `link.exe` failed: exit code 127
#   = note: winuxcmd: command not found: link
# 把 MSVC 的 bin 顶到 PATH 最前，同时给出 LIB / INCLUDE，链接才能过。
#
# 用法（仓库根目录）：
#   bash tools/with-msvc.sh npm run tauri build
#   bash tools/with-msvc.sh cargo build --release --manifest-path src-tauri/Cargo.toml
# 不带参数时只做探测、打印版本，不执行任何命令。
#
# 自动探测：vswhere.exe 找 VS 安装目录（这台上它不返回结果，会自动退回扫默认安装位置）
# → VC/Tools/MSVC 下版本最高且带 bin/Hostx64/x64/link.exe 的工具集
# → Windows Kits\10\Lib 下版本最高且带 um/x64/kernel32.lib 的 SDK。
# 探测不到就报错退出，不猜路径。
# 可用 ASTRA_MSVC（VS 根目录）与 ASTRA_WINSDK（Windows Kits\10 目录）手动指定。

set -euo pipefail

die() {
  printf 'with-msvc: %s\n' "$*" >&2
  exit 1
}

# 这台机器的 ls 在管道里会给 Windows 形式（C:\...\），和 MSYS 路径混用会拼出怪东西。
# 统一过一遍 cygpath -u，再去掉尾部斜杠。
norm() {
  local p
  p="$(cygpath -u "$1")"
  while [ "${p%/}" != "$p" ]; do p="${p%/}"; done
  printf '%s\n' "$p"
}

case "$(uname -s)" in
  MINGW* | MSYS* | CYGWIN*) ;;
  *) die "只能在 Windows 的 Git Bash / MSYS2 里运行（当前系统：$(uname -s)）" ;;
esac

# ---------- 1. Visual Studio 安装目录 ----------
VSWHERE='/c/Program Files (x86)/Microsoft Visual Studio/Installer/vswhere.exe'
VS="${ASTRA_MSVC:-}"

if [ -z "$VS" ] && [ -x "$VSWHERE" ]; then
  VS="$(
    "$VSWHERE" -latest -products '*' \
      -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 \
      -property installationPath 2>/dev/null | tr -d '\r' | head -n 1 || true
  )"
fi

# vswhere 空手而归时，扫默认安装位置，取 MSVC 工具集版本最高的那一个
if [ -z "$VS" ]; then
  VS="$(
    for base in '/c/Program Files/Microsoft Visual Studio' '/c/Program Files (x86)/Microsoft Visual Studio'; do
      for dir in "$base"/*/*/; do
        [ -d "$(norm "$dir")/VC/Tools/MSVC" ] || continue
        tool="$(ls -d "$(norm "$dir")"/VC/Tools/MSVC/*/ 2>/dev/null | sort -V | tail -n 1)"
        [ -n "$tool" ] || continue
        printf '%s\t%s\n' "$(basename "$(norm "$tool")")" "$(cygpath -w "$(norm "$dir")")"
      done
    done | sort -V | tail -n 1 | cut -f2-
  )"
fi

if [ -z "$VS" ]; then
  die "没找到带 C++ 工具集的 Visual Studio。
  需要安装「使用 C++ 的桌面开发」工作负载；
  或者用 ASTRA_MSVC 指定 VS 根目录，例如：
    ASTRA_MSVC='/c/Program Files/Microsoft Visual Studio/18/Community' bash tools/with-msvc.sh ..."
fi

MSVC_ROOT="$(norm "$VS")/VC/Tools/MSVC"
[ -d "$MSVC_ROOT" ] || die "$VS 下没有 VC/Tools/MSVC —— 这台 VS 没装 C++ 生成工具"

# ---------- 2. 最新的、带 x64 链接器的 MSVC 工具集 ----------
MSVC_DIR=""
while IFS= read -r raw; do
  [ -n "$raw" ] || continue
  dir="$(norm "$raw")"
  if [ -x "$dir/bin/Hostx64/x64/link.exe" ]; then
    MSVC_DIR="$dir"
  fi
done < <(ls -d "$MSVC_ROOT"/*/ 2>/dev/null | sort -V)

[ -n "$MSVC_DIR" ] || die "$MSVC_ROOT 下没有带 bin/Hostx64/x64/link.exe 的工具集"

# ---------- 3. Windows SDK ----------
SDK_ROOT="$(norm "${ASTRA_WINSDK:-/c/Program Files (x86)/Windows Kits/10}")"
[ -d "$SDK_ROOT" ] || die "没找到 Windows SDK：$SDK_ROOT（可用 ASTRA_WINSDK 指定 Windows Kits\\10 目录）"

SDK_VER=""
while IFS= read -r raw; do
  [ -n "$raw" ] || continue
  dir="$(norm "$raw")"
  if [ -f "$dir/um/x64/kernel32.lib" ]; then
    SDK_VER="$(basename "$dir")"
  fi
done < <(ls -d "$SDK_ROOT"/Lib/*/ 2>/dev/null | sort -V)

[ -n "$SDK_VER" ] || die "$SDK_ROOT/Lib 下没有带 um/x64/kernel32.lib 的 SDK 版本"

# ---------- 4. 写环境 ----------
# PATH 用这台 shell 认得的 Windows 形式（分号分隔），LIB / INCLUDE 同理；链接器只认反斜杠
WIN_MSVC="$(cygpath -w "$MSVC_DIR")"
WIN_SDK="$(cygpath -w "$SDK_ROOT")"

export PATH="$WIN_MSVC\\bin\\Hostx64\\x64;$WIN_SDK\\bin\\$SDK_VER\\x64;$PATH"
export LIB="$WIN_MSVC\\lib\\x64;$WIN_SDK\\Lib\\$SDK_VER\\ucrt\\x64;$WIN_SDK\\Lib\\$SDK_VER\\um\\x64"
export INCLUDE="$WIN_MSVC\\include;$WIN_SDK\\Include\\$SDK_VER\\ucrt;$WIN_SDK\\Include\\$SDK_VER\\um;$WIN_SDK\\Include\\$SDK_VER\\shared;$WIN_SDK\\Include\\$SDK_VER\\winrt"

# ---------- 5. 自检 ----------
# 说明：本机的 shell 包装层会在每次 bash 启动时把自己的 winuxcmd 前置到 PATH，
# 所以 `type -P link` 看到的未必是最终结果；真正生效的是 cargo 子进程继承的这份 PATH，
# 这里只确认字符串开头确实是 MSVC 的 bin。
case "$PATH" in
  "$WIN_MSVC"\\bin\\Hostx64\\x64\;* | "$MSVC_DIR"/bin/Hostx64/x64:*) ;;
  *) printf 'with-msvc: 警告：PATH 前置似乎没生效（开头是 %s）\n' "${PATH%%;*}" >&2 ;;
esac

[ -f "$MSVC_DIR/bin/Hostx64/x64/link.exe" ] || die "$MSVC_DIR 下的 link.exe 不存在"

printf 'with-msvc: MSVC %s, SDK %s\n' "$(basename "$MSVC_DIR")" "$SDK_VER" >&2

cd "$(dirname "$0")/.."

if [ "$#" -eq 0 ]; then
  printf 'with-msvc: link  %s\\bin\\Hostx64\\x64\\link.exe\n' "$WIN_MSVC"
  printf 'with-msvc: 环境已就绪；传命令给我执行，例如：bash tools/with-msvc.sh npm run tauri build\n'
  exit 0
fi

exec "$@"
