import Link from 'next/link';
import { Button } from '@/components/ui/button';
import { Card, CardBody, CardHeader } from '@/components/ui/card';
import { Field, Input, Textarea } from '@/components/ui/input';
import { saveSpecialtyAction } from '@/lib/clinic/actions/chamador';

export function SpecialtyForm({
  mode,
  specialty,
}: {
  mode: 'create' | 'edit';
  specialty?: { id: string; name: string; content: string | null };
}) {
  return (
    <form action={saveSpecialtyAction} className="space-y-5">
      {mode === 'edit' && specialty ? (
        <input type="hidden" name="id" value={specialty.id} />
      ) : null}
      <Card>
        <CardHeader
          title="Dados da especialidade"
          description="O conteúdo é exibido na tela de detalhes do chamador."
        />
        <CardBody className="grid gap-4">
          <Field label="Nome *" htmlFor="name" hint="Ex.: Clínica Médica, Medicina do Trabalho.">
            <Input
              id="name"
              name="name"
              required
              minLength={2}
              maxLength={120}
              defaultValue={specialty?.name ?? ''}
              placeholder="Clínica Médica"
            />
          </Field>
          <Field label="Conteúdo" htmlFor="content" hint="Descrição da especialidade (até 4000 caracteres).">
            <Textarea
              id="content"
              name="content"
              rows={8}
              maxLength={4000}
              defaultValue={specialty?.content ?? ''}
              placeholder="Descreva o escopo desta especialidade, horários de atendimento e orientações para a chamada dos pacientes."
            />
          </Field>
        </CardBody>
      </Card>
      <div className="flex items-center justify-end gap-3">
        <Link
          href="/app/chamador/especialidades"
          className="inline-flex h-10 items-center rounded-xl border border-line bg-white px-4 text-sm font-semibold text-ink-700 hover:bg-sky-25"
        >
          Cancelar
        </Link>
        <Button type="submit">
          {mode === 'create' ? 'Cadastrar especialidade' : 'Salvar alterações'}
        </Button>
      </div>
    </form>
  );
}
