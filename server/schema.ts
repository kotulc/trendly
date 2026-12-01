/** Database tables: Better Auth accounts, the feed index, and per-user reading signals. */
import { sql } from 'drizzle-orm'
import {
  boolean, customType, index, integer, jsonb, pgTable, primaryKey, text, timestamp,
} from 'drizzle-orm/pg-core'
import type { FeedEntry } from '../src/feed/Feed'


const tsvector = customType<{ data: string }>({ dataType: () => 'tsvector' })
const created = () => timestamp('created_at').notNull().defaultNow()
const updated = () => timestamp('updated_at').notNull().defaultNow()

// Better Auth core tables (field names follow its default schema).
export const user = pgTable('user', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  emailVerified: boolean('email_verified').notNull().default(false),
  image: text('image'),
  createdAt: created(),
  updatedAt: updated(),
})

export const session = pgTable('session', {
  id: text('id').primaryKey(),
  expiresAt: timestamp('expires_at').notNull(),
  token: text('token').notNull().unique(),
  createdAt: created(),
  updatedAt: updated(),
  ipAddress: text('ip_address'),
  userAgent: text('user_agent'),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
}, table => [index('session_user').on(table.userId)])

export const account = pgTable('account', {
  id: text('id').primaryKey(),
  accountId: text('account_id').notNull(),
  providerId: text('provider_id').notNull(),
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  accessToken: text('access_token'),
  refreshToken: text('refresh_token'),
  idToken: text('id_token'),
  accessTokenExpiresAt: timestamp('access_token_expires_at'),
  refreshTokenExpiresAt: timestamp('refresh_token_expires_at'),
  scope: text('scope'),
  password: text('password'),
  createdAt: created(),
  updatedAt: updated(),
}, table => [index('account_user').on(table.userId)])

export const verification = pgTable('verification', {
  id: text('id').primaryKey(),
  identifier: text('identifier').notNull(),
  value: text('value').notNull(),
  expiresAt: timestamp('expires_at').notNull(),
  createdAt: created(),
  updatedAt: updated(),
}, table => [index('verification_identifier').on(table.identifier)])

// One source per feed URL; repository sources record the site that published them.
export const sources = pgTable('sources', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  url: text('url').notNull().unique(),
  title: text('title').notNull().default(''),
  siteUrl: text('site_url'),
  repoUrl: text('repo_url'),
  format: text('format'),
  blogroll: text('blogroll'),
  linkedBy: text('linked_by').references(() => user.id, { onDelete: 'set null' }),
  publishedAt: timestamp('published_at'),
  fetchedAt: timestamp('fetched_at'),
  etag: text('etag'),
  lastModified: text('last_modified'),
  error: text('error'),
  createdAt: created(),
}, table => [index('sources_linked_by').on(table.linkedBy), index('sources_fetched').on(table.fetchedAt)])

export const subscriptions = pgTable('subscriptions', {
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  sourceId: integer('source_id').notNull().references(() => sources.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  createdAt: created(),
}, table => [primaryKey({ columns: [table.userId, table.sourceId] }), index('subscriptions_source').on(table.sourceId)])

// Feeds a source recommends through its published blogroll.
export const recommendations = pgTable('recommendations', {
  sourceId: integer('source_id').notNull().references(() => sources.id, { onDelete: 'cascade' }),
  targetId: integer('target_id').notNull().references(() => sources.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
}, table => [primaryKey({ columns: [table.sourceId, table.targetId] }), index('recommendations_target').on(table.targetId)])

// Feed entries in Trendly's FeedEntry shape; `url` is the normalized permalink used for link matching.
export const items = pgTable('items', {
  id: integer('id').primaryKey().generatedAlwaysAsIdentity(),
  sourceId: integer('source_id').notNull().references(() => sources.id, { onDelete: 'cascade' }),
  entryId: text('entry_id').notNull().unique(),
  url: text('url'),
  title: text('title').notNull(),
  summary: text('summary').notNull().default(''),
  body: text('body').notNull().default(''),
  date: text('date'),
  media: text('media').notNull(),
  tags: text('tags').array().notNull().default(sql`'{}'::text[]`),
  entry: jsonb('entry').$type<FeedEntry>().notNull(),
  inFeed: boolean('in_feed').notNull().default(true),
  updatedAt: updated(),
  search: tsvector('search').generatedAlwaysAs(sql`
    setweight(to_tsvector('english', coalesce("title", '')), 'A') ||
    setweight(to_tsvector('english', coalesce("summary", '')), 'B') ||
    setweight(to_tsvector('english', coalesce("body", '')), 'C')`),
}, table => [
  index('items_search').using('gin', table.search), index('items_source').on(table.sourceId),
  index('items_url').on(table.url),
])

// Outbound links from an item: `repost` for cited sources, `reply` for links in the body.
export const itemLinks = pgTable('item_links', {
  itemId: integer('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  url: text('url').notNull(),
  kind: text('kind').$type<'reply' | 'repost'>().notNull(),
}, table => [primaryKey({ columns: [table.itemId, table.url] }), index('item_links_url').on(table.url)])

// Private per-user actions; bookmarks and likes keep an item after it leaves its feed.
export const actions = pgTable('actions', {
  userId: text('user_id').notNull().references(() => user.id, { onDelete: 'cascade' }),
  itemId: integer('item_id').notNull().references(() => items.id, { onDelete: 'cascade' }),
  kind: text('kind').$type<'read' | 'bookmark' | 'like'>().notNull(),
  createdAt: created(),
}, table => [primaryKey({ columns: [table.userId, table.itemId, table.kind] }), index('actions_item').on(table.itemId)])

export const schema = {
  user, session, account, verification, sources, subscriptions, recommendations, items, itemLinks, actions,
}
