import dotenv from 'dotenv';
import { z } from 'zod';

dotenv.config();

const configSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(8080),
  WS_PATH: z.string().min(1).default('/ws'),
  JSON_BODY_LIMIT: z.string().min(1).default('1mb'),
  UIPATH_BASE_URL: z.string().url().default('https://cloud.uipath.com'),
  UIPATH_ORG_NAME: z.string().min(1),
  UIPATH_TENANT_NAME: z.string().min(1),
  UIPATH_PAT: z.string().min(1).optional(),
  UIPATH_SECRET: z.string().min(1).optional(),
});

export type AppConfig = {
  port: number;
  wsPath: string;
  jsonBodyLimit: string;
  uipathBaseUrl: string;
  uipathOrgName: string;
  uipathTenantName: string;
  uipathPat: string;
};

export function loadConfig(): AppConfig {
  const parsed = configSchema.safeParse(process.env);

  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('; ');

    throw new Error(`Invalid configuration: ${details}`);
  }

  const uipathPat = parsed.data.UIPATH_PAT ?? parsed.data.UIPATH_SECRET;

  if (!uipathPat) {
    throw new Error('Invalid configuration: env: UIPATH_PAT or UIPATH_SECRET is required');
  }

  return {
    port: parsed.data.PORT,
    wsPath: parsed.data.WS_PATH,
    jsonBodyLimit: parsed.data.JSON_BODY_LIMIT,
    uipathBaseUrl: parsed.data.UIPATH_BASE_URL,
    uipathOrgName: parsed.data.UIPATH_ORG_NAME,
    uipathTenantName: parsed.data.UIPATH_TENANT_NAME,
    uipathPat,
  };
}
