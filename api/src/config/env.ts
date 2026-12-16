import { z } from 'zod'

const schema = z.object({
  DATABASE_URL: z.string().default(''),
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  JWT_SECRET: z.string().default('dev-secret'),
  AI_MODE: z.enum(['fake', 'openai']).default('fake'),
  OPENAI_API_KEY: z.string().default(''),
  TRIAGE_INTERVAL_MS: z.coerce.number().default(2000),
  UPLOAD_DIR: z.string().default('/tmp/balcao/uploads'),
  CORS_ORIGIN: z.string().default('http://localhost:5173'),
})

export const env = schema.parse(process.env)
