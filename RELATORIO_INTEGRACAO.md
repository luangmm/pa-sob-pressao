# Relatório de integração: PA Sob Pressão

Data: 20/11/2026. API/contrato: 1.0.0.

## Resultado e alcance da validação

Frontend e backend integrados na pasta `PA-Sob-Pressao`, com execução por `iniciar.py`, documentação e testes. Foram executados servidores FastAPI/Uvicorn e HTTP reais, inclusive a partir de outro diretório, e chamadas dos módulos JavaScript reais à API. Nenhuma ponte substituiu o FastAPI.

**A validação gráfica no navegador não foi concluída.** Não se afirma que as operações pela interface, responsividade, console ou downloads gráficos foram aprovados. Esse requisito permanece pendente por restrições concretas do ambiente, detalhadas abaixo. Os testes de módulos, templates e HTTP não equivalem a testar a interface em um navegador.

## Fontes utilizadas

Somente os dois arquivos fornecidos nesta solicitação:

| Parte | Nome recebido | SHA-256 |
| --- | --- | --- |
| Backend refinado | `backend-pedro-refinado(1).zip` | `96ec3a260e8a2ca15301e80eab07178f33c171988128e1ba3f329ccad4c74619` |
| Frontend definitivo | `frontend-pa-sob-pressao-definitivo (1).zip` | `d7135eb5ccfe0724575704ea7e9c818bf09a4b182cbda057f1bc7b9eae395092` |

O backend declara versão 1.0.0. O frontend não tinha versão semântica própria; sua identificação é o nome e o hash acima. Arquivos `.py` do motor `backend/app/core` foram preservados sem alterações. O CSS e `frontend/index.html` também foram preservados.

## Arquitetura e contratos conferidos

- Motor independente em `app/core`, schemas Pydantic em `app/schemas/api.py`, rotas HTTP em `app/api/routes.py` e configuração CORS em `app/config.py`.
- API: `GET /health`, `GET /api/v1/config`, `GET /api/v1/scenarios`, `GET /api/v1/scenarios/{nome}`, `POST /api/v1/simulations`, `POST /api/v1/simulations/compare`.
- Os eventos são carregados dentro da resposta do cenário; não há endpoint separado de eventos nem consulta persistente de pacientes.
- Simulação envia `{strategy, config, events}`; comparação envia `{config, events}`. Eventos externos: chegada, indisponibilidade e disponibilidade. O frontend já respeitava os contratos do backend refinado; não foi necessário inventar rotas nem adaptar o motor.
- Resultados, `metrics`, `patients`, `resources`, `event_history`, `timeline` e `waiting_queue` mantêm seus formatos.
- CORS permite as origens locais da interface. O inicializador inclui localhost/127.0.0.1:5173 mesmo quando há uma variável CORS preexistente, sem usar origem curinga.
- Padrões: backend 8000 e frontend 5173. O inicializador recusa portas ocupadas com diagnóstico, sem encerrar aplicações existentes e sem mudar silenciosamente os endereços.
- Sem Node, Docker ou dependência gráfica para usar a aplicação. Node é somente opcional para os testes adicionais de módulos. Não é distribuído `node_modules`.

## Alterações e correções

