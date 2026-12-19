import { defineConfig } from 'drizzle-kit';
import * as dotenv from 'dotenv';

dotenv.config();

const databaseUrl = process.env['DATABASE_URL']?.trim();
const sqlHost = process.env['SQL_HOST']?.trim();
const sqlPortRaw = process.env['SQL_PORT']?.trim();
const sqlPort = sqlPortRaw ? Number(sqlPortRaw) : undefined;
const sqlDbName = process.env['SQL_DB_NAME']?.trim();
const user = process.env['SQL_ADMIN_USER']?.trim() || process.env['SQL_USER']?.trim();
const password = process.env['SQL_ADMIN_PASSWORD']?.trim() || process.env['SQL_PASSWORD']?.trim();
const envSsl = (process.env['DB_SSL'] ?? '').trim().toLowerCase();
const ssl =
  envSsl === 'true' || envSsl === '1' || envSsl === 'require'
    ? { rejectUnauthorized: false }
    : envSsl === 'verify-full'
      ? { rejectUnauthorized: true }
      : false;

const isGenerateCommand = process.argv.includes('generate');

if (!isGenerateCommand && !databaseUrl) {
  if (!sqlHost) throw new Error('DATABASE_URL or SQL_HOST must be set in environment variables.');
  if (!sqlDbName) throw new Error('DATABASE_URL or SQL_DB_NAME must be set in environment variables.');
  if (!user) throw new Error('DATABASE_URL or SQL_ADMIN_USER/SQL_USER must be set in environment variables.');
  if (!password) throw new Error('DATABASE_URL or SQL_ADMIN_PASSWORD/SQL_PASSWORD must be set in environment variables.');
}

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'postgresql',
  schemaFilter: ['public'],
  dbCredentials: databaseUrl
    ? { url: databaseUrl }
    : {
        host: sqlHost ?? '',
        ...(sqlPort && Number.isInteger(sqlPort) ? { port: sqlPort } : {}),
        user: user ?? '',
        password: password ?? '',
        database: sqlDbName ?? '',
        ssl,
      },
  verbose: true,
});

