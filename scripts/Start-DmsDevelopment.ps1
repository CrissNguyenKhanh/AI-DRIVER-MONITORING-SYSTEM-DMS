[CmdletBinding()]
param(
    [switch]$IncludeMedical,
    [switch]$CheckOnly,
    [switch]$NoExternalIntegrations,
    [switch]$EnableLan,
    [string]$LanHost = '',
    [string]$PythonPath = ''
)

$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot
$backendRoot = Join-Path $repoRoot "DiQuaMuaHaa\backend"
$frontendRoot = Join-Path $repoRoot "DiQuaMuaHaa\frontend\demothuattoanpro"
$runtimeRoot = Join-Path $repoRoot ".runtime"
$pidFile = Join-Path $runtimeRoot "dev-processes.json"
. (Join-Path $PSScriptRoot 'DmsRuntime.ps1')

function Import-DotEnvFile([string]$Path, [string]$AllowedPrefix = "") {
    if (-not (Test-Path -LiteralPath $Path -PathType Leaf)) { return }
    foreach ($line in Get-Content -LiteralPath $Path) {
        $trimmed = $line.Trim()
        if (-not $trimmed -or $trimmed.StartsWith("#")) { continue }
        $separator = $trimmed.IndexOf("=")
        if ($separator -lt 1) { throw "Invalid .env line in $Path" }
        $name = $trimmed.Substring(0, $separator).Trim()
        $value = $trimmed.Substring($separator + 1).Trim()
        if ($value.Length -ge 2 -and (($value.StartsWith('"') -and $value.EndsWith('"')) -or ($value.StartsWith("'") -and $value.EndsWith("'")))) {
            $value = $value.Substring(1, $value.Length - 2)
        }
        if ($name -notmatch '^[A-Za-z_][A-Za-z0-9_]*$') { throw "Invalid environment variable name in $Path" }
        if ($AllowedPrefix -and -not $name.StartsWith($AllowedPrefix, [System.StringComparison]::Ordinal)) {
            throw "Only $AllowedPrefix variables are allowed in $Path"
        }
        [Environment]::SetEnvironmentVariable($name, $value, "Process")
    }
    Write-Host "Loaded local environment file without printing its values: $Path"
}

function Assert-Command([string]$Name) {
    if (-not (Get-Command $Name -ErrorAction SilentlyContinue)) {
        throw "Required command not found: $Name"
    }
}

function Assert-LastExit([string]$Message) {
    if ($LASTEXITCODE -ne 0) { throw $Message }
}

Import-DotEnvFile (Join-Path $backendRoot ".env")
Import-DotEnvFile (Join-Path $frontendRoot ".env.local") "VITE_"
if ($NoExternalIntegrations) { $env:DMS_DISABLE_EXTERNAL_INTEGRATIONS = '1' }

Assert-Command "node"
Assert-Command "npm"

$pythonExe = Resolve-DmsPython -BackendRoot $backendRoot -ExplicitPath $PythonPath

Write-Host "Runtime versions:"
Write-Host "Python interpreter: $pythonExe"
& $pythonExe --version
Assert-LastExit "Python is installed but could not run."
node --version
Assert-LastExit "Node.js is installed but could not run."
npm --version
Assert-LastExit "npm is installed but could not run."

$viteEntry = Join-Path $frontendRoot "node_modules\vite\bin\vite.js"
if (-not (Test-Path -LiteralPath $viteEntry -PathType Leaf)) {
    throw "Frontend dependencies are missing. Run: npm --prefix `"$frontendRoot`" ci"
}

Push-Location $backendRoot
try {
    & $pythonExe -B -c "import importlib.util,sys; sys.exit(0 if importlib.util.find_spec('dotenv') else 1)"
    if ($LASTEXITCODE -ne 0) {
        throw "Missing python-dotenv in the selected interpreter. Install in that environment with: & `"$pythonExe`" -m pip install `"python-dotenv>=1.0,<2`""
    }
    & $pythonExe -B -c "import os, importlib, flask, flask_socketio, joblib, mediapipe, numpy, pymysql, sklearn; importlib.import_module('eventlet') if os.name != 'nt' else None"
    Assert-LastExit "Backend dependencies are incomplete. Install requirements.txt first."
    if ($env:DISABLE_PHONE_YOLO -ne "1") {
        & $pythonExe -B -c "import cv2, onnxruntime"
        Assert-LastExit "Phone detection is enabled but requirements-phone.txt is incomplete."
    }
} finally {
    Pop-Location
}

