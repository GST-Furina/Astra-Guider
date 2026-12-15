# 受控启动测量：交替运行 release exe，读取 %TEMP%\astra-boot.log 的分段与前端首绘。
# 用法（在仓库根）：
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/perf/measure-startup.ps1 -Exe <path> -Mode warm -Runs 10 -OutFile out.json
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts/perf/measure-startup.ps1 -Exe <path> -Mode cold -Runs 10 -OutFile cold.json
# 前置：exe 必须带 VITE_PERF=1 构建（前端默认开打点）；脚本自己设 ASTRA_PERF_LOG=1。
# 冷启动口径：每次启动前清空本应用的 WebView2 用户数据目录（profile），迫使 WebView2 重新初始化；
# 操作系统文件缓存仍可能是热的（测真正的“重启后冷启动”需要用户手动重启，脚本不重启机器）。
param(
  [Parameter(Mandatory = $true)][string]$Exe,
  [string]$ExeB = "",
  [string]$LabelB = "",
  [ValidateSet("", "A", "B")][string]$NoLogSide = "",
  [ValidateSet("warm", "cold")][string]$Mode = "warm",
  [int]$Runs = 10,
  [string]$OutFile = "",
  [string]$Label = "",
  [int]$TimeoutSeconds = 25,
  [string]$UserDataDir = "",
  [string]$LogPath = "",
  [int]$PollMs = 5
)

$ErrorActionPreference = "Stop"
$Exe = (Resolve-Path -LiteralPath $Exe).Path
if (-not [string]::IsNullOrWhiteSpace($ExeB)) {
  $ExeB = (Resolve-Path -LiteralPath $ExeB).Path
}
if ([string]::IsNullOrWhiteSpace($LogPath)) {
  $LogPath = Join-Path $env:TEMP "astra-boot.log"
}
if ([string]::IsNullOrWhiteSpace($UserDataDir)) {
  $UserDataDir = Join-Path $env:LOCALAPPDATA "com.gstfurina.astraguider\EBWebView"
}
if ([string]::IsNullOrWhiteSpace($Label)) {
  $Label = [System.IO.Path]::GetFileNameWithoutExtension($Exe)
}
if (-not [string]::IsNullOrWhiteSpace($ExeB) -and [string]::IsNullOrWhiteSpace($LabelB)) {
  $LabelB = [System.IO.Path]::GetFileNameWithoutExtension($ExeB)
}
$hasB = -not [string]::IsNullOrWhiteSpace($ExeB)
$totalLaunches = $Runs
if ($hasB) { $totalLaunches = $Runs * 2 }

Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class AstraWindowProbe {
  public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassNameW(IntPtr hWnd, StringBuilder sb, int max);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left, Top, Right, Bottom; }
  public static bool HasVisibleWindow(int pid) {
    bool found = false;
    EnumWindows(delegate(IntPtr hWnd, IntPtr lParam) {
      uint owner = 0;
      GetWindowThreadProcessId(hWnd, out owner);
      if (owner != (uint)pid || !IsWindowVisible(hWnd)) { return true; }
      // Tauri/tao 还有一个 14x14 的 "Tao Thread Event Target" 顶层窗口，启动约 100ms 就可见；
      // 只认真正的主窗口：类名 "Tauri Window" 且尺寸像主窗口。
      var cls = new StringBuilder(64);
      GetClassNameW(hWnd, cls, cls.Capacity);
      RECT r;
      if (cls.ToString() == "Tauri Window" && GetWindowRect(hWnd, out r) &&
          (r.Right - r.Left) >= 200 && (r.Bottom - r.Top) >= 120) {
        found = true;
        return false;
      }
      return true;
    }, IntPtr.Zero);
    return found;
  }
}
"@

