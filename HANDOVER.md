# med-paper-push 交接文档

> 交接日期：2026-12-13
> 状态：**自动推送已停止**（代码层面已停用全部定时触发，详见第 2 节）
> 仓库：`https://github.com/w2370270332-source/med-paper-push`（默认分支 `master`）
> 本地目录：`g:/vs/med-paper-push/`

本文档写给下一位接手的 AI / 工程师。先读第 2 节的“停止清单”和第 10 节的“接手顺序”，
再决定是恢复运行、重构，还是彻底下线。

---

## 1. 项目是什么

预防医学与营养学方向的**每日/每周文献追踪系统**：

1. 从 PubMed（19 种目标期刊）、RSS/Atom、medRxiv/bioRxiv、ClinicalTrials.gov 抓最新论文；
2. 用 DeepSeek 对每篇论文做 8 字段结构化分析（背景/方法/发现/意义/局限/相关性/相关性评分等）；
3. 写入 Supabase `paper_pool`；
4. 按每个用户的**研究领域、推送时间/频率、相关性阈值**匹配论文，发 HTML 邮件（QQ SMTP）；
5. 同步到 Zotero（14 个研究领域 collection）；
6. 生成 Markdown 日报/周报，并写入仓库内 `obsidian/` 知识库；
7. 可选推送到飞书。

Web 端（Next.js 16 + Ant Design 5 + Supabase Auth）提供用户偏好设置和管理员后台。

---

## 2. 停止状态与停止清单（重要）

### 2.1 已经完成的停止动作

| # | 位置 | 动作 | 效果 |
|---|------|------|------|
| 1 | `.github/workflows/daily-push.yml` | 删除 `schedule:`，仅保留 `workflow_dispatch` | 每天 00:00 UTC 的日报不再自动跑 |
| 2 | `.github/workflows/distribute.yml` | 删除 `schedule:` | **每 15 分钟一次的分发不再自动跑**（这是最主要的推送来源） |
| 3 | `.github/workflows/weekly-push.yml` | 删除 `schedule:` | 周日周报不再自动跑 |
| 4 | `.github/workflows/daily-reminder.yml` | 删除 `schedule:` | 每日飞书提醒不再自动跑 |
| 5 | `web/vercel.json` | `"crons": []` | Vercel 不再定时调用 `/api/cron` |
| 6 | `web/app/api/cron/route.ts` | 增加开关：`PUSH_ENABLED !== "true"` 时直接返回 `{disabled:true}` | 即使有人/cron 调用该接口，也不会 dispatch 工作流 |
| 7 | Windows 计划任务 `PaperWeeklyPush` | 原状态即为 **Disabled** | 本机不会触发 |
| 8 | 本地 `python pipeline.py` | 无正在运行的进程 | 无本地推送 |

提交说明：远程 `master` 上的提交 `chore: stop scheduled literature push`。
四个 workflow 仍保留完整任务逻辑，可随时手动触发（`workflow_dispatch`）。

### 2.2 仍需人工确认的事（AI 无凭据，做不了）

按重要性排序：

1. **确认 Vercel 已重新部署**。
   本次修改了 `web/vercel.json` 和 `web/app/api/cron/route.ts`，只有部署生效后 cron 才会真正消失。
   若 Vercel 已连接 GitHub 自动部署，push 后会自动重建；请在 Vercel Dashboard →
   项目 `med-paper-push` → Deployments 确认最新部署包含该 commit。
   若未自动部署，手动 Redeploy，或到 Settings → Cron Jobs 删除定时任务。
2. **撤销 Vercel 环境变量里的 `GH_PAT`**（或将其替换为失效 token）。
   这是双保险：即使旧部署里的 cron 仍被调用，没有有效 token 也无法触发 GitHub Actions。
3. **到 GitHub Actions 页面取消正在运行 / 排队中的任务**。
   停止瞬间若有 `distribute` 正在跑，可能会再发一封邮件。`gh` CLI 当前 token 失效，
   需在网页 Actions → 选中运行 → Cancel。
4. **确认没有其他外部调度**：
   - Supabase 的 Database → Cron Jobs / pg_cron（`schema.sql` 里没有，但请在控制台确认）；
   - 任何服务器上的 crontab / systemd timer；
   - 其他机器上的计划任务。
