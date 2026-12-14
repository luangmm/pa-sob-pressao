/**
 * Base centralizada de Fundamentos Técnicos (Estrutura de Dados).
 * Todas as complexidades e fórmulas refletem exatamente a implementação atual do backend Python
 * (app/core/models.py, priority.py, queue_manager.py, simulation.py e metrics.py).
 */

export const FUNDAMENTALS_SECTIONS = {
  fifo: {
    title: 'Fila FIFO (First-In, First-Out)',
    whatIs:
      'Estrutura linear em que o primeiro elemento a entrar é o primeiro a sair, funcionando como uma fila tradicional de atendimento por ordem de chegada.',
    howItWorks:
      'No backend (QueueManager), as chegadas são inseridas no final de um deque (collections.deque) e o próximo paciente é sempre retirado da extremidade inicial com popleft().',
    whereUsed:
      'Utilizada quando a estratégia selecionada é FIFO, servindo como linha de base para comparar com a fila de prioridade.',
    advantages: [
      'Simplicidade de implementação e previsibilidade absoluta por ordem de chegada.',
      'Remoção e inserção em tempo constante O(1) médio, sem necessidade de reordenar elementos.',
    ],
    limitations: [
      'Ignora a gravidade clínica: em empates de chegada (como às 08:00 no cenário Crise), pacientes graves com IDs posteriores aguardam atrás de casos pouco urgentes.',
    ],
    complexities: 'Inserção: O(1) • Seleção/Remoção: O(1)',
    exampleQueue: [
      { id: 'C001', risk: 'VERDE', arrival: '08:00' },
      { id: 'C002', risk: 'VERDE', arrival: '08:00' },
      { id: 'C019', risk: 'VERMELHO', arrival: '08:00' },
    ],
  },

  heap: {
    title: 'Heap e Fila de Prioridade',
    whatIs:
      'Árvore binária quase completa armazenada em vetor que mantém o elemento de maior prioridade (ou menor chave) acessível na raiz.',
    howItWorks:
      'São cinco min-heaps heapq independentes, um por risco. Cada heap armazena (arrival_minute, patient_id). Dentro do mesmo risco, a chegada mais antiga tem score maior ou igual, pois alpha é não negativo. A raiz representa o melhor candidato daquele risco.',
    backendDetail:
      'QueueManager.add usa heappush no heap do risco. QueueManager.pop compara até cinco raízes com priority_key = (-score, arrival_minute, patient_id), calculada no instante atual. Remove o vencedor com heappop apenas de seu heap e do dicionário de espera. Não reconstrói todos os heaps a cada seleção.',
    severityEffect:
      'Com os valores padrão, vermelhos partem de 100 pontos e verdes de 40. Em chegadas simultâneas o vermelho prevalece; uma chegada posterior disputa com o score acumulado dos antigos. Atendimento em curso não é interrompido.',
    complexities:
      'Inserção: O(log(Qᵣ + 2)). Seleção: O(5 + log(Qᵣ + 1)), ou O(log n) para cinco riscos fixos. Inserções e seleções acumuladas: O(P log(P + 1)), em lugar de O(P²).',
  },

  dictionary: {
    title: 'Dicionário e Hashing',
    whatIs:
      'Estrutura associativa baseada em tabela hash que mapeia diretamente uma chave única (como o ID do paciente) ao seu registro em memória.',
    howItWorks:
      'Em models.py, a classe PatientRegistry armazena os pacientes em self.by_id (dict[str, Patient]). Os médicos ficam em uma lista, e doctor_indices mapeia MEDICO_01..MEDICO_NN para o índice. A disponibilidade usa uma máscara: cada bit ativo representa um médico livre e aceitando consultas.',
    comparisonWithLinear:
      'Em uma lista simples (busca linear), localizar um paciente específico exige percorrer até P elementos no pior caso: O(P). Com tabela hash, o cálculo da posição é direto pela chave.',
    complexities:
      'Cadastro (add), verificação de duplicidade e busca por ID (get): O(1) médio (podendo degradar para O(P) apenas em casos patológicos de colisão de hash).',
  },

  aging: {
    title: 'Prioridade Dinâmica e Aging',
    whatIs:
      'Política em que a prioridade de um paciente não é fixa: ela é calculada dinamicamente considerando a gravidade inicial e o tempo de espera acumulado.',
    formula: 'score = base_priorities[risco] + alpha × wait_minutes',
    starvation:
      'Starvation (inanição) ocorre quando itens de baixa prioridade ficam indefinidamente retidos porque itens mais prioritários continuam chegando. A técnica de aging busca reduzir o risco de starvation ao incrementar a pontuação conforme o tempo de espera, embora sua eficácia dependa da fórmula, dos parâmetros e da carga de chegadas — não garantindo, por si só, eliminação absoluta do fenômeno.',
    alphaMeaning:
      'O parâmetro alpha define quantos pontos de prioridade cada minuto de espera acrescenta ao score (padrão: 1.0 ponto/minuto).',
    limitations:
      'Na implementação atual do backend, o parâmetro alpha é global (mesmo valor para todos os pacientes na fila). Assim, a diferença de score entre dois pacientes que já estão aguardando permanece constante com o passar do tempo; o aging atua apenas na disputa entre pacientes antigos e novas chegadas posteriores, e não altera a ordem relativa entre quem já está na fila nem garante prazo máximo sob sobrecarga extrema.',
  },
};

