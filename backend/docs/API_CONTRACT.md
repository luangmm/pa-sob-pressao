# Contrato da API 1.0.0

Base local: `http://127.0.0.1:8000`. JSON UTF-8. Requisições POST usam `Content-Type: application/json`. Não há autenticação. Cada POST executa uma simulação nova e retorna o resultado completo; não cria sessão nem exige polling.

Respostas a partir de 1.024 bytes podem usar `Content-Encoding: gzip` conforme `Accept-Encoding`. O corpo decodificado mantém o mesmo JSON. `fetch` no navegador decodifica a resposta automaticamente.

Os tipos completos e campos obrigatórios estão em `openapi.json`. As respostas reais e completas estão em `examples/`; foram geradas pelo motor, sem valores fictícios de resposta.

## Endpoints

| Método | Caminho | Entrada | Resposta 200 |
| --- | --- | --- | --- |
| GET | `/health` | Nenhuma | `{ "status": "ok", "version": "1.0.0" }` |
| GET | `/api/v1/config` | Nenhuma | ConfigResponse |
| GET | `/api/v1/scenarios` | Nenhuma | Array de ScenarioSummary |
| GET | `/api/v1/scenarios/{nome}` | `normal`, `sobrecarga` ou `crise` | ScenarioResponse |
| POST | `/api/v1/simulations` | SimulationRequest | SimulationResponse |
| POST | `/api/v1/simulations/compare` | CompareRequest | CompareResponse |

Swagger em `/docs`, schema em `/openapi.json`. Não há endpoints persistentes para cadastrar pacientes: cada evento de chegada cadastra o paciente dentro daquela execução, e a busca por ID está disponível no motor. O frontend pode indexar `patients` pelo campo `id`.

## Tempo, enums e regras de ordenação

- `timestamp`: string `HH:MM`, de duas a seis casas nas horas e exatamente duas nos minutos. Ex.: `08:01`, `24:05`, `120:30`. Minutos de 00 a 59. Sem datas, segundos, fuso ou interpretação de hora atual. `24:05` significa 1.445 minutos desde a origem.
- `minute`, `arrival_minute`, `start_minute`, `end_minute`: inteiros absolutos desde `00:00`. Use esses números para gráficos e ordenação. Ordenar strings de horário falha quando as horas têm larguras diferentes.
- `duration` de entrada, `duration_minutes`, `wait_minutes`: minutos inteiros; duração estritamente positiva.
- Os campos inteiros de tempo são exatos no JSON. Clientes JavaScript que precisarem representar tempos acima de `Number.MAX_SAFE_INTEGER` devem usar um decodificador de inteiros de precisão arbitrária.
- Riscos: `VERMELHO`, `LARANJA`, `AMARELO`, `VERDE`, `AZUL`.
- Estratégias: `FIFO`, `PRIORIDADE`.
- Status de pacientes: `AGUARDANDO`, `EM_ATENDIMENTO`, `ATENDIDO`.
- Status de recursos: `DISPONÍVEL`, `OCUPADO`, `INDISPONÍVEL`, com os acentos indicados.
- IDs de médicos: `MEDICO_01` até `MEDICO_NN`, com no mínimo duas casas. Para 100 médicos, o último é `MEDICO_100`.
- No mesmo minuto: primeiro términos de atendimento, depois indisponibilidades, disponibilidades e chegadas. Só após o lote completo são iniciados novos atendimentos. Assim, todos os pacientes simultâneos participam da mesma seleção.
- Empates entre chegadas: ID em ordem lexicográfica Python, sensível a maiúsculas. Empates de prioridade: chegada mais antiga e depois ID. Médicos são usados em ordem numérica de criação.
- Disponibilidade e indisponibilidade no mesmo minuto: a disponibilidade prevalece. Repetir uma mudança de disponibilidade é permitido e idempotente.

## Requisições

SimulationRequest:

```json
{
  "strategy": "PRIORIDADE",
  "config": {"number_of_doctors": 1, "alpha": 1.0},
  "events": [
    {"timestamp": "08:00", "type": "CHEGADA_PACIENTE", "patient_id": "P001", "risk": "VERDE", "duration": 10}
  ]
}
```

| Campo | Tipo | Obrigatoriedade e significado |
| --- | --- | --- |
| `strategy` | enum | Opcional em simulação; padrão `PRIORIDADE` |
| `config` | ConfigSchema | Opcional; padrões abaixo |
| `events` | EventSchema[] | Opcional, padrão `[]`; máximo 10.000 eventos |

