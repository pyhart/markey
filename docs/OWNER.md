# People and logs

This guide is for the owner, the person who runs the platform. Nobody else can open these pages.

Open **Settings**, then **Platform**.

## People

The tab **People** lists everyone with an account. Search by name or email, or show only people who are blocked or who did not confirm their address. Switch to **Workspaces** to see each workspace, who is in it and its credits.

Click a person to see when they joined, when they were last here, their workspaces and the devices they are signed in on.

| Button | What it does |
|---|---|
| **Give credits** | Adds credits to a workspace |
| **Sign out everywhere** | Ends every sign-in of this person. They can sign in again |
| **Block** | Signs the person out and refuses new sign-ins. Keys and apps they connected stop working |
| **Unblock** | Lets them in again. Their keys work again |
| **Delete** | Removes the account for good. You type the email address to confirm |

When you block someone and no other admin can run their workspaces:

- planned posts and emails become drafts, and emails that are going out are paused,
- automations, autopilots and comment replies switch off.

Nothing is lost. After you unblock the person, they turn on what they need.

When you delete someone:

- If a colleague is in the workspace, that colleague becomes its owner. Admins come first.
- If nobody else is there, the workspace and all its files are deleted too. A backup is the only way back.
- If a workspace still pays for a monthly plan, you must stop the plan in Stripe first.

You cannot block or delete yourself.

## Logs

The top of the tab **Logs** shows if the server, the database, the website, the disk, the posts and the email work. A yellow picture means that something needs you.

Below is what happened:

| Choice | Shows |
|---|---|
| **Accounts** | New accounts, sign-ins and wrong passwords |
| **Failures** | Posts, messages, emails, videos and automations that failed, and accounts that need a new sign-in |
| **Server errors** | Faults in the software itself |
| **Your changes** | What you did on the Platform page |

The same error within one hour is one line with a number. Lines are kept for 90 days.

## What you do not see

You do not see what customers write, their messages or their contacts. Email addresses, phone numbers and keys are taken out of error texts.

Someone with access to the database itself can read more. Give that access only to people you trust.