$dbBackend = if ($env:DB_BACKEND) { $env:DB_BACKEND.ToLowerInvariant() } else { "mysql" }
if ($dbBackend -notin @("mysql", "postgres")) { throw "DB_BACKEND must be mysql or postgres." }
if ($dbBackend -eq "postgres" -and -not $env:DATABASE_URL) { throw "DATABASE_URL is required when DB_BACKEND=postgres." }
if (-not $env:TELEGRAM_UPDATE_MODE -and $env:TELEGRAM_BOT_TOKEN) {
    $env:TELEGRAM_UPDATE_MODE = "polling"
    if (-not $NoExternalIntegrations) { Write-Host "Telegram updates: polling (local single-process development)." }
}
if ($NoExternalIntegrations) { Write-Host 'External integrations: disabled for this process (Telegram polling/messages off).' }
if ($env:TELEGRAM_UPDATE_MODE -and $env:TELEGRAM_UPDATE_MODE.ToLowerInvariant() -notin @("webhook", "polling")) {
    throw "TELEGRAM_UPDATE_MODE must be webhook or polling."
}
if ($IncludeMedical -and (-not $env:MEDICAL_DATABASE_URL -or -not $env:JWT_SECRET_KEY)) {
    throw "IncludeMedical requires MEDICAL_DATABASE_URL and JWT_SECRET_KEY."
}

Push-Location $backendRoot
try {
    $dbProbeOutput = & $pythonExe -B (Join-Path $PSScriptRoot 'Probe-DmsDatabase.py')
    $dbProbePassed = $LASTEXITCODE -eq 0
} finally {
    Pop-Location
}
if ($dbProbePassed) {
    Write-Host "Database read-only probe: PASS ($dbBackend)."
} else {
    $diagnostic = $dbProbeOutput | ConvertFrom-Json
    throw "Database read-only probe FAILED ($dbBackend, $($diagnostic.error_class), code $($diagnostic.code)). Check the existing database service and run -CheckOnly again. No configuration or data was changed."
}

foreach ($artifact in @(
    "landmark_model.pkl",
    "hand_model.pkl",
    "phone_yolo.onnx"
)) {
    $artifactPath = Join-Path $backendRoot "driver_training\models\$artifact"
    if (-not (Test-Path -LiteralPath $artifactPath -PathType Leaf)) {
        Write-Warning "Optional/runtime model is missing: $artifactPath"
    }
}

Write-Warning "Smoking detection is fail-closed: the landmark-only experiment is not valid visual evidence."

Write-Host "Preflight passed. No dependency installation or database migration was performed."
if ($CheckOnly) { return }

if (Test-Path -LiteralPath $pidFile -PathType Leaf) {
    $owned = @(Read-DmsPidEntries $pidFile | Where-Object { Get-DmsOwnedProcess $_ })
    if ($owned.Count) { throw 'DMS processes are already running. Use Stop-DmsDevelopment.ps1 before restarting.' }
    Archive-DmsPidFile $pidFile $runtimeRoot
    Write-Host 'Archived stale PID metadata. No unrelated process was stopped.'
}
foreach ($servicePort in @(8000, 5173) + $(if ($IncludeMedical) { @(5000) } else { @() })) {
    if (Test-DmsTcpPort $servicePort) { throw "Port $servicePort is already in use; no process was stopped." }
}
if ($env:PORT -and $env:PORT -ne '8000') { throw 'Local DMS proxy expects PORT=8000; use a separate environment for other deployments.' }
$env:DMS_BIND_HOST = '127.0.0.1'

