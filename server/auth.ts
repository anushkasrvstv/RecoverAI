import crypto from "node:crypto";
import { parse as parseCookieHeader } from "cookie";
import type { Request } from "express";
import { SignJWT, jwtVerify } from "jose";
import { COOKIE_NAME, ONE_WEEK_MS } from "@shared/const";
import type { User } from "../drizzle/schema";

const SESSION_ISSUER = "recoverai";
const SCRYPT_KEYLEN = 64;

export const DEMO_USER_EMAIL = "arjun@recoverai.demo";
export const DEMO_USER_PASSWORD = process.env.DEMO_USER_PASSWORD || "RecoverAI2026!";

type StoredAccount = {
  id: number;
  openId: string;
  name: string;
  email: string;
  role: "user" | "admin";
  passwordHash: string;
  createdAt: Date;
  updatedAt: Date;
  lastSignedIn: Date;
};

let nextUserId = 1;
const accountsByEmail = new Map<string, StoredAccount>();
const accountsById = new Map<string, StoredAccount>();

// Lazily derive the signing key so tests and local dev work without manual .env setup.
let cachedSecret: Uint8Array | null = null;
function getJwtSecret(): Uint8Array {
  if (!cachedSecret) {
    const raw =
      process.env.JWT_SECRET && process.env.JWT_SECRET.trim().length >= 16
        ? process.env.JWT_SECRET.trim()
        : crypto.randomBytes(32).toString("hex");
    cachedSecret = new TextEncoder().encode(raw);
  }
  return cachedSecret;
}

function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password: string, storedHash: string): boolean {
  const [salt, keyHex] = storedHash.split(":");
  if (!salt || !keyHex) return false;
  const expected = Buffer.from(keyHex, "hex");
  const actual = crypto.scryptSync(password, salt, expected.length);
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(expected, actual);
}

function toPublicUser(account: StoredAccount): User {
  return {
    id: account.id,
    openId: account.openId,
    name: account.name,
    email: account.email,
    loginMethod: "password",
    role: account.role,
    createdAt: account.createdAt,
    updatedAt: account.updatedAt,
    lastSignedIn: account.lastSignedIn,
  };
}

function ensureDemoAccount() {
  const email = normalizeEmail(DEMO_USER_EMAIL);
  if (accountsByEmail.has(email)) return;
  const now = new Date();
  const account: StoredAccount = {
    id: nextUserId++,
    openId: "demo-admin",
    name: "Arjun Sethi",
    email,
    role: "admin",
    passwordHash: hashPassword(DEMO_USER_PASSWORD),
    createdAt: now,
    updatedAt: now,
    lastSignedIn: now,
  };
  accountsByEmail.set(email, account);
  accountsById.set(account.openId, account);
}

ensureDemoAccount();

export function registerUser(input: {
  name: string;
  email: string;
  password: string;
}): User {
  const email = normalizeEmail(input.email);
  if (accountsByEmail.has(email)) {
    throw new Error("An account with this email already exists.");
  }
  const now = new Date();
  const account: StoredAccount = {
    id: nextUserId++,
    openId: `usr-${crypto.randomUUID()}`,
    name: input.name.trim(),
    email,
    role: "user",
    passwordHash: hashPassword(input.password),
    createdAt: now,
    updatedAt: now,
    lastSignedIn: now,
  };
  accountsByEmail.set(email, account);
  accountsById.set(account.openId, account);
  return toPublicUser(account);
}

export function authenticateUser(input: {
  email: string;
  password: string;
}): User {
  ensureDemoAccount();
  const email = normalizeEmail(input.email);
  const account = accountsByEmail.get(email);
  if (!account || !verifyPassword(input.password, account.passwordHash)) {
    throw new Error("Invalid email or password.");
  }
  const now = new Date();
  account.lastSignedIn = now;
  account.updatedAt = now;
  return toPublicUser(account);
}

export async function createSessionToken(user: User): Promise<string> {
  const expSeconds = Math.floor((Date.now() + ONE_WEEK_MS) / 1000);
  return new SignJWT({
    sub: user.openId,
    email: user.email ?? "",
    name: user.name ?? "",
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256", typ: "JWT" })
    .setIssuer(SESSION_ISSUER)
    .setIssuedAt()
    .setExpirationTime(expSeconds)
    .sign(getJwtSecret());
}

export async function verifySessionToken(token: string): Promise<User | null> {
  try {
    const { payload } = await jwtVerify(token, getJwtSecret(), {
      issuer: SESSION_ISSUER,
      algorithms: ["HS256"],
    });
    const openId = typeof payload.sub === "string" ? payload.sub : "";
    if (!openId) return null;

    // Return live account when present in memory; fall back to signed claims
    // so existing valid sessions continue working smoothly after server restarts.
    const account = accountsById.get(openId);
    if (account) {
      return toPublicUser(account);
    }

    const email = typeof payload.email === "string" ? payload.email : null;
    const name = typeof payload.name === "string" ? payload.name : null;
    const role = payload.role === "admin" ? "admin" : "user";
    const now = new Date();
    return {
      id: 0,
      openId,
      name,
      email,
      loginMethod: "password",
      role,
      createdAt: now,
      updatedAt: now,
      lastSignedIn: now,
    };
  } catch {
    return null;
  }
}

export async function getUserFromRequest(req: Request): Promise<User | null> {
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return null;
  const cookies = parseCookieHeader(cookieHeader);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  return verifySessionToken(token);
}

export function resetAuthStoreForTests() {
  accountsByEmail.clear();
  accountsById.clear();
  nextUserId = 1;
  ensureDemoAccount();
}
