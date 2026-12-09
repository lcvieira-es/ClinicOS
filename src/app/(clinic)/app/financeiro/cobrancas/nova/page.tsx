import type { Metadata } from 'next';
import { Alert } from '@/components/ui/alert';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { PageHeader } from '@/components/ui/page-header';
import { ButtonLink } from '@/components/ui/button';
import { Field, Input, Select } from '@/components/ui/input';
import { ArrowLeft, Plus, QrCode } from 'lucide-react';
import { requireModule } from '@/lib/clinic/module-guard';
import { AccessRestricted } from '@/components/feedback/access-restricted';
import { listChargeOptions } from '@/lib/clinic/payments';
import { createChargeAction } from '@/lib/clinic/actions/payments';
import { mockFeeHint } from '@/lib/clinic/payments/mock';

export const metadata: Metadata = { title: 'Nova cobrança · Financeiro · ClinicOS' };

export const dynamic = 'force-dynamic';

export default async function NewChargePage() {
  const access = await requireModule('financeiro');
  if (!access.allowed || !access.permissions.has('financeiro:view')) {
    return <AccessRestricted homeHref="/app/financeiro" homeLabel="Voltar" />;
  }
  const canManage = access.permissions.has('financeiro:cobrancas');
  const { titles, patients } = await listChargeOptions(access.user.id, access.user.activeClinicId);

  if (!canManage) {
    return (
      <div className="animate-fade">
        <Card>
          <CardBody className="py-12 text-center">
            <p className="text-sm text-ink-500">Sem permissão para criar cobranças.</p>
            <div className="mt-4 flex justify-center gap-2">
              <ButtonLink href="/app/financeiro" variant="outline" size="sm">
                Voltar para o Financeiro
              </ButtonLink>
            </div>
          </CardBody>
        </Card>
      </div>
    );
  }

  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow="Financeiro"
        title="Nova cobrança"
        description="Cobrança Pix (QR Code) ou cartão de crédito sobre um título em aberto."
        actions={
          <div className="flex gap-2">
            <ButtonLink href="/app/financeiro/cobrancas" variant="outline" size="sm">
              <ArrowLeft className="h-3.5 w-3.5" />
              Cobranças
            </ButtonLink>
          </div>
        }
      />

      <Card>
        <CardHeader
          title="Cobrança"
          description="O pagamento confirmado baixa o título vinculado e registra a taxa do gateway como despesa."
        />
        <CardBody>
          <form action={createChargeAction} className="grid gap-4 md:grid-cols-2">
            <Field label="Meio de pagamento *" htmlFor="method">
              <Select id="method" name="method" defaultValue="pix" required>
                <option value="pix">Pix</option>
                <option value="cartao_credito">Cartão de crédito</option>
              </Select>
            </Field>
            <Field label="Valor (R$) *" htmlFor="amount">
              <Input id="amount" name="amount" inputMode="decimal" required placeholder="150,00" />
            </Field>
            <Field label="Descrição" htmlFor="description" className="md:col-span-2">
              <Input id="description" name="description" placeholder="Ex.: Troca de pacote avulso" />
            </Field>
            <Field label="Título em aberto (opcional)" htmlFor="transactionId" className="md:col-span-2">
              <Select id="transactionId" name="transactionId" defaultValue="">
                <option value="">— Sem vínculo direto —</option>
                {titles.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Paciente (opcional)" htmlFor="patientId" className="md:col-span-2">
              <Select id="patientId" name="patientId" defaultValue="">
                <option value="">— Geral —</option>
                {patients.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.full_name}
                  </option>
                ))}
              </Select>
            </Field>
            <input type="hidden" name="idempotencyKey" value={crypto.randomUUID()} />
            <div className="flex justify-end md:col-span-2">
              <button
                type="submit"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-navy-900 px-4 text-sm font-semibold text-white transition hover:bg-navy-800"
              >
                <Plus className="h-4 w-4" /> Criar cobrança
              </button>
            </div>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="Taxas (provedor mock)"
          description="A taxa é descontada do valor recebido e lançada como despesa automaticamente no recebimento."
        />
        <CardBody className="text-xs text-ink-600">
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 font-semibold text-navy-900">
              <QrCode className="h-3.5 w-3.5" /> Pix — {mockFeeHint('pix')}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 font-semibold text-navy-900">
              <QrCode className="h-3.5 w-3.5" /> Cartão — {mockFeeHint('cartao_credito')}
            </span>
          </div>
        </CardBody>
      </Card>
    </div>
  );
}
