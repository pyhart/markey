# Prints the folder of a good Node. Fetches Node into data\tools when this computer has none, or an old one.
$ErrorActionPreference = "Stop"; $ProgressPreference = "SilentlyContinue"
$root = Split-Path $PSScriptRoot -Parent; $mine = Join-Path $root "data\tools\node"
function Test-Node($exe) { if (-not $exe -or -not (Test-Path $exe)) { return $false }; try { [version]((& $exe -p "process.versions.node") | Out-String).Trim() -ge [version]"22.18.0" } catch { $false } }
$have = (Get-Command node -ErrorAction SilentlyContinue | Select-Object -First 1).Source
if (Test-Node $have) { Split-Path $have; exit 0 }
if (-not (Test-Node "$mine\node.exe")) {
  [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
  [Console]::Error.WriteLine("Getting Node. This takes a minute.")
  $cpu = if ($env:PROCESSOR_ARCHITECTURE -eq "ARM64") { "arm64" } else { "x64" }; $from = "https://nodejs.org/dist/latest-v22.x"
  $box = Join-Path $root "data\tools\new"; if (Test-Path $box) { Remove-Item $box -Recurse -Force }; New-Item -ItemType Directory -Force $box | Out-Null
  Invoke-WebRequest "$from/SHASUMS256.txt" -OutFile "$box\sums.txt" -UseBasicParsing
  $sum, $file = (Select-String -Path "$box\sums.txt" -Pattern "node-v.*-win-$cpu\.zip$").Line -split "\s+"
  Invoke-WebRequest "$from/$file" -OutFile "$box\$file" -UseBasicParsing
  if ((Get-FileHash "$box\$file" -Algorithm SHA256).Hash -ne $sum) { throw "The download was damaged. Try again." }
  & "$env:SystemRoot\System32\tar.exe" -xf "$box\$file" -C $box; if (Test-Path $mine) { Remove-Item $mine -Recurse -Force }
  Move-Item (Join-Path $box ($file -replace "\.zip$", "")) $mine; Remove-Item $box -Recurse -Force
}
$mine
