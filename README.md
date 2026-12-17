# VOID — Anonymous P2P Chat

Protótipo de chat entre dois navegadores usando somente HTML, CSS, JavaScript e APIs nativas do navegador.

## O que este projeto faz

- Conexão direta via WebRTC DataChannel.
- Sinalização manual por troca de códigos JSON (oferta e resposta).
- Nenhum servidor de sinalização.
- Nenhum servidor STUN ou TURN configurado.
- Nenhum banco de dados ou armazenamento persistente.
- Mensagens mantidas apenas na memória da página.
- Criptografia de transporte DTLS fornecida pelo WebRTC.
- Verificação manual da impressão digital do certificado remoto antes de liberar o envio de mensagens.

## Estrutura

```text
void-chat/
├── index.html
├── style.css
├── app.js
└── README.md
```

## Como executar

WebRTC e Clipboard API funcionam em contextos seguros. Use `localhost` durante o desenvolvimento ou publique os três arquivos em uma hospedagem estática com HTTPS.

No VS Code, você pode abrir a pasta e usar uma extensão de servidor local que já tenha instalada. Não é necessário compilar ou instalar dependências do projeto.

Também é possível abrir `index.html` diretamente para visualizar a interface, mas algumas APIs podem não funcionar corretamente em `file://`.

## Como conectar duas pessoas

### Pessoa A — inicia

1. Abra o site.
2. Em **Iniciar conversa**, clique em **Gerar convite**.
3. Copie o JSON completo e envie à pessoa B por um canal separado.

### Pessoa B — responde

1. Abra o mesmo site.
2. Em **Entrar em conversa**, cole o convite.
3. Clique em **Gerar resposta**.
4. Copie o JSON completo e envie de volta à pessoa A.

### Pessoa A — conclui

1. Cole a resposta recebida.
2. Clique em **Conectar**.
3. Aguarde o estado do canal mudar para conectado.

### As duas pessoas — verificam

1. Cada pessoa copia sua própria impressão digital.
2. Troquem as impressões digitais por um canal independente e confiável (por exemplo, uma chamada de voz).
3. Compare a impressão digital recebida com a impressão digital do participante exibida na página.
4. Marque a caixa de verificação somente se a comparação estiver correta.

O envio de mensagens fica bloqueado até essa confirmação manual.

## Limitações e modelo de segurança

- **Não existe anonimato absoluto.** O navegador e a rede continuam sujeitos a metadados, observação pelo provedor de internet, telemetria do navegador e outros riscos.
- **P2P pode expor informações de rede.** Sem STUN/TURN, o projeto evita buscar candidatos reflexivos nesses serviços, mas candidatos locais ainda podem revelar informações de rede ao par. O comportamento de mascaramento por mDNS varia entre navegadores.
- **Conectividade limitada.** Redes com NAT restritivo, CGNAT, firewall ou políticas corporativas podem impedir a conexão sem STUN/TURN.
- **Verificação manual é essencial.** DTLS criptografa o canal, mas a troca de oferta/resposta não autentica por si só a identidade da outra pessoa. Compare as impressões digitais por um canal independente.
- **Sem histórico.** Recarregar ou fechar a página apaga as mensagens exibidas. O navegador e o sistema operacional ainda podem manter dados fora do controle da aplicação.
- **Sem proteção contra o próprio participante.** O destinatário pode copiar, fotografar ou registrar mensagens.
- **Sem auditoria de segurança.** Este é um protótipo inicial, não um produto auditado para comunicações de alto risco.

## Dependências

Nenhuma biblioteca JavaScript, framework, backend, banco de dados, API externa, STUN ou TURN.
