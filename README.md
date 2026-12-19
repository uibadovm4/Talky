# Talky

Talky is a responsive Material 3 messaging app with an Express API for accounts, authentication, friend discovery, presence, direct conversations, and persisted messages. Persistence uses Drizzle ORM and SQLite/libSQL through the Turso client. Private media uses an S3-compatible object store; the database stores metadata and private object keys, not new media BLOBs.

## Requirements

- Node.js 20.19+ (or 22.12+)
- SMTP credentials for password reset and email address changes
- A private S3-compatible bucket and backend credentials to enable media uploads
- For production: a Turso database and auth token

## Local setup

1. Copy `.env.example` to `.env`.
2. The example uses `DATABASE_URL="file:./data/talky.db"` for local SQLite. For Turso, set `DATABASE_URL` to your `libsql://...` database URL and set `TURSO_AUTH_TOKEN`.
3. Install packages and apply the database migration:

   ```bash
   npm install
   npm run db:migrate
   ```

4. Start both the frontend and API:

   ```bash
   npm run dev
   ```

   Open `http://localhost:5173`. Vite proxies `/api`, `/uploads`, and `/socket.io` to the Express API on port 3001. `APP_ORIGIN` must match the browser origin exactly.

SMTP is required for password-reset and email-change messages. Configure a real SMTP provider before testing these flows. Never commit `.env` or production credentials.

