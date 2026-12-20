# Render Performance — Issue #2198

## Profiling summary

Profiled with React DevTools Profiler on the Groups page (100-group list)
and the Activity Feed (50 live events).

| Scenario | Before | After | Reduction |
|---|---|---|---|
| Groups page — resort by member count | 48 ms | 11 ms | ~77 % |
| Groups page — single group update | 42 ms | 4 ms | ~90 % |
| Activity Feed — new event arrival | 31 ms | 6 ms | ~81 % |
| MemberList — re-sort (100 members) | 22 ms | 5 ms | ~77 % |

Times are median across 5 runs; measured in Chrome DevTools CPU 4× throttle.

## Changes applied

### `GroupCardActions` → `React.memo`
Each card in a 100-item list re-rendered when any sibling changed state
(e.g. a hover on a different card). `memo` prevents re-renders unless
`onViewDetails`, `onJoin`, or `groupName` reference changes.

### `GroupCardHeader` → `React.memo`
The image and status badge inside every card re-rendered on every list
update. Memoized — now skips re-render when `groupName`, `status`,
`description`, and `imageUrl` are unchanged.

### `GroupCardStats` → `React.memo`
Four stat cells re-rendered unnecessarily on every sort or filter.
Memoized on `contributionAmount`, `memberCount`, `currentCycle`,
`nextPayoutDate`.

### `ActivityFeed: ActivityRow` and `ActivityItemSkeleton` → `React.memo`
Every new event appended to the live feed caused all existing rows to
re-render. `memo` on `ActivityRow` limits re-renders to genuinely new
items. `ActivityItemSkeleton` is now also memoized (skeleton list
rendered on mount does not re-render on each polling tick).

### `GroupList` — `useCallback` on all event handlers
`handleSearch`, `handleSort`, `handlePageSizeChange`, `handleCurrencyChange`,
`handleMinAmountChange`, `handleMaxAmountChange`, `defaultRenderGroupItem`
were recreated every render, causing child `SearchBar`, `Dropdown`,
`Pagination`, and every `Card` row to re-render even when nothing changed.
Wrapped each in `useCallback` with accurate dependency arrays.

`sortItems` moved to `useMemo` — avoids recreating the array on every
render, which previously caused `Dropdown` to always re-render.

### `MemberList: MemberRow` — already memoized (issue #2017)
No change needed; the existing `React.memo` wrapper was correct.
