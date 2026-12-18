# POLÍTICA DE PRIVACIDADE — ClinicOS

**Última atualização: 18 de dezembro de 2026**

> Documento público disponível em `https://clinicos-six-beta.vercel.app/privacidade`.
> A página pública (`src/app/privacidade/page.tsx`) espelha este conteúdo —
> ao atualizar um, atualize o outro.

## 1. Introdução

O **ClinicOS** é uma plataforma de gestão clínica desenvolvida para otimizar o
atendimento em clínicas e centros médicos, reunindo agenda, prontuário
eletrônico, gestão financeira, controle de estoque, chamador de pacientes e
telemedicina em um único ambiente. Esta Política de Privacidade descreve como
os dados pessoais são coletados, utilizados, armazenados e protegidos, em
conformidade com a **Lei Geral de Proteção de Dados (Lei nº 13.709/2018 —
LGPD)** e demais normas aplicáveis.

Ao utilizar o ClinicOS, pacientes, profissionais de saúde e demais usuários
declaram ter lido e compreendido esta política.

## 2. Papéis: Controlador e Encarregado

- **Controlador dos dados:** a clínica ou centro de saúde contratante do
  ClinicOS, responsável final pelas decisões sobre o tratamento dos dados dos
  seus pacientes e profissionais.
- **Operador dos dados:** o ClinicOS, que trata dados em nome e conforme as
  instruções do controlador, exclusivamente para viabilizar o funcionamento da
  plataforma.
- **Encarregado (DPO):** disponível pelo e-mail **[inserir e-mail do
  encarregado]** para atendimento a titulares e à ANPD.

## 3. Dados coletados

### 3.1 Dados de pacientes
- Nome completo, data de nascimento, CPF, endereço, telefone e e-mail.
- Dados de convênio e informações de saúde necessárias ao atendimento
  (**dados sensíveis** — art. 5º, II, da LGPD).
- Conteúdo do prontuário eletrônico: anamnese, diagnósticos, prescrições,
  exames e anexos.

### 3.2 Dados de usuários (profissionais e equipe)
- Nome, e-mail, senha (armazenada com **hash criptográfico Argon2** — nunca em
  texto puro), cargo/perfil de acesso e registros de atividade.

### 3.3 Dados operacionais
- Agendamentos, atendimentos, movimentações financeiras, estoque e registros de
  auditoria (trilha de auditoria imutável).
- Endereço IP, data/hora de acesso e eventos de segurança.

### 3.4 Dados de comunicação
- Mensagens e notificações enviadas via **WhatsApp Cloud API (Meta)** e
  lembretes de consulta, exclusivamente para comunicação de rotina autorizada.

## 4. Bases legais para o tratamento

O tratamento é realizado com fundamento no art. 7º e, para dados sensíveis de
saúde, no art. 11 da LGPD, especialmente:

- **Cumprimento de obrigação legal e regulatória** (prontuário, guarda de
  documentos de saúde — Resolução CFM nº 1.821/2007 e legislação sanitária).
- **Execução de contrato** (prestação de serviços da clínica ao paciente).
- **Consentimento do titular** (quando exigido, especialmente para
  telemedicina e comunicações de marketing).
- **Proteção da vida** e **tutela da saúde**, em caráter exclusivo e coletivo
  (art. 11, II, "d" e "f").

## 5. Finalidade do tratamento

- Registrar e organizar agendamentos e atendimentos.
- Manter o prontuário eletrônico do paciente.
- Processar cobranças, faturamento e relatórios financeiros.
- Emitir lembretes de consulta e notificações operacionais.
- Viabilizar sessões de telemedicina com segurança.
- Garantir integridade, rastreabilidade e prevenção a fraudes por meio da
  trilha de auditoria.
- Cumprir obrigações legais e regulatórias.

**Os dados de saúde não serão utilizados para finalidade de marketing.**

## 6. Compartilhamento de dados

Os dados podem ser compartilhados, estritamente para as finalidades descritas,
com:

- Profissionais de saúde e equipe autorizada da própria clínica (mediante
  perfis de acesso e controle por organização).
- Prestadores de infraestrutura (**Supabase** — banco de dados; **Vercel** —
  hospedagem), contratados com dever de sigilo e proteção de dados.
