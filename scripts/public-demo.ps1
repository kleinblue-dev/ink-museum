# 墨馆 v2 · 临时公网演示（本机后端 + cloudflared quick tunnel）
# 用途：一键起 `node server/index.mjs`（默认 8790），再用 cloudflared 快速隧道
#       生成一个 https://xxx.trycloudflare.com 临时地址，方便老师/同学远程看一眼。
# 重要：
#   - 这是【临时演示】，不是生产部署；进程/隧道关闭即失效，URL 每次都会变。
#   - 不要用它收集真实用户数据：公网正式服务需要域名、ICP 备案与隐私/医疗合规评估（见 docs/DEPLOY.md）。
#   - 演示数据写在临时 DATA_DIR（默认 %TEMP%\ink-museum-demo-*），退出时清理。
# 用法：
#   powershell -ExecutionPolicy Bypass -File scripts/public-demo.ps1
#   powershell -ExecutionPolicy Bypass -File scripts/public-demo.ps1 -Port 8790 -KeepData
#   powershell -ExecutionPolicy Bypass -File scripts/public-demo.ps1 -NoTunnel -SelfTest   # 只自检，不开隧道
param(
  [int]$Port = 8790,
  [string]$Cloudflared = 'E:\AI\bin\cloudflared\cloudflared.exe',
  [string]$DataDir = '',
  [switch]$NoTunnel,
  [switch]$KeepData,
  [switch]$SelfTest
)

$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $PSScriptRoot
Set-Location $Root

# 规避 Windows PowerShell 5.1 的 Start-Process 环境变量坑：
# 本机/DSH 会话可能同时存在 HTTPS_PROXY 与 https_proxy、NO_PROXY 与 no_proxy，
# PS5.1 会因大小写不敏感字典键冲突报 "Item has already been added" 导致子进程起不来。
# 这里统一成大写形式（保留值），对 Linux/PS7 无副作用。
foreach ($proxyName in @('NO_PROXY', 'HTTPS_PROXY', 'HTTP_PROXY', 'ALL_PROXY')) {
  $proxyValue = [System.Environment]::GetEnvironmentVariable($proxyName)
  if ($null -eq $proxyValue) { continue }
  [System.Environment]::SetEnvironmentVariable($proxyName, $null)
  [System.Environment]::SetEnvironmentVariable($proxyName.ToLowerInvariant(), $null)
  [System.Environment]::SetEnvironmentVariable($proxyName, $proxyValue)
}

function Write-Step([string]$Text) { Write-Host "[demo] $Text" -ForegroundColor Cyan }
function Write-Warn([string]$Text) { Write-Host "[demo] $Text" -ForegroundColor Yellow }

# ---------- 0. 预检 ----------
$node = (Get-Command node -ErrorAction SilentlyContinue)
if (-not $node) { throw '未找到 node，请先安装 Node 24（node -v 验证）' }
$nodeExe = $node.Source
if (-not $nodeExe) { $nodeExe = $node.Path }
if (-not $nodeExe) { $nodeExe = 'node' }
if (-not (Test-Path (Join-Path $Root 'server\index.mjs'))) { throw "找不到 $Root\server\index.mjs，请在 ink-museum 仓库内运行" }
if (-not $NoTunnel -and -not (Test-Path $Cloudflared)) {
  throw "未找到 cloudflared：$Cloudflared（可 -Cloudflared 指定路径，或加 -NoTunnel 只起本机服务）"
}
if (-not $DataDir) { $DataDir = Join-Path $env:TEMP ('ink-museum-demo-' + (Get-Date -Format 'yyyyMMdd-HHmmss')) }
$LogDir = Join-Path $DataDir 'logs'
New-Item -ItemType Directory -Force -Path $LogDir | Out-Null
$serverOut = Join-Path $LogDir 'server.out.log'
$serverErr = Join-Path $LogDir 'server.err.log'
$cfOut = Join-Path $LogDir 'cloudflared.out.log'
$cfErr = Join-Path $LogDir 'cloudflared.err.log'

$env:PORT = "$Port"
$env:HOST = '127.0.0.1'
$env:DATA_DIR = $DataDir
$env:PUBLIC_DIR = $Root
# 演示保留生产限流（v2 默认保存 30 次/10 分钟），只有压测才考虑 RATE_LIMIT=off
Remove-Item Env:RATE_LIMIT -ErrorAction SilentlyContinue

$serverProc = $null
$cfProc = $null

function Stop-ProcSafe($proc, [string]$name) {
  if ($null -eq $proc) { return }
  try {
    if (-not $proc.HasExited) { Stop-Process -Id $proc.Id -Force -ErrorAction SilentlyContinue }
  } catch { Write-Warn "停止 $name 时出错：$($_.Exception.Message)" }
}

