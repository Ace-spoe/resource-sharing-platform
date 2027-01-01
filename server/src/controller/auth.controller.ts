import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import {
  buildVerificationEmail,
  type EmailAdapter,
} from "../adapters/email";
import { env } from "../config/env";
import { getDefaultPrisma, type PrismaClient } from "../db/prisma";
import {
  isAllowedStudentEmail,
  isValidEmail,
  type Role,
} from "../utils/validation";
import {
  CODE_EXPIRY_MINUTES,
  MAX_CODE_ATTEMPTS,
  RESEND_COOLDOWN_SECONDS,
  generateVerificationCode,
  hashVerificationCode,
  verifyCodeHash,
} from "../utils/verificationCode";

export const JWT_EXPIRES_IN = "7d";
export const MIN_PASSWORD_LENGTH = 8;

export const MODERATOR_SCOPE_SELECT = {
  id: true,
  departmentId: true,
  courseId: true,
  createdAt: true,
  department: {
    select: {
      id: true,
      name: true,
      slug: true,
    },
  },
  course: {
    select: {
      id: true,
      code: true,
      title: true,
    },
  },
} as const;

export const SAFE_USER_SELECT = {
  id: true,
  name: true,
  email: true,
  role: true,
  emailVerifiedAt: true,
  backupEmail: true,
  isAlumnus: true,
  graduationYear: true,
  bio: true,
  displayTag: true,
  avatarConfig: true,
  createdAt: true,
  moderatorScopes: {
    select: MODERATOR_SCOPE_SELECT,
  },
} as const;

export class AuthError extends Error {
  status: number;

  constructor(message = "Invalid email or password", status = 401) {
    super(message);
    this.name = "AuthError";
    this.status = status;
  }
}

export function parseStudentEmailDomains(raw?: string): string[] {
  return (raw ?? "")
    .split(",")
    .map((domain) => domain.trim().toLowerCase())
    .filter(Boolean);
}

export function signAuthToken(
  userId: string,
  role: Role,
  secret: string
): string {
  return jwt.sign({ id: userId, role }, secret, {
    expiresIn: JWT_EXPIRES_IN,
  });
}

async function sendVerificationCodeSafely(params: {
  emailAdapter?: EmailAdapter;
  to: string;
  name: string;
  code: string;
}): Promise<boolean> {
  if (!params.emailAdapter || params.emailAdapter.enabled === false) {
    return false;
  }

  try {
    const content = buildVerificationEmail({
      name: params.name,
      code: params.code,
      expiresMinutes: CODE_EXPIRY_MINUTES,
    });
    await params.emailAdapter.sendEmail({
      to: params.to,
      ...content,
    });
    return true;
  } catch (error) {
    console.error(
      "Failed to send verification email:",
      error instanceof Error ? error.message : "unknown error"
    );
    return false;
  }
}

export interface RegisterInput {
  name: string;
  email: string;
  password: string;
  backupEmail?: string | null;
}

export interface RegisterOptions {
  prisma?: PrismaClient;
  secret?: string;
  emailAdapter?: EmailAdapter;
  studentEmailDomains?: string[];
  nodeEnv?: string;
}