function Read-LogLines {
  param([string]$Path)
  if (-not (Test-Path -LiteralPath $Path)) { return @() }
  try {
    $stream = [System.IO.File]::Open($Path, [System.IO.FileMode]::Open, [System.IO.FileAccess]::Read, [System.IO.FileShare]::ReadWrite)
    try {
      $reader = New-Object System.IO.StreamReader($stream)
      $text = $reader.ReadToEnd()
      $reader.Close()
    } finally {
      $stream.Close()
    }
    return @($text -split "`r?`n" | Where-Object { $_ -ne "" })
  } catch {
    return @()
  }
}

function Parse-LogLines {
  param([string[]]$Lines)
  $marks = @{}
  $report = $null
  foreach ($line in $Lines) {
    if ($line -match '^frontend_report\t(.*)$') {
      $report = $Matches[1]
      continue
    }
    if ($line -match '^([^\t]+)\t([0-9]+(?:\.[0-9]+)?)ms$') {
      $label = $Matches[1]
      if (-not $marks.ContainsKey($label)) {
        $marks[$label] = [double]$Matches[2]
      }
    }
  }
  return @{ Marks = $marks; Report = $report }
}

function Get-KillProcessTree {
  param([int]$ProcessId)
  & taskkill.exe /PID $ProcessId /T /F 2>$null | Out-Null
}

function Remove-ColdProfile {
  param([string]$Path)
  for ($attempt = 0; $attempt -lt 8; $attempt++) {
    if (Test-Path -LiteralPath $Path) {
      Remove-Item -LiteralPath $Path -Recurse -Force -ErrorAction SilentlyContinue
    }
    if (-not (Test-Path -LiteralPath $Path)) { return $true }
    Start-Sleep -Milliseconds 250
  }
  return (-not (Test-Path -LiteralPath $Path))
}

function Get-Median {
  param([double[]]$Values)
  $sorted = @($Values | Sort-Object)
  $n = $sorted.Count
  if ($n -eq 0) { return $null }
  if ($n % 2 -eq 1) { return [double]$sorted[($n - 1) / 2] }
  return ([double]$sorted[$n / 2 - 1] + [double]$sorted[$n / 2]) / 2.0
}

function Get-Percentile {
  param([double[]]$Values, [double]$P)
  $sorted = @($Values | Sort-Object)
  $n = $sorted.Count
  if ($n -eq 0) { return $null }
  if ($n -eq 1) { return [double]$sorted[0] }
  $pos = ($n - 1) * $P
  $lo = [int][Math]::Floor($pos)
  $hi = [int][Math]::Ceiling($pos)
  if ($lo -eq $hi) { return [double]$sorted[$lo] }
  return ([double]$sorted[$lo] + ([double]$sorted[$hi] - [double]$sorted[$lo]) * ($pos - $lo))
}

function Get-Stats {
  param([double[]]$Values)
  $valid = @($Values | Where-Object { $_ -ne $null -and -not [double]::IsNaN($_) })
  if ($valid.Count -eq 0) { return $null }
  return [ordered]@{
    n = $valid.Count
    median = [Math]::Round((Get-Median -Values $valid), 1)
    q1 = [Math]::Round((Get-Percentile -Values $valid -P 0.25), 1)
    q3 = [Math]::Round((Get-Percentile -Values $valid -P 0.75), 1)
    max = [Math]::Round(([double]($valid | Measure-Object -Maximum).Maximum), 1)
  }
}

$previousPerfLog = $env:ASTRA_PERF_LOG
$env:ASTRA_PERF_LOG = "1"
$runsOut = New-Object System.Collections.ArrayList
$failures = 0

Write-Host ("[{0}] {1} runs_per_variant={2} exe={3}" -f $Label, $Mode, $Runs, $Exe)
if ($hasB) {
  Write-Host ("[{0}] {1} runs_per_variant={2} exe={3}  (alternating A/B, total {4})" -f $LabelB, $Mode, $Runs, $ExeB, $totalLaunches)
}
if ($Mode -eq "cold") {
  Write-Host ("[cold] profile dir: {0}" -f $UserDataDir)
}

