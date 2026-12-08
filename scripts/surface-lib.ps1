# The floor gates admissions only; it does not cap memory used by an admitted job.

function Test-SurfaceAdmission {
  param([int]$Idle, [int]$Threshold, [long]$AvailableMB, [long]$FloorMB, [bool]$SlotBusy)
  return ($Idle -ge $Threshold -and $AvailableMB -ge $FloorMB -and -not $SlotBusy)
}

function Get-SurfaceElapsedMilliseconds {
  param([uint32]$Now, [uint32]$Then)
  if ($Now -ge $Then) { return [uint64]$Now - [uint64]$Then }
  return ([uint64][uint32]::MaxValue - [uint64]$Then) + [uint64]$Now + 1
}

function Get-SurfaceIdleSeconds {
  if (-not ('SurfaceLastInput' -as [type])) {
    Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class SurfaceLastInput {
  [StructLayout(LayoutKind.Sequential)] public struct Info { public uint Size; public uint Tick; }
  [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref Info info);
  public static uint Tick() { var i = new Info { Size = (uint)Marshal.SizeOf(typeof(Info)) }; if (!GetLastInputInfo(ref i)) throw new InvalidOperationException("GetLastInputInfo failed"); return i.Tick; }
}
'@
  }
  $now = [uint32](([long][Environment]::TickCount) -band 0xffffffffL)
  $last = [uint32][SurfaceLastInput]::Tick()
  return [int][math]::Floor((Get-SurfaceElapsedMilliseconds $now $last) / 1000.0)
}

function Invoke-SurfaceRunnerStep {
  param([object[]]$Slots, [string[]]$Paths, [int]$IdleFor, [long]$FloorMB,
    [scriptblock]$GetIdle, [scriptblock]$GetMemory, [scriptblock]$StartLauncher)
  for ($i = 0; $i -lt 3; $i++) {
    $idle = & $GetIdle
    $memory = & $GetMemory
    if (Test-SurfaceAdmission -Idle $idle -Threshold $IdleFor -AvailableMB $memory -FloorMB $FloorMB -SlotBusy ($null -ne $Slots[$i])) {
      $Slots[$i] = & $StartLauncher $Paths[$i]
    }
  }
}

function Get-SurfaceAvailableMemoryMB {
  return [long]((Get-CimInstance Win32_OperatingSystem -ErrorAction Stop).FreePhysicalMemory / 1024)
}

function Get-SurfacePilotActions {
  param([object[]]$Slots, [int]$Idle, [int]$Threshold, [long]$AvailableMB, [long]$FloorMB)
  $start = @(); $stop = @()
  for ($i = 0; $i -lt $Slots.Count; $i++) {
    if ($Slots[$i].Running -and $Idle -lt $Threshold -and -not $Slots[$i].Busy) { $stop += $i }
    if (-not $Slots[$i].Running -and $Idle -ge $Threshold -and $AvailableMB -ge $FloorMB) { $start += $i }
  }
  return @{ Start = $start; Stop = $stop }
}

function Invoke-SurfaceWslDocker {
  param([string]$Distro, [string[]]$DockerArgs)
  & wsl.exe -d $Distro -u root -- docker @DockerArgs
  if ($LASTEXITCODE -ne 0) { throw "Docker/WSL ha restituito $LASTEXITCODE." }
}

function ConvertTo-WindowsArgument {
  param([string]$Value)
  $builder = [Text.StringBuilder]::new(); [void]$builder.Append('"'); $slashes = 0
  foreach ($character in $Value.ToCharArray()) {
    if ($character -eq '\') { $slashes++; continue }
    if ($character -eq '"') { [void]$builder.Append(('\' * (2 * $slashes + 1))); [void]$builder.Append('"'); $slashes = 0; continue }
    if ($slashes) { [void]$builder.Append(('\' * $slashes)); $slashes = 0 }
    [void]$builder.Append($character)
  }
  if ($slashes) { [void]$builder.Append(('\' * (2 * $slashes))) }
  [void]$builder.Append('"'); return $builder.ToString()
}

function New-SurfaceWslProcessStartInfo {
  param([string]$Distro, [string[]]$CommandTokens, [string]$Script)
  if ($Distro -notmatch '^[A-Za-z0-9][A-Za-z0-9._-]*$' -or
    @($CommandTokens | Where-Object { $_ -notmatch '^[A-Za-z0-9._:/=+-]+$' }).Count) {
    throw 'Argomenti WSL non validi.'
  }
  $psi = [Diagnostics.ProcessStartInfo]::new('wsl.exe')
  $psi.UseShellExecute = $false; $psi.RedirectStandardInput = $true
  $prefix = @('-d', $Distro, '-u', 'root', '--exec') + $CommandTokens
  $psi.Arguments = ($prefix -join ' ') + ' ' + (ConvertTo-WindowsArgument $Script)
  return $psi
}
