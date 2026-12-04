$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot '..\DmsRuntime.ps1')
$testStarted = [DateTime]::UtcNow
$script:processFixture = [PSCustomObject]@{ Id=123; ProcessName='python'; StartTime=$testStarted; Path='D:\python\python.exe' }
function Get-Process { param($Id, $ErrorAction) return $script:processFixture }
function Assert-Check($Value, [string]$Name) { if (-not $Value) { throw "FAIL: $Name" }; Write-Output "PASS: $Name" }
$entry = [PSCustomObject]@{Name='dms-backend';Id=123;StartedAtUtc=$testStarted.ToString('o');ExecutablePath='D:\python\python.exe'}
Assert-Check ((Get-DmsOwnedProcess $entry).Id -eq 123) 'matching process identity accepted'
$entry.ExecutablePath='D:/python/./python.exe'
Assert-Check ((Get-DmsOwnedProcess $entry).Id -eq 123) 'mixed separators and dot segments refer to the same executable'
$entry.ExecutablePath='d:\PYTHON\PYTHON.EXE'
Assert-Check ((Get-DmsOwnedProcess $entry).Id -eq 123) 'Windows executable path comparison is case insensitive'
$entry.ExecutablePath='D:\python\python.exe'
$entry.StartedAtUtc = $testStarted.AddSeconds(-10).ToString('o')
Assert-Check ($null -eq (Get-DmsOwnedProcess $entry)) 'recycled PID rejected'
$entry.StartedAtUtc = $testStarted.ToString('o'); $entry.ExecutablePath='D:\other\python.exe'
Assert-Check ($null -eq (Get-DmsOwnedProcess $entry)) 'different executable rejected'
$identityMessage=$false
try { Wait-DmsReady $entry } catch { $identityMessage=$_.Exception.Message -match 'running but ownership could not be verified' }
Assert-Check $identityMessage 'running identity mismatch is distinguished from process exit'
$entry.Name='unrelated'
Assert-Check ($null -eq (Get-DmsOwnedProcess $entry)) 'unrecognized service rejected'
$entry.Name='dms-backend';$entry.StartedAtUtc='invalid'
Assert-Check ($null -eq (Get-DmsOwnedProcess $entry)) 'invalid timestamp rejected'
$script:processFixture = $null
Assert-Check ($null -eq (Get-DmsOwnedProcess $entry)) 'stopped process rejected'
$repositoryRoot = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
$runtime = Join-Path $repositoryRoot '.runtime\dms-v6.3\runtime-unit'
New-Item -ItemType Directory -Path $runtime -Force | Out-Null
$metadata = Join-Path $runtime ('fixture-' + [guid]::NewGuid().ToString('N') + '.json')
'{"Name":"frontend","Id":1}' | Set-Content -LiteralPath $metadata -Encoding UTF8
Archive-DmsPidFile $metadata $runtime
Assert-Check (-not (Test-Path -LiteralPath $metadata)) 'stale metadata archived without deleting backup'
$multiple = Join-Path $runtime 'multiple-processes.json'
@([PSCustomObject]@{Name='dms-backend';Id=1}, [PSCustomObject]@{Name='frontend';Id=2}) | ConvertTo-Json | Set-Content -LiteralPath $multiple -Encoding UTF8
$parsedEntries = @(Read-DmsPidEntries $multiple)
Assert-Check ($parsedEntries.Count -eq 2 -and $parsedEntries[0].Name -eq 'dms-backend' -and $parsedEntries[1].Name -eq 'frontend') 'JSON process array is flattened into two entries'
$rejected = $false
try { Archive-DmsPidFile (Join-Path $PSScriptRoot 'Test-DmsRuntime.ps1') $runtime } catch { $rejected = $true }
Assert-Check $rejected 'metadata outside intended runtime rejected'

$entry = [PSCustomObject]@{Name='frontend';Id=123;StartedAtUtc=$testStarted.ToString('o');ExecutablePath='D:\nodejs\node.exe'}
$script:processFixture = [PSCustomObject]@{Id=123;ProcessName='node';StartTime=$testStarted;Path=$null}
Assert-Check ((Get-DmsProcessIdentity $entry).Reason -eq 'metadata_unavailable') 'missing process path is unavailable rather than an executable mismatch'
Assert-Check ($null -eq (Get-DmsOwnedProcess $entry)) 'incomplete metadata never grants process ownership'
$script:processFixture.Path='D:\other\node.exe'
Assert-Check ((Get-DmsProcessIdentity $entry).Reason -eq 'executable_mismatch') 'actual executable mismatch has a distinct diagnostic'
$script:processFixture.Path='D:\nodejs\node.exe'
$script:processFixture.StartTime=$testStarted.AddSeconds(10)
Assert-Check ((Get-DmsProcessIdentity $entry).Reason -eq 'start_time_mismatch') 'recycled PID has a distinct diagnostic'
$script:processFixture.StartTime=$testStarted
$script:metadataReads=0
function Get-Process {
    param($Id, $ErrorAction)
    $script:metadataReads++
    if ($script:metadataReads -eq 1) { return [PSCustomObject]@{Id=123;ProcessName='node';StartTime=$testStarted;Path=$null} }
    return $script:processFixture
}
$script:portChecks=0
function Test-DmsTcpPort { param($Port) $script:portChecks++; return $true }
Wait-DmsReady $entry -Port 5173 -TimeoutSeconds 2
Assert-Check ($script:metadataReads -eq 2 -and $script:portChecks -eq 1) 'startup waits for complete identity before checking readiness'
$script:metadataReads=0;$script:portChecks=0
$script:processFixture.Path='D:\other\node.exe'
$mismatchRejected=$false
try { Wait-DmsReady $entry -Port 5173 -TimeoutSeconds 2 } catch { $mismatchRejected=$_.Exception.Message -match 'executable_mismatch' }
Assert-Check ($mismatchRejected -and $script:portChecks -eq 0) 'wrong executable still fails immediately without granting readiness'
$script:metadataReads=0;$script:portChecks=0;$script:processFixture.Path=$null
$metadataTimeout=$false
try { Wait-DmsReady $entry -Port 5173 -TimeoutSeconds 0 } catch { $metadataTimeout=$_.Exception.Message -match 'timeout.*metadata_unavailable' }
Assert-Check ($metadataTimeout -and $script:portChecks -eq 0) 'persistent missing identity metadata times out without readiness'
