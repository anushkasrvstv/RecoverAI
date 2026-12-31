import { TRPCError } from "@trpc/server";
import { z } from "zod";
import { COOKIE_NAME, ONE_WEEK_MS } from "@shared/const";
import {
  authenticateUser,
  createSessionToken,
  registerUser,
} from "./auth";
import { getSessionCookieOptions } from "./_core/cookies";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";
import {
  addRule,
  createPayment,
  createTemplate,
  evaluateFailure,
  generateMessage,
  getAnalytics,
  getAudit,
  getPayment,
  getRecoveryTimeline,
  listMessages,
  listPayments,
  listRules,
  listTemplates,
  retryPayment,
  resetDemoData,
  updateTemplate,
  updateRule,
} from "./recoverai";

const paymentInput = z.object({
  customerName: z.string().min(1),
  amount: z.number().positive(),
  paymentMethod: z.string().min(1),
  failureCode: z.string().min(1),
});

const registerInput = z.object({
  name: z.string().trim().min(2, "Please enter your full name"),
  email: z.string().trim().email("Please enter a valid email address"),
  password: z.string().min(8, "Password must be at least 8 characters"),
});

const loginInput = z.object({
  email: z.string().trim().email("Please enter a valid email address"),
  password: z.string().min(1, "Please enter your password"),
});

export const appRouter = router({
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    register: publicProcedure
      .input(registerInput)
      .mutation(async ({ input, ctx }) => {
        try {
          const user = registerUser(input);
          const token = await createSessionToken(user);
          const cookieOptions = getSessionCookieOptions(ctx.req);
          ctx.res.cookie(COOKIE_NAME, token, {
            ...cookieOptions,
            maxAge: ONE_WEEK_MS,
          });
          return { user };
        } catch (error) {
          throw new TRPCError({
            code: "CONFLICT",
            message:
              error instanceof Error
                ? error.message
                : "Could not create account.",
          });
        }
      }),
    login: publicProcedure
      .input(loginInput)
      .mutation(async ({ input, ctx }) => {
        try {
          const user = authenticateUser(input);
          const token = await createSessionToken(user);
          const cookieOptions = getSessionCookieOptions(ctx.req);
          ctx.res.cookie(COOKIE_NAME, token, {
            ...cookieOptions,
            maxAge: ONE_WEEK_MS,
          });
          return { user };
        } catch (error) {
          throw new TRPCError({
            code: "UNAUTHORIZED",
            message:
              error instanceof Error
                ? error.message
                : "Invalid email or password.",
          });
        }
      }),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return { success: true } as const;
    }),
  }),
  payments: router({
    list: protectedProcedure.query(() => listPayments()),
    get: protectedProcedure
      .input(z.object({ id: z.string() }))
      .query(({ input }) => getPayment(input.id)),
    analyze: protectedProcedure
      .input(z.object({ id: z.string() }))
      .mutation(({ input }) => {
        const payment = getPayment(input.id);
        if (!payment) throw new Error("Payment not found");
        return {
          payment,
          decision: evaluateFailure(payment.failureCode, listRules()),
        };
      }),
    create: protectedProcedure
      .input(paymentInput)
      .mutation(({ input }) => createPayment(input)),
    retry: protectedProcedure
      .input(z.object({ id: z.string() }))
      .mutation(({ input }) => {
        try {
          return retryPayment(input.id);
        } catch (error) {
          const message =
            error instanceof Error ? error.message : "Could not retry payment";
          throw new TRPCError({
            code: message === "Payment not found" ? "NOT_FOUND" : "BAD_REQUEST",
            message,
          });
        }
      }),
    audit: protectedProcedure
      .input(z.object({ id: z.string() }).optional())
      .query(({ input }) => getAudit(input?.id)),
    timeline: protectedProcedure
      .input(z.object({ id: z.string() }))
      .query(({ input }) => getRecoveryTimeline(input.id)),
    generateMessage: protectedProcedure
      .input(
        z.object({
          id: z.string(),
          tone: z.string(),
          language: z.string(),
          templateId: z.string().optional(),
        })
      )
      .mutation(({ input }) =>
        generateMessage(input.id, input.tone, input.language, input.templateId)
      ),
  }),
  analytics: protectedProcedure.query(() => getAnalytics()),
  demo: router({
    reset: protectedProcedure.mutation(() => resetDemoData()),
  }),
  rules: router({
    list: protectedProcedure.query(() => listRules()),
    create: protectedProcedure
      .input(
        z.object({
          failureCode: z.string(),
          condition: z.string(),
          category: z.string(),
          action: z.string(),
          priority: z.number().min(0).max(100),
          reason: z.string(),
          enabled: z.boolean(),
        })
      )
      .mutation(({ input }) => addRule(input)),
    update: protectedProcedure
      .input(
        z.object({
          id: z.string(),
          patch: z.object({
            category: z.string().optional(),
            action: z.string().optional(),
            priority: z.number().min(0).max(100).optional(),
            reason: z.string().optional(),
            enabled: z.boolean().optional(),
          }),
        })
      )
      .mutation(({ input }) => updateRule(input.id, input.patch)),
  }),
  messages: router({
    list: protectedProcedure.query(() => listMessages()),
    templates: protectedProcedure.query(() => listTemplates()),
    createTemplate: protectedProcedure
      .input(
        z.object({
          name: z.string().min(1),
          failureCode: z.string().min(1),
          tone: z.string().min(1),
          language: z.string().min(1),
          body: z.string().min(1),
          enabled: z.boolean(),
        })
      )
      .mutation(({ input }) => createTemplate(input)),
    updateTemplate: protectedProcedure
      .input(
        z.object({
          id: z.string(),
          patch: z.object({
            name: z.string().optional(),
            failureCode: z.string().optional(),
            tone: z.string().optional(),
            language: z.string().optional(),
            body: z.string().optional(),
            enabled: z.boolean().optional(),
          }),
        })
      )
      .mutation(({ input }) => updateTemplate(input.id, input.patch)),
  }),
  failureOptions: protectedProcedure.query(() => [
    { value: "NETWORK_ERROR", label: "Network Error" },
    { value: "TIMEOUT", label: "Timeout" },
    { value: "GATEWAY_TIMEOUT", label: "Gateway Timeout" },
    { value: "INSUFFICIENT_FUNDS", label: "Insufficient Funds" },
    { value: "CARD_EXPIRED", label: "Card Expired" },
    { value: "CARD_BLOCKED", label: "Card Blocked" },
    { value: "INVALID_CARD", label: "Invalid Card" },
    { value: "BANK_DECLINED", label: "Bank Declined" },
    { value: "FRAUD_SUSPECTED", label: "Fraud Suspected" },
    { value: "UNKNOWN_ERROR", label: "Unknown Error" },
  ]),
});

export type AppRouter = typeof appRouter;
