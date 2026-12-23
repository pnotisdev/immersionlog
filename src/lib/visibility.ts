import { and, eq } from "drizzle-orm";
import { user } from "@/db/schema";

/**
 * Who may be shown to others, for queries that join `user`. A ban takes someone off the
 * site, not just out of their account, and turning the public profile off covers every
 * place that names a member for something they did, not only /u/[username].
 */
export const notBanned = eq(user.banned, false);
export const publicMember = and(eq(user.publicProfile, true), notBanned)!;
