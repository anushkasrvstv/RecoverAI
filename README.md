# RecoverAI

RecoverAI is an explainable payment-recovery operations workspace: deterministic rules decide the financial action, while AI only personalizes customer communication.

## Live Demo

https://recoverai-c9qf.onrender.com/

> Hosted on Render's free tier — the first request after idle sleep may take ~30–60 seconds to wake up. All payment actions run in **Demo Mode** (no real cards or payment processing).
>
> **Demo login:** `arjun@recoverai.demo` / `RecoverAI2026!` (or click **Sign in with Demo Account**, or create your own account).

## Screenshots

### Overview & Live KPIs
![RecoverAI Overview](docs/screenshots/01-overview.png)

### Payment Detail, Deterministic Decision Trace & Recovery Timeline
![RecoverAI Payment Detail](docs/screenshots/02-payment-detail.png)

### Decision Rules Control Plane (`AI used: No`)
![RecoverAI Decision Rules](docs/screenshots/03-decision-rules.png)

## Why it matters

Payment failures are expensive, noisy, and difficult to audit. RecoverAI classifies failures, prioritizes recovery work, records the decision trace, and keeps AI away from financial authority.

## Design decisions

### Why AI can't change financial actions

In payment recovery, choosing *whether* to retry a charge, ask a customer to update their card, or escalate to human review carries direct financial, compliance, and customer-trust risk. RecoverAI strictly separates **decisioning** from **communication**:

- **Auditability & determinism:** Regulators, finance teams, and support engineers need reproducible explanations for why a payment was retried or held. In `server/recoverai.ts`, `evaluateFailure()` maps every failure code to an explicit rule (`action`, `priority`, `category`, `reason`) with `aiUsed: false`. The same input always produces the same output and matched rule ID.
- **Architectural boundary (not just a prompt):** The AI layer is never given tools or mutation access to change payment status, retry count, priority score, rule definitions, or recommended action. `generateMessage()` runs *after* the rule engine has already locked the decision, receives the decision as read-only context, and can only return message text.
- **Fail-safe degradation:** If the optional LLM API is unconfigured or unavailable, the rule engine, retry simulation, analytics, and audit log keep working at 100% — message generation falls back cleanly to deterministic templates.
- **Human escalation for ambiguity:** High-risk or unknown failure codes (`FRAUD_SUSPECTED`, `BANK_DECLINED`, `UNKNOWN_ERROR`) default to `HUMAN_REVIEW` instead of letting a probabilistic model guess. Disabled rules automatically fall back to `HUMAN_REVIEW` as well.

## Run locally

```bash
pnpm install
pnpm dev
```

`pnpm dev` and `pnpm start` work cross-platform on Windows, macOS, and Linux (`pnpm dev:win` is kept as an alias).

### Production build & verification

```bash
pnpm test
pnpm check
pnpm build
pnpm start
```

Open http://localhost:3000/ (or the port printed by the server).

## Demo pitch

Simulate a failed payment, watch the rule engine classify it in one click, retry it in demo mode, and generate a customer message without allowing AI to change the decision.

The demo includes CSV exports, recovery timelines, audit logs, reusable message templates, analytics, and a Reset Demo Data control.
