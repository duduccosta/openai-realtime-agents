# Estudo de viabilidade: migração para LiveKit

**Escopo:** Quality Suporte / Quality Gestão

**Objetivo:** evoluir o agente de voz atual para uma plataforma com WebRTC, agentes server-side, SIP, múltiplos canais, observabilidade e escala operacional.

## Conclusão

A migração é tecnicamente viável e recomendada. LiveKit resolve transporte realtime, salas, autenticação, dispatch de agentes, telephony SIP, Webhooks e distribuição de carga. Backend Agent continua como camada de conhecimento do Quality Gestão.

Não é uma troca direta de biblioteca. O transporte atual é OpenAI Realtime WebRTC direto no navegador; no LiveKit, o navegador ou telefone entra em uma sala, e um Agent Server atende a sessão.

Recomendação: migrar em etapas, começando por LiveKit Cloud ou um ambiente self-hosted de POC. Preservar OpenAI Realtime inicialmente dentro do LiveKit Agents reduz risco. SIP entra depois que o fluxo browser + Backend Agent estiver validado.

## Fontes analisadas

- [LiveKit Server](https://github.com/livekit/livekit) — SFU WebRTC open source em Go, Redis, JWT, TURN, Webhooks e Agent Dispatch.
- [LiveKit Agents](https://github.com/livekit/agents) — `AgentSession`, ferramentas, handoffs, turn detection, testes, MCP, telephony e observabilidade.
- [LiveKit SIP](https://github.com/livekit/sip) — bridge SIP para chamadas inbound/outbound, DTMF e trunking.
- [Self-hosting LiveKit](https://docs.livekit.io/transport/self-hosting/) — VM, Kubernetes, Redis, TURN, SIP, Egress e Ingress.
- [LiveKit Agents](https://docs.livekit.io/agents/) — runtime de agentes, modelos, dispatch, sessões e deployment.
- [OpenAI + LiveKit](https://docs.livekit.io/agents/integrations/openai/) — integração com modelos OpenAI, incluindo Realtime.
- [LiveKit Telephony](https://docs.livekit.io/telephony/) — SIP trunks, números e chamadas.

## Arquitetura atual

```text
Browser
  -> OpenAI Realtime WebRTC
  -> RealtimeAgent no cliente
  -> consultarConhecimento
  -> /api/quality-suporte
  -> Backend Agent quality-suporte
  -> Git/documentação QualityGestao
```

Componentes atuais relevantes:

- Next.js entrega o frontend e as rotas server-side.
- `/api/session` cria o segredo efêmero OpenAI Realtime.
- `qualitySuporteAgent` roda no browser através do Agents SDK.
- `consultarConhecimento` chama `/api/quality-suporte`.
- Backend Agent consulta o checkout Git read-only através do MCP `quality_repo`.
- Guardrails bloqueiam código-fonte, SQL, comandos, credenciais, infraestrutura e dados de outros clientes.

Limitações atuais:

- O agente realtime é instanciado no navegador.
- O controle de sessão e parte da lógica de tool ficam no cliente.
- SIP não faz parte do transporte atual.
- Escala, reconexão, dispatch, observabilidade e roteamento de chamadas dependem do OpenAI Realtime e da aplicação.

## Arquitetura proposta

```mermaid
flowchart LR
  B[Browser / Mobile] --> LK[LiveKit Server]
  P[Telefone SIP] --> SIP[LiveKit SIP Service]
  SIP --> LK
  LK --> A[Quality Gestão Agent Server]
  A --> H[Backend Agent quality-suporte]
  H --> G[Git + documentação QualityGestao]
  A --> HR[Guardrails e políticas]
```

Fluxo:

1. Browser ou telefone entra em uma sala LiveKit.
2. LiveKit faz o dispatch do agente `quality-suporte`.
3. O Agent Server cria um `AgentSession`.
4. O agente executa `consultarConhecimento` server-side.
5. Backend Agent usa Git/documentação read-only.
6. A resposta passa pelos guardrails antes de chegar ao cliente.

## O que LiveKit entrega

### LiveKit Server

- SFU WebRTC para áudio, vídeo e data tracks.
- JWT com permissões de sala e participante.
- Agent Dispatch e jobs de agentes.
- Redis para estado, roteamento e operação distribuída.
- TURN/TCP/UDP para redes restritivas.
- Webhooks de sala, participante, tracks e eventos.
- E2EE, simulcast, selective subscription e métricas.
- Self-host em VM/Kubernetes ou uso gerenciado no LiveKit Cloud.

### LiveKit Agents

- `AgentServer` para registrar workers e receber jobs.
- `AgentSession` para controlar áudio, STT, LLM, TTS, VAD e interrupções.
- Tools server-side e MCP.
- Handoffs e workflows multiagente.
- Turn detection sem depender somente de VAD simples.
- Testes automatizados de conversação e simulações.
- Integração com OpenAI Realtime, ou pipeline separado STT + LLM + TTS.

### LiveKit SIP

O SIP Service é separado do LiveKit Server. Ele conecta a rede telefônica às salas LiveKit.

Requisitos típicos self-hosted:

- Redis compartilhado com LiveKit Server.
- `LIVEKIT_API_KEY` e `LIVEKIT_API_SECRET`.
- URL WebSocket do LiveKit.
- IP público para peers SIP.
- UDP 5060 para SIP.
- Faixa RTP, normalmente UDP 10000–20000.
- SIP trunk do provedor de telefonia.
- SIP Trunk e SIP Dispatch Rule criados via API/CLI.

Chamadas inbound entram em uma sala definida pelo dispatch rule. O agente entra nessa sala e atende a chamada. Chamadas outbound usam `CreateSIPParticipant` com um trunk configurado.

## Compatibilidade com OpenAI Realtime

LiveKit Agents suporta `openai.realtime.RealtimeModel`. Isso permite preservar o modelo realtime e a experiência de voz durante a primeira migração, trocando apenas o transporte e a localização do agente.

Depois, podemos comparar:

| Pipeline | Benefício | Custo/risco |
|---|---|---|
| OpenAI Realtime dentro do LiveKit | Menor mudança, baixa latência | Dependência do modelo realtime atual |
| STT + LLM + TTS | Controle de voz, sotaque, fallback e custo | Mais componentes e tuning |
| LiveKit Inference | Credenciais unificadas e operação gerenciada | Dependência do LiveKit Cloud |

## Migração recomendada

### Fase 0 — POC browser

- Criar Agent Server `quality-suporte`.
- Fazer browser entrar em uma sala LiveKit usando JWT server-side.
- Reproduzir saudação, transcrição e interrupção.
- Manter OpenAI Realtime como modelo.
- Medir latência até primeira resposta e taxa de interrupção correta.

### Fase 1 — Backend Agent e guardrails

- Mover `consultarConhecimento` para o Agent Server.
- Manter Backend Agent atrás de endpoint server-side.
- Enviar `X-Backend-Agent-Session-Id` por cliente.
- Manter `quality_repo` somente leitura.
- Bloquear código, SQL, comandos, credenciais, tokens, infraestrutura e dados de outros clientes.
- Adicionar testes de prompt injection, vazamento de código e resposta insegura.

### Fase 2 — Frontend LiveKit

- Trocar OpenAI WebRTC direto pelo LiveKit client SDK.
- Criar endpoint server-side para JWT LiveKit.
- Remover segredo efêmero OpenAI do fluxo do navegador.
- Preservar transcript, push-to-talk, addressed speech e gravação conforme política definida.

### Fase 3 — SIP inbound

- Escolher provedor SIP/trunk.
- Subir LiveKit SIP Service.
- Criar SIP Trunk.
- Criar SIP Dispatch Rule para `quality-suporte`.
- Validar caller ID, áudio bidirecional, DTMF, hangup, timeout e reconexão.

### Fase 4 — SIP outbound e humano

- Implementar chamada outbound.
- Adicionar transferência para atendimento humano.
- Preservar contexto da conversa na transferência.
- Definir gravação, retenção, consentimento e redaction.

## Cloudflare Tunnel e SIP

O Cloudflare Tunnel comum pode servir HTTP/WebSocket, mas não resolve automaticamente o tráfego UDP de RTP/SIP. Para telefonia será necessário:

- IP público e portas UDP expostas;
- Cloudflare Spectrum/L4, se aplicável;
- ou LiveKit Cloud/um gateway SIP gerenciado;
- firewall restrito ao provedor SIP;
- TLS e certificados para signaling quando aplicável.

Não considerar o túnel HTTP atual suficiente para produção SIP.

## LiveKit Cloud versus self-hosted

| Critério | LiveKit Cloud | Self-hosted |
|---|---|---|
| Deploy de agentes | Gerenciado, autoscaling, rollback | Nossa responsabilidade |
| SIP | Gerenciado ou trunk próprio | SIP Service separado |
| Observabilidade | Insights, traces, transcripts e métricas | OpenTelemetry/Grafana próprios |
| Redis | Gerenciado | Operar HA, backup e ACL |
| TURN/edge | Gerenciado | Configurar portas, certificados e regiões |
| Data residency | Região e políticas do plano | Controle direto |
| Custo | Cobrança recorrente por uso/plano | Infra + operação + telefonia |
| Risco operacional | Menor | Maior |

Recomendação: POC em LiveKit Cloud ou ambiente self-hosted isolado. Para produção, escolher self-hosted somente se controle de dados, NetBird, região ou custo justificar a operação adicional.

## Riscos e mitigação

### Latência

Pipeline STT + LLM + TTS pode aumentar latência em relação ao OpenAI Realtime. Mitigação: iniciar com `RealtimeModel`, medir TTFT e só depois trocar pipeline.

### Qualidade de voz e sotaque

A voz passa a ser controlada no AgentSession/TTS. Avaliar `marin`, `cedar` e provedores TTS dedicados com amostras reais de português brasileiro.

### Guardrails

Prompt não é controle suficiente. O Agent Server deve limitar ferramentas, validar argumentos e filtrar respostas. Backend Agent deve continuar sem terminal, escrita, SQL administrativo e acesso a dados de clientes.

### SIP e rede

SIP envolve NAT, RTP, codecs, firewall, caller ID e variações de provedores. Fazer POC com o provedor real antes de prometer prazo de produção.

### Operação self-hosted

Redis, TURN, SIP, Egress, Ingress, observabilidade e atualizações viram serviços sob responsabilidade da equipe. Usar Helm/Kubernetes somente quando houver necessidade real de escala.

## Critérios de aceite do POC

- Browser entra em uma sala LiveKit com JWT curto.
- Agent Server registra e recebe o job.
- Agente fala com o cliente e encerra a sessão corretamente.
- `consultarConhecimento` chama Backend Agent server-side.
- Backend Agent responde com documentação/Git read-only.
- Pedido de código, SQL, comando ou credencial é recusado.
- Resposta insegura é bloqueada antes do áudio.
- Interrupções e push-to-talk funcionam.
- Uma chamada SIP inbound chega ao mesmo agente.
- DTMF e hangup funcionam.
- Logs não registram chaves nem conteúdo sensível sem redaction.
- Testes automatizados cobrem casos funcionais e ataques de prompt injection.

## Decisão recomendada

Migrar de forma incremental:

1. LiveKit Agents + OpenAI RealtimeModel.
2. Backend Agent e guardrails server-side.
3. Frontend LiveKit.
4. SIP inbound.
5. SIP outbound e transferência humana.

Evitar big-bang. O atual Quality Suporte continua como fallback até o POC LiveKit comprovar voz, latência, guardrails e chamadas SIP com o provedor real.
