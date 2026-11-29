import { db } from "../lib/db";
import { sendNdaEmail } from "../lib/nda-sign";
import { sendSummary } from "../lib/notify";
import { migrate } from "../lib/migrate";
import { files } from "../lib/storage";

const PENDING_KEY = "meta/pending-jobs";
let migrated = false;

/**
 * Mark that there is pending background work (a new visit that may need a reading summary,
 * or a new NDA acceptance whose confirmation email may need a retry). Checked cheaply via
 * file/blob storage before touching PostgreSQL so serverless databases can scale to zero.
 */
export async function markPendingJobs(): Promise<void> {
  await files().set(PENDING_KEY, new Uint8Array([1])).catch(() => undefined);
}

/**
 * Runs every 15 minutes on Netlify (or every 10 minutes on plain Node).
 *  0. Skips PostgreSQL completely when no visits or NDA acceptances are pending, letting
 *     serverless databases (Netlify Database / Neon) stay scaled to zero when idle.
 *  1. Retries NDA confirmation emails that did not go out (SMTP hiccup), after a 3 minute grace period.
 *  2. Sends reading summaries for visits that ended, i.e. no heartbeat for 15 minutes.
 * Scheduled functions have a 30 s limit, so each run handles a few items; the rest wait for the next run.
 */
export default async () => {
  if (!(await files().exists(PENDING_KEY))) return;

  if (!migrated) {
    await migrate();
    migrated = true;
  }

  const pendingNda = await db.sql<{ id: string }>`
    select id from nda_acceptances
    where email_sent_at is null and accepted_at < now() - interval '3 minutes' and accepted_at > now() - interval '2 days'
    order by accepted_at limit 3`;
  for (const a of pendingNda) {
    try {
      await sendNdaEmail(a.id);
    } catch (e) {
      console.error("NDA email retry failed", a.id, e);
    }
  }

  // Only tracked visits (at least one page view) have anything to summarise.
  const ended = await db.sql<{ id: string }>`
    select v.id from visits v join links l on l.id = v.link_id
    where v.summary_sent_at is null and l.notify_on_open
      and coalesce(v.last_heartbeat_at, v.started_at) < now() - interval '15 minutes'
      and exists (select 1 from page_views p where p.visit_id = v.id)
    order by coalesce(v.last_heartbeat_at, v.started_at) limit 4`;
  for (const v of ended) {
    try {
      await sendSummary(v.id);
    } catch (e) {
      console.error("summary failed", v.id, e);
    }
  }
  // Visits with no page views at all never get a summary; mark them so they are not scanned forever.
  await db.sql`
    update visits set summary_sent_at = now()
    where summary_sent_at is null and coalesce(last_heartbeat_at, started_at) < now() - interval '1 day'`;

  // Clear the marker once no unsent NDAs or active/pending visits remain, so future ticks stay DB-free.
  const [more] = await db.sql<{ has_work: boolean }>`
    select (
      exists (
        select 1 from nda_acceptances
        where email_sent_at is null and accepted_at > now() - interval '2 days'
      ) or exists (
        select 1 from visits v join links l on l.id = v.link_id
        where v.summary_sent_at is null and l.notify_on_open
          and coalesce(v.last_heartbeat_at, v.started_at) > now() - interval '1 day'
      )
    ) as has_work`;
  if (!more?.has_work) {
    await files().delete(PENDING_KEY).catch(() => undefined);
  }
};
