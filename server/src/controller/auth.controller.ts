import bcrypt from "bcrypt";
import jwt from "jsonwebtoken";
import { env } from "../config/env";
import { getDefaultPrisma, type PrismaClient } from "../db/prisma";

export const JWT_EXPIRES_IN = "7d";

export class AuthError extends Error {
  status: number;

  constructor(message = "Invalid email or password") {
    super(message);
    this.name = "AuthError";
    this.status = 401;
  }
}

export async function register(
  name: string,
  email: string,
  password: string,
  prisma: PrismaClient = getDefaultPrisma()
) {
  const salt = await bcrypt.genSalt(10);
  const hashedPassword = await bcrypt.hash(password, salt);

  const newUser = await prisma.user.create({
    data: { name, email, password: hashedPassword },
  });

  const { password: _pw, ...safeUser } = newUser;
  return safeUser;
}

export async function login(
  email: string,
  password: string,
  prisma: PrismaClient = getDefaultPrisma(),
  secret: string = env.jwtSecret
) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user) throw new AuthError();

  const checkPassword = await bcrypt.compare(password, user.password);
  if (!checkPassword) throw new AuthError();

  const token = jwt.sign({ id: user.id, role: user.role }, secret, {
    expiresIn: JWT_EXPIRES_IN,
  });

  const { password: _pw, ...safeUser } = user;
  return { token, user: safeUser };
}
