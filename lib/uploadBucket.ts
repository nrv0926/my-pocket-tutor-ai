/**
 * The one private bucket uploads go to.
 *
 * A constant rather than an environment variable, because the storage
 * policy in supabase/storage.sql names this bucket in SQL and no variable
 * can change that. While it was configurable the action wrote to "uploads",
 * the setup check looked for "child-uploads", and a project built exactly as
 * documented could not upload at all. No server imports: the browser needs
 * the name too, to send the file straight to storage.
 */
export const UPLOADS_BUCKET = "child-uploads";
