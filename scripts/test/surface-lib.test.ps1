$ErrorActionPreference = 'Stop'
$controller = Join-Path (Split-Path $PSScriptRoot -Parent) 'surface-lib.ps1'
. $controller

function Assert($condition, $message) { if (-not $condition) { throw $message } }
Assert ((Get-SurfaceElapsedMilliseconds ([uint32]1000) ([uint32]4294967000)) -eq 1296) 'tick rollover'
Assert ((ConvertTo-WindowsArgument 'two words') -eq '"two words"') 'Windows argument quoting'
Assert ((ConvertTo-WindowsArgument 'C:\path ends\') -eq '"C:\path ends\\"') 'Windows trailing slash quoting'
$testDistro = $null
if (Get-Command wsl.exe -ErrorAction SilentlyContinue) {
  try {
    $testDistros = @(& wsl.exe --list --quiet | ForEach-Object { ($_ -replace "`0", '').Trim() } | Where-Object { $_ })
    if ($testDistros -contains 'Ubuntu-24.04') { $testDistro = 'Ubuntu-24.04' }
    elseif ($testDistros -contains 'Ubuntu') { $testDistro = 'Ubuntu' }
  } catch { }
}
if ($testDistro) {
  $probePsi = New-SurfaceWslProcessStartInfo -Distro $testDistro -CommandTokens @('bash', '-c') -Script 'IFS= read -r sample; printf "%s" "$sample"'
  $probePsi.RedirectStandardOutput = $true; $probePsi.RedirectStandardError = $true
  $probe = [Diagnostics.Process]::Start($probePsi)
  $probe.StandardInput.Write("synthetic-probe`n"); $probe.StandardInput.Close()
  $probeOutput = $probe.StandardOutput.ReadToEnd(); $probeError = $probe.StandardError.ReadToEnd(); $probe.WaitForExit()
  Assert ($probe.ExitCode -eq 0) "WSL argument probe failed: $probeError"
  Assert ($probeOutput -ceq 'synthetic-probe') 'WSL stdin payload must arrive exactly'
  Write-Output "OK: WSL $testDistro argv and stdin payload exact"
} else { Write-Output 'SKIP: WSL Ubuntu non disponibile; verificata costruzione statica degli argomenti.' }
Assert (-not (Test-SurfaceAdmission 599 600 8192 4096 $false)) '599 seconds must wait'
Assert (Test-SurfaceAdmission 600 600 8192 4096 $false) '600 seconds must admit'
Assert (-not (Test-SurfaceAdmission 600 600 4095 4096 $false)) 'memory floor must block'

$slots = @($null, $null, $null)
$launches = [System.Collections.Generic.List[string]]::new()
$idle = 600; $memory = 8192
$getIdle = { $idle }; $getMemory = { $memory }
$start = { param($path) $launches.Add($path); [pscustomobject]@{ Path = $path } }
$paths = @('slot-a.exe', 'slot-b.exe', 'slot-c.exe')
Invoke-SurfaceRunnerStep $slots $paths 600 4096 $getIdle $getMemory $start
Assert ($launches.Count -eq 3) 'three slots should launch'
Invoke-SurfaceRunnerStep $slots $paths 600 4096 $getIdle $getMemory $start
Assert ($launches.Count -eq 3) 'repeated idle tick must not create a fourth process'

# Activity pauses replacement; busy slots drain untouched, then replacement waits for idle again.
$idle = 599
$slots[1] = $null # one admitted process exited during activity; the other two remain active
Invoke-SurfaceRunnerStep $slots $paths 600 4096 $getIdle $getMemory $start
Assert ($launches.Count -eq 3) 'drained slot must not restart while user is active'
$idle = 600
