# Life Focus OS — Firestore Security Specification (`security_spec.md`)

## 1. Data Invariants

1. **Authentication & Strict UID Isolation Invariant**:
   - Every operation on `/users/{uid}` and its subcollections (`/profile/{profileId}`, `/preferences/{prefId}`, `/sheets/{sheetId}`) requires `request.auth != null && request.auth.uid == uid`.
   - User A can never read, list, create, update, or delete User B's documents.
2. **Master Gate Relational Invariant**:
   - Subcollections `/users/{uid}/profile/{profileId}`, `/users/{uid}/preferences/{prefId}`, and `/users/{uid}/sheets/{sheetId}` require the parent `/users/{uid}` document to exist and have `data.uid == request.auth.uid`.
3. **Path Variable Hardening & ID Guard**:
   - `{uid}`, `{profileId}`, and `{prefId}` must match `^[a-zA-Z0-9_\-]+$` with length `1..128`.
   - `{sheetId}` must be one of the 9 canonical sheet IDs (`sheet1_values` through `sheet8_sacrifices`, plus bonus `sheet9_not_to_do`) and strictly match `data.sheetId`.
4. **Schema & Volumetric Bounds (Anti-Update-Gap & Denial-of-Wallet Guard)**:
   - `UserWorkspace`: `keys().hasOnly(['uid', 'initialized', 'createdAt', 'updatedAt'])`.
   - `UserProfile`: `keys().hasOnly(['uid', 'name', 'email', 'createdAt', 'updatedAt'])`, with `name` (1..120 chars) and `email` (3..254 chars).
   - `UserPreferences`: `keys().hasOnly(['uid', 'theme', 'activeSheet', 'clientUpdatedAt', 'createdAt', 'updatedAt'])`, with `theme in ['dark', 'light']` and `1 <= activeSheet <= 9`.
   - `UserSheet`: `keys().hasOnly(['uid', 'sheetId', 'sheetData', 'clientUpdatedAt', 'createdAt', 'updatedAt'])`, with `sheetData is map` and `sheetData.keys().size() <= 40`.
5. **Immutability & Temporal Integrity**:
   - `uid`, `sheetId`, and `createdAt` are strictly immutable on update.
   - `createdAt == request.time` on `create`; `updatedAt == request.time` on `create` and `update`.

---

## 2. The "Dirty Dozen" Payloads

1. **Payload 1 — Identity Spoofing on UserWorkspace Create (`uid != request.auth.uid`)**
2. **Payload 2 — Unauthenticated Write Attempt (`request.auth == null`)**
3. **Payload 3 — Shadow Field Injection (`isAdmin: true` on Profile Create)**
4. **Payload 4 — Invalid Theme Enum Value (`theme: 'hacked'` on Preferences)**
5. **Payload 5 — Out-of-Range Active Sheet Number (`activeSheet: 99`)**
6. **Payload 6 — Immutable `createdAt` Tampering on Update**
7. **Payload 7 — Immutable `uid` Hijack on Update**
8. **Payload 8 — Orphaned `UserSheet` Write Without Parent `/users/{uid}`**
9. **Payload 9 — Path Variable / SheetId Mismatch (`sheet1_values` vs `sheet8_sacrifices`)**
10. **Payload 10 — Invalid Sheet ID Poisoning (`malicious_sheet_999`)**
11. **Payload 11 — Type Poisoning (`sheetData` as String Instead of Map)**
12. **Payload 12 — Cross-Tenant Read / List Scraping (`attacker-uid` reading `victim-uid`)**
