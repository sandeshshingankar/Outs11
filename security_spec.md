# OUTS11 Firestore Security Specification (Phase 0)

## 1. Data Invariants
1. **User Profiles (`/users/{userId}`)**: Contain PII (`email`, `collegeEmail`, `collegeIdFileId`). Strictly readable only by the owner or verified admin (`sandeshshingankar8@gmail.com`). Users cannot self-assign `role == 'admin'`, `studentVerificationStatus == 'verified'`, or bypass `isSuspended`.
2. **Marketplace Listings (`/listings/{listingId}`)**: Public listings have zero PII; require `ownerId == request.auth.uid`; enforce server timestamps and integer paise commission fields; only owners or admins can mutate/delete.
3. **Applications (`/applications/{applicationId}`)**: Self-application (`applicantId == listingOwnerId`) is blocked at the rule level. Readable only by `applicantId`, `listingOwnerId`, or admin.
4. **Transactions (`/transactions/{transactionId}`)**: Strict `participantIds` 2-element array (`[customerId, providerId]`). Only participants or admins can read or transition states. Terminal states (`Settled`, `Refunded`, `Cancelled`) are locked except for admin overrides.
5. **Conversations & Messages (`/conversations/{conversationId}/messages/{messageId}`)**: Master Gate checks parent conversation `participantIds` via `get()`. Non-participants cannot read or send messages.
6. **Disputes (`/disputes/{disputeId}`) & Private Media (`/mediaAssets/{fileId}`)**: Private dispute evidence and user-private attachments are readable only by `ownerId`, listed `authorizedUserIds`/`participantIds`, or verified admin.
7. **OUTS11 Ads (`/adCampaigns/{campaignId}`)**: New campaigns start with `moderationStatus == 'pending'` and `status == 'pending_review'`. Only admins can set `moderationStatus == 'approved'`.
8. **Audit Logs (`/auditLogs/{logId}`)**: Strictly readable and creatable only by verified admin; immutable after creation.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. Unauthenticated `get` or `list` on `/users`, `/transactions`, `/disputes`, `/conversations`.
2. Student creating `/users/{uid}` with `role: 'admin'` or `studentVerificationStatus: 'verified'`.
3. Student updating `/users/{uid}` to flip `isSuspended: false` or `role: 'admin'`.
4. Spoofed admin email claim where `request.auth.token.email_verified == false`.
5. Applicant creating `/applications/{id}` where `applicantId == listingOwnerId` (self-application).
6. Non-participant reading `/transactions/{txId}` or `/disputes/{disputeId}` or `/conversations/{cid}/messages/{mid}`.
7. Advertiser creating `/adCampaigns/{id}` with `moderationStatus: 'approved'` bypassing review.
8. Advertiser updating `/adCampaigns/{id}` to approve their own rejected/pending ad.
9. Student injecting a shadow field (`isAdmin: true`) into `/listings/{id}` or `/applications/{id}`.
10. Client-forged `createdAt` or `updatedAt` timestamp != `request.time`.
11. Mutating an already `Settled` or `Refunded` transaction as a non-admin user.
12. Unbounded array injection (`attachments` > 8 items or `skills` > 12 items) or junk doc ID (`../../etc/passwd`).
