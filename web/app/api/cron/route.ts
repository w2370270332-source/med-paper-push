import { NextResponse } from "next/server";

const GITHUB_TOKEN = (process.env.GH_PAT || "").trim();
const REPO = process.env.GITHUB_REPO || "w2370270332-source/med-paper-push";
const BRANCH = process.env.GITHUB_BRANCH || "master";

export async function GET(request: Request) {
  // Optional Vercel CRON_SECRET verification when configured
  const cronSecret = (process.env.CRON_SECRET || "").trim();
  if (cronSecret) {
    const authHeader = request.headers.get("authorization") || "";
    if (authHeader !== `Bearer ${cronSecret}`) {
      return NextResponse.json({ ok: false, error: "Unauthorized" }, { status: 401 });
    }
  }

  if (!GITHUB_TOKEN) {
    return NextResponse.json({ ok: false, error: "GH_PAT missing" }, { status: 500 });
  }

  try {
    // Dispatches with force=false so Supabase digest_settings.push_enabled
    // and has_sent_today() remain the single source of truth.
    const resp = await fetch(
      `https://api.github.com/repos/${REPO}/actions/workflows/digest.yml/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ref: BRANCH,
          inputs: { force: "false", no_email: "false" },
        }),
      },
    );
    return NextResponse.json({
      ok: resp.ok || resp.status === 204,
      status: resp.status,
      time: new Date().toISOString(),
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
