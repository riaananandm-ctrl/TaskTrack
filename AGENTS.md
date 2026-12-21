# TaskTrack: guide for AI coding agents

Read this whole file before you change anything.

## What TaskTrack is

TaskTrack is a free study planner for IB (International Baccalaureate) MYP and DP students, aged about 13 to 18.

- It pulls each student's deadlines from **ManageBac** (by calendar feed link) and **Google Classroom** into one task list.
- It reminds students the day before each deadline.
- It helps them prepare with AI: study sessions, flashcards, quizzes, study plans, an AI Grader that estimates IB criteria levels, and Group Study rooms.
- Live site: https://tasktrackbm.vercel.app
- Founder: Riaan Anand Mura, a student at Sreenidhi International School, Hyderabad, India. Around 60 real students use it, so **every change ships to real users**.

## Tech stack

- **Next.js 13 (App Router)**, React 18, TypeScript, Tailwind CSS, shadcn/ui components (`components/ui`).
- **Supabase** (project `pjhaomrgjiusgfasmkcy`): Postgres database, auth (Google sign-in plus email), storage, and Deno **edge functions**.
- AI runs inside the Supabase edge functions, using **Groq** and **Google Gemini** (free tiers).
- Hosting: **Vercel**. Pushing to `main` on GitHub (riaananandm-ctrl/TaskTrack) deploys to production automatically.
- Tests: Vitest (`tests/`).

## Commands

```bash
npm install
npm run dev        # local dev server on http://localhost:3000
npm run typecheck  # tsc --noEmit, must pass
npm test           # vitest run, must pass
npm run build      # production build, must pass before merging
```

The site runs without a `.env` file, because `next.config.js` falls back to the public Supabase URL and anon key. Those two values are safe to be public.

## Where things are

| Path | What it is |
|---|---|
| `app/page.tsx` | Public homepage (marketing) |
| `app/ib-study-planner`, `app/managebac-planner`, `app/ib-cas-tracker` | Public SEO landing pages |
| `app/login`, `app/signup`, `app/onboarding`, `app/auth` | Sign-in, sign-up and first-time setup |
| `app/app/...` | The logged-in app. `page.tsx` is the dashboard |
| `app/app/tasks`, `app/app/tasks/[id]` | Task list and task details (Study Session and Rewrite Coach open from a task) |
| `app/app/calendar` | Month, week and agenda calendar |
| `app/app/ai` | TaskTrack AI chat |
| `app/app/grader` | AI Grader (IB criteria level estimates) |
| `app/app/ib` | IB Hub (exams, grades, subjects) |
| `app/app/cas` | CAS tracker |
| `app/app/group` | Group Study rooms |
| `app/app/premium` | Plans and UPI payment page |
| `app/app/settings` | Settings, ManageBac and Google Classroom connections |
| `components/` | Shared UI. `app-shell.tsx` is the logged-in layout and sidebar |
| `lib/` | App logic. Key files are listed below |
| `supabase/functions/` | Edge functions (AI, ManageBac sync, notifications and more) |
| `supabase/migrations/` | Database migrations (about 100) |
| `tests/` | Vitest tests |
| `marketing/` | Pitch decks, social images and other non-app files. Not part of the site |

Key `lib/` files:

- `entitlements.ts`: **the only place for plan rules** (Free, Premium = `pro`, Max). Never hard-code plan checks in components.
- `ai-credits.ts`: AI credit costs and limits.
- `managebac.ts`, `feed-url.ts`, `google-classroom.ts`: importing deadlines.
- `auto-priority.ts`, `task-utils.ts`, `deadline-status.ts`: task sorting and priority.
- `invite.ts`: invite-a-friend (both students get 50 AI credits).
- `supabase/client.ts`: the browser Supabase client.

## Plans and pricing (do not change without the owner's OK)

- **Free**: ₹0, 40 AI credits a month.
- **Premium** (id `pro`): ₹399 for 3 months or ₹149 for 1 month, 500 credits a month, 7-day free trial.
- **Max**: ₹999 for 3 months, 1,000 credits a month, plus Rewrite Coach.
- Payment is a one-off UPI payment, approved by hand (table `premium_requests`). There are no subscriptions or card payments.

## Deploying: important

- **Website code** (`app/`, `components/`, `lib/`, `public/`) goes live when it is merged into `main`.
- **Edge functions** (`supabase/functions/*`) do **not** deploy from GitHub. The owner deploys them with the Supabase CLI. If you change one, say so clearly in the PR.
- **Database migrations** (`supabase/migrations/*`) are **not** applied automatically. Add a new timestamped file and tell the owner to apply it. Never edit an old migration.

## Rules

1. **Never commit secrets.** `.env`, `.env.local`, service-role keys and API keys (Groq, Gemini, Google, Resend, Brevo, YouTube) live only in Vercel and Supabase settings.
2. **Students are minors.** Never log, print or expose student emails, names or data. Keep Row Level Security on every table. Do not weaken auth, consent or moderation features (parent consent, Group Study word filter, message reports).
3. **The AI must help students learn, not cheat.** The AI Grader and study tools give feedback and explanations. They must not write students' assessed work for them.
4. **Keep changes small** and focused on one feature per PR. Do not reformat or rewrite files you did not need to touch.
5. Before you open a PR, run `npm run typecheck`, `npm test` and `npm run build`. Fix anything you broke.
6. **Match the existing style:** Tailwind classes, shadcn/ui components and the brand colours (navy `#1F3354`, teal `#3CC9B0`, blue `#3060E0`, red for primary app buttons). Use plain, friendly English that a 13-year-old understands.
7. Prices are in Indian rupees (₹), and dates follow the student's time zone (`lib/time-zones.ts`).
8. Don't touch `marketing/`, `patches/`, `netlify.toml` or `next.config.js` unless the task is about them.
9. In the PR description, explain what changed and how to check it on the Vercel preview link.
