import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { closePool, db } from './index.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

async function main() {
  const isCompiled = path.basename(__dirname) === 'dist-server';
  const migrationsFolder = isCompiled
    ? path.resolve(__dirname, '../drizzle')
    : path.resolve(__dirname, '../../drizzle');

  console.log(`Running Drizzle migrations from ${migrationsFolder}...`);
  await migrate(db, { migrationsFolder });
  console.log('Migrations completed successfully.');
}

main()
  .catch((err) => {
    console.error('Migration failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
