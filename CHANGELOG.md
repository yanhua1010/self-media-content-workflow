# Changelog

All notable changes to this project will be documented in this file.

## Unreleased

### Features

- Add overseas platform support: TikTok and Instagram (Reels, carousels, feed posts) copywriting references covering the 1 to 2 second hook, on-screen text, captions, hashtags, covers, link in bio only, new-account warm-up, and AI-generated content labels; TikTok and Reels rows, a cross-posting section and release-matrix fields in the video platform versions; and TikTok and Instagram in platform selection, routing, and quality gates. Existing Chinese-platform behaviour is unchanged.
- Add English-audience writing guidance for X, TikTok, Instagram, and YouTube: write natively in English, remove translated phrasing, no em or en dashes in copy, and build-in-public style for indie product accounts.
- Add product-led account guidance for indie SaaS and tool sites: demo the real product doing the job, use only real outputs as proof (AI images only as labelled inputs), and tag every link with `utm_source=<platform>&utm_medium=social&utm_campaign=<topic-slug>`; `self-media-content-analytics` gains a site attribution step (platform views, link clicks, GA4 sessions by `utm_source`, signups, purchases) with a template.
- Add Reddit support: `self-media-trend-radar` finds subreddits and threads worth joining, reads comments and subreddit rules (optionally through the AIsa REST API), and returns a list with a rule verdict per thread; `self-media-platform-copywriting` drafts Reddit replies and posts that follow each subreddit's rules on AI content, self-promotion and links, keep personal claims for the user to confirm, and are posted by the user, never automatically.
- Add an optional overseas comparison mode to `self-media-trend-radar`: a dependency-free Python script that searches X, YouTube and Reddit against Xiaohongshu, Douyin and Bilibili through the AIsa REST API, scores each side's recent engagement on a log scale, and writes a Markdown report, with free cost quotes, a per-run budget cap enforced by the gateway, and offline replay of saved responses.
- Add a source-checked social-auto-upload adapter and Node publish script for per-platform video packs, with dry-run planning, confirmation, private/draft defaults, and post-upload records.
- Add explainer narrative and style guidance distilled from high-performing text-led science explainers: second-person or motif hooks, a central question within 15 seconds, an early title card, visible progress devices, an emotional peak with a concrete person, callback endings, one-idea-per-line writing rules, family visual style, visual route choice (procedural motion graphics, illustration, or mixed), slow ambient score selection, and an optional subtitle-only (no voice) format.
- Add an optional, provider-neutral animated-explainer production path for narrated videos without on-camera presenters: story beats, synthetic voice selection, visual anchor, composition, licensed-music mixing with ducking, loudness checks, and fallbacks.
- Add multi-platform video versioning: one master, derived landscape/vertical versions (native re-layout or wrapped vertical with hook title and burned-in captions), SRT captions, per-platform covers, safe areas, music attribution, and AI-labeling fields, plus a release-matrix template.
- Add YouTube platform copywriting guidance (titles, thumbnails, descriptions with chapters, tags, captions, audience and synthetic-content settings) and add YouTube to platform selection and delivery checklists.
- Add `self-media-video-publisher`: per-platform publish packs and tiered publishing (manual pack, form-fill helper, private/draft upload, scheduled) with per-platform authorization, adapter discovery (official YouTube Data API, form-fill extensions, browser-automation uploaders), and credential boundaries.
- Add an optional, provider-neutral digital-human video production path with likeness/voice rights checks, user-managed sensitive-asset uploads, third-party data-processing review, presenter generation, visual composition, captions, 9:16 checks, quality gates, and privacy-safe delivery metadata.

## 0.1.0 - 2026-07-22

### Features

- Add a nine-Skill suite covering briefs, strategy, trend research, platform copywriting, short video, analytics, delivery, and WeChat draft publishing, orchestrated by `self-media-content-workflow`.
- Add reusable templates for account profiles, topic pools, calendars, storyboards, metrics, reviews, registries, and task state.
- Add a visual style library with eight image-style presets and a recommend-and-choose step before asset generation.
- Add tool-agnostic publishing, research, credential, and account-safety boundaries.
- Distribute through the standard `npx skills` CLI, with a repository validator, documentation, and continuous integration.
