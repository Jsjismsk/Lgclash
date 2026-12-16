# Requires PowerShell 7, Qt 6.9+ (x64 with Image Formats), MinGW, Ninja, CMake and pnpm.
[CmdletBinding()]
param(
    [string]$QtDir = $env:QTDIR,
    [string]$BuildDir = (Join-Path $PSScriptRoot 'build-release'),
    [switch]$SkipInstall
)
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
if (!$QtDir) { $QtDir = Split-Path (Split-Path (Get-Command qmake.exe).Source) }
$env:Path = "$QtDir\bin;$env:Path"
$repo = Split-Path $PSScriptRoot
$BuildDir = [IO.Path]::GetFullPath($BuildDir)
Push-Location $repo
try {
    node scripts/version.mjs --check
    if (!$SkipInstall) {
        pnpm install --frozen-lockfile
        pnpm --dir windows/web install --frozen-lockfile
    }
    pnpm --dir windows/web run build
    node --test windows/web/tests/*.test.mjs
    & "$PSScriptRoot/prepare.ps1" -OutputDir $BuildDir
    cmake -S windows -B $BuildDir -G Ninja -DCMAKE_BUILD_TYPE=Release -DLGCLASH_TESTS=ON "-DCMAKE_PREFIX_PATH=$QtDir" "-DWEBVIEW2_ARCHIVE=$PSScriptRoot/.cache/webview2.zip"
    cmake --build $BuildDir --parallel ([Math]::Min([Environment]::ProcessorCount, 10))
    ctest --test-dir $BuildDir --output-on-failure
    & "$PSScriptRoot/package.ps1" -BuildDir $BuildDir
} finally {
    Pop-Location
}
