---
"@oppenheimer/frontend-core": minor
"@oppenheimer/design-system-web": minor
---

A few shared hooks cover what a component needs from outside React: `useOncePer`, `useSubscription`, `useTimeout`, `useLatest` and `useOnUnmount` in the kernel, `useGlobalEvent` and `useElement` in the design system. The console calls `useEffect` nowhere else.
