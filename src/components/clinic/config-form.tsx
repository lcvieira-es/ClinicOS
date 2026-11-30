'use client';

import { Button } from '@/components/ui/button';
import { Field, Input, Select, Textarea } from '@/components/ui/input';
export type ConfigAction = (formData: FormData) => Promise<void>;

export type FieldConfig =
  | { name: string; label: string; type?: string; required?: boolean; defaultValue?: string; placeholder?: string; hint?: string; span?: 1 | 2; step?: string; min?: string; max?: string }
  | { name: string; label: string; kind: 'select'; options: Array<[string, string]>; defaultValue?: string; span?: 1 | 2; hint?: string }
  | { name: string; label: string; kind: 'textarea'; defaultValue?: string; span?: 1 | 2 }
  | { name: string; label: string; kind: 'checkbox'; span?: 1 | 2 };

export function ConfigForm({
  action,
  fields,
  submitLabel,
  hidden,
}: {
  action: ConfigAction;
  fields: FieldConfig[];
  submitLabel: string;
  hidden?: Array<{ name: string; value: string }>;
}) {
  return (
    <form action={action} className="grid gap-4 sm:grid-cols-2">
      {hidden?.map((h) => <input key={h.name} type="hidden" name={h.name} value={h.value} />)}
      {fields.map((f) => {
        const span = 'span' in f && f.span === 2 ? 'sm:col-span-2' : '';
        if ('kind' in f && f.kind === 'select') {
          return (
            <div key={f.name} className={span}>
              <Field label={f.label} htmlFor={f.name} hint={f.hint}>
                <Select id={f.name} name={f.name} defaultValue={f.defaultValue ?? ''}>
                  {f.options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                </Select>
              </Field>
            </div>
          );
        }
        if ('kind' in f && f.kind === 'textarea') {
          return (
            <div key={f.name} className={span}>
              <Field label={f.label} htmlFor={f.name}>
                <Textarea id={f.name} name={f.name} defaultValue={f.defaultValue} />
              </Field>
            </div>
          );
        }
        if ('kind' in f && f.kind === 'checkbox') {
          return (
            <label key={f.name} className={`flex items-center gap-2 self-end pb-2 text-[15px] ${span}`}>
              <input type="checkbox" name={f.name} className="h-4 w-4 accent-navy-900" /> {f.label}
            </label>
          );
        }
        return (
          <div key={f.name} className={span}>
            <Field label={f.label} htmlFor={f.name} hint={'hint' in f ? f.hint : undefined}>
              <Input
                id={f.name}
                name={f.name}
                type={f.type ?? 'text'}
                required={f.required}
                defaultValue={f.defaultValue}
                placeholder={f.placeholder}
                step={f.type === 'number' ? (f.step ?? 'any') : undefined}
                min={f.min}
                max={f.max}
              />
            </Field>
          </div>
        );
      })}
      <div className="sm:col-span-2"><Button type="submit">{submitLabel}</Button></div>
    </form>
  );
}
