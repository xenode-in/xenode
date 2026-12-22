"use client";

import { Album, FolderPlus, Images, Loader2 } from "lucide-react";
import { Button, EmptyState } from "@xenode/ui";
import { usePhotoThumbnail } from "./PhotoTile";

export type AlbumSummary = {
  albumId: string;
  encryptedName: string;
  photoAssetCount: number;
  coverPhotoAssetId?: string;
};

export function AlbumsList({
  albums,
  names,
  query,
  onOpen,
  onBrowse,
  hasMore,
  loadingMore,
  onLoadMore,
}: {
  albums: AlbumSummary[];
  /** Decrypted titles by albumId; locked or foreign envelopes are absent. */
  names: Record<string, string>;
  query: string;
  onOpen(album: AlbumSummary): void;
  /** Go to the timeline, where albums are made. */
  onBrowse(): void;
  hasMore: boolean;
  loadingMore: boolean;
  onLoadMore(): void;
}) {
  const filtered = query.trim()
    ? albums.filter((album) =>
        (names[album.albumId] ?? "").toLowerCase().includes(query.trim().toLowerCase()),
      )
    : albums;

  const more = hasMore ? (
    <div className="flex justify-center pb-8 pt-6">
      <Button
        variant="outline"
        disabled={loadingMore}
        onClick={onLoadMore}
      >
        {loadingMore ? <Loader2 className="size-4 animate-spin" /> : null}
        Show more albums
      </Button>
    </div>
  ) : null;

  if (!albums.length && loadingMore) {
    return (
      <div className="grid min-h-[45vh] place-items-center">
        <Loader2 className="size-7 animate-spin text-primary" />
      </div>
    );
  }
  if (!albums.length && !hasMore) {
    return (
      <EmptyState
        icon={FolderPlus}
        title="No albums yet"
        description="Select some photos, then choose “Add to album”. They stay in your library too."
        action={<Button onClick={onBrowse}>Choose photos</Button>}
        className="min-h-[52vh]"
      />
    );
  }
  if (!filtered.length) {
    return (
      <EmptyState
        icon={Album}
        title="Nothing found"
        description={hasMore ? "Nothing in the albums loaded so far." : "Try another name."}
        action={more}
      />
    );
  }

  return (
    <>
      <section className="grid grid-cols-2 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
        {filtered.map((album, index) => (
          <button
            key={album.albumId}
            type="button"
            onClick={() => onOpen(album)}
            className="group overflow-hidden rounded-xl border border-border bg-card text-left transition-colors hover:border-primary/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <div
              className="relative aspect-[4/3] overflow-hidden"
              style={{
                background: `linear-gradient(145deg, hsl(${210 + (index * 29) % 90} 58% 34%), hsl(${245 + (index * 17) % 70} 50% 15%))`,
              }}
            >
              <AlbumCover assetId={album.coverPhotoAssetId} />
            </div>
            <div className="p-3">
              <p className="truncate text-sm font-medium">
                {names[album.albumId] ?? "Locked album"}
              </p>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {album.photoAssetCount} {album.photoAssetCount === 1 ? "item" : "items"}
              </p>
            </div>
          </button>
        ))}
      </section>
      {more}
    </>
  );
}

/** Decrypted cover photo, or the encrypted placeholder until it opens. */
function AlbumCover({ assetId }: { assetId?: string }) {
  const coverUrl = usePhotoThumbnail(assetId, true);
  return coverUrl ? (
    // Blob URLs contain plaintext only in memory and are revoked on unmount.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={coverUrl}
      alt=""
      className="absolute inset-0 size-full object-cover transition duration-500 group-hover:scale-105"
    />
  ) : (
    <>
      <div className="absolute inset-0 bg-[radial-gradient(circle_at_25%_15%,rgba(255,255,255,.25),transparent_35%)]" />
      <div className="absolute inset-0 grid place-items-center text-white/60 transition duration-500 group-hover:scale-110 group-hover:text-white/80">
        <Images className="size-12" strokeWidth={1.3} />
      </div>
    </>
  );
}
