"use client";

import { useMemo, useState } from "react";
import { Loader2, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  toast,
} from "@xenode/ui";
import { PhotoGrid } from "./PhotoGrid";
import { SelectionBar } from "./SelectionBar";
import { usePhotoSelection } from "./SelectionController";
import { changePhotoAssets, usePhotoPages } from "./usePhotoPages";

/** Trashed photos keep their quota until restored or permanently deleted. */
export function TrashView({ spaceId }: { spaceId: string }) {
  const selection = usePhotoSelection();
  const { items, setItems, cursor, loaded, loading, error, load, loadMore } =
    usePhotoPages(`/api/photos/trash?spaceId=${encodeURIComponent(spaceId)}`);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const groups = useMemo(
    () => [{ label: "", shortLabel: "", assets: items }],
    [items],
  );
  const selected = items
    .filter((item) => selection.selected.has(item.id))
    .map((item) => item.id);

  async function apply(action: "restore" | "purge") {
    setBusy(true);
    try {
      const { done, error: failure } = await changePhotoAssets(
        action,
        spaceId,
        selected,
      );
      const removed = new Set(done);
      setItems((current) => current.filter((item) => !removed.has(item.id)));
      for (const id of done) selection.toggle(id);
      if (done.length) {
        toast.success(
          action === "restore"
            ? `Restored ${done.length} ${done.length === 1 ? "item" : "items"}`
            : `Deleting ${done.length} ${done.length === 1 ? "item" : "items"} permanently`,
        );
      }
      if (failure) toast.error(failure);
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  }

  return (
    <div>
      <SelectionBar count={selected.length} onClear={() => selection.clear()}>
        <Button variant="ghost" disabled={busy} onClick={() => void apply("restore")}>
          <RotateCcw /> Restore
        </Button>
        <Button
          variant="ghost"
          className="text-destructive hover:bg-destructive/10 hover:text-destructive"
          disabled={busy}
          onClick={() => setConfirming(true)}
        >
          <Trash2 /> Delete forever
        </Button>
      </SelectionBar>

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
      ) : !items.length ? (
        <EmptyState
          icon={Trash2}
          title="Trash is empty"
          description="Photos you delete stay here for 30 days, so you can bring them back."
          className="min-h-[52vh]"
        />
      ) : (
        <>
          <PhotoGrid
            groups={groups}
            density="compact"
            onOpen={(asset) => selection.toggle(asset.id)}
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

      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Delete {selected.length === 1 ? "1 item" : `${selected.length} items`} permanently?
            </DialogTitle>
            <DialogDescription>
              This can’t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              disabled={busy}
              onClick={() => void apply("purge")}
            >
              {busy ? <Loader2 className="size-4 animate-spin" /> : null}
              Delete forever
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
