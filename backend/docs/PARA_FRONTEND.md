# Material para a IA do frontend

Desenvolva uma interface para o projeto acadêmico PA Sob Pressão usando exclusivamente a API deste backend. Leia primeiro `API_CONTRACT.md`, `openapi.json` e os JSONs em `examples/`. A API já está pronta; preserve seu contrato.

Base configurável por variável do frontend, padrão `http://127.0.0.1:8000`. Para desenvolvimento, use uma das origens CORS permitidas ou configure `CORS_ORIGINS` no backend.

Fluxo sugerido: buscar configurações e cenários, selecionar um cenário, editar pacientes/eventos e número de médicos/alpha, executar uma estratégia ou comparar ambas. Mostrar indicadores gerais e por risco, fila final, recursos, ranking de espera, histórico e evolução temporal. Tratar estado carregando, resposta vazia, resultado incompleto e erros 422/404.

Exemplo JavaScript sem dependências:

```javascript
const API = 'http://127.0.0.1:8000';

async function request(path, body) {
  const response = await fetch(API + path, body === undefined ? {} : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error?.message ?? `HTTP ${response.status}`);
  return data;
}

const scenario = await request('/api/v1/scenarios/crise');
const input = { config: scenario.config, events: scenario.events };
const result = await request('/api/v1/simulations', {
  ...input, strategy: 'PRIORIDADE',
});
const comparison = await request('/api/v1/simulations/compare', input);
const patientsById = new Map(result.patients.map(patient => [patient.id, patient]));
```

Use os campos numéricos `minute` nos eixos e `timestamp` nos rótulos. A timeline representa retratos após cada lote de eventos, com fila em degraus. Use `sequence` para empates no histórico. Os números retornados não são arredondados; apresente médias com uma ou duas casas.

Não envie `name`/`description` ao executar e não envie `strategy` ao comparar. Não invente IDs de recurso: são `MEDICO_01`, `MEDICO_02`, etc. Não presuma que todo paciente foi atendido: horários e recurso podem ser null e `completed` pode ser false.

Use dados reais das respostas para gráficos e tabelas. A interface pode animar o histórico localmente, mas o backend executa a simulação completa em uma única requisição. Não há WebSocket, polling, autenticação ou sessão persistente. Exibir que se trata de simulação acadêmica.
