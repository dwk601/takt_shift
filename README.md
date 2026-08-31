# takt_shift

WebMCP production-scheduling sandbox. Signed-in users inspect a synthetic factory, optimize an isolated scenario, compare it to the committed baseline, and request human approval. Agents cannot commit.

## Setup

```bash
npm install
cp .env.example .env.local   # set BETTER_AUTH_SECRET
npm run db:migrate
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Sandbox is at `/workspace`.

Production is a long-lived Node process (`npm start`) with SQLite on a host volume. One instance.

## Checks

```bash
npx tsc --noEmit
npm run check
npx tsx verify/run-all.ts
```
