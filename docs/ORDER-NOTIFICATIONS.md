# ELAM: support, owner alerts and customer updates

For the 2.6.7 update from 2.6.6. Provider information checked on **16 December 2026**.

## Start with this setup

Use **WhatsApp Business for customer support**, **Telegram for automatic alerts to you**, and the **private order page for customers**. Add customer email when you have a domain you can verify. Add automatic WhatsApp later if you want it.

| Purpose | Starting option | What you need |
| --- | --- | --- |
| Customers ask a question | WhatsApp chat and phone at +91 62389 33779 | Register that number in WhatsApp; the Business app suits a shop |
| Your phone alerts you about an order | Telegram bot | Telegram app, your own bot and your private chat ID |
| Customer checks payment and preparation | Private order link | Already part of guest checkout; no account or email needed |
| Customer receives email updates | Resend | Verified domain you own, API key and sender address |
| Customer receives automatic WhatsApp updates | Official WhatsApp Business Platform / Cloud API | Sender setup, token, approved templates and customer permission |

Telegram’s Bot Platform is free for users and developers. The Telegram-only start needs neither a sending domain nor WhatsApp API fees. Your existing website hosting/usage plan still applies. [Telegram’s official bot introduction](https://core.telegram.org/bots)

An ordinary WhatsApp chat button does not send an order alert automatically. The phone app and the Cloud API are separate setup paths.

## 1. Activate the public support number

1. Install the [WhatsApp Business app](https://business.whatsapp.com/products/business-app) on your phone and register **+91 6238933779**. Follow the app’s own migration prompts if this number already has WhatsApp chats you want to keep.
2. Set the business name to ELAM, add the logo, and enter your real support availability. You can leave hours off the website until you decide them.
3. On the site, sign in to `/admin`, then open **Shop information → Public customer support**.
4. Check **WhatsApp number** is `916238933779` and **Customer care phone** is `+916238933779`. Save support details. The update seeds these once only where existing fields were empty; it preserves already configured numbers.
5. Leave the email field blank unless you have a working support inbox. No email is required for the chat and call buttons.
6. Open `/contact` on your phone. **WhatsApp us** should open the intended chat; **Ask about wholesale** should open a draft asking for varieties, quantity, delivery PIN and required date. You decide whether to send that draft.

You can change or clear the public numbers later. They are not used as automatic owner-alert recipients unless separately configured below.

## 2. Set up your Telegram order alerts

### Create your bot

1. Install Telegram and sign in on the phone that should alert you.
2. Open the official [@BotFather](https://t.me/BotFather) account, start it, and use `/newbot`.
3. Follow its prompts to choose the bot’s display name and available username. Copy the token it gives you into your own private settings; do not post it in a chat, screenshot or GitHub commit.
4. Open the **new bot you created**, not BotFather, and tap **Start**. Send it a short message. This establishes your chat with that bot.
5. Keep this bot for ELAM alerts. A private chat is simpler than a group and keeps order summaries between you and the bot. Enable Telegram notifications for the chat and allow notifications in your phone settings.

BotFather is Telegram’s official route for creating bots. [Telegram Bot FAQ](https://core.telegram.org/bots/faq)

### Find your numeric chat ID

In the project folder, open `.env.local` in your editor. Add `TELEGRAM_BOT_TOKEN` with the token as its value. This project ignores `.env.local` in Git. Put the value in the file, not directly in a terminal command.

Run this command from the project folder using the project’s Node 24 runtime:

```bash
node --env-file=.env.local scripts/telegram-chat-id.mjs
```

The helper prints a numeric **CHAT ID**, chat type and username/title. Choose your **private** chat. Copy its numeric ID to `ELAM_TELEGRAM_CHAT_ID` in Netlify. If several chats appear, choose the one you recognise rather than the first row.

If it says no chats were found, send a fresh message to your bot and run the helper again. If a webhook/other receiver conflict appears, use a new dedicated bot or resolve the existing receiver yourself. The helper only calls `getUpdates`; it never sends a message, deletes a webhook or acknowledges/removes updates with an offset. It prints no message bodies or bot token. [Telegram Bot API: getUpdates](https://core.telegram.org/bots/api#getupdates)

## 3. Add the production environment settings

Open your ELAM project in Netlify, then **Project configuration → Environment variables**. Labels can vary slightly with Netlify’s dashboard updates.

Use **Production deploy-context values only** for notification credentials and `ELAM_NOTIFICATION_RUNTIME=production`. Make each variable available to **Functions**. If your plan offers **All scopes** but not individual scopes, All scopes is fine; it is not the same as enabling every deploy context. Keep notification credentials and the production runtime flag absent from preview, branch and local-development contexts.

Netlify applies environment values to a deployment at deploy time, so changing a value requires a new deploy. Variables in `netlify.toml` are not a replacement for runtime Functions settings. [Netlify: environment variables and serverless functions](https://docs.netlify.com/build/functions/environment-variables/)

### Minimum for Telegram alerts

| Name | Value / where it comes from |
| --- | --- |
| `SITE_URL` | Your actual canonical public origin, currently `https://tasteelam.netlify.app`; update if you use a custom domain |
| `ELAM_NOTIFICATIONS_ENABLED` | `true` when ready to activate; keep `false` while preparing credentials |
| `ELAM_NOTIFICATION_RUNTIME` | `production`, **Production context only** |
| `TELEGRAM_BOT_TOKEN` | Your token from BotFather; keep it secret |
| `ELAM_TELEGRAM_CHAT_ID` | The numeric private chat ID from the helper |
| `ELAM_MAINTENANCE_DRIVER` | `netlify` |
| `ELAM_RUN_MAINTENANCE` | `false` — native Netlify functions perform scheduled work |
| `ELAM_MAINTENANCE_SECRET` | Keep the existing valid maintenance secret: at least 32 printable characters with no spaces; do not substitute a provider token |

Keep the site’s existing `SUPABASE_URL` and `SUPABASE_SECRET_KEY` available to Functions. Notification code uses the server credential to read its private queue. Never add `NEXT_PUBLIC_` to secret variable names.

You can leave all Resend and WhatsApp API settings empty for the Telegram-only start.

## 4. Enable and check the update

Follow the patch-application instructions supplied with this release. For an existing **2.6.6** database, this feature needs **only `supabase/migrations/015_order_notifications.sql`** after the earlier migrations already installed for 2.6.6. Do not rerun the old catalogue/pricing migrations or seed your products again.

1. Apply the new migration to the same Supabase project used by this site.
2. Finish the production settings above, set `ELAM_NOTIFICATIONS_ENABLED=true`, and redeploy the updated site.
3. Open `/admin/notifications` on the published production site. **Owner channels** should include `telegram`. The connection checklist checks configuration; it does not send a test message or prove provider delivery.
4. Check Netlify Functions includes `elam-notification-dispatch` and `elam-notification-worker`. The dispatcher has a five-minute schedule. On an empty queue its logs can report `queue=empty`.
5. If eligible saved jobs are waiting, use **Process due updates now**, then **Refresh notification status**. This processes real queued updates; it is not a dummy test-message button.
6. Watch the next real order in `/admin/orders` and your Telegram chat. A newly received order request can alert you before payment; read its payment status before cooking or dispatching it.

You do not need to make another live payment just to install or check these settings. Automated tests use mocks. End-to-end delivery is confirmed when the intended recipient actually receives a real eligible update.

The site attempts notification work immediately after supported order changes. The schedule checks durable saved jobs every five minutes if that attempt is interrupted. This is a prompt-alert system, not a guaranteed instant-delivery service: network, provider and phone notification settings still affect arrival.

## 5. What the customer and the kitchen see

| Event | Meaning communicated |
| --- | --- |
| Order request created | Order received; payment still awaiting confirmation |
| Payment confirmed | Only after the existing payment verification marks payment paid |
| Preparing, cooking or packing | The stage saved by staff |
| Dispatched | Staff has marked it shipped and recorded the India Post article number |
| Delivered | Staff has marked it delivered |
| On hold, cancelled, payment review or refund-related update | The actual saved state; cancellation is not treated as a completed refund |

Customers continue using guest checkout. Their saved private payment/order link works even without an email address or WhatsApp consent. Email is optional. Keep that private link private: it opens the customer’s order information.

Staff must update the order in the admin area as preparation progresses. This update does not detect that cooking finished, change stock because a message was sent, or poll India Post automatically. Enter the postal article number and save the dispatch stage when you post the parcel. Notifications report the recorded change.

Only orders created through the updated checkout enter this notification system. Orders that predate this update are not replayed, including later changes to those old orders. Razorpay test-mode orders are deliberately excluded from real notification sends.

## 6. Add customer email with Resend when ready

Resend’s free transactional plan currently includes **3,000 emails per month with a 100-email daily cap**, checked 16 December 2026. Each recipient/update consumes email allowance: owner copies and several customer stages can use multiple emails per order. Check your current plan before launch. [Resend pricing](https://resend.com/pricing)

1. Create your [Resend account](https://resend.com).
2. Add a domain you own, or a subdomain of it, and follow the exact DNS records Resend gives you. Wait until verification succeeds.
3. Choose a sender on that verified domain. For example, if you own `your-brand.example`, the format would be `ELAM <orders@your-brand.example>`; replace this example with your real verified domain.
4. Create an API key permitted to send email and save it privately in Netlify.
5. Add the settings below to Production, make them available to Functions, then redeploy.

| Name | Value |
| --- | --- |
| `RESEND_API_KEY` | The private Resend API key |
| `ELAM_EMAIL_FROM` | Your verified sender, such as `ELAM <orders@your-real-domain>` |
| `ELAM_OWNER_EMAIL` | Optional owner recipient address; this destination can be a personal inbox such as Gmail |

Resend requires a domain you control. You cannot verify `gmail.com` or Netlify’s shared `netlify.app` domain as your own sending domain. Owning the ELAM Netlify subdomain does not give you DNS control of `netlify.app`. You can keep the website on Netlify while using a separately owned domain for sending email. [Resend verified-domain requirements](https://resend.com/docs/dashboard/domains/introduction)

The public support email in **Shop information** is separate from the email sender and owner-alert recipient. Only publish a support address that somebody actually monitors. The sender configuration alone does not set up a staffed inbox.

After redeployment, the admin checklist should show customer email configured. Customers who supply an email at checkout receive eligible transactional updates. This code does not subscribe them to marketing. Check Resend’s dashboard for bounces/rejections and delivery troubleshooting. A free-tier limit can delay or prevent email; Telegram and the private order page remain separate options. [Resend quotas and limits](https://resend.com/docs/knowledge-base/account-quotas-and-limits)

## 7. Optional: automatic WhatsApp updates

Do this after the basic setup is working. Official Cloud API automation requires additional Meta setup; installing the Business phone app is not sufficient. Use Meta’s current onboarding instructions for your business account and sender number. If you want to keep the public support app separate, use a dedicated API sender. [WhatsApp Business Platform overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview)

Meta can charge for delivered template messages depending on destination market and category. Do not assume all order updates are free. Check the current rate card for India and your chosen setup; a third-party provider may add its own charges. [Official WhatsApp Platform pricing](https://business.whatsapp.com/products/platform-pricing)

### Create the two templates this integration expects

In WhatsApp Manager, create the relevant template(s) as **Utility**, use **positional parameters**, and select one language such as English (US), code `en_US`. Submit the following text for review. These are proposed templates, not templates already approved by Meta. Enable sends only after the exact template name/language is approved and its category is suitable.

Create **BODY text only**, with exactly five variables in order. Do not add headers, media, buttons, or additional variable-bearing components: the supplied adapter sends only five BODY parameters. Approval/category decisions belong to Meta. [Meta message-template reference](https://developers.facebook.com/docs/graph-api/reference/whats-app-business-account/message_templates/)

Suggested customer template name: `elam_order_update`

```text
ELAM order update
Order: {{1}}
Status: {{2}}
Order total: {{3}}
Delivery details: {{4}}
Private order page: {{5}}
Keep this link private. To stop WhatsApp updates for this order, open your order page and use the stop-updates option.
```

Suggested owner template name: `elam_owner_order_alert`

```text
ELAM order alert
Order: {{1}}
Status: {{2}}
Order total: {{3}}
Items: {{4}}
Staff order page: {{5}}
Sign in to review the payment and manage this order.
```

The exact mapping comes from `src/lib/notifications/messages.ts`:

| Variable | Customer template | Owner template |
| --- | --- | --- |
| `{{1}}` | Order reference | Order reference |
| `{{2}}` | Truthful payment/order status | Truthful payment/order status |
| `{{3}}` | Total including delivery, formatted in rupees | Same |
| `{{4}}` | India Post article number when present, otherwise a parcel-details note | Short item summary |
| `{{5}}` | Private payment/tracking URL | Authenticated staff order URL |

For Meta’s sample-value fields, use clearly fictional examples such as `EL-000001`, `Payment has been confirmed`, `₹349.00`, `Parcel details will appear on your order page`, and an example URL on your own site. Never use a real customer’s private order URL in a public template demonstration.

### Add the API configuration

Follow Meta’s setup to create the server token and sender identity, then add these Production/Functions settings:

| Name | Required value |
| --- | --- |
| `WHATSAPP_ACCESS_TOKEN` | Your private server-side Cloud API access token |
| `WHATSAPP_PHONE_NUMBER_ID` | Meta’s numeric sender phone-number ID; this is not the displayed phone number |
| `WHATSAPP_API_VERSION` | A currently supported Graph API version from your Meta setup, in `vNN.N` form; enter the actual version, not this placeholder |
| `ELAM_WHATSAPP_TEMPLATE_LANGUAGE` | Exact approved language code, for example `en_US` |
| `ELAM_WHATSAPP_CUSTOMER_TEMPLATE` | Exact approved customer template name, e.g. `elam_order_update` |
| `ELAM_WHATSAPP_OWNER_TEMPLATE` | Optional exact approved owner template name |
| `ELAM_WHATSAPP_OWNER_NUMBER` | Optional intended owner recipient in country-code digits |
| `ELAM_WHATSAPP_OWNER_OPT_IN` | `true` only when that owner recipient has explicitly agreed to receive these alerts |

Keep the general notification enablement/runtime/maintenance settings from section 3. Redeploy after adding or changing these values.

### Customer choice and stopping updates

When customer WhatsApp is configured, checkout displays an **unchecked** permission box for updates about that order. The customer must choose it. Supplying a delivery phone number or using the support chat is not treated as this consent. The public support number also does not establish owner-alert consent.

The private order page offers **Stop WhatsApp updates for this order**. Stopping does not cancel the order or hide its private status page. A message already in progress might still arrive. This release does not read inbound WhatsApp replies or automatically process a reply of STOP. If someone asks support to stop messages, help them use the private-page control and honour the request. [WhatsApp Business Messaging Policy: opt-in, opt-out and templates](https://business.whatsapp.com/policy)

## 8. Understand the notification queue

Open **Admin → Order notifications** to see recent sends and the reason code for a problem.

| Status | What to do |
| --- | --- |
| Waiting to send | Wait for the due time or use Process due updates now |
| Sending | A worker holds the job; allow it to finish |
| Accepted by provider | The API accepted the message; this is not proof of inbox delivery, WhatsApp delivery or reading |
| Not sent | Read the reason; examples include no consent, missing recipient or an obsolete update |
| Needs attention | Check the reason and provider account; correct configuration before retrying |
| Acceptance unknown | Check whether the provider/recipient already received it before retrying |

The admin’s retry control requires confirmation that a duplicate may be sent. Use it only after checking the provider. Do not repeatedly press retry because a phone has not displayed a notification yet. Email uses provider idempotency within its supported retry window; WhatsApp/Telegram uncertainty is held for review to avoid blind duplicates.

If a payment is confirmed but its message fails, the payment remains confirmed. Notification delivery does not alter order payment, stock or fulfilment. Never ask a customer to pay again merely because an email or WhatsApp update is absent.

For queue/database errors, check migration 015 and the server Supabase connection. For an empty Telegram lookup, send a new message to the bot. For wrong email sender/domain errors, check Resend verification. For WhatsApp template errors, match the approved name, language and five-parameter BODY structure.

This release includes implementation and mocked verification. Account creation, provider approval, production deployment and real-recipient delivery still need to be completed and checked in your own accounts.
