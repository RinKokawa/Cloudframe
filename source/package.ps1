param(
    [string]$Nsis = "$env:LOCALAPPDATA\tauri\NSIS\makensis.exe",
    [string]$MediaBin = (Split-Path (Get-Command ffmpeg.exe).Source),
    [switch]$SkipBuild
)
$ErrorActionPreference = 'Stop'
Push-Location $PSScriptRoot
try {
    if (!$SkipBuild) { & ./build.ps1 }
    $version = (Get-Content src-tauri/tauri.conf.json -Raw | ConvertFrom-Json).version
    $target = 'src-tauri\target'
    New-Item -ItemType Directory -Force -Path ../dist | Out-Null
    $files = @('ffmpeg.exe','ffprobe.exe')
    $files += @(Get-ChildItem -LiteralPath $MediaBin -File | Where-Object {
        $_.Name -match '^(avcodec|avdevice|avfilter|avformat|avutil|postproc|swresample|swscale)-[0-9]+\.dll$'
    } | Select-Object -ExpandProperty Name)
    $files += '..\LICENSE.txt'
    $install = foreach ($name in $files) {
        $path = (Resolve-Path -LiteralPath (Join-Path $MediaBin $name)).Path
        'File "' + $path.Replace('$','$$') + '"'
    }
    $uninstall = foreach ($name in $files) {
        'Delete "$INSTDIR\media\' + (Split-Path -Leaf $name) + '"'
    }
    $install | Set-Content "$target/media-install.nsh" -Encoding utf8
    $uninstall | Set-Content "$target/media-uninstall.nsh" -Encoding utf8
    & $Nsis /V2 /INPUTCHARSET UTF8 "/DVERSION=$version" installer.nsi
    if ($LASTEXITCODE) { throw 'NSIS build failed' }
    Get-Item "../dist/Cloudframe-Setup-$version.exe"
} finally { Pop-Location }
