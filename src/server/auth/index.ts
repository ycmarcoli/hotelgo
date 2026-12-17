import NextAuth from "next-auth";
import { cache } from "react";

import { authConfig } from "./config";

const { auth: uncachedAuth, handlers, signIn, signOut } = NextAuth(authConfig);

const auth = cache(uncachedAuth);

export const signInProviders = authConfig.providers.map(({ id, name }) => ({
  id,
  name,
}));

export { auth, handlers, signIn, signOut };
