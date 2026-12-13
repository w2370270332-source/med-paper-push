import { NextResponse } from "next/server";
import { createServerSupabase, getOwnerUser } from "@/lib/auth";

function buildSampleNewsletterHtml(siteTitle: string, dateStr: string, webUrl: string) {
  const cta = webUrl
    ? `<div style="margin-bottom:14px;"><a href="${webUrl}" target="_blank" style="display:inline-block;background:#1C1917;color:#FAF9F6;font-size:13px;font-weight:600;padding:10px 22px;border-radius:999px;text-decoration:none;">打开网页版存档 &amp; 调整兴趣 &rarr;</a></div>`
    : "";

  return `<!DOCTYPE html>
<html lang="zh-CN">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1.0"></head>
<body style="margin:0;padding:0;background-color:#F5F3EE;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Microsoft YaHei',sans-serif;color:#1C1917;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F5F3EE;">
    <tr>
      <td align="center" style="padding:28px 14px 40px 14px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border:1px solid #E8E4DC;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="padding:32px 28px 22px 28px;border-bottom:1px solid #EFECE5;">
              <div style="font-size:11px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;color:#8C857B;margin-bottom:8px;">${siteTitle} &nbsp;&middot;&nbsp; 样式测试</div>
              <h1 style="margin:0 0 10px 0;font-size:24px;font-weight:700;color:#1C1917;">邮件通道连接成功</h1>
              <div style="font-size:13px;color:#78716C;">${dateStr} &nbsp;&middot;&nbsp; QQ SMTP 测试投递</div>
            </td>
          </tr>
          <tr>
            <td style="padding:22px 28px;">
              <div style="background:#FAF8F4;border:1px solid #ECE7DF;border-radius:10px;padding:16px 20px;font-size:14px;line-height:1.7;color:#44403C;">
                如果你在收件箱看到这封排版清爽的测试简报，说明你的 <strong style="color:#1C1917;">QQ SMTP 邮件通道与 HTML 渲染</strong> 均已正常工作。后续每日精选（AI 与科技、营养学热点、咖啡领域及顶刊文献）将以同样的杂志版式投递到此邮箱。
              </div>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:24px 28px 28px 28px;border-top:1px solid #EFECE5;background:#FCFBF9;">
              ${cta}
              <div style="font-size:12px;color:#A8A29E;">${siteTitle} · 私人定制简报</div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

export async function POST(request: Request) {
  const user = await getOwnerUser();
  if (!user) {
    return NextResponse.json({ ok: false, error: "未登录或无权限" }, { status: 401 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const supabase = await createServerSupabase();

    const { data: settings } = await supabase
      .from("digest_settings")
      .select("site_title, recipient_email, web_url")
      .eq("id", 1)
      .maybeSingle();

    const to = (body?.email || settings?.recipient_email || process.env.EMAIL_RECEIVER || "").trim();
    if (!to) {
      return NextResponse.json({ ok: false, error: "请先填写收件邮箱" }, { status: 400 });
    }

    const sender = (process.env.EMAIL_SENDER || "").trim();
    const password = (process.env.EMAIL_PASSWORD || "").trim();
    if (!sender || !password) {
      return NextResponse.json(
        { ok: false, error: "未配置 EMAIL_SENDER / EMAIL_PASSWORD 环境变量" },
        { status: 400 },
      );
    }

    // Prefer sending the latest real edition HTML if available
    const { data: latestEdition } = await supabase
      .from("digest_editions")
      .select("edition_number, edition_date, title, email_html")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    const siteTitle = settings?.site_title || "Daily Briefing";
    const today = new Date().toISOString().slice(0, 10);
    const html =
      latestEdition?.email_html ||
      buildSampleNewsletterHtml(siteTitle, today, settings?.web_url || "");
    const subject = latestEdition?.email_html
      ? `[测试] ${siteTitle} #${String(latestEdition.edition_number).padStart(2, "0")}｜${latestEdition.edition_date}`
      : `[测试] ${siteTitle} · 邮件排版与通道连通测试`;

    const { createTransport } = await import("nodemailer");
    const port = Number(process.env.EMAIL_SMTP_PORT) || 465;
    const transporter = createTransport({
      host: process.env.EMAIL_SMTP_HOST || "smtp.qq.com",
      port,
      secure: port === 465,
      auth: { user: sender, pass: password },
    });

    await transporter.sendMail({
      from: `"${siteTitle}" <${sender}>`,
      to,
      subject,
      html,
    });

    return NextResponse.json({
      ok: true,
      message: latestEdition?.email_html
        ? `已将最近一期简报发送至 ${to}`
        : `已发送精美样式测试邮件至 ${to}`,
    });
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    return NextResponse.json({ ok: false, error: msg }, { status: 500 });
  }
}
