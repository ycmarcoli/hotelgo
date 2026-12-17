# Create T3 App

This is a [T3 Stack](https://create.t3.gg/) project bootstrapped with `create-t3-app`.

## Google sign-in

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), configure the app's branding and audience, then create an OAuth client of type **Web application**.
2. Add `http://localhost:3000/api/auth/callback/google` under **Authorized redirect URIs**. Use the same host and port when opening the app. Register a separate HTTPS callback for your deployed domain.
3. Put the client ID and client secret in the gitignored `.env` file as `AUTH_GOOGLE_ID` and `AUTH_GOOGLE_SECRET`. Keep `AUTH_SECRET` set to a separate random value. Never commit these values.
4. Set `DATABASE_URL` to the development PostgreSQL database. For a new empty database, run `pnpm db:push` once to create the Drizzle tables. Auth.js uses the server's database connection for users, accounts and sessions.
5. Restart `pnpm dev`, open [localhost](http://localhost:3000), and choose **Sign in with Google**. After returning to the homepage, check that your name appears and try **Sign out**.

The homepage shows each provider only when both of its credentials are set. Discord remains optional. See the [Auth.js Google provider guide](https://authjs.dev/getting-started/providers/google) and [Google's OAuth web application guide](https://developers.google.com/identity/protocols/oauth2/web-server).

## What's next? How do I make an app with this?

We try to keep this project as simple as possible, so you can start with just the scaffolding we set up for you, and add additional things later when they become necessary.

If you are not familiar with the different technologies used in this project, please refer to the respective docs. If you still are in the wind, please join our [Discord](https://t3.gg/discord) and ask for help.

- [Next.js](https://nextjs.org)
- [NextAuth.js](https://next-auth.js.org)
- [Prisma](https://prisma.io)
- [Drizzle](https://orm.drizzle.team)
- [Tailwind CSS](https://tailwindcss.com)
- [tRPC](https://trpc.io)

## Learn More

To learn more about the [T3 Stack](https://create.t3.gg/), take a look at the following resources:

- [Documentation](https://create.t3.gg/)
- [Learn the T3 Stack](https://create.t3.gg/en/faq#what-learning-resources-are-currently-available) — Check out these awesome tutorials

You can check out the [create-t3-app GitHub repository](https://github.com/t3-oss/create-t3-app) — your feedback and contributions are welcome!

## How do I deploy this?

Follow our deployment guides for [Vercel](https://create.t3.gg/en/deployment/vercel), [Netlify](https://create.t3.gg/en/deployment/netlify) and [Docker](https://create.t3.gg/en/deployment/docker) for more information.
