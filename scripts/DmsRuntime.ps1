# Shared local process ownership checks. Never stop a recycled/unverified PID.
function ConvertTo-DmsExecutablePath([string]$Path) {
    if (-not $Path) { throw 'Executable path is empty.' }
    return [IO.Path]::GetFullPath($Path.Replace('/', '\'))
}

function Resolve-DmsPython([string]$BackendRoot, [string]$ExplicitPath = '') {
    if ($ExplicitPath) {
        if (-not (Test-Path -LiteralPath $ExplicitPath -PathType Leaf)) { throw 'The selected Python interpreter does not exist.' }
        return ConvertTo-DmsExecutablePath (Get-Item -LiteralPath $ExplicitPath).FullName
    }
    $localPython = Join-Path $BackendRoot '.venv\Scripts\python.exe'
    if (Test-Path -LiteralPath $localPython -PathType Leaf) { return ConvertTo-DmsExecutablePath (Get-Item -LiteralPath $localPython).FullName }
    $command = Get-Command python -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $command) { throw 'Python is not available. Activate the intended venv or pass -PythonPath.' }
    return ConvertTo-DmsExecutablePath $command.Source
}

function Get-DmsProcessIdentity($Entry) {
    $result = [PSCustomObject]@{ Reason = 'invalid_record'; Process = $null }
    if ($Entry.Name -notin @('dms-backend', 'frontend', 'medical-backend')) { return $result }
    try {
        $processId = [int]$Entry.Id
        $recorded = [DateTime]::Parse($Entry.StartedAtUtc).ToUniversalTime()
        if ($processId -le 0) { return $result }
        $recordedPath = if ($Entry.ExecutablePath) { ConvertTo-DmsExecutablePath $Entry.ExecutablePath } else { $null }
    } catch { return $result }
    try { $process = Get-Process -Id $processId -ErrorAction Stop }
    catch { $result.Reason = 'process_exited'; return $result }
    if (-not $process) { $result.Reason = 'process_exited'; return $result }
    $result.Reason = 'metadata_unavailable'
    try {
        if (-not $process.StartTime -or -not $process.ProcessName) { return $result }
        if ([Math]::Abs(($process.StartTime.ToUniversalTime() - $recorded).TotalSeconds) -gt 1) {
            $result.Reason = 'start_time_mismatch'; return $result
        }
        $expectedName = if ($Entry.Name -eq 'frontend') { 'node' } else { 'python' }
        if (-not $process.ProcessName.StartsWith($expectedName)) { $result.Reason = 'process_name_mismatch'; return $result }
        if ($recordedPath) {
            if (-not $process.Path) { return $result }
            $actualPath = ConvertTo-DmsExecutablePath $process.Path
            if (-not [String]::Equals($actualPath, $recordedPath, [StringComparison]::OrdinalIgnoreCase)) {
                $result.Reason = 'executable_mismatch'; return $result
            }
        }
        $result.Reason = 'owned'; $result.Process = $process
    } catch { }
    return $result
}

function Get-DmsOwnedProcess($Entry) {
    $identity = Get-DmsProcessIdentity $Entry
    if ($identity.Reason -eq 'owned') { return $identity.Process }
    return $null
}

function Read-DmsPidEntries([string]$Path) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return @() }
    try {
        $parsed = Get-Content -Raw -LiteralPath $Path | ConvertFrom-Json -ErrorAction Stop
        foreach ($item in $parsed) { Write-Output $item }
    }
    catch { Write-Warning 'Invalid DMS PID metadata; no process is trusted from it.'; return @() }
}

function Archive-DmsPidFile([string]$Path, [string]$RuntimeRoot) {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return }
    $absoluteRoot = [IO.Path]::GetFullPath($RuntimeRoot).TrimEnd('\') + '\'
    $absoluteSource = [IO.Path]::GetFullPath($Path)
    $archiveDirectory = Join-Path $RuntimeRoot 'pid-archive'
    $archivePath = Join-Path $archiveDirectory ('dev-processes-' + [guid]::NewGuid().ToString('N') + '.json')
    if (-not $absoluteSource.StartsWith($absoluteRoot, [StringComparison]::OrdinalIgnoreCase) -or
        -not [IO.Path]::GetFullPath($archivePath).StartsWith($absoluteRoot, [StringComparison]::OrdinalIgnoreCase)) {
        throw 'PID metadata paths are outside the runtime directory.'
    }
    New-Item -ItemType Directory -Path $archiveDirectory -Force | Out-Null
    Move-Item -LiteralPath $absoluteSource -Destination $archivePath
}

function Test-DmsTcpPort([int]$Port) {
    $client = New-Object Net.Sockets.TcpClient
    try {
        $task = $client.ConnectAsync('127.0.0.1', $Port)
        if (-not $task.Wait(500)) { return $false }
        return $client.Connected
    } catch { return $false }
    finally { $client.Dispose() }
}

function Wait-DmsReady($Entry, [string]$HealthUrl = '', [int]$Port = 0, [int]$TimeoutSeconds = 45) {
    $deadline = [DateTime]::UtcNow.AddSeconds($TimeoutSeconds)
    do {
        $identity = Get-DmsProcessIdentity $Entry
        if ($identity.Reason -eq 'process_exited') {
            throw "$($Entry.Name) exited during startup; see private .runtime logs."
        }
        if ($identity.Reason -eq 'metadata_unavailable') {
            # A newly created process may not expose its path immediately. Never
            # accept readiness or stop it until every ownership check succeeds.
            Start-Sleep -Milliseconds 100
            continue
        }
        if ($identity.Reason -ne 'owned') {
            throw "$($Entry.Name) is running but ownership could not be verified ($($identity.Reason)); see private .runtime logs."
        }
        if ($HealthUrl) {
            try {
                $health = Invoke-RestMethod -Uri $HealthUrl -TimeoutSec 2
                if ($health.service -eq 'dms' -and $health.database.available -eq $true) { return }
            } catch { }
        } elseif (Test-DmsTcpPort $Port) { return }
        Start-Sleep -Milliseconds 300
    } while ([DateTime]::UtcNow -lt $deadline)
    throw "$($Entry.Name) did not become ready before timeout (identity: $($identity.Reason)). Check database and private runtime logs."
}
