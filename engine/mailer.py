"""Editorial newsletter HTML renderer & QQ SMTP sender."""

from __future__ import annotations

import html
import re
import smtplib
from email.header import Header
from email.mime.multipart import MIMEMultipart
from email.mime.text import MIMEText
from email.utils import formataddr

from .config import get_smtp_config
from .models import CuratedItem, DigestEdition, SettingsConfig

BOLD_RE = re.compile(r"\*\*(.+?)\*\*")


def _esc(text: str) -> str:
    return html.escape(str(text or ""), quote=True)


def _rich_text(text: str) -> str:
    """Escape HTML safely, then turn **bold** into refined dark semibold spans."""
    escaped = html.escape(str(text or ""), quote=False)
    return BOLD_RE.sub(r'<strong style="color:#1C1917;font-weight:600;">\1</strong>', escaped)


def _format_cn_date(date_str: str) -> str:
    parts = date_str.split("-")
    if len(parts) == 3:
        return f"{parts[0]} 年 {int(parts[1])} 月 {int(parts[2])} 日"
    return date_str


def _render_general_card(item: CuratedItem, is_last: bool) -> str:
    border_bottom = "" if is_last else "border-bottom:1px solid #F0EDE6;"
    extra_html = ""
    if item.extra_sources:
        links = " &middot; ".join(
            f'<a href="{_esc(s["url"])}" target="_blank" style="color:#78716C;text-decoration:underline;">{_esc(s["name"])}</a>'
            for s in item.extra_sources[:4]
        )
        extra_html = (
            f'<div style="margin-top:8px;font-size:12px;color:#A8A29E;">'
            f"综合来源：{links}</div>"
        )

    why_html = ""
    if item.why_it_matters:
        why_html = (
            f'<div style="margin-top:10px;padding:8px 12px;background:#FAF8F4;border-radius:6px;'
            f'font-size:13px;line-height:1.65;color:#57534E;">'
            f'<span style="color:{_esc(item.accent_color)};font-weight:600;">值得关注</span>'
            f' &nbsp;&middot;&nbsp; {_rich_text(item.why_it_matters)}</div>'
        )

    orig_title_html = (
        f'<div style="margin-top:3px;font-size:12.5px;line-height:1.45;color:#8C857B;font-style:italic;">{_esc(item.original_title)}</div>'
        if item.original_title and item.original_title.strip() != item.title.strip()
        else ""
    )

    return f"""
<tr>
  <td style="padding:18px 0;{border_bottom}">
    <div style="margin-bottom:6px;font-size:12px;color:#78716C;letter-spacing:0.2px;">
      <span style="display:inline-block;width:6px;height:6px;border-radius:50%;background:{_esc(item.accent_color)};vertical-align:middle;margin-right:6px;"></span>
      <span style="font-weight:600;color:#57534E;">{_esc(item.source_name)}</span>
    </div>
    <div style="margin:0 0 8px 0;">
      <a href="{_esc(item.url)}" target="_blank" style="font-size:16px;font-weight:700;line-height:1.45;color:#1C1917;text-decoration:none;">{_esc(item.title)}</a>
      {orig_title_html}
    </div>
    <p style="margin:0;font-size:14.5px;line-height:1.75;color:#44403C;">{_rich_text(item.summary)}</p>
    {why_html}
    {extra_html}
    <div style="margin-top:10px;">
      <a href="{_esc(item.url)}" target="_blank" style="font-size:12.5px;font-weight:600;color:{_esc(item.accent_color)};text-decoration:none;">阅读原文 &rarr;</a>
    </div>
  </td>
</tr>
"""


