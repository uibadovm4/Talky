# Copilot Project Memory

## Persistent preferences

- At the start of work in this project, check this file for durable user preferences and project context.
- Preserve important preferences shared by the user here so they remain available in future sessions.
- The user explicitly asked not to forget the `.copilot/memory.md` file and wants it treated as persistent, skill-like project guidance.
- Keep this file focused on durable context and preferences; do not use it as a task plan or temporary notes.

## Project context

- Project: Talky, a modular React + TypeScript + Vite messaging UI.
- UI language: Turkish.
- Design direction: Material Design 3, with persistent light and dark themes.
- Authentication, user-account, friendships, and presence storage use Drizzle ORM with SQLite/libSQL (Turso in production); do not reintroduce Prisma or PostgreSQL.
- The friends/discovery phase adds authenticated friend requests, friendships, blocking, username search, and Socket.IO presence; keep future work modular and preserve these behaviors.
- Live presence currently tracks sockets per process; use a shared adapter/storage design before horizontal API scaling.
- Vercel serverless functions use a warm-instance libSQL client singleton. Socket.IO remains on a long-lived Node host because Vercel Functions cannot host persistent WebSockets; `VITE_SOCKET_URL` points to that host in production.
- Direct messages use authenticated conversation APIs and the existing Drizzle `conversations`, `conversation_members`, `messages`, and `attachments` tables. Direct conversations are unique per friend pair; all reads and sends verify membership.
- Direct conversations are no longer restricted to existing friendships: authenticated users may open a direct chat from user search/profile unless either user has blocked the other. Call initiation remains friendship-restricted.
- CallOverlay can be minimized to a floating control; users can use search/messages navigation while a call remains active.
- New attachment bytes belong in a private S3-compatible object store, never in a database BLOB. The `attachments` table stores safe metadata and an internal storage key; `/api/attachments/:id` checks conversation membership before streaming or downloading. Upload intents are short-lived and scoped to the uploading user and conversation.
- S3-compatible storage is optional for text messaging. Backend-only `S3_*` credentials enable short-lived presigned POST uploads. Keep the bucket private, configure frontend-origin CORS for POST, and expire abandoned objects under the pending prefix. File size, extension/MIME pairing, signatures, and DOCX/XLSX package contents are validated before creating the message.
- Chat media is rendered through the authenticated API; do not expose object-store URLs or credentials to clients.
- REST writes are the source of truth for messages. Socket.IO `message:send` verifies the persisted message, authenticated sender, direct-conversation membership, friendship, and block state before publishing; retain `message:notify` as a compatibility alias. `ChatView` merges by message ID to dedupe REST, socket, and reconnect history.
- Socket.IO authenticates the HttpOnly session cookie and uses server-assigned user rooms. On reconnect, active message history and the conversation list refresh; undelivered incoming messages replay from Turso with client acknowledgements. `message:delivered` and `message:read` receipts are persisted and sent to the original sender. `typing:start`/`typing:stop` are relayed only to verified direct-conversation friends.
- Migration `0004_long_paladin` adds nullable message delivery/read timestamps and marks pre-existing messages delivered to avoid replaying old history as pending.
- One-to-one voice/video calls use WebRTC with authenticated Socket.IO signaling; signaling verifies friendship/block state, while short-lived coturn REST credentials are issued by the authenticated API. Never expose the TURN shared secret in frontend configuration.
- Call signaling and presence are process-local on the long-lived Node Socket.IO host; multi-instance deployments need shared Socket.IO and call-state coordination. Media is peer-to-peer and is not recorded.
- Same-origin Socket.IO proxy requests without an Origin/Referer are allowed only from loopback in development; production still requires an allowed Origin or Referer.
