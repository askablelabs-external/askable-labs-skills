# Starts the uploader on Windows. The first start on a computer downloads the build for it from the
# release that release.txt names, checks it against the SHA-256 pinned there and caches it; later
# starts run the cached copy. stdout belongs to MCP, so every message goes to stderr.
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

function Say([string]$Message) { [Console]::Error.WriteLine("kw-uploader: $Message") }
function Fail([string]$Message) { Say $Message; exit 1 }

$release = @{}
foreach ($line in [IO.File]::ReadAllLines((Join-Path $PSScriptRoot 'release.txt'))) {
  $key, $value = $line -split ' ', 2
  if ($key) { $release[$key] = $value }
}

# Windows on Arm runs the x64 build through its emulation.
$target = 'windows-x64'
$version = $release['version']
$url = $release['url']
$sha = $release[$target]
if (-not ($version -and $url -and $sha)) { Fail "the plugin's release.txt is incomplete. Reinstall the plugin." }

$root = if ($env:KW_UPLOADER_CACHE) { $env:KW_UPLOADER_CACHE } else { Join-Path $env:LOCALAPPDATA 'Askable\kw-uploader' }
$dir = Join-Path $root $sha
$binary = Join-Path $dir 'kw-uploader.exe'
$part = Join-Path $dir 'kw-uploader.exe.gz.part'
$lockPath = Join-Path $dir 'lock'
$asset = "$url/kw-uploader-$target.exe.gz"

# Resumes a partial file left by an earlier start. Returns curl's exit code and leaves the final HTTP
# status in $script:http.
$http = ''
function Invoke-Fetch {
  $script:http = ''
  $curl = Join-Path $env:SystemRoot 'System32\curl.exe'
  if (Test-Path -LiteralPath $curl) {
    $info = New-Object System.Diagnostics.ProcessStartInfo
    $info.FileName = $curl
    $info.Arguments = '--fail --location --silent --show-error --connect-timeout 15 --retry 2 --continue-at - --write-out "%{{http_code}}" --output "{0}" "{1}"' -f $part, $asset
    $info.UseShellExecute = $false
    # Redirected so curl never touches the host's MCP pipes.
    $info.RedirectStandardInput = $true
    $info.RedirectStandardOutput = $true
    $info.RedirectStandardError = $true
    $process = [Diagnostics.Process]::Start($info)
    $process.StandardInput.Close()
    $errors = $process.StandardError.ReadToEnd()
    $script:http = $process.StandardOutput.ReadToEnd().Trim()
    $process.WaitForExit()
    if ($errors) { [Console]::Error.Write($errors) }
    return $process.ExitCode
  }
  try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
    Invoke-WebRequest -UseBasicParsing -Uri $asset -OutFile $part
    return 0
  } catch {
    Say $_.Exception.Message
    return 1
  }
}

# Unpacks the download and keeps it only when it matches its pin. False when it is incomplete or wrong.
function Complete-Install {
  if (-not (Test-Path -LiteralPath $part)) { return $false }
  $unpacked = Join-Path $dir "kw-uploader.$PID.tmp"
  try {
    $source = [IO.File]::OpenRead($part)
    try {
      $gzip = New-Object IO.Compression.GZipStream($source, [IO.Compression.CompressionMode]::Decompress)
      $output = [IO.File]::Create($unpacked)
      try { $gzip.CopyTo($output) } finally { $output.Dispose() }
    } finally { $source.Dispose() }
    $actual = (Get-FileHash -Algorithm SHA256 -LiteralPath $unpacked).Hash.ToLowerInvariant()
    if ($actual -ne $sha) { throw 'mismatch' }
    if (-not (Test-Path -LiteralPath $binary)) { [IO.File]::Move($unpacked, $binary) }
    Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
    return $true
  } catch {
    return $false
  } finally {
    Remove-Item -LiteralPath $unpacked -Force -ErrorAction SilentlyContinue
  }
}

function Stop-DownloadFailed {
  if ($script:http -eq '404') {
    Fail "version $version of the uploader is not published yet. Try again in a few minutes. If it keeps failing, contact the Askable team."
  }
  Fail "could not download the uploader for version $version from $asset. Check the internet connection, then start the uploader again. If it keeps failing, contact the Askable team."
}

function Install-Uploader {
  if (Complete-Install) { return }
  $status = Invoke-Fetch
  # The server would not resume the partial file (a 416, or curl's 33 or 36), so start it afresh.
  if ($status -ne 0 -and ($script:http -eq '416' -or @(33, 36) -contains $status)) {
    Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
    $status = Invoke-Fetch
  }
  if ($status -ne 0) { Stop-DownloadFailed }
  if (Complete-Install) { return }
  # A complete download that does not match can only be a corrupt partial file from an earlier start.
  Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
  if ((Invoke-Fetch) -ne 0) { Stop-DownloadFailed }
  if (Complete-Install) { return }
  Remove-Item -LiteralPath $part -Force -ErrorAction SilentlyContinue
  Fail 'the downloaded uploader did not match its pinned SHA-256, so it was deleted. Contact the Askable team.'
}

function Remove-StaleVersions {
  Get-ChildItem -LiteralPath $root -Directory -ErrorAction SilentlyContinue |
    Where-Object { $_.Name -ne $sha -and $_.LastWriteTimeUtc -lt [DateTime]::UtcNow.AddDays(-30) } |
    Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
}

$null = New-Item -ItemType Directory -Force -Path $dir
(Get-Item -LiteralPath $dir).LastWriteTimeUtc = [DateTime]::UtcNow

# An open handle with no sharing is the lock: Windows releases it when its owner exits, however it exits.
$waited = 0
while (-not (Test-Path -LiteralPath $binary)) {
  $lock = $null
  try { $lock = [IO.File]::Open($lockPath, 'OpenOrCreate', 'ReadWrite', 'None') } catch { $lock = $null }
  if ($lock) {
    try {
      if (-not (Test-Path -LiteralPath $binary)) {
        if (Test-Path -LiteralPath $part) { Say 'resuming the download of the uploader.' }
        else { Say 'downloading the uploader for this computer, which happens once per version (about 50 MB).' }
        Install-Uploader
        Remove-StaleVersions
      }
    } finally { $lock.Dispose() }
    break
  }
  if ($waited -eq 0) { Say 'another start of the uploader is downloading it; waiting for that to finish.' }
  $waited++
  if ($waited -gt 600) { Fail 'gave up waiting for another start of the uploader to finish downloading it.' }
  Start-Sleep -Seconds 1
}

# No redirection, so the uploader inherits the host's pipes and PowerShell never re-encodes MCP traffic.
$info = New-Object System.Diagnostics.ProcessStartInfo
$info.FileName = $binary
$info.UseShellExecute = $false
$child = [Diagnostics.Process]::Start($info)
$child.WaitForExit()
exit $child.ExitCode