def _render_journal_card(item: CuratedItem) -> str:
    jm = item.journal_meta or {}
    journal_name = jm.get("journal") or item.source_name
    study_type = jm.get("study_type") or ""
    key_data = jm.get("key_data") or ""
    pmid = jm.get("pmid") or ""
    doi = jm.get("doi") or ""

    badge_text = f"{journal_name}" + (f" · {study_type}" if study_type else "")
    orig_html = (
        f'<div style="margin-top:3px;font-size:12.5px;line-height:1.45;color:#78716C;font-style:italic;">{_esc(item.original_title)}</div>'
        if item.original_title and item.original_title != item.title
        else ""
    )
    key_data_html = (
        f'<div style="margin-top:10px;padding:8px 12px;background:#FFFFFF;border:1px solid #ECE7DF;border-radius:6px;font-size:12.5px;line-height:1.6;color:#44403C;">'
        f'<span style="font-weight:700;color:#8B2635;">核心数据</span> &nbsp;{_rich_text(key_data)}</div>'
        if key_data
        else ""
    )
    why_html = (
        f'<div style="margin-top:8px;font-size:13px;line-height:1.6;color:#57534E;">'
        f'<span style="font-weight:600;color:#44403C;">研究意义：</span>{_rich_text(item.why_it_matters)}</div>'
        if item.why_it_matters
        else ""
    )

    links = [f'<a href="{_esc(item.url)}" target="_blank" style="font-size:12.5px;font-weight:600;color:#8B2635;text-decoration:none;">原文链接{" (DOI)" if doi else ""} &rarr;</a>']
    if pmid:
        links.append(
            f'<a href="https://pubmed.ncbi.nlm.nih.gov/{_esc(pmid)}/" target="_blank" style="font-size:12.5px;color:#78716C;text-decoration:none;">PubMed</a>'
        )

    return f"""
<tr>
  <td style="padding:8px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#FCFAF7;border:1px solid #EAE3D9;border-left:3px solid #8B2635;border-radius:8px;">
      <tr>
        <td style="padding:16px 18px;">
          <div style="margin-bottom:8px;">
            <span style="display:inline-block;background:#F4E8EA;color:#8B2635;font-size:11.5px;font-weight:700;padding:2px 9px;border-radius:4px;letter-spacing:0.2px;">{_esc(badge_text)}</span>
          </div>
          <a href="{_esc(item.url)}" target="_blank" style="font-size:15.5px;font-weight:700;line-height:1.45;color:#1C1917;text-decoration:none;">{_esc(item.title)}</a>
          {orig_html}
          <p style="margin:10px 0 0 0;font-size:14px;line-height:1.72;color:#44403C;">{_rich_text(item.summary)}</p>
          {key_data_html}
          {why_html}
          <div style="margin-top:10px;">{" &nbsp;&middot;&nbsp; ".join(links)}</div>
        </td>
      </tr>
    </table>
  </td>
</tr>
"""


def render_newsletter_html(edition: DigestEdition, settings: SettingsConfig) -> str:
    """Render an editorial, Quiet-Luxury HTML newsletter compatible with QQ Mail, Apple Mail, and Gmail."""
    date_cn = _format_cn_date(edition.edition_date)
    site_title = settings.site_title or "Daily Briefing"

    overview_rows = "".join(
        f'<tr><td style="padding:4px 0;font-size:14px;line-height:1.68;color:#44403C;">'
        f'<span style="color:#A8A29E;margin-right:8px;">&bull;</span>{_rich_text(b)}</td></tr>'
        for b in edition.overview
    )

    sections_html_parts: list[str] = []
    for section in edition.sections:
        if not section.items:
            continue
        cards = []
        for i, item in enumerate(section.items):
            if section.is_journal or item.is_journal:
                cards.append(_render_journal_card(item))
            else:
                cards.append(_render_general_card(item, is_last=(i == len(section.items) - 1)))

        sections_html_parts.append(f"""
        <tr>
          <td style="padding:26px 28px 10px 28px;">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
              <tr>
                <td style="padding-bottom:10px;border-bottom:1.5px solid #1C1917;">
                  <span style="display:inline-block;width:8px;height:8px;border-radius:2px;background:{_esc(section.accent_color)};vertical-align:middle;margin-right:8px;"></span>
                  <span style="font-size:15px;font-weight:700;color:#1C1917;letter-spacing:0.3px;">{_esc(section.topic_name)}</span>
                  <span style="font-size:12px;color:#A8A29E;margin-left:8px;">{len(section.items)} 条</span>
                </td>
              </tr>
              {"".join(cards)}
            </table>
          </td>
        </tr>
        """)

    web_cta = ""
    if settings.web_url:
        web_cta = f"""
        <div style="margin-bottom:14px;">
          <a href="{_esc(settings.web_url)}" target="_blank" style="display:inline-block;background:#1C1917;color:#FAF9F6;font-size:13px;font-weight:600;padding:10px 22px;border-radius:999px;text-decoration:none;letter-spacing:0.2px;">打开网页版存档 &amp; 调整兴趣 &rarr;</a>
        </div>
        """

    return f"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1.0">
  <title>{_esc(edition.title)}</title>
