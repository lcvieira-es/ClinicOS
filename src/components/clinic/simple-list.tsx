import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { PageHeader } from '@/components/ui/page-header';
import { Table, TableEmpty, TableShell, Td, Th } from '@/components/ui/table';
import type { ReactNode } from 'react';

export function SimpleListPage({
  eyebrow,
  title,
  description,
  columns,
  rows,
  emptyMessage,
  newHref,
  newLabel,
  msg,
  erro,
  filters,
  footer,
}: {
  eyebrow: string;
  title: string;
  description: string;
  columns: string[];
  rows: ReactNode[][];
  emptyMessage: string;
  newHref?: string;
  newLabel?: string;
  msg?: string;
  erro?: string;
  filters?: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="animate-fade space-y-5">
      <PageHeader
        eyebrow={eyebrow}
        title={title}
        description={description}
        actions={newHref ? (
          <Link href={newHref} className="inline-flex items-center gap-2 rounded-xl bg-navy-900 px-4 py-2 text-[15px] font-bold text-white transition hover:bg-navy-800">
            {newLabel ?? 'Novo'}
          </Link>
        ) : null}
      />
      {msg ? <Alert variant="success">{decodeURIComponent(msg)}</Alert> : null}
      {erro ? <Alert variant="danger">{decodeURIComponent(erro)}</Alert> : null}
      {filters}
      <div className="space-y-3">
        <TableShell>
          <Table>
            <thead><tr>{columns.map((c) => <Th key={c}>{c}</Th>)}</tr></thead>
            <tbody>
              {rows.length === 0 ? (
                <TableEmpty colSpan={columns.length}>{emptyMessage}</TableEmpty>
              ) : rows.map((cells, i) => (
                <tr key={i}>{cells.map((cell, j) => <Td key={j}>{cell}</Td>)}</tr>
              ))}
            </tbody>
          </Table>
        </TableShell>
        {footer}
      </div>
    </div>
  );
}
