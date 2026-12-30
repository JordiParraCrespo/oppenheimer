---
"@oppenheimer/runner": patch
"@oppenheimer/frontend-core": minor
"@oppenheimer/frontend-consumer": minor
---

Remove members nothing read: `UserEntity.canAccessControlPlane`, `UserSessionEntity.deviceKind`, `TaskEntity.primarySessionId` and `CalendarEventEntity.isEditable`, and the runner's `Session.NextWindow`, `Session.WithState`, `AccountSessions.Owns` and `Platform.PackageManager`.