CompareRequest possui somente `config` e `events`. Não envie `strategy`, `name` ou `description`. Campos desconhecidos são rejeitados em todos os objetos de requisição. Array vazio é uma simulação válida.

ConfigSchema:

| Campo | Tipo | Padrão e regra |
| --- | --- | --- |
| `number_of_doctors` | integer | 2; de 1 a 100; booleanos rejeitados |
| `alpha` | number | 1.0; finito e não negativo, pontos de prioridade por minuto |
| `base_priorities` | objeto risco → number | VERMELHO 100, LARANJA 80, AMARELO 60, VERDE 40, AZUL 20 |
| `wait_limits` | objeto risco → number | VERMELHO 0, LARANJA 10, AMARELO 60, VERDE 120, AZUL 240 minutos |

Os dois mapas, quando fornecidos, devem conter exatamente os cinco riscos. Valores finitos e não negativos. As prioridades-base devem ser não crescentes de vermelho a azul. Para alterar um único limite, envie o mapa completo. O objeto `config` pode omitir outros campos, que recebem os padrões.

EventSchema, campos comuns:

| Campo | Tipo | Regra |
| --- | --- | --- |
| `timestamp` | string | Obrigatório; formato acima |
| `type` | enum | Obrigatório; um dos três eventos externos abaixo |
| `patient_id` | string ou null | Exigido para chegada, 1 a 100 caracteres, sem espaços nas extremidades; único na execução |
| `risk` | enum ou null | Exigido para chegada |
| `duration` | integer ou null | Exigido para chegada, > 0, sem frações ou booleanos |
| `resource_id` | string ou null | Exigido para mudança de recurso; deve existir na configuração |

Tipos externos aceitos:

```json
[
  {"timestamp": "08:00", "type": "CHEGADA_PACIENTE", "patient_id": "P001", "risk": "VERDE", "duration": 15},
  {"timestamp": "08:10", "type": "RECURSO_INDISPONIVEL", "resource_id": "MEDICO_01"},
  {"timestamp": "08:50", "type": "RECURSO_DISPONIVEL", "resource_id": "MEDICO_01"}
]
```

Campos não aplicáveis devem ser omitidos ou null. Chegadas não aceitam `resource_id`; mudanças de recurso não aceitam `patient_id`, `risk` nem `duration`. `INICIO_ATENDIMENTO` e `FIM_ATENDIMENTO` são gerados automaticamente e rejeitados na entrada. O motor ordena os eventos; a entrada não precisa estar ordenada.

## Simulação e prioridade

`score = base_priorities[risk] + alpha * wait_minutes`. Maior score é atendido primeiro. O motor avalia o score no relógio atual para o primeiro paciente de cada risco, considerando chegada e ID. Nos empates de score, a chegada mais antiga tem preferência, seguida do menor ID lexicográfico. FIFO usa chegada e ID. Um atendimento em andamento segue até o fim.

O alpha global aumenta todos os scores na mesma taxa. Em aritmética exata, a diferença de score de dois pacientes que já esperam permanece constante. O aging pode dar preferência a pacientes antigos diante de novas chegadas. A duração da espera também depende da carga de atendimento e da disponibilidade dos médicos. Estes parâmetros descrevem uma política acadêmica, sem validade clínica.

Um médico marcado indisponível enquanto está ocupado conclui sua consulta. Continua `OCUPADO` até o término, mas `accepts_patients` passa a false. Depois fica `INDISPONÍVEL` até um evento de liberação. Não há alocação dupla.

O motor esgota a agenda, incluindo todos os términos automáticos. Sem liberação futura dos médicos, pode haver pacientes pendentes: retorna `completed: false` e a fila final. Não há horizonte fixo nem simulação em tempo real.

## SimulationResponse

| Campo | Tipo | Significado |
| --- | --- | --- |
| `strategy` | enum | Estratégia executada |
| `config` | ConfigSchema | Configuração efetiva, com todos os padrões preenchidos |
| `final_timestamp` | string | Relógio ao esgotar a agenda; `00:00` se vazia |
| `final_minute` | integer | Mesmo relógio em minutos |
| `completed` | boolean | Todos os pacientes foram atendidos; true também sem pacientes |
| `patients` | PatientResponse[] | Todos os recebidos, ordenados por chegada e ID |
| `resources` | ResourceResponse[] | Estado final, em ordem de criação |
| `waiting_queue` | string[] | IDs pendentes na ordem em que seriam selecionados no relógio final |
| `event_history` | HistoryItem[] | Eventos processados e gerados, em ordem de execução |
| `metrics` | Metrics | Indicadores finais |
| `timeline` | TimelineItem[] | Um retrato após o despacho em cada minuto que teve evento |