| Arquivo ou grupo | Alteração e justificativa |
| --- | --- |
| `iniciar.py` | Novo inicializador com caminhos relativos ao próprio arquivo, detecção da `.venv` da raiz, verificação das versões diretas do requirements, teste de portas, servidores, prontidão HTTP, abertura de navegador e encerramento coordenado. |
| `frontend/assets/js/api.js` | Timer/AbortController permanecem ativos durante fetch **e** leitura do corpo; `finally` limpa o timer em sucesso e erro. Timeout do corpo não é convertido indevidamente em JSON inválido. |
| `frontend/assets/js/state.js` | Revisão monotônica do rascunho, incrementada em mudanças de estratégia/configuração/eventos, incluindo edições posteriormente revertidas. |
| `frontend/assets/js/simulation.js` | Carregamentos da API e de exemplos verificam token e revisão antes de aplicar dados. Reconexões não carregam cenário automaticamente sobre rascunho vazio já editado. Exemplo tardio não altera resultado, histórico ou reprodução. Reconexão atualiza o shell sem destruir o formulário em edição. |
| `frontend/assets/js/pages/scenarios.js` | Alterar a estratégia também registra edição manual, protegendo o rascunho de inicializações automáticas posteriores. |
| `frontend/assets/js/main.js` | Reaplica o bloqueio de controles após criar a nova página. Navegação durante uma requisição não deve criar campos de edição habilitados por causa da ordem de renderização. Verificação gráfica desse comportamento permanece pendente. |
| `frontend/assets/js/fundamentals-data.js` | Conteúdo, fluxo e tabela atualizados a partir do Python refinado. |
| `frontend/assets/js/pages/fundamentals.js` | Esquema das cinco estruturas por risco, legenda de comparação de raízes e explicação de limites do aging, usando as classes e identidade visual existentes. |
| `frontend/assets/js/router.js` | Corrige comentário para sete telas. |
| `backend/app/api/routes.py` | Descrição explícita “Entrada inválida.” no OpenAPI 422. Evita diferenças textuais do HTTPStatus entre versões do Python; não altera status, corpo do erro, algoritmos ou contrato JSON. |
| `backend/docs/openapi.json`, `backend/docs/examples`, `backend/docs/scenario-results.json` | Regerados pelo script existente. Os exemplos têm o mesmo conteúdo JSON dos originais do backend refinado; diferenças de bytes incluem normalização de finais de linha. |
| `frontend/assets/examples/*.json` | Sincronizados com os exemplos gerados pelo backend entregue. |
| `README.md`, `.gitignore`, `tests/*`, `backend/README.md`, `backend/docs/API_CONTRACT.md`, documentação do frontend | Instruções integradas, testes adicionais, evidências e remoção de afirmações técnicas desatualizadas da auditoria anterior do frontend. |

A primeira verificação das portas identificava sockets Linux em TIME_WAIT como uma aplicação ainda ocupando a porta. A sondagem passou a usar SO_REUSEADDR no Linux; no Windows usa exclusividade quando disponível. Os testes confirmaram encerramento e liberação das duas portas, além do diagnóstico de cada porta ocupada separadamente.

## Fundamentos confirmados no Python

1. **FIFO:** deque de IDs e dicionário de espera; append/popleft em O(1) médio, respeitando a ordem de chegada e ID dada pela agenda.
2. **Prioridade:** `_by_risk` contém cinco min-heaps, cada qual com pares `(arrival_minute, patient_id)`. `add` usa `heappush`; `pop` compara até cinco raízes com `priority_key` no relógio atual e usa `heappop` no heap vencedor. Não há heapify de todos os pacientes a cada seleção.
3. **Custos:** inserção O(log(Qᵣ + 2)); seleção O(5 + log(Qᵣ + 1)). Com cinco riscos fixos, usa-se a forma usual O(log n). Inserções e seleções acumuladas são O(P log(P + 1)), substituindo o antigo custo quadrático de reconstruções sucessivas.
4. **Aging:** score = base + alpha × espera. Pacientes já aguardando recebem o mesmo acréscimo por unidade de tempo e mantêm sua diferença de pontuação na fórmula. A espera acumulada pode favorecer antigos contra novas chegadas. Não se promete eliminação de starvation nem prazo máximo; alpha pode ser zero e os recursos podem permanecer bloqueados.
5. **Médicos:** lista de recursos, dicionário ID → índice, máscara `available_mask`, seleção do bit de menor índice e `bit_count`. O(1) no limite suportado de até 100 médicos, sem afirmar O(1) para inteiros arbitrariamente grandes.
6. **Agenda:** valida entradas e duplicidades, constrói o heap uma vez com heapify O(E), avança entre instantes com eventos. Cada lote aplica términos, bloqueios, liberações e chegadas antes do despacho. Até P términos são gerados; inserir/retirar custa O(log(E + P + 1)). Não há preempção de consulta.
7. **Indicadores:** uma passagem com acumuladores por risco O(P + R), além do ranking O(P log P). A espera de atendidos termina no início da consulta; para pendentes usa o relógio final. Médias e percentuais usam todos os recebidos do grupo; exceder é ultrapassar estritamente o limite.
8. **HTTP:** `NegotiatedGZipMiddleware`, mínimo de 1024 bytes, nível 3, respeitando a negociação de gzip. O gzip foi verificado em respostas HTTP reais de comparação e cargas de 5.000 pacientes.
9. **Ordenação final:** a consulta da fila final de prioridade usa sorted O(Q log Q); isso não ocorre em cada seleção. A lista de pacientes preserva a ordem de cadastro já produzida pela agenda.

