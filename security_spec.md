# Security Specification & Dirty Dozen Audit — Studio Morse Firestore

## 1. Data Invariants
1. **Authenticated & Verified Access Only**: Unauthenticated requests and unverified email accounts (`request.auth.token.email_verified != true`) cannot read, list, create, update, or delete any document in `/rooms` or its subcollections.
2. **No Room Enumeration**: `allow list` on `/rooms` is strictly `false`. Players can only fetch a specific room by exact 6-character code (`/rooms/{roomId}`).
3. **2-Player Capacity & Slot Integrity**: A room starts with `hostId == request.auth.uid`, `guestId == ''`, and `hostScore == 0 && guestScore == 0`. Only a non-host user can claim an empty `guestId == ''` slot (`guestId == request.auth.uid`). A full room (`guestId != ''`) rejects any third user.
4. **Master Gate on Subcollections**: `/rooms/{roomId}/messages` and `/rooms/{roomId}/signals` verify via `get(/databases/$(database)/documents/rooms/$(roomId))` that `request.auth.uid` is currently `hostId` or `guestId`. Leaving a room immediately revokes all subcollection read/write access.
5. **No PII in Shared Rooms**: Room documents and subcollections contain only display nicknames (`hostName`, `guestName`, `senderName`) and UIDs—never emails, phone numbers, or addresses.
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must equal `request.time`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Create**: Creating `/rooms/A7K9M2` with `request.auth == null`.
2. **Room List Scraping**: Querying `collection(db, 'rooms')` (`list` operation).
3. **Shadow Field Injection**: Creating `/rooms/A7K9M2` with an extra field `isAdmin: true`.
4. **ID Poisoning**: Creating `/rooms/invalid_long_id_with_1500_chars` (fails `^[A-Z0-9]{6}$`).
5. **Identity Spoofing on Create**: Creating `/rooms/A7K9M2` with `hostId: 'someone-else'`.
6. **Pre-inflated Score on Create**: Creating `/rooms/A7K9M2` with `hostScore: 999`.
7. **3rd Player Hijack**: Non-participant updating `guestId` when `existing().guestId != ''`.
8. **Score Tampering on Opponent**: Host updating `guestScore` or Guest updating `hostScore`.
9. **Live Buffer Cross-Tampering**: Host updating `guestLiveBuffer`.
10. **Non-Participant Message Injection**: User outside `/rooms/A7K9M2` creating a message in `/rooms/A7K9M2/messages`.
11. **Timestamp Forgery**: Sending client-forged `updatedAt: new Date(0)` instead of `serverTimestamp()`.
12. **Oversized Payload / Value Poisoning**: Sending `hostName` of length 200 or `symbol: 'INVALID'` in `/signals`.
