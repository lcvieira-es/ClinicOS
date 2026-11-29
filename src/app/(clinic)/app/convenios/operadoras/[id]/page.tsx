import type { Metadata } from 'next';
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { Alert } from '@/components/ui/alert';
import { Badge, StatusBadge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { InsurerForm } from '@/components/clinic/insurer-form';
import { AddressForm, ContactForm, DocumentUploadForm } from '@/components/clinic/insurer-subforms';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import {
  getInsurer,
  listInsurerAddresses,
  listInsurerContacts,
  listInsurerDocuments,
} from '@/lib/clinic/convenios-data';
import { notFound } from 'next/navigation';

export const metadata: Metadata = { title: 'Detalhes da operadora · Convênios · ClinicOS' };

export default async function OperadoraDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const { id } = await params;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const insurer = await getInsurer(ctx, id);
  if (!insurer) notFound();
  const [addresses, contacts, documents] = await Promise.all([
    listInsurerAddresses(ctx, id),
    listInsurerContacts(ctx, id),
    listInsurerDocuments(ctx, id),
  ]);
  const canEdit = access.permissions.has('convenios:operadoras');

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Convênios · Operadoras"
        title={insurer.name}
        description={`Código ${insurer.code} · ${insurer.entity_type}`}
        actions={<Link href="/app/convenios/operadoras" className="inline-flex items-center gap-2 rounded-xl border border-line bg-white px-4 py-2 text-[15px] font-bold text-navy-900 hover:bg-sky-50"><ArrowLeft className="h-4 w-4" /> Voltar</Link>}
      />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}

      <div className="flex flex-wrap gap-2">
        <Badge tone="navy">{insurer.cnpj ?? 'Sem CNPJ'}</Badge>
        {insurer.ans_registration ? <Badge tone="info">ANS {insurer.ans_registration}</Badge> : null}
        <StatusBadge status={insurer.status} />
      </div>

      {canEdit ? (
        <Card>
          <CardHeader title="Identificação" description="Altere os dados cadastrais da operadora" />
          <CardBody><InsurerForm action="update" insurer={{
            id: insurer.id, name: insurer.name, legal_name: insurer.legal_name,
            trade_name: insurer.trade_name, cnpj: insurer.cnpj,
            ans_registration: insurer.ans_registration, entity_type: insurer.entity_type,
            category: insurer.category, segment: insurer.segment, website: insurer.website,
            notes: (insurer as { notes?: string | null }).notes ?? null,
          }} /></CardBody>
        </Card>
      ) : null}

      <Card>
        <CardHeader title="Endereços" description={`${addresses.length} endereço(s) cadastrado(s)`} />
        <CardBody>
          <TableShell>
            <Table>
              <thead><tr><Th>Tipo</Th><Th>CEP</Th><Th>Logradouro</Th><Th>Município/UF</Th></tr></thead>
              <tbody>
                {addresses.length === 0 ? <TableEmpty colSpan={4}>Nenhum endereço cadastrado.</TableEmpty> : addresses.map((a) => (
                  <tr key={String(a.id)}>
                    <Td>{String(a.kind)}</Td><Td className="font-mono text-[13px]">{String(a.cep ?? '—')}</Td>
                    <Td>{String(a.street ?? '—')}, {String(a.number ?? '')}</Td>
                    <Td>{String(a.city ?? '—')}/{String(a.state ?? '')}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
          {canEdit ? <div className="mt-4"><AddressForm insurerId={id} /></div> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Contatos" description={`${contacts.length} contato(s)`} />
        <CardBody>
          <TableShell>
            <Table>
              <thead><tr><Th>Nome</Th><Th>Departamento</Th><Th>Telefone</Th><Th>E-mail</Th><Th>Principal</Th></tr></thead>
              <tbody>
                {contacts.length === 0 ? <TableEmpty colSpan={5}>Nenhum contato cadastrado.</TableEmpty> : contacts.map((c) => (
                  <tr key={String(c.id)}>
                    <Td>{String(c.name)}</Td><Td>{String(c.department ?? '—')}</Td>
                    <Td>{String(c.phone ?? '—')}</Td><Td>{String(c.email ?? '—')}</Td>
                    <Td>{c.is_primary ? <Badge tone="mint">Sim</Badge> : '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
          {canEdit ? <div className="mt-4"><ContactForm insurerId={id} /></div> : null}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Documentação" description={`${documents.length} documento(s) · acesso restrito`} />
        <CardBody>
          <TableShell>
            <Table>
              <thead><tr><Th>Nome</Th><Th>Categoria</Th><Th>Versão</Th><Th>Validade</Th><Th>Arquivo</Th></tr></thead>
              <tbody>
                {documents.length === 0 ? <TableEmpty colSpan={5}>Nenhum documento anexado.</TableEmpty> : documents.map((d) => (
                  <tr key={String(d.id)}>
                    <Td>{String(d.name)}</Td><Td>{String(d.category)}</Td>
                    <Td>v{String(d.version)}</Td><Td>{String(d.expires_at ?? '—')}</Td>
                    <Td>{d.has_content ? <a href={`/api/convenios/documentos/${String(d.id)}`} className="font-semibold text-navy-900 hover:underline">Baixar</a> : '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
          {canEdit ? <div className="mt-4"><DocumentUploadForm insurerId={id} /></div> : null}
        </CardBody>
      </Card>
    </div>
  );
}
