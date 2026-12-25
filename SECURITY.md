# Security

## Report a problem

Do not open a public issue for a security problem. Use **Security**, **Report a vulnerability** on the GitHub page of this project. Say what you found and how to repeat it. Never test on a copy that belongs to someone else.

## How your data is protected

- **Workspaces are kept apart by the database.** The server uses a restricted database user that sees no rows until a workspace is chosen. A forgotten filter in the code cannot show another customer's data. The server refuses to start when that user has too many rights.
- **Keys and tokens are encrypted** with a different key for each workspace. Those keys are locked with your `MASTER_KEY`.
- **API keys are stored as a hash.** Nobody can read them again, also not the owner.
- **Addresses typed by customers are checked.** Private networks are refused, unless you list them in `ALLOW_PRIVATE_HOSTS`.
- **Requests from other websites** cannot use the sign-in of your users.
- **Webhooks are signed**, both those we send and those we receive.
- **AI apps** sign in with OAuth and get only the rights that a person gave them.

## What you should do

1. Use https.
2. Keep `.env` private, and keep a copy of `MASTER_KEY` somewhere else.
3. Turn on two-step sign-in under Settings, You.
4. Choose who can join: Platform, General, "Who can create an account".
5. Update often and make backups.
6. Give each API key only the rights it needs.
7. Do not open the database to the internet.
