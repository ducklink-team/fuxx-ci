$ErrorActionPreference = 'Stop'
$runner = Join-Path (Split-Path $PSScriptRoot -Parent) 'surface-runner.ps1'
$hostPath = (Get-Process -Id $PID).Path

function Invoke-RunnerCase([string]$Arguments) {
  $quotedRunner = $runner.Replace("'", "''")
  $psi = New-Object Diagnostics.ProcessStartInfo
  $psi.FileName = $hostPath
  $psi.Arguments = "-NoProfile -Command `"& '$quotedRunner' $Arguments`""
  $psi.UseShellExecute = $false
  $psi.RedirectStandardOutput = $true
  $psi.RedirectStandardError = $true
  $process = [Diagnostics.Process]::Start($psi)
  $stdout = $process.StandardOutput.ReadToEnd()
  $stderr = $process.StandardError.ReadToEnd()
  $process.WaitForExit()
  return @{ ExitCode = $process.ExitCode; Output = $stdout + $stderr }
}

$load = Invoke-RunnerCase ''
if ($load.ExitCode -ne 0 -or $load.Output.Trim()) { throw 'Loading without a mode must exit cleanly without output.' }
$run = Invoke-RunnerCase '-Run -Launcher @(''one.exe'',''two.exe'')'
if ($run.ExitCode -eq 0 -or $run.Output -notlike '*esattamente tre*') { throw 'Run mode must reject fewer than three launcher paths.' }
$pilot = Invoke-RunnerCase '-Pilot -Image ''immagine-non-consentita'''
if ($pilot.ExitCode -eq 0 -or $pilot.Output -notlike '*Pilot consentito solo*') { throw 'Pilot mode must reject an unapproved image.' }
Write-Output 'OK: runner modes validate inputs and idle loading does not start.'