$detectedLanIp = $LanHost.Trim()
if ($EnableLan -and -not $detectedLanIp) {
    $detectedLanIp = @(Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
        Where-Object { $_.IPAddress -notlike '127.*' -and $_.IPAddress -notlike '169.254.*' -and $_.PrefixOrigin -ne 'WellKnown' } |
        Sort-Object -Property InterfaceMetric |
        Select-Object -ExpandProperty IPAddress -First 1) -join ''
}
if ($EnableLan -and $detectedLanIp) {
    $baseCors = if ($env:CORS_ALLOWED_ORIGINS) { $env:CORS_ALLOWED_ORIGINS } else { 'http://localhost:5173,http://127.0.0.1:5173,https://localhost:5173,https://127.0.0.1:5173' }
    $lanOrigin = "https://${detectedLanIp}:5173"
    $originList = @($baseCors.Split(',') | ForEach-Object { $_.Trim() } | Where-Object { $_ })
    if ($originList -notcontains $lanOrigin) {
        $originList += $lanOrigin
    }
    $env:CORS_ALLOWED_ORIGINS = ($originList -join ',')
    Write-Host "LAN mobile mode enabled: Vite HTTPS proxy will listen on 0.0.0.0:5173 (origin $lanOrigin). Flask & MySQL remain loopback-only (127.0.0.1)."
}
$viteHost = if ($EnableLan) { '0.0.0.0' } else { '127.0.0.1' }

New-Item -ItemType Directory -Path $runtimeRoot -Force | Out-Null
$started = @()
try {
    $backendProcess = Start-Process -FilePath $pythonExe -ArgumentList @("-B", "app.py") -WorkingDirectory $backendRoot -RedirectStandardOutput (Join-Path $runtimeRoot "dms-backend.out.log") -RedirectStandardError (Join-Path $runtimeRoot "dms-backend.err.log") -WindowStyle Hidden -PassThru
    $started += [PSCustomObject]@{ Name = "dms-backend"; Id = $backendProcess.Id; StartedAtUtc = $backendProcess.StartTime.ToUniversalTime().ToString("o"); ExecutablePath = $pythonExe }
    Wait-DmsReady $started[-1] -HealthUrl 'http://127.0.0.1:8000/health'

    if ($IncludeMedical) {
        $medicalProcess = Start-Process -FilePath $pythonExe -ArgumentList @("-B", "len.py") -WorkingDirectory $backendRoot -RedirectStandardOutput (Join-Path $runtimeRoot "medical-backend.out.log") -RedirectStandardError (Join-Path $runtimeRoot "medical-backend.err.log") -WindowStyle Hidden -PassThru
        $started += [PSCustomObject]@{ Name = "medical-backend"; Id = $medicalProcess.Id; StartedAtUtc = $medicalProcess.StartTime.ToUniversalTime().ToString("o") }
    }

    $nodeExe = ConvertTo-DmsExecutablePath (Get-Command node).Source
    $frontendProcess = Start-Process -FilePath $nodeExe -ArgumentList @("`"$viteEntry`"", "--host", $viteHost, "--port", "5173", "--strictPort") -WorkingDirectory $frontendRoot -RedirectStandardOutput (Join-Path $runtimeRoot "frontend.out.log") -RedirectStandardError (Join-Path $runtimeRoot "frontend.err.log") -WindowStyle Hidden -PassThru
    $started += [PSCustomObject]@{ Name = "frontend"; Id = $frontendProcess.Id; StartedAtUtc = $frontendProcess.StartTime.ToUniversalTime().ToString("o"); ExecutablePath = $nodeExe }

    Wait-DmsReady $started[-1] -Port 5173

    $started | ConvertTo-Json | Set-Content -LiteralPath $pidFile -Encoding UTF8
} catch {
    foreach ($entry in $started) { $ownedProcess = Get-DmsOwnedProcess $entry; if ($ownedProcess) { Stop-Process -InputObject $ownedProcess -Force -Confirm:$false -ErrorAction SilentlyContinue } }
    throw
}

Write-Host "Development services started in hidden background processes:"
Write-Host "  Frontend:    https://127.0.0.1:5173"
if ($EnableLan -and $detectedLanIp) {
    Write-Host "  Mobile LAN:  https://${detectedLanIp}:5173/test3  (same-origin HTTPS proxy; API/WS proxied locally)"
    Write-Host "  Note: On Android/iOS, accept the local HTTPS certificate (or configure mkcert via VITE_HTTPS_CERT/VITE_HTTPS_KEY) so getUserMedia camera works in a Secure Context."
}
Write-Host "  DMS backend: http://127.0.0.1:8000 (loopback only)"
if ($IncludeMedical) { Write-Host "  Medical API: http://127.0.0.1:5000" }
Write-Host "Logs and PID metadata: $runtimeRoot"
Write-Host "Stop safely with: powershell -ExecutionPolicy Bypass -File scripts\Stop-DmsDevelopment.ps1"
