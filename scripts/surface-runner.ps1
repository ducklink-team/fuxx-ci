param(
  [switch]$Run,
  [string[]]$Launcher = @(),
  [int]$IdleSeconds = 600,
  [long]$MemoryFloorMB = 4096,
  [int]$PollSeconds = 5,
  [switch]$Pilot,
  [string]$Distro = 'Ubuntu-24.04',
  [string]$Image = 'fuxx-runner:2.338.2-h',
  [ValidateRange(1, 3)][int]$PilotSlots = 1,
  [string[]]$JitConfigPath = @(),
  [ValidateRange(1024, 16384)][int]$ContainerMemoryMB = 4096
)

. (Join-Path $PSScriptRoot 'surface-lib.ps1')
. (Join-Path $PSScriptRoot 'surface-jit.ps1')
. (Join-Path $PSScriptRoot 'surface-jit-nuovo.ps1')

function Start-SurfacePilot {
  param([string]$Distro, [string]$Image, [int]$IdleFor, [long]$FloorMB, [int]$PollFor,
    [int]$SlotsCount, [string[]]$ConfigPaths, [int]$MemoryMB)
  if ($Image -notin @('fuxx-runner:2.338.2-h', 'sha256:d3008eab8f045b02b9c08129ec76fc25f7732d631e9f54a405ca602412f7c09e')) {
    throw 'Pilot consentito solo con immagine fuxx-runner 2.338.2-h verificata.'
  }
  if ($ConfigPaths.Count -gt $SlotsCount) { throw 'Una config JIT per slot al massimo.' }
  $slots = @(0..($SlotsCount - 1) | ForEach-Object { [pscustomobject]@{ Name = "fuxx-surface-pilot-$_"; ConfigPath = $(if ($ConfigPaths.Count -gt $_) { $ConfigPaths[$_] } else { $null }); ConfigConsumed = $false; PatWarning = $false; Process = $null; Running = $false; Busy = $false } })
  # Assume WSL is not ours to stop until this pilot launches a container while idle.
  $wslStopped = $true
  # Pilot quarantinato: JIT deve portare la label GitHub surface-pilot.
  # JobStarted scatta dopo assegnazione; il ritiro al rientro conserva i busy, ma ha una race residua.
  while ($true) {
    $idle = Get-SurfaceIdleSeconds
    $memory = Get-SurfaceAvailableMemoryMB
    for ($i = 0; $i -lt $slots.Count; $i++) {
      $slot = $slots[$i]
      if ($null -ne $slot.Process -and $slot.Process.HasExited) {
        if ($slot.Process.ExitCode -ne 0) {
          Write-Warning "Slot $($slot.Name): launcher terminato con codice $($slot.Process.ExitCode)."
          throw "Avvio/runner non riuscito per $($slot.Name)."
        }
        $slot.Process.Dispose(); $slot.Process = $null; $slot.Running = $false; $slot.Busy = $false
      }
      if ($slot.ConfigConsumed -and $slot.ConfigPath -and -not (Test-Path -LiteralPath $slot.ConfigPath)) { $slot.ConfigConsumed = $false }
      if ($slot.Running) {
        $slot.Busy = Test-SurfaceJitBusy $Distro $slot.Name
      }
    }
    $actions = Get-SurfacePilotActions $slots $idle $IdleFor $memory $FloorMB
    foreach ($i in $actions.Stop) {
      if (Test-SurfaceJitBusy $Distro $slots[$i].Name) { $slots[$i].Busy = $true; continue }
      Invoke-SurfaceWslDocker $Distro @('stop', '--time', '10', $slots[$i].Name)
      if ($slots[$i].Process) { $slots[$i].Process.WaitForExit(); $slots[$i].Process.Dispose() }
      $slots[$i].Process = $null; $slots[$i].Running = $false; $slots[$i].Busy = $false
    }
    foreach ($i in $actions.Start) {
      $idle = Get-SurfaceIdleSeconds
      $memory = Get-SurfaceAvailableMemoryMB
      if ($idle -lt $IdleFor -or $memory -lt $FloorMB) { continue }
      if ($slots[$i].ConfigConsumed) { continue }
      if (-not $slots[$i].ConfigPath) {
        $pat = Get-SurfacePat
        if (-not $pat) {
          if (-not $slots[$i].PatWarning) { Write-Warning "Slot $($slots[$i].Name): PAT assente, runner non avviato."; $slots[$i].PatWarning = $true }
          continue
        }
        $suffix = -join (1..6 | ForEach-Object { [char](Get-Random -Minimum 97 -Maximum 123) })
        $slots[$i].ConfigPath = New-SurfaceJitConfig -Name "matteosurface-$i-$suffix" -Pat $pat
      }
      if (-not (Test-Path -LiteralPath $slots[$i].ConfigPath -PathType Leaf)) { continue }
      $config = Read-SurfaceJitConfig $slots[$i].ConfigPath
      Write-Host "Slot $($slots[$i].Name): avvio runner effimero."
      $wslStopped = $false
      $slots[$i].Process = Start-SurfaceJitContainer $Distro $Image $slots[$i].Name $MemoryMB
      $slots[$i].ConfigConsumed = -not (Send-SurfaceJitConfig $slots[$i].Process $slots[$i].Name $Distro $config)
      $slots[$i].Running = $true; $slots[$i].Busy = $false
    }
    if (@($slots | Where-Object Running).Count -eq 0 -and -not $wslStopped) {
      $otherContainers = & wsl.exe -d $Distro -u root -- docker ps -q 2>$null
      if ($LASTEXITCODE -eq 0 -and @($otherContainers).Count -eq 0) {
        & wsl.exe --terminate $Distro; $wslStopped = ($LASTEXITCODE -eq 0)
      }
    }
    Start-Sleep -Seconds $PollFor
  }
}

