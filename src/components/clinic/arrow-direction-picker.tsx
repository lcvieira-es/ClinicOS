'use client';

import {
  ArrowDown,
  ArrowDownLeft,
  ArrowDownRight,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
} from 'lucide-react';
import { useState } from 'react';

export const ARROW_OPTIONS = [
  { value: 'up-left', label: 'Diagonal superior esquerda', Icon: ArrowUpLeft },
  { value: 'up', label: 'Para cima', Icon: ArrowUp },
  { value: 'up-right', label: 'Diagonal superior direita', Icon: ArrowUpRight },
  { value: 'left', label: 'Esquerda', Icon: ArrowLeft },
  { value: 'right', label: 'Direita', Icon: ArrowRight },
  { value: 'down-left', label: 'Diagonal inferior esquerda', Icon: ArrowDownLeft },
  { value: 'down', label: 'Para baixo', Icon: ArrowDown },
  { value: 'down-right', label: 'Diagonal inferior direita', Icon: ArrowDownRight },
] as const;

export type ArrowDirection = (typeof ARROW_OPTIONS)[number]['value'];

export function ArrowDirectionPicker({
  name = 'arrowDirection',
  defaultValue,
}: {
  name?: string;
  defaultValue?: string | null;
}) {
  const [selected, setSelected] = useState<string>(defaultValue ?? '');

  return (
    <div className="space-y-2">
      <p className="text-[14px] font-bold text-navy-900">Direção da seta no painel</p>
      <p className="text-[13px] text-ink-500">
        Selecione uma posição para indicar o trajeto até o consultório.
      </p>
      <input type="hidden" name={name} value={selected} />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ARROW_OPTIONS.map(({ value, label, Icon }) => {
          const checked = selected === value;
          return (
            <label
              key={value}
              className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-semibold transition ${
                checked
                  ? 'border-mint-400 bg-mint-400/10 text-navy-900'
                  : 'border-line bg-white text-ink-600 hover:border-mint-400/60'
              }`}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => setSelected(checked ? '' : value)}
                className="h-4 w-4 accent-mint-400"
              />
              <Icon className="h-4 w-4 text-mint-600" aria-hidden="true" />
              <span>{label}</span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

export function ArrowDirectionIcon({
  direction,
  className,
}: {
  direction?: string | null;
  className?: string;
}) {
  const found = ARROW_OPTIONS.find((o) => o.value === direction);
  if (!found) return null;
  const Icon = found.Icon;
  return <Icon className={className} aria-label={found.label} />;
}