export const EVENT_FLOW_STEPS = [
  { step: '1', title: 'Preparar a agenda', detail: 'Valida entradas e duplicidades, indexa médicos e aplica heapify uma vez aos E eventos externos: O(E).' },
  { step: '2', title: 'Consumir o lote', detail: 'Avança ao próximo minuto. Aplica términos, indisponibilidades, liberações e chegadas, nesta ordem; empates usam ID e serial. Todas as mudanças do minuto precedem o despacho.' },
  { step: '3', title: 'Registrar a chegada', detail: 'PatientRegistry cadastra o paciente por ID. A fila recebe seu ID no deque FIFO ou o par (chegada, ID) no heap do risco; _waiting permite acesso por chave.' },
  { step: '4', title: 'Alocar médico e paciente', detail: 'available_mask & -available_mask seleciona o médico livre de menor índice. FIFO retira a frente; PRIORIDADE compara até cinco raízes e remove a vencedora.' },
  { step: '5', title: 'Agendar o término', detail: 'Registra INICIO_ATENDIMENTO e usa heappush para o término em now + duration. Não há preempção. Ao terminar, o bit só volta se o médico aceita pacientes.' },
  { step: '6', title: 'Consolidar e responder', detail: 'Timeline guarda contagens por lote com bit_count e contador de ocupados. Indicadores agregam todos os recebidos por risco; o ranking é ordenado. HTTP negocia gzip para corpos a partir de 1024 bytes quando aceito.' },
];

export const COMPLEXITY_TABLE_ROWS = [
  { operation: 'Cadastro e busca de paciente por ID', structure: 'Dicionário PatientRegistry.by_id', cost: 'O(1) médio', notes: 'Pior caso patológico de hashing: O(P). Busca da interface é um filtro local sobre a resposta, sem endpoint persistente de pacientes.' },
  { operation: 'Inserir / selecionar em FIFO', structure: 'deque + dicionário', cost: 'O(1) médio', notes: 'append / popleft; agenda garante ordem de chegada e ID.' },
  { operation: 'Inserir em PRIORIDADE', structure: 'heappush no heap do risco + dict', cost: 'O(log(Qᵣ + 2))', notes: 'Cinco heaps independentes, sem reconstrução por seleção.' },
  { operation: 'Selecionar em PRIORIDADE', structure: 'Até 5 raízes + heappop', cost: 'O(5 + log(Qᵣ + 1))', notes: 'O(log n) com R = 5 fixo; acumulado de inserções e seleções O(P log(P + 1)).' },
  { operation: 'Construir a agenda', structure: 'heapify após validação', cost: 'O(E)', notes: 'Executado uma vez; comparação prepara entradas uma vez e usa estados independentes.' },
  { operation: 'Agendar / consumir evento', structure: 'Heap da agenda', cost: 'O(log(E + P + 1))', notes: 'Até P términos automáticos, além dos E eventos externos.' },
  { operation: 'Localizar médico por ID', structure: 'Dicionário ID → índice da lista', cost: 'O(1) médio', notes: 'Não percorre todos os médicos para localizar um recurso.' },
  { operation: 'Selecionar médico / contar disponíveis', structure: 'Máscara de bits + bit_count', cost: 'O(1) com D ≤ 100', notes: 'Remove o bit de menor índice. Sem esse limite, inteiros arbitrários custam conforme seu número de palavras.' },
  { operation: 'Agregar indicadores', structure: 'Acumuladores por risco', cost: 'O(P + R)', notes: 'Uma passagem; espera até início, ou relógio final para pendentes. Médias usam recebidos; excesso é espera > limite.' },
  { operation: 'Ranking final de espera', structure: 'Ordenação de tuplas', cost: 'O(P log P)', notes: 'Espera decrescente, chegada e ID. Lista de pacientes usa ordem de inserção: O(P).' },
  { operation: 'Fila final de prioridade ordenada', structure: 'sorted sobre _waiting', cost: 'O(Q log Q)', notes: 'Consulta final; não é executada a cada seleção.' },
];
