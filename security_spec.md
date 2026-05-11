# Firestore Security Specification

## Data Invariants
1. All documents must belong to a valid user (`userId`).
2. Users can only read and write their own data.
3. String fields must have reasonable size limits to prevent "Denial of Wallet" attacks.
4. Document IDs must match the pattern `^[a-zA-Z0-9_\\-]+$`.
5. Subjects must have a valid `id`, `name`, `color`, and `topics` list.
6. Sessions must have a valid `id`, `subjectId`, `day`, `startTime`, and `endTime`.
7. Notifications must have a valid `id`, `title`, `message`, `time`, `read`, and `type`.

## The "Dirty Dozen" Payloads

1. **Identity Spoofing**: Attempt to create a subject for `victimUserId` while authenticated as `attackerUserId`.
2. **Shadow Update**: Attempt to add an `isAdmin: true` field to a subject document.
3. **ID Poisoning**: Attempt to create a document with a 1MB string as the ID.
4. **PII Leak**: Attempt to list all subjects in the system without filtering by `userId`.
5. **State Shortcut**: (Not highly applicable here, but could be for notifications) Attempt to mark a non-existent notification as read.
6. **Resource Exhaustion**: Send a subject `name` that is 1MB in size.
7. **Type Mismatch**: Send `topics` as a string instead of a list.
8. **Malicious Regex**: Send a document ID with suspicious characters like `../` or `%00`.
9. **Orphaned Record**: Create a session with a `subjectId` that doesn't exist (if the rule requires existence).
10. **Immutable Field Change**: Attempt to change the `id` of a subject during an update.
11. **Email Spoofing**: Access data with an unverified email (if `email_verified` is required).
12. **Blanket Read**: Attempt to read all notifications for a user without authentication.

## Security Rule Goals
- Default deny for all paths.
- `isValidId(id)` validation for all document IDs.
- `isValid[Entity]` validation for all writes (create and update).
- `isOwner(userId)` check for all operations.
- Explicit `affectedKeys().hasOnly()` gates for specific update actions.
- Requirement for `email_verified == true` for write operations.
