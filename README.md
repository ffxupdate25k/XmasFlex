# Xmas Flex Telegram Mini App

This project follows the same flat-file `srv-*` / `web-*` layout as the sample ZIP you supplied. There are no nested source or public folders.

## Files
- `srv-index.js`: Express entry point and static web-file serving.
- `srv-config.js`: bot, URL, admin and port configuration.
- `srv-db.js`: PostgreSQL schema and defaults.
- `srv-auth.js`: Telegram Mini App `initData` validation and admin guard.
- `srv-route-user.js`: user, task, gift-code and withdrawal APIs.
- `srv-route-admin.js`: admin stats, users, balance adjustments, tasks, gift codes, settings and withdrawal reviews.
- `srv-route-webhook.js`, `srv-telegram.js`: Telegram `/start`, webhook and Mini App menu setup.
- `web-index.html`, `web-style.css`, `web-app.js`, `web-api.js`: frontend.

## Deploy
1. Create a PostgreSQL database (Render PostgreSQL or another provider).
2. Upload the contents of this ZIP to the root of your service. Keep the files together; do not put them inside another folder.
3. Set environment variables:
   - `BOT_TOKEN`: token from BotFather.
   - `DATABASE_URL`: PostgreSQL connection string.
   - `PUBLIC_URL`: public HTTPS URL of this service.
   - `ADMIN_IDS`: comma-separated Telegram user IDs. Defaults to `7995243814`.
   - `BOT_USERNAME` (optional): looked up from Telegram automatically if not set. `MINIAPP_SHORTNAME` (optional): only if you use a named Mini App link (`t.me/Bot/short?startapp=`).
4. Build command: `npm install`
5. Start command: `npm start`
6. In BotFather, configure the Mini App domain to match `PUBLIC_URL` if required by Telegram.
7. Invite links are `https://t.me/<bot>?startapp=ref_<inviter Telegram ID>`. **This needs a Main Mini App**: BotFather → your bot → Bot Settings → Configure Mini App → Enable Mini App → set the URL to `PUBLIC_URL`. (`t.me/<bot>?start=<ID>` links also still work.)

The server creates the PostgreSQL tables automatically on first start. Do not share your bot token or database URL.

## Included features
- Telegram account authentication using signed Mini App init data.
- Airtime reward balance, earnings, activity history and referrals.
- MTN, Airtel, Glo and 9mobile withdrawal requests.
- Task creation and reward claiming.
- Gift-code creation and redemption.
- Admin dashboard, user lookup, balance adjustment, withdrawal review and settings.
- Soft green styling with dark and light themes.

## Important operational note
Withdrawal approval records an admin decision; it does not send airtime. Connect a trusted VTU provider API before advertising automatic airtime delivery. Approve a request only after airtime has actually been sent. Tasks are verified by a countdown, a real channel/group membership check, an admin-reviewed screenshot, or a referral (see Tasks below).


## Admin panel
Open Profile → Admin Panel (visible to admins only). Tabs: Overview (stats, 7-day signups, top referrers), Withdrawals (pending/approved/rejected, copy number, approve or reject+refund with a note, user is notified by the bot), Users (search, sort, ban, adjust balance, message, make admin), Tasks (create/edit/pause/delete, claim counts), Gift codes (generate, enable/disable, delete), Channels (add/remove with bot-admin check), Broadcast (text, photo, buttons, progress), Settings (app name, bonus, limits, withdrawals switch, maintenance mode), Admins, Activity log.
Admins listed in `ADMIN_IDS` are permanent; more can be added from the panel.


## Tasks (ported from NexBit, plus screenshot proof)
Every task has a **verification type**:
- **Timer**: the user taps *Start & Verify*, the link opens, a server-side countdown runs, and the reward is credited automatically when it ends.
- **Auto**: the user joins a channel/group and taps *Verify*; the bot checks membership with `getChatMember`. The bot must be an admin there (checked when you save the task).
- **Screenshot** (new): the user opens the link, completes the task and uploads a screenshot (shrunk in the browser, stored in PostgreSQL). It appears in **Admin → Proofs**. Approving pays the reward and notifies the user; rejecting (with an optional reason) lets the user upload again. Admins get a Telegram message when a new proof arrives, and the Overview shows how many are waiting.
- **Referral**: claimable once the user has invited at least one friend.

Shared NexBit features: tasks are grouped into phases (Telegram → Telegram Bot → External Link) that the user works through in order, with an automatic move to the next phase; the phase is derived from the link, never picked by hand; finished tasks disappear and an "all done" message appears; **maximum users per task** (0 = unlimited, the task is removed automatically when full); **Move Up / Move Down** ordering saved instantly; edit, pause/resume and delete.

New files: `srv-task-rules.js`, `srv-tasks.js`, `srv-route-proof.js`, `web-tasks.js`, `web-page-admin-proofs.js`. The database migrates itself on start (new `xf_tasks` columns and the `xf_task_submissions` table); existing tasks and claims are kept.


## Referral rewards (Admin → Settings → Referral reward)
The invite link is `https://t.me/<bot>?startapp=ref_<telegram id>`. The inviter is saved as a *pending* referral the moment the friend opens the Mini App (the referrer sees them as "Waiting"), but **nothing is paid until the friend has joined every required channel and reached the dashboard** (the server re-checks channel membership itself).
- **One step**: the full reward (*Reward*) drops once, at that moment.
- **Two steps**: *Step 1* drops at that moment; *Step 2* drops when the friend has completed *N* tasks (you choose N). Any completed task counts.
- Switching the mode later only affects rewards not yet paid. Users referred before this update count as already paid.
- A friend can be attached to an inviter only until they first reach the dashboard (so existing users can't be re-assigned, and a friend who met the bot first via `t.me/<bot>?start=ref_ID` still counts).
- **Invited** = friends who opened your link, **Qualified** = friends who passed step 1. The "invite a friend" task needs one qualified friend.

## Telegram alerts (Profile → Telegram alerts)
Telegram only lets a bot message people who pressed *Start*. Turning alerts on for a user who hasn't started the bot shows a "Start the bot first" prompt that opens `t.me/<bot>?start=notify`; as soon as the bot receives that, alerts switch on. Alerts cover referral rewards, screenshot approvals and withdrawal decisions. With alerts off (or the bot blocked) everything else in the app works exactly the same; the bot just stays quiet. Admin broadcasts and direct admin messages are sent regardless.

## Permission to message
On open, the Mini App asks Telegram for permission for the bot to message the user. When they accept, the bot automatically sends the welcome message and alerts are switched on. If they decline, nothing breaks and they aren't asked again for a week.
