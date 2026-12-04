[CmdletBinding()]
param([string]$PythonPath='')

$ErrorActionPreference='Stop'
$repositoryRoot=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\..'))
. (Join-Path $PSScriptRoot '..\DmsRuntime.ps1')
$pythonExe=Resolve-DmsPython -BackendRoot (Join-Path $repositoryRoot 'DiQuaMuaHaa\backend') -ExplicitPath $PythonPath
# Simulate a missing startup dependency in a CHILD environment only. Never
# uninstall a package or change .env/PYTHONPATH in the user's PowerShell.
@'
import json,os,pathlib,subprocess,sys
root=pathlib.Path(sys.argv[1]);exe=sys.argv[2]
folder=root/'.runtime/dms-v6.3-startup-repair/preflight-fixture'
folder.mkdir(parents=True,exist_ok=True)
(folder/'sitecustomize.py').write_text("import importlib.util\noriginal=importlib.util.find_spec\ndef find_spec(name,*args,**kwargs):\n    return None if name=='dotenv' else original(name,*args,**kwargs)\nimportlib.util.find_spec=find_spec\n",encoding='utf-8')
env=os.environ.copy();env['PYTHONPATH']=str(folder)
command=['powershell','-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',str(root/'scripts/Start-DmsDevelopment.ps1'),'-PythonPath',exe,'-CheckOnly','-NoExternalIntegrations']
run=subprocess.run(command,env=env,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True,errors='replace',timeout=45)
(folder/'preflight.log').write_text(run.stdout,encoding='utf-8')
assert run.returncode!=0, 'Missing dotenv must fail preflight'
assert 'Missing python-dotenv in the selected interpreter' in run.stdout, 'Missing dependency must explain remediation'
assert 'Preflight passed' not in run.stdout and 'Development services started' not in run.stdout, 'No false startup success'
print('PASS: missing dotenv rejected before startup with an actionable interpreter-specific message')
'@ | & $pythonExe -B - $repositoryRoot $pythonExe
if ($LASTEXITCODE -ne 0) { throw 'DMS negative preflight regression failed.' }
