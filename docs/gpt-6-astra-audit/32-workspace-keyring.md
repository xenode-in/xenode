# Workspace keyring

This contract closes F18 (and the same-version overwrite noted under F06).
Organization and team Spaces have one random AES-256 Space key per *version*.
Each keyholder holds one sealed grant (`xenode-kem/1`, see [44](44-post-quantum-encryption.md)) per version in
`SpaceProductKey`; together those grants are the member's keyring.

## Grants

- **Create-only.** A pending or active grant for a member and version is never
  replaced, so nobody can substitute a different key under an existing
  version (`409 product_key_grant_exists`). A revoked or retired grant may be
  replaced when the same member is admitted again.
- **Complete.** Every new keyholder receives a grant for every version the
  Space has issued (`grants: [{ keyVersion, wrappedKey }]`); the server
  rejects missing, extra or duplicate versions (`409 key_grants_incomplete`).
  This applies to invitations with keys, deferred-invitation key delivery,
  guest promotion and team membership. Acceptance activates the whole pending
  keyring with the membership in one transaction and refuses an incomplete one.
- **Rotation keeps history.** Removing or demoting a keyholder revokes their
  grants and adds version `n + 1` for every remaining keyholder. Older grants
  stay active: content keeps the `spaceKeyVersion` it was written with. Pending
  invitation grants are revoked and the invitation waits for an admin to grant
  the full keyring again.
- **Serialized.** Every grant-changing operation runs in one transaction that
  first bumps `Space.keyringFenceVersion`, then reads membership and versions
  and validates. Concurrent rotations, invitations and additions conflict and
  retry against fresh state.
- `POST /api/orgs/{orgId}/keys` only distributes an issued version a member
  lacks; new versions come only from rotation.

- Removing a member, or demoting one to guest, also drops their team
  memberships and revokes their grants in every Space of the organization. The
  same transaction rotates the key of each team they shared: the request carries
  `teamRotations: [{ teamId, rotationGrants }]` covering exactly that team's
  remaining members, or the whole removal is refused
  (`400 team_key_rotation_required`). `lib/orgs/keyRotation` validates and
  stores every rotation; `lib/orgs/keyRotationClient` builds them in the
  browser.
- `GET /api/orgs/{orgId}/members/{userId}/rotation` (owner/admin, `?teamId=` for
  one team) returns the newest version and the remaining members' public keys,
  so an admin can rotate a team they do not belong to. It returns no grants.

## Records

- A workspace record keeps the key version it was created with
  (`spaceKeyVersion`). Its DEKs (revisions reuse the record's DEK), variants,
  name, tags, thumbnail and metadata all use that version, so every lookup is
  exact. Folders record the version their encrypted name uses.
- Metadata is encrypted with an HKDF purpose key per version
  (`deriveDriveMetadataKey(versionKey, spaceId)`: SHA-256 of the Space-bound
  salt, info `xenode/drive/metadata/v1`), never with the raw Space key.
- New records and folders must use the newest version. Upload completion and
  folder creation check it inside their transaction (`409
  stale_space_key_version`); those transactions write the Space document, as
  rotation does, so the check cannot race a rotation. Clients reload the
  keyring on that refusal; a retry then uses the new version.
- Browsers load the keyring once per vault key and Space and share it across
  rows, previews, loaders and organization lists. A record newer than the
  cached keyring triggers one reload.

## Known limits

- Records created before a rotation stay under their original version, edits
  included; there is no job that re-wraps old records to the newest version.
