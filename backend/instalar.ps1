$ErrorActionPreference = 'Stop'
Set-Location -LiteralPath $PSScriptRoot
if (-not (Test-Path -LiteralPath '.venv\Scripts\python.exe')) {
    python -m venv .venv
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível criar o ambiente Python.' }
}
& '.\.venv\Scripts\python.exe' -m pip install -r requirements-dev.txt
if ($LASTEXITCODE -ne 0) { throw 'Falha na instalação. Confira acesso à internet e a versão do Python.' }
& '.\.venv\Scripts\python.exe' -m pytest -q
if ($LASTEXITCODE -ne 0) { throw 'Há testes com falha.' }
& '.\.venv\Scripts\python.exe' -m pip_audit -r requirements.txt --strict
if ($LASTEXITCODE -ne 0) { throw 'A auditoria encontrou uma dependência vulnerável ou inválida.' }
