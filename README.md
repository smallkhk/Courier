# CallMate

Your AI voice takes your phone calls. Call someone from your phone, put it on speaker next to your laptop, and press **Start call**. The AI hears them through the laptop mic and answers through the speakers, speaking as you, in your cloned voice if you like. It only talks about what you told it to, and each call is summarised so the next one picks up where the last one ended.

- **Voice and AI:** ElevenLabs Agents, with **Claude Haiku 5.5** chosen inside ElevenLabs as the brain. ElevenLabs bills you for both, so there's no separate AI account or API credit.
- **Payments:** your own USDT gateway on **TRC20** and **BEP20**. Customers send USDT to your wallet, the app watches the chain and credits them automatically.
- **Stack:** Next.js 16, TypeScript, SQLite (`node:sqlite`, built into Node 22.13+).

## Run it

```bash
cp .env.example .env    # add ELEVENLABS_API_KEY and your USDT wallet addresses
npm install
npm run dev             # http://localhost:3000
npm run watch-payments  # in a second terminal: credits USDT payments in the background
                        # (on cPanel use a once-a-minute Cron Job with scripts/scan-payments-once.ts)
```

Other commands:

```bash
npm test                                    # payments, billing, account isolation, call prompt, clone consent
npm run typecheck
npm run add-credit -- someone@example.com 5 # give an account $5 by hand
npm run approve-deposit -- <deposit-id>     # credit a top-up that is waiting for review
```

## How it works

**Pages:** Home (balance, callers, recent calls) · My profile · Callers (setup + live call) · Voices · Wallet.

1. **My profile:** your name, what people call you, where you live, about you, how you talk.
2. **Callers:** each person you call: who they are to you, about them, how you two talk, their location and time zone, the call language, the voice, and how the call opens. The AI can wait for them to say hello, greet first with good morning/afternoon/evening in their time zone, or use your own opening line.
3. **Calling:** write today's topics, then press Start call. The server builds the AI's instructions from your profile, the caller, today's topics and the last 3 call summaries, and sets them on your ElevenLabs agent. The browser only gets a short-lived link, so nobody can change the instructions from the browser.
4. **Live screen:** timer, live transcript, **Wrap up** (the AI finishes its point, says goodbye, then the call ends), Mute AI's ears, End now.
5. **After the call:** the app bills the call by the second using the length ElevenLabs reports, and saves the transcript and ElevenLabs' summary for next time.

### Voices

- 6 built-in voices.
- **Voice library:** search thousands of ElevenLabs voices by accent, gender or language, play samples, and save the ones you like.
- **Clone your voice:** the customer reads a consent statement with 4 random code words, then keeps talking for at least a minute. The recording is transcribed, and the clone is only made if the code words are in it. That makes it hard to clone someone else's voice from an old recording. Clones are private to the account, with a limit of 1 per account (`MAX_CLONES_PER_ACCOUNT`).

### USDT top-ups

