---
"@oppenheimer/runner": patch
"@oppenheimer/frontend-core": minor
"@oppenheimer/frontend-consumer": minor
---

Remove members nothing read: `UserEntity`'s `isAdmin`, `isSuperAdmin` and `canAccessControlPlane`, `UserSessionEntity.deviceKind`, `TaskEntity.primarySessionId`, `MilestoneEntity.isComplete`, `CalendarEventEntity.isEditable`, `ProjectEntity.shortName`, `PullRequestEntity.hasConflicts` and `WhatsappChatRouteEntity.answeredBy`, and the runner's `Session.NextWindow`, `Session.WithState`, `AccountSessions.Owns` and `Platform.PackageManager`.