function Start-SurfaceRunnerController {
  param([string[]]$Paths, [int]$IdleFor, [long]$FloorMB, [int]$PollFor)
  if ($Paths.Count -ne 3 -or @($Paths | Where-Object { -not (Test-Path -LiteralPath $_ -PathType Leaf) }).Count) {
    throw 'Fornire esattamente tre percorsi eseguibili launcher esistenti.'
  }
  if ($IdleFor -lt 1 -or $FloorMB -lt 0 -or $PollFor -lt 1) { throw 'Soglie e polling non validi.' }
  $mutex = [Threading.Mutex]::new($false, 'Global\FUXXSurfaceRunnerController')
  if (-not $mutex.WaitOne(0)) { throw 'Un controller Surface è già in esecuzione.' }
  try {
    $slots = @($null, $null, $null)
    # Dopo attività nessuna nuova spawn; processi ammessi restano intatti fino all'uscita.
    # Un listener già avviato può ancora ricevere un job: Surface deve usare provisioning job-bound
    # oppure revocare i listener idle al ritorno dell'utente; il controller non cancella job in corso.
    while ($true) {
      for ($i = 0; $i -lt 3; $i++) {
        if ($null -ne $slots[$i] -and $slots[$i].HasExited) { $slots[$i] = $null }
      }
      Invoke-SurfaceRunnerStep -Slots $slots -Paths $Paths -IdleFor $IdleFor -FloorMB $FloorMB `
        -GetIdle { Get-SurfaceIdleSeconds } -GetMemory { Get-SurfaceAvailableMemoryMB } `
        -StartLauncher { param($path) Start-Process -FilePath $path -PassThru -WindowStyle Hidden -ErrorAction Stop }
      Start-Sleep -Seconds $PollFor
    }
  } finally { $mutex.ReleaseMutex(); $mutex.Dispose() }
}

if ($Pilot) { Start-SurfacePilot -Distro $Distro -Image $Image -IdleFor $IdleSeconds -FloorMB $MemoryFloorMB -PollFor $PollSeconds -SlotsCount $PilotSlots -ConfigPaths $JitConfigPath -MemoryMB $ContainerMemoryMB }
elseif ($Run) { Start-SurfaceRunnerController -Paths $Launcher -IdleFor $IdleSeconds -FloorMB $MemoryFloorMB -PollFor $PollSeconds }
