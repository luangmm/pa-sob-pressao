# PA Sob Pressão

**Autor:** Luan Gabriel Macedo Mendes

Simulador acadêmico de pronto atendimento para Estrutura de Dados, Engenharia da Computação. Compara FIFO e prioridade com aging, processa pacientes e disponibilidade dos médicos, apresenta indicadores, gráficos, reprodução e exportações. Não é ferramenta clínica nem protocolo de triagem real.

Python/FastAPI/Pydantic/Uvicorn no backend; HTML, CSS, JavaScript nativo e SVG no frontend. Sem Node, Docker ou banco de dados para executar a aplicação. Cada simulação é independente; o histórico da interface existe apenas durante a sessão e desaparece ao recarregar a página.

## Destaques do projeto

- motor de eventos discretos com FIFO e prioridade dinâmica por risco e tempo de espera;
- API FastAPI documentada em OpenAPI, contratos Pydantic estritos e erros estruturados;
- interface SPA responsiva, sem framework, com gráficos, reprodução e exportação JSON/CSV;
- cenários reproduzíveis, comparação lado a lado e teste de carga com 5.000 pacientes;
- execução local por padrão, sem banco de dados, telemetria, segredos ou serviços externos;
- CI no GitHub Actions para backend, integração HTTP e módulos JavaScript.

## Segurança e uso responsável

O projeto aceita apenas origens e hosts configurados, limita eventos e corpos HTTP, aplica cabeçalhos de segurança e protege saídas HTML/CSV. A configuração padrão escuta somente em `127.0.0.1`. Consulte [SECURITY.md](SECURITY.md) antes de alterar a exposição de rede.

Não use nomes, documentos ou informações reais de pacientes. Este software é exclusivamente acadêmico e não substitui protocolo clínico, sistema hospitalar ou decisão profissional.

## Preparação no VS Code

1. Instale Python 3.11 ou superior pelo site oficial. No Windows, habilite a opção de adicionar Python ao PATH. Recomendado: Python 3.13. A entrega foi testada em Linux com Python 3.12.14.
2. Extraia **todo** o ZIP. Abra no VS Code a pasta **PA-Sob-Pressao**, que contém `iniciar.py`, `backend` e `frontend`.
3. Abra **Terminal → Novo Terminal**. Os comandos abaixo partem dessa pasta.
4. A primeira instalação exige internet para baixar os pacotes Python. Depois, os cenários e gráficos funcionam localmente, sem serviços externos.

