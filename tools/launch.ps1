param([switch]$NoPause)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$url  = 'http://127.0.0.1:5178'
$port = 5178

function Test-LocalPort {
  param([int]$Port)
  try {
    $client = New-Object Net.Sockets.TcpClient
    $iar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    if (-not $iar.AsyncWaitHandle.WaitOne(400)) { $client.Close(); return $false }
    $client.EndConnect($iar)
    $client.Close()
    return $true
  } catch { return $false }
}

# 服务已在运行：窗口版把已有窗口叫到前面，浏览器版则打开浏览器
function Show-Existing {
  try {
    Invoke-RestMethod -Method Post -Uri "$url/api/window/focus" -TimeoutSec 4 | Out-Null
    return 'window'
  } catch { }
  Start-Process $url
  return 'browser'
}

Set-Location $root
Write-Host '============================================' -ForegroundColor DarkCyan
Write-Host '   听匠  ListenCraft' -ForegroundColor Cyan
Write-Host '============================================' -ForegroundColor DarkCyan
Write-Host ''

if (-not (Get-Command dotnet -ErrorAction SilentlyContinue)) {
  Write-Host '[错误] 没有找到 dotnet 命令。' -ForegroundColor Red
  Write-Host '请先安装 .NET 10 SDK: https://dotnet.microsoft.com/download'
  Write-Host ''
  if (-not $NoPause) { Read-Host '按回车键退出' }
  exit 1
}

if (Test-LocalPort $port) {
  Write-Host '服务已经在运行，正在切换到已有窗口……' -ForegroundColor Yellow
  Show-Existing | Out-Null
  Start-Sleep -Milliseconds 500
  exit 0
}

Write-Host '正在编译并启动（首次启动需要几秒）……' -ForegroundColor Gray
Write-Host '稍后会弹出独立的应用窗口；关闭窗口即退出。' -ForegroundColor Gray
Write-Host ''

& dotnet run --project (Join-Path $root 'ListenCraft.csproj') --urls $url

Write-Host ''
Write-Host '服务已停止。' -ForegroundColor Gray
if (-not $NoPause) { Read-Host '按回车键关闭窗口' }