export async function registerUser(
  input: RegisterInput,
  options: RegisterOptions = {}
) {
  const prisma = options.prisma ?? getDefaultPrisma();
  const secret = options.secret ?? env.jwtSecret;
  const studentEmailDomains =
    options.studentEmailDomains ??
    parseStudentEmailDomains(process.env.STUDENT_EMAIL_DOMAINS);
  const nodeEnv = options.nodeEnv ?? process.env.NODE_ENV ?? "development";

  const name = input.name.trim();
  const email = input.email.trim().toLowerCase();
  const password = input.password;
  const backupEmail = input.backupEmail?.trim().toLowerCase() || null;

  if (!name) {
    throw new AuthError("Name is required", 400);
  }
  if (!isValidEmail(email)) {
    throw new AuthError("Please provide a valid email address", 400);
  }
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new AuthError(
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters long`,
      400
    );
  }
  if (backupEmail !== null && !isValidEmail(backupEmail)) {
    throw new AuthError("Please provide a valid backup email address", 400);
  }

  if (studentEmailDomains.length > 0) {
    if (!isAllowedStudentEmail(email, studentEmailDomains)) {
      throw new AuthError(
        `Please register with a university email address (${studentEmailDomains.join(
          ", "
        )}). If you are a graduate without a university email, submit an Alumni Request instead.`,
        400
      );
    }
  } else if (nodeEnv === "production") {
    throw new AuthError(
      "Student email domains are not configured. Please submit an Alumni Request instead or contact an Admin.",
      400
    );
  }

  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(password, salt);

  const newUser = await prisma.user.create({
    data: {
      name,
      email,
      password: hashedPassword,
      role: "student",
      emailVerifiedAt: null,
      backupEmail,
      isAlumnus: false,
    },
    select: SAFE_USER_SELECT,
  });

  const code = generateVerificationCode();
  const codeHash = hashVerificationCode(code, secret);
  const expiresAt = new Date(Date.now() + CODE_EXPIRY_MINUTES * 60 * 1000);

  await prisma.emailVerificationCode.create({
    data: {
      userId: newUser.id,
      codeHash,
      expiresAt,
    },
  });

  const emailSent = await sendVerificationCodeSafely({
    emailAdapter: options.emailAdapter,
    to: newUser.email,
    name: newUser.name,
    code,
  });

  const token = signAuthToken(newUser.id, newUser.role as Role, secret);

  return {
    token,
    user: newUser,
    emailSent,
  };
}

// Legacy positional helper kept for backwards compatibility.
export async function register(
  name: string,
  email: string,
  password: string,
  prisma: PrismaClient = getDefaultPrisma()
) {
  const result = await registerUser(
    { name, email, password },
    { prisma, secret: env.jwtSecret }
  );
  return result.user;
}

export async function login(
  email: string,
  password: string,
  prisma: PrismaClient = getDefaultPrisma(),
  secret: string = env.jwtSecret
) {
  const normalizedEmail = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalizedEmail },
    include: {
      moderatorScopes: {
        select: MODERATOR_SCOPE_SELECT,
      },
    },
  });
  if (!user) throw new AuthError();

  const checkPassword = await bcrypt.compare(password, user.password);
  if (!checkPassword) throw new AuthError();

  const token = signAuthToken(user.id, user.role as Role, secret);

  const { password: _pw, ...safeUser } = user;
  return { token, user: safeUser };
}

export interface VerifyEmailResult {
  status: number;
  success: boolean;
  message: string;
  user?: unknown;
  remainingAttempts?: number;
}

export async function verifyEmailCode(params: {
  userId: string;
  code: string;
  prisma: PrismaClient;
  secret: string;
}): Promise<VerifyEmailResult> {
  const trimmedCode = params.code.trim();
  if (!/^\d{6}$/.test(trimmedCode)) {
    return {
      status: 400,
      success: false,
      message: "Verification code must be a 6-digit number",
    };
  }

  const user = await params.prisma.user.findUnique({
    where: { id: params.userId },
    select: SAFE_USER_SELECT,
  });

  if (!user) {
    return {
      status: 404,
      success: false,
      message: "Account not found",
    };
  }

  if (user.emailVerifiedAt) {
    return {
      status: 200,
      success: true,
      message: "Email is already verified",
      user,
    };
  }

  const latestCode = await params.prisma.emailVerificationCode.findFirst({
    where: {
      userId: user.id,
      consumedAt: null,
    },
    orderBy: { createdAt: "desc" },
  });

  if (!latestCode) {
    return {
      status: 400,
      success: false,
      message: "No active verification code found. Please request a new code.",
    };
  }

  const now = new Date();
  if (latestCode.expiresAt.getTime() <= now.getTime()) {
    return {
      status: 400,
      success: false,
      message: "Verification code has expired. Please request a new code.",
    };
  }

  if (latestCode.attempts >= MAX_CODE_ATTEMPTS) {
    return {
      status: 429,
      success: false,
      message:
        "Too many invalid verification attempts. Please request a new code.",
      remainingAttempts: 0,
    };
  }

  const reserved = await params.prisma.emailVerificationCode.updateMany({
    where: {
      id: latestCode.id,
      consumedAt: null,
      attempts: { lt: MAX_CODE_ATTEMPTS },
    },
    data: { attempts: { increment: 1 } },
  });

  if (reserved.count === 0) {
    return {
      status: 429,
      success: false,
      message:
        "Too many invalid verification attempts. Please request a new code.",
      remainingAttempts: 0,
    };
  }

  const isValid = verifyCodeHash(
    trimmedCode,
    latestCode.codeHash,
    params.secret
  );

  if (!isValid) {
    const updatedCode = await params.prisma.emailVerificationCode.findUnique({
      where: { id: latestCode.id },
      select: { attempts: true },
    });
    const currentAttempts = updatedCode?.attempts ?? latestCode.attempts + 1;
    const remainingAttempts = Math.max(
      0,
      MAX_CODE_ATTEMPTS - currentAttempts
    );

    if (currentAttempts >= MAX_CODE_ATTEMPTS) {
      return {
        status: 429,
        success: false,
        message:
          "Too many invalid verification attempts. Please request a new code.",
        remainingAttempts: 0,
      };
    }

    return {
      status: 400,
      success: false,
      message: `Invalid verification code. ${remainingAttempts} attempt(s) remaining.`,
      remainingAttempts,
    };
  }

  const updatedUser = await params.prisma.$transaction(async (tx) => {
    const consumed = await tx.emailVerificationCode.updateMany({
      where: { id: latestCode.id, consumedAt: null },
      data: { consumedAt: now },
    });

    if (consumed.count === 0) {
      return null;
    }

    return tx.user.update({
      where: { id: user.id },
      data: { emailVerifiedAt: now },
      select: SAFE_USER_SELECT,
    });
  });

  if (!updatedUser) {
    return {
      status: 400,
      success: false,
      message: "Verification code has already been used. Please request a new code.",
    };
  }

  return {
    status: 200,
    success: true,
    message: "Email verified successfully",
    user: updatedUser,
  };
}

export interface ResendVerificationResult {
  status: number;
  success: boolean;
  message: string;
  emailSent?: boolean;
  retryAfterSeconds?: number;
  user?: unknown;
}

export async function resendVerificationCode(params: {
  userId: string;
  prisma: PrismaClient;
  secret: string;
  emailAdapter?: EmailAdapter;
}): Promise<ResendVerificationResult> {
  const user = await params.prisma.user.findUnique({
    where: { id: params.userId },
    select: SAFE_USER_SELECT,
  });

  if (!user) {
    return {
      status: 404,
      success: false,
      message: "Account not found",
    };
  }

  if (user.emailVerifiedAt) {
    return {
      status: 200,
      success: true,
      message: "Email is already verified",
      emailSent: false,
      user,
    };
  }

  const latestCode = await params.prisma.emailVerificationCode.findFirst({
    where: { userId: user.id },
    orderBy: { createdAt: "desc" },
  });

  const now = new Date();
  if (latestCode) {
    const elapsedMs = now.getTime() - latestCode.createdAt.getTime();
    const cooldownMs = RESEND_COOLDOWN_SECONDS * 1000;
    if (elapsedMs < cooldownMs) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((cooldownMs - elapsedMs) / 1000)
      );
      return {
        status: 429,
        success: false,
        message: `Please wait ${retryAfterSeconds} second(s) before requesting a new code.`,
        retryAfterSeconds,
      };
    }
  }

  const code = generateVerificationCode();
  const codeHash = hashVerificationCode(code, params.secret);
  const expiresAt = new Date(now.getTime() + CODE_EXPIRY_MINUTES * 60 * 1000);

  await params.prisma.$transaction(async (tx) => {
    await tx.emailVerificationCode.updateMany({
      where: { userId: user.id, consumedAt: null },
      data: { consumedAt: now },
    });

    await tx.emailVerificationCode.create({
      data: {
        userId: user.id,
        codeHash,
        expiresAt,
      },
    });
  });

  const emailSent = await sendVerificationCodeSafely({
    emailAdapter: params.emailAdapter,
    to: user.email,
    name: user.name,
    code,
  });

  return {
    status: 200,
    success: true,
    message: emailSent
      ? "Verification code sent"
      : "A new verification code was generated, but email delivery failed. Please try again later or ask an Admin to verify your account.",
    emailSent,
  };
}
