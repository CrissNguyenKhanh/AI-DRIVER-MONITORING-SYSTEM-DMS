[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"
$repoRoot = Split-Path -Parent $PSScriptRoot
$runtimeRoot = Join-Path $repoRoot ".runtime"
$pidFile = Join-Path $runtimeRoot "dev-processes.json"
. (Join-Path $PSScriptRoot 'DmsRuntime.ps1')

if (-not (Test-Path -LiteralPath $pidFile -PathType Leaf)) {
    Write-Host "No DMS development PID file found; nothing was stopped."
    return
}

$entries = @(Read-DmsPidEntries $pidFile)
foreach ($entry in $entries) {
    $process = Get-DmsOwnedProcess $entry
    if (-not $process) {
        Write-Host "$($entry.Name): stale/unverified PID skipped; no unrelated process stopped."
        continue
    }
    Stop-Process -InputObject $process -Force -Confirm:$false
    Write-Host "Stopped $($entry.Name) (PID $($process.Id))."
}

Archive-DmsPidFile $pidFile $runtimeRoot
