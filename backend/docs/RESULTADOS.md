# Resultados e decisões técnicas

Resultados reproduzíveis por `python scripts/export_examples.py`. Dados completos em `scenario-results.json` e `examples/*_compare.json`. Todos os dados de pacientes são fictícios.

Configuração: dois médicos, alpha 1, prioridades-base 100/80/60/40/20 e limites de espera 0/10/60/120/240 minutos, respectivamente para vermelho/laranja/amarelo/verde/azul.

| Cenário | Estratégia | Recebidos/atendidos | Espera média (min) | Maior espera (min) | Média vermelhos (min) | Acima do limite | Término |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Normal | FIFO | 6/6 | 0,00 | 0 | 0,00 | 0 | 08:54 |
| Normal | PRIORIDADE | 6/6 | 0,00 | 0 | 0,00 | 0 | 08:54 |
| Sobrecarga | FIFO | 12/12 | 56,67 | 110 | 78,50 | 4 | 10:25 |
| Sobrecarga | PRIORIDADE | 12/12 | 58,33 | 113 | 21,00 | 4 | 10:15 |
| Crise | FIFO | 20/20 | 89,25 | 175 | 170,00 | 8 | 11:25 |
| Crise | PRIORIDADE | 20/20 | 110,75 | 190 | 15,00 | 13 | 11:25 |

Na operação normal não se forma fila após o despacho: as duas estratégias coincidem. Na sobrecarga, priorizar reduz a espera média dos vermelhos em 57,5 minutos, mas aumenta a média global em aproximadamente 1,67 minuto. Não há garantia de que uma política de prioridade reduza todos os indicadores ao mesmo tempo.

Na crise, os 20 pacientes chegam às 08:00, e o médico 02 fica indisponível até 08:40. Os IDs foram deliberadamente distribuídos com os verdes primeiro e os vermelhos por último. Isso evidencia a limitação de FIFO em um empate de chegada: os vermelhos esperam, em média, 170 minutos. Com prioridade, o primeiro começa imediatamente e o segundo às 08:30, reduzindo a média para 15 minutos. Em contrapartida, os verdes aguardam mais; a média global e a quantidade de excessos aumentam. Este é um efeito da política e dos tempos de serviço, não uma evidência de benefício global da prioridade.

Todos os cenários terminam sem pacientes pendentes e com os médicos disponíveis. O motor também foi testado com bloqueio permanente, caso em que retorna fila e métricas parciais, sem inventar uma liberação.

## Estruturas e complexidade

Considere P pacientes, E eventos externos, D médicos, Q pacientes aguardando, Qᵣ pacientes aguardando de um dado risco, R = 5 riscos e T instantes processados. Há até P términos automáticos na agenda. Os custos de dicionário são médios.

| Operação | Estrutura | Custo |
| --- | --- | --- |
| Cadastro e busca por ID | Dicionário `PatientRegistry.by_id` | O(1) médio |
| Inserir em FIFO | Dicionário + `deque.append` | O(1) médio |
| Selecionar/remover FIFO | `deque.popleft` + dicionário | O(1) médio |
| Inserir em PRIORIDADE | Dicionário + `heappush` no heap do risco | O(log(Qᵣ + 2)) |
| Selecionar/remover PRIORIDADE | Comparar até R topos + `heappop` no heap escolhido | O(R + log(Qᵣ + 1)) |
| Construir a agenda a partir dos eventos validados | `heapify` | O(E) |
| Agendar ou consumir evento | Heap da agenda | O(log(E + P + 1)) |
| Localizar médico pelo ID | Dicionário ID → índice | O(1) médio |
| Selecionar ou atualizar médico disponível | Máscara de bits para até 100 médicos | O(1) no limite suportado |
| Registrar contagens de recursos de um instante | `int.bit_count()` e contador de ocupados | O(1) no limite suportado |
| Consolidar indicadores | Uma passagem pelos pacientes com acumuladores por risco | O(P + R) |
| Emitir pacientes na ordem de chegada | Ordem de inserção no registro | O(P) |
| Ordenar o ranking de espera | Ordenação das tuplas de espera, chegada e ID | O(P log P) |
| Consultar fila final de prioridade ordenada | `sorted` | O(Q log Q) |

No backend original, esvaziar uma fila de P pacientes podia custar O(P²) só nas seleções. Com R fixo, o total de inserções e seleções em PRIORIDADE é O(P log(P + 1)). O custo da agenda completa é O((E + P) log(E + P + 1)). Com até 100 médicos, o trabalho de manter a disponibilidade e as contagens acompanha o número de eventos, despachos e retratos. A memória total é O(E + P + D + T). Cada retrato guarda contagens, e cada paciente pendente tem uma entrada no heap do seu risco.

### Como os heaps preservam o aging

Cada min-heap do `QueueManager` guarda pares `(minuto_da_chegada, id)` de um mesmo risco. Dentro desse risco, todos têm a mesma base. Uma chegada anterior tem espera maior ou igual no instante da seleção. Com `alpha >= 0`, seu score é maior ou igual. Em caso de igualdade, a própria chegada e o ID dão preferência ao topo do heap. Comparar o melhor de cada risco encontra o melhor da fila inteira.

Entre riscos, a comparação usa `priority_key` diretamente no relógio atual. Isso preserva empates produzidos pelo arredondamento de ponto flutuante que poderiam mudar com uma chave pré-calculada `base - alpha * chegada`. Quando um novo paciente entra, ele passa a disputar a seleção no lote daquele instante. A validade dos heaps depende de manter o risco e a chegada fixos durante a espera e de usar a regra atual de score.

### Fluxo do backend e indicadores

As rotas FastAPI convertem as entradas validadas pelos schemas em eventos do motor. Um heap de agenda faz o relógio avançar para o próximo minuto com eventos. Em cada lote, o motor aplica términos, indisponibilidades, liberações e chegadas, nessa ordem. O histórico registra cada evento, e a timeline registra as contagens ao fim de cada lote. O registro de pacientes e o dicionário de índices de médicos permitem busca direta pelo identificador. A agenda já processa as chegadas na ordem usada pela lista final de pacientes.

Um bit ativo representa um médico livre e aceitando pacientes. O despacho retira o bit de menor índice, o que preserva a ordem numérica dos médicos. Um médico ocupado pode mudar sua disponibilidade administrativa durante a consulta. Seu bit volta a ficar ativo no término apenas se estiver aceitando pacientes. A timeline conta bits ativos, usa o contador de ocupados e obtém os indisponíveis por diferença. A máscara tem até 100 bits. Se o número de médicos fosse variável sem esse limite, o custo das operações dependeria do número de palavras usado para guardar a máscara.

A espera vai da chegada ao início do atendimento, ou até o relógio final para quem segue pendente. O motor calcula a espera uma vez para agregar os indicadores e montar a chave do ranking. As médias e os percentuais usam todos os recebidos do grupo como denominador. O excesso conta quando a espera supera estritamente o limite do risco. O ranking ordena por espera decrescente, chegada e ID. A comparação prepara os eventos externos uma vez, executa as duas estratégias em estados independentes e calcula os deltas como `PRIORIDADE - FIFO`.

## Limites e evolução

As consultas seguem até o fim. O risco é fixado na chegada, e o estado da simulação vive na memória durante a requisição.

A implementação e os parâmetros são acadêmicos. Melhorias devem preservar `API_CONTRACT.md`, os schemas e os testes de referência. Foi utilizada IA na implementação, testes e documentação; os integrantes precisam compreender e validar o material para a apresentação.
