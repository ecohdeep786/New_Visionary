# Visionary frontend

Existing React/Vite public site and five-role internal workspace. Source is in `src/`, assets/fonts in `public/`, service regressions in `tests/`, and rendered-review scripts in `scripts/`. Vite, TypeScript, Tailwind, ESLint, package and lock files are owned by this directory.

From the product root use `npm run dev`, `npm run build`, `npm run lint`, `npm run typecheck` and `npm test`. From here use the same commands directly. Install with `npm ci` here or `npm run frontend:install` from the root. Output is `frontend/dist/` from the product root.

The `@/` alias resolves to `src/`. The browser build and server renderer use the authenticated routes in `src/`. The earlier browser-based workspace lives in `legacy/` for regression tests. Settings reads selected older browser records during an explicit device transfer and verifies the server receipt before cleaning up reviewed copies.

Browser-review tasks are `qa:navigation`, `qa:fonts` and `qa:design`; root equivalents begin with `frontend:qa:`. Evidence paths resolve to product documentation independently of the working directory. These are bounded historical harnesses; account/session and wider human/device acceptance remain separately recorded.

Read [the product domain map](../docs/architecture/PRODUCT_DOMAINS.md), [the internal handoff](../docs/visionary/README.md) and [integration gaps](../integration/CONTRACT_GAPS.md) before connecting live services.

Firebase is the only sign-in provider. Configure the SDK in ignored `.env.local` using `.env.firebase.example`. `src/api/firebase/` uses in-memory Firebase identity and server-owned sessions/profiles. Login/register resume onboarding or the dashboard from saved Firestore state; email registration uses a verification link. Analytics remains disabled. Run the standalone auth server and open `http://localhost:5173`; Vite proxies `/api`. Read [the auth contract](../integration/FIREBASE_AUTH_CONTRACT.md) for boundaries: account learning history is server-backed. Activities that require an unavailable service show their availability in the workspace. `node scripts/firebase-auth-review.mjs` is an offline browser-fixture routing review with a running dev server.

D-064 adds human-facing error mapping, duplicate-submit protection, password-policy guidance, verified reset/verification action pages, recovery from session cleanup failures, fixed-project email handling and a stable auth context for development hot reload. `scripts/auth-emulator-review.mjs` runs the complete demo-only SDK workflow with the isolated backend memory harness; `scripts/auth-hmr-review.mjs` checks the provider update without changing source bytes or signing into production. See the contract's isolated-review section before starting those services. Default live email templates/handlers are not changed by these frontend fixes.

D-066 introduces concise product setup and the illustrated three-screen welcome dialog. Questions/screen rationale: docs/architecture/discussions/product-onboarding-journey.md. Current browser review: node frontend/scripts/product-onboarding-review.mjs (onboarding-review.mjs delegates to it). Richer D-065 fixture evidence remains historical. Existing completed Firebase accounts are preserved; open Show getting started after signing in to review the new introduction.

D-067 adopts authenticated mutation responses directly, coalesces overlapping profile reads and bounds transport retries/deadlines. `node scripts/auth-font-handoff-review.mjs` (from this directory with the normal dev server running) checks five fictional API scenes, actual locally rendered Google Sans glyphs, safe read recovery, trusted activity refresh and the clean dashboard header. It never signs into a live account. Payment identity/authority boundaries are recorded in [the payment handoff](../integration/PAYMENTS_AUTH_HANDOFF.md).

D-069 connects public paid-plan/interval intent through sign-in/registration/setup to the routed Plans page. Firebase mode uses authenticated server billing, explicit recurring review, Razorpay Standard Checkout, verified payment status, renewal cancellation, account-scoped Family benefits and printable test invoices. Development and production open the same role-specific dashboard with server-backed account and billing pages. Authored examples are transient and do not write learner records. Billing reads do not extend idle sessions. Read [the payment contract](../integration/PAYMENTS_CONTRACT.md); the normal browser review is `node frontend/scripts/payment-review.mjs` from the product root, with an optional `--razorpay-test` provider run. All current billing is test-only; live taxes, usage/model enforcement and organization contracts are separate release work.


## Student Live

On the paired student development server, open [Home](http://student.localhost:5197/dashboard/home) and select **Live**. Type a question or select **Start voice** to enable the microphone. Mute stops listening. End clears the conversation. A student can ask how a feature works, resume a saved chapter, ask about an example on screen or check progress and classwork.

The signed-in client posts each turn to `/__visionary/live/turn`. Speech recognition runs on the device. The model receives the student's words, up to eight recent messages or summaries, the page category, language and relevant lesson or activity context. Students can share private details in their own messages. The client keeps account identifiers, credentials, audio and private results out of the model prompt. The app validates the requested action and reads records through the student's own workspace.

### Choosing the server model

Live and lesson coaching share [Visionary’s server-side Kimi client](scripts/worktree-coach.mjs). The paired server reads the latest version of `visionary-dev-kimi-api-key` in the `visionary-product-dev-174851` project from Secret Manager. The panel only shows **Kimi** after the server verifies the model on a successful response. If that credential is missing, the paired development server can use the installed MiniLM and SmolLM2 weights under `lesson-ai.local/models/`. **Local model** indicates this lower-capacity mode. It works best with English product questions and short follow-ups. Run `node --test tests/worktree-live-local.test.mjs` to check the installed models.

To use another chat completions provider, set all three variables in the server process and restart the normal paired servers. Keep keys out of source control and client-side environment variables.

| Server setting | Value |
| --- | --- |
| `VISIONARY_LIVE_ENDPOINT` | Full HTTPS chat completions URL without credentials, query or fragment |
| `VISIONARY_LIVE_MODEL` | Model identifier accepted by the provider |
| `VISIONARY_LIVE_API_KEY` | Bearer key supplied by the server's secret store |

For a different protocol, adapt `planLiveTurn` in [worktree-live-model.mjs](scripts/worktree-live-model.mjs). Preserve the versioned [action contract](src/lib/livePlan.js). Hosted calls use the existing AI budget. Custom configuration errors stop the request. A production release requires the authenticated server route and provider configuration in the deployment environment.
