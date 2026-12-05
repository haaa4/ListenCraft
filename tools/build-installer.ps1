# 一键构建安装包：先打单文件 exe，再用 Inno Setup 编译安装程序
# 用法： powershell -NoProfile -ExecutionPolicy Bypass -File tools\build-installer.ps1
# 可选： -Runtime win-x64 | win-arm64    -Iscc "D:\Inno Setup 6\ISCC.exe"    -SkipExe
param(
    [string]$Runtime = "win-x64",
    [string]$Iscc = "",
    [switch]$SkipExe
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

function Find-Iscc {
    $candidates = @(
        "D:\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles(x86)\Inno Setup 6\ISCC.exe",
        "$env:ProgramFiles\Inno Setup 6\ISCC.exe",
        "$env:LOCALAPPDATA\Programs\Inno Setup 6\ISCC.exe"
    )
    foreach ($c in $candidates) { if ($c -and (Test-Path $c)) { return $c } }
    $reg = @(
        "HKLM:\SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall\*",
        "HKLM:\SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\*"
    )
    foreach ($p in $reg) {
        Get-ItemProperty $p -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -like "*Inno Setup*" -and $_.InstallLocation } |
            ForEach-Object {
                $exe = Join-Path $_.InstallLocation "ISCC.exe"
                if (Test-Path $exe) { return $exe }
            }
    }
    return $null
}

if (-not $Iscc) { $Iscc = Find-Iscc }
if (-not $Iscc -or -not (Test-Path $Iscc)) {
    Write-Host ""
    Write-Host "找不到 Inno Setup 的 ISCC.exe。" -ForegroundColor Red
    Write-Host "请先安装 Inno Setup 6：https://jrsoftware.org/isdl.php" -ForegroundColor Yellow
    Write-Host "或用 -Iscc 指定路径，例如：-Iscc 'D:\Inno Setup 6\ISCC.exe'" -ForegroundColor Yellow
    exit 1
}
Write-Host "Inno Setup 编译器: $Iscc" -ForegroundColor DarkGray

if (-not $SkipExe) {
    Write-Host ""
    Write-Host "=== 1/2  打包单文件 exe ===" -ForegroundColor Cyan
    & (Join-Path $PSScriptRoot "build-exe.ps1") -Runtime $Runtime
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
} else {
    if (-not (Test-Path (Join-Path $root "听匠.exe"))) {
        Write-Host "听匠.exe 不存在，不能跳过第一步。" -ForegroundColor Red; exit 1
    }
    Write-Host "=== 1/2  跳过（复用现有 听匠.exe）===" -ForegroundColor DarkGray
}

# 安装期间若程序还在跑，Inno 会弹提示并中止，这里先关掉
Get-Process "听匠" -ErrorAction SilentlyContinue | Stop-Process -Force
Start-Sleep -Seconds 1

Write-Host ""
Write-Host "=== 2/2  编译安装包 ===" -ForegroundColor Cyan
$iss = Join-Path $root "installer\ListenCraft.iss"
& $Iscc $iss
if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }

$out = Join-Path $root "dist\installer"
$setup = Get-ChildItem $out -Filter "*.exe" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
Write-Host ""
Write-Host "完成：" -ForegroundColor Green
if ($setup) {
    Write-Host ("  安装包  {0}  ({1:N1} MB)" -f $setup.FullName, ($setup.Length / 1MB)) -ForegroundColor Green
}
$portable = Join-Path $root "听匠.exe"
if (Test-Path $portable) {
    Write-Host ("  便携版  {0}  ({1:N1} MB)" -f $portable, ((Get-Item $portable).Length / 1MB)) -ForegroundColor Green
}
Write-Host ""