try {
  # ---------- 1. 起后端 ----------
  Write-Step "启动后端（PORT=$Port，DATA_DIR=$DataDir）…"
  $serverProc = Start-Process -FilePath $nodeExe -ArgumentList @('server/index.mjs') `
    -WorkingDirectory $Root -PassThru -NoNewWindow `
    -RedirectStandardOutput $serverOut -RedirectStandardError $serverErr

  $healthUrl = "http://127.0.0.1:$Port/api/health"
  $ready = $false
  for ($i = 1; $i -le 100; $i++) {
    Start-Sleep -Milliseconds 200
    if ($serverProc.HasExited) {
      $err = if (Test-Path $serverErr) { Get-Content $serverErr -Raw -ErrorAction SilentlyContinue } else { '' }
      throw "后端启动失败（exit $($serverProc.ExitCode)）：`n$err`n日志：$serverErr"
    }
    try {
      $resp = Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 2
      if ($resp.StatusCode -eq 200) { $ready = $true; break }
    } catch { }
  }
  if (-not $ready) { throw "等待后端健康检查超时（$healthUrl）；日志：$serverErr" }
  $health = (Invoke-WebRequest -Uri $healthUrl -UseBasicParsing -TimeoutSec 2).Content | ConvertFrom-Json
  Write-Step ("后端就绪：ok={0} mode={1} db={2}" -f $health.ok, $health.mode, $health.db)
  Write-Step "本地地址：http://127.0.0.1:$Port"

  if ($SelfTest) {
    Write-Step 'SelfTest 通过：后端可启动、健康检查 200；不创建公网隧道。'
    return
  }

  if ($NoTunnel) {
    Write-Step '未创建公网隧道（-NoTunnel）：只提供本机演示。按 Ctrl+C 停止并清理。'
    while ($true) {
      Start-Sleep -Seconds 2
      if ($serverProc.HasExited) { throw '后端进程已退出，演示结束' }
    }
  }

  # ---------- 2. 起 cloudflared quick tunnel ----------
  Write-Step '启动 cloudflared quick tunnel（临时公网地址，约 5–15 秒）…'
  $cfProc = Start-Process -FilePath $Cloudflared `
    -ArgumentList @('tunnel', '--url', "http://127.0.0.1:$Port", '--no-autoupdate') `
    -PassThru -NoNewWindow -RedirectStandardOutput $cfOut -RedirectStandardError $cfErr

  $publicUrl = $null
  for ($i = 1; $i -le 150; $i++) {
    Start-Sleep -Milliseconds 200
    if ($cfProc.HasExited) {
      $err = if (Test-Path $cfErr) { Get-Content $cfErr -Raw -ErrorAction SilentlyContinue } else { '' }
      throw "cloudflared 启动失败（exit $($cfProc.ExitCode)）：`n$err"
    }
    if (Test-Path $cfErr) {
      $text = Get-Content $cfErr -Raw -ErrorAction SilentlyContinue
      $match = [regex]::Match([string]$text, 'https://[a-z0-9-]+\.trycloudflare\.com')
      if ($match.Success) { $publicUrl = $match.Value; break }
    }
  }
  if (-not $publicUrl) { throw "等待 cloudflared 公网 URL 超时；日志：$cfErr" }

  Write-Host ''
  Write-Host '  ┌────────────────────────────────────────────────────────────┐' -ForegroundColor Green
  Write-Host '  │  公网临时地址（仅本次演示有效，关闭即失效）                │' -ForegroundColor Green
  Write-Host "  │  $publicUrl" -ForegroundColor Green
  Write-Host '  └────────────────────────────────────────────────────────────┘' -ForegroundColor Green
  Write-Warn '提示：正式公网服务需域名 + ICP 备案 + 隐私/医疗合规评估；不要用临时地址收集真实用户数据。'
  Write-Step '按 Ctrl+C 停止：会同时关闭隧道与后端、清理演示进程。'

  while ($true) {
    Start-Sleep -Seconds 2
    if ($serverProc.HasExited) { throw '后端进程已退出，演示结束' }
    if ($cfProc.HasExited) { throw 'cloudflared 进程已退出，公网地址失效' }
  }
}
finally {
  Write-Step '正在清理演示进程…'
  Stop-ProcSafe $cfProc 'cloudflared'
  Stop-ProcSafe $serverProc '后端'
  if ($KeepData) {
    Write-Step "演示数据保留：$DataDir（-KeepData）"
  } else {
    try { Remove-Item -Path $DataDir -Recurse -Force -ErrorAction SilentlyContinue } catch { }
  }
  Write-Step '已退出。'
}