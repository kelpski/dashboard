import { z, type ZodTypeAny } from 'zod';

/**
 * Managed content blocks. Each block is plain, schema-validated data — no HTML,
 * no scripts, links restricted to https or site paths — so publishing content
 * can never inject code into roomsir.com or the marketplace. Public apps read
 * GET /api/public/content/:site and fall back to their built-in copy for any
 * block that has never been published. 3D scenes and layout stay in code and
 * ship through GitHub deployments.
 */
const text = (max: number, min = 0) => z.string().trim().min(min).max(max).refine((s) => !/[<>]/.test(s), 'Angle brackets are not allowed.');
const link = z.string().trim().max(300).regex(/^(\/[^\s]*|https:\/\/[^\s]+|mailto:[^\s]+)$/, 'Use https://, mailto: or a site path starting with /.');

export type FieldDef = { key: string; label: string; kind: 'text' | 'textarea' | 'link' | 'list' | 'bool'; max?: number; itemFields?: FieldDef[] };
type Block = { site: 'marketing' | 'marketplace'; label: string; help: string; fields: FieldDef[]; schema: ZodTypeAny };

export const CONTENT_SCHEMAS: Record<string, Block> = {
  'marketing.hero': {
    site: 'marketing', label: 'Homepage hero', help: 'Headline and supporting line over the opening scene.',
    fields: [{ key: 'headline', label: 'Headline', kind: 'text', max: 90 }, { key: 'subline', label: 'Supporting text', kind: 'textarea', max: 240 }, { key: 'ctaLabel', label: 'Button label', kind: 'text', max: 30 }],
    schema: z.object({ headline: text(90, 3), subline: text(240), ctaLabel: text(30, 2) }),
  },
  'marketing.banner': {
    site: 'marketing', label: 'Promotional banner', help: 'Optional strip above the navigation. Off unless enabled.',
    fields: [{ key: 'enabled', label: 'Show banner', kind: 'bool' }, { key: 'text', label: 'Text', kind: 'text', max: 140 }, { key: 'link', label: 'Link', kind: 'link' }],
    schema: z.object({ enabled: z.boolean(), text: text(140), link: link.or(z.literal('')) }),
  },
  'marketing.faq': {
    site: 'marketing', label: 'FAQ', help: 'Questions and answers in the FAQ chapter, in display order.',
    fields: [{ key: 'items', label: 'Questions', kind: 'list', itemFields: [{ key: 'q', label: 'Question', kind: 'text', max: 160 }, { key: 'a', label: 'Answer', kind: 'textarea', max: 1200 }] }],
    schema: z.object({ items: z.array(z.object({ q: text(160, 3), a: text(1200, 3) })).max(30) }),
  },
  'marketing.contact': {
    site: 'marketing', label: 'Contact details & app links', help: 'Inboxes and store links. Empty store links show “coming soon”.',
    fields: [
      { key: 'email', label: 'General email', kind: 'text', max: 120 }, { key: 'partnersEmail', label: 'Partnerships email', kind: 'text', max: 120 },
      { key: 'appStore', label: 'App Store link', kind: 'link' }, { key: 'googlePlay', label: 'Google Play link', kind: 'link' },
    ],
    schema: z.object({ email: z.string().email(), partnersEmail: z.string().email(), appStore: link.or(z.literal('')), googlePlay: link.or(z.literal('')) }),
  },
  'marketing.destinations': {
    site: 'marketing', label: 'Featured destinations', help: 'Cities highlighted on the marketing site. Slugs must match marketplace destinations.',
    fields: [{ key: 'items', label: 'Destinations', kind: 'list', itemFields: [{ key: 'slug', label: 'Destination slug', kind: 'text', max: 60 }, { key: 'blurb', label: 'Blurb', kind: 'text', max: 160 }] }],
    schema: z.object({ items: z.array(z.object({ slug: z.string().regex(/^[a-z0-9-]+$/), blurb: text(160) })).max(12) }),
  },
  'marketplace.announcement': {
    site: 'marketplace', label: 'Marketplace notice', help: 'Short site-wide notice in the marketplace (for example delivery delays).',
    fields: [{ key: 'enabled', label: 'Show notice', kind: 'bool' }, { key: 'text', label: 'Text', kind: 'text', max: 160 }, { key: 'tone', label: 'Tone (info / warning)', kind: 'text', max: 10 }],
    schema: z.object({ enabled: z.boolean(), text: text(160), tone: z.enum(['info', 'warning']) }),
  },
  'marketplace.home': {
    site: 'marketplace', label: 'Marketplace home sections', help: 'Order of home sections and featured category slugs.',
    fields: [{ key: 'featuredCategories', label: 'Featured category slugs (comma separated)', kind: 'text', max: 300 }, { key: 'showCollections', label: 'Show curated collections', kind: 'bool' }],
    schema: z.object({ featuredCategories: z.string().max(300).regex(/^[a-z0-9-, ]*$/), showCollections: z.boolean() }),
  },
};

/** Empty starting drafts. Public sites keep their built-in copy until a block is first published. */
export const CONTENT_DEFAULTS: Record<string, unknown> = {
  'marketing.hero': { headline: '', subline: '', ctaLabel: 'Open Roomsir' },
  'marketing.banner': { enabled: false, text: '', link: '' },
  'marketing.faq': { items: [] },
  'marketing.contact': { email: 'hello@roomsir.com', partnersEmail: 'partners@roomsir.com', appStore: '', googlePlay: '' },
  'marketing.destinations': { items: [] },
  'marketplace.announcement': { enabled: false, text: '', tone: 'info' },
  'marketplace.home': { featuredCategories: '', showCollections: true },
};