Exemplo completo curto: `examples/minimal_response.json`. Exemplos maiores: `normal_response.json`, `sobrecarga_response.json`, `crise_response.json`.

PatientResponse:

| Campo | Tipo | Significado |
| --- | --- | --- |
| `id` | string | ID original |
| `arrival_timestamp` | string | Horário de chegada |
| `arrival_minute` | integer | Chegada em minutos absolutos |
| `risk` | enum | Risco original |
| `status` | enum | Estado final |
| `wait_minutes` | integer | Início menos chegada; se pendente, relógio final menos chegada |
| `duration_minutes` | integer | Duração prevista original |
| `start_timestamp` | string ou null | Início; null se não começou |
| `start_minute` | integer ou null | Mesmo início em minutos |
| `end_timestamp` | string ou null | Término; null se não terminou |
| `end_minute` | integer ou null | Mesmo término em minutos |
| `resource_id` | string ou null | Médico alocado; null se pendente |

ResourceResponse:

| Campo | Tipo | Significado |
| --- | --- | --- |
| `id` | string | Identificador do médico |
| `status` | enum | Estado final do recurso |
| `accepts_patients` | boolean | Disponibilidade administrativa para novas alocações |
| `patient_id` | string ou null | Paciente em curso; null se nenhum |

Ao final de uma execução sem horizonte, todos os términos foram processados. Por isso `EM_ATENDIMENTO`, `OCUPADO` e `total_in_service > 0` aparecem durante a evolução, mas normalmente não aparecem no estado final.

HistoryItem:

| Campo | Tipo | Significado |
| --- | --- | --- |
| `sequence` | integer | Sequência a partir de 1; use para ordenar eventos simultâneos |
| `timestamp` | string | Horário do evento |
| `minute` | integer | Minutos absolutos |
| `type` | enum | Um dos cinco tipos de evento, incluindo início e fim |
| `patient_id` | string ou null | Presente em chegada, início e fim |
| `resource_id` | string ou null | Presente em mudança de recurso, início e fim |
| `queue_size` | integer | Fila imediatamente após esse evento, antes de eventos seguintes do lote |

TimelineItem:

| Campo | Tipo | Significado |
| --- | --- | --- |
| `timestamp`, `minute` | string, integer | Relógio do retrato |
| `queue_size` | integer | Fila após todos os eventos e novas alocações daquele minuto |
| `received` | integer | Recebidos acumulados |
| `treated` | integer | Concluídos acumulados |
| `busy_resources` | integer | Médicos ocupados, mesmo se bloqueados para novas consultas |
| `available_resources` | integer | Livres e aceitando pacientes |
| `unavailable_resources` | integer | Livres e bloqueados |

`busy_resources + available_resources + unavailable_resources` é o número de médicos. Gráfico da fila deve usar linha em degraus. Uma entrada vazia retorna `timeline: []`.

## Metrics

| Campo | Tipo | Significado |
| --- | --- | --- |
| `total_received` | integer | Pacientes com chegada processada |
| `total_treated` | integer | Consultas concluídas |
| `total_waiting` | integer | Ainda aguardando |
| `total_in_service` | integer | Ainda em consulta, zero ao esgotar todos os términos |
| `average_wait_minutes` | number | Média da espera de todos os recebidos, incluindo pendentes no relógio final |
| `max_wait_minutes` | integer | Maior dessas esperas |
| `exceeded_wait_count` | integer | Recebidos cuja espera é estritamente maior que o limite de seu risco |
| `exceeded_wait_percentage` | number | 100 × excedentes / recebidos, de 0 a 100 |
| `by_risk` | objeto risco → RiskMetrics | Todos os cinco riscos, mesmo sem pacientes |
| `wait_ranking` | WaitRankingItem[] | Todos os recebidos, da maior para a menor espera; empate por chegada e ID |

RiskMetrics:

| Campo | Tipo | Significado |
| --- | --- | --- |
| `received` | integer | Recebidos daquele risco |
| `treated` | integer | Concluídos daquele risco |
| `average_wait_minutes` | number | Média da espera daquele risco |
| `max_wait_minutes` | integer | Maior espera daquele risco |
| `wait_limit_minutes` | number | Limite configurado |
| `exceeded_wait_count` | integer | Excedentes daquele risco |
| `exceeded_wait_percentage` | number | 100 × excedentes / recebidos daquele risco |

WaitRankingItem tem `patient_id: string` e `wait_minutes: integer`. Médias, máximos e percentuais são zero quando não há elementos. Valores não são arredondados no backend; arredonde somente na apresentação. Igualdade com o limite não conta como excesso.

