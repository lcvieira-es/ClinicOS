import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Política de Privacidade — ClinicOS',
  description:
    'Como o ClinicOS coleta, utiliza, armazena e protege dados pessoais, em conformidade com a Lei Geral de Proteção de Dados (LGPD).',
};

// Espelho público de docs/10_politica_de_privacidade.md.
// Ao atualizar um, atualize o outro.

function Secao({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="text-xl font-bold text-navy-900">{titulo}</h2>
      <div className="mt-3 space-y-3 text-sm leading-relaxed text-ink-500">{children}</div>
    </section>
  );
}

function Lista({ itens }: { itens: React.ReactNode[] }) {
  return (
    <ul className="space-y-2">
      {itens.map((item, i) => (
        <li key={i} className="flex items-start gap-2">
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-mint-400" />
          <span>{item}</span>
        </li>
      ))}
    </ul>
  );
}

export default function PoliticaDePrivacidadePage() {
  return (
    <div className="min-h-screen bg-sky-50 px-6 py-16">
      <div className="mx-auto max-w-3xl">
        <Link href="/" className="text-sm text-navy-600 hover:underline">
          ← Voltar ao início
        </Link>

        <header className="mt-6">
          <p className="font-semibold uppercase tracking-wider text-mint-400">LGPD</p>
          <h1 className="mt-2 text-3xl font-bold text-navy-900">Política de Privacidade</h1>
          <p className="mt-3 text-sm text-ink-500">Última atualização: 18 de dezembro de 2026</p>
        </header>

        <div className="mt-6 rounded-3xl border border-line bg-white p-6 md:p-8">
          <Secao titulo="1. Introdução">
            <p>
              O <strong className="text-navy-900">ClinicOS</strong> é uma plataforma de gestão clínica
              desenvolvida para otimizar o atendimento em clínicas e centros médicos, reunindo agenda,
              prontuário eletrônico, gestão financeira, controle de estoque, chamador de pacientes e
              telemedicina em um único ambiente. Esta Política de Privacidade descreve como os dados
              pessoais são coletados, utilizados, armazenados e protegidos, em conformidade com a{' '}
              <strong className="text-navy-900">
                Lei Geral de Proteção de Dados (Lei nº 13.709/2018 — LGPD)
              </strong>{' '}
              e demais normas aplicáveis.
            </p>
            <p>
              Ao utilizar o ClinicOS, pacientes, profissionais de saúde e demais usuários declaram ter
              lido e compreendido esta política.
            </p>
          </Secao>

          <Secao titulo="2. Papéis: Controlador e Encarregado">
            <Lista
              itens={[
                <>
                  <strong className="text-navy-900">Controlador dos dados:</strong> a clínica ou centro
                  de saúde contratante do ClinicOS, responsável final pelas decisões sobre o
                  tratamento dos dados dos seus pacientes e profissionais.
                </>,
                <>
                  <strong className="text-navy-900">Operador dos dados:</strong> o ClinicOS, que trata
                  dados em nome e conforme as instruções do controlador, exclusivamente para
                  viabilizar o funcionamento da plataforma.
                </>,
                <>
                  <strong className="text-navy-900">Encarregado (DPO):</strong> disponível pelo e-mail
                  do encarregado indicado nos canais oficiais, para atendimento a titulares e à ANPD.
                </>,
              ]}
            />
          </Secao>

          <Secao titulo="3. Dados coletados">
            <p className="font-semibold text-navy-900">3.1 Dados de pacientes</p>
            <Lista
              itens={[
                'Nome completo, data de nascimento, CPF, endereço, telefone e e-mail.',
                <>
                  Dados de convênio e informações de saúde necessárias ao atendimento (
                  <strong className="text-navy-900">dados sensíveis</strong> — art. 5º, II, da LGPD).
                </>,
                'Conteúdo do prontuário eletrônico: anamnese, diagnósticos, prescrições, exames e anexos.',
              ]}
            />
            <p className="font-semibold text-navy-900">3.2 Dados de usuários (profissionais e equipe)</p>
            <Lista
              itens={[
                <>
                  Nome, e-mail, senha (armazenada com{' '}
                  <strong className="text-navy-900">hash criptográfico Argon2</strong> — nunca em texto
                  puro), cargo/perfil de acesso e registros de atividade.
                </>,
              ]}
            />
            <p className="font-semibold text-navy-900">3.3 Dados operacionais</p>
            <Lista
              itens={[
                'Agendamentos, atendimentos, movimentações financeiras, estoque e registros de auditoria (trilha de auditoria imutável).',
                'Endereço IP, data/hora de acesso e eventos de segurança.',
              ]}
            />
            <p className="font-semibold text-navy-900">3.4 Dados de comunicação</p>
            <Lista
              itens={[
                'Mensagens e notificações enviadas via WhatsApp Cloud API (Meta) e lembretes de consulta, exclusivamente para comunicação de rotina autorizada.',
              ]}
            />
          </Secao>

          <Secao titulo="4. Bases legais para o tratamento">
            <p>
              O tratamento é realizado com fundamento no art. 7º e, para dados sensíveis de saúde, no
              art. 11 da LGPD, especialmente:
            </p>
            <Lista
              itens={[
                <>
                  <strong className="text-navy-900">Cumprimento de obrigação legal e regulatória</strong>{' '}
                  (prontuário, guarda de documentos de saúde — Resolução CFM nº 1.821/2007 e
                  legislação sanitária).
                </>,
                <>
                  <strong className="text-navy-900">Execução de contrato</strong> (prestação de serviços
                  da clínica ao paciente).
                </>,
                <>
                  <strong className="text-navy-900">Consentimento do titular</strong> (quando exigido,
                  especialmente para telemedicina e comunicações de marketing).
                </>,
                <>
                  <strong className="text-navy-900">Proteção da vida</strong> e{' '}
                  <strong className="text-navy-900">tutela da saúde</strong>, em caráter exclusivo e
                  coletivo (art. 11, II, “d” e “f”).
                </>,
              ]}
            />
          </Secao>

          <Secao titulo="5. Finalidade do tratamento">
            <Lista
              itens={[
                'Registrar e organizar agendamentos e atendimentos.',
                'Manter o prontuário eletrônico do paciente.',
                'Processar cobranças, faturamento e relatórios financeiros.',
                'Emitir lembretes de consulta e notificações operacionais.',
                'Viabilizar sessões de telemedicina com segurança.',
                'Garantir integridade, rastreabilidade e prevenção a fraudes por meio da trilha de auditoria.',
                'Cumprir obrigações legais e regulatórias.',
              ]}
            />
            <p className="font-semibold text-navy-900">
              Os dados de saúde não serão utilizados para finalidade de marketing.
            </p>
          </Secao>

          <Secao titulo="6. Compartilhamento de dados">
            <p>Os dados podem ser compartilhados, estritamente para as finalidades descritas, com:</p>
            <Lista
              itens={[
                'Profissionais de saúde e equipe autorizada da própria clínica (mediante perfis de acesso e controle por organização).',
                <>
                  Prestadores de infraestrutura (<strong className="text-navy-900">Supabase</strong> —
                  banco de dados; <strong className="text-navy-900">Vercel</strong> — hospedagem),
                  contratados com dever de sigilo e proteção de dados.
                </>,
                'Meta/WhatsApp, limitado aos dados necessários ao envio de notificações autorizadas.',
                'Autoridades públicas, mediante ordem judicial ou obrigação legal.',
              ]}
            />
            <p className="font-semibold text-navy-900">
              Não vendemos, alugamos ou compartilhamos dados pessoais com terceiros para fins
              comerciais.
            </p>
          </Secao>

          <Secao titulo="7. Segurança da informação">
            <p>Adotamos medidas técnicas e administrativas compatíveis com o estado da arte, incluindo:</p>
            <Lista
              itens={[
                <>
                  Isolamento total de dados entre clínicas (
                  <strong className="text-navy-900">multi-tenant com Row Level Security</strong> no banco
                  de dados).
                </>,
                'Senhas com hash irreversível (Argon2) e política de sessão expirável.',
                'Criptografia em trânsito (TLS/SSL) e em repouso para credenciais sensíveis (ex.: tokens de integração).',
                'Controle de acesso por papéis (RBAC) e trilha de auditoria de operações críticas.',
                'Logs de segurança sem exposição de segredos, senhas ou tokens.',
                'Validação de dados em servidor, prevenção a injeções SQL e verificação de assinaturas em webhooks.',
              ]}
            />
            <p>
              Nenhum sistema é 100% seguro; diante de um incidente de segurança, notificaremos o
              controlador e, quando aplicável, os titulares e a ANPD, nos prazos legais.
            </p>
          </Secao>

          <Secao titulo="8. Transferência internacional">
            <p>
              Os dados podem ser armazenados em infraestrutura fora do Brasil (provedores globais como
              Vercel e Supabase). Nesses casos, a transferência é realizada com garantias adequadas
              previstas nos artigos 33 a 36 da LGPD, mediante cláusulas contratuais de proteção com os
              parceiros.
            </p>
          </Secao>

          <Secao titulo="9. Retenção e eliminação">
            <Lista
              itens={[
                <>
                  <strong className="text-navy-900">Prontuário e documentos de saúde:</strong> mantidos
                  pelo prazo legal mínimo exigido pela legislação sanitária (10 anos a partir do último
                  atendimento, conforme normas do CFM/CFO).
                </>,
                <>
                  <strong className="text-navy-900">Dados operacionais e financeiros:</strong> pelos
                  prazos de prescrição civil e obrigações fiscais aplicáveis.
                </>,
                <>
                  <strong className="text-navy-900">Dados de sessão e logs de segurança:</strong> pelo
                  período necessário à segurança e investigação de incidentes.
                </>,
              ]}
            />
            <p>
              Findados os prazos, os dados são eliminados ou anonimizados de forma segura, exceto
              quando houver obrigação legal de conservação.
            </p>
          </Secao>

          <Secao titulo="10. Direitos do titular (art. 18 da LGPD)">
            <p>O titular pode, a qualquer tempo, mediante solicitação ao encarregado:</p>
            <ol className="list-decimal space-y-1 pl-5">
              {[
                'Confirmar a existência de tratamento.',
                'Acessar os dados.',
                'Corrigir dados incompletos, inexatos ou desatualizados.',
                'Anonimização, bloqueio ou eliminação de dados desnecessários ou excessivos.',
                'Portabilidade dos dados a outro fornecedor.',
                'Eliminação dos dados tratados com consentimento.',
                'Informação sobre compartilhamento.',
                'Revogação do consentimento.',
              ].map((d) => (
                <li key={d}>{d}</li>
              ))}
            </ol>
            <p className="font-semibold text-navy-900">
              Observação: em razão do sigilo médico, a solicitação de acesso a prontuário pode exigir
              verificação de identidade e, quando aplicável, autorização do próprio paciente ou
              representante legal.
            </p>
          </Secao>

          <Secao titulo="11. Uso por menores de idade">
            <p>
              O tratamento de dados de crianças e adolescentes observará o melhor interesse e, quando
              aplicável, o consentimento específico de ao menos um dos pais ou responsável legal,
              conforme art. 14 da LGPD.
            </p>
          </Secao>

          <Secao titulo="12. Telemedicina">
            <p>
              As sessões de telemedicina são conduzidas por plataforma segura, com{' '}
              <strong className="text-navy-900">gravação desabilitada por padrão</strong> — qualquer
              gravação dependerá de consentimento específico e registrado das partes envolvidas.
            </p>
          </Secao>

          <Secao titulo="13. Cookies">
            <p>
              O ClinicOS utiliza cookies estritamente necessários ao funcionamento (autenticação e
              segurança da sessão). Não utilizamos cookies de rastreamento publicitário sem
              consentimento.
            </p>
          </Secao>

          <Secao titulo="14. Alterações desta política">
            <p>
              Esta política pode ser atualizada para refletir mudanças legais, regulatórias ou
              funcionais. A data de “última atualização” será sempre indicada no topo do documento.
              Mudanças relevantes serão comunicadas aos contratantes por canais oficiais.
            </p>
          </Secao>

          <Secao titulo="15. Contato">
            <p>Para dúvidas, exercícios de direitos ou comunicação de incidentes:</p>
            <Lista
              itens={[
                'Encarregado (DPO): e-mail indicado nos canais oficiais do ClinicOS.',
                'Suporte ClinicOS: pelos canais oficiais de atendimento.',
              ]}
            />
          </Secao>
        </div>

        <div className="mt-8 rounded-3xl border border-mint-400 bg-mint-400/10 p-6 text-sm text-ink-500">
          <strong className="text-navy-900">Nota:</strong> este documento foi elaborado com base na
          LGPD e nas melhores práticas do setor, mas não substitui a análise de um advogado
          especializado. Recomenda-se validação jurídica antes da publicação, especialmente em relação
          aos prazos de guarda de prontuário e aos dados de contato do encarregado (obrigatório à
          ANPD).
        </div>

        <div className="mt-8 text-center">
          <Link
            href="/"
            className="inline-flex items-center gap-2 rounded-full bg-navy-900 px-6 py-3 text-sm font-semibold text-white hover:bg-navy-700"
          >
            ← Voltar ao início
          </Link>
        </div>
      </div>
    </div>
  );
}
