import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { posts } from "../app/posts.ts";

test("journal links are unique and do not shadow homepage navigation", () => {
  const seen = new Set([
    "overview",
    "about",
    "journal",
    "title",
    "journal-title",
    "reader-title",
  ]);
  for (const { slug } of posts) {
    assert.match(slug, /^[a-z0-9]+(-[a-z0-9]+)*$/);
    assert.ok(!seen.has(slug), `Duplicate fragment #${slug}`);
    seen.add(slug);
  }
});

test("journal dates are real calendar dates, newest first", () => {
  const dates = posts.map(({ date }) => date);
  for (const date of dates) {
    assert.equal(new Date(date).toISOString().slice(0, 10), date);
  }
  assert.deepEqual(dates, [...dates].sort().reverse());
});

test("each post has an illustration, readable content, and a filter category", () => {
  for (const post of posts) {
    assert.ok(
      existsSync(new URL(`../public/${post.artwork}.svg`, import.meta.url)),
    );
    assert.ok(post.title.trim() && post.category.trim());
    assert.ok(
      post.paragraphs.length > 0 &&
        post.paragraphs.every((text) => text.trim()),
    );
  }
});
