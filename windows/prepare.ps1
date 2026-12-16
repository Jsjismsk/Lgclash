param([string]$OutputDir = (Join-Path $PSScriptRoot 'build'))
$ErrorActionPreference = 'Stop'
$cache = Join-Path $PSScriptRoot '.cache'
$geo = Join-Path $OutputDir 'geo'
$licenses = Join-Path $OutputDir 'licenses'
New-Item -Force -ItemType Directory -Path $cache,$geo,$licenses | Out-Null

function Get-VerifiedFile([string]$Uri, [string]$Target, [string]$Digest) {
    if (!(Test-Path -LiteralPath $Target) -or (Get-FileHash -LiteralPath $Target).Hash -ne $Digest) {
        curl.exe -fsSL --proto '=https' --proto-redir '=https' --retry 3 $Uri -o $Target
        if ($LASTEXITCODE -or (Get-FileHash -LiteralPath $Target).Hash -ne $Digest) {
            throw "Could not verify $Uri"
        }
    }
}

$core = Join-Path $cache 'mihomo.zip'
Get-VerifiedFile 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.4402.50/microsoft.web.webview2.1.0.4402.50.nupkg' "$cache/webview2.zip" 'CE932A5FC2E49A050839434EEC3D31F8FF0B7CB8E2FFCC79CB541B256F4B1F2B'
Get-VerifiedFile 'https://github.com/MetaCubeX/mihomo/releases/download/v1.19.35/mihomo-windows-amd64-v1-v1.19.35.zip' $core '41c6bb95874d4975a4438e7afbebbb148cfc3167bf81d421a7243ceb9a338962'
Add-Type -AssemblyName System.IO.Compression.FileSystem
$zip = [IO.Compression.ZipFile]::OpenRead($core)
try {
    [IO.Compression.ZipFileExtensions]::ExtractToFile($zip.GetEntry('mihomo-windows-amd64-v1.exe'), (Join-Path $OutputDir 'mihomo.exe'), $true)
} finally { $zip.Dispose() }
foreach ($name in 'GeoIP.dat','GeoSite.dat','Country.mmdb') {
    $source = Join-Path $PSScriptRoot "../src-tauri/gen/android/app/src/main/assets/geo/$name.gzip"
    $stream = [IO.Compression.GZipStream]::new([IO.File]::OpenRead($source), [IO.Compression.CompressionMode]::Decompress)
    try {
        $target = [IO.File]::Create((Join-Path $geo $name))
        try { $stream.CopyTo($target) } finally { $target.Dispose() }
    } finally { $stream.Dispose() }
}
Get-VerifiedFile 'https://raw.githubusercontent.com/MetaCubeX/mihomo/v1.19.35/LICENSE' "$licenses/mihomo.txt" '3972DC9744F6499F0F9B2DBF76696F2AE7AD8AF9B23DDE66D6AF86C9DFB36986'
Get-VerifiedFile 'https://raw.githubusercontent.com/qt/qtbase/v6.9.3/LICENSES/LGPL-3.0-only.txt' "$licenses/qt-lgpl.txt" 'DA7EABB7BAFDF7D3AE5E9F223AA5BDC1EECE45AC569DC21B3B037520B4464768'
Copy-Item -LiteralPath "$PSScriptRoot/../THIRD_PARTY_NOTICES.txt" -Destination $licenses
