import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { withTenant } from '@/lib/db';
import { listInsurerOptions } from '@/lib/clinic/convenios-data';
import { ConfigForm } from '@/components/clinic/config-form';
import { uploadInsurerDocumentAction } from '@/lib/clinic/actions/convenios-admin';

export const metadata: Metadata = { title: 'Documentos · Convênios · ClinicOS' };

export default async function DocumentosPage({
  searchParams,
}: {
  searchParams: Promise<{ msg?: string; erro?: string }>;
}) {
  const access = await requireModule('convenios');
  if (!access.allowed) return <AccessRestricted homeHref="/app/painel" homeLabel="Voltar ao painel" />;
  const sp = await searchParams;
  const ctx = { userId: access.user.id, clinicId: access.user.activeClinicId };
  const [docs, insurers] = await Promise.all([
    withTenant(ctx, (tx) =>
      tx.query(
        `select d.id, d.name, d.category, d.file_name, d.mime_type, d.version,
                d.issued_at::text as issued_at, d.expires_at::text as expires_at,
                d.created_at::text as created_at, i.name as insurer_name,
                (d.content is not null) as has_content
           from insurer_documents d left join insurers i on i.id = d.insurer_id
          order by d.created_at desc limit 300`,
      ),
    ),
    listInsurerOptions(ctx, false),
  ]);
  const canManage = access.permissions.has('convenios:documentos');

  return (
    <div className="animate-fade space-y-5">
      <PageHeader eyebrow="Convênios" title="Documentos" description="Contratos, aditivos e comprovantes com acesso restrito por permissão." />
      {sp.msg ? <Alert variant="success">{decodeURIComponent(sp.msg)}</Alert> : null}
      {sp.erro ? <Alert variant="danger">{decodeURIComponent(sp.erro)}</Alert> : null}
      <Alert variant="info">Todos os arquivos são armazenados no banco da clínica e servidos apenas a usuários com a permissão <strong>convenios:documentos</strong>. Nunca são expostos publicamente.</Alert>

      <Card>
        <CardHeader title="Arquivos armazenados" description={`${docs.length} documento(s)`} />
        <CardBody>
          <TableShell>
            <Table>
              <thead><tr><Th>Documento</Th><Th>Operadora</Th><Th>Categoria</Th><Th>Versão</Th><Th>Validade</Th><Th>Arquivo</Th></tr></thead>
              <tbody>
                {docs.length === 0 ? <TableEmpty colSpan={6}>Nenhum documento armazenado.</TableEmpty> : docs.map((d) => (
                  <tr key={String(d.id)}>
                    <Td className="font-semibold text-navy-900">{String(d.name)}</Td>
                    <Td>{String(d.insurer_name ?? '—')}</Td>
                    <Td><Badge tone="navy">{String(d.category)}</Badge></Td>
                    <Td>v{String(d.version)}</Td>
                    <Td>{String(d.expires_at ?? '—')}</Td>
                    <Td>{d.has_content ? <a href={`/api/convenios/documentos/${String(d.id)}`} className="font-semibold text-navy-900 hover:underline">Baixar</a> : '—'}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </TableShell>
          {canManage ? (
            <div className="mt-4 border-t border-line pt-4">
              <h3 className="mb-3 text-[16px] font-bold text-navy-900">Armazenar documento</h3>
              <form action={uploadInsurerDocumentAction} encType="multipart/form-data" className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label htmlFor="d-insurer" className="text-[13px] font-bold text-ink-600">Operadora</label>
                  <select id="d-insurer" name="insurerId" className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-[15px]" required>
                    <option value="">Selecione</option>
                    {insurers.map((i) => <option key={i.id} value={i.id}>{i.name}</option>)}
                  </select>
                </div>
                {ConfigFormFields()}
                <div className="sm:col-span-2"><button type="submit" className="rounded-xl bg-navy-900 px-5 py-2.5 text-[15px] font-bold text-white hover:bg-navy-800">Armazenar</button></div>
              </form>
            </div>
          ) : null}
        </CardBody>
      </Card>
    </div>
  );
}

function ConfigFormFields() {
  return (
    <>
      <div>
        <label htmlFor="d-name" className="text-[13px] font-bold text-ink-600">Nome do documento</label>
        <input id="d-name" name="name" className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-[15px]" required />
      </div>
      <div>
        <label htmlFor="d-category" className="text-[13px] font-bold text-ink-600">Categoria</label>
        <select id="d-category" name="category" className="mt-1 h-11 w-full rounded-xl border border-line bg-white px-3 text-[15px]">
          <option value="contrato">Contrato</option><option value="aditivo">Aditivo</option>
          <option value="comprovante_cadastral">Comprovante cadastral</option><option value="registro_ans">Registro ANS</option>
          <option value="tabela_precos">Tabela de preços</option><option value="manual_faturamento">Manual de faturamento</option>
          <option value="manual_autorizacao">Manual de autorização</option><option value="outro">Outro</option>
        </select>
      </div>
      <div><label htmlFor="d-issued" className="text-[13px] font-bold text-ink-600">Emissão</label><input id="d-issued" name="issuedAt" type="date" className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-[15px]" /></div>
      <div><label htmlFor="d-expires" className="text-[13px] font-bold text-ink-600">Validade</label><input id="d-expires" name="expiresAt" type="date" className="mt-1 h-11 w-full rounded-xl border border-line px-3 text-[15px]" /></div>
      <div className="sm:col-span-2"><label htmlFor="d-file" className="text-[13px] font-bold text-ink-600">Arquivo (máx. 8 MB)</label><input id="d-file" name="file" type="file" className="mt-1 block w-full text-[15px]" required /></div>
    </>
  );
}
