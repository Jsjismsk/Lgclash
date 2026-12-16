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
    $commit = $null
    if ((Test-Path -LiteralPath "$repo/.git") -and !(git status --porcelain)) {
        $commit = git rev-parse HEAD
    }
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
    # Copy this private build record alongside the ZIP and checksum when
    # staging on the signing host. It is not a downloadable release asset.
    if ($commit -and $commit -eq (git rev-parse HEAD) -and !(git status --porcelain)) {
        $version = (Get-Content -LiteralPath "$repo/package.json" -Raw | ConvertFrom-Json).version
        $zip = "$PSScriptRoot/artifacts/Lgclash-Windows-x64-v$version.zip"
        $hash = (Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash.ToLowerInvariant()
        [ordered]@{version=$version; commit=$commit; sha256=$hash} | ConvertTo-Json |
            Set-Content -LiteralPath "$zip.build.json" -Encoding utf8NoBOM
    } else {
        Write-Warning 'Local preview only. A unified release requires a clean build at the tagged revision.'
    }
} finally {
    Pop-Location
}
