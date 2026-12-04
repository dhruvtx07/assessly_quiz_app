# AssessLy

AssessLy is a full-stack assessment and quiz platform for teachers and students. Teachers can build, publish, share, and run quizzes live; students can take attempts, view results, and follow leaderboards in real time.

## Highlights

- Teacher and student authentication, including email verification, password reset, and optional Google OAuth
- Quiz creation, question editing, publishing, invitations, and shareable quiz links
- Timed quiz attempts, results, history, analytics, and leaderboards
- Live quiz sessions powered by Socket.IO
- Optional AI-assisted question generation and resource Q&A (Gemini or OpenAI)
- Usage limits, plans, payment-webhook hooks, uploads, rate limiting, and audit-oriented database tables

## Stack

| Area | Technology |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, Tailwind CSS, Zustand |
| Backend | Node.js, Express, TypeScript, Socket.IO |
| Database | Prisma with MySQL/MariaDB or PostgreSQL |
| Testing | Vitest and Testing Library |

## Prerequisites

- Node.js 18 or newer (Node.js 20/22 recommended)
- A running MySQL/MariaDB or PostgreSQL database
- An SMTP account, Google OAuth credentials, and an AI provider key only if those optional integrations are enabled

## Quick start

1. Install dependencies from the repository root:

   ```bash
   npm install
   ```

2. Create `backend/.env` using the example below. At a minimum, configure the database and a secure `JWT_SECRET`.

3. Create `frontend/.env`:

   ```env
   VITE_API_URL=http://localhost:3000
   VITE_SOCKET_URL=http://localhost:3000
   ```

4. Create the database named in your backend configuration, then synchronize Prisma and generate the client:

   ```bash
   npm run db:push
   npm run db:generate -w backend
   ```

5. Optionally add sample data:

   ```bash
   npm run db:seed -w backend
   ```

6. Start both applications:

   ```bash
   npm run dev
   ```

   The frontend runs at `http://localhost:5173` by default and the API runs at `http://localhost:3000`.

## Backend environment

Create `backend/.env`. You can provide either a full `DATABASE_URL` or the separate `DB_*` settings.

```env
# Application
NODE_ENV=development
PORT=3000
FRONTEND_URL=http://localhost:5173
CORS_ORIGIN=http://localhost:5173

# Database: choose DATABASE_URL, or configure the DB_* values below
# DATABASE_URL=mysql://root:password@localhost:3306/quiz_app
DB_DIALECT=mariadb
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=change-me
DB_NAME=quiz_app

# Authentication — use a unique value of at least 32 characters
JWT_SECRET=replace-with-a-long-random-secret-of-at-least-32-characters
JWT_EXPIRES_IN=7d

# Optional email delivery (Brevo SMTP-compatible)
BREVO_SMTP_USER=
BREVO_SMTP_KEY=
MAIL_FROM_ADDRESS=no-reply@example.com

# Optional Google OAuth
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_REDIRECT_URI=

# Optional AI integration
AI_PROVIDER=gemini
GEMINI_API_KEY=
GEMINI_MODEL=
# OPENAI_API_KEY=
# OPENAI_MODEL=
```

For PostgreSQL, use `DB_DIALECT=postgresql` and the relevant port and credentials, or set a PostgreSQL `DATABASE_URL` directly.

## Commands

Run these from the repository root:

| Command | Purpose |
| --- | --- |
| `npm run dev` | Start frontend and backend development servers |
| `npm run dev:frontend` | Start the Vite frontend only |
| `npm run dev:backend` | Start the Express API only |
| `npm run build` | Build both workspaces |
| `npm test` | Run backend and frontend test suites |
| `npm run lint` | Lint both workspaces |
| `npm run db:push` | Synchronize the Prisma schema with the development database |
| `npm run db:migrate` | Create and apply a Prisma development migration |
| `npm run db:studio` | Open Prisma Studio |

Useful backend-only commands:

```bash
npm run db:generate -w backend
npm run db:seed -w backend
npm run test:watch -w backend
npm run test:watch -w frontend
```

## Project layout

```text
.
├── frontend/                 # React single-page application
│   ├── src/components/       # Reusable interface components
│   ├── src/pages/            # Teacher, student, auth, and public pages
│   ├── src/stores/           # Zustand client state
│   └── src/lib/              # API, cache, and Socket.IO clients
├── backend/                  # Express API and real-time server
│   ├── prisma/               # Prisma schema, migrations, and seed data
│   ├── src/routes/           # HTTP route definitions
│   ├── src/controllers/      # Request handlers
│   ├── src/services/         # Application and integration logic
│   └── src/socket/           # Socket.IO setup
└── DESIGN.md                 # Product and design reference
```

## Production notes

Build each workspace with `npm run build`. Before building the frontend for deployment, set `VITE_API_URL` and `VITE_SOCKET_URL` to the public backend URL. Configure the backend's `FRONTEND_URL` and `CORS_ORIGIN` to the deployed frontend origin, use securely generated secrets, and run Prisma migrations as part of the release process.

## License

No license has been specified for this repository.
