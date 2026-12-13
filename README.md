# Daily Briefing v2 · 个人全网精选简报系统

> 从旧版医学论文推送全面重构（旧版已完整备份在 `legacy-v1` 分支）。
> 复用现有 Vercel 网址、Supabase 数据库、GitHub Actions 免费算力与 QQ SMTP 邮件通道，面向单人自用。

## 核心能力

- **四大预设主题（网页端随时自由增删改）**：
  1. **AI 与科技动态**：Tavily 全网检索 + 精选科技 RSS
  2. **营养学热点与前沿**：Tavily 全网检索 + 权威科普/媒体 RSS
  3. **咖啡领域**：Tavily 全网检索 + 精品咖啡垂直 RSS
  4. **顶刊文献 · 营养与咖啡**：轻量 PubMed 顶刊抓取器（NEJM / Lancet / JAMA / BMJ / Nat Med / Cell Metab / AJCN / Food Chem / JAFC 等，精准过滤营养与咖啡领域）
- **两阶段 AI 整合引擎 (`engine/`)**：去重过滤 → 结合个人兴趣与历史点赞/点踩反馈批量打分与跨源合并 → 仅对入选条目提取正文 → 主编级中文整合总结 + 3 句话今日速览。
- **精美杂志风双端体验**：
  - **Web 端 (`web/`)**：Next.js 16 + Tailwind CSS v4 极简阅读流（简报存档、收藏与反馈、主题与信源管理、推送控制与邮件原样预览）。
  - **邮件端 (`engine/mailer.py`)**：600px 居中暖白 Newsletter 版式，100% Table + Inline CSS，兼容 QQ 邮箱、Apple Mail 与 Gmail。
- **额度硬保护**：默认仅用 Tavily `basic`（1 credit/次），内置 `MAX_TAVILY_CALLS=10` 单次调用硬上限；无 Key 或触达限额自动无缝降级为免费新闻源与 RSS。

## 快速上手（4 步上线）

### 1. 初始化 Supabase v2 新表
打开 Supabase Dashboard → **SQL Editor** → 粘贴并执行 [`supabase/schema_v2.sql`](supabase/schema_v2.sql)。
新表全部带 `digest_*` 前缀，与旧表完全隔离，执行后会自动写入四大主题和精选 RSS 源。

### 2. 配置 GitHub Secrets & Vercel 环境变量
- **GitHub Repository Secrets**（Settings → Secrets and variables → Actions）：
  - 新增 `TAVILY_API_KEY`（其余 `SUPABASE_URL`、`SUPABASE_SERVICE_KEY`、`DEEPSEEK_API_KEY`、`EMAIL_*` 沿用现有即可）。
- **Vercel 环境变量**（项目根目录保持 `web/`）：
  - 沿用现有 Supabase / SMTP / `GH_PAT` 变量，建议额外添加 `OWNER_EMAIL=你的登录邮箱` 锁定单人访问。

### 3. 本地试跑与邮件预览（不发邮件、不写库）
```bash
pip install -r requirements.txt
python -m engine.run --dry-run
# 生成预览文件：engine/.output/preview_email.html
```

### 4. 开启自动推送
1. 推送代码到 `master`，等待 Vercel 自动部署生效；
2. 登录你的网址 → 进入「推送设置」填好收件邮箱与网页地址 → 点「发送样式测试邮件」确认 QQ 邮箱渲染效果；
3. 点「立即抓取并推送邮件」验收第一期真实简报；
4. 确认满意后，在 `.github/workflows/digest.yml` 中取消 `schedule:` 注释并开启网页端「定时自动推送」开关。
