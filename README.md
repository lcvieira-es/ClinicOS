# ClinicOS

SaaS multi-tenant para gestão integrada de clínicas médicas no Brasil.

**Status atual: núcleo das 8 etapas do roadmap entregue, com evoluções incrementais publicadas até a Etapa 14 — Financeiro com relatórios avançados (margem por profissional, despesas fixas recorrentes e notas de crédito).** Módulos em operação: Agenda, Consultas, Prontuários, Prescrições, Exames, Pacientes, Profissionais, Unidades, Usuários, Financeiro (completo, incluindo inadimplência/aging, recorrências, notas de crédito, gateway e Mercado Pago), Convênios (guias e glosas), Estoque (com inventário cíclico) e Chamador de senhas.

Os dados de demonstração são fictícios e o ambiente exibe um aviso permanente de demonstração.

## O que está pronto

| Área | Estado |
|---|---|
| Banco de dados (47 migrations, 107 tabelas, RLS em todas as tabelas sensíveis) | `db:check` e `rls:check` passam |
| Autenticação própria (Argon2id + sessão httpOnly de 8h) | login/logout nos três ambientes |
| Multi-tenancy com RLS ativa nas consultas de negócio | papel `clinicos_app` sem bypass |
| Design system Tailwind com a identidade ClinicOS | navy `#093D69`, mint `#0FFCBE`, fundo `#E8F4FD` |
| Ambiente da clínica (`/app`) | painel com indicadores, alertas unificados, agenda, exames, pacientes, prontuários, prescrições, financeiro, convênios (guias/glosas), estoque com inventário cíclico e chamador de senhas — tudo gated por permissão |
| Ambiente da plataforma (`/admin`) | dashboard agregado de clínicas, planos e MRR (sem dados clínicos) |
| Portal do paciente (`/portal`) | consultas, resultados, documentos e verificação pública de documentos assinados |
| Financeiro | contas, baixa, conciliação, categorias, DRE, fluxo de caixa com projeção, comissões/repasses, inadimplência/aging, gateway de pagamento e Mercado Pago (Pix/cartão) via adapter com webhook assinado |
| Convênios | operadoras, planos, contratos, coberturas, guias, autorizações, glosas com transições e sumário |
| Estoque | itens, entradas/saídas, lotes, validade, saldo por localização e inventário cíclico com ajustes auditados |
| Chamador | filas e senhas, chamada/rechamada, painéis públicos, histórico, i18n e notificações |
| Controle de módulos pelo plano e permissões por perfil | menu e rotas verificados no servidor |
| Módulos sem tela própria | "Relatórios" da clínica permanece como estrutura pronta |

## Validação executável

Requisitos: Node.js 20+.

```bash
npm install
npm run db:check        # aplica as 47 migrations e confere schema, políticas e seeds
npm run rls:check       # testa isolamento entre duas clínicas com o papel de runtime
npm run typecheck        # TypeScript estrito
npm run build            # build de produção
node tools/db-setup.mjs --reset   # recria o banco local de demonstração
npm run dev              # http://localhost:3000
```

Em desenvolvimento, o banco local (PGlite em `.data/clinicos`) é criado, migrado e semeado automaticamente. Em produção, as migrations são aplicadas externamente sobre PostgreSQL 16.

### Credenciais de demonstração

Todas com a senha `Clinicos@2026` (senha única do seed de desenvolvimento):

| Perfil | E-mail |
|---|---|
| Superadministrador (plataforma) | `super@clinicos.dev` |
| Administradora da clínica | `admin@clinicos.dev` |
| Médica | `medico@clinicos.dev` |
| Recepção | `recepcao@clinicos.dev` |
| Financeiro | `financeiro@clinicos.dev` |
| Portal do paciente | `paciente@clinicos.dev` |

Nenhum dado real de paciente é utilizado. A clínica de demonstração é explicitamente rotulada e os dados são fictícios.

## Controle de acesso verificado no servidor

- O menu é derivado de (a) módulos liberados no plano da clínica e (b) permissões do papel ativo.
- Ocultar o menu não é a proteção: cada rota valida plano e permissão no servidor antes de renderizar ou executar qualquer ação.
- O superadministrador vê apenas métricas agregadas da plataforma. Dados clínicos não são consultados na área `/admin`.
- O paciente do portal enxerga somente os próprios registros, via RLS.
- A matriz RBAC completa vive em `db/migrations/012_permissions.sql`.

## Documentação

1. [`docs/01_arquitetura.md`](docs/01_arquitetura.md) — stack, camadas, multi-tenancy, integrações.
2. [`docs/02_modelo_de_dados.md`](docs/02_modelo_de_dados.md) — entidades, relacionamentos e regras.
3. [`docs/03_seguranca_permissoes_lgpd.md`](docs/03_seguranca_permissoes_lgpd.md) — RBAC, RLS, LGPD e documentos médicos.
4. [`docs/04_modulos_planos.md`](docs/04_modulos_planos.md) — catálogo, planos, entitlements e navegação.
5. [`docs/05_roadmap.md`](docs/05_roadmap.md) — etapas, critérios de aceite e próximos passos.
6. [`docs/06_lgpd.md`](docs/06_lgpd.md) — política de privacidade e tratamento de dados.
7. [`docs/07_operacao.md`](docs/07_operacao.md) — runbook de operação e suporte.
8. [`docs/08_checklist_producao.md`](docs/08_checklist_producao.md) — checklist de produção.
9. [`docs/deploy-vercel.md`](docs/deploy-vercel.md) — deploy no Vercel.

## Estrutura do repositório

```text
clinicos/
├── db/migrations/       # schema PostgreSQL versionado (47 migrations)
├── db/dev-seed.sql      # dados fictícios de demonstração (nunca para produção)
├── docs/                # arquitetura e decisões
├── src/
│   ├── app/             # rotas: (auth) login, (clinic) /app, (platform) /admin, (portal) /portal
│   ├── components/      # design system, layouts e shells por ambiente
│   └── lib/             # db (PGlite/pg com RLS), auth (sessão/JWT), permissões, tenant, módulos
├── tools/               # validações e setup locais (PGlite)
├── .data/               # banco local PGlite (gitignored)
└── README.md
```

## Configuração

Veja [`.env.example`](.env.example). Em produção é obrigatório `DATABASE_URL` (owner, para migrations externas) e `APP_DATABASE_URL` (papel `clinicos_app`, sem bypass de RLS), mais `AUTH_SECRET` com pelo menos 32 caracteres.

## Decisões que aguardam validação

- Gateway de pagamento: Mercado Pago (Pix e cartão) integrado em sandbox via adapter próprio (`PAYMENTS_PROVIDER`); novos provedores entram pelo mesmo ponto de extensão.
- WhatsApp: Meta Cloud API com modo manual de fallback.
- IA: provedor agnóstico, sempre no backend, sem diagnóstico/prescrição autônoma e com revisão humana.
- Assinatura de documentos médicos: certificados A1/A3 ou ICP-Brasil — a definir com o responsável técnico.
