import { NextResponse } from "next/server";

const GITHUB_TOKEN = (process.env.GH_PAT || "").trim();
const REPO = process.env.GITHUB_REPO || "w2370270332-source/med-paper-push";
const BRANCH = process.env.GITHUB_BRANCH || "master";

export async function GET() {
  if (process.env.PUSH_ENABLED !== "true") {
    return NextResponse.json({
      ok: true,
      disabled: true,
      message: "Cron kill switch active (set PUSH_ENABLED=true to enable).",
    });
  }

  if (!GITHUB_TOKEN) {
    return NextResponse.json({ ok: false, error: "GH_PAT missing" }, { status: 500 });
  }

  try {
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