5. **（建议）轮换密钥**：`GH_PAT`、邮箱 SMTP 授权码、`SUPABASE_SERVICE_KEY`、
   `DEEPSEEK_API_KEY`、Zotero API key、飞书 App Secret。轮换后旧泄露面即失效。
6. **决定外部资源去留**：Supabase 免费项目长期不活动会暂停；Vercel 项目、GitHub 仓库
   是否保留由你决定。停用不需要删除数据。

### 2.3 如何验证“确实停了”

```bash
# 远程 workflow 已无 schedule（应看到只有 workflow_dispatch）
git -C g:/vs/med-paper-push fetch origin
git -C g:/vs/med-paper-push show origin/master:.github/workflows/distribute.yml | head -12

# Windows 计划任务
schtasks /query /tn PaperWeeklyPush /fo LIST

# GitHub（需要有效 gh 登录）
gh workflow list -R w2370270332-source/med-paper-push
gh run list -R w2370270332-source/med-paper-push --limit 10
```

Vercel：Dashboard → 项目 → Settings → Cron Jobs，应为空。

---

## 3. 系统拓扑与数据流

```
┌────────────────────── GitHub Actions（已停 schedule，仅手动） ──────────────────────┐
│                                                                                   │
│  scraper.py ──▶ analyze.py ──▶ sync_to_supabase.py ──▶ distribute.py ──▶ QQ SMTP  │
│      │              │                  │                    │                     │
│      ▼              ▼                  ▼                    ▼                     │
│ scraped_papers  analysis_daily    Supabase            push_history               │
│   .json          .json           paper_pool                                      │
│      │              │                  │                                          │
│      │              ├──▶ zotero_sync.py ──▶ Zotero API（14 collections）           │
│      │              ├──▶ report_generator.py ──▶ report_daily.md / report_weekly.md│
│      │              └──▶ obsidian_notes.py ──▶ obsidian/（收件箱/周报/主题索引）    │
│      │                                                                            │
│ daily-reminder.yml ──▶ daily_reminder.py ──▶ 飞书                                  │
│ weekly-push.yml    ──▶ feishu_push.py    ──▶ 飞书                                  │
└───────────────────────────────────────────────────────────────────────────────────┘
                                   ▲
                                   │ workflow_dispatch
┌────────────────────── Vercel（Next.js Web + Cron，cron 已清空） ───────────────────┐
│  /dashboard 用户偏好   /admin 用户管理   /api/cron（默认 disabled）                 │
│  /api/test-push（管理员测试发信）                                                   │
└───────────────────────────────────────────────────────────────────────────────────┘
```

原定时计划（停止前）：

| 触发 | 时间 | 任务 |
|------|------|------|
| GitHub `daily-push.yml` | 每天 00:00 UTC（北京 08:00） | 抓取→分析→入库→Zotero→分发→日报→Obsidian |
| GitHub `distribute.yml` | 每 15 分钟（00:00–00:45 UTC 除外） | 按用户时区/偏好分发 |
| GitHub `weekly-push.yml` | 周日 12:00 UTC（北京 20:00） | 7 天抓取→周度综合→周报→飞书 |
| GitHub `daily-reminder.yml` | 每天 23:00 UTC（北京 07:00） | 飞书每日学习/健康提醒 |
| Vercel cron | 00:15 / 周日 12:15 UTC | 调 `/api/cron` 触发上面两个 workflow（备份通道） |

---

## 4. 外部服务与凭据位置

| 服务 | 标识 / 位置 | 用途 |
|------|-------------|------|
| GitHub | `w2370270332-source/med-paper-push`，分支 `master` | 代码、Actions、数据自动回写 |
| Vercel | 项目 `med-paper-push`；projectId `prj_isKNuSVB4MOPRH4h81rhkZaZ110Y`；teamId `team_TPh6bfy8M0SXye7FGi6MiZBj`；根目录 `web/` | Web 后台、cron |
| Supabase | URL 见 Vercel 环境变量 / `web/.env.local` | Auth + 论文池 + 推送历史 |
| DeepSeek | `DEEPSEEK_API_KEY` | 论文分析 |
| Zotero | `ZOTERO_API_KEY` + `ZOTERO_USER_ID` | 文献入库 |
| 飞书 | `FEISHU_APP_ID` + `FEISHU_APP_SECRET` | 周报/提醒推送 |
| QQ 邮箱 SMTP | `EMAIL_SMTP_HOST/PORT/SENDER/PASSWORD` | 邮件分发 |

