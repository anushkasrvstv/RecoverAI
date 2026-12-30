import { beforeEach, describe, expect, it } from "vitest";
import { appRouter } from "./routers";
import { COOKIE_NAME } from "../shared/const";
import {
  DEMO_USER_EMAIL,
  DEMO_USER_PASSWORD,
  resetAuthStoreForTests,
  verifySessionToken,
} from "./auth";
import type { TrpcContext } from "./_core/context";

type CookieCall = {
  name: string;
  value?: string;
  options: Record<string, unknown>;
};

function createContextWithCookies(user: TrpcContext["user"] = null) {
  const setCookies: CookieCall[] = [];
  const clearedCookies: CookieCall[] = [];

  const ctx: TrpcContext = {
    user,
    req: {
      protocol: "https",
      headers: {},
    } as TrpcContext["req"],
    res: {
      cookie: (name: string, value: string, options: Record<string, unknown>) => {
        setCookies.push({ name, value, options });
      },
      clearCookie: (name: string, options: Record<string, unknown>) => {
        clearedCookies.push({ name, options });
      },
    } as TrpcContext["res"],
  };

  return { ctx, setCookies, clearedCookies };
}

describe("session authentication", () => {
  beforeEach(() => {
    resetAuthStoreForTests();
  });

  it("blocks unauthenticated calls to protected workspace routes", async () => {
    const { ctx } = createContextWithCookies(null);
    const caller = appRouter.createCaller(ctx);

    await expect(caller.payments.list()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
    await expect(caller.analytics()).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("signs in with the seeded demo account and issues a verifiable HttpOnly JWT cookie", async () => {
    const { ctx, setCookies } = createContextWithCookies(null);
    const caller = appRouter.createCaller(ctx);

    const { user } = await caller.auth.login({
      email: DEMO_USER_EMAIL,
      password: DEMO_USER_PASSWORD,
    });

    expect(user.email).toBe(DEMO_USER_EMAIL);
    expect(user.role).toBe("admin");
    expect(setCookies).toHaveLength(1);
    expect(setCookies[0]?.name).toBe(COOKIE_NAME);
    expect(setCookies[0]?.options).toMatchObject({
      httpOnly: true,
      sameSite: "lax",
      secure: true,
      path: "/",
    });

    const verified = await verifySessionToken(setCookies[0]!.value!);
    expect(verified?.email).toBe(DEMO_USER_EMAIL);
    expect(verified?.openId).toBe("demo-admin");
  });

  it("rejects invalid passwords", async () => {
    const { ctx } = createContextWithCookies(null);
    const caller = appRouter.createCaller(ctx);

    await expect(
      caller.auth.login({
        email: DEMO_USER_EMAIL,
        password: "WrongPassword!",
      })
    ).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("registers a new user, rejects duplicate emails, and allows protected access", async () => {
    const { ctx, setCookies } = createContextWithCookies(null);
    const caller = appRouter.createCaller(ctx);

    const { user } = await caller.auth.register({
      name: "Test Analyst",
      email: "analyst@example.com",
      password: "StrongPassword123!",
    });

    expect(user.name).toBe("Test Analyst");
    expect(user.role).toBe("user");
    expect(setCookies).toHaveLength(1);

    await expect(
      caller.auth.register({
        name: "Duplicate",
        email: "ANALYST@example.com",
        password: "AnotherPassword123!",
      })
    ).rejects.toMatchObject({
      code: "CONFLICT",
    });

    const authedCaller = appRouter.createCaller({ ...ctx, user });
    const payments = await authedCaller.payments.list();
    expect(payments).toHaveLength(24);
  });

  it("clears the session cookie on logout", async () => {
    const { ctx, clearedCookies } = createContextWithCookies({
      id: 1,
      openId: "demo-admin",
      email: DEMO_USER_EMAIL,
      name: "Arjun Sethi",
      loginMethod: "password",
      role: "admin",
      createdAt: new Date(),
      updatedAt: new Date(),
      lastSignedIn: new Date(),
    });
    const caller = appRouter.createCaller(ctx);

    const result = await caller.auth.logout();

    expect(result).toEqual({ success: true });
    expect(clearedCookies).toHaveLength(1);
    expect(clearedCookies[0]?.name).toBe(COOKIE_NAME);
    expect(clearedCookies[0]?.options).toMatchObject({
      maxAge: -1,
      secure: true,
      sameSite: "lax",
      httpOnly: true,
      path: "/",
    });
  });
});
