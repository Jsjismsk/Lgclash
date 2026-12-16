param([string]$BuildDir = (Join-Path $PSScriptRoot 'build-release'))
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
$repo = Split-Path $PSScriptRoot
$version = (Get-Content "$PSScriptRoot/web/package.json" -Raw | ConvertFrom-Json).version
# A standalone repack must not pair a fresh UI with an older host or place
# a different service binary next to the digest compiled into the host.
$hostFile = Get-Item -LiteralPath "$BuildDir/Lgclash.exe"
if ($hostFile.VersionInfo.ProductVersion -cne $version) {
    throw "Lgclash.exe does not match v$version. Rebuild with windows/build.ps1."
}
$helperHash = (Get-FileHash -LiteralPath "$BuildDir/LgclashTunService.exe" -Algorithm SHA256).Hash.ToLowerInvariant()
if (![Text.Encoding]::ASCII.GetString([IO.File]::ReadAllBytes($hostFile.FullName)).Contains($helperHash)) {
    throw "The TUN helper does not match the host. Rebuild with windows/build.ps1."
}
$html = Get-Content -LiteralPath "$PSScriptRoot/web/dist/index.html" -Raw
if (!$html.Contains("<head>") -or !$html.Contains("<meta name=""lgclash-version"" content=""$version"">")) {
    throw "Windows UI does not match v$version. Rebuild with windows/build.ps1."
}
$name = "Lgclash-Windows-x64-v$version"
$artifact = Join-Path $PSScriptRoot 'artifacts'
$stage = Join-Path $BuildDir ("package-" + [guid]::NewGuid().ToString('N'))
$out = Join-Path $stage $name
$licenses = Join-Path $out 'licenses'
New-Item -ItemType Directory -Force -Path $artifact,$out | Out-Null
foreach ($item in 'Lgclash.exe','LgclashTunService.exe','WebView2Loader.dll','mihomo.exe','geo','licenses') {
    Copy-Item -LiteralPath (Join-Path $BuildDir $item) -Destination $out -Recurse
}
Copy-Item -LiteralPath "$PSScriptRoot/web/dist" -Destination "$out/web" -Recurse
# Restrict the WebView2 page to local, bundled scripts, images and fonts.
$index = Join-Path $out 'web/index.html'
$csp = "<meta http-equiv=""Content-Security-Policy"" content=""default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'unsafe-inline' 'self'; font-src 'self' data:; img-src 'self' blob: data:; connect-src 'self' blob: data:; media-src 'self' data: blob:; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'"">"
Set-Content -LiteralPath $index -Encoding utf8NoBOM -Value ((Get-Content -Raw $index).Replace('<head>',"<head>$csp"))
Copy-Item -LiteralPath "$BuildDir/webview2.txt","$BuildDir/yaml-cpp.txt","$repo/public/font-licenses.txt","$PSScriptRoot/NOTICE.md" -Destination $licenses
Copy-Item -LiteralPath "$PSScriptRoot/README.md" -Destination $out
foreach ($scope in '@fontsource','@fontsource-variable') {
    foreach ($font in Get-ChildItem -Directory "$PSScriptRoot/web/node_modules/$scope") {
        Copy-Item -LiteralPath "$($font.FullName)/LICENSE" -Destination "$licenses/$($font.Name)-LICENSE.txt"
    }
}
windeployqt --release --no-quick-import --no-system-d3d-compiler --no-system-dxc-compiler --no-opengl-sw --no-translations --compiler-runtime --include-plugins qwebp,qschannelbackend "$out/Lgclash.exe"
Set-Content -LiteralPath "$out/qt.conf" -Encoding ascii -Value "[Paths]$([Environment]::NewLine)Prefix=."
foreach ($file in 'tls/qschannelbackend.dll','imageformats/qwebp.dll','platforms/qwindows.dll','web/index.html','geo/GeoSite.dat') {
    if (!(Test-Path -LiteralPath "$out/$file")) { throw "Missing file $file" }
}
$archive = Join-Path $artifact "$name.zip"
[IO.Compression.ZipFile]::CreateFromDirectory($out, "$stage/$name.zip", [IO.Compression.CompressionLevel]::Optimal, $true)
Copy-Item -LiteralPath "$stage/$name.zip" -Destination $archive -Force
$hash = (Get-FileHash -LiteralPath $archive).Hash.ToLowerInvariant()
Set-Content -LiteralPath "$archive.sha256" -Encoding ascii -Value "$hash  $name.zip"
Write-Output "Package: $archive"
Write-Output "SHA256: $hash"
