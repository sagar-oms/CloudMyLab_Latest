# Support Operations Roster UI Modernization Plan

## Executive Summary

Refactor the Support Operations Roster page from a monolithic 2,100-line component to a modular, maintainable architecture using the new design system components. This plan uses an incremental approach to preserve all functionality while modernizing the UI.

## Goals

1. **Reduce complexity**: Break down 2,100-line monolith into focused components
2. **Apply design system**: Use the new component library consistently
3. **Preserve functionality**: Keep all API contracts, props, and features working
4. **Improve maintainability**: Enable easier future modifications
5. **Better UX**: Apply the enterprise dashboard design patterns from reference

## Architecture Overview

```
frontend/app/admin/roster/
├── page.tsx                      # Main orchestrator (~200 lines)
├── _components/
│   ├── index.ts                  # Public exports
│   ├── shared/                   # Design system components (DONE)
│   ├── schedule/                 # Schedule view (DONE)
│   ├── presence/                 # Presence tracking (DONE)
│   ├── swaps/                    # Swap requests (DONE)
│   ├── admin/                    # Admin panels (DONE)
│   ├── page/                     # Page sections (NEW)
│   │   ├── roster-header.tsx
│   │   ├── roster-sidebar.tsx
│   │   ├── schedule-tab.tsx
│   │   ├── swaps-tab.tsx
│   │   └── roster-setup-panel.tsx
│   └── modals/                   # Modal dialogs (NEW)
│       ├── swap-request-modal.tsx
│       └── assignment-modal.tsx
└── _lib/                         # Utilities (NEW)
    ├── types.ts                  # All type definitions
    ├── constants.ts              # Static data
    └── hooks/
        ├── useRosterData.ts      # API queries
        ├── useRosterMutations.ts # Mutations
        └── useRosterState.ts      # View state management
```

## Implementation Phases

### Phase 1: Extract Types & Utilities (Foundation)

**Duration:** 1 session | **Risk:** Low - No UI changes

**Tasks:**
1. Create `_lib/types.ts` - Move all type definitions from page.tsx (lines 31-199)
2. Create `_lib/constants.ts` - Move static data (DAY_NAMES, SHIFT_FALLBACK, etc.)
3. Create `_lib/utils/date-helpers.ts` - Date utilities (startOfWeek, addDays, formatRange)
4. Create `_lib/utils/schedule-helpers.ts` - Schedule utilities (accentFor, cellTone, etc.)

**Verification:** `npm run build && npm run lint` must pass

---

### Phase 2: Extract Custom Hooks (State Management)

**Duration:** 1-2 sessions | **Risk:** Medium

**Tasks:**
1. Create `_lib/hooks/useRosterData.ts` - All React Query queries
2. Create `_lib/hooks/useRosterMutations.ts` - All mutation handlers
3. Create `_lib/hooks/useRosterState.ts` - View state management

**Verification:** Manual test - navigate roster, create swap, check-in

---

### Phase 3: Extract Page Section Components (UI Refactor)

**Duration:** 2-3 sessions | **Risk:** Medium

#### 3.1: RosterHeader (~80 lines)
- Move from page.tsx lines 981-1025
- Props: viewMode, weekOffset, weekStart, onExport, etc.

#### 3.2: RosterSidebar (~200 lines)
- Move presence section (lines 1558-1690) and quick actions (lines 844-875)
- Uses: `<PresenceDashboard />` from `_components/presence/`

#### 3.3: ScheduleTab (~150 lines)
- Move schedule tab content (lines 1458-1558)
- Uses: `<ScheduleMatrix />` from `_components/schedule/`

#### 3.4: SwapsTab (~150 lines)
- Move swap requests tab (lines 1442-1505)
- Uses: `<SwapRequestList />` from `_components/swaps/`

#### 3.5: RosterSetupPanel (~250 lines)
- Move roster setup section (lines 1065-1190)
- Uses: `<EngineerManager />`, `<ShiftConfigPanel />` from `_components/admin/`

---

### Phase 4: Extract Modal Components

**Duration:** 1 session | **Risk:** Low

#### 4.1: SwapRequestModal (~150 lines)
- Move from page.tsx swap modal state and UI

#### 4.2: AssignmentModal (~100 lines) (Optional)
- New feature: Quick assignment editing from cell click

---

### Phase 5: Refactor Main Page

**Duration:** 1 session | **Risk:** Low

Final `page.tsx` becomes ~200 lines orchestrating components:

```tsx
export default function SupportRosterPage() {
  const { authReady, hasToken, isStaff, sessionUser } = useAuth();
  const state = useRosterState();
  const data = useRosterData(weekStartIso, authReady, hasToken, isStaff);
  const mutations = useRosterMutations(queryClient);

  return (
    <RosterLayout title="Support Operations Roster" ...>
      <TabNav tabs={TABS} activeTab={activeTab} />
      {actionFeedback && <ActionFeedback ... />}
      {isRosterManager && <RosterSetupPanel ... />}
      {activeTab === "SCHEDULE" && (
        <main className="grid gap-6 lg:grid-cols-[1.35fr_0.65fr]">
          <ScheduleTab ... />
          <RosterSidebar ... />
        </main>
      )}
      {activeTab === "SWAP_REQUESTS" && <SwapsTab ... />}
      <SwapRequestModal ... />
    </RosterLayout>
  );
}
```

---

## File Size Targets

| File | Current | Target | Reduction |
|------|---------|--------|-----------|
| `page.tsx` | 2,101 lines | ~200 lines | 90% |
| New components | - | ~800 lines | - |
| New hooks/utils | - | ~400 lines | - |
| **Total** | 2,101 lines | ~1,400 lines | 33% |

---

## Migration Checklist

### Before Each Phase
- [ ] Create feature branch: `git checkout -b roster-refactor-phase-N`
- [ ] Run: `npm run build && npm run lint`

### After Each Phase
- [ ] Build passes: `npm run build`
- [ ] Lint passes: `npm run lint`
- [ ] Manual smoke test:
  - [ ] Page loads without errors
  - [ ] Week navigation works
  - [ ] Schedule tab renders correctly
  - [ ] Swap requests tab works
  - [ ] Check-in/check-out functions
  - [ ] Manager controls visible when appropriate

---

## Timeline Estimate

| Phase | Duration | Dependencies |
|-------|----------|--------------|
| Phase 1 | 1 day | None |
| Phase 2 | 1-2 days | Phase 1 |
| Phase 3 | 2-3 days | Phase 2 |
| Phase 4 | 1 day | Phase 2 |
| Phase 5 | 1 day | Phase 3, 4 |
| **Total** | **6-8 days** | |

---

## Rollback Plan

Each phase is a separate PR. If issues arise:
```bash
git revert <phase-commit>
```

---

## Next Steps

1. ✅ Get approval for this plan
2. Create Phase 1 branch
3. Begin Phase 1 implementation (types & utilities extraction)