# Validação do frontend na integração

A documentação da auditoria independente anterior foi substituída por este registro para evitar explicações desatualizadas sobre o backend e resultados de testes de outro ambiente.

As informações atuais estão em `../RELATORIO_INTEGRACAO.md`, incluindo testes efetivamente executados e a limitação da validação gráfica. A referência para execução está em `../README.md`.

Nesta versão, a seleção por prioridade usa cinco heaps persistentes por risco, compara até cinco raízes e remove a escolhida em tempo logarítmico. A reconstrução de um único heap a cada seleção não corresponde ao Python entregue. Alpha global mantém a diferença entre scores de quem já aguarda, sem garantir eliminação de starvation.

O design e as funcionalidades das sete páginas foram preservados. Foram corrigidas as condições de corrida do carregamento e a cobertura do timeout sobre a leitura do corpo HTTP. Verificações de template e de módulos não constituem testes gráficos de navegador.
