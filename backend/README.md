# Backend do PA Sob Pressão

Para executar o projeto integrado, consulte `../README.md` e use `python iniciar.py` na pasta principal. As instruções abaixo continuam válidas para executar somente o backend de forma independente.

Backend do simulador acadêmico de pronto atendimento. Implementa FIFO e prioridade com aging, agenda de eventos, médicos, CSV e indicadores. API 1.0.0 para integração com frontend independente.

## Iniciar no Windows

Use Python 3.11 ou superior. A revisão atual foi validada com Python 3.13.3 no Linux. No PowerShell, dentro desta pasta:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements-dev.txt
.\.venv\Scripts\python.exe -m pytest -q
.\.venv\Scripts\python.exe -m pip_audit -r requirements.txt --strict
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

Na primeira execução após extrair o ZIP, crie o ambiente e instale as dependências. Nas próximas execuções, basta o comando `uvicorn`. Os scripts `instalar.ps1` e `iniciar.ps1` automatizam as mesmas etapas.

- API: http://127.0.0.1:8000
- Swagger: http://127.0.0.1:8000/docs
- OpenAPI: http://127.0.0.1:8000/openapi.json
- Saúde: http://127.0.0.1:8000/health

Em Linux/macOS, use `python3 -m venv .venv` e substitua `.venv\Scripts\python.exe` por `.venv/bin/python`.

## Experimentar a API

No Swagger, execute `GET /api/v1/scenarios/crise`. Copie somente `strategy`, `config` e `events` para `POST /api/v1/simulations`. Para comparar, envie somente `config` e `events` para `POST /api/v1/simulations/compare`.

PowerShell:

```powershell
$cenario = Invoke-RestMethod http://127.0.0.1:8000/api/v1/scenarios/crise
$entrada = @{ strategy = 'PRIORIDADE'; config = $cenario.config; events = $cenario.events }
$resultado = Invoke-RestMethod http://127.0.0.1:8000/api/v1/simulations -Method Post -ContentType 'application/json' -Body ($entrada | ConvertTo-Json -Depth 20)
$resultado.metrics | ConvertTo-Json -Depth 10
$comparacao = @{ config = $cenario.config; events = $cenario.events }
Invoke-RestMethod http://127.0.0.1:8000/api/v1/simulations/compare -Method Post -ContentType 'application/json' -Body ($comparacao | ConvertTo-Json -Depth 20)
```

CSV próprio, sem iniciar API e sem bibliotecas externas:

```powershell
python scripts/simulate_csv.py data/crise.csv --compare --doctors 2 --alpha 1
```

Use cabeçalhos `timestamp,type,patient_id,risk,duration,resource_id`. Campos não aplicáveis ficam vazios. Também são aceitos os cabeçalhos `evento,paciente_id,risco,duracao,recurso` do enunciado e o tipo `CHEGADA` como alias de `CHEGADA_PACIENTE`. A API recebe JSON; converta o CSV com `app.scenarios.load_csv` ou use a CLI. Não há endpoint de upload de CSV.

## Integração e manutenção

Arquivos para integrar o frontend:

1. `docs/API_CONTRACT.md`: regras, campos e erros.
2. `docs/openapi.json`: tipos completos legíveis por máquinas.
3. `docs/examples/`: requisições e respostas reais, incluindo os três cenários.
4. `docs/PARA_FRONTEND.md`: instruções para implementar a interface.

Para quem aprimorar o backend, envie a pasta completa, excluindo `.venv`, `__pycache__` e `.pytest_cache`. O ZIP fornecido contém o código e os documentos, sem dependências instaladas.

Responsabilidades:

| Arquivo/pasta | Responsabilidade |
| --- | --- |
| `app/core/models.py` | Modelos, validações, configurações e índice de pacientes |
| `app/core/priority.py` | Fórmula e desempates da prioridade |
| `app/core/queue_manager.py` | Fila FIFO em deque e fila de prioridade em heaps por risco |
| `app/core/simulation.py` | Agenda cronológica, alocação e comparação |
| `app/core/metrics.py` | Indicadores e ranking de espera |
| `app/schemas/api.py` | Contrato Pydantic de entrada e saída |
| `app/api/routes.py` | Adaptação entre HTTP e motor |
| `app/api/compression.py` | Negociação de compactação gzip para respostas grandes |
| `app/main.py` | Aplicação, CORS e erros |
| `app/scenarios.py`, `data/` | Leitura de CSV e catálogo de cenários |
| `tests/` | Testes de motor, referência independente e API |

O motor pode ser importado sem FastAPI. Exemplo de busca por ID em código: `PatientRegistry.add(patient)` e `PatientRegistry.get('P001')`. Cada resposta da simulação também contém os pacientes com seus IDs; não há armazenamento entre requisições nem endpoint de consulta persistente.

CORS aceita por padrão `localhost` e `127.0.0.1`, portas 5173 e 3000. Para mudar, defina antes de iniciar:

```powershell
$env:CORS_ORIGINS = 'http://localhost:5173,http://localhost:8080'
```

## Validação e resultados

```powershell
.\.venv\Scripts\python.exe -m pytest -q --junitxml=docs/test-results.xml
.\.venv\Scripts\python.exe scripts/export_examples.py
```

`docs/RESULTADOS.md` interpreta os cenários e discute complexidade. `docs/VALIDACAO.md` registra os testes realizados. As dependências diretas ficam fixadas em `requirements.txt` e `requirements-dev.txt`; o CI resolve as transitivas e executa `pip-audit` em cada push e pull request.

## Regras e limites

- Cada execução é independente, em memória e síncrona. Não há banco ou autenticação. O frontend integrado está em `../frontend`.
- A entrada admite até 10.000 eventos e 1 a 100 médicos. A fila de prioridade avalia até cinco candidatos por seleção e remove o escolhido em tempo logarítmico no tamanho do heap daquele risco.
- Não há interrupção de atendimento. Indisponibilidade durante uma consulta bloqueia apenas novas alocações até a liberação.
- `HH:MM` é tempo absoluto de simulação, com horas acima de 23 para outro dia; todas as durações e esperas usam minutos inteiros.
- A política é acadêmica e não deve ser usada para decisões clínicas.
- Foi utilizada IA na implementação, documentação e elaboração dos testes. O autor deve compreender e conferir os algoritmos antes da apresentação.
