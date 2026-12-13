# OUTS11 Firestore Security Specification

## 1. Data Invariants
1. User profiles (`/users/{userId}`) contain PII (`email`) and are strictly readable and writable only by the authenticated owner (`request.auth.uid == userId`).
2. Saved bookmarks (`/users/{userId}/saved/{listingId}`) belong to the parent user and verify that the parent user profile exists or matches `request.auth.uid == userId` with strict key and size validation.
3. Marketplace listings (`/listings/{listingId}`) contain zero PII, require `ownerId == request.auth.uid` on create/update/delete, enforce server timestamps (`request.time`), and allow `get`/`list` only when `resource.data.isPublic == true` or `resource.data.ownerId == request.auth.uid`.
4. Campus activities (`/activities/{activityId}`) belong strictly to `userId == request.auth.uid`, enforce terminal state locking once `status` becomes `'completed'` or `'cancelled'`, and allow `list` only when `resource.data.userId == request.auth.uid`.
5. Ad campaigns (`/adCampaigns/{campaignId}`) and Feedback (`/feedback/{feedbackId}`) enforce `ownerId`/`userId == request.auth.uid`, strict enum values, string size limits, and `createdAt == request.time`.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated read of `/users/uid1` -> Denied (no auth).
2. Cross-user read of `/users/otherUid` -> Denied (`isOwner` mismatch).
3. Profile creation with spoofed `uid` (`uid: "victim"`) -> Denied (`data.uid == request.auth.uid`).
4. Shadow field injection on `/users/{uid}` (`isAdmin: true`) -> Denied (`hasOnly`).
5. Unverified email write on `/listings/{id}` (`email_verified: false`) -> Denied (`isVerifiedUser`).
6. Oversized listing title (>120 chars) or junk doc ID (`../../bad`) -> Denied (`isValidId` and `.size()`).
7. Updating someone else's `/listings/{id}` -> Denied (`existing().ownerId == request.auth.uid`).
8. Mutating immutable `ownerId` or `createdAt` on `/listings/{id}` update -> Denied.
9. Client-forged timestamp on create (`createdAt` != `request.time`) -> Denied.
10. Updating an activity in `/activities/{id}` after terminal `status == 'cancelled'` -> Denied (terminal state lock).
11. Blanket list query on `/activities` without `where('userId', '==', uid)` -> Denied (`resource.data.userId == request.auth.uid`).
12. Unbounded `goals` array (>6 items or non-string item) on `/users/{uid}` -> Denied.
