"use client";

import { useMemo, useState } from "react";
import {
  Grid3X3,
  ImageOff,
  Images,
  LayoutGrid,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Button, EmptyState, cn } from "@xenode/ui";
import { PhotoGrid } from "./PhotoGrid";
import { usePhotoPages } from "./usePhotoPages";

export type TimelineAsset = {
  id: string;
  spaceId: string;
  mediaType: "image" | "video";
  takenAt: string;
  width?: number;
  height?: number;
  storageObjectId?: string;
  previewUrl?: string;
  status?: "active" | "trashed";
  /** The original file name, sealed (see lib/album-name). */
  encryptedMetadata?: string;
};

export type TimelineGroup = {
  label: string;
  shortLabel: string;
  assets: TimelineAsset[];
};

export function Timeline({
  spaceId,
  query,
  onOpen,
  onAdd,
}: {
  spaceId: string;
  query: string;
  onOpen(asset: TimelineAsset, assets: TimelineAsset[]): void;
  onAdd(): void;
}) {
  const [density, setDensity] = useState<"comfortable" | "compact">(
    "comfortable",
  );
  const { items, cursor, loaded, loading, error, load, loadMore } =
    usePhotoPages(`/api/photos/timeline?spaceId=${encodeURIComponent(spaceId)}`);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLocaleLowerCase();
    if (!normalized) return items;
    return items.filter((asset) => {
      const date = new Date(asset.takenAt);
      const dateLabel = date.toLocaleDateString(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
      });
      return (
        asset.mediaType.includes(normalized) ||
        dateLabel.toLocaleLowerCase().includes(normalized)
      );
    });
  }, [items, query]);

  const groups = useMemo<TimelineGroup[]>(() => {
    const result: TimelineGroup[] = [];
    for (const asset of filtered) {
      const date = new Date(asset.takenAt);
      const label = date.toLocaleDateString(undefined, {
        month: "long",
        day: "numeric",
        year: "numeric",
      });
      const existing = result.at(-1);
      if (existing?.label === label) {
        existing.assets.push(asset);
      } else {
        result.push({
          label,
          shortLabel: date.toLocaleDateString(undefined, {
            month: "short",
            year: "numeric",
          }),
          assets: [asset],
        });
      }
    }
    return result;
  }, [filtered]);

  if (!loaded && loading) {
    return (
      <div className="grid min-h-[52vh] place-items-center">
        <Loader2 className="size-7 animate-spin text-primary" />
      </div>
    );
  }

  if (error && items.length === 0) {
    return (
      <div className="grid min-h-[52vh] place-items-center text-center">
        <div>
          <p className="font-medium">{error}</p>
          <Button
            variant="outline"
            className="mt-4"
            onClick={() => void load(null)}
          >
            <RefreshCw className="size-4" />
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (loaded && items.length === 0) {
    return (
      <EmptyState
        icon={Images}
        title="Add your first photos"
        description="Drop photos and videos anywhere on this page, or choose them from your device. They’re encrypted before they’re uploaded."
        action={<Button onClick={onAdd}>Add photos</Button>}
        className="min-h-[52vh]"
      />
    );
  }

  if (filtered.length === 0) {
    return (
      <EmptyState
        icon={ImageOff}
        title="Nothing found"
        description={
          cursor
            ? "Nothing in the photos loaded so far. Older ones may match."
            : "Try a month, a year, “photo” or “video”."
        }
        action={
          cursor ? (
            <Button variant="outline" disabled={loading} onClick={() => void load(cursor)}>
              {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
              Search older photos
            </Button>
          ) : null
        }
      />
    );
  }

  return (
    <div>
      <div className="mb-5 flex items-center justify-between border-b border-border/50 pb-4">
        <p className="text-sm text-muted-foreground">
          {filtered.length} {filtered.length === 1 ? "item" : "items"}
          {query.trim() && cursor
            ? " among loaded photos · older photos load as you scroll"
            : ""}
        </p>
        <div className="flex rounded-xl border border-border/60 bg-muted/50 p-1">
          <button
            type="button"
            onClick={() => setDensity("comfortable")}
            className={cn(
              "grid size-8 place-items-center rounded-lg transition",
              density === "comfortable"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground",
            )}
            aria-label="Large tiles"
            aria-pressed={density === "comfortable"}
          >
            <LayoutGrid className="size-4" />
          </button>
          <button
            type="button"
            onClick={() => setDensity("compact")}
            className={cn(
              "grid size-8 place-items-center rounded-lg transition",
              density === "compact"
                ? "bg-card text-foreground shadow-sm"
                : "text-muted-foreground",
            )}
            aria-label="Small tiles"
            aria-pressed={density === "compact"}
          >
            <Grid3X3 className="size-4" />
          </button>
        </div>
      </div>

      <PhotoGrid
        groups={groups}
        density={density}
        onOpen={(asset) => onOpen(asset, filtered)}
        onEndReached={loadMore}
      />
      {loading ? (
        <div className="flex justify-center pb-8 pt-2">
          <Loader2 className="size-5 animate-spin text-primary" />
        </div>
      ) : error && cursor ? (
        <div className="flex justify-center pb-8 pt-2">
          <Button
            variant="outline"
            onClick={() => void load(cursor)}
          >
            <RefreshCw className="size-4" />
            Load older photos
          </Button>
        </div>
      ) : null}
    </div>
  );
}
