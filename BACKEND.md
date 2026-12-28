# VibeDrop Phase 3 — closed beta backend foundation

This branch is **not deployed** and does not change the current GitHub Pages PWA or APK. The existing local prototype remains separate from real accounts. No local demo data should be uploaded automatically.

## Provisioning (owner action / agent with authorized Supabase access)

1. Create a dedicated Supabase project named VibeDrop, not an existing application's project. Choose a region, free plan if available, and verify storage and compute quotas before inviting anyone. Do not enable paid upgrades without approval.
2. Apply `supabase/migrations/202612280001_closed_beta.sql` in a fresh database. Verify security advisors and execute the access-control tests below. This migration has not yet been executed against a real database.
3. Disable self-service signup. Invite approved adult testers using the dashboard Auth Users invitation flow; set Site URL and exact beta redirect URL to the deployed beta entry point. Add the confirmed auth user UUID to the allowlist via SQL editor as an administrator: `insert into private.beta_members(user_id) values ('<confirmed-user-uuid>');`. Remove access with `delete from private.beta_members where user_id = '<uuid>';`. This is not account deletion.
4. Configure the frontend SDK with the dedicated project URL and **publishable** key only. Never expose a database password, service role, or secret key in the public repository. Connect the existing ring UI to `backend-client.mjs`, including authenticated state, no demo fallbacks, private defaults, explicit sharing consent, and upload error handling. Add invitation completion/password setup flow before inviting real testers.
5. Implement a private beta deployment route, then validate independently on two real devices and refresh/reconnect. Add realtime updates or explicitly labeled polling once the above flows work. Build a fresh Android APK only after the beta works in mobile browser.

## Included in this branch
- Allowlisted accounts, profiles and discoverability opt-in.
- Current mood/post history stored in personal moments with server-side intensity checks (0–100).
- Distinct social resonance events with one reaction per sender/moment.
- Original creator and relay lineage, duplicate carry prevention, and removal of carries when original permissions change.
- Opt-in reach view counting visible unique carries, never a user's emotional intensity.
- Private media bucket, 15 MB per file, temporary 60-second signed playback URLs (cached or already-downloaded copies cannot be recalled).
- Mutual connection acceptance before messaging, bilateral blocking, reporting and private-by-default posts.
- Supabase JavaScript adapter for these operations; not yet connected to the existing PWA.

## Before real-user testing — acceptance/security matrix
Use three separate tester sessions A/B/C and one unapproved signed-in identity. Never use admin credentials as a normal test user.
- Unapproved and signed-out accounts cannot read/write app data.
- New profiles default undiscoverable; private moments and their media cannot be read by another account.
- A publishes a beta moment after opting into discovery; B can view and resonate. A's intensity remains unchanged; duplicate B resonance is rejected.
- B carries an eligible A moment; C carries via B, preserving A as root author. Duplicate/self carry and unrelated parent IDs are rejected.
- A turns off carries or changes audience private; relays disappear and new signed media URLs cannot be issued to B. Existing URLs expire after 60 seconds.
- B cannot edit/delete A's post, alter another user's relay, change personal intensity, or impersonate another user.
- Reach board counts only eligible visible carries; opt-out removes root from ranking.
- B requests connection, only A can accept; before acceptance messages fail. After block, new reads/writes between the pair fail.
- A reports a shared post; unrelated users cannot read reports. Confirm operator moderation workflow.
- Check upload formats/size and permissions on Android camera/mic, seek/play audio and video, signed URL expiry, interrupted upload, and deletion. Verify operators can clean orphaned storage and delete accounts/media on request.
- Confirm private Sanctuary remains device-local until separately designed; do not upload sensitive journals during beta.

## Open work
Provisioning, migration and RLS runtime testing, existing UI binding, live synchronization, account invitation flow, operator moderation tooling, account/media lifecycle and device testing. This foundation is an implementation, not permission to invite users or a claim that the service is live.
