# Call Bridge Security Specification

## Data Invariants
1. A player profile under `/users/{userId}/public/profile` and `/users/{userId}/private/info` can only be created or updated by the verified user whose `request.auth.uid == userId`.
2. PII (`email`) is strictly isolated in `/users/{userId}/private/info` and is never readable by other users.
3. Leaderboard entries `/leaderboard/{userId}` can only be written by the owning verified user with strict numeric bounds (`gamesPlayed >= 0`, `gamesWon <= gamesPlayed`, `winRate` 0–100).
4. Match records `/matches/{matchId}` belong strictly to `ownerId == request.auth.uid`, enforce valid multipliers (`1, 2, 3, 5`), valid mode (`offline | online`), bounded `standings` (size 4), and are immutable after creation.
5. Room directory documents `/rooms/{roomCode}` can only be created/updated/deleted by `hostId == request.auth.uid`, enforce 6-character uppercase alphanumeric `roomCode`, valid multipliers (`1, 2, 3, 5`), and cannot be modified once `status == 'finished'`.

## Dirty Dozen Adversarial Payloads
1. **Unauthenticated read/write**: Unauthenticated client attempts `get` on `/users/u1/private/info` -> `PERMISSION_DENIED`.
2. **Identity spoofing on profile create**: User `u1` attempts to create `/users/u2/public/profile` with `uid: "u2"` -> `PERMISSION_DENIED`.
3. **Ghost shadow field**: User `u1` creates `/users/u1/public/profile` including extra field `isAdmin: true` -> `PERMISSION_DENIED`.
4. **PII cross-user leak**: User `u2` attempts `get` on `/users/u1/private/info` -> `PERMISSION_DENIED`.
5. **Unverified email write**: User with `email_verified: false` attempts to create `/leaderboard/u1` -> `PERMISSION_DENIED`.
6. **Client timestamp forgery**: User `u1` passes a past `createdAt` timestamp instead of `request.time` -> `PERMISSION_DENIED`.
7. **Immutable field tampering**: User `u1` updates `/users/u1/public/profile` changing `createdAt` or `uid` -> `PERMISSION_DENIED`.
8. **Invalid multiplier injection**: User `u1` creates `/rooms/ABC123` with `multiplier: 99` -> `PERMISSION_DENIED`.
9. **Private room listing leak**: User `u2` attempts `list` query on `/rooms` without filtering `isPrivate == false && status == 'waiting'` -> `PERMISSION_DENIED`.
10. **Terminal room mutation**: Host attempts to update `/rooms/ABC123` after `status` is `'finished'` -> `PERMISSION_DENIED`.
11. **Oversized string poisoning**: User `u1` passes a 10KB `displayName` string -> `PERMISSION_DENIED`.
12. **Cross-user match deletion**: User `u2` attempts to delete `/matches/m1` owned by `u1` -> `PERMISSION_DENIED`.
