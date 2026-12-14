# Segurança

## Escopo

O PA Sob Pressão é um simulador acadêmico local. Ele não é um sistema clínico, não implementa autenticação e não deve receber dados reais de pacientes.

A configuração padrão limita os servidores a `127.0.0.1`. Para exposição em rede ou publicação na internet seriam necessários, no mínimo, autenticação, autorização, TLS, limitação de taxa, logs centralizados e uma revisão de privacidade.

## Controles incluídos

- validação estrita dos eventos e parâmetros com Pydantic;
- limite de 10.000 eventos por simulação e 5 MiB por corpo HTTP;
- CORS com lista explícita de origens e sem credenciais;
- validação do cabeçalho `Host`;
- cabeçalhos contra sniffing, framing e vazamento de referência;
- escape de HTML e proteção contra fórmulas em CSV no frontend;
- execução local por padrão, sem banco de dados ou segredos embutidos.

## Relato responsável

Não publique uma vulnerabilidade com dados sensíveis em uma issue pública. Envie uma mensagem privada ao autor com passos mínimos para reprodução, impacto observado e versão afetada. Até existir um canal privado no perfil do repositório, abra uma issue sem detalhes exploráveis solicitando contato.

## Versões

Somente a versão mais recente da branch principal recebe correções. Dependências fixadas devem ser atualizadas após a execução da suíte completa.
