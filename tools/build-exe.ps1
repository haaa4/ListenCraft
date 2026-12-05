# ============================================================
#  Build the single-file Windows exe (self-contained, no .NET needed)
#  Usage:  powershell -ExecutionPolicy Bypass -File tools\build-exe.ps1
#  Optional: -Runtime win-x64|win-arm64|win-x86  -FrameworkDependent
# ============================================================
param(
    [string]$Runtime = 'win-x64',
    [switch]$FrameworkDependent,
    [switch]$SkipWorkerZip
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

Write-Host ''
Write-Host '=== 1/3  pack TTS worker ===' -ForegroundColor Cyan
$workerDir = Join-Path $root 'tools\dist\edge-tts-worker'
if (-not (Test-Path $workerDir)) {
    throw "TTS worker not found: $workerDir"
}
$zip = Join-Path $root 'build\worker.zip'
if ($SkipWorkerZip -and (Test-Path $zip)) {
    Write-Host "  reuse $zip"
} else {
    if (Test-Path $zip) { Remove-Item $zip -Force }
    New-Item -ItemType Directory -Force (Join-Path $root 'build') | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [IO.Compression.ZipFile]::CreateFromDirectory($workerDir, $zip, [IO.Compression.CompressionLevel]::Optimal, $false)
}
Write-Host ("  worker.zip = {0:N1} MB" -f ((Get-Item $zip).Length / 1MB))

Write-Host ''
Write-Host '=== 2/3  publish single file ===' -ForegroundColor Cyan
$out = Join-Path $root "dist\$Runtime"
# stop an already running copy so the old exe file is not locked
try {
    Get-Process | Where-Object { $_.Path -and $_.Path.StartsWith($out, [StringComparison]::OrdinalIgnoreCase) } |
        Stop-Process -Force -ErrorAction SilentlyContinue
    Start-Sleep -Milliseconds 500
} catch { }
if (Test-Path $out) { Remove-Item $out -Recurse -Force }

$pubArgs = @(
    'publish', '-c', 'Release', '-r', $Runtime, '-o', $out,
    '-p:PublishSingleFile=true',
    '-p:BundleWeb=true',
    '-p:WorkerZip="' + $zip + '"',
    '-p:IncludeNativeLibrariesForSelfExtract=true',
    '-p:EnableCompressionInSingleFile=true',
    '-p:DebugType=none',
    '-p:DebugSymbols=false'
)
if ($FrameworkDependent) {
    $pubArgs += '--self-contained'; $pubArgs += 'false'
} else {
    $pubArgs += '--self-contained'; $pubArgs += 'true'
}

& dotnet @pubArgs
if ($LASTEXITCODE -ne 0) { throw 'dotnet publish failed' }

# keep the folder to exactly one exe (WebView2 ships XML docs that are not needed)
Get-ChildItem $out -File | Where-Object { $_.Extension -eq '.xml' -or $_.Extension -eq '.pdb' } | Remove-Item -Force

Write-Host ''
Write-Host '=== 3/4  result ===' -ForegroundColor Cyan
$files = Get-ChildItem $out -File
$total = ($files | Measure-Object Length -Sum).Sum
foreach ($f in $files) {
    Write-Host ("  {0,-24} {1,8:N1} MB" -f $f.Name, ($f.Length / 1MB))
}
Write-Host ("  total: {0} file(s), {1:N1} MB" -f $files.Count, ($total / 1MB))

Write-Host ''
Write-Host '=== 4/4  copy exe to project root ===' -ForegroundColor Cyan
$mainExe = Get-ChildItem $out -Filter *.exe | Select-Object -First 1
if ($mainExe) {
    Copy-Item $mainExe.FullName (Join-Path $root $mainExe.Name) -Force
    Write-Host ("  {0}  (root copy, double-click to run)" -f $mainExe.Name)
}

Write-Host ''
Write-Host "  output folder: $out" -ForegroundColor Green
