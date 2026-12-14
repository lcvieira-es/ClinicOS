import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ArrowLeft, CheckCircle2, Package, XCircle } from 'lucide-react';
import { requirePlatformAdmin } from '@/lib/auth/guards';
import { getPlatformPermissions } from '@/lib/permissions';
import { getModuleCatalogItem, listPlansForModule } from '@/lib/platform/admin-queries';
import { PageHeader } from '@/components/ui/page-header';
import { Badge } from '@/components/ui/badge';
import { Card, CardBody, CardHeader } from '@/components/ui/card';

export const metadata = { title: 'Detalhe do módulo' };

export default async function PlatformModuleDetailPage({ params }: { params: Promise<{ key: string }> }) {
  const user = await requirePlatformAdmin();
  await getPlatformPermissions(user.id);
  const { key } = await params;
  const mod = await getModuleCatalogItem(user.id, key);
  if (!mod) notFound();
  const plans = await listPlansForModule(user.id, mod.key);

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Administração da plataforma"
        title={mod.name}
        description={mod.description ?? 'Módulo do catálogo ClinicOS.'}
        actions={<Link href="/admin/modulos" className="inline-flex h-9 items-center gap-2 rounded-xl border border-line px-3 text-xs font-semibold text-ink-700 hover:bg-surface-50"><ArrowLeft className="h-4 w-4" />Voltar</Link>}
      />

      <div className="grid gap-4 sm:grid-cols-3">
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Chave</p><p className="mt-1 font-mono text-sm font-semibold text-navy-900">{mod.key}</p></CardBody></Card>
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Categoria</p><p className="mt-1 text-sm font-semibold text-navy-900">{mod.category}</p></CardBody></Card>
        <Card><CardBody><p className="text-[11px] uppercase tracking-wide text-ink-400">Adoção</p><p className="mt-1 text-sm font-semibold text-navy-900">{mod.adoption} clínica(s)</p></CardBody></Card>
      </div>

      <Card>
        <CardHeader title="Disponibilidade em planos" description="Enterprise pode vir nativo; demais planos podem receber o módulo conforme contratação." />
        <CardBody className="space-y-2">
          {plans.map((p) => (
            <div key={p.id} className="flex items-center justify-between rounded-xl border border-line px-3 py-2">
              <div>
                <p className="text-sm font-medium text-navy-900">{p.name}</p>
                <p className="text-[11px] text-ink-400 font-mono">{p.slug}</p>
              </div>
              <div className="flex items-center gap-2">
                {p.included ? <Badge tone="mint">Incluído nativo</Badge> : <Badge tone="neutral">Disponível para aplicar</Badge>}
                {p.included ? <CheckCircle2 className="h-4 w-4 text-emerald-600" /> : <XCircle className="h-4 w-4 text-ink-300" />}
              </div>
            </div>
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Funcionalidades" description="Funcionalidades operacionais cadastradas para este módulo." />
        <CardBody>
          {mod.features.length === 0 ? (
            <p className="text-sm text-ink-500">Nenhuma funcionalidade cadastrada.</p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {mod.features.map((f) => (
                <div key={f.id} className="rounded-xl border border-line p-3">
                  <p className="text-sm font-semibold text-navy-900 flex items-center gap-2"><Package className="h-4 w-4 text-mint" />{f.name}</p>
                  {f.description ? <p className="mt-1 text-xs text-ink-500">{f.description}</p> : null}
                </div>
              ))}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