</head>
<body style="margin:0;padding:0;background-color:#F5F3EE;font-family:-apple-system,BlinkMacSystemFont,'PingFang SC','Hiragino Sans GB','Microsoft YaHei','Segoe UI',sans-serif;color:#1C1917;-webkit-font-smoothing:antialiased;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#F5F3EE;">
    <tr>
      <td align="center" style="padding:28px 14px 40px 14px;">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background-color:#FFFFFF;border:1px solid #E8E4DC;border-radius:14px;overflow:hidden;">

          <!-- Masthead -->
          <tr>
            <td style="padding:32px 28px 22px 28px;border-bottom:1px solid #EFECE5;">
              <div style="font-size:11px;font-weight:700;letter-spacing:1.8px;text-transform:uppercase;color:#8C857B;margin-bottom:8px;">
                {_esc(site_title)} &nbsp;&middot;&nbsp; ISSUE #{edition.edition_number:02d}
              </div>
              <h1 style="margin:0 0 10px 0;font-size:24px;font-weight:700;line-height:1.3;color:#1C1917;letter-spacing:-0.3px;">
                今日精选简报
              </h1>
              <div style="font-size:13px;color:#78716C;">
                {_esc(date_cn)} &nbsp;&middot;&nbsp; 精选 {edition.item_count} 条 &nbsp;&middot;&nbsp; 约 {edition.reading_minutes} 分钟阅读
              </div>
            </td>
          </tr>

          <!-- TL;DR Overview -->
          <tr>
            <td style="padding:20px 28px 4px 28px;">
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#FAF8F4;border:1px solid #ECE7DF;border-radius:10px;">
                <tr>
                  <td style="padding:16px 20px;">
                    <div style="font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;color:#78716C;margin-bottom:8px;">
                      今日速览 &middot; TL;DR
                    </div>
                    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
                      {overview_rows}
                    </table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <!-- Topic Sections -->
          {"".join(sections_html_parts)}

          <!-- Footer -->
          <tr>
            <td align="center" style="padding:28px 28px 32px 28px;border-top:1px solid #EFECE5;background-color:#FCFBF9;">
              {web_cta}
              <div style="font-size:12px;color:#A8A29E;line-height:1.6;">
                由 {_esc(site_title)} 自动采集、去重并整合生成<br>
                {_esc(date_cn)} &nbsp;&middot;&nbsp; 私人定制简报
              </div>
            </td>
          </tr>

        </table>
      </td>
    </tr>
  </table>
</body>
</html>
"""


def render_plain_text(edition: DigestEdition) -> str:
    lines = [
        f"{edition.title} (Issue #{edition.edition_number:02d})",
        "=" * 48,
        "",
        "【今日速览】",
    ]
    for b in edition.overview:
        lines.append(f"- {b.replace('**', '')}")
    lines.append("")
    for sec in edition.sections:
        lines.append(f"## {sec.topic_name}")
        for it in sec.items:
            lines.append(f"- {it.title} ({it.source_name})")
            lines.append(f"  {it.summary.replace('**', '')}")
            lines.append(f"  {it.url}")
        lines.append("")
    return "\n".join(lines)


def send_newsletter_email(
    recipient: str,
    edition: DigestEdition,
    html_body: str,
    settings: SettingsConfig,
) -> tuple[bool, str | None]:
    smtp = get_smtp_config()
    sender = str(smtp["sender"])
    password = str(smtp["password"])
    host = str(smtp["host"])
    port = int(smtp["port"])
    to_addr = (recipient or str(smtp["receiver"])).strip()

    if not sender or not password or not to_addr:
        return False, "SMTP 配置或收件人邮箱不完整（需要 EMAIL_SENDER / EMAIL_PASSWORD / recipient_email）"

    msg = MIMEMultipart("alternative")
    msg["From"] = formataddr((str(Header(settings.site_title or "Daily Briefing", "utf-8")), sender))
    msg["To"] = to_addr
    subject = f"{settings.site_title} #{edition.edition_number:02d}｜{edition.edition_date}（{edition.item_count} 条精选）"
    msg["Subject"] = Header(subject, "utf-8")

    msg.attach(MIMEText(render_plain_text(edition), "plain", "utf-8"))
    msg.attach(MIMEText(html_body, "html", "utf-8"))

    try:
        if port == 465:
            with smtplib.SMTP_SSL(host, port, timeout=25) as server:
                server.login(sender, password)
                server.sendmail(sender, [to_addr], msg.as_string())
        else:
            with smtplib.SMTP(host, port, timeout=25) as server:
                server.starttls()
                server.login(sender, password)
                server.sendmail(sender, [to_addr], msg.as_string())
        return True, None
    except Exception as e:
        return False, str(e)