## CompareResponse

```json
{
  "results": {"FIFO": "SimulationResponse completa", "PRIORIDADE": "SimulationResponse completa"},
  "comparison": {
    "delta_definition": "PRIORIDADE - FIFO",
    "metrics_delta": {
      "average_wait_minutes": 0.0,
      "max_wait_minutes": 0,
      "exceeded_wait_count": 0,
      "exceeded_wait_percentage": 0.0,
      "total_treated": 0,
      "total_waiting": 0
    },
    "average_wait_delta_by_risk": {"VERMELHO": 0.0, "LARANJA": 0.0, "AMARELO": 0.0, "VERDE": 0.0, "AZUL": 0.0}
  }
}
```

O bloco acima ilustra os tipos e a estrutura; as duas strings são substituídas pelos objetos completos em execução. Exemplo real completo em `examples/crise_compare.json`.

`metrics_delta` possui exatamente os seis campos indicados, com inteiros para contagens e máximo; números para médias e percentuais. `average_wait_delta_by_risk` contém os cinco riscos. Para espera/excessos, delta negativo significa redução na prioridade; para `total_treated`, positivo significa mais atendimentos. As execuções usam as mesmas entradas e configurações em estados independentes.

## Consulta de configurações e cenários

ConfigResponse:

| Campo | Tipo | Significado |
| --- | --- | --- |
| `api_version` | string | Versão do contrato |
| `defaults` | ConfigSchema | Todos os padrões |
| `risks` | string[] | Os cinco riscos em ordem de gravidade |
| `strategies` | string[] | FIFO e PRIORIDADE |
| `input_event_types` | string[] | Os três eventos externos |
| `resource_ids` | string[] | IDs para o número padrão de médicos; gere outros IDs se alterar a configuração |
| `time_unit` | string | Sempre `minutes` |
| `timestamp_format` | string | Descrição legível do formato |
| `academic_notice` | string | Aviso de finalidade acadêmica |

ScenarioSummary possui `name: string`, `description: string`, `number_of_doctors: integer`, `patient_count: integer`. ScenarioResponse possui `name`, `description`, `strategy`, `config`, `events`. Remova `name` e `description` antes de enviar para a simulação. Para comparação, remova também `strategy`.

## Erros

```json
{
  "error": {
    "code": "SIMULATION_ERROR",
    "message": "Paciente duplicado: P001.",
    "issues": []
  }
}
```

| HTTP | `error.code` | Causa |
| --- | --- | --- |
| 422 | `VALIDATION_ERROR` | JSON malformado, campo inválido/desconhecido, evento interno, duração inválida ou limite de entrada |
| 422 | `SIMULATION_ERROR` | ID duplicado, médico inexistente ou espera média fora do intervalo numérico dos indicadores |
| 400 | `HTTP_ERROR` | Corpo que o servidor HTTP não consegue decodificar, como bytes inválidos para JSON |
| 404 | `NOT_FOUND` | Cenário ou rota inexistente |
| 405 | `HTTP_ERROR` | Método não permitido |

`error.message` é string legível. `error.issues` é um array com objetos `{ "location": ["body", "events", 0, "duration"], "message": "...", "type": "..." }`; `location` contém strings e/ou inteiros. Erros de domínio não têm issues. Mensagens podem melhorar entre versões; use `code` para identificar a categoria. Falhas internas imprevistas não fazem parte dos erros de validação e resultam em HTTP 500.

## Frontend e compatibilidade

Consulte `PARA_FRONTEND.md` para um exemplo de fetch. A interface deve selecionar cenário, editar eventos/configurações, executar, comparar e apresentar os resultados da API. Nenhum cálculo de regra de fila deve ser reimplementado no frontend.

Preservar durante melhorias: caminhos `/api/v1`, enums, unidades, nomes/tipos/nullabilidade, critérios de desempate, denominadores das métricas, formato dos erros e definição dos deltas. Alterar prioridades ou adicionar parâmetros opcionais exige testes e atualização de documentação. Mudanças incompatíveis exigem `/api/v2`; não renomear silenciosamente campos usados pela interface. Reexportar OpenAPI/exemplos após mudanças com `python scripts/export_examples.py`.

## Integração local

A pasta principal inclui o frontend e o inicializador. `python iniciar.py` inicia a API em 127.0.0.1:8000 e a interface em 127.0.0.1:5173. O contrato JSON e os algoritmos foram preservados; a descrição OpenAPI de erros 422 foi fixada como “Entrada inválida.” para evitar diferenças de texto do HTTPStatus entre versões de Python.
