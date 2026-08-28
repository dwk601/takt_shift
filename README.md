# takt_shift

A TanStack Start + React WebMCP production-scheduling sandbox. Signed-in users can inspect the synthetic factory, create an isolated schedule scenario, optimize it, compare it with the committed baseline, and request human approval. Each user's committed baseline and current scenario are persisted in SQLite.

## Local development

```bash
npm install
cp .env.example .env.local
# Set BETTER_AUTH_SECRET. Generate one with:
npx auth@latest secret
npm run db:migrate
npm run dev
```

The development server runs at `http://localhost:3000`. The production build is run with `npm run build`; the long-lived production process is `npm start`.

## Coolify deployment

- Create **one Application resource** using this Dockerfile. Do not create a Coolify Database resource or a second container.
- Add Persistent Storage with destination **`/data`**, as a directory. A bind mount such as `/var/lib/takt_shift` → `/data` keeps the SQLite file on the host. Never mount `takt.db` as a single file.
- Set `DATABASE_URL=file:/data/takt.db`, `PORT=3000`, `BETTER_AUTH_URL` to the public origin, and `BETTER_AUTH_SECRET` as a Coolify **secret**.
- Run one instance. Disable rolling or zero-downtime deployments so two processes never write the same SQLite file. Preview deployments must not mount the production volume.

`server.mjs` still migrates on boot in production, before the container starts listening. The `/data` directory is the durable store; the database is not baked into the image.

## Checks

```bash
npx tsc --noEmit
npm run check
npx tsx verify/run-all.ts
```
