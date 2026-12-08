import { requireClinicUser } from '@/lib/auth/guards';
import { hasPermission } from '@/lib/permissions';
import { withTenant } from '@/lib/db';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function csvEscape(value: unknown): string {
  const s = value == null ? '' : String(value);
  if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

function toCsv(headers: string[], rows: Array<Record<string, unknown>>): string {
  const bom = '\uFEFF';
  const lines = [headers.join(';')];
  for (const row of rows) {
    lines.push(headers.map((h) => csvEscape(row[h])).join(';'));
  }
  return bom + lines.join('\n');
}

export async function GET(request: Request) {
  const user = await requireClinicUser();
  const canView = await hasPermission(user.id, user.activeClinicId, 'estoque:view');
  const canReport = await hasPermission(user.id, user.activeClinicId, 'estoque:reports');
  if (!canView && !canReport) {
    return Response.json({ error: 'Sem permissão.' }, { status: 403 });
  }

  const url = new URL(request.url);
  const type = url.searchParams.get('type') === 'movements' ? 'movements' : 'items';

  const data = await withTenant({ userId: user.id, clinicId: user.activeClinicId }, async (tx) => {
    if (type === 'movements') {
      const rows = await tx.query<Record<string, unknown>>(
        `select to_char(m.created_at at time zone 'America/Sao_Paulo', 'DD/MM/YYYY HH24:MI') as data,
                i.name as item, m.type::text as tipo, m.quantity::text as quantidade,
                m.balance_before::text as saldo_antes, m.balance_after::text as saldo_depois,
                l.name as local, m.reason as motivo, m.reference as referencia,
                u.full_name as usuario
           from inventory_movements m
           join inventory_items i on i.id = m.item_id and i.clinic_id = m.clinic_id
           left join inventory_locations l on l.id = m.location_id and l.clinic_id = m.clinic_id
           left join users u on u.id = m.performed_by
          where m.clinic_id = $1
          order by m.created_at desc
          limit 2000`,
        [user.activeClinicId],
      );
      return { filename: 'estoque-movimentacoes.csv', headers: ['data','item','tipo','quantidade','saldo_antes','saldo_depois','local','motivo','referencia','usuario'], rows };
    }

    const rows = await tx.query<Record<string, unknown>>(
      `select i.name as item, coalesce(c.name,i.category) as categoria, i.sku, i.internal_code as codigo_interno, i.gtin,
              i.quantity::text as quantidade, i.minimum_quantity::text as minimo, i.maximum_quantity::text as maximo,
              i.unit_of_measure as unidade, i.unit_cost::text as custo_unitario, i.sale_price::text as preco_venda,
              coalesce(s.name,i.supplier) as fornecedor, i.batch as lote, to_char(i.expires_at,'DD/MM/YYYY') as validade,
              case when i.is_active then 'ativo' else 'inativo' end as status
         from inventory_items i
         left join inventory_categories c on c.id = i.category_id and c.clinic_id = i.clinic_id
         left join inventory_suppliers s on s.id = i.supplier_id and s.clinic_id = i.clinic_id
        where i.clinic_id = $1 and i.deleted_at is null
        order by i.name`,
      [user.activeClinicId],
    );
    return { filename: 'estoque-itens.csv', headers: ['item','categoria','sku','codigo_interno','gtin','quantidade','minimo','maximo','unidade','custo_unitario','preco_venda','fornecedor','lote','validade','status'], rows };
  });

  return new Response(toCsv(data.headers, data.rows), {
    status: 200,
    headers: {
      'content-type': 'text/csv; charset=utf-8',
      'content-disposition': `attachment; filename="${data.filename}"`,
      'cache-control': 'no-store',
    },
  });
}
