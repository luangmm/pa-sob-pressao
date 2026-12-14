# Checklist gráfico pendente

**Status nesta entrega: não executado.** Os navegadores disponíveis não conseguiram acessar os servidores locais do ambiente; Chromium headless foi impedido pela restrição de sockets. Os testes de módulos e HTTP registrados no relatório não substituem esta conferência.

Com a aplicação iniciada por `python iniciar.py`:

- Abrir `http://127.0.0.1:5173`; confirmar API online e aviso de simulação acadêmica.
- Visitar Dashboard, Simulação, Pacientes & Eventos, Fila & Reprodução, FIFO × Prioridade, Relatórios e Fundamentos Técnicos.
- Em Simulação, carregar Normal, executar FIFO, depois PRIORIDADE e comparar. Repetir com Sobrecarga e Crise.
- Confirmar que indicadores e gráficos correspondem às respostas na aba Network da ferramenta de desenvolvedor. Confirmar ausência de erros JavaScript no Console.
- Alterar médicos e alpha; inserir paciente vermelho e vários pacientes no mesmo horário; adicionar bloqueio e liberação de médico; excluir um evento; executar de novo.
- Rejeitar ID duplicado, médicos 2.5, duração vazia, ID vazio e horário inválido.
- Pesquisar um ID e combinar filtros de risco/status. Em Relatórios, filtrar risco/tipo de evento/ID.
- Iniciar, pausar, reiniciar, avançar, retroceder, chegar ao fim e alterar velocidade da reprodução.
- Exportar JSON, CSV de pacientes e CSV de histórico; abrir os downloads e comparar com a resposta da execução.
- Carregar Exemplo Oficial e verificar sua fonte. Desligar a API e confirmar que uma execução nova acusa falha e não aparece como resultado real de exemplo.
- Verificar navegação e controles durante uma chamada lenta. As edições anteriores devem ser preservadas em reconexões e carregamentos automáticos.
- Conferir visualmente Fundamentos: cinco heaps, comparação das raízes, máscaras de bits, aging global e tabela de complexidade.
- Conferir desktop e celular (320, 390, 768, 1366 e 1920 pixels), menus, tabelas, formulários, SVGs, rolagem e estados vazios.
- Encerrar com Ctrl+C e iniciar de novo. Testar em Windows PowerShell, além de Linux.

Não registrar um item como aprovado antes de executá-lo efetivamente.
