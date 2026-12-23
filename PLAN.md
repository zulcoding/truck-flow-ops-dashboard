# Truck Flow Ops Dashboard — Plan (2026-12-23)

Public, synthetic-data-only ops dashboard for realtime truck-flow monitoring
(3 checkpoints: In / Out / Buffer PTZ). No credentials, no internal IPs,
no real photos/snapshots in this repo. All data synthetic and labeled as such.
Deploy/publish is a separate owner gate.

Basis: Arena design B (winner) + monitoring design spec v2.1
(4 parallel areas, opposite directions, primary/observer, overlay toggles,
PTZ reference-valid vs moved = no-data, coverage %, absolute-lag unknown,
invariant total = container + empty + ambiguous).

## Slices
1. Scaffold: import sanitized Arena B UI (generic branding, placeholder
   stream URLs, synthetic label), build + CI green. [Sol High, Astra Max review]
2. Data contract: typed event/health/coverage model matching spec v2.1
   (crossing event per area+direction, PTZ state, coverage, latency fields);
   synthetic feed generator behind the contract; unit tests. **Implemented.**
3. Overlay controls: per-camera/global toggles (boxes, labels, line, ROI,
   per-area), PTZ-invalid overlay state, direction colors.
4. Review queue UI: manual/auto modes, approve/reject/relabel, keyboard
   shortcuts, dataset progress 1k/2k/3k (synthetic).
5. Self-training + health panels wired to contract; alerts list.
6. Backend adapter stub: documented API contract (REST/WS) for a future
   private backend; config via env placeholders only.

## Gates
- Review gate 95/100, max 10 turns; auto-merge only on pass + exact-head CI green.
- Developer: Pi ACP Sol High; reviewer: Pi ACP Astra Max (through 2026-12-26).
- No deploy/publish without owner approval.