Media upload configuration is optional for text messages. To enable it, set `S3_BUCKET`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY` on the API host. For S3-compatible providers, set `S3_ENDPOINT` and the provider's `S3_REGION` (Cloudflare R2 uses `auto`); set `S3_FORCE_PATH_STYLE=true` when required by the provider. Keep the bucket private and configure its CORS policy to allow `POST` from the exact frontend origin, with the `Content-Type` and `x-amz-meta-upload-id` request headers. A lifecycle rule should remove objects under `${STORAGE_PREFIX}/pending/` (default: `talky/pending/`) after one day. The API only issues short-lived upload forms and authenticated download endpoints; no storage credentials or permanent public URLs are sent to the browser.

## Commands

```bash
npm run dev              # Vite and Express/Socket.IO development servers
npm run dev:web          # Frontend only
npm run dev:api          # Express API only
npm run build            # Type-check and build frontend/backend
npm run lint             # Lint project files
npm test                 # Focused backend validation/token tests
npm run db:generate      # Generate a migration from Drizzle schema changes
npm run db:migrate       # Apply generated migrations
npm run db:deploy        # Apply committed migrations during deployment
npm run db:push          # Push schema directly (development only)
npm run db:import:postgres # One-time import from an existing PostgreSQL database
npm run preview          # Preview the production frontend build
```

## Authentication and account management

- Sign-up validates and normalizes email/username; unique indexes are enforced by SQLite/libSQL.
- Passwords are bcrypt-hashed (cost 12) and must contain at least 10 characters, a lowercase letter, an uppercase letter, and a number. The bcrypt input is limited to 72 UTF-8 bytes.
- Session tokens are random, stored only as SHA-256 hashes, and sent in `HttpOnly`, `SameSite=Lax` cookies. Remembered sessions expire after 30 days; non-remembered sessions expire after 24 hours. Valid requests renew the session expiry.
- Login, registration, reset, and API routes are rate-limited. State-changing requests require the configured same-origin.
- Password reset and email-change tokens are random, one-use, hashed in the database, and expire after 30 minutes.
- Avatar uploads are limited to 3 MiB and decoded/resized to WebP with Sharp. Avatar bytes are stored in the database so uploads work on serverless filesystems.
- Protected routes are gated by the server-validated session; account/profile/password controls are in **Profilin**.

## Conversations and media

- Direct conversations are unique per user pair. Message history and text messages are persisted in Turso; conversation membership is checked on every message and media request.
- Authenticated users can open direct conversations from search/profile with users who are not necessarily friends. Mutual blocking prevents conversation creation and messaging; voice/video calls remain friendship-restricted.
- Active call windows can be minimized to a floating control so users can continue in messages or search during the call.
- REST creates each message as the source of truth; Socket.IO `message:send` publishes only an already-persisted message after the server rechecks the authenticated sender, direct-conversation membership, friendship, and block state. `message:notify` remains supported for older clients. Message IDs are merged client-side so REST responses, live events, and reconnect history do not create duplicate bubbles.
- Socket.IO reconnect uses the authenticated HttpOnly session cookie. Active chats reload persisted history and the conversation list refreshes on reconnect. Unacknowledged incoming messages are replayed from Turso after reconnect; delivery receipts are persisted and relayed to the sender. Opening a chat sends read receipts. `typing:start`/`typing:stop` are relayed only to the verified friend in that direct conversation.
- The `0004_long_paladin` migration adds `delivered_at` and `read_at`; existing messages are marked delivered during migration so they are not replayed as pending.
- The existing `attachments` table is reused for metadata. New media bytes are stored in the private object store, never in SQLite BLOB columns. The API issues short-lived presigned form uploads, checks file size, declared MIME type, and file signatures before attaching the object to a message, then serves it only to conversation members.
- Supported uploads: JPEG, PNG, GIF, WebP, MP4, MOV, WebM, MP3, M4A, OGG, WAV, PDF, DOCX, XLSX, TXT, and ZIP. SVG and executable files are intentionally unsupported. The default maximum file size is 25 MiB and the per-user quota is 512 MiB; configure `UPLOAD_MAX_FILE_BYTES` (up to 250 MiB) and `UPLOAD_USER_QUOTA_BYTES` on the backend.
- Upload progress, cancellation, retry, image/video preview, in-chat playback, protected file downloads, and browser-recorded voice messages are supported. Microphone recording requires a secure context (`localhost` or HTTPS) and user permission.
- Real object-store uploads require valid provider credentials and a private bucket. Without these values, text messaging remains available and media upload endpoints return an explicit configuration error.

## Friends and presence

- Username search is debounced, case-insensitive, excludes the current user, and respects blocking.
- Authenticated API routes support friend requests, friendships, and block/unblock actions.
- Socket.IO presence uses authenticated session cookies and real connections only. Multiple tabs/devices are tracked in one API process; users become idle after five minutes without activity and offline after a 30-second disconnect grace period.
- Socket tracking is process-local; use shared coordination before horizontally scaling Socket.IO instances.

## Voice and video calls

- One-to-one audio/video calls use browser WebRTC media streams and the existing authenticated Socket.IO connection for signaling. The server verifies both users are friends, rejects blocked/offline users, binds the call to the two authenticated sockets, expires unanswered calls, and does not record media.
- Start calls from a friend's profile or a one-to-one friend chat. Camera, microphone, and screen capture are requested only when needed; screen sharing starts only after the user presses its control.
- Browsers require `localhost` or HTTPS for microphone, camera, and screen-capture permissions. Users can test local calls in two signed-in browser profiles/devices.
- Configure `TURN_URLS` and `TURN_SHARED_SECRET` on the backend to enable coturn REST credentials. The backend issues short-lived credentials through authenticated `/api/calls/ice-servers`; the shared secret is never returned to the frontend. `STUN_URLS` defaults to a public STUN server. STUN-only calls can fail on restrictive NATs or firewalls.
- Run the Socket.IO server on a continuously available Node host. Vercel Functions cannot carry call signaling WebSockets. The current call registry is process-local, so run one Socket.IO instance unless a shared Socket.IO adapter and shared call-state store are added.
- For Vercel deployments, configure ICE/TURN variables on both the API and the long-lived Socket.IO service as needed. Do not expose `TURN_SHARED_SECRET` or commit `.env`.

## Database and migrations

The Drizzle schema is in `backend/src/schema.ts`; migration files are in `backend/migrations/`. After a schema change, run `npm run db:generate`, inspect the generated SQL, and apply it with `npm run db:migrate`. `npm run db:deploy` applies committed migrations to the configured database. Local `file:` databases live under the ignored `data/` directory. Run `npm run db:migrate` after pulling new migrations, including `0004_long_paladin`.

### Importing existing PostgreSQL data

The one-time import command uses the external `psql` executable; no PostgreSQL npm driver is kept in the application:

```powershell
$env:LEGACY_POSTGRES_URL = "postgresql://..."
npm run db:import:postgres
```

The old PostgreSQL database must be reachable and the destination must be empty. This preserves IDs, password hashes, token hashes, relationships, and timestamps for the original Prisma tables. Legacy avatar files under `AVATAR_DIRECTORY` are copied into Turso when available; set `LEGACY_AVATAR_DIRECTORY` if you staged them elsewhere. In the previous environment PostgreSQL at `localhost:5432` was unreachable, so no database records were available to transfer. The old schema also did not contain Conversation, Message, or Attachment tables. These tables are now defined in Drizzle, but historical chat data cannot be imported without a source schema and database containing it.

## Vercel deployment

- Add `DATABASE_URL` (`libsql://...`), `TURSO_AUTH_TOKEN`, `APP_ORIGIN`, and SMTP values in Vercel Project Environment Variables.
- `api/[...path].ts` exposes the Express API as a serverless function. The libSQL client is cached and reused across warm invocations.
- Apply committed migrations to Turso before deploying. Do not use `db:push` in production.
- Vercel Functions cannot host persistent WebSocket servers. Keep the existing Socket.IO architecture on a long-lived Node host, configure it with the Turso connection values and production `APP_ORIGIN`, then set the frontend build variable `VITE_SOCKET_URL` to that host. Use a custom shared parent domain and set `SESSION_COOKIE_DOMAIN` (for example `.talky.example`) so the HttpOnly session cookie reaches the socket subdomain. Local development keeps Socket.IO attached to the API server.
- Keep TLS enabled in production. Session cookies are marked `Secure` when `NODE_ENV=production`.

## Structure

- `src/`: React pages, reusable components, theme, presence, calls, and API/auth state
- `backend/src/`: Express app, validation, authentication, mail, profiles, friendships, conversations, private media access, presence, and Drizzle schema/access
- `backend/scripts/`: one-time legacy data import
- `backend/test/`: focused backend validation/token tests
- `backend/migrations/`: Drizzle SQLite/libSQL migration history


## Make it yours

- You can take the `SourceCode` and modify it how ever you want, you can even post it on your github!

```
NO LICENSE
```