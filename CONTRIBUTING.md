# Help with the code

## Start

You need Node 22.18 or newer and Docker.

```sh
npm run setup
npm ci
npm ci --prefix connectors
npm run services
npm run migrate
npm run dev
```

This runs the website on http://localhost:5190 and builds it again while you type. Emails are caught at http://127.0.0.1:58060. Do not mix it with `npm run up` in the same folder: that one has its own settings and its own database. `npm run sample` adds sample data while the platform is running.

Read [how it is built](docs/ARCHITECTURE.md).

| Command | What it does |
|---|---|
| `npm run dev` | Website on port 5190, server on 5191 |
| `npm run typecheck` | Finds type mistakes |
| `npm test` | Runs all tests. Needs `npm run services`. On Windows it needs Git Bash |
| `npm test -- test/05-social.test.ts` | Runs one file |
| `npm run build` | Builds the website |
| `npm run notices` | Updates the list of licences after you add a package |

Tests use their own database. They never touch your data and never call a real network.

## Rules

- No fake features. A button does what it says, or it is not there.
- Every table with customer data has a `workspace_id` and a row security rule. Look at a file in `server/db/migrations` for an example.
- Never change a migration that is already released. Add a new one.
- Use the official API of a network. No scraping and no private APIs.
- Only copy code with an MIT, Apache, BSD or ISC licence, and add it to `scripts/notices-own.md`.
- Words on the screen are short and easy. No long dashes.
- Add a test for what you change.

## Add a network

1. Describe it in `server/lib/providers.ts`: sign-in, rights and accounts.
2. Teach it to publish in `server/lib/publishers.ts`.
3. Add its limits to `shared/networks.ts` and an icon to `web/public/net`.
4. Add a test with a pretend server, as in `test/05-social.test.ts`.

## Add an action for the API, Zapier and AI apps

Add one entry to `TOOLS` in `server/lib/tools.ts`. The API, its documentation and the MCP server pick it up by themselves.

## Licence of your work

What you add is published under the same licence as the project, the [GNU AGPL, version 3](LICENSE).
