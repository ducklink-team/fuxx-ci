function Read-SurfaceJitConfig {
  param([string]$Path)
  $full = [IO.Path]::GetFullPath($Path)
  if ($full.StartsWith('\\') -or -not (Test-Path -LiteralPath $full -PathType Leaf)) { throw 'Config JIT assente o percorso condiviso/non valido.' }
  $item = Get-Item -LiteralPath $full -Force
  if (($item.Attributes -band [IO.FileAttributes]::ReparsePoint) -or $item.Length -gt 65536) { throw 'Config JIT non regolare o troppo grande.' }
  $allowed = @([Security.Principal.WindowsIdentity]::GetCurrent().User.Value, 'S-1-5-18', 'S-1-5-32-544')
  foreach ($rule in (Get-Acl -LiteralPath $full).Access) {
    if ($rule.AccessControlType -eq 'Allow' -and $rule.IdentityReference.Translate([Security.Principal.SecurityIdentifier]).Value -notin $allowed) { throw 'ACL config JIT condivisa.' }
  }
  $value = [IO.File]::ReadAllText($full, [Text.Encoding]::ASCII).Trim()
  if (-not $value -or $value -match '\s') { throw 'Config JIT vuota o non valida.' }
  try { [void][Convert]::FromBase64String($value) } catch { throw 'Config JIT non è Base64 valida.' }
  return @{ Path = $full; Value = $value }
}

function Start-SurfaceJitContainer {
  param([string]$Distro, [string]$Image, [string]$Name, [int]$MemoryMB)
  $command = "printf '%s\n' 'ACTIONS_RUNNER_HOOK_JOB_STARTED=/tmp/fuxx-job-started-hook.sh' >> /home/runner/.env; printf '%s\n' '#!/bin/sh' 'touch /tmp/fuxx-job-started' > /tmp/fuxx-job-started-hook.sh; chmod +x /tmp/fuxx-job-started-hook.sh; IFS= read -r jit; exec ./run.sh --jitconfig `"`$jit`""
  $tokens = @('docker', 'run', '--rm', '--init', '-i', '--name', $Name,
    '--label', 'fuxx.surface-pilot=true', '--security-opt', 'no-new-privileges:true', '--memory', "${MemoryMB}m", '--cpus', '2',
    '--entrypoint', 'bash', $Image, '-c')
  return [Diagnostics.Process]::Start((New-SurfaceWslProcessStartInfo -Distro $Distro -CommandTokens $tokens -Script $command))
}

function Send-SurfaceJitConfig {
  param([Diagnostics.Process]$Process, [string]$Name, [string]$Distro, [hashtable]$Config)
  try {
    Write-Host "Slot ${Name}: attendo l'avvio del container Docker."
    $deadline = [DateTime]::UtcNow.AddSeconds(20); $ready = $false
    do {
      if ($Process.HasExited) { throw 'Docker non ha avviato il container; config JIT conservata.' }
      $result = & wsl.exe -d $Distro -u root -- docker inspect -f '{{.State.Running}}' $Name 2>$null
      if ($LASTEXITCODE -eq 0 -and $result -eq 'true') { $ready = $true; break }
      Start-Sleep -Milliseconds 250
    } while ([DateTime]::UtcNow -lt $deadline)
    if (-not $ready) { throw 'Container non pronto; config JIT conservata.' }
    $Process.StandardInput.Write($Config.Value + [char]10); $Process.StandardInput.Close()
  } catch {
    Write-Warning "Slot ${Name}: avvio Docker/WSL fallito; config JIT conservata."
    & wsl.exe -d $Distro -u root -- docker stop --time 2 $Name 2>$null | Out-Null
    if (-not $Process.HasExited) { $Process.WaitForExit() }
    throw
  }
  try { Remove-Item -LiteralPath $Config.Path -Force -ErrorAction Stop; return $true }
  catch { Write-Warning 'Config JIT acquisita dal runner ma file non eliminato; non verrà riutilizzato.'; return $false }
}

function Test-SurfaceJitBusy {
  param([string]$Distro, [string]$Name)
  $state = & wsl.exe -d $Distro -u root -- docker inspect -f '{{.State.Running}}' $Name 2>$null
  if ($LASTEXITCODE -ne 0 -or $state -ne 'true') { return $true }
  & wsl.exe -d $Distro -u root -- docker exec $Name test -f /tmp/fuxx-job-started 2>$null
  if ($LASTEXITCODE -eq 0) { return $true }
  if ($LASTEXITCODE -ne 1) { return $true }
  $processList = & wsl.exe -d $Distro -u root -- docker top $Name -eo args 2>$null
  if ($LASTEXITCODE -ne 0) { return $true }
  return [bool]($processList -match 'Runner\.Worker')
}
