# Email guide

There are two kinds of email. They are set up in two places.

| Kind | Examples | Who sets it up | Where |
|---|---|---|---|
| **Platform email** | Confirm your address, new password, invitations, meetings | The owner | Platform, Email. Or `.env` |
| **Campaign email** | Newsletters, automations, replies in the inbox | Each workspace | Connections, Email |

They are apart on purpose. A newsletter that people mark as spam never harms the mails that people need to sign in.

## Platform email

1. Open **Developer**, then **Email**.
2. Choose your mail service. The server and port are filled in for you.
3. Enter the user name, the password and the sender address.
4. Click **Send me a test**. It goes to your own address.
5. Click **Save**.

| Service | What to use as password |
|---|---|
| Gmail or Google Workspace | An app password. Google account, Security, 2-Step Verification, App passwords. Your normal password does not work |
| cPanel mailbox | The password of the mailbox. The server is usually `mail.yourdomain.com`, port 465 |
| Brevo | The SMTP key, not the password of your account |
| SendGrid | An API key. The user name is the word `apikey` |
| Resend | An API key. The user name is the word `resend` |
| Postmark | The server token, for both user name and password |
| Amazon SES | SMTP credentials that you create in the SES console |
| Zoho | An app password |

Developers can use `.env` instead:

```ini
SYSTEM_SMTP_URL=smtps://user:password@smtp.example.com:465
SYSTEM_MAIL_FROM=My platform <hello@example.com>
```

Write special characters in the password as codes: `@` is `%40`, `:` is `%3A`, `/` is `%2F`. What you save on the Developer page wins over `.env`.

You can use the platform without email. Then nobody can reset a password by email. You can still invite people: copy the link and send it yourself.

## Campaign email

1. In your workspace open **Connections** and choose **Email**.
2. Enter the mail server for sending. Add the incoming server (IMAP) to get replies in the inbox.
3. Add a sender with its name and address.
4. The page checks SPF, DKIM and DMARC for your domain. These are DNS records that show that the mail is really from you. Your mail service gives you the values.

Without these records, much of your mail lands in spam.

## Good to know

- Many VPS companies block port 25, and some block 465 and 587. Ask them, or use a mail service that also has port 2525.
- Shared cPanel hosts often allow only a few hundred mails an hour. Use a mail service for bigger lists.
- Only people who agreed to get email are included in a campaign. Every campaign has an unsubscribe link.
