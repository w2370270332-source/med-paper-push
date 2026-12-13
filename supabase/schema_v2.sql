-- ============================================================================
-- Daily Briefing v2 — Supabase Database Schema
-- 独立于旧版表结构（全部使用 digest_* 前缀），可在 Supabase SQL Editor 直接执行
-- ============================================================================

-- 1. 全局推送设置（单行表，id 固定为 1）
CREATE TABLE IF NOT EXISTS digest_settings (
    id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
    site_title TEXT NOT NULL DEFAULT 'Daily Briefing',
    recipient_email TEXT NOT NULL DEFAULT '',
    push_enabled BOOLEAN NOT NULL DEFAULT false,
    push_frequency TEXT NOT NULL DEFAULT 'daily'
        CHECK (push_frequency IN ('daily', 'weekdays', 'weekly')),
    push_time TEXT NOT NULL DEFAULT '08:00',
    push_days JSONB NOT NULL DEFAULT '["1","2","3","4","5"]'::jsonb,
    max_items_per_edition INTEGER NOT NULL DEFAULT 10,
    summary_style TEXT NOT NULL DEFAULT 'balanced'
        CHECK (summary_style IN ('concise', 'balanced', 'deep')),
    lookback_hours INTEGER NOT NULL DEFAULT 36,
    max_tavily_calls INTEGER NOT NULL DEFAULT 10,
    web_url TEXT NOT NULL DEFAULT '',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 2. 兴趣主题表（AI / 营养热点 / 咖啡 / 顶刊文献，支持自由增删改）
CREATE TABLE IF NOT EXISTS digest_topics (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    slug TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    kind TEXT NOT NULL DEFAULT 'general'
        CHECK (kind IN ('general', 'journal')),
    accent_color TEXT NOT NULL DEFAULT '#3B5BDB',
    description TEXT NOT NULL DEFAULT '',
    search_queries JSONB NOT NULL DEFAULT '[]'::jsonb,
    keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
    exclude_keywords JSONB NOT NULL DEFAULT '[]'::jsonb,
    journals JSONB NOT NULL DEFAULT '[]'::jsonb,
    max_items INTEGER NOT NULL DEFAULT 3,
    sort_order INTEGER NOT NULL DEFAULT 0,
    enabled BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 3. 定向信源表（RSS / Atom / 监控站点）
CREATE TABLE IF NOT EXISTS digest_sources (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    topic_id UUID REFERENCES digest_topics(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    source_type TEXT NOT NULL DEFAULT 'rss'
        CHECK (source_type IN ('rss', 'web', 'pubmed')),
    url TEXT NOT NULL UNIQUE,
    language TEXT NOT NULL DEFAULT 'en',
    enabled BOOLEAN NOT NULL DEFAULT true,
    last_fetched_at TIMESTAMPTZ,
    last_error TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 4. 简报期数表（邮件推送历史 + 网页在线阅读存档）
CREATE TABLE IF NOT EXISTS digest_editions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_number INTEGER NOT NULL DEFAULT 1,
    edition_date DATE NOT NULL,
    title TEXT NOT NULL,
    overview JSONB NOT NULL DEFAULT '[]'::jsonb,
    reading_minutes INTEGER NOT NULL DEFAULT 4,
    item_count INTEGER NOT NULL DEFAULT 0,
    sections JSONB NOT NULL DEFAULT '[]'::jsonb,
    email_html TEXT,
    email_status TEXT NOT NULL DEFAULT 'draft'
        CHECK (email_status IN ('draft', 'sent', 'failed', 'skipped')),
    email_error TEXT,
    sent_to TEXT,
    stats JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 5. 精选条目表（支持收藏、点赞/不感兴趣反馈以反向优化 AI 筛选）
CREATE TABLE IF NOT EXISTS digest_items (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    edition_id UUID REFERENCES digest_editions(id) ON DELETE CASCADE,
    topic_slug TEXT NOT NULL,
    topic_name TEXT NOT NULL,
    is_journal BOOLEAN NOT NULL DEFAULT false,
    url_hash TEXT NOT NULL,
    url TEXT NOT NULL,
    title TEXT NOT NULL,
    original_title TEXT,
    source_name TEXT NOT NULL,
    extra_sources JSONB NOT NULL DEFAULT '[]'::jsonb,
    published_at TIMESTAMPTZ,
    summary TEXT NOT NULL,
    why_it_matters TEXT,
    journal_meta JSONB,
    relevance_score INTEGER NOT NULL DEFAULT 7,
    bookmarked BOOLEAN NOT NULL DEFAULT false,
    feedback TEXT CHECK (feedback IN ('up', 'down')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 6. 已见 URL 去重表（记录已推送/已合并 URL，防止重复推）
CREATE TABLE IF NOT EXISTS digest_seen_urls (
    url_hash TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    title TEXT,
    seen_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- 索引
CREATE INDEX IF NOT EXISTS idx_digest_editions_date ON digest_editions(edition_date DESC, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_digest_items_edition ON digest_items(edition_id);
CREATE INDEX IF NOT EXISTS idx_digest_items_topic ON digest_items(topic_slug);
CREATE INDEX IF NOT EXISTS idx_digest_items_bookmarked ON digest_items(bookmarked) WHERE bookmarked = true;
CREATE INDEX IF NOT EXISTS idx_digest_items_feedback ON digest_items(feedback) WHERE feedback IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_digest_seen_urls_seen_at ON digest_seen_urls(seen_at DESC);

-- ============================================================================
-- RLS 策略（单人自用：仅登录态可访问，service_role 自动绕过 RLS）
-- ============================================================================
ALTER TABLE digest_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE digest_topics ENABLE ROW LEVEL SECURITY;
ALTER TABLE digest_sources ENABLE ROW LEVEL SECURITY;
ALTER TABLE digest_editions ENABLE ROW LEVEL SECURITY;
ALTER TABLE digest_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE digest_seen_urls ENABLE ROW LEVEL SECURITY;

DO $$
DECLARE
    tbl TEXT;
BEGIN
    FOREACH tbl IN ARRAY ARRAY[
        'digest_settings',
        'digest_topics',
        'digest_sources',
        'digest_editions',
        'digest_items',
        'digest_seen_urls'
    ]
    LOOP
        EXECUTE format('DROP POLICY IF EXISTS "authenticated_all_%s" ON %I;', tbl, tbl);
        EXECUTE format(
            'CREATE POLICY "authenticated_all_%s" ON %I FOR ALL TO authenticated USING (true) WITH CHECK (true);',
            tbl, tbl
        );
    END LOOP;
END $$;

-- ============================================================================
-- 默认初始数据（可重复执行，冲突时跳过）
-- ============================================================================
INSERT INTO digest_settings (
    id, site_title, recipient_email, push_enabled, push_frequency,
    push_time, max_items_per_edition, summary_style, lookback_hours, max_tavily_calls
) VALUES (
    1, 'Daily Briefing', '', false, 'daily',
    '08:00', 10, 'balanced', 36, 10
) ON CONFLICT (id) DO NOTHING;

-- 四大核心主题
INSERT INTO digest_topics (
    slug, name, kind, accent_color, description,
    search_queries, keywords, exclude_keywords, journals, max_items, sort_order, enabled
) VALUES
(
    'ai-tech',
    'AI 与科技动态',
    'general',
    '#3B5BDB',
    '关注前沿大模型发布、AI Agent 与编程工具演进、高价值开源项目、AI 落地产品与关键科技行业动态。偏好一手技术博客、实质性突破与深度工程复盘，过滤纯营销软文、标题党和无实质内容的融资快讯。',
    '["AI LLM release OR AI agent breakthrough news", "大模型 AI Agent 开源 新产品 科技动态"]'::jsonb,
    '["LLM", "Agent", "Claude", "Gemini", "OpenAI", "DeepSeek", "open source", "大模型", "开源", "AI工具"]'::jsonb,
    '["培训班", "免费领课", "股票涨停", "概念股"]'::jsonb,
    '[]'::jsonb,
    3,
    1,
    true
),
(
    'nutrition-frontier',
    '营养学热点与前沿',
    'general',
    '#2F6F4E',
    '关注营养学与代谢健康领域的行业热点、权威指南更新、膳食干预新趋势、肠道菌群与功能性食品前沿进展。偏好权威机构解读、循证医学视角和高质量科普，过滤伪科学养生谣言与保健品软广。',
    '["nutrition science breakthrough metabolic health gut microbiome news", "营养学 前沿 膳食指南 肠道菌群 代谢健康"]'::jsonb,
    '["nutrition", "dietary", "metabolic", "microbiome", "longevity", "营养", "膳食", "代谢", "肠道菌群", "功能性食品"]'::jsonb,
    '["微商", "减肥药代购", "神效", "偏方"]'::jsonb,
    '[]'::jsonb,
    3,
    2,
    true
),
(
    'coffee-world',
    '咖啡领域',
    'general',
    '#9C5A2B',
    '关注精品咖啡行业动态、生豆产区与处理法创新、烘焙与萃取技术研究、咖啡风味科学、重要赛事（WBC/WBrC）与品牌趋势。过滤普通门店促销、团购优惠券和纯网红探店广告。',
    '["specialty coffee roasting brewing flavor science industry news", "精品咖啡 烘焙 萃取 处理法 风味 行业动态"]'::jsonb,
    '["specialty coffee", "roasting", "extraction", "fermentation", "barista", "精品咖啡", "烘焙", "手冲", "意式", "风味", "产区"]'::jsonb,
    '["优惠券", "9.9元", "团购", "探店打卡"]'::jsonb,
    '[]'::jsonb,
    2,
    3,
    true
),
(
    'top-journals',
    '顶刊文献 · 营养与咖啡',
    'journal',
    '#8B2635',
    '仅精选国际顶级期刊发表的营养学、代谢健康、膳食干预及咖啡风味化学/生物活性研究。重点关注 RCT、大型队列、机制突破和高水平综述；过滤样本量极小、方法学粗糙或与营养/咖啡无关的泛医学论文。',
    '[]'::jsonb,
    '["nutrition", "diet", "dietary", "metabolic", "obesity", "microbiome", "gut microbiota", "polyphenol", "coffee", "caffeine", "chlorogenic", "roasting", "coffee flavor", "coffee aroma"]'::jsonb,
    '["case report", "erratum", "corrigendum", "retraction"]'::jsonb,
    '["N Engl J Med", "Lancet", "JAMA", "BMJ", "Nat Med", "Nat Metab", "Cell Metab", "Am J Clin Nutr", "Obes Rev", "Gut", "Microbiome", "Food Chem", "J Agric Food Chem", "Trends Food Sci Technol", "Food Res Int", "npj Sci Food"]'::jsonb,
    3,
    4,
    true
)
ON CONFLICT (slug) DO NOTHING;

-- 精选高信噪比 RSS 默认信源
INSERT INTO digest_sources (topic_id, name, source_type, url, language, enabled)
SELECT t.id, s.name, 'rss', s.url, s.language, true
FROM (VALUES
    ('ai-tech', 'Hacker News · Best', 'https://hnrss.org/best?count=15', 'en'),
    ('ai-tech', 'Simon Willison Weblog', 'https://simonwillison.net/atom/everything/', 'en'),
    ('ai-tech', 'OpenAI News', 'https://openai.com/news/rss.xml', 'en'),
    ('ai-tech', '机器之心', 'https://www.jiqizhixin.com/rss', 'zh'),
    ('nutrition-frontier', 'ScienceDaily · Nutrition', 'https://www.sciencedaily.com/rss/health_medicine/nutrition.xml', 'en'),
    ('nutrition-frontier', 'Nature · Nutrition & Health', 'https://www.nature.com/subjects/nutrition.rss', 'en'),
    ('nutrition-frontier', 'Harvard Nutrition Source', 'https://nutritionsource.hsph.harvard.edu/feed/', 'en'),
    ('coffee-world', 'Daily Coffee News', 'https://dailycoffeenews.com/feed/', 'en'),
    ('coffee-world', 'Sprudge', 'https://sprudge.com/feed', 'en'),
    ('coffee-world', 'Perfect Daily Grind', 'https://perfectdailygrind.com/feed/', 'en')
) AS s(topic_slug, name, url, language)
JOIN digest_topics t ON t.slug = s.topic_slug
ON CONFLICT (url) DO NOTHING;
