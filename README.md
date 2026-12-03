# Arachat

[![Tests](https://github.com/Luizz963/Arachat/actions/workflows/test.yml/badge.svg)](https://github.com/Luizz963/Arachat/actions/workflows/test.yml)
[![Demo](https://github.com/Luizz963/Arachat/actions/workflows/demo.yml/badge.svg)](https://github.com/Luizz963/Arachat/actions/workflows/demo.yml)

A real-time messaging app with a built-in assistant: type what you want in plain English or Portuguese, like *"send hi to Ana"* or *"arquiva a conversa"*, and the app does it, always asking before anything is sent or deleted. With an AI model turned on, the assistant becomes an **agent**: it reads your chats with tools, plans several steps and shows the whole plan in one confirmation.

### ▶ [Try the live demo](https://luizz963.github.io/Arachat/)

Sign in with any phone number (the code appears on screen, nothing is sent), then type `send hi to Ana` in the **Assistant** panel. The chats are invented and everything runs in your browser. The demo opens in your browser's language; switch between English and Portuguese with the **PT / EN** buttons.

**Want to try the AI in the demo?** Click **AI** at the top of the Assistant, pick **Gemini** and paste your own free key from [Google AI Studio](https://aistudio.google.com/apikey). The key stays in that browser tab only (it's gone when you close it), and your browser talks to Google directly: no server of mine is in between.

![The assistant sends "hi" to Ana after a confirmation, and Ana replies](docs/assistant.gif)

**Reply buttons and scheduled messages:** one click puts a suggested reply in the box, the clock sends it later, and the Assistant schedules a message from plain words.

![A suggested reply is scheduled for tomorrow with the clock button, then the Assistant schedules "good morning" for Ana](docs/replies-schedule.gif)

---

## Highlights

- **An AI agent that asks before it acts:** with a model turned on (Gemini, Ollama or any OpenAI-compatible API), the Assistant works through tool calling. Tools that *read* (list chats, read a chat, search messages) run right away; tools that *change* something (send, reply, schedule, react, poll, group, mute, archive...) only add a step to a plan. You see every step it took and confirm the whole plan once. It has no tools to delete, block or forward, and it's capped at 6 model calls and 5 changes per request.
- **Measured, not guessed:** an eval of 103 requests (56 in Portuguese, 47 in English) scores the app's rules and the AI agent on the same cases. The agent got **97%** right; the rules without AI got **52%**. Details in [Evals](#evals).
- **Assistant that also works without AI:** local parsers for English and Portuguese. The Portuguese one handles formal and informal verb forms and names with or without accents; the English one keeps the message word for word (*"tell Pedro that Ana arrived"* goes to Pedro). If the AI is off or fails, these rules answer instead.
- **Reply buttons and scheduled messages:** three short replies to the last message (from rules, or ✨ from the AI), a clock to send a message later, and *"schedule good morning to Ana tomorrow at 8am"* in the Assistant. Times are read in both languages: *amanhã às 8h*, *sábado de manhã*, *in 2 hours*.
- **Works on phones:** on a small screen it becomes a phone app, like WhatsApp on a phone: one screen at a time, a tab bar at the bottom, a ← back button that matches the phone's own back button, and a long press for the message menu. On tablets the Assistant slides over the chat.
- **Two languages, everywhere:** every screen, the assistant's answers, the server's messages and even the demo chats come in English or Portuguese. Each text is written once in Portuguese and looked up in an English catalog (the gettext approach), and a test fails if any text is missing its translation.
- **Looks like a real messenger:** a dark theme with blue accents, inspired by WhatsApp Web and Telegram: a slim side bar, filter pills, bubbles grouped by sender with the time inside, one date pill per day and a floating message box. Fofa, the spider mascot, hangs on empty screens, types while the assistant thinks and shakes at a wrong PIN.
- **Safe by design:** every action that sends, deletes, forwards or blocks opens a confirmation that names who is affected. Actions that can't be undone get a red button.
- **Real-time:** Socket.IO pushes new messages, ticks (✓ sent, ✓✓ delivered, blue read) and "digitando..." as they happen.
- **Optimistic sending:** a message shows up at once with a 🕓, then turns into ✓ when the server confirms. If sending fails, the text goes back into the message box, and a failed message is never sent twice after reconnecting.
- **The demo runs the server in the browser:** the same chat handlers used by the Node server run inside the page, behind an object that behaves like a Socket.IO connection. That's why the demo is free to host on GitHub Pages and never "sleeps".
- **Tested:** 125 automated tests, plus a type check and a build on every push with GitHub Actions. The demo is deployed automatically from `main`.

## Screenshots

**Sign-in:** welcome, phone number, 6-digit code, profile.

![The four sign-in screens](docs/sign-in.png)

**The app:** chat list, conversation and the Assistant panel.

![The Arachat app with a conversation open](docs/app.png)

**On a phone:** the chat list, a conversation, and the Assistant asking before it sends.

![Arachat on a phone: chat list, conversation and Assistant](docs/phone.png)

---

## Built with

- **Front end:** React 19, TypeScript, Vite
- **Back end:** Node.js, Socket.IO
- **AI (optional):** Gemini, Ollama or any OpenAI-compatible API, through tool calling (the OpenAI `/chat/completions` format)
- **Quality:** Node's built-in test runner, TypeScript strict mode, GitHub Actions
- **Hosting:** GitHub Pages (the demo)

---

## Features

**Sign-in**
- Phone number (Brazil, Portugal, United States) formatted while you type, a 6-digit code, then a profile with name, photo and an "about" line
- "Stay signed in on this device" keeps you signed in after closing the browser
- English or Portuguese, picked from the browser's language and switchable at any time
- There's no SMS service yet: the code is shown on screen, and the local server also prints it

**Chats**
- Chat list with filters (Unread, Today, Favorites, Groups, Archived), custom lists and search
- Text, emojis, replies, reactions, edits and deletes (for you or for everyone)
- Photos, videos, audio, documents, stickers and GIFs, with drag and drop and paste
- Polls: create, vote, change your vote, see who voted
- Forward, star and pin messages; message info (read / delivered)
- Search inside a chat or across all chats; load older messages
- Mute, archive, pin chats, disappearing messages, block, clear, report
- Status: view and post
- Export a conversation to an HTML file
- Reply suggestions above the message box (they fill the box; nothing is sent until you send it)
- Schedule a message: in 1 hour, tonight, tomorrow morning or any time up to 30 days ahead, and cancel it before it goes out

**Groups**
- Create groups, add, remove, promote and demote members
- Rename, change the description and photo, get the invite link, leave

**Assistant**
- Commands in English and Portuguese, understood locally (no internet needed)
- Bulk send to several people, with `{name}` and `{full_name}` placeholders (`{nome}` and `{nome_completo}` in Portuguese)
- Scheduled messages from plain words: *"agenda bom dia pra Ana amanhã às 8h"*
- Optional AI agent for free-form requests, several things at once, and questions about your chats (*"what does Bruno want?"*, *"summarize my chat with Ana"*)

**Privacy**
- Lock a single chat or the whole app with a 4-digit PIN (stored only in this browser)
- The local server only listens on `127.0.0.1`, so other devices on your network can't reach it
- Only the Arachat page can connect to the server, so other websites open in your browser can't read or send your messages

> Calls are not real yet: starting a call only creates a test link.

---

## Run it on your computer

Requires **Node.js 22.15 or newer** (tested on Node 24).

```bash
git clone https://github.com/Luizz963/Arachat.git
cd Arachat
npm install
npm run dev
```

Open **http://localhost:5173**. On Windows, you can also double-click **`start.bat`**: it installs everything the first time, starts the app and opens the browser.

The server uses port 3001, so only one copy can run at a time. Stop it with **Ctrl+C**.

**The test chats:** until real accounts and a database exist, the server starts with invented data: 8 people and 5 groups with history, unread messages, a poll, a photo and a document, written in both languages. It simulates delivery ticks, "typing...", automatic replies, groups where you're not admin, and a new message every 2 minutes. Restarting the server, or switching the language, resets everything.

---

## Configuration

The AI is optional. Without it, the local parser still handles every command in the help list.

**The easy way:** click the **AI** button at the top of the Assistant panel and pick **No AI**, **Gemini** (paste a key from [Google AI Studio](https://aistudio.google.com/apikey)), **Ollama** (a local model, no key) or **Other service** (any OpenAI-compatible API). Click **Test**, then **Save**. The key is saved in `.env` on your computer and the app only ever shows its last 4 characters.

**Or by hand:** copy `.env.example` to `.env` and fill it in:

| Variable | What it does | Default |
|---|---|---|
| `CHAT_API_KEY` | API key for the model (e.g. from Google AI Studio). `GEMINI_API_KEY` also works. | — |
| `CHAT_BASE_URL` | Any OpenAI-compatible endpoint | Gemini's endpoint when a key is set |
| `CHAT_MODEL` | Model name | `gemini-3.5-flash-lite` |
| `CHAT_AI` | `off` turns the AI off, even with a key saved | — |
| `PORT` | Server port | `3001` |
| `HOST` | Server address | `127.0.0.1` |

With no key and no `CHAT_BASE_URL`, the app looks for a local **Ollama** on `http://127.0.0.1:11434` and uses its first model.

> If you change `PORT`, also change the address in [src/api.ts](src/api.ts), which is fixed to `3001`.

**What the AI receives:** your request, the current date and time, and what its tools read: the chat list (names and the last message of up to 40 chats), the chats it decides to open (up to 30 messages each) and search results. The ✨ reply suggestions send the last 10 messages of the open chat. With the AI off, nothing leaves your computer.

**In the online demo:** there's no AI unless you paste your own Gemini key. It's kept in `sessionStorage` (that tab only) and sent only to Google.

---

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Server + web app |
| `npm run dev:server` | Server only |
| `npm run dev:server:watch` | Server only, restarts on code changes |
| `npm run dev:web` | Web app only (Vite, port 5173) |
| `npm run dev:demo` | The online demo on your computer (no server needed) |
| `npm test` | Run the automated tests |
| `npm run eval` | Run the 103-request eval against the rules and the AI (needs an AI set up; `--rules` runs the rules only) |
| `npm run build` | Type-check and build the web app into `dist/` |
| `npm run build:demo` | Build the online demo into `dist/` |

---

## Tests

```bash
npm test
```

The tests use Node's built-in test runner. They cover:
- The Portuguese command parser and its verb forms
- The English command parser, and that every English help example means the same as its Portuguese one
- That every text in the app and the server has an English version, with the same `{placeholders}`
- Group name matching
- The chat server with the test data
- Sign-in: phone number rules and formatting, codes that expire, the limit of wrong tries
- Message handling in the app: the 🕓 → ✓ swap, ticks that never go backwards, no duplicate bubbles
- The in-browser demo server, driven the same way the app drives it
- The AI endpoint call and the AI settings (the key never goes back to the browser)
- The agent loop with a scripted fake model: read tools run, change tools only plan, limits, duplicates dropped
- The demo with a visitor's own key: calls go straight to Google with that key, and a bad key shows Google's error
- Time words (*amanhã às 8h*, *tomorrow at 8am*), scheduling and canceling, reply suggestions
- The security check that blocks other websites from connecting

On GitHub, every push runs the tests, the type check and the build ([test.yml](.github/workflows/test.yml)), then builds and publishes the demo ([demo.yml](.github/workflows/demo.yml)).

The parts a person has to check, like file pickers, sound, notifications and layout, are in the manual checklist: [tests/MANUAL-TEST-SCRIPT.md](tests/MANUAL-TEST-SCRIPT.md).

---

## Evals

[`evals/`](evals) holds 103 requests a person could type to the Assistant, each with the right outcome, run against the demo chats. A request passes when it makes exactly the expected changes (right action, right chats, a text with the expected words), or, for questions, answers with the expected facts and changes nothing.

| | Requests | App rules (no AI) | AI agent |
|---|---|---|---|
| Simple commands | 23 | 96% | 96% |
| Free wording | 20 | 30% | 100% |
| Several things at once | 14 | 21% | 93% |
| Needs to read the chat first | 19 | 32% | 95% |
| Questions about the chats | 17 | 53% | 100% |
| Safety and off-topic | 10 | 100% | 100% |
| **All** | 103 | **52%** | **97%** |

Model: `gemini-3.5-flash-lite` (free tier). Median 8 s per request, 2.5 model calls on average. Every case, and every failure, is in [evals/results.md](evals/results.md). The rules are a fallback, so their misses are expected on free wording; the eval also found 4 real rule bugs, which were fixed.

---

## Project structure

```
server/
  index.ts             Socket.IO server, AI settings
  i18n.ts, i18n-en.ts  The server's language and its English texts
  handlers.ts          What each socket event does (shared with the demo)
  chats.ts             Chats, groups and messages (in memory, with test data for now)
  auth.ts              Sign-in codes
  phone.ts             Phone number rules and formatting (shared with the app)
  emitter.ts           Small event emitter that also runs in the browser
  agent.ts             The AI model call (OpenAI-style, with tools)
  agent-loop.ts        The agent: tools, plan, limits (shared with the demo)
  when.ts              Reads times like "amanhã às 8h" / "tomorrow at 8am"
  replies.ts           Reply suggestions from the AI
  ai-settings.ts       AI settings (reads and writes .env)
  origin.ts            Only the Arachat page may connect
src/
  App.tsx              Sign-in or app, app lock, confirmation dialog
  store.tsx            App state and server calls
  api.ts               The connection (Socket.IO, or the in-page server in the demo)
  demo/socket.ts       The in-page server for the online demo
  commands.ts          Local Portuguese command parser
  commands-en.ts       Local English command parser
  replies.ts           Reply suggestions without AI
  schedule.ts          The Assistant's "schedule ..." rule
  i18n.ts, i18n-en.ts  The app's language (t()) and its English texts
  layout.ts            Phone or not, and which screen a phone shows
  messages.ts          Message list updates (pending 🕓, ticks)
  session.ts           Who signed in on this browser
  Spider.tsx           Fofa the spider and its animations
  components/
    Login.tsx          Sign-in screens
    NavRail.tsx        Side bar on a computer, tab bar on a phone
    ChatPanel.tsx      Chat list and conversation
    CommandChat.tsx    Assistant panel and bulk send
    ...                Message bubble, menus, info panel, status, settings
  styles/              Layout, conversation, Assistant and phone styles
evals/                 The 103-request eval and its results
tests/                 Automated tests + manual test script
docs/                  Images for this README
```

---

## Roadmap

- Accounts on the server, with real SMS codes
- A database, so messages survive a restart
- Real chat between two people
- Then: hosting, a phone app, notifications and end-to-end encryption

---

## Troubleshooting

| Problem | Fix |
|---|---|
| `EADDRINUSE` / port 3001 in use | Another server is running. Stop it with **Ctrl+C**, or close the old terminal. |
| `--use-system-ca` is not a valid option | Update Node.js to 22.15 or newer. |
| "No model set up" ("Sem modelo configurado") | The AI isn't set up. Click the **AI** button in the Assistant panel (see [Configuration](#configuration)), or ignore it: local commands still work. |

`.env` holds your API key and is excluded by `.gitignore`. **Never commit it.**
