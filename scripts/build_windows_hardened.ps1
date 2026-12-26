<#
.SYNOPSIS
  Build Hardened Windows .EXE Installer for AI Drama Pro x CapCut Studio (Tauri v2 + Nuitka C++ Native Engine).

.DESCRIPTION
  1. Compiles Python 4-Engine + Batch Runner into C++ native machine code via Nuitka (NO readable .py/.pyc!)
  2. Computes SHA-256 of ai-drama-engine.exe and locks it into the Rust binary (anti-tamper integrity check)
  3. Embeds your Ed25519 public key (LICENSE_PUBLIC_KEY_HEX) into Rust (private key NEVER ships in .exe!)
  4. Builds minified React/TS frontend (sourcemap: false)
  5. Compiles Tauri v2 Rust .exe + NSIS setup.exe with Fat LTO, stripped symbols, and panic=abort
#>

param(
  [string]$LicensePublicKeyHex = $env:LICENSE_PUBLIC_KEY_HEX,
  [switch]$SkipNuitka
)

$ErrorActionPreference = "Stop"
$RepoRoot = Resolve-Path (Join-Path $PSScriptRoot "..")
$TauriDir = Join-Path $RepoRoot "capcut-tauri"
$SidecarOut = Join-Path $TauriDir "src-tauri\target\release\ai-drama-engine.exe"

Write-Host "=== 1. Checking Ed25519 License Public Key ===" -ForegroundColor Cyan
if ([string]::IsNullOrWhiteSpace($LicensePublicKeyHex)) {
  $PubFile = Join-Path $RepoRoot ".secrets\license_public.hex"
  if (Test-Path $PubFile) {
    $LicensePublicKeyHex = (Get-Content $PubFile -Raw).Trim()
    Write-Host "Loaded LICENSE_PUBLIC_KEY_HEX from .secrets/license_public.hex" -ForegroundColor Green
  } else {
    Write-Host "WARNING: LICENSE_PUBLIC_KEY_HEX not set -> building unlocked dev build." -ForegroundColor Yellow
    Write-Host "Run 'python scripts/license_keygen.py generate-keys' to enforce hardware-locked licensing." -ForegroundColor Yellow
  }
} else {
  $env:LICENSE_PUBLIC_KEY_HEX = $LicensePublicKeyHex.Trim()
  Write-Host "Enforcing Ed25519 License Public Key: $($env:LICENSE_PUBLIC_KEY_HEX.Substring(0,16))..." -ForegroundColor Green
}

if (-not $SkipNuitka) {
  Write-Host "`n=== 2. Compiling Python 4-Engine -> Native Machine Code (Nuitka) ===" -ForegroundColor Cyan
  python -m pip install --upgrade nuitka ordered-set zstandard
  New-Item -ItemType Directory -Force -Path (Split-Path $SidecarOut) | Out-Null

  Push-Location $RepoRoot
  python -m nuitka `
    --onefile `
    --standalone `
    --lto=yes `
    --remove-output `
    --assume-yes-for-downloads `
    --include-package=pipeline `
    --include-package=scripts `
    --output-dir=(Split-Path $SidecarOut) `
    --output-filename="ai-drama-engine.exe" `
    pipeline/engine_entry.py
  Pop-Location

  $Hash = (Get-FileHash -Algorithm SHA256 $SidecarOut).Hash.ToLower()
  $env:SIDECAR_SHA256 = $Hash
  Write-Host "Locked SIDECAR_SHA256=$Hash" -ForegroundColor Green
}

Write-Host "`n=== 3. Building Frontend (sourcemap=false) & Hardened Tauri v2 .EXE ===" -ForegroundColor Cyan
Push-Location $TauriDir
npm ci
npm run tauri:build
Pop-Location

Write-Host "`n=== BUILD COMPLETE ===" -ForegroundColor Green
Write-Host "Portable .EXE : $TauriDir\src-tauri\target\release\capcut-ai-drama-studio.exe"
Write-Host "Native Engine : $SidecarOut"
Write-Host "NSIS Installer: $TauriDir\src-tauri\target\release\bundle\nsis\"
