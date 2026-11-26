# Flow Local Patcher installer for Windows.
# Copies the built extension to a stable user folder and opens the browser's
# add-on page. It never edits a browser profile directly.
[CmdletBinding()]
param(
    [ValidateSet("all", "chromium", "chrome", "firefox")]
    [string]$Browser = "all",

    [switch]$NoBuild,

    [switch]$NoOpen
)

$ErrorActionPreference = "Stop"
Set-StrictMode -Version Latest

$RepoRoot = Split-Path -Parent $PSScriptRoot
$DistRoot = Join-Path $RepoRoot "dist"
$DataRoot = Join-Path $env:LOCALAPPDATA "FlowLocalPatcher"

function Write-Step([string]$Text) {
    Write-Host ""
    Write-Host "==> $Text"
}

function Find-Python {
    $candidates = @(
        @{ Exe = "python"; Args = @() },
        @{ Exe = "py"; Args = @("-3") }
    )

    foreach ($candidate in $candidates) {
        $command = Get-Command $candidate.Exe -ErrorAction SilentlyContinue
        if (-not $command) {
            continue
        }

        try {
            $version = & $candidate.Exe @($candidate.Args + @("-c", "import sys; print('%d.%d' % sys.version_info[:2])")) 2>$null
            if ($LASTEXITCODE -eq 0 -and $version) {
                $parts = $version.Trim().Split(".")
                if ([int]$parts[0] -gt 3 -or ([int]$parts[0] -eq 3 -and [int]$parts[1] -ge 9)) {
                    return $candidate
                }
            }
        } catch {
            # Try the next interpreter.
        }
    }

    return $null
}

function Copy-Directory([string]$Source, [string]$Target) {
    if (Test-Path -LiteralPath $Target) {
        Remove-Item -LiteralPath $Target -Recurse -Force
    }
    New-Item -ItemType Directory -Path $Target -Force | Out-Null
    Copy-Item -Path (Join-Path $Source "*") -Destination $Target -Recurse -Force
}

function Open-BrowserPage([string]$Url, [string]$Kind) {
    if ($NoOpen) {
        return
    }

    $names = if ($Kind -eq "chromium") {
        @("chrome.exe", "msedge.exe", "brave.exe", "chromium.exe")
    } else {
        @("firefox.exe")
    }

    foreach ($name in $names) {
        try {
            Start-Process -FilePath $name -ArgumentList $Url -ErrorAction Stop | Out-Null
            return
        } catch {
            # Try the next browser.
        }
    }

    Write-Host "Open this page in the browser manually: $Url"
}

function Prepare-Chromium {
    $target = Join-Path $DataRoot "chromium"
    Copy-Directory (Join-Path $DistRoot "chromium") $target

    Write-Host ""
    Write-Host "Chromium extension folder: $target"
    Write-Host "  1. Open chrome://extensions (or edge://extensions, brave://extensions)."
    Write-Host "  2. Enable Developer mode."
    Write-Host "  3. Click Load unpacked and choose the folder above."
    Write-Host "  4. Keep exactly one copy of Flow Local Patcher enabled."
}

function Prepare-Firefox {
    $target = Join-Path $DataRoot "firefox"
    New-Item -ItemType Directory -Path $target -Force | Out-Null

    $signed = Join-Path $DistRoot "flow-local-patcher-firefox-$Version-signed.xpi"
    $unsigned = Join-Path $DistRoot "flow-local-patcher-firefox-$Version.xpi"

    if (Test-Path -LiteralPath $signed) {
        $destination = Join-Path $target "flow-local-patcher-firefox-$Version-signed.xpi"
        Copy-Item -LiteralPath $signed -Destination $destination -Force
        Write-Host ""
        Write-Host "Firefox signed package: $destination"
        Write-Host "  1. Open about:addons."
        Write-Host "  2. Click the gear icon, then Install Add-on From File..."
        Write-Host "  3. Choose the signed .xpi above."
    } elseif (Test-Path -LiteralPath $unsigned) {
        $destination = Join-Path $target "flow-local-patcher-firefox-$Version.xpi"
        Copy-Item -LiteralPath $unsigned -Destination $destination -Force
        Write-Host ""
        Write-Host "Firefox package is unsigned: $destination"
        Write-Host "  For a permanent install, sign it first (see docs/SIGNING.md)."
        Write-Host "  For a temporary test: about:debugging -> This Firefox -> Load Temporary Add-on."
    } else {
        Write-Warning "No Firefox artifact found in dist/."
    }
}

if ($NoBuild) {
    if (-not (Test-Path -LiteralPath (Join-Path $DistRoot "chromium\manifest.json")) -and
        -not (Test-Path -LiteralPath (Join-Path $DistRoot "firefox\manifest.json"))) {
        throw "dist/ is missing. Run without -NoBuild or run python scripts/build.py."
    }
} else {
    $python = Find-Python
    if (-not $python) {
        throw "Python 3.9+ is required to build. Install it, or use -NoBuild with a ready dist/."
    }

    Write-Step "Building extension"
    & $python.Exe @($python.Args + @((Join-Path $RepoRoot "scripts\build.py")))
    if ($LASTEXITCODE -ne 0) {
        throw "Build failed with exit code $LASTEXITCODE."
    }
}

$manifestPath = Join-Path $DistRoot "chromium\manifest.json"
if (-not (Test-Path -LiteralPath $manifestPath)) {
    $manifestPath = Join-Path $DistRoot "firefox\manifest.json"
}
if (-not (Test-Path -LiteralPath $manifestPath)) {
    throw "dist/ is missing. Run without -NoBuild or run python scripts/build.py."
}

$Version = (Get-Content -LiteralPath $manifestPath -Raw | ConvertFrom-Json).version
if (-not $Version) {
    $Version = "unknown"
}

switch ($Browser) {
    "all" {
        Prepare-Chromium
        Prepare-Firefox
        Open-BrowserPage "chrome://extensions" "chromium"
        Open-BrowserPage "about:addons" "firefox"
    }
    { $_ -in @("chromium", "chrome") } {
        Prepare-Chromium
        Open-BrowserPage "chrome://extensions" "chromium"
    }
    "firefox" {
        Prepare-Firefox
        Open-BrowserPage "about:addons" "firefox"
    }
}

Write-Host ""
Write-Host "Done. Badge ON means the next Flow page load will be patched."
