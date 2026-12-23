# WhatsApp agent

The `whatsapp-agent` Edge Function answers WhatsApp messages around the clock. Claude writes the replies from the live catalog and stock, looks up orders by tracking code, and emails `ALERT_EMAIL` when a person is needed.

Meta's [WhatsApp Business terms](https://www.facebook.com/legal/Meta-Terms-for-WhatsApp-Business-Platform) forbid general-purpose AI assistants. Keep the agent limited to the store.

## Connect it

You need a phone number that is not registered in the WhatsApp app.

1. **Claude.** Create an API key with billing at <https://platform.claude.com/>.
2. **Meta app.** At <https://developers.facebook.com/apps>, create an app with the *Connect with customers through WhatsApp* use case, then add the store number under **API Setup**. Add a payment method to the WhatsApp account. Note the **Phone number ID**.
3. **Permanent token.** In Meta Business settings, create a system user, assign it the app and WhatsApp account, and generate a token with `whatsapp_business_messaging` and `whatsapp_business_management`. The token shown in API Setup expires within a day.
4. **Secrets.** In Supabase, open **Edge Functions → Secrets** and add:

   | Secret | Value |
   | --- | --- |
   | `ANTHROPIC_API_KEY` | Claude API key |
   | `WHATSAPP_ACCESS_TOKEN` | Permanent token from step 3 |
   | `WHATSAPP_PHONE_NUMBER_ID` | Phone number ID from step 2 |
   | `WHATSAPP_APP_SECRET` | App settings → Basic → App secret |
   | `WHATSAPP_VERIFY_TOKEN` | Any long random text you choose |

   `RESEND_API_KEY` and `ALERT_EMAIL` are already used by the order emails.

5. **Webhook.** In the Meta app, under WhatsApp **Configuration**, set the callback URL to `https://<project-ref>.supabase.co/functions/v1/whatsapp-agent`, enter the same verify token, and subscribe to the `messages` field. Publish the app so real messages are delivered.
6. **Website link.** Add the GitHub Actions variable `VITE_WHATSAPP_NUMBER` (digits with country code, for example `573001112233`) and rerun the deploy workflow.

Then send the number a message asking for a price, and another with a tracking code.

## Behavior and limits

- Replies only to text. Voice notes and photos get a short request to write instead.
- At most 30 messages per customer per hour, and `WHATSAPP_DAILY_LIMIT` (default 500, at most 999) across all customers per day.
- `ANTHROPIC_MODEL` overrides the default `claude-sonnet-5-6`. `claude-haiku-5-5` costs less.
- Owner emails are sent at most once per customer every six hours. Reply using the link in the email; it opens a chat from your own WhatsApp, and the agent keeps answering on the store number.
- Chats are stored in `whatsapp_messages` and deleted after 90 days.
- Meta includes 1,000 free replies per number each month ([pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)). Claude usage is billed separately.

**To stop it**, remove the `ANTHROPIC_API_KEY` secret or unsubscribe the webhook in Meta.

The persona and rules are in `systemPrompt` in [handler.mjs](../supabase/functions/whatsapp-agent/handler.mjs). After editing, redeploy with `npx supabase functions deploy whatsapp-agent --project-ref <ref> --use-api`.
