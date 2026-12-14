# Como contribuir

1. Crie uma branch curta a partir da principal.
2. Mantenha o backend compatível com Python 3.11 ou superior e o frontend sem dependências obrigatórias de Node.
3. Não adicione dados reais de pacientes, credenciais, arquivos `.env`, ambientes virtuais ou resultados gerados.
4. Execute os testes antes do pull request:

```bash
python -m pip install -r backend/requirements-dev.txt
cd backend && python -m pytest -q
cd .. && python tests/validar_integracao.py
```

Com Node 20 ou superior, use também `python tests/validar_integracao.py --frontend-modules`.

Explique no pull request o problema, a solução, os riscos e os testes executados. Alterações no contrato da API devem atualizar exemplos, documentação e testes.
