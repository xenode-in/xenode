"use client";

import { ArrowUpRight, ChevronDown, X } from "lucide-react";
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { posts, type Post } from "./posts";

const categories = [...new Set(posts.map((post) => post.category))];
const format = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

function subscribe(callback: () => void) {
  window.addEventListener("hashchange", callback);
  return () => window.removeEventListener("hashchange", callback);
}

export function useReader() {
  const hash = useSyncExternalStore(
    subscribe,
    () => location.hash.slice(1),
    () => "",
  );
  return hash === "about" ? "about" : posts.find((post) => post.slug === hash);
}

function Byline({ post }: { post: Post }) {
  return (
    <p className="byline">
      {post.category}{" "}
      <time dateTime={post.date}>{format.format(new Date(post.date))}</time>
    </p>
  );
}

function Reader({ post }: { post?: Post }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const reader = dialog.current!;
    reader.showModal();
    return () => reader.close();
  }, []);

  function dismiss() {
    const target = post || window.scrollY > 0 ? "#journal" : "#overview";
    window.location.replace(target);
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="reader-title"
      onCancel={dismiss}
      onClick={(event) => {
        if (event.target === dialog.current) dismiss();
      }}
    >
      <article>
        <button className="circle" aria-label="Close" onClick={dismiss}>
          <X />
        </button>
        {post ? <Byline post={post} /> : <span className="brand">Xenode</span>}
        <h2 id="reader-title">{post?.title ?? "About Xenode Labs"}</h2>
        {post ? (
          post.paragraphs.map((text) => <p key={text}>{text}</p>)
        ) : (
          <>
            <p>
              Xenode builds end-to-end encrypted storage for files and photos.
              Labs is our public journal, where the people behind Drive, Photos,
              and Accounts share what we’re working on.
            </p>
            <p>
              Follow along for product announcements, design decisions, and
              engineering experiments as they happen.
            </p>
            <a className="cta" href="#journal">
              Explore journal <ArrowUpRight size={17} />
            </a>
          </>
        )}
      </article>
    </dialog>
  );
}

export function Journal() {
  const selected = useReader();
  const [category, setCategory] = useState("");
  const visible = posts.filter(
    (post) => !category || post.category === category,
  );
  return (
    <section id="journal" aria-labelledby="journal-title">
      <div className="journal-header">
        <h2 id="journal-title">Lab journal</h2>
        <label>
          <select
            aria-label="Filter journal"
            value={category}
            onChange={(event) => setCategory(event.target.value)}
          >
            <option value="">All posts</option>
            {categories.map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
          <ChevronDown size={16} />
        </label>
      </div>
      <div className="posts">
        {visible.map((post) => (
          <a key={post.slug} href={`#${post.slug}`}>
            <div className={`cover ${post.artwork}`} aria-hidden="true" />
            <Byline post={post} />
            <h3>
              {post.title} <ArrowUpRight size={20} />
            </h3>
          </a>
        ))}
      </div>
      {selected === "about" ? (
        <Reader />
      ) : (
        selected && <Reader key={selected.slug} post={selected} />
      )}
    </section>
  );
}
