# Encerra o servidor do Gestor de Posts.
try { Invoke-WebRequest 'http://127.0.0.1:8830/api/encerrar' -Method Post -UseBasicParsing -TimeoutSec 3 | Out-Null } catch {}