1. The customer picks a network and an amount, e.g. 10 USDT.
2. The app asks for a **unique exact amount**, e.g. **10.37 USDT**, valid for 1 hour, and shows your wallet address with a QR code. The cents are what tie the payment to that customer.
3. The watcher (`npm run watch-payments`, plus the wallet page while it's open) reads incoming USDT transfers to your wallets every ~20 seconds. TRC20 uses TronGrid; BEP20 uses a BNB Chain node. A confirmed transfer with the exact amount credits that customer.
4. Customers can also paste their transaction hash to check straight away.
5. Every transaction hash is credited only once.
6. If the amount received is different (usually an exchange took its fee out), the top-up goes to **review**. Confirm with the customer that it's theirs, then run `npm run approve-deposit -- <id>`.

## Live voice changer (`/changer` + Windows app)

Talk into your mic and come out in another voice (or your own clone), live. The output can go to the **VB-Audio Virtual Cable**, so WhatsApp, Zoom, Discord, Telegram or OBS use it as a microphone.

| Mode | How it works | Delay | Billing |
|---|---|---|---|
| ⚡ **Fast** | The browser streams the mic **straight to ElevenLabs** realtime speech-to-text; words go out as soon as they're stable to ElevenLabs streaming text-to-speech in the chosen voice | about 0.5–1 s | Prepaid 1-minute blocks renewed while running; unused time refunded on stop, measured by the server's clock |
| 🎭 **Natural** | Speech is split at short pauses in the browser; each phrase is a short upload to `/api/changer/convert`, which runs the ElevenLabs voice changer and streams the result back | about 1–2 s, keeps tone and emotion | Per second of speech converted |

**How it stays safe and works on shared hosting:**
- No long-lived connection runs through your server, so it works on shared hosting.
- The ElevenLabs key never leaves the server. Fast mode gets 15-minute **single-use tokens** from `/api/changer/start` and `/api/changer/token`.
- ElevenLabs has no real-time voice changer that accepts streaming input, so ~100 ms isn't possible through their API.

**Fast mode limitation:** a technically skilled user could tamper with the browser to keep a connection open past their paid block. The most they can gain is roughly the time that connection stays open. Natural mode is billed exactly.

**Options:** push-to-talk (hold Space, or press Ctrl+Shift+Space anywhere in the desktop app), hear yourself, pick mic and output device, live mic and voice meters.

**Windows app:** `desktop/`, a small Electron shell around the `/changer` page. It adds a tray icon, keeps running in the background, and has the global talk hotkey. See `desktop/README.md`.

## Hosting on Namecheap / cPanel

Paste this in cPanel → Terminal. It installs (or updates) everything into `~/voiceapp`:

```
bash <(curl -fsSL https://raw.githubusercontent.com/smallkhk/Courier/claude/voice-practice/scripts/install-cpanel.sh)
```

GitHub Actions (`.github/workflows/voice-release.yml`) builds `voice.zip` and the Windows installer `VoiceChanger-Setup.exe` on every push and publishes them on the **voice-latest** release.

See **[docs/NAMECHEAP.md](docs/NAMECHEAP.md)**.

1. `npm run package:namecheap` builds `deploy/voice.zip`, a self-contained app (Next.js standalone) that needs no `npm install` on the server.
2. Upload it with the startup file `app.cjs`.
3. Add a `.env`.
4. Add one Cron Job for payments.

## Admin panel (`/admin`)

1. Put your email in `ADMIN_EMAILS` in `.env`.
2. Sign up with that email. An **Admin** button then appears in the header.

Anyone who isn't an admin gets a normal "page not found" on `/admin` and on every admin API.

- **Overview:** users, USDT received, call revenue, estimated profit after ElevenLabs cost, unused balances, top-ups waiting or needing review, and daily revenue and deposit charts.
- **Users:** search and filter (paying, blocked, admins). Each user has a full page:
  - Add or remove credit, with a reason they see in their history.
  - Block (signs them out and stops sign-in, showing your reason) or unblock.
  - Make admin or remove admin.
  - Set a new password, or sign them out everywhere.
  - Delete the account. This also deletes their cloned voice and agent on ElevenLabs.
  - See their profile, callers, voices, top-ups, calls with transcripts, and full balance history.
- **Payments:** every top-up, with filters. Each transaction hash links to Tronscan or BscScan. Actions:
  - **Approve** a top-up under review.
  - **Mark paid**, entering the amount received and optionally the hash, which can't then be reused.
  - **Reject**.
- **Calls:** every call on the site, with topics, summary and full transcript.
- **Voices:** every saved and cloned voice. Removing a clone deletes it from ElevenLabs too.
- **Settings**, live as soon as you save:
  - Site name and an announcement banner shown to all users.
  - Sign-ups on/off, calls on/off (maintenance mode), top-ups on/off.
  - Price per minute, your cost per minute (for the profit figure), free sign-up credit, minimum top-up, longest call.
  - The call agent's response instruction when someone asks if the call is AI. It is applied to new calls as soon as saved.
  - USDT TRC20 and BEP20 wallet addresses.
  - AI model, voice model, and cloned voices per account (0 turns cloning off).
  - CallMate Rebuild uses the Gemini API's OpenAI-compatible endpoint with `gemini-2.5-flash-lite` by default. Get a key at [Google AI Studio](https://aistudio.google.com/app/apikey) and enter it once in Admin settings. Rebuild sends rough notes to Gemini and returns an organized outline for the user to edit before the call. The key is separate from ElevenLabs. Google says free-tier prompts may be used to improve its products.
- **Activity log:** every admin action, with who did it, to whom and when.

## What the AI won't do

Built into every call's instructions:
- It speaks as the account owner and stays within the topics and normal small talk.
- It doesn't make up facts about you, and doesn't make new promises for you.
- It never asks for or gives out passwords, PINs, one-time codes, card numbers or wallet keys, and never gives out bank account numbers or wallet addresses.
- For a direct question about AI, the call prompt uses the response instruction saved in **Admin → Settings → Calls**.

## Before going live

- **ElevenLabs plan:** check how many voices your plan can hold. Every saved library voice and every clone takes a slot.
- **BEP20 detection:** the default free node (`bsc-rpc.publicnode.com`) works but rate-limits. For production, set `BSC_RPC_URL` to your own provider node, e.g. NodeReal, QuickNode or Ankr. Also set `TRONGRID_API_KEY` (free at trongrid.io) for higher TRON limits.
- **Run the watcher** as a service (pm2, systemd) next to the web app.
- **Hosting:** SQLite needs a persistent disk. For several servers, move `lib/db.ts` to Postgres.
- **Rate limiting** on login and sign-up.
- **Laws and terms:** some places have rules about AI voices on calls, and the other person's voice is processed by ElevenLabs. Cover this in your terms of service.
