# The demo's AI (Cloudflare Worker)

The online demo runs on GitHub Pages, which can't keep a secret. So the page doesn't call Gemini
itself: it calls this small Worker, and the Worker calls Gemini with the key.

```
demo page (agent loop, invented chats) ──POST /chat──▶ Worker ──▶ Google Gemini
                                         ◀── tool calls / answer ──
```

What the Worker checks before spending anything:

- **Who is calling**: only the pages in `ALLOWED_ORIGINS` (the demo).
- **What is asked**: only the Arachat agent: its instructions, its 10 tools, at most 40 messages
  and 96 KB. Anything else gets `400`, so the key can't be used as a free general chatbot.
- **How much**: `PER_VISITOR` model calls per visitor per day and `PER_DAY` for everyone together
  (one request to the Assistant is about 2–3 calls). Visitors are counted by a hash of their IP that
  changes every day; the addresses are never stored.
- **Which model and how long**: the Worker picks the model, `temperature: 0` and `max_tokens: 1500`;
  the page can't change them.

When it says no (limit, Gemini busy), the demo quietly falls back to the Assistant's own rules.

## Deploy

1. **A Gemini key with no billing.** In [Google AI Studio](https://aistudio.google.com/apikey),
   create a key in a **new Google Cloud project that has no billing account**. Then the worst case
   is that the free quota runs out for the day; it can never cost money. Don't reuse your own key.
2. **A Cloudflare account** (free): <https://dash.cloudflare.com/sign-up>.
3. From this folder:

   ```sh
   cd proxy
   npx wrangler login
   npx wrangler secret put GEMINI_API_KEY   # paste the key when it asks; it never goes in a file
   npx wrangler deploy
   ```

   `deploy` prints the address, like `https://arachat-ai.<your-name>.workers.dev`.
4. Put it in [`.env.demo`](../.env.demo), with `/chat` at the end, and push:

   ```sh
   VITE_AI_PROXY_URL=https://arachat-ai.<your-name>.workers.dev/chat
   ```

To try it with `npm run dev:demo` first, add `http://localhost:5173` to `ALLOWED_ORIGINS` in
[`wrangler.toml`](wrangler.toml) and deploy again.

## Settings

In [`wrangler.toml`](wrangler.toml): `ALLOWED_ORIGINS`, `MODEL`, `PER_VISITOR`, `PER_DAY`. Change and
`npx wrangler deploy`. To turn the AI off at once: `npx wrangler delete` (the demo keeps working with
its rules), or delete the key in AI Studio.

## Tests

`npm test` runs [`tests/proxy.test.ts`](../tests/proxy.test.ts): the Worker in Node with a fake Gemini,
so no key and no internet. It also checks that the Worker's list of tools matches the agent's.