## Testes executados

| Grupo | Aprovados | Reprovados na validação final | Forma de execução |
| --- | ---: | ---: | --- |
| Suíte original do backend | 159 | 0 | pytest, API TestClient e referência independente incluída no pacote |
| Integração e inicialização | 20 | 0 | `tests/validar_integracao.py`, servidores e HTTP reais |
| Regressões dos módulos frontend | 30 | 0 | `tests/frontend_regression.mjs`, módulos ES reais, API real onde indicado e respostas controladas nos casos de falha |
| **Total de casos/verificações distintos** | **209** | **0** | Repetições posteriores não são somadas como testes novos |
| Interface gráfica e responsividade | **Não executado** | — | Bloqueado pelo ambiente; não incluído no total |

Na primeira execução do pacote original neste Python houve **158 aprovados e 1 reprovado**: a igualdade do OpenAPI exportado divergia somente no texto automático de resposta 422 (“Unprocessable Content” / “Unprocessable Entity”). A descrição explícita e a regeneração do OpenAPI corrigiram a portabilidade. Não se alterou nem suprimiu o teste. A suíte completa foi repetida após a correção.

A suíte original cobre FIFO, cinco heaps, prioridade/aging e desempates, busca por ID, entradas inválidas, processamento cronológico e simultâneo, bloqueio/liberação de médicos, indicadores, cenários, comparação, API, CORS e gzip. Inclui comparação com uma referência independente para agendas aleatórias.

Os 20 testes adicionais verificam: integridade dos arquivos, inicializador partindo de outro diretório, portas 8000 e 5173 ocupadas, HTTP de saúde/configuração/cenários, CORS, seis simulações (três cenários × duas estratégias), três comparações consistentes e compactadas, entradas inválidas, cenário personalizado com três médicos/alpha 2,5/pacientes simultâneos/bloqueio/liberação, duas cargas de 5.000 pacientes e Ctrl+C liberando as portas.

Os 30 testes JavaScript incluem:

- Endpoints e execução dos três cenários pelos módulos do frontend, comparando o resultado guardado pelo estado com a resposta real da API.
- Templates das sete páginas com resultados reais, **sem DOM ou navegador**. Valida execução das funções, geração de HTML e conteúdo essencial dos fundamentos, não aparência ou cliques.
- Reconstrução de todos os passos de uma simulação de crise contra fila do histórico e contagens da timeline; controle por timer de reproduzir, pausar, reiniciar, velocidade e limites de passos.
- Conteúdo JSON e CSV produzido em Blob, com proteção contra fórmulas e escape; a operação de download é substituída por um coletor em memória nesse teste.
- Timeout nos cabeçalhos e no corpo, timers limpos em sucesso/erro, JSON inválido e preservação de erro HTTP estruturado.
- Edições durante reconexão, fallback offline e carregamento de exemplo; resposta antiga de cenário; edição revertida; descarte de histórico/resultados locais tardios; identificação explícita de exemplo e ausência de substituição silenciosa de falhas da API.

Verificações estáticas executadas: sintaxe dos 17 módulos JavaScript, resolução de referências/imports, JSONs, IDs e referências do HTML principal, balanceamento de delimitadores CSS. O balanceamento não é uma validação normativa completa de CSS.

## Resultados dos cenários por HTTP real

Dois médicos, alpha 1, prioridades e limites padrão. Todos terminam com todos atendidos, fila vazia e médicos disponíveis.

