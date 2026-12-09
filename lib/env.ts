import { z } from "zod";

const serverEnvSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  PORTAL_URL: z.string().url("PORTAL_URL must be a valid URL").optional(),
  PORTAL_SYSTEM_SECRET: z.string().min(16, "PORTAL_SYSTEM_SECRET must be at least 16 characters").optional(),
  IMS_APP_URL: z.string().url("IMS_APP_URL must be a valid URL").optional(),
  CRON_SECRET: z.string().min(32, "CRON_SECRET must be at least 32 characters").optional(),
  IMS_SHOP_API_KEY: z.string().min(32, "IMS_SHOP_API_KEY must be at least 32 characters").optional(),
});

export type ValidatedServerEnv = z.infer<typeof serverEnvSchema>;

export function validateServerEnv(env: Record<string, string | undefined> = process.env): {
  ok: boolean;
  issues: string[];
} {
  const parsed = serverEnvSchema.safeParse(env);
  if (parsed.success) return { ok: true, issues: [] };
  return {
    ok: false,
    issues: parsed.error.issues.map((issue) => `${issue.path.join(".") || "env"}: ${issue.message}`),
  };
}
