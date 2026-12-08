function Get-SurfacePat {
  $path = Join-Path $env:USERPROFILE '.secrets.env'
  if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { return $null }
  try {
    foreach ($line in [IO.File]::ReadAllLines($path)) {
      if ($line -match '^\s*FUXX_RUNNER_PAT\s*=\s*(.*?)\s*$') {
        $value = $Matches[1].Trim('"', "'")
        if ($value) { return $value }
        return $null
      }
    }
  } catch { throw 'Il file delle credenziali non è leggibile.' }
  return $null
}

function New-SurfaceJitConfig {
  param([Parameter(Mandatory)][string]$Name, [Parameter(Mandatory)][AllowEmptyString()][string]$Pat,
    [scriptblock]$Invoke = { param($uri, $headers, $body) Invoke-RestMethod -Method Post -Uri $uri -Headers $headers -Body ($body | ConvertTo-Json -Compress) -ContentType 'application/json' -ErrorAction Stop })
  if (-not $Pat) { throw 'Token PAT assente; slot non avviato.' }
  if ($Name -notmatch '^matteosurface-[0-2]-[A-Za-z0-9]{6}$') { throw 'Nome runner non valido.' }
  $uri = 'https://api.github.com/orgs/ducklink-team/actions/runners/generate-jitconfig'
  $headers = @{ Authorization = "Bearer $Pat"; 'X-GitHub-Api-Version' = '2022-11-28' }
  $body = @{ name = $Name; runner_group_id = 1; labels = @('fuxx-org', 'surface'); work_folder = '_work' }
  try { $response = & $Invoke $uri $headers $body }
  catch { throw 'Richiesta GitHub per la config JIT fallita.' }
  $encoded = $response.encoded_jit_config
  if (-not ($encoded -is [string]) -or -not $encoded) { throw 'Risposta GitHub senza encoded_jit_config.' }
  try { [void][Convert]::FromBase64String($encoded) } catch { throw 'Risposta GitHub con config JIT non valida.' }
  $directory = Join-Path $env:LOCALAPPDATA 'fuxx\surface-jit'
  try {
    [void][IO.Directory]::CreateDirectory($directory)
    $acl = New-Object System.Security.AccessControl.DirectorySecurity
    $acl.SetAccessRuleProtection($true, $false)
    foreach ($sid in @([Security.Principal.WindowsIdentity]::GetCurrent().User, [Security.Principal.SecurityIdentifier]::new('S-1-5-18'), [Security.Principal.SecurityIdentifier]::new('S-1-5-32-544'))) {
      $rule = [System.Security.AccessControl.FileSystemAccessRule]::new($sid, [System.Security.AccessControl.FileSystemRights]::FullControl, [Security.AccessControl.InheritanceFlags]::ContainerInherit -bor [Security.AccessControl.InheritanceFlags]::ObjectInherit, [Security.AccessControl.PropagationFlags]::None, [Security.AccessControl.AccessControlType]::Allow)
      [void]$acl.AddAccessRule($rule)
    }
    Set-Acl -LiteralPath $directory -AclObject $acl -ErrorAction Stop
    $path = Join-Path $directory "$Name.txt"
    [IO.File]::WriteAllText($path, $encoded, [Text.Encoding]::ASCII)
    return $path
  } catch { throw 'Scrittura privata della config JIT fallita.' }
}
