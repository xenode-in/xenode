/**
 * lib/office-editor/sharePersistence.ts
 *
 * Binary E2EE persistence for spreadsheets opened through a DirectShare in
 * the Office editor. Mirrors the legacy `DirectShareSpreadsheetPersistenceAdapter` key
 * chain (wrappedShareKey -> share key -> DEK) and the share-authorized
 * update-content route, but returns/accepts raw workbook bytes.
 */

import type { KemPrivateKey } from "@xenode/crypto-core";
import { buildDek, buildShareKey } from "@/lib/crypto/directShare";
import {
  decryptFileContent,
  decryptWithShareKey,
  encryptFileRevision,
} from "@/lib/crypto/fileEncryption";
import { canEdit, normalizeShareRole } from "@/lib/orgs/shareRoles";
import { RevisionUploadError, uploadRevisionCiphertext } from "@xenode/upload-engine";
import {
  isSupportedSpreadsheet,
  spreadsheetExtension,
} from "@/lib/spreadsheets/types";
import { assertWorkbookSize } from "./limits";
import {
  BinaryConflictError,
  type BinaryPersistenceAdapter,
  type LoadedBinaryWorkbook,
  type SaveBinaryInput,
  type SaveBinaryResult,
} from "./types";

interface ShareMetadata {
  _id: string;
  objectId: {
    _id: string;
    key: string;
    contentType: string;
    isEncrypted: boolean;
    mediaCategory?: string;
    iv?: string | null;
    revision?: number;
  } | null;
  shareEncryptedDEK?: string;
  shareKeyIv?: string;
  shareEncryptedName?: string;
  shareEncryptedContentType?: string;
  recipient?: { wrappedShareKey?: string; accessType?: string };
  role?: string;
}

export interface DirectShareBinaryPersistenceOptions {
  shareId: string;
  privateKey: KemPrivateKey;
  fetch?: typeof fetch;
  storageFetch?: typeof fetch;
}

export class DirectShareBinaryPersistenceAdapter
  implements BinaryPersistenceAdapter
{
  private readonly fetchImpl: typeof fetch;
  constructor(private options: DirectShareBinaryPersistenceOptions) {
    this.fetchImpl = options.fetch ?? fetch;
  }

  async loadBinary(
    _objectId: string,
    signal?: AbortSignal,
  ): Promise<LoadedBinaryWorkbook> {
    const { shareId, privateKey } = this.options;
    const response = await this.fetchImpl(`/api/direct-shares/${shareId}`, { signal });
    if (!response.ok) {
      throw new Error(
        response.status === 403 ? "spreadsheet_access_denied" : "spreadsheet_not_found",
      );
    }
    const meta = (await response.json()) as ShareMetadata;
    const object = meta.objectId;
    if (!object) throw new Error("spreadsheet_not_found");
    const objectId = String(object._id);
    if (!object.isEncrypted || !object.iv) throw new Error("encrypted_spreadsheet_required");
    const wrappedShareKey = meta.recipient?.wrappedShareKey;
    if (!wrappedShareKey || !meta.shareEncryptedDEK || !meta.shareKeyIv) {
      throw new Error("spreadsheet_key_missing");
    }

    const shareKey = await buildShareKey(wrappedShareKey, privateKey, objectId);
    const fallbackName = object.key.split("/").pop() ?? "Shared spreadsheet.xlsx";
    const name = meta.shareEncryptedName
      ? await decryptWithShareKey(meta.shareEncryptedName, shareKey, { fileId: objectId, purpose: "name" }).catch(() => fallbackName)
      : fallbackName;
    const contentType = meta.shareEncryptedContentType
      ? await decryptWithShareKey(meta.shareEncryptedContentType, shareKey, { fileId: objectId, purpose: "content-type" }).catch(
          () => object.contentType,
        )
      : object.contentType;
    if (!isSupportedSpreadsheet(name, contentType)) {
      throw new Error("unsupported_spreadsheet_type");
    }

    const role = normalizeShareRole(meta.role ?? meta.recipient?.accessType);
    const dek = await buildDek(shareKey, meta.shareEncryptedDEK, meta.shareKeyIv, objectId);

    const streamResponse = await this.fetchImpl(
      `/api/direct-shares/${shareId}/stream`,
      { method: "POST", signal },
    );
    if (!streamResponse.ok) throw new Error("spreadsheet_download_failed");
    const stream = await streamResponse.json();
    if (stream.chunkUrls?.length) throw new Error("chunked_object_unsupported");
    if (!stream.streamUrl) throw new Error("spreadsheet_download_failed");
    const ciphertextResponse = await (this.options.storageFetch ?? fetch)(stream.streamUrl, { signal });
    if (!ciphertextResponse.ok) throw new Error("spreadsheet_download_failed");
    const ciphertext = await ciphertextResponse.arrayBuffer();
    const plaintextBlob = await decryptFileContent(ciphertext, dek, { iv: object.iv }, objectId, contentType);
    const bytes = new Uint8Array(await plaintextBlob.arrayBuffer());
    assertWorkbookSize(bytes.byteLength);

    return {
      objectId,
      name,
      contentType,
      extension: spreadsheetExtension(name) || "xlsx",
      revision: object.revision ?? 0,
      readOnly: !canEdit(role),
      // Distinct workspaceId keeps IndexedDB drafts/recents isolated per share.
      workspace: { type: "personal", workspaceId: `ws_share_${shareId}` },
      bytes,
      dek,
      share: { shareId, role },
    };
  }

  async saveBinary(input: SaveBinaryInput): Promise<SaveBinaryResult> {
    if (input.loaded.readOnly) throw new Error("spreadsheet_read_only");
    const { ciphertext, iv } = await encryptFileRevision(
      input.bytes.slice().buffer,
      input.loaded.dek,
      input.loaded.objectId,
    );
    let result;
    try {
      result = await uploadRevisionCiphertext({
        endpoint: `/api/direct-shares/${this.options.shareId}/update-content`, baseRevision: input.loaded.revision,
        iv, ciphertext, apiFetch: this.fetchImpl,
        storageFetch: this.options.storageFetch ?? fetch, signal: input.signal,
      });
    } catch (error) {
      if (error instanceof RevisionUploadError && error.code === "revision_conflict") {
        throw new BinaryConflictError(error.revision ?? input.loaded.revision);
      }
      throw error;
    }
    return {
      revision: result.revision,
      savedAt: new Date().toISOString(),
    };
  }
}
