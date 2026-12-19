import 'dotenv/config';
import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool, type PoolConfig } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

function buildSslConfig(connectionString?: string): PoolConfig['ssl'] {
  const envSsl = (process.env['DB_SSL'] ?? '').trim().toLowerCase();
  if (envSsl === 'false' || envSsl === '0' || envSsl === 'disable') {
    return false;
  }
  if (
    envSsl === 'true' ||
    envSsl === '1' ||
    envSsl === 'require' ||
    (connectionString && /sslmode=(require|verify-ca|verify-full)/i.test(connectionString))
  ) {
    return { rejectUnauthorized: envSsl === 'verify-full' };
  }
  return undefined;
}

function isLocalhostValue(value: string | undefined): boolean {
  if (!value) return false;
  return /(^|\/\/|@)(localhost|127\.0\.0\.1|::1)([:/?#]|$)/i.test(value.trim());
}

function buildPoolConfig(): PoolConfig {
  const isProd = process.env['NODE_ENV'] === 'production';
  const databaseUrl = process.env['DATABASE_URL']?.trim();

  if (databaseUrl) {
    if (isProd && isLocalhostValue(databaseUrl)) {
      console.error(
        'WARNING: DATABASE_URL points to localhost in production. Configure Cloud SQL Unix socket or a remote PostgreSQL host.',
      );
    }
    return {
      connectionString: databaseUrl,
      ssl: buildSslConfig(databaseUrl),
      max: Number(process.env['DB_POOL_MAX']) || 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 15000,
    };
  }

  const host = process.env['SQL_HOST']?.trim();
  if (isProd && isLocalhostValue(host)) {
    console.error(
      'WARNING: SQL_HOST points to localhost in production. Configure a Cloud SQL Unix socket (/cloudsql/PROJECT:REGION:INSTANCE) or a remote PostgreSQL host.',
    );
  }

  const isUnixSocket = Boolean(host && host.startsWith('/'));
  const portRaw = process.env['SQL_PORT']?.trim();
  const port = !isUnixSocket && portRaw ? Number(portRaw) : undefined;

  return {
    host,
    port: port && Number.isInteger(port) ? port : undefined,
    user: process.env['SQL_USER'],
    password: process.env['SQL_PASSWORD'],
    database: process.env['SQL_DB_NAME'],
    ssl: isUnixSocket ? false : buildSslConfig(),
    max: Number(process.env['DB_POOL_MAX']) || 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 15000,
  };
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool(buildPoolConfig());

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle SQL pool client:', err);
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

export async function checkDatabaseHealth(): Promise<boolean> {
  const client = await pool.connect();
  try {
    await client.query('SELECT 1');
    return true;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (global._postgresPool) {
    await global._postgresPool.end();
    global._postgresPool = undefined;
  }
}

