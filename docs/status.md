# ClickAFix Status Audit

Last updated: December 2026
Branch: feature/ui-deploy-demo

Status key:

- **Done:** works on the live site and has been tested.
- **Partial:** code exists or is merged, but it isn't fully tested end-to-end.
- **Not started:** no code yet.

## Citizen side

| Screen or feature                                             | Status      | Notes                                                                           |
| ------------------------------------------------------------- | ----------- | ------------------------------------------------------------------------------- |
| Landing page                                                  | Done        | Original design kept. Navigation works on desktop and phone.                    |
| Sign up and login                                             | Done        | Works on the live site. Citizen signup creates Citizen accounts.                |
| Logout                                                        | Done        | Tested on the live site.                                                        |
| Citizen dashboard tabs (Home, My Reports, Community, Profile) | Done        | Tabs open. Refresh on inner pages needs a check.                                |
| Report form: photo upload                                     | Done        | Accepts a photo and shows a preview.                                            |
| Report form: validation messages                              | Done        | Shows errors for photo, location, category, and description.                    |
| Report form: complaint ID                                     | Done        | Shows a complaint ID after submit (local storage version).                      |
| Report form: GPS location detect                              | Partial     | Code from Sanjana is merged. Needs a test on a real phone.                      |
| Report form: AI category auto-fill                            | Partial     | Gayathri's code is merged. Needs a live test with the backend.                  |
| Report form: department badge                                 | Partial     | Shows the assigned department. Needs a live test.                               |
| Report form: manual fallback when AI is offline               | Partial     | Code exists. Needs a test with the backend turned off.                          |
| Report saved to Supabase                                      | Partial     | Akshaya's save path is merged. Needs an end-to-end test.                        |
| My Reports: status tracking                                   | Partial     | Shows reports. Needs a check that status updates from the official side appear. |
| Community feed                                                | Partial     | Needs a check with real Supabase data.                                          |
| Map view with pins                                            | Partial     | Needs a check that pins use live coordinates.                                   |
| Duplicate warning                                             | Not started | Planned after the core flow works.                                              |
| Upvote button                                                 | Not started | Depends on Akshaya's upvote database work.                                      |
| Before and After view                                         | Not started | Depends on the resolution proof flow.                                           |
| Unrelated image message                                       | Not started | Depends on Gayathri's civic-image guard.                                        |

## Government official side

| Screen or feature                                        | Status      | Notes                                                                     |
| -------------------------------------------------------- | ----------- | ------------------------------------------------------------------------- |
| Official login                                           | Done        | Test accounts work on the live site.                                      |
| Official logout                                          | Done        | Tested on the live site.                                                  |
| Official dashboard: assigned complaints                  | Partial     | Needs a check that only the right department's complaints appear.         |
| Official dashboard: complaint details                    | Partial     | Needs a check with real Supabase records.                                 |
| Official status update (Reported, In Progress, Resolved) | Not started | Needs Akshaya's updateComplaintStatus service.                            |
| Official remarks                                         | Not started | Not built yet.                                                            |
| Resolution photo upload                                  | Not started | Needs Akshaya's uploadIssuePhoto service and the resolution_photos table. |
| Official GPS verification (Verify My Location)           | Not started | Sanjana's task. Needs the 150 m check.                                    |
| Resolved only after valid proof                          | Not started | Enforced in the backend, not just the UI.                                 |
| Status history                                           | Not started | Depends on Akshaya's complaint_updates table.                             |

## Backend and security

| Feature                                                  | Status      | Notes                                         |
| -------------------------------------------------------- | ----------- | --------------------------------------------- |
| Supabase Auth                                            | Done        | Works on the live site.                       |
| Supabase database and services                           | Partial     | Merged. Needs schema and API contract review. |
| Row Level Security: two citizens                         | Not started | Akshaya and Harshita to test.                 |
| Row Level Security: two officials, different departments | Not started | Akshaya and Harshita to test.                 |
| Gemini classification endpoint                           | Partial     | Merged. Needs a live test with sample images. |

## Deployment and docs

| Item                                   | Status      | Notes                                          |
| -------------------------------------- | ----------- | ---------------------------------------------- |
| Vercel deployment                      | Done        | Live at https://click-a-fix-three.vercel.app   |
| Environment variables on Vercel        | Done        | Supabase and API variables set for Production. |
| README (team, setup, demo flow)        | Done        | Merged into main.                              |
| Deployment guide                       | Done        | Merged into main.                              |
| Contributors on GitHub                 | Done        | Teammates added as collaborators.              |
| Originality and feasibility comparison | Not started | Harshita to consolidate.                       |
| Screenshots                            | Not started | P2 task.                                       |
# ClickAFix — Module Status Audit

## Akshaya — Database, Auth, Storage & API Integration
- [x] **Done:** Supabase project setup, Auth trigger (`handle_new_user`), and `profiles` role constraints (`001_initial_schema.sql`)
- [x] **Done:** Core tables (`complaints`, `complaint_updates`, `resolution_photos`), indexes, and `CAF-XXXXXXXX` sequence (`001_initial_schema.sql`)
- [x] **Done:** Row-Level Security policies for citizens and department officials (`002_rls_policies.sql`)
- [x] **Done:** Supabase Storage bucket (`complaint-images`) and upload/read policies (`003_storage_policies.sql`, `storageService.js`)
- [x] **Done:** Pre-seeded department official accounts (`seed_officials.sql`)
- [ ] **In Progress:** Upvotes schema (`complaint_upvotes`), `toggle_complaint_upvote` RPC, GPS verification columns, and DB trigger requiring resolution proof (`004_upvotes_and_resolution_verification.sql`)
- [ ] **In Progress:** `findDuplicateComplaint`, `upvoteComplaint`, priority-sorted `listDepartmentComplaints`, and proof-first `updateComplaintStatus` (`complaintService.js`)
- [ ] **Not Started:** Two-citizen + two-official RLS verification script (`tests/rls_verification.sql`) and technical feasibility matrix (`docs/originality-feasibility-comparison.md`)