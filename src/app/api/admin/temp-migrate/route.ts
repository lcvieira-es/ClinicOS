import { NextResponse } from 'next/server';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { Pool } from 'pg';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

const SECRET = 'e30f5677ce8514a4ef416b11006ca0ab0b1ce4c8911e8966';
const FILES = ['033_chamador_room_arrow.sql'];

export async function POST(request: Request) {
  const header = request.headers.get('x-migrate-secret');
  if (header !== SECRET) {
    return NextResponse.json({ error: 'unauthorized' }, { status: 401 });
  }

  const raw =
    process.env.APP_DATABASE_URL ??
    process.env.DATABASE_URL ??
    process.env.POSTGRES_URL_NON_POOLING ??
    process.env.POSTGRES_URL;
  if (!raw) {
    return NextResponse.json({ error: 'no database url' }, { status: 500 });
  }

  const connectionString = raw
    .replace(/[?&]sslmode=[^&]*/gi, (m) => (m.startsWith('?') ? '?' : ''))
    .replace(/\?$/, '');
  const ssl = { rejectUnauthorized: false };
  const pool = new Pool({ connectionString, max: 1, ssl });
  const applied: string[] = [];
  try {
    const client = await pool.connect();
    try {
      await client.query(`set timezone to 'America/Sao_Paulo'`);
      for (const file of FILES) {
        const sql = await readFile(path.join(process.cwd(), 'db', 'migrations', file), 'utf8');
        await client.query(sql);
        applied.push(file);
      }
      const version = await client.query(
        `select version from schema_migrations order by version desc limit 1`,
      );
      return NextResponse.json({
        ok: true,
        applied,
        schemaVersion: version.rows[0]?.version ?? null,
      });
    } finally {
      client.release();
    }
  } catch (error) {
    return NextResponse.json(
      { ok: false, applied, error: error instanceof Error ? error.message : String(error) },
      { status: 500 },
    );
  } finally {
    await pool.end();
  }
}
