import { NextResponse } from "next/server";
import { getOwnerUser } from "@/lib/auth";

const REPO = process.env.GITHUB_REPO || "w2370270332-source/med-paper-push";
const BRANCH = process.env.GITHUB_BRANCH || "master";

export async function POST(request: Request) {
  const user = await getOwnerUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "未登录或无权限" }, { status: 401 });
  }

  const token = (process.env.GH_PAT || "").trim();
  if (!token) {
    return NextResponse.json(
      { ok: false, error: "未在 Vercel 环境变量配置 GH_PAT，请先添加具备 actions:write 权限的 Token。" },
      { status: 400 },
    );
  }

  let noEmail = false;
  try {
    const body = await request.json();
    noEmail = Boolean(body?.noEmail);
  } catch {
    // optional JSON body
  }

  try {
    const resp = await fetch(
      `https://api.github.com/repos/${REPO}/actions/workflows/digest.yml/dispatches`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: "application/vnd.github+json",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          ref: BRANCH,
          inputs: {
            force: "true",
            no_email: noEmail ? "true" : "false",
          },
        }),
      },
    );

    if (resp.ok || resp.status === 204) {
      return NextResponse.json({
        ok: true,
        message: noEmail
          ? "已触发后台采集任务（仅生成网页存档，不发邮件），约 1–3 分钟后刷新可见。"
          : "已触发后台采集与推送任务，约 1–3 分钟后简报将送达邮箱并同步到网页。",
      });
    }

    const detail = await resp.text();
    return NextResponse.json(
      { ok: false, error: `GitHub API 返回 ${resp.status}: ${detail.slice(0, 160)}` },
      { status: 502 },
    );
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
