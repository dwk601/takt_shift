# takt_shift

A TanStack Start + React WebMCP production-scheduling sandbox. Signed-in users can inspect the synthetic factory, create an isolated schedule scenario, optimize it, compare it with the committed baseline, and request human approval. Each user's committed baseline and current scenario are persisted in SQLite.

## Local development

```bash
npm install
cp .env.example .env.local
# Add Clerk keys to .env.local
npm run dev
```

The development server runs at `http://localhost:3000`. The production build is run with `npm run build`; the long-lived production process is `npm start`.

## Coolify deployment

- Create **one Application resource** using this Dockerfile. Do not create a Coolify Database resource or a second container.
- Add Persistent Storage with destination **`/data`**, as a directory. A bind mount such as `/var/lib/takt_shift` → `/data` keeps the SQLite file on the host. Never mount `takt.db` as a single file.
- Set `DATABASE_URL=file:/data/takt.db`, `PORT=3000`, `VITE_CLERK_PUBLISHABLE_KEY` as both the Docker build argument and runtime environment value, and `CLERK_SECRET_KEY` as a secret runtime environment value.
- Run one instance. Disable rolling or zero-downtime deployments so two processes never write the same SQLite file. Preview deployments must not mount the production volume.
- Use a production Clerk instance and configure the production domain in the Clerk dashboard.

The container runs migrations before it starts listening. The `/data` directory is the durable store; the database is not baked into the image.

## Checks

```bash
npx tsc --noEmit
npm run check
npx tsx verify/run-all.ts
```
