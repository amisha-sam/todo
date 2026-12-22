import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(__dirname, '../..');

function parseBool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function parsePort(value, fallback) {
  const port = Number.parseInt(value ?? '', 10);
  return Number.isInteger(port) && port > 0 && port < 65536 ? port : fallback;
}

export function loadConfig(env = process.env) {
  return {
    port: parsePort(env.PORT, 3000),
    host: env.HOST || '0.0.0.0',
    dbPath: env.DB_PATH || path.join(repoRoot, 'data', 'todo.db'),
    schemaPath: env.SCHEMA_PATH || path.join(repoRoot, 'db', 'schema.sql'),
    frontendDir: env.FRONTEND_DIR || path.join(repoRoot, 'frontend'),
    serveFrontend: parseBool(env.SERVE_FRONTEND, true),
    allowedOrigin: env.ALLOWED_ORIGIN || '',
    maxBodyBytes: 64 * 1024,
  };
}
