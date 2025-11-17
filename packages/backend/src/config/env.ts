import { z } from 'zod';
import dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.string().default('3001'),
  FRONTEND_URL: z.string().default('http://localhost:5173'),
  LOG_LEVEL: z.string().default('info'),

  // Library tools configuration
  LIBRARY_TOOLS_PATH: z.string().optional(),

  // Optional library service API keys
  PRIMO_API_KEY: z.string().optional(),
  PRIMO_VID: z.string().optional(),
  PRIMO_BASE_URL: z.string().optional(),
  PRIMO_SCOPE: z.string().optional(),

  OPENALEX_EMAIL: z.string().optional(),

  OCLC_CLIENT_ID: z.string().optional(),
  OCLC_CLIENT_SECRET: z.string().optional(),
  OCLC_INSTITUTION_ID: z.string().optional(),
  LIBRARY_NAME: z.string().optional(),

  LIBGUIDES_SITE_ID: z.string().optional(),
  LIBGUIDES_CLIENT_ID: z.string().optional(),
  LIBGUIDES_CLIENT_SECRET: z.string().optional(),

  REPOSITORY_BASE_URL: z.string().optional(),
  REPOSITORY_API_KEY: z.string().optional(),
});

export type Env = z.infer<typeof envSchema>;

let env: Env;

try {
  env = envSchema.parse(process.env);
} catch (error) {
  if (error instanceof z.ZodError) {
    console.error('❌ Invalid environment variables:');
    console.error(error.flatten().fieldErrors);
    process.exit(1);
  }
  throw error;
}

export { env };
