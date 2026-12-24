# Run in Windows PowerShell or PowerShell 7. No download or third-party packages.
[CmdletBinding()]
param([string]$Destination = $PSScriptRoot)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
$src = Join-Path $PSScriptRoot 'src'
$files = @('manifest.json', 'bootstrap.js', 'core.js', 'services.js', 'sync.js', 'reader.js', 'reader.css', 'preferences.js', 'preferences.xhtml', 'preferences-pane.js', 'preferences.css', 'icon16.png', 'icon32.png', 'icon48.png', 'icon64.png', 'icon96.png', 'icon128.png', 'icon256.png')
$manifest = Get-Content -LiteralPath (Join-Path $src 'manifest.json') -Encoding UTF8 -Raw | ConvertFrom-Json
$dir = (Resolve-Path -LiteralPath $Destination).Path
$target = Join-Path $dir ("MedReader-" + $manifest.version + ".xpi")
if (Test-Path -LiteralPath $target) {throw "File already exists. Choose another destination, or change the version in manifest.json."}
$archive = [IO.Compression.ZipFile]::Open($target,[IO.Compression.ZipArchiveMode]::Create)
try {
    foreach ($name in $files) {
        $path = Join-Path $src $name
        [void][IO.Compression.ZipFileExtensions]::CreateEntryFromFile($archive,$path,$name,[IO.Compression.CompressionLevel]::Optimal)
    }
} finally { $archive.Dispose() }
Write-Output $target
