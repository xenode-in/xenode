"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { Button, PageHeader, toast, type AppShellUser } from "@xenode/ui";
import { AlbumEditor } from "./AlbumEditor";
import { AlbumView } from "./AlbumView";
import { AlbumsList, type AlbumSummary } from "./AlbumsList";
import { Lightbox } from "./Lightbox";
import { PhotosShell, type PhotosView } from "./PhotosShell";
import { SelectionBar } from "./SelectionBar";
import { SelectionController, usePhotoSelection } from "./SelectionController";
import { Timeline, type TimelineAsset } from "./Timeline";
import { TrashView } from "./TrashView";
import { UploadController, type UploadHandle } from "./UploadController";
import { changePhotoAssets } from "./usePhotoPages";
import { getClientPhotosSession } from "@/lib/client-session";
import { openAlbumName } from "@/lib/album-name";
import { usePhotosMetadataKey } from "./PhotosKeyAccess";

export function PhotosApp({ user }: { user: AppShellUser }) {
  return (
    <SelectionController>
      <PhotosAppInner user={user} />
    </SelectionController>
  );
}

function PhotosAppInner({ user }: { user: AppShellUser }) {
  const upload = useRef<UploadHandle>(null);
  const selection = usePhotoSelection();
  const [spaceId, setSpaceId] = useState("");
  const [accountId, setAccountId] = useState("");
  const metadataKey = usePhotosMetadataKey(spaceId);
  const [albumNames, setAlbumNames] = useState<Record<string, string>>({});
  const [view, setView] = useState<PhotosView>("timeline");
  const [search, setSearch] = useState("");
  const [lightbox, setLightbox] = useState<TimelineAsset | null>(null);
  const [previewAssets, setPreviewAssets] = useState<TimelineAsset[]>([]);
  const [albums, setAlbums] = useState<AlbumSummary[]>([]);
  const [albumsCursor, setAlbumsCursor] = useState<string | null>(null);
  const [albumsLoading, setAlbumsLoading] = useState(false);
  const [album, setAlbum] = useState<AlbumSummary | null>(null);
  const [timelineVersion, setTimelineVersion] = useState(0);
  const [trashing, setTrashing] = useState(false);

  const loadAlbums = useCallback(
    async (space: string, cursor: string | null = null) => {
      setAlbumsLoading(true);
      try {
        const url = new URL("/api/photos/albums", window.location.origin);
        url.searchParams.set("spaceId", space);
        if (cursor) url.searchParams.set("cursor", cursor);
        const response = await fetch(url, { cache: "no-store" });
        if (!response.ok) return;
        const payload = (await response.json()) as {
          albums: AlbumSummary[];
          nextCursor: string | null;
        };
        setAlbums((current) =>
          cursor ? [...current, ...payload.albums] : payload.albums,
        );
        setAlbumsCursor(payload.nextCursor);
      } finally {
        setAlbumsLoading(false);
      }
    },
    [],
  );

  useEffect(() => {
    void getClientPhotosSession()
      .then((session) => {
        if (!session.spaceId) return;
        setSpaceId(session.spaceId);
        setAccountId(session.accountId);
        void loadAlbums(session.spaceId);
      })
      .catch(() => {
        // PhotosKeyAccess owns the sign-in status and recovery action.
      });
  }, [loadAlbums]);

  // Album titles exist only as envelopes; decrypt them for display and search.
  useEffect(() => {
    if (!metadataKey || !albums.length) return;
    let active = true;
    void Promise.all(
      albums.map(async (entry) =>
        [entry.albumId, await openAlbumName(entry.encryptedName, metadataKey, spaceId)] as const,
      ),
    ).then((pairs) => {
      if (!active) return;
      setAlbumNames(
        Object.fromEntries(pairs.filter((pair): pair is readonly [string, string] => pair[1] !== null)),
      );
    });
    return () => {
      active = false;
    };
  }, [albums, metadataKey, spaceId]);

  const selectedIds = [...selection.selected];

  async function moveToTrash() {
    setTrashing(true);
    try {
      const { done, error } = await changePhotoAssets("trash", spaceId, selectedIds);
      for (const id of done) selection.toggle(id);
      if (done.length) {
        setTimelineVersion((version) => version + 1);
        toast.success(
          `Moved ${done.length} ${done.length === 1 ? "item" : "items"} to trash`,
        );
      }
      if (error) toast.error(error);
    } finally {
      setTrashing(false);
    }
  }

  const openPreview = (asset: TimelineAsset, assets: TimelineAsset[]) => {
    setPreviewAssets(assets);
    setLightbox(asset);
  };

  function changeView(next: PhotosView) {
    setView(next);
    setAlbum(null);
    setSearch("");
    selection.clear();
  }

  return (
    <PhotosShell
      user={user}
      view={view}
      search={search}
      onSearch={setSearch}
      onView={changeView}
    >
      {album ? null : (
        <div className="mb-6">
          <PageHeader
            {...HEADERS[view]}
            actions={
              view === "timeline" ? (
                <UploadController
                  ref={upload}
                  spaceId={spaceId}
                  onUploaded={() => setTimelineVersion((version) => version + 1)}
                />
              ) : null
            }
          />
        </div>
      )}
      {view === "timeline" ? (
        <SelectionBar count={selectedIds.length} onClear={() => selection.clear()}>
          <AlbumEditor
            spaceId={spaceId}
            accountId={accountId}
            selectedIds={selectedIds}
            onCreated={() => {
              selection.clear();
              void loadAlbums(spaceId);
            }}
          />
          <Button
            type="button"
            variant="ghost"
            disabled={trashing}
            onClick={() => void moveToTrash()}
          >
            {trashing ? <Loader2 className="animate-spin" /> : <Trash2 />}
            <span className="max-sm:sr-only">Move to trash</span>
          </Button>
        </SelectionBar>
      ) : null}
      {!spaceId ? <LibraryLoading /> : null}
      {spaceId && view === "timeline" ? (
        <Timeline
          key={`${spaceId}:${timelineVersion}`}
          spaceId={spaceId}
          query={search}
          onOpen={openPreview}
          onAdd={() => upload.current?.choose()}
        />
      ) : null}
      {spaceId && view === "albums" && !album ? (
        <AlbumsList
          albums={albums}
          names={albumNames}
          query={search}
          onOpen={(next) => {
            selection.clear();
            setAlbum(next);
          }}
          onBrowse={() => changeView("timeline")}
          hasMore={Boolean(albumsCursor)}
          loadingMore={albumsLoading}
          onLoadMore={() => void loadAlbums(spaceId, albumsCursor)}
        />
      ) : null}
      {album ? (
        <AlbumView
          album={album}
          name={albumNames[album.albumId]}
          spaceId={spaceId}
          onBack={() => setAlbum(null)}
          onOpen={openPreview}
        />
      ) : null}
      {spaceId && view === "trash" ? <TrashView spaceId={spaceId} /> : null}
      <Lightbox
        asset={lightbox}
        assets={previewAssets}
        onChange={setLightbox}
        onClose={() => setLightbox(null)}
      />
    </PhotosShell>
  );
}

const HEADERS: Record<PhotosView, { title: string; description: string }> = {
  timeline: { title: "Photos", description: "Only you can see what’s here." },
  albums: { title: "Albums", description: "Group photos you want to keep together." },
  trash: {
    title: "Trash",
    description: "Deleted for good after 30 days. Until then, items still use your storage.",
  },
};

function LibraryLoading() {
  return (
    <div className="grid min-h-[52vh] place-items-center">
      <div className="text-center">
        <div className="mx-auto mb-4 size-10 animate-spin rounded-full border-2 border-primary/20 border-t-primary" />
        <p className="text-sm font-medium">Opening your photos…</p>
      </div>
    </div>
  );
}