| Cenário | Estratégia | Recebidos / atendidos | Espera média (min) | Maior espera | Média vermelhos | Acima do limite | Término |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| Normal | FIFO | 6 / 6 | 0,00 | 0 | 0,00 | 0 | 08:54 |
| Normal | PRIORIDADE | 6 / 6 | 0,00 | 0 | 0,00 | 0 | 08:54 |
| Sobrecarga | FIFO | 12 / 12 | 56,67 | 110 | 78,50 | 4 | 10:25 |
| Sobrecarga | PRIORIDADE | 12 / 12 | 58,33 | 113 | 21,00 | 4 | 10:15 |
| Crise | FIFO | 20 / 20 | 89,25 | 175 | 170,00 | 8 | 11:25 |
| Crise | PRIORIDADE | 20 / 20 | 110,75 | 190 | 15,00 | 13 | 11:25 |

As comparações retornaram exatamente os mesmos resultados das execuções individuais. Reduzir a espera dos críticos não significa melhorar todos os indicadores.

## Desempenho

Carga sintética exclusivamente de teste: 5.000 pacientes simultâneos, riscos distribuídos entre cinco classes, durações de 1 a 20 minutos, dez médicos, alpha 1. Não foi adicionada ao catálogo da aplicação nem apresentada como dado real.

| Estratégia | Pacientes atendidos | Histórico | Tempo HTTP observado em uma execução |
| --- | ---: | ---: | ---: |
| FIFO | 5.000 | 15.000 eventos | 0,263 s |
| PRIORIDADE | 5.000 | 15.000 eventos | 0,252 s |

Tempo inclui serialização, compactação, transferência e leitura da resposta. Medição pontual deste ambiente, sem promessa de igual desempenho em outro computador ou prova empírica isolada de complexidade assintótica. Os testes de carga foram repetidos sem falhas de integridade.

## Navegador: tentativas e limitações

- Playwright estava disponível e foi executado para iniciar o Chromium instalado. O processo falhou antes de abrir a aplicação: criação do socket local do singleton recusada, `Operation not permitted`.
- A tentativa de executar o navegador fora do isolamento foi recusada automaticamente pela política de permissões do ambiente.
- A obtenção de uma distribuição alternativa de navegador foi bloqueada pela rede.
- Os navegadores conectado e de nuvem foram direcionados ao endereço local, mas responderam `ERR_CONNECTION_REFUSED`, pois não alcançam a rede isolada onde os servidores de teste executam. Isso não significa que os servidores falharam: ambos responderam normalmente aos clientes de teste dentro da execução autorizada.
- Não foram executados os cliques, preenchimentos e operações gráficas pedidos; não foi inspecionado o Console de uma aplicação carregada, não foi feita captura da aparência, nem testado responsividade/layout ou downloads reais no navegador. O checklist desses itens fica em `tests/CHECKLIST_NAVEGADOR.md`.
- Windows PowerShell e abertura efetiva do navegador padrão também não foram testados neste Linux. O script usa caminhos e sinais apropriados a cada plataforma, mas isso não constitui validação Windows.

## Empacotamento e cópia extraída

O ZIP possui uma única pasta principal `PA-Sob-Pressao`. Código-fonte, testes, cenários e documentação são incluídos. Ambientes virtuais, caches, dependências instaladas, ZIPs anteriores, backups e logs temporários são excluídos.

Verificação executada em uma pasta temporária cujo caminho contém espaços e acento, usando somente a cópia extraída do ZIP: **159 testes do backend, 20 verificações de integração e 30 testes de módulos frontend aprovados novamente**. O inicializador subiu os dois servidores reais dessa cópia, processou os três cenários, comparações, cargas de 5.000 pacientes e encerrou ambos com Ctrl+C. A verificação gráfica segue bloqueada. Após atualizar este registro, o ZIP final foi reconstruído e uma nova cópia extraída passou pela mesma verificação.

O relatório não classifica o projeto como integralmente validado para apresentação, pois a conferência gráfica acima permanece pendente.
