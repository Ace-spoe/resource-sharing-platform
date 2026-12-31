import fs from "node:fs";
import path from "node:path";
import dotenv from "dotenv";

const envCandidates = [
  path.resolve(__dirname, "../../.env"),
  path.resolve(__dirname, "../../../.env"),
];
const envPath = envCandidates.find((candidate) => fs.existsSync(candidate));
if (envPath) {
  dotenv.config({ path: envPath });
} else {
  dotenv.config();
}

export interface EnvConfig {
  nodeEnv: string;
  isTest: boolean;
  databaseUrl: string;
  port: number;
  clientUrl: string;
  jwtSecret: string;
  cloudinaryCloudName: string | undefined;
  cloudinaryApiKey: string | undefined;
  cloudinaryApiSecret: string | undefined;
  emailMode: string | undefined;
  gmailClientId: string | undefined;
  gmailClientSecret: string | undefined;
  gmailRefreshToken: string | undefined;
  gmailSenderEmail: string | undefined;
  gmailSenderName: string | undefined;
  resendApiKey: string | undefined;
  resendSenderEmail: string | undefined;
  resendSenderName: string | undefined;
  brevoApiKey: string | undefined;
  brevoSenderEmail: string | undefined;
  brevoSenderName: string | undefined;
  studentEmailDomains: string[];
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): EnvConfig {
  const nodeEnv = source.NODE_ENV ?? "development";
  const isTest = nodeEnv === "test";

  const databaseUrl = source.DATABASE_URL ?? "";
  const clientUrl = source.CLIENT_URL ?? "";
  const jwtSecret = source.JWT_SECRET ?? "";
  const cloudinaryCloudName = source.CLOUDINARY_CLOUD_NAME;
  const cloudinaryApiKey = source.CLOUDINARY_API_KEY;
  const cloudinaryApiSecret = source.CLOUDINARY_API_SECRET;

  if (!isTest) {
    if (!databaseUrl) {
      throw new Error("DATABASE_URL is required. Set it in server/.env.");
    }
    if (!clientUrl) {
      throw new Error("CLIENT_URL is required. Set it in server/.env.");
    }
    if (!jwtSecret) {
      throw new Error("JWT_SECRET is required. Set it in server/.env.");
    }
    if (!cloudinaryCloudName || !cloudinaryApiKey || !cloudinaryApiSecret) {
      throw new Error(
        "CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET are required in server/.env."
      );
    }
  }

  const port = Number(source.PORT || 3000);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be an integer between 1 and 65535.");
  }

  const studentEmailDomains = (source.STUDENT_EMAIL_DOMAINS ?? "")
    .split(",")
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);

  return {
    nodeEnv,
    isTest,
    databaseUrl,
    port,
    clientUrl: clientUrl || "http://localhost:5173",
    jwtSecret,
    cloudinaryCloudName,
    cloudinaryApiKey,
    cloudinaryApiSecret,
    emailMode: source.EMAIL_MODE?.trim().toLowerCase() || undefined,
    gmailClientId: source.GMAIL_CLIENT_ID,
    gmailClientSecret: source.GMAIL_CLIENT_SECRET,
    gmailRefreshToken: source.GMAIL_REFRESH_TOKEN,
    gmailSenderEmail: source.GMAIL_SENDER_EMAIL,
    gmailSenderName: source.GMAIL_SENDER_NAME,
    resendApiKey: source.RESEND_API_KEY,
    resendSenderEmail: source.RESEND_SENDER_EMAIL,
    resendSenderName: source.RESEND_SENDER_NAME,
    brevoApiKey: source.BREVO_API_KEY,
    brevoSenderEmail: source.BREVO_SENDER_EMAIL,
    brevoSenderName: source.BREVO_SENDER_NAME,
    studentEmailDomains,
  };
}

export const env = loadEnv();
export const {
  databaseUrl,
  port,
  clientUrl,
  jwtSecret,
  cloudinaryCloudName,
  cloudinaryApiKey,
  cloudinaryApiSecret,
} = env;
