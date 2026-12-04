$ErrorActionPreference='Stop'
. (Join-Path $PSScriptRoot '..\DmsRuntime.ps1')
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..\.runtime\dms-v6.3-startup-repair\python-selection'))
$local=Join-Path $root 'backend\.venv\Scripts'
$explicit=Join-Path $root 'explicit'
New-Item -ItemType Directory -Path $local,$explicit -Force | Out-Null
# Empty path fixtures are never executed as programs.
$localExe=Join-Path $local 'python.exe';$explicitExe=Join-Path $explicit 'python.exe'
New-Item -ItemType File -Path $localExe,$explicitExe -Force | Out-Null
function Get-Command { param($Name,$CommandType,$ErrorAction) return [PSCustomObject]@{Source='D:\fixture-path\python.exe'} }
function Assert-Check($Value,[string]$Name) { if (-not $Value) { throw "FAIL: $Name" }; Write-Output "PASS: $Name" }
Assert-Check ((Resolve-DmsPython (Join-Path $root 'backend') $explicitExe) -eq $explicitExe) 'explicit interpreter wins over local venv and PATH'
Assert-Check ((Resolve-DmsPython (Join-Path $root 'backend')) -eq $localExe) 'project backend venv wins over PATH'
Assert-Check ((Resolve-DmsPython (Join-Path $root 'without-venv')) -eq 'D:\fixture-path\python.exe') 'activated/PATH interpreter is retained when no local venv exists'
$rejected=$false
try { Resolve-DmsPython (Join-Path $root 'backend') (Join-Path $root 'missing.exe') | Out-Null } catch { $rejected=$true }
Assert-Check $rejected 'missing explicit interpreter fails without silently changing Python'
function Get-Command { param($Name,$CommandType,$ErrorAction) return [PSCustomObject]@{Source='D:\fixture\venv/Scripts/python.exe'} }
Assert-Check ((Resolve-DmsPython (Join-Path $root 'without-venv')) -eq 'D:\fixture\venv\Scripts\python.exe') 'activated mixed-separator PATH source is normalized'
