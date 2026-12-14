# Validação da entrega

Validação histórica de 18/11/2026 em Linux x86-64 com Python 3.13.3. O lock usado naquela execução foi removido após a atualização de segurança das dependências. A revisão atual instala `requirements-dev.txt`, mantém as dependências diretas fixadas e executa `pip-audit` no CI.

## Suíte automatizada

| Grupo | Resultado | Cobertura |
| --- | --- | --- |
| Motor e CSV | 89 passaram | Aging, desempates, fila com 10.000 chegadas, ordem com 100 médicos, contagens, limites, CSV e saída UTF-8 da CLI |
| Contrato e rotas | 38 passaram | Schemas, OpenAPI, exemplos de resposta, erros e campos nulos |
| Integração HTTP | 32 passaram | Rotas via TestClient, CORS, gzip, Unicode inválido e durações extremas em ambas as estratégias |
| Total | 159 passaram | Zero falhas e zero pulos |

Os relatórios estão em `test-results.xml` e `core-test-results.xml`. A suíte cresceu de 148 para 159 casos desde a primeira otimização. A configuração e os JSONs dos cenários existentes continuam compatíveis com o cliente de referência. A alteração do OpenAPI limita as opções de entrada aos três tipos que o motor aceita. Os eventos internos continuam no enum do histórico.

Os testes originais do motor incluem 30 casos pseudoaleatórios que comparam o agendamento a uma referência independente minuto a minuto. Nesta revisão também foram comparados os resultados completos com os da versão já otimizada em 250 cargas geradas com sementes de 0 a 249. Os casos variaram número de médicos, chegadas, duração, alpha, bases de risco e mudanças repetidas de disponibilidade. Todos coincidiram em ambas as estratégias, inclusive históricos, filas finais, timelines e indicadores.

O `pip check`, a compilação dos módulos e a execução da CLI com `python -S` passaram. A CLI de crise produziu o mesmo JSON da versão já otimizada. O novo teste de redirecionamento confirmou saída UTF-8 mesmo com a codificação padrão configurada como ASCII.

## Integração pelo navegador

Um cliente de teste em `http://127.0.0.1:5173` executou `fetch` no Chrome 157 contra Uvicorn em `http://127.0.0.1:8000`. A origem cruzada usou a configuração CORS padrão. O cliente buscou configurações e catálogo, carregou os três cenários e enviou requisições de simulação e comparação. Os seis resultados, entregues com gzip e decodificados pelo navegador, corresponderam ao conteúdo dos exemplos JSON do ZIP original. A verificação incluiu a leitura da timeline, do histórico e dos pacientes por ID, além de fila pendente, campos nulos e erros estruturados 422 e 404.

O pacote recebido continha o backend e o contrato da API. A validação em navegador cobriu o consumo da API por um cliente de teste. Para conferir a interface específica, é necessário ter o código ou a URL do frontend do projeto.

## Medição de desempenho

Cada carga abaixo tem 10.000 pacientes distribuídos igualmente entre os cinco riscos e consultas de um minuto. As chegadas são simultâneas no minuto zero ou espaçadas de dois em dois minutos. Os tempos são medianas de sete execuções do motor e excluem a montagem da entrada e o HTTP. Os resultados completos coincidiram em todas as cargas.

| Carga | Versão já otimizada | Versão refinada |
| --- | ---: | ---: |
| Chegadas simultâneas, 1 médico, PRIORIDADE | 0,140 s | 0,113 s |
| Chegadas espaçadas, 100 médicos, PRIORIDADE | 0,531 s | 0,112 s |
| Chegadas espaçadas, 100 médicos, comparação FIFO e PRIORIDADE | 1,070 s | 0,222 s |

Na resposta HTTP da carga simultânea, o JSON ocupou 8.789.369 bytes sem compactação e 716.332 bytes com gzip, uma redução de cerca de 92%. A medição considerou apenas o corpo da resposta. A primeira revisão do heap havia reduzido o teste de 10.000 chegadas simultâneas de 27,624 s para 0,158 s em uma execução anterior de referência.

## Reprodução

```bash
python -m venv .venv
. .venv/bin/activate
python -m pip install -r requirements-dev.txt
python -m pip_audit -r requirements.txt --strict
python -m pytest -q --junitxml=docs/test-results.xml
python -m pytest -q tests/test_core.py --junitxml=docs/core-test-results.xml
python -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```

No Windows, use o Python da `.venv\Scripts` conforme o `README.md`. O Pytest exibiu um aviso de depreciação do plugin AnyIO sobre uma API interna do Pytest 10. As dependências diretas permanecem fixadas nos arquivos de requisitos e a auditoria automatizada impede a aceitação silenciosa de vulnerabilidades conhecidas.
