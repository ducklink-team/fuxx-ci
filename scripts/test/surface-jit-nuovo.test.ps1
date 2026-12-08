$ErrorActionPreference = 'Stop'
$source = Join-Path (Split-Path $PSScriptRoot -Parent) 'surface-jit-nuovo.ps1'
$reader = Join-Path (Split-Path $PSScriptRoot -Parent) 'surface-jit.ps1'
. $reader
. $source
function Assert($condition, $message) { if (-not $condition) { throw $message } }

$root = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString('N'))
[void][IO.Directory]::CreateDirectory($root)
$oldLocal = $env:LOCALAPPDATA; $oldProfile = $env:USERPROFILE
try {
  $env:LOCALAPPDATA = $root; $env:USERPROFILE = $root
  $secretFile = Join-Path $root '.secrets.env'
  [IO.File]::WriteAllText($secretFile, "OTHER=value`nFUXX_RUNNER_PAT=synthetic-token`n")
  Assert ((Get-SurfacePat) -ceq 'synthetic-token') 'PAT is read without output'
  $script:calls = 0; $script:capturedUri = $null; $script:capturedHeaders = $null; $script:capturedBody = $null
  $path = New-SurfaceJitConfig -Name 'matteosurface-0-abc123' -Pat (Get-SurfacePat) -Invoke {
    param($uri, $headers, $body)
    $script:calls++
    $script:capturedUri = $uri; $script:capturedHeaders = $headers; $script:capturedBody = $body
    return @{ runner = @{ id = 123; name = $body.name }; encoded_jit_config = 'QUJD' }
  }
  Assert ($script:capturedUri -eq 'https://api.github.com/orgs/ducklink-team/actions/runners/generate-jitconfig') 'endpoint'
  Assert ($script:capturedHeaders.Authorization -eq 'Bearer synthetic-token' -and $script:capturedHeaders.'X-GitHub-Api-Version' -eq '2022-11-28') 'headers'
  Assert ($script:capturedBody.runner_group_id -eq 1 -and ($script:capturedBody.labels -join ',') -eq 'fuxx-org,surface') 'group and labels'
  Assert ($script:capturedBody.name -eq 'matteosurface-0-abc123' -and $script:capturedBody.work_folder -eq '_work') 'runner fields'
  $config = Read-SurfaceJitConfig $path
  Assert ($config.Value -ceq 'QUJD' -and $config.Path -eq $path) 'generated config is privately readable'
  Assert ($calls -eq 1) 'one API request'

  [IO.File]::WriteAllText($secretFile, 'OTHER=value')
  Assert (-not (Get-SurfacePat)) 'missing PAT returns empty'
  $missing = $null
  try { [void](New-SurfaceJitConfig -Name 'runner' -Pat '' -Invoke { throw 'must not run' }) } catch { $missing = $_.Exception.Message }
  Assert ($missing -like '*token*') 'missing PAT is reported clearly'

  $absent = $null
  try { [void](New-SurfaceJitConfig -Name 'matteosurface-0-def456' -Pat 'synthetic-token' -Invoke { return @{ runner = @{} } }) } catch { $absent = $_.Exception.Message }
  Assert ($absent -like '*encoded_jit_config*' -and -not (Test-Path (Join-Path $root 'fuxx\surface-jit\matteosurface-0-def456.txt'))) 'missing response field writes no file'

  $http = $null
  try { [void](New-SurfaceJitConfig -Name 'matteosurface-0-def456' -Pat 'synthetic-token' -Invoke { throw 'HTTP failure synthetic-token' }) } catch { $http = $_.Exception.Message }
  Assert ($http -notlike '*synthetic-token*') 'HTTP errors never reveal PAT'
} finally {
  $env:LOCALAPPDATA = $oldLocal; $env:USERPROFILE = $oldProfile
  Remove-Item -LiteralPath $root -Recurse -Force
}
Write-Output 'OK: JIT config creation, private ACL, PAT handling and sanitized errors'
