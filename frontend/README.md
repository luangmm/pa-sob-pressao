# Frontend PA Sob Pressão

Parte gráfica do projeto integrado. Use o `README.md` da pasta principal para instalar e executar com `python iniciar.py`.

HTML, CSS, JavaScript com ES Modules e SVG, sem dependências externas para execução. `index.html` carrega `assets/js/main.js`, que coordena estado, navegação, telas e API 1.0.0. A URL padrão é `http://127.0.0.1:8000`, alterável no botão URL da API e persistida no armazenamento local do navegador.

As sete telas ficam em `assets/js/pages`. `fundamentals-data.js` documenta os cinco heaps por risco do backend refinado. `api.js` aplica prazo de 15 segundos à resposta completa. `state.js` mantém revisão monotônica das edições; `simulation.js` descarta carregamentos tardios que perderam a revisão.

Os exemplos em `assets/examples` correspondem aos de `backend/docs/examples`. Resultados de exemplo têm fonte explícita; chamadas de simulação que falham não retornam exemplos como se fossem resultados da API.

A página de reprodução reconstrói eventos do backend. Nos passos intermediários da estratégia PRIORIDADE, a fila aparece por chegada e o próximo chamado é destacado; ela não declara um ranking intermediário completo que o contrato não exporta.

Para procedimentos de apresentação, testes, relatórios e limitações, consulte os documentos da pasta principal.
