"use client";

import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { CheckCircle2, CircleAlert, ImagePlus, Loader2, Upload, X } from "lucide-react";
import { Button, Progress } from "@xenode/ui";
import { useProductCrypto } from "@xenode/crypto-react";
import { PhotosUploadPolicy } from "@xenode/photos";
import {
  UploadEngine,
  createMemoryCheckpointStore,
  type UploadInput,
  WRITE_ONCE_PUT_HEADERS,
  NonRetryableUploadError,
} from "@xenode/upload-engine";
import { getClientPhotosSession } from "@/lib/client-session";
import { createImageDerivatives } from "@/lib/image-derivatives";
import { fileCiphertextBytes } from "@xenode/crypto-core";
import { encryptPhotoFile, encryptPhotoVideo } from "@/lib/photo-encryption";
import { sealPhotoName } from "@/lib/album-name";
import { usePhotosMetadataKey } from "./PhotosKeyAccess";

const MAX_WEB_UPLOAD_BYTES = 250 * 1024 * 1024;
const sizeOf = (body: ArrayBuffer | Blob) => body instanceof Blob ? body.size : body.byteLength;

export interface UploadHandle {
  /** Opens the file picker. */
  choose(): void;
}

export function UploadController({
  ref,
  spaceId,
  onUploaded,
}: {
  ref?: Ref<UploadHandle>;
  spaceId: string;
  onUploaded(): void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const productCrypto = useProductCrypto();
  const metadataKey = usePhotosMetadataKey(spaceId);
  const [status, setStatus] = useState("");
  const [uploading, setUploading] = useState(false);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [failed, setFailed] = useState(false);
  const [dragging, setDragging] = useState(false);
  useImperativeHandle(ref, () => ({ choose: () => inputRef.current?.click() }), []);

  async function upload(files: File[]) {
    if (!spaceId || files.length === 0) return;
    setUploading(true);
    setFailed(false);
    setProgress({ done: 0, total: files.length });
    setStatus(`Preparing ${files.length} ${files.length === 1 ? "item" : "items"}`);

    const policy = new PhotosUploadPolicy({
      async extract(source) {
        if (!source.type.startsWith("image/")) return {};
        const bitmap = await createImageBitmap(source);
        try {
          return { width: bitmap.width, height: bitmap.height };
        } finally {
          bitmap.close();
        }
      },
      async createEncryptedPreview() {
        return undefined;
      },
    });

    let completed = 0;
    const engine = new UploadEngine(
      {
        async upload(input, _checkpoint, signal) {
          if (!(input.source instanceof File)) {
            throw new Error("Invalid photo upload source");
          }
          if (input.size > MAX_WEB_UPLOAD_BYTES) {
            throw new Error(`${input.name} is larger than 250 MB`);
          }
          const preparation = policy.takePreparation(input.id);
          setStatus(`Preparing ${input.name}`);
          const derivatives =
            preparation.mediaType === "image"
              ? await createImageDerivatives(input.source)
              : undefined;
          const session = await getClientPhotosSession();
          const presignResponse = await fetch("/api/photos/uploads/presign", {
            method: "POST",
            credentials: "include",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({
              assetId: input.id,
              // Videos are sealed in chunks (one tag each) so they can stream.
              fileSize:
                preparation.mediaType === "video"
                  ? fileCiphertextBytes(preparation.uploadSource.size)
                  : preparation.uploadSource.size + 16,
              mediaType: input.contentType,
              optimizedSize: derivatives
                ? derivatives.optimized.blob.size + 16
                : undefined,
              thumbnailSize: derivatives
                ? derivatives.thumbnail.blob.size + 16
                : undefined,
            }),
            signal,
          });
          type UploadVariant = {
            objectKey: string;
            uploadUrl: string;
          };
          const presign = (await presignResponse.json().catch(() => ({}))) as {
            error?: string;
            uploadId?: string;
            bucketId?: string;
            optimized?: UploadVariant;
            original?: UploadVariant;
            thumbnail?: UploadVariant;
          };
          if (
            !presignResponse.ok ||
            !presign.original ||
            !presign.uploadId ||
            !presign.bucketId
          ) {
            throw new Error(presign.error ?? "Could not prepare photo upload");
          }
          if (
            preparation.mediaType === "image" &&
            (!presign.optimized || !presign.thumbnail)
          ) {
            throw new Error("Could not prepare image derivatives");
          }

          setStatus(`Encrypting ${input.name}`);
          const encrypted = await productCrypto.withProductKey(
            spaceId,
            async (productSpaceKey) => ({
              original: await (preparation.mediaType === "video" ? encryptPhotoVideo : encryptPhotoFile)(
                preparation.uploadSource,
                productSpaceKey,
                {
                  accountId: session.accountId,
                  spaceId,
                  objectKey: presign.original!.objectKey,
                },
              ),
              optimized:
                derivatives && presign.optimized
                  ? await encryptPhotoFile(
                      derivatives.optimized.blob,
                      productSpaceKey,
                      {
                        accountId: session.accountId,
                        spaceId,
                        objectKey: presign.optimized.objectKey,
                      },
                    )
                  : undefined,
              thumbnail:
                derivatives && presign.thumbnail
                  ? await encryptPhotoFile(
                      derivatives.thumbnail.blob,
                      productSpaceKey,
                      {
                        accountId: session.accountId,
                        spaceId,
                        objectKey: presign.thumbnail.objectKey,
                      },
                    )
                  : undefined,
            }),
          );

          const uploadVariants = [
            { signed: presign.original, encrypted: encrypted.original },
            ...(presign.optimized && encrypted.optimized
              ? [{ signed: presign.optimized, encrypted: encrypted.optimized }]
              : []),
            ...(presign.thumbnail && encrypted.thumbnail
              ? [{ signed: presign.thumbnail, encrypted: encrypted.thumbnail }]
              : []),
          ];
          try {
            setStatus(`Uploading ${input.name}`);
            await Promise.all(
              uploadVariants.map(async ({ signed, encrypted: variant }) => {
                const response = await fetch(signed.uploadUrl, {
                  method: "PUT",
                  headers: { "content-type": "application/octet-stream", ...WRITE_ONCE_PUT_HEADERS },
                  credentials: "omit",
                  body: variant.body,
                  signal,
                });
                if (!response.ok) {
                  if (response.status === 412) {
                    throw new NonRetryableUploadError("This upload could not be resumed safely. Select the file again to restart.");
                  }
                  throw new Error(`Upload failed (${response.status})`);
                }
              }),
            );

            const completeResponse = await fetch(
              "/api/photos/uploads/complete",
              {
                method: "POST",
                credentials: "include",
                headers: { "content-type": "application/json" },
                body: JSON.stringify({
                  uploadId: presign.uploadId,
                  assetId: input.id,
                  bucketId: presign.bucketId,
                  objectKey: presign.original.objectKey,
                  size: sizeOf(encrypted.original.body),
                  originalContentType: input.contentType,
                  mediaType: preparation.mediaType,
                  encryptedDEK: encrypted.original.encryptedDEK,
                  iv: encrypted.original.iv,
                  spaceKeyWrapIv: encrypted.original.spaceKeyWrapIv,
                  ...("chunkIvs" in encrypted.original && {
                    chunkSize: encrypted.original.chunkSize,
                    chunkIvs: encrypted.original.chunkIvs,
                  }),
                  encryptedMetadata: metadataKey
                    ? await sealPhotoName(input.name, input.id, metadataKey, session.accountId, spaceId)
                    : undefined,
                  optimizedKey: presign.optimized?.objectKey,
                  optimizedSize: encrypted.optimized && sizeOf(encrypted.optimized.body),
                  optimizedContentType: derivatives?.optimized.contentType,
                  optimizedEncryptedDEK: encrypted.optimized?.encryptedDEK,
                  optimizedIV: encrypted.optimized?.iv,
                  optimizedSpaceKeyWrapIv:
                    encrypted.optimized?.spaceKeyWrapIv,
                  thumbnailKey: presign.thumbnail?.objectKey,
                  thumbnailSize: encrypted.thumbnail && sizeOf(encrypted.thumbnail.body),
                  thumbnailContentType: derivatives?.thumbnail.contentType,
                  thumbnailEncryptedDEK: encrypted.thumbnail?.encryptedDEK,
                  thumbnailIV: encrypted.thumbnail?.iv,
                  thumbnailSpaceKeyWrapIv:
                    encrypted.thumbnail?.spaceKeyWrapIv,
                  takenAt: new Date(
                    input.source.lastModified || Date.now(),
                  ).toISOString(),
                  width: preparation.metadata.width,
                  height: preparation.metadata.height,
                }),
                signal,
              },
            );
            const completedUpload = (await completeResponse
              .json()
              .catch(() => ({}))) as { error?: string; asset?: unknown };
            if (!completeResponse.ok) {
              throw new Error(
                completedUpload.error ?? "Could not save uploaded photo",
              );
            }
            completed += 1;
            setProgress({ done: completed, total: files.length });
            setStatus(`Uploaded ${completed} of ${files.length}`);
            return completedUpload.asset;
          } catch (error) {
            void fetch("/api/photos/uploads/abort", {
              method: "POST",
              credentials: "include",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ uploadId: presign.uploadId }),
              keepalive: true,
            }).catch(() => {});
            setStatus("Upload failed");
            throw error;
          }
        },
      },
      policy,
      createMemoryCheckpointStore(),
      { concurrency: 3, maxAttempts: 2 },
    );

    const inputs: UploadInput[] = files.map((file) => ({
      id: crypto.randomUUID(),
      name: file.name,
      size: file.size,
      contentType: file.type,
      source: file,
    }));
    const results = await Promise.all(inputs.map((input) => engine.enqueue(input)));
    const failures = results.filter((result) => result.status !== "completed");
    setUploading(false);
    if (inputRef.current) inputRef.current.value = "";
    // Whatever did upload belongs in the timeline, even if others failed.
    if (completed) onUploaded();
    if (failures.length) {
      setFailed(true);
      setStatus(
        failures.length === files.length
          ? failures[0]?.error?.message ?? "Upload failed. Please try again."
          : `${completed} added, ${failures.length} failed`,
      );
      return;
    }
    setStatus(`${completed} ${completed === 1 ? "item" : "items"} added`);
  }

  function add(files: File[]) {
    const accepted = files.filter(
      (file) =>
        (file.type.startsWith("image/") || file.type.startsWith("video/")) && file.size > 0,
    );
    if (!accepted.length) {
      if (files.length) {
        setFailed(true);
        setStatus("Only photos and videos can be added here.");
      }
      return;
    }
    void upload(accepted);
  }

  const drop = useRef(add);
  useEffect(() => {
    drop.current = uploading ? () => undefined : add;
  });
  useEffect(() => {
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;
    const over = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(true);
    };
    const leave = (event: DragEvent) => {
      if (!event.relatedTarget) setDragging(false);
    };
    const dropped = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      setDragging(false);
      drop.current([...(event.dataTransfer?.files ?? [])]);
    };
    window.addEventListener("dragover", over);
    window.addEventListener("dragleave", leave);
    window.addEventListener("drop", dropped);
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("drop", dropped);
    };
  }, []);

  return (
    <>
      <Button
        type="button"
        disabled={uploading || !spaceId}
        onClick={() => inputRef.current?.click()}
      >
        {uploading ? <Loader2 className="animate-spin" /> : <Upload />}
        {uploading ? "Uploading…" : "Add photos"}
      </Button>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose photos and videos"
        onChange={(event) => add([...(event.target.files ?? [])])}
      />
      {dragging ? (
        <div className="pointer-events-none fixed inset-4 z-50 flex items-center justify-center rounded-xl border-2 border-dashed border-primary/50 bg-background/90 backdrop-blur-sm">
          <p className="flex items-center gap-3 text-lg font-medium">
            <ImagePlus className="size-6 text-primary" /> Drop to add
          </p>
        </div>
      ) : null}
      {status ? (
        <div
          role="status"
          className="fixed bottom-20 right-4 z-30 w-[min(20rem,calc(100vw-2rem))] rounded-xl border border-border bg-card p-4 shadow-xl"
        >
          <div className="flex items-start gap-3">
            {uploading ? (
              <Loader2 className="mt-0.5 size-4 shrink-0 animate-spin text-primary" />
            ) : failed ? (
              <CircleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
            ) : (
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" />
            )}
            <p className="min-w-0 flex-1 break-words text-sm">{status}</p>
            {uploading ? null : (
              <button
                type="button"
                aria-label="Dismiss"
                className="text-muted-foreground hover:text-foreground"
                onClick={() => setStatus("")}
              >
                <X className="size-4" />
              </button>
            )}
          </div>
          {uploading && progress.total ? (
            <Progress
              className="mt-3"
              aria-label="Upload progress"
              value={(progress.done / progress.total) * 100}
            />
          ) : null}
        </div>
      ) : null}
    </>
  );
}