- Meta/WhatsApp, limitado aos dados necessários ao envio de notificações
  autorizadas.
- Autoridades públicas, mediante ordem judicial ou obrigação legal.

**Não vendemos, alugamos ou compartilhamos dados pessoais com terceiros para
fins comerciais.**

## 7. Segurança da informação

Adotamos medidas técnicas e administrativas compatíveis com o estado da arte,
incluindo:

- Isolamento total de dados entre clínicas (**multi-tenant com Row Level
  Security** no banco de dados).
- Senhas com hash irreversível (Argon2) e política de sessão expirável.
- Criptografia em trânsito (TLS/SSL) e em repouso para credenciais sensíveis
  (ex.: tokens de integração).
- Controle de acesso por papéis (RBAC) e trilha de auditoria de operações
  críticas.
- Logs de segurança sem exposição de segredos, senhas ou tokens.
- Validação de dados em servidor, prevenção a injeções SQL e verificação de
  assinaturas em webhooks.

Nenhum sistema é 100% seguro; diante de um incidente de segurança,
notificaremos o controlador e, quando aplicável, os titulares e a ANPD, nos
prazos legais.

## 8. Transferência internacional

Os dados podem ser armazenados em infraestrutura fora do Brasil (provedores
globais como Vercel e Supabase). Nesses casos, a transferência é realizada com
garantias adequadas previstas nos artigos 33 a 36 da LGPD, mediante cláusulas
contratuais de proteção com os parceiros.

## 9. Retenção e eliminação

- **Prontuário e documentos de saúde:** mantidos pelo prazo legal mínimo
  exigido pela legislação sanitária (10 anos a partir do último atendimento,
  conforme normas do CFM/CFO).
- **Dados operacionais e financeiros:** pelos prazos de prescrição civil e
  obrigações fiscais aplicáveis.
- **Dados de sessão e logs de segurança:** pelo período necessário à segurança
  e investigação de incidentes.

Findados os prazos, os dados são eliminados ou anonimizados de forma segura,
exceto quando houver obrigação legal de conservação.

## 10. Direitos do titular (art. 18 da LGPD)

O titular pode, a qualquer tempo, mediante solicitação ao encarregado:

1. Confirmar a existência de tratamento.
2. Acessar os dados.
3. Corrigir dados incompletos, inexatos ou desatualizados.
4. Anonimização, bloqueio ou eliminação de dados desnecessários ou excessivos.
5. Portabilidade dos dados a outro fornecedor.
6. Eliminação dos dados tratados com consentimento.
7. Informação sobre compartilhamento.
8. Revogação do consentimento.

**Observação:** em razão do sigilo médico, a solicitação de acesso a prontuário
pode exigir verificação de identidade e, quando aplicável, autorização do
próprio paciente ou representante legal.

## 11. Uso por menores de idade

O tratamento de dados de crianças e adolescentes observará o melhor interesse e,
quando aplicável, o consentimento específico de ao menos um dos pais ou
responsável legal, conforme art. 14 da LGPD.

## 12. Telemedicina

As sessões de telemedicina são conduzidas por plataforma segura, com
**gravação desabilitada por padrão** — qualquer gravação dependerá de
consentimento específico e registrado das partes envolvidas.

## 13. Cookies

O ClinicOS utiliza cookies estritamente necessários ao funcionamento
(authenticação e segurança da sessão). Não utilizamos cookies de rastreamento
publicitário sem consentimento.

## 14. Alterações desta política

Esta política pode ser atualizada para refletir mudanças legais, regulatórias
ou funcionais. A data de "última atualização" será sempre indicada no topo do
documento. Mudanças relevantes serão comunicadas aos contratantes por canais
oficiais.

## 15. Contato

Para dúvidas, exercícios de direitos ou comunicação de incidentes:

- **Encarregado (DPO):** [inserir e-mail]
- **Suporte ClinicOS:** [inserir e-mail/WhatsApp]

---

⚠️ **Nota:** este documento foi elaborado com base na LGPD e nas melhores
práticas do setor, mas **não substitui a análise de um advogado especializado**.
Recomenda-se validação jurídica antes da publicação, especialmente em relação
aos prazos de guarda de prontuário e aos dados de contato do encarregado
(obrigatório à ANPD).
