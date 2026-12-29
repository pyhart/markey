# Keeps the platform running on a Windows computer: it starts with Windows, also when nobody signs in, and starts again after a crash.
# Run in PowerShell as administrator:   powershell -ExecutionPolicy Bypass -File scripts\always-on.ps1
# Stop it and undo this:                powershell -ExecutionPolicy Bypass -File scripts\always-on.ps1 -Remove
param([switch]$Run, [switch]$Remove, [string]$Name = "Markey")
$ErrorActionPreference = "Stop"
$root = Split-Path $PSScriptRoot -Parent; Set-Location $root
New-Item -ItemType Directory -Force data | Out-Null
$log = Join-Path $root "data\markey.log"; $memo = Join-Path $root "data\always-on.pid"; $cf = Join-Path $root "data\tools\cloudflared.exe"

function Stop-Tunnel { Get-Process cloudflared -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $cf } | Stop-Process -Force -ErrorAction SilentlyContinue }

if ($Run) {
  Set-Content $memo $PID
  # Programs in data\tools are found first, such as ffmpeg.exe and ffprobe.exe.
  $env:PATH = (Join-Path $root "data\tools") + ";" + $env:PATH
  $node = & (Join-Path $PSScriptRoot "get-node.ps1"); if ($node) { $env:PATH = "$node;$env:PATH" }
  if (Test-Path $cf) { $env:TUNNEL = $cf }
  while ($true) {
    if ((Test-Path $log) -and (Get-Item $log).Length -gt 20MB) { Move-Item $log "$log.old" -Force }
    Stop-Tunnel
    cmd /c "node scripts\up.mjs >> data\markey.log 2>&1"
    Start-Sleep 15
  }
}

function Stop-Everything {
  if (Get-ScheduledTask $Name -ErrorAction SilentlyContinue) { Unregister-ScheduledTask $Name -Confirm:$false }
  if (Test-Path $memo) {
    $id = [int](Get-Content $memo); $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id"
    if ($p -and $p.CommandLine -like "*always-on.ps1*") { cmd /c "taskkill /PID $id /T /F >nul 2>&1" }
    Remove-Item $memo
  }
  Stop-Tunnel
  $pg = Get-ChildItem data\postgres\node_modules\@embedded-postgres\*\native\bin\pg_ctl.exe -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($pg -and (Test-Path data\pg\postmaster.pid)) { cmd /c "`"$($pg.FullName)`" -D data\pg -m fast -w stop >nul 2>&1" }
}

$me = [Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()
if (-not $me.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) { Write-Host "Open PowerShell as administrator and run this again."; exit 1 }
Stop-Everything
if ($Remove) { Write-Host "Stopped. Your data is still in the folder data."; exit 0 }

$user = [Security.Principal.WindowsIdentity]::GetCurrent().Name
$do = New-ScheduledTaskAction -Execute "powershell.exe" -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Run" -WorkingDirectory $root
$who = New-ScheduledTaskPrincipal -UserId $user -LogonType S4U -RunLevel Limited
$how = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit ([TimeSpan]::Zero)
Register-ScheduledTask $Name -Action $do -Trigger (New-ScheduledTaskTrigger -AtStartup) -Principal $who -Settings $how | Out-Null
Start-ScheduledTask $Name
Write-Host "It runs now, and starts with Windows from now on. The first start takes a few minutes. What it says is in $log"
