// Netlify deployment target: runs the background job every 15 minutes (DB-free when idle).
import type { Config } from "@netlify/functions";
import run from "../../server/handlers/scheduled";

export default async () => { await run(); };
export const config: Config = { schedule: "*/15 * * * *" };
