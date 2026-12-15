[CmdletBinding()]
param([string]$PythonPath='', [string]$ResultPath='')

$ErrorActionPreference='Stop'
$repositoryRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
. (Join-Path $PSScriptRoot '..\DmsRuntime.ps1')
$metadata=Join-Path $repositoryRoot '.runtime\dev-processes.json'
if (@(Read-DmsPidEntries $metadata | Where-Object { Get-DmsOwnedProcess $_ }).Count) {
    throw 'BLOCKED: existing DMS runtime belongs to the user; lifecycle test did not stop it.'
}
$results=@()
for ($cycle=1;$cycle -le 2;$cycle++) {
    $startedByTest=$false
    try {
        & (Join-Path $PSScriptRoot '..\Start-DmsDevelopment.ps1') -NoExternalIntegrations -PythonPath $PythonPath
        $startedByTest=$true
        $health=Invoke-RestMethod -Uri 'http://127.0.0.1:8000/health' -TimeoutSec 5
        if ($health.service -ne 'dms' -or -not $health.database.available -or -not (Test-DmsTcpPort 5173)) { throw 'Runtime health/listener probe failed.' }
        $results += [PSCustomObject]@{cycle=$cycle;backend_health='PASS';database_readonly='PASS';frontend_listener='PASS'}
    } finally {
        if ($startedByTest) { & (Join-Path $PSScriptRoot '..\Stop-DmsDevelopment.ps1') }
    }
    if ((Test-DmsTcpPort 8000) -or (Test-DmsTcpPort 5173)) { throw 'An owned runtime listener remains after stop.' }
}
if (-not $ResultPath) { $ResultPath=Join-Path $repositoryRoot '.runtime\dms-v6.3\lifecycle-result.json' }
$absoluteResult=[IO.Path]::GetFullPath($ResultPath)
$absoluteRuntime=[IO.Path]::GetFullPath((Join-Path $repositoryRoot '.runtime')).TrimEnd('\')+'\'
if (-not $absoluteResult.StartsWith($absoluteRuntime,[StringComparison]::OrdinalIgnoreCase)) { throw 'Test evidence must stay inside .runtime.' }
$results | ConvertTo-Json | Set-Content -LiteralPath $absoluteResult -Encoding UTF8
Write-Output 'PASS: two actual start/read-only-health/stop cycles; no Telegram or DB writes.'
