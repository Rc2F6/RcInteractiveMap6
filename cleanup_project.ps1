param(
    [switch]$DryRun
)

$root = "F:\Programing\GTA 6 Map"
if (-not (Test-Path $root)) {
    Write-Error "Папка не найдена: $root"
    exit 1
}
Set-Location $root

# Точный список файлов в корне, которые оставляем в работе
$keepExact = @(
    ".gitignore",
    "start.cmd",
    "desktop.mjs",
    "preload.cjs",
    "discovery.mjs",
    "remote-play.mjs",
    "remote_play_tracker.py",
    "newspaper-scan.mjs",
    "scan_newspaper.py",
    "package.json",
    "package-lock.json",
    "translation_cache.json",
    "cleanup_project.ps1"
)

$candidates = @()

Get-ChildItem -Path $root -File | ForEach-Object {
    if ($keepExact -notcontains $_.Name) {
        $candidates += $_
    }
}

$refDir = Join-Path $root "public\reference-map"
if (Test-Path $refDir) {
    Get-ChildItem -Path $refDir -File -Filter "*.bak_*" | ForEach-Object {
        $candidates += $_
    }
}

Write-Host "=== Найдено лишних файлов в корне и бэкапах: $($candidates.Count) ===" -ForegroundColor Cyan
$candidates | Select-Object @{Name="File";Expression={$_.Name}}, Length, LastWriteTime | Format-Table -AutoSize

if ($DryRun) {
    Write-Host "Режим -DryRun: файлы не удалялись." -ForegroundColor Yellow
    exit 0
}

if ($candidates.Count -eq 0) {
    Write-Host "Удалять нечего, папка уже очищена." -ForegroundColor Green
    exit 0
}

$staging = Join-Path $root "_cleanup_staging"
New-Item -ItemType Directory -Path $staging -Force | Out-Null

foreach ($item in $candidates) {
    $target = Join-Path $staging ($item.Name -replace '[\\/:*?"<>|]', "_")
    Move-Item -LiteralPath $item.FullName -Destination $target -Force
}

Remove-Item -LiteralPath $staging -Recurse -Force
Write-Host "Готово: удалено файлов — $($candidates.Count)." -ForegroundColor Green

Write-Host "`n=== Оставшиеся элементы в F:\Programing\GTA 6 Map ===" -ForegroundColor Cyan
Get-ChildItem -Path $root -Name
