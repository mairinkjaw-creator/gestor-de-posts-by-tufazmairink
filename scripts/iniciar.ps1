# Inicia o Gestor de Posts (se ainda não estiver rodando) e abre no navegador.
$raiz = Split-Path -Parent $PSScriptRoot
$url = 'http://127.0.0.1:8830'
try { Invoke-WebRequest "$url/api/status" -UseBasicParsing -TimeoutSec 2 | Out-Null } catch {
  Start-Process -FilePath 'node' -ArgumentList '--env-file-if-exists=.env', 'server.js' -WorkingDirectory $raiz -WindowStyle Hidden
  Start-Sleep -Seconds 2
}
Start-Process $url