凭据存放：

- GitHub Actions Secrets：仓库 Settings → Secrets and variables → Actions。
- Vercel：项目 Settings → Environment Variables。
- 本地：`web/.env.local`、`.env.email.json`（均被 `.gitignore` 忽略，不在仓库中）。
- **当前本机状态**：`gh` 已登录 `w2370270332-source` 但 token 失效；`vercel` CLI 已登出。
  接手者需要重新 `gh auth login` / `vercel login` 才能操作这两个平台。

环境变量清单（仅名称）：

```
Python: SCRAPE_DAYS, DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, DEEPSEEK_MODEL,
        SUPABASE_URL, SUPABASE_SERVICE_KEY,
        ZOTERO_API_KEY, ZOTERO_USER_ID,
        EMAIL_SMTP_HOST, EMAIL_SMTP_PORT, EMAIL_SENDER, EMAIL_PASSWORD, EMAIL_RECEIVER,
        FEISHU_APP_ID, FEISHU_APP_SECRET, DISTRIBUTE_FORCE
Web:    NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
        SUPABASE_SERVICE_KEY, DEEPSEEK_API_KEY, GH_PAT,
        EMAIL_SMTP_HOST, EMAIL_SMTP_PORT, EMAIL_SENDER, EMAIL_PASSWORD,
        PUSH_ENABLED（新增：仅 "true" 时 /api/cron 才 dispatch）
```

---

## 5. 目录与关键文件

```
med-paper-push/
├─ scraper.py             # 4 源抓取 → scraped_papers.json
├─ analyze.py             # DeepSeek 分析（--mode daily|weekly）→ analysis_*.json
├─ sync_to_supabase.py    # 分析结果 upsert 到 paper_pool（参数 daily|weekly）
├─ distribute.py          # 用户匹配 + 邮件分发；核心调度门控在这里
├─ zotero_sync.py         # Zotero 入库（--dry-run 可试跑）
├─ report_generator.py    # 生成 report_daily.md / report_weekly.md
├─ obsidian_notes.py      # 写入 obsidian/ 收件箱、周报、主题索引
├─ daily_reminder.py      # 飞书每日提醒（--dry-run）
├─ feishu_push.py         # 报告摘要推飞书（--mode daily|weekly）
├─ pipeline.py            # 旧版本地编排脚本（有 bug，未被 Actions 使用）
├─ send_email.py / generate_report.py  # 旧版单收件人流程（未被 Actions 使用）
├─ requirements.txt
├─ .github/workflows/     # daily-push / distribute / weekly-push / daily-reminder
├─ web/                   # Next.js 16 后台（独立 npm 项目）
│   ├─ app/api/cron/route.ts       # Vercel cron → workflow_dispatch
│   ├─ app/api/test-push/route.ts  # 管理员测试发信
│   ├─ app/actions.ts              # sendTestPush 等 server actions
│   ├─ app/dashboard/              # 用户偏好
│   ├─ app/admin/                  # 用户/邀请码/邮箱收件人管理
│   ├─ lib/auth.ts, lib/supabase.ts
│   ├─ schema.sql                  # Supabase 全量 schema
│   └─ vercel.json                 # 当前 crons 已清空
├─ obsidian/              # 自动生成的知识库内容（已提交进仓库）
├─ scraped_papers.json    # 最近一次抓取结果（工作流会 commit）
├─ analysis_daily.json    # 最近一次分析结果
├─ zotero_sync_state.json # Zotero 去重状态
└─ report_daily.md / report_weekly.md
```

数据文件说明：

- `scraped_papers.json`：`{meta:{generated_at,days_back,total_papers,sources}, papers:[...]}`。
  PubMed 条目多 `pmid/authors/volume/issue/pages/issn/pub_types`，试验条目多 `nct_id/status`。
- `analysis_daily.json`：`{papers:[{index,title_cn,findings,relevance,relevance_score,pmid,url,...}], _meta}`。
- `zotero_sync_state.json`：去重键 → Zotero item key 的映射（`pmid:`/`doi:`/`nct:`/`url:`/`title:sha`）。

---

## 6. 数据库（Supabase）

完整定义见 `web/schema.sql`。