try {
  for ($i = 1; $i -le $totalLaunches; $i++) {
    $currentExe = $Exe
    $currentLabel = $Label
    $variantKey = "A"
    if ($hasB -and ($i % 2 -eq 0)) {
      $currentExe = $ExeB
      $currentLabel = $LabelB
      $variantKey = "B"
    }
    if ($Mode -eq "cold") {
      if (-not (Remove-ColdProfile -Path $UserDataDir)) {
        throw ("无法清空冷启动 profile 目录: {0}" -f $UserDataDir)
      }
    }
    if (Test-Path -LiteralPath $LogPath) {
      Remove-Item -LiteralPath $LogPath -Force -ErrorAction SilentlyContinue
    }

    $spawnAt = [DateTime]::UtcNow
    $sw = [System.Diagnostics.Stopwatch]::StartNew()
    $proc = Start-Process -FilePath $currentExe -WorkingDirectory (Split-Path -Parent $currentExe) -PassThru
    $pidValue = $proc.Id
    $spawnToMainMs = 0.0
    try {
      $proc.Refresh()
      $createdAt = $proc.StartTime.ToUniversalTime()
      $spawnToMainMs = ($createdAt - $spawnAt).TotalMilliseconds
      if ($spawnToMainMs -lt 0) { $spawnToMainMs = 0.0 }
    } catch {
      $spawnToMainMs = 0.0
    }

    $visibleMs = $null
    $visibleAt = $null
    $parsed = $null
    $logless = ($NoLogSide -eq "A" -and $variantKey -eq "A") -or ($NoLogSide -eq "B" -and $variantKey -eq "B")
    $deadline = (Get-Date).AddSeconds($TimeoutSeconds)
    while ((Get-Date) -lt $deadline) {
      $lines = Read-LogLines -Path $LogPath
      if ($lines.Count -gt 0) {
        $parsed = Parse-LogLines -Lines $lines
      }
      if ($null -eq $visibleMs) {
        try {
          if ([AstraWindowProbe]::HasVisibleWindow($pidValue)) {
            $visibleMs = $sw.Elapsed.TotalMilliseconds
            $visibleAt = Get-Date
          }
        } catch { }
      }
      $hasShown = ($null -ne $parsed) -and $parsed.Marks.ContainsKey("window_shown")
      $hasReport = ($null -ne $parsed) -and ($null -ne $parsed.Report)
      if ($null -ne $visibleMs -and $hasShown -and $hasReport) { break }
      if ($logless -and $null -ne $visibleAt -and -not $hasShown -and ((Get-Date) - $visibleAt).TotalMilliseconds -ge 1200) { break }
      if ($proc.HasExited) { break }
      Start-Sleep -Milliseconds $PollMs
    }

    Start-Sleep -Milliseconds 80
    $lines = Read-LogLines -Path $LogPath
    if ($lines.Count -gt 0) { $parsed = Parse-LogLines -Lines $lines }

    try { $proc.Refresh() } catch { }
    if (-not $proc.HasExited) {
      Get-KillProcessTree -ProcessId $pidValue
      try { [void]$proc.WaitForExit(5000) } catch { }
      if (-not $proc.HasExited) {
        try { Stop-Process -Id $pidValue -Force -ErrorAction SilentlyContinue } catch { }
      }
    }
    # 等进程树退出，避免影响下一次
    Start-Sleep -Milliseconds 350

    $marks = @{}
    if ($null -ne $parsed) { $marks = $parsed.Marks }
    $timeline = @{}
    if ($null -ne $parsed -and $null -ne $parsed.Report) {
      try {
        $report = $parsed.Report | ConvertFrom-Json
        if ($report.bootTimeline) {
          foreach ($entry in $report.bootTimeline) {
            if (-not $timeline.ContainsKey($entry.name)) { $timeline[$entry.name] = [double]$entry.ms }
          }
        }
      } catch { }
    }

    $required = @("process_start", "setup_entry", "page_load_started", "boot_ready", "window_shown")
    $missing = @($required | Where-Object { -not $marks.ContainsKey($_) })
    $fcp = $null
    foreach ($key in @("paint:first-contentful-paint", "first-contentful-paint")) {
      if ($timeline.ContainsKey($key)) { $fcp = $timeline[$key]; break }
    }
    $firstFrame = $null
    foreach ($key in @("first-frame", "astra:first-frame")) {
      if ($timeline.ContainsKey($key)) { $firstFrame = $timeline[$key]; break }
    }

    if ($logless -and $missing.Count -gt 0 -and $null -ne $visibleMs) {
      $loglessRun = [ordered]@{
        index = $i
        variant = $variantKey
        label = $currentLabel
        exe = $currentExe
        log_available = $false
        spawn_to_main = [Math]::Round($spawnToMainMs, 1)
        main_to_setup_entry = $null
        setup_entry_to_page_load_started = $null
        page_load_started_to_boot_ready = $null
        boot_ready_to_window_shown_log = $null
        boot_ready_to_window_visible = $null
        page_load_started_to_fcp = $null
        window_visible_from_spawn = [Math]::Round($visibleMs, 1)
        window_shown_from_process_start = $null
        fcp_from_process_start = $null
        first_frame_from_process_start = $null
        boot_log = $null
      }
      [void]$runsOut.Add($loglessRun)
      Write-Host ("run {0,2}/{1} [{9}] no-log: spawn->main {2,5}  window visible {8,5}" -f `
        $i, $totalLaunches, $loglessRun.spawn_to_main, 0, 0, 0, 0, 0, $loglessRun.window_visible_from_spawn, $variantKey)
      continue
    }
    if ($missing.Count -gt 0 -or $null -eq $firstFrame -or $null -eq $visibleMs) {
      $failures += 1
      Write-Warning ("run {0} [{1}] incomplete: missing={2} firstFrame={3} visible={4}" -f $i, $variantKey, ($missing -join ","), $firstFrame, $visibleMs)
      continue
    }

    $visibleOnProcessClock = [Math]::Max(0.0, $visibleMs - $spawnToMainMs)
    $windowShown = [double]$marks["window_shown"]
    $bootReady = [double]$marks["boot_ready"]
    $pageLoad = [double]$marks["page_load_started"]
    $setup = [double]$marks["setup_entry"]
    $firstFrameOut = $null
    if ($null -ne $firstFrame) { $firstFrameOut = [Math]::Round($firstFrame, 1) }

    $run = [ordered]@{
      index = $i
      variant = $variantKey
      label = $currentLabel
      exe = $currentExe
      log_available = $true
      spawn_to_main = [Math]::Round($spawnToMainMs, 1)
      main_to_setup_entry = [Math]::Round($setup, 1)
      setup_entry_to_page_load_started = [Math]::Round(($pageLoad - $setup), 1)
      page_load_started_to_boot_ready = [Math]::Round(($bootReady - $pageLoad), 1)
      boot_ready_to_window_shown_log = [Math]::Round(($windowShown - $bootReady), 1)
      boot_ready_to_window_visible = [Math]::Round(($visibleOnProcessClock - $bootReady), 1)
      page_load_started_to_fcp = if ($null -ne $fcp) { [Math]::Round(($fcp - $pageLoad), 1) } else { $null }
      window_visible_from_spawn = [Math]::Round($visibleMs, 1)
      window_shown_from_process_start = [Math]::Round($windowShown, 1)
      fcp_from_process_start = if ($null -ne $fcp) { [Math]::Round($fcp, 1) } else { $null }
      first_frame_from_process_start = $firstFrameOut
      boot_log = [ordered]@{
        process_start = [double]$marks["process_start"]
        setup_entry = $setup
        page_load_started = $pageLoad
        boot_ready = $bootReady
        window_shown = $windowShown
      }
    }
    [void]$runsOut.Add($run)
    Write-Host ("run {0,2}/{1} [{9}]: spawn->main {2,5}  main->setup {3,5}  setup->load {4,5}  load->ready {5,5}  ready->visible {6,5}  load->FCP {7,5}  total {8,5}" -f `
      $i, $totalLaunches, $run.spawn_to_main, $run.main_to_setup_entry, $run.setup_entry_to_page_load_started, `
      $run.page_load_started_to_boot_ready, $run.boot_ready_to_window_visible, $run.page_load_started_to_fcp, $run.window_visible_from_spawn, $variantKey)
  }
} finally {
  if ($null -eq $previousPerfLog) {
    Remove-Item Env:ASTRA_PERF_LOG -ErrorAction SilentlyContinue
  } else {
    $env:ASTRA_PERF_LOG = $previousPerfLog
  }
}

$metricNames = @(
  "spawn_to_main",
  "main_to_setup_entry",
  "setup_entry_to_page_load_started",
  "page_load_started_to_boot_ready",
  "boot_ready_to_window_shown_log",
  "boot_ready_to_window_visible",
  "page_load_started_to_fcp",
  "window_visible_from_spawn",
  "window_shown_from_process_start",
  "fcp_from_process_start",
  "first_frame_from_process_start"
)
$variantsOut = New-Object System.Collections.ArrayList
$variantDefs = @(@{ Key = "A"; Label = $Label; Exe = $Exe })
if ($hasB) { $variantDefs += @{ Key = "B"; Label = $LabelB; Exe = $ExeB } }
foreach ($def in $variantDefs) {
  $variantRuns = @($runsOut | Where-Object { $_.variant -eq $def.Key })
  $stats = [ordered]@{}
  foreach ($name in $metricNames) {
    $values = @($variantRuns | ForEach-Object { $_.$name } | Where-Object { $null -ne $_ })
    $stats[$name] = Get-Stats -Values $values
  }
  foreach ($metric in @("window_visible_from_spawn", "fcp_from_process_start", "page_load_started_to_fcp", "main_to_setup_entry", "setup_entry_to_page_load_started", "page_load_started_to_boot_ready")) {
    $st = $stats[$metric]
    if ($null -ne $st) {
      Write-Host ("STAT [{6}] {0,-40} n={1,2} median={2,7} q1={3,7} q3={4,7} max={5,7}" -f $metric, $st.n, $st.median, $st.q1, $st.q3, $st.max, $def.Label)
    }
  }
  [void]$variantsOut.Add([ordered]@{
    key = $def.Key
    label = $def.Label
    exe = $def.Exe
    runs_completed = $variantRuns.Count
    stats = $stats
    runs = $variantRuns
  })
}

$result = [ordered]@{
  label = $Label
  exe = $Exe
  exe_b = if ($hasB) { $ExeB } else { $null }
  mode = $Mode
  runs_per_variant = $Runs
  runs_completed = $runsOut.Count
  failures = $failures
  generated_at = [DateTime]::UtcNow.ToString("o")
  log_path = $LogPath
  user_data_dir = if ($Mode -eq "cold") { $UserDataDir } else { $null }
  variants = $variantsOut
  runs = $runsOut
}
if (-not [string]::IsNullOrWhiteSpace($OutFile)) {
  $dir = Split-Path -Parent $OutFile
  if ($dir -and -not (Test-Path -LiteralPath $dir)) { New-Item -ItemType Directory -Path $dir -Force | Out-Null }
  $result | ConvertTo-Json -Depth 8 | Set-Content -LiteralPath $OutFile -Encoding UTF8
  Write-Host ("saved: {0}" -f $OutFile)
}
if ($failures -gt 0 -or $runsOut.Count -lt $totalLaunches) { exit 1 }
