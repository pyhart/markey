# The developer page

The developer is the person who runs the whole platform. Open **Settings**, **Developer**, or go to `/platform`. Nobody else can open it.

A company admin is someone else: they run only their own company, under **Settings**, **Team**.

## How a new company gets in

| Way | How |
|---|---|
| Everyone may join | On **Companies**, set **Who can create an account** to **Everyone**. A new person signs up and starts their own company |
| On request | Choose **On request**. Anyone can sign up, but they wait until you click **Accept** under **Requests** |
| Only invited people | Click **Add company**, enter the name and email, and send the link. It works for 14 days and only for that address |

You can show the link again at any time under **Waiting to join**. This also works when email is not set up.

## Companies

Click a company to rename it, add an owner or admin, change roles, remove people, add a workspace, give credits, send a notice, restrict it or delete it.

## Restrict, hold and block

| Choice | What happens |
|---|---|
| **Can only look** | They can open everything but change nothing. Planned work still goes out |
| **No access**, with a time | They cannot get in. Planned posts and emails wait as drafts and automations stop. All of it starts again when the time is over, except posts whose time has passed |
| **No access**, until you end it | The same, until you click **End restriction** |

It works for one person or a whole company. They see the reason you write.

## Notices

A notice opens on the screen of one person, one company or everyone, until they close it. For a person or a company you can also send it by email.

This guide is for the developer, the person who runs the platform. Nobody else can open these pages.

Open **Settings**, then **Developer**.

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

## Videos and prices

The tab **Videos** has the keys of the video services, your profit in percent, the price of each quality and each template, and a switch for each quality. [Videos and credits](VIDEOS.md) explains it.

## Security

The tab **Security** sets the limits for everyone. They work at once.

| Group | What you can set |
|---|---|
| **Signing in** | Tries each minute, new accounts, the shortest password, and after how many days people sign in again |
| **Videos** | How many a company can make in a day and at the same time |
| **Requests** | AI requests of a person, calls of an API key, and how strict forms, bookings, shops and chat are with visitors |

- Each number has a safe range, so you cannot lock everyone out by mistake.
- **People must confirm their email address** needs email to be set up first.
- **Everyone must use two-step sign-in** needs it on your own account first.
- **Sign everybody out** ends every sign-in except yours.

## Logs

The top of the tab **Logs** shows if the server, the database, the website, the disk, the posts and the email work. A yellow picture means that something needs you.

Below is what happened:

| Choice | Shows |
|---|---|
| **Accounts** | New accounts, sign-ins and wrong passwords |
| **Failures** | Posts, messages, emails, videos and automations that failed, and accounts that need a new sign-in |
| **Server errors** | Faults in the software itself |
| **Your changes** | What you did on the Developer page |

The same error within one hour is one line with a number. Lines are kept for 90 days.

## What you do not see

You do not see what customers write, their messages or their contacts. Email addresses, phone numbers and keys are taken out of error texts.

Someone with access to the database itself can read more. Give that access only to people you trust.