| 表 | 关键字段 | 说明 |
|----|----------|------|
| `invite_codes` | code, created_by, used_by, used_at | 注册邀请码 |
| `user_preferences` | user_id, research_areas(jsonb), cas_quartiles, min_impact_factor, push_frequency, push_time, push_days, enabled, interest_description, relevance_threshold | 注册用户偏好 |
| `paper_pool` | pmid, title, title_cn, journal, pub_date, relevance_score, 8 个分析字段, deep_analysis(jsonb), fetched_at | 论文池，Actions 写入 |
| `push_history` | user_id(可空), paper_ids, paper_count, report_content, pushed_at | 去重与审计；邮箱收件人用 `Recipient: <email>` 写在 report_content 前缀 |
| `email_recipients` | email, research_areas, push_* , relevance_threshold, enabled | 未注册的纯邮箱收件人 |

函数 / 触发器：`get_user_info()`（SECURITY DEFINER 查询用户+偏好）、
`handle_new_user()`（注册时校验并消费邀请码、建默认偏好）、`is_admin()`。

RLS：`invite_codes` / `user_preferences` / `paper_pool` / `push_history` 已启用；
**`email_recipients` 未启用 RLS**，接手时建议补上（见第 8 节）。

---

## 7. 本地运行方式

前提：Python 3.12+，Node.js 22+。

```bash
cd g:/vs/med-paper-push

# 1) 抓取（默认 1 天，SCRAPE_DAYS=7 可抓一周）
python scraper.py

# 2) 分析（需要 DEEPSEEK_API_KEY）
python analyze.py --mode daily

# 3) 入库（需要 SUPABASE_URL / SUPABASE_SERVICE_KEY）
python sync_to_supabase.py daily

# 4) Zotero 入库（先 dry-run）
python zotero_sync.py --dry-run
python zotero_sync.py

# 5) 分发（DISTRIBUTE_FORCE=1 可跳过时间门控）
SUPABASE_URL=... SUPABASE_SERVICE_KEY=... DISTRIBUTE_FORCE=1 python distribute.py

# 6) 报表 / Obsidian
python report_generator.py --mode daily
python obsidian_notes.py

# 7) Web 后台
cd web && npm install && npm run dev
```

依赖：Python 见 `requirements.txt`（scrapling / curl_cffi / patchright 等）；
Web 见 `web/package.json`（Next 16.2.9、React 19.2.4、antd 5、supabase-js 2、nodemailer 9）。

---

## 8. 恢复运行的方法

按需选择，建议先在本地手动跑通再恢复定时。

### 8.1 恢复 GitHub Actions 定时

在四个 workflow 的 `on:` 下加回：

```yaml
# daily-push.yml
  schedule:
    - cron: "0 0 * * *"      # 北京 08:00

# distribute.yml
  schedule:
    - cron: "15,30,45 0 * * *"
    - cron: "*/15 1-23 * * *"

# weekly-push.yml
  schedule:
    - cron: "0 12 * * 0"     # 北京周日 20:00

# daily-reminder.yml
  schedule:
    - cron: "0 23 * * *"     # 北京 07:00
```

提交并 push 到 `master`。GitHub 只对默认分支的 schedule 生效。

### 8.2 恢复 Vercel cron（备份通道）

1. `web/vercel.json` 恢复：

```json
{
  "crons": [
    { "path": "/api/cron?mode=daily", "schedule": "15 0 * * *" },
    { "path": "/api/cron?mode=weekly", "schedule": "15 12 * * 0" }
  ]
}
```

2. 在 Vercel 环境变量设置 `PUSH_ENABLED=true`，重新部署。

### 8.3 本地 Windows 计划任务

`PaperWeeklyPush` 当前 Disabled。恢复：

```powershell
Enable-ScheduledTask -TaskName "PaperWeeklyPush"
```

或删掉它（该任务调用的是旧版 `run_weekly.bat → pipeline.py`，而 `pipeline.py` 有 NameError，
建议不要启用，改用 GitHub Actions）。

---

## 9. 已知问题与技术债（接手前必读）

按严重程度排序：

1. **`pipeline.py` 第 32 行使用 `os.environ` 但未 `import os`** → 一旦运行直接 NameError。
   该脚本是旧版本地流程，GitHub Actions 未使用。要么修，要么删除。
2. **周报数据链断裂**：`analyze.py --mode weekly` 输出 `analysis_weekly.json`（`sections` 结构），
   但 `sync_to_supabase.load_analysis` 只读 `data["papers"]` → 周报内容不会进 Supabase。
