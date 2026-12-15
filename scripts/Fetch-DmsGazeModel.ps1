param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
$repositoryRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$cacheDirectory = Join-Path $repositoryRoot '.runtime\models\l2cs'
$checkpointPath = Join-Path $cacheDirectory 'l2cs_gaze360_resnet50.safetensors'
$expectedHash = '75405bdc01f7086b3887280fe50c28a14bc62463a53fa749781e4a3cf98eca0e'
$expectedBytes = 95773960
$sourceUrl = 'https://huggingface.co/py-feat/l2cs/resolve/241076966f03b197773ce75d23adc60299473ccd/l2cs_gaze360_resnet50.safetensors'

function Test-GazeCheckpoint([string]$PathToCheck) {
    $item = Get-Item -LiteralPath $PathToCheck
    if ($item.Length -ne $expectedBytes) { throw 'Checkpoint size mismatch; existing file retained.' }
    if ((Get-FileHash -LiteralPath $PathToCheck -Algorithm SHA256).Hash.ToLowerInvariant() -ne $expectedHash) {
        throw 'Checkpoint SHA256 mismatch; existing file retained.'
    }
}

if (Test-Path -LiteralPath $checkpointPath) {
    Test-GazeCheckpoint $checkpointPath
    Write-Output 'PASS: pinned L2CS safetensors exists; no download or inference performed.'
    exit 0
}
if ($CheckOnly) { throw 'L2CS checkpoint missing. Run without -CheckOnly to fetch the pinned research checkpoint.' }
$cacheDrive = [System.IO.DriveInfo]::new([System.IO.Path]::GetPathRoot($repositoryRoot))
if ($cacheDrive.AvailableFreeSpace -lt 250MB) { throw 'At least 250 MB free disk required.' }
Write-Output 'L2CS: 95,773,960 bytes, research use; see backend/data/gaze/NOTICE.md for separate weight terms.'
New-Item -ItemType Directory -Path $cacheDirectory -Force | Out-Null
$temporaryPath = Join-Path $cacheDirectory ('download-' + [guid]::NewGuid().ToString('N') + '.safetensors')
Invoke-WebRequest -Uri $sourceUrl -OutFile $temporaryPath -UseBasicParsing -TimeoutSec 180
Test-GazeCheckpoint $temporaryPath
# Move only this newly downloaded file, never overwrite an existing model.
Move-Item -LiteralPath $temporaryPath -Destination $checkpointPath
Write-Output 'PASS: downloaded and verified pinned L2CS checkpoint. No training, package install or model execution.'
