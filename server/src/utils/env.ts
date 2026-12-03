import { config } from "dotenv";
import { z } from "zod";

config();
config({ path: "../.env", override: false });

const developmentJwtSecret = "development-jwt-secret";
const developmentEncryptionKey = "development-github-token-encryption-key";
const developmentWebhookSecret = "development-webhook-secret";

const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
    PORT: z.coerce.number().int().positive().default(3000),
    DATABASE_URL: z.string().min(1).optional(),
    CLIENT_URL: z
      .string()
      .url()
      .default("http://localhost:5173")
      .transform((value) => new URL(value).origin),
    JWT_SECRET: z.string().min(1).default(developmentJwtSecret),
    JWT_ACCESS_SECRET: z.string().min(1).optional(),
    JWT_REFRESH_SECRET: z.string().min(1).optional(),
    GITHUB_TOKEN_ENCRYPTION_KEY: z
      .string()
      .min(1)
      .default(developmentEncryptionKey),
    GITHUB_CLIENT_ID: z.string().default(""),
    GITHUB_CLIENT_SECRET: z.string().default(""),
    GITHUB_CALLBACK_URL: z
      .string()
      .url()
      .default("http://localhost:3000/auth/github/callback"),
    GITHUB_WEBHOOK_SECRET: z.string().min(1).default(developmentWebhookSecret),
    WEBHOOK_URL: z
      .string()
      .url()
      .default("http://localhost:3000/webhooks/github"),
    GEMINI_API_KEY: z.string().default(""),
    REDIS_URL: z.string().url().default("redis://localhost:6379"),
  })
  .superRefine((data, context) => {
    if (data.NODE_ENV !== "production") {
      return;
    }

    if (!data.DATABASE_URL) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["DATABASE_URL"],
        message: "DATABASE_URL is required in production",
      });
    }

    const accessSecret = data.JWT_ACCESS_SECRET ?? data.JWT_SECRET;
    const refreshSecret = data.JWT_REFRESH_SECRET ?? data.JWT_SECRET;

    if (accessSecret === developmentJwtSecret) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_ACCESS_SECRET"],
        message: "A non-default JWT access secret is required in production",
      });
    }

    if (refreshSecret === developmentJwtSecret) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["JWT_REFRESH_SECRET"],
        message: "A non-default JWT refresh secret is required in production",
      });
    }

    if (data.GITHUB_TOKEN_ENCRYPTION_KEY === developmentEncryptionKey) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["GITHUB_TOKEN_ENCRYPTION_KEY"],
        message: "A non-default GITHUB_TOKEN_ENCRYPTION_KEY is required in production",
      });
    }

    if (data.GITHUB_WEBHOOK_SECRET === developmentWebhookSecret) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["GITHUB_WEBHOOK_SECRET"],
        message: "A non-default GITHUB_WEBHOOK_SECRET is required in production",
      });
    }
  });

const parsedEnv = envSchema.parse(process.env);

export const env = {
  ...parsedEnv,
  JWT_ACCESS_SECRET: parsedEnv.JWT_ACCESS_SECRET ?? parsedEnv.JWT_SECRET,
  JWT_REFRESH_SECRET: parsedEnv.JWT_REFRESH_SECRET ?? parsedEnv.JWT_SECRET,
};