3. **`distribute.py` 调度门控不一致**：
   - `weekly` 频率只在**周一**发送（`now.weekday()+1 == "1"`），但 UI/定时是**周日**；
   - `daily` 模式不检查 `push_days`；
   - 无论如何每天最多发一次（`last_push` 与今天同日期即跳过），`weekdays` 语义被削弱。
4. **先付费分析、后判断是否发送**：`deep_analyze_papers()` 在 `_should_send_now()` 之前执行，
   不发信的那些轮次也会调用 DeepSeek，浪费额度。
5. **匹配逻辑未使用部分字段**：`cas_quartiles`、`min_impact_factor`、`interest_description`
   存了但 `_match_papers` 未使用（`quartiles` 参数被接收后丢弃）。
6. **去重依赖 36h + `push_history` 7 天回看**；`sync_to_supabase` 每次都刷新 `fetched_at`，
   会让所有旧论文看起来“新鲜”。标题 ILIKE 匹配未转义 `%`/`_`。
7. **`email_recipients` 未启用 RLS**：anon key 可能直接读取/篡改。建议：
   `ALTER TABLE email_recipients ENABLE ROW LEVEL SECURITY;` 并只允许 service role / admin。
8. **`zotero_sync.py` 的 DOI 正则**会把 DOI 截断（如 `doi:10.64898/2026`），
   影响去重精度；`build_item` 类型标注 `-> dict` 实际返回 tuple。
9. **`feishu_push.py`** 期待 `## 本周重点关注` 小节，但 `report_generator.py` 不产出，
   周报飞书摘要可能为空；旧文件 `report.md` 与新文件 `report_daily.md` 命名不统一。
10. **`daily_reminder.py` 的阶段表**覆盖 2026-09 → 2029-06，过期后需更新。
11. **时区硬编码**：Python 侧 `UTC+8`，GitHub cron 用 UTC，改时间时两边都要动。
12. **无数据库级并发锁**：双通道（GitHub + Vercel）只靠 Actions `concurrency` 组去重。

---

## 10. 建议的接手顺序

1. **先读第 2 节并完成人工确认**，确保系统真的停了（尤其 Vercel 部署与运行中任务）。
2. 重新登录 `gh` / `vercel`，确认仓库与项目可访问。
3. **本地复现一次完整手动流程**（scraper → analyze → sync → dry-run Zotero → DISTRIBUTE 不发信模式）。
   建议给 `distribute.py` 加 `--dry-run` 或环境变量开关，避免测试时误发邮件。
   （当前没有 dry-run，测试前先把 `user_preferences.enabled` / `email_recipients.enabled` 关掉。）
4. 修第 9 节中的 1–5 项，再考虑恢复定时。
5. 恢复前先只开 `daily-push`（它内部会调用一次 distribute），
   观察 1–2 天，再考虑恢复 `distribute` 的 15 分钟轮询。
6. 补 RLS、密钥轮换、监控（失败通知）后再交付生产使用。

---

## 11. 安全与操作注意

- **不要**在文档、commit、聊天中粘贴真实密钥；密钥只放 GitHub Secrets / Vercel Env / 本地 gitignored 文件。
- `SUPABASE_SERVICE_KEY` 权限等同数据库管理员，泄露影响最大，优先轮换。
- `GH_PAT` 能触发工作流并读写仓库，停用后建议直接吊销。
- 本机 Windows Git Bash 下不要用 `rm -rf` 删除项目目录（历史上有误删教训）；
  删除请用 `powershell.exe -Command "Remove-Item -Path '...' -Recurse -Force"`。
- 接手时若本地 `g:/vs/med-paper-push` 与远程不一致：本地 `master` 落后远程，
  且有未提交的 `scraped_papers.json` / `obsidian/` 改动。建议先 `git stash` 或新开 worktree，
  **不要**直接 `git reset --hard` 覆盖。

---

## 附：本次停止涉及的文件

```
.github/workflows/daily-push.yml       (remove schedule)
.github/workflows/distribute.yml       (remove schedule)
.github/workflows/weekly-push.yml      (remove schedule)
.github/workflows/daily-reminder.yml   (remove schedule)
web/vercel.json                        (crons: [])
web/app/api/cron/route.ts              (PUSH_ENABLED kill switch)
HANDOVER.md                            (本文件)
```
