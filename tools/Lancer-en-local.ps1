# LP Business Cockpit 360° : lancement en local (solution de secours)
# Utilisation : double-cliquez sur « Lancer-en-local (secours).bat ».
# Ce script sert l'application depuis le dossier « application » de cette archive, sur http://localhost:8765/
# Aucune installation, aucun droit administrateur, aucune connexion Internet nécessaires.
$ErrorActionPreference = 'Stop'
$port = 8765
$root = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot 'application'))
$url = "http://localhost:$port/"
if (-not (Test-Path (Join-Path $root 'index.html'))) {
  Write-Host "Dossier 'application' introuvable a cote de ce script : $root" -ForegroundColor Red
  Read-Host "Appuyez sur Entree pour fermer"; exit 1
}
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.json' = 'application/json'; '.webmanifest' = 'application/manifest+json'; '.png' = 'image/png'; '.woff2' = 'font/woff2'; '.svg' = 'image/svg+xml'; '.txt' = 'text/plain; charset=utf-8' }
$listener = New-Object System.Net.HttpListener
$listener.Prefixes.Add($url)
try { $listener.Start() }
catch {
  Write-Host "Le port $port est deja utilise : l'application est sans doute deja lancee." -ForegroundColor Yellow
  try { Start-Process 'chrome' $url } catch { Start-Process $url }
  Start-Sleep -Seconds 3; exit 0
}
Write-Host ""
Write-Host "  LP Business Cockpit 360 est disponible sur $url" -ForegroundColor Cyan
Write-Host "  Laissez cette fenetre ouverte pendant l'utilisation. Fermez-la pour arreter."
Write-Host ""
if (-not $env:LP_NO_BROWSER) { try { Start-Process 'chrome' $url } catch { Start-Process $url } }
while ($listener.IsListening) {
  try { $ctx = $listener.GetContext() } catch { break }
  $res = $ctx.Response
  try {
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath)
    if ($path.EndsWith('/')) { $path = $path + 'index.html' }
    $rel = $path.TrimStart('/').Replace('/', [IO.Path]::DirectorySeparatorChar)
    $full = [IO.Path]::GetFullPath((Join-Path $root $rel))
    if ($full.StartsWith($root) -and (Test-Path -LiteralPath $full -PathType Leaf)) {
      $bytes = [IO.File]::ReadAllBytes($full)
      $ext = [IO.Path]::GetExtension($full).ToLower()
      $ct = $types[$ext]; if (-not $ct) { $ct = 'application/octet-stream' }
      $res.ContentType = $ct
      $res.Headers.Add('Cache-Control', 'no-cache')
      $res.ContentLength64 = $bytes.Length
      $res.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $res.StatusCode = 404 }
  } catch { $res.StatusCode = 500 }
  finally { $res.Close() }
}
