import { describe, expect, it } from "vitest";
import { addRule, createPayment, createTemplate, evaluateFailure, generateMessage, getAnalytics, getPayment, getRecoveryTimeline, listPayments, listRules, listTemplates, resetDemoData, retryPayment, updateRule } from "./recoverai";
import { appRouter } from "./routers";
import type { TrpcContext } from "./_core/context";

describe("RecoverAI deterministic rule engine", () => {
  it("maps network failures to immediate retry with priority 95", () => {
    expect(evaluateFailure("NETWORK_ERROR")).toMatchObject({
      failureCode: "NETWORK_ERROR",
      category: "Recoverable",
      action: "RETRY_NOW",
      priority: 95,
    });
  });

  it("maps card expiry to customer action without using AI", () => {
    const decision = evaluateFailure("CARD_EXPIRED");
    expect(decision).toMatchObject({
      category: "Unrecoverable",
      action: "UPDATE_PAYMENT_METHOD",
      priority: 10,
    });
    expect(decision.reason).toContain("expired");
  });

  it("routes fraud to human review with zero priority", () => {
    expect(evaluateFailure("FRAUD_SUSPECTED")).toMatchObject({
      category: "High Risk",
      action: "HUMAN_REVIEW",
      priority: 0,
    });
  });

  it("creates a payment and applies the rule before it enters the queue", () => {
    const payment = createPayment({ customerName: "Test Customer", amount: 1000, paymentMethod: "Visa ending 0000", failureCode: "GATEWAY_TIMEOUT" });
    expect(payment).toMatchObject({ recommendedAction: "RETRY_NOW", priorityScore: 90, status: "PENDING" });
    expect(getPayment(payment.id)?.recommendedAction).toBe("RETRY_NOW");
  });

  it("simulates a successful retry without processing a real payment", () => {
    const payment = createPayment({ customerName: "Retry Customer", amount: 2499, paymentMethod: "Demo Visa ending 4242", failureCode: "NETWORK_ERROR" });
    const result = retryPayment(payment.id);
    expect(result.success).toBe(true);
    expect(result.payment.status).toBe("RECOVERED");
    expect(result.payment.retryCount).toBe(1);
  });

  it("records the initial failure and retry outcome in a recovery timeline", () => {
    const payment = createPayment({ customerName: "Timeline Customer", amount: 2499, paymentMethod: "Demo Visa ending 4242", failureCode: "NETWORK_ERROR" });
    retryPayment(payment.id);
    expect(getRecoveryTimeline(payment.id).map(item => item.outcome)).toEqual(["FAILED", "RECOVERED"]);
  });

  it("saves reusable message templates with failure-reason metadata", () => {
    const template = createTemplate({ name: "Funds reminder", failureCode: "INSUFFICIENT_FUNDS", tone: "Friendly", language: "English", body: "Hi {{firstName}}, please try {{amount}} again later.", enabled: true });
    expect(listTemplates().some(item => item.id === template.id && item.failureCode === "INSUFFICIENT_FUNDS")).toBe(true);
  });

  it("generates the final analytics trend label from today", () => {
    const expectedToday = new Date().toLocaleDateString("en-IN", { month: "short", day: "numeric" });
    const trend = getAnalytics().revenueTrend;
    expect(trend).toHaveLength(7);
    expect(trend.at(-1)?.day).toBe(expectedToday);
  });

  it("resets the in-memory demo store to the original seed", () => {
    createPayment({ customerName: "Temporary Demo Customer", amount: 500, paymentMethod: "Demo card", failureCode: "UNKNOWN_ERROR" });
    const result = resetDemoData();
    expect(result).toEqual({ payments: 24, templates: 2 });
    expect(listPayments()).toHaveLength(24);
    expect(listTemplates()).toHaveLength(2);
  });

  it("falls back to human review when a matching rule is disabled", () => {
    const customRules = listRules().map(rule =>
      rule.failureCode === "NETWORK_ERROR" ? { ...rule, enabled: false } : rule
    );
    expect(evaluateFailure("NETWORK_ERROR", customRules)).toMatchObject({
      matchedRule: "r-unknown",
      action: "HUMAN_REVIEW",
    });
  });

  it("never lets message generation change the payment decision or status", async () => {
    const payment = createPayment({ customerName: "Guardrail Customer", amount: 1500, paymentMethod: "Visa ending 1111", failureCode: "CARD_EXPIRED" });
    const { message, decision } = await generateMessage(payment.id, "Friendly", "English");
    expect(message.message).toContain("Guardrail");
    expect(decision.action).toBe("UPDATE_PAYMENT_METHOD");
    expect(getPayment(payment.id)).toMatchObject({
      recommendedAction: "UPDATE_PAYMENT_METHOD",
      priorityScore: 10,
      status: "PENDING",
      retryCount: 0,
    });
  });

  it("uses current store rules in payments.analyze", async () => {
    resetDemoData();
    const payment = createPayment({ customerName: "Rule Test", amount: 900, paymentMethod: "Visa ending 2222", failureCode: "NETWORK_ERROR" });
    updateRule("r-network", { priority: 88, action: "RETRY_LATER" });
    const ctx = {
      user: {
        id: 1,
        openId: "demo-admin",
        email: "arjun@recoverai.demo",
        name: "Arjun Sethi",
        loginMethod: "password",
        role: "admin",
        createdAt: new Date(),
        updatedAt: new Date(),
        lastSignedIn: new Date(),
      },
      req: { protocol: "http", headers: {} },
      res: { clearCookie: () => {} },
    } as unknown as TrpcContext;
    const caller = appRouter.createCaller(ctx);
    const analysis = await caller.payments.analyze({ id: payment.id });
    expect(analysis.decision).toMatchObject({ action: "RETRY_LATER", priority: 88 });
    resetDemoData();
  });

  it("records a failed retry when priority is below 90", () => {
    const rule = addRule({ failureCode: "TEMP_HOLD", condition: "failure_code == TEMP_HOLD", category: "Recoverable Later", action: "RETRY_LATER", priority: 60, reason: "Temporary hold.", enabled: true });
    expect(rule.aiUsed).toBe(false);
    const payment = createPayment({ customerName: "Low Priority Retry", amount: 1200, paymentMethod: "Visa ending 3333", failureCode: "TEMP_HOLD" });
    const result = retryPayment(payment.id);
    expect(result.success).toBe(false);
    expect(result.payment.status).toBe("FAILED_AGAIN");
    resetDemoData();
  });
});
