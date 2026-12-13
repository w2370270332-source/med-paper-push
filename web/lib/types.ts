export interface DigestSettings {
  id: number;
  site_title: string;
  recipient_email: string;
  push_enabled: boolean;
  push_frequency: "daily" | "weekdays" | "weekly";
  push_time: string;
  push_days: string[];
  max_items_per_edition: number;
  summary_style: "concise" | "balanced" | "deep";
  lookback_hours: number;
  max_tavily_calls: number;
  web_url: string;
  updated_at?: string;
}

export interface DigestTopic {
  id: string;
  slug: string;
  name: string;
  kind: "general" | "journal";
  accent_color: string;
  description: string;
  search_queries: string[];
  keywords: string[];
  exclude_keywords: string[];
  journals: string[];
  max_items: number;
  sort_order: number;
  enabled: boolean;
}

export interface DigestSource {
  id: string;
  topic_id: string | null;
  name: string;
  source_type: "rss" | "web" | "pubmed";
  url: string;
  language: string;
  enabled: boolean;
  last_fetched_at: string | null;
  last_error: string | null;
}

export interface JournalMeta {
  journal?: string;
  study_type?: string;
  key_data?: string;
  doi?: string;
  pmid?: string;
  authors?: string;
}

export interface DigestItem {
  id: string;
  edition_id: string;
  topic_slug: string;
  topic_name: string;
  is_journal: boolean;
  url_hash: string;
  url: string;
  title: string;
  original_title: string | null;
  source_name: string;
  extra_sources: { name: string; url: string }[];
  published_at: string | null;
  summary: string;
  why_it_matters: string | null;
  journal_meta: JournalMeta | null;
  relevance_score: number;
  bookmarked: boolean;
  feedback: "up" | "down" | null;
  created_at: string;
}

export interface DigestEdition {
  id: string;
  edition_number: number;
  edition_date: string;
  title: string;
  overview: string[];
  reading_minutes: number;
  item_count: number;
  sections: unknown[];
  email_html: string | null;
  email_status: "draft" | "sent" | "failed" | "skipped";
  email_error: string | null;
  sent_to: string | null;
  stats: {
    tavily_calls?: number;
    raw_collected?: number;
    after_dedup?: number;
    selected?: number;
    model?: string;
  };
  created_at: string;
}
