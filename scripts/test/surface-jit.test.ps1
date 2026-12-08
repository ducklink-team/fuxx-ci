$ErrorActionPreference = 'Stop'
$controller = Join-Path (Split-Path $PSScriptRoot -Parent) 'surface-lib.ps1'
$jit = Join-Path (Split-Path $PSScriptRoot -Parent) 'surface-jit.ps1'
. $controller
. $jit

function Assert($condition, $message) { if (-not $condition) { throw $message } }

$pilotPolicySlots = @(
  [pscustomobject]@{ Running = $true; Busy = $false },
  [pscustomobject]@{ Running = $true; Busy = $true },
  [pscustomobject]@{ Running = $true; Busy = $false }
)
$drain = Get-SurfacePilotActions $pilotPolicySlots 599 600 8192 4096
Assert (($drain.Stop -join ',') -eq '0,2') 'concurrent return withdraws idle listeners'
Assert ($drain.Start.Count -eq 0 -and $pilotPolicySlots[1].Busy) 'active job survives return and no listener restarts'
$pilotPolicySlots[0].Running = $false; $pilotPolicySlots[2].Running = $false
$resume = Get-SurfacePilotActions $pilotPolicySlots 600 600 8192 4096
Assert (($resume.Start -join ',') -eq '0,2' -and $resume.Stop.Count -eq 0) 'three fixed slots resume after idle'
$oneSlot = @([pscustomobject]@{ Running = $false; Busy = $false })
Assert ((Get-SurfacePilotActions $oneSlot 600 600 8192 4096).Start.Count -eq 1) 'one-slot pilot'

$tempDirectory = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N'))
$directoryAcl = New-Object System.Security.AccessControl.DirectorySecurity
$directoryAcl.SetAccessRuleProtection($true, $false)
foreach ($sid in @([Security.Principal.WindowsIdentity]::GetCurrent().User, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
  $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, [System.Security.AccessControl.FileSystemRights]::FullControl, [System.Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit, [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Allow)
  $directoryAcl.AddAccessRule($rule)
}
[void][IO.Directory]::CreateDirectory($tempDirectory)
Set-Acl -LiteralPath $tempDirectory -AclObject $directoryAcl
try {
  $validPath = Join-Path $tempDirectory 'valid.txt'
  [IO.File]::WriteAllText($validPath, 'QUJD', [Text.Encoding]::ASCII)
  $config = Read-SurfaceJitConfig $validPath
  Assert ($config.Path -eq [IO.Path]::GetFullPath($validPath) -and $config.Value -ceq 'QUJD') 'valid Base64 returns path and value'

  $spacedPath = Join-Path $tempDirectory 'spaced.txt'
  [IO.File]::WriteAllText($spacedPath, 'QU JD', [Text.Encoding]::ASCII)
  $spacedError = $null
  try { [void](Read-SurfaceJitConfig $spacedPath) } catch { $spacedError = $_.Exception.Message }
  Assert ($spacedError -like '*vuota o non valida*') 'spaces in config must be rejected'

  $missingError = $null
  try { [void](Read-SurfaceJitConfig (Join-Path $tempDirectory 'missing.txt')) } catch { $missingError = $_.Exception.Message }
  Assert ($missingError -like '*assente*') 'missing config must be rejected'
} finally {
  Remove-Item -LiteralPath $tempDirectory -Recurse -Force
}
Write-Output 'OK: three-slot pilot policy and JIT config validation'
