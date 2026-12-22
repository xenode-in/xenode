"use client";

import { useMemo } from "react";
import {
  ArrowLeft,
  Image as ImageIcon,
  Loader2,
  RefreshCw,
} from "lucide-react";
import { Button, EmptyState } from "@xenode/ui";
import type { AlbumSummary } from "./AlbumsList";
import { PhotoGrid } from "./PhotoGrid";
import type { TimelineAsset } from "./Timeline";
import { usePhotoPages } from "./usePhotoPages";

export function AlbumView({
  album,
  name,
  spaceId,
  onBack,
  onOpen,
}: {
  album: AlbumSummary;
  name?: string;
  spaceId: string;
  onBack(): void;
  onOpen(asset: TimelineAsset, assets: TimelineAsset[]): void;
}) {
  const { items, cursor, loaded, loading, error, load, loadMore } =
    usePhotoPages(
      `/api/photos/albums/${encodeURIComponent(album.albumId)}?spaceId=${encodeURIComponent(spaceId)}`,
    );
  const groups = useMemo(
    () => [{ label: "", shortLabel: "", assets: items }],
    [items],
  );

  return (
    <section>
      <div className="mb-6 flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onBack}
          aria-label="Back to albums"
        >
          <ArrowLeft />
        </Button>
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold">{name ?? "Locked album"}</h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {album.photoAssetCount}{" "}
            {album.photoAssetCount === 1 ? "item" : "items"}
          </p>
        </div>
      </div>

      {!loaded ? (
        <div className="grid min-h-[45vh] place-items-center">
          <Loader2 className="size-7 animate-spin text-primary" />
        </div>
      ) : error && !items.length ? (
        <div className="grid min-h-[45vh] place-items-center text-center">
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
      ) : !items.length && !cursor ? (
        <EmptyState
          icon={ImageIcon}
          title="This album is empty"
          description="Its photos may be in the trash."
        />
      ) : (
        <>
          <PhotoGrid
            groups={groups}
            density="comfortable"
            onOpen={(asset) => onOpen(asset, items)}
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
                Load more
              </Button>
            </div>
          ) : null}
        </>
      )}
    </section>
  );
}