### Windows PowerShell, primeira vez

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r backend/requirements.txt
python iniciar.py
```

O inicializador detecta a `.venv` da pasta principal automaticamente. Não é necessário ativá-la e não é necessário alterar a política de execução do PowerShell. Se `python` não existir mas `py` funcionar, substitua o primeiro e o último comando por `py -m venv .venv` e `py iniciar.py`.

### Linux, primeira vez

```bash
python3 -m venv .venv
./.venv/bin/python -m pip install -r backend/requirements.txt
python3 iniciar.py
```

Se a distribuição informar que `venv`/`ensurepip` não está disponível, instale o pacote de suporte ao ambiente virtual da sua distribuição (normalmente `python3-venv`) e repita.

### Próximas execuções

Windows: `python iniciar.py`. Linux: `python3 iniciar.py`.

O script verifica as dependências por importação, verifica as portas, inicia a API e o servidor estático, aguarda respostas HTTP, exibe os endereços e tenta abrir o navegador. Ele não instala dependências automaticamente. Se não conseguir abrir o navegador, digite:

**Interface:** http://127.0.0.1:5173

**API:** http://127.0.0.1:8000 | **Swagger:** http://127.0.0.1:8000/docs

Pressione **Ctrl+C no terminal do inicializador** para encerrar ambos os servidores. Sem abertura automática de navegador: `python iniciar.py --sem-navegador`.

O script usa a localização do próprio arquivo para encontrar as pastas, mesmo quando iniciado de outro diretório. Não mova somente `iniciar.py`; mantenha a estrutura inteira.

## Execução manual, dois terminais

No primeiro terminal, partindo da pasta principal:

Windows PowerShell:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

Linux:

```bash
./.venv/bin/python -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000
```

No segundo terminal:

Windows:

```powershell
python -m http.server 5173 --bind 127.0.0.1 --directory frontend
```

Linux:

```bash
python3 -m http.server 5173 --bind 127.0.0.1 --directory frontend
```

Abra http://127.0.0.1:5173. Encerre com Ctrl+C em **cada** terminal. Não abra `index.html` por duplo clique: os módulos e exemplos precisam de HTTP.

## Uso e apresentação

1. Confira o status da API e abra **Simulação**. Selecione Normal, Sobrecarga ou Crise. Selecionar um cenário restaura intencionalmente seus parâmetros e eventos.
2. Selecione FIFO ou PRIORIDADE e clique em **Iniciar Simulação**. Os resultados vêm da API; falhas não viram exemplos automaticamente.
3. Use **Comparar FIFO × PRIORIDADE** para executar as duas estratégias com a mesma entrada. A prioridade pode reduzir a espera dos vermelhos e aumentar a média global; confira todos os indicadores.
4. Em **Pacientes & Eventos**, adicione pacientes, inclusive vários no mesmo horário. Adicione indisponibilidade e disponibilidade de médicos, ou remova eventos. A busca por ID e os filtros consultam os pacientes da última resposta, sem endpoint persistente de pacientes.
5. Altere médicos (inteiro de 1 a 100), alpha (não negativo), prioridades-base e limites na Central. Se reduzir os médicos, remova ou ajuste eventos de médicos que deixaram de existir. Execute novamente para atualizar os resultados.
6. Em **Fila & Reprodução**, reproduza, pause, reinicie, avance eventos e mude a velocidade. Em PRIORIDADE, a lista intermediária é apresentada por chegada, com o próximo chamado destacado; o ranking completo exato da fila está disponível no estado final.
7. **Relatórios** exporta o resultado JSON, pacientes CSV e histórico CSV. Os filtros são para consulta; essas exportações contêm a execução completa. O histórico conserva até 25 execuções na sessão.
8. **Fundamentos Técnicos** explica os cinco heaps, deque, hashing, máscaras de bits, eventos, aging e complexidades do Python entregue.

**Exemplos locais:** o botão **Carregar Exemplo Oficial** apresenta resultados estáticos identificados como exemplo. Com API offline, o carregamento inicial pode obter somente o rascunho dos exemplos. Alterações de parâmetros exigem a API para calcular resultados novos.

## Testes

Encerre servidores existentes antes de executar os testes de integração.

### Backend: 165 testes

A evidência versionada em `backend/docs/test-results.xml` registra 159 testes funcionais aprovados. A preparação para o GitHub acrescenta 6 casos de endurecimento para hosts, cabeçalhos, CORS e tamanho de requisição; o workflow de CI executa o conjunto completo e audita vulnerabilidades conhecidas nas dependências em cada push e pull request.

Windows PowerShell:

```powershell
.\.venv\Scripts\python.exe -m pip install -r backend/requirements-dev.txt
Push-Location backend
..\.venv\Scripts\python.exe -m pytest -q
Pop-Location
```

Linux:

```bash
./.venv/bin/python -m pip install -r backend/requirements-dev.txt
(cd backend && ../.venv/bin/python -m pytest -q)
```

Para auditar localmente as dependências conhecidas pelo banco de vulnerabilidades do Python Packaging Advisory Database:

```powershell
.\.venv\Scripts\python.exe -m pip_audit -r backend/requirements.txt
```

No Linux, use `./.venv/bin/python -m pip_audit -r backend/requirements.txt`.

### Inicialização, HTTP real, cenários e 5.000 pacientes

```powershell
python tests/validar_integracao.py
```

No Linux use `python3`. São 20 verificações de integração; o script inicia e encerra os servidores e funciona de qualquer diretório. Para salvar evidências: `python tests/validar_integracao.py --saida resultado-integracao.json`.

### Regressões adicionais dos módulos JavaScript, opcionais

Se já tiver Node 20 ou superior, execute `python tests/validar_integracao.py --frontend-modules`. A aplicação e seus testes Python não exigem Node. Esse teste adicional usa os módulos reais com a API real, verifica concorrência, timeout, reprodução e exportações em memória. Testes de templates sem DOM não equivalem a interação gráfica no navegador.

### Conferência gráfica

A validação gráfica não pôde ser concluída no ambiente desta entrega. Consulte `RELATORIO_INTEGRACAO.md` para as tentativas e a lista exata do que ficou sem comprovação. O checklist para a conferência no navegador está em `tests/CHECKLIST_NAVEGADOR.md`.

## Problemas comuns

| Situação | Solução |
| --- | --- |
| `python` não reconhecido | Instale Python com PATH, reabra o VS Code ou use `py` no Windows / `python3` no Linux. |
| Dependência ausente | Use os comandos da primeira instalação. Instale no mesmo Python/ambiente que iniciará o projeto. |
| Porta 8000 ou 5173 ocupada | Feche outra execução do projeto ou o aplicativo que usa a porta. O inicializador informa qual porta está ocupada e não encerra programas alheios. |
| Interface mostra API offline | Aguarde a mensagem “pronto” do inicializador; abra `http://127.0.0.1:8000/health`. Em **URL da API**, clique em **Restaurar Padrão** e **Salvar e Testar**, caso haja uma URL antiga salva. |
| Timeout de 15 segundos | O prazo inclui cabeçalhos e leitura do JSON. Confira o terminal do backend, diminua uma carga muito grande e tente novamente. |
| Erro de CORS ao iniciar manualmente | Use a origem `http://127.0.0.1:5173`. O padrão também aceita localhost:5173. Para outra origem, configure `CORS_ORIGINS` antes de iniciar a API. |
| Navegador não abriu | Abra manualmente `http://127.0.0.1:5173`. |
| Mudanças sem resultado novo | Clique em Iniciar Simulação/Comparar novamente. O aviso de resultado desatualizado diferencia a entrada em edição da execução exibida. |
| Servidores desapareceram | Mantenha aberto o terminal que executa `iniciar.py`; fechar o terminal não substitui o encerramento com Ctrl+C. |

CORS manual, quando necessário:

```powershell
$env:CORS_ORIGINS = 'http://127.0.0.1:5173,http://localhost:5173'
```

```bash
export CORS_ORIGINS='http://127.0.0.1:5173,http://localhost:5173'
```

## Organização

- `backend/app`: API, schemas e motor refinado.
- `backend/data`: os três cenários CSV.
- `backend/tests`: suíte original de 159 testes.
- `backend/docs`: contrato, exemplos oficiais e evidências.
- `frontend`: sete páginas SPA, estilos, módulos e exemplos locais.
- `tests`: verificações adicionais de integração e regressões.
- `iniciar.py`: execução e encerramento coordenados.
- `RELATORIO_INTEGRACAO.md`: alterações, resultados e limitações desta entrega.

## Licença

Código disponibilizado para visualização e avaliação acadêmica. Todos os direitos reservados ao autor; consulte [LICENSE](LICENSE).
