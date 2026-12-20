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
4. Build command: `npm install`
5. Start command: `npm start`
6. In BotFather, configure the Mini App domain to match `PUBLIC_URL` if required by Telegram.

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
Withdrawal approval records an admin decision; it does not send airtime. Connect a trusted VTU provider API before advertising automatic airtime delivery. Approve a request only after airtime has actually been sent. Task claims currently use the configured task type and referral check; external channel membership or screenshot-proof verification is not implemented in this starter. Add provider-specific verification before paying rewards for external actions.


## Admin panel
Open Profile → Admin Panel (visible to admins only). Tabs: Overview (stats, 7-day signups, top referrers), Withdrawals (pending/approved/rejected, copy number, approve or reject+refund with a note, user is notified by the bot), Users (search, sort, ban, adjust balance, message, make admin), Tasks (create/edit/pause/delete, claim counts), Gift codes (generate, enable/disable, delete), Channels (add/remove with bot-admin check), Broadcast (text, photo, buttons, progress), Settings (app name, bonus, limits, withdrawals switch, maintenance mode), Admins, Activity log.
Admins listed in `ADMIN_IDS` are permanent; more can be added from the panel.
