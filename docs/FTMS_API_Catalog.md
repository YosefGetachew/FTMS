# FTMS API Catalogue

**System:** Ministry of Agriculture Foreign Travel Management System (FTMS)  
**API style:** REST/JSON  
**Production base URL:** `https://ftms.moa.gov.et/api` (confirm reverse-proxy configuration before external use)  
**Local base URL:** `http://localhost:5000/api`  
**Authentication:** JWT bearer token returned by `POST /login`; token lifetime is 8 hours  
**File upload format:** `multipart/form-data` for travel request creation and update  

## Important Security Note

The current server issues JWT access tokens, but server-side token enforcement is presently attached only to the pending-account review endpoints marked **Admin JWT** below. All other routes are currently **not explicitly protected by authentication middleware** in `backend/server.js`, even when the user interface limits who can see or call them.

Before providing this API to another system, FTMS should add authentication and role-based authorization to every non-public endpoint, restrict CORS, remove the fallback JWT secret, introduce integration credentials/scopes, and publish a versioned API contract such as `/api/v1` with OpenAPI documentation.

## Authentication and Account Access

| Method | Endpoint | Current access | Purpose | Main input |
|---|---|---|---|---|
| `GET` | `/health` | Public | API health check | None |
| `POST` | `/register` | Public | Submit a traveler account registration | JSON: `fullName`, `email`, `password`, `phone`, `position`, `organizationType`, `organizationName`, `sector`, `department` |
| `POST` | `/login` | Public | Authenticate and return an 8-hour JWT and user profile | JSON: `email`, `password` |
| `POST` | `/password-reset-request` | Public | Email a time-limited password reset link | JSON: `email` |
| `GET` | `/password-reset/validate` | Public | Validate a password reset token | Query: `token` |
| `POST` | `/password-reset/confirm` | Public | Set a new password using a reset token | JSON: `token`, `newPassword` |

## Travel Requests and Workflow

| Method | Endpoint | Current access | Purpose | Main input |
|---|---|---|---|---|
| `POST` | `/requests` | Unprotected | Create a travel request or draft; rejects overlapping travel for the same email | Multipart fields plus optional `passportFile`, `invitationLetter`, `torFile` |
| `GET` | `/requests` | Unprotected | List requests visible to a supplied role/user | Query: `role`, `email` |
| `PUT` | `/requests/:id` | Unprotected | Update a request and attachments; also checks overlapping travel | Multipart request fields/files |
| `DELETE` | `/requests/:id` | Unprotected | Delete a travel request | Path: `id` |
| `PUT` | `/requests/:id/status` | Unprotected | Submit, approve, reject, return, or advance a request in the workflow | JSON: `action` or `status`, `role`, `comment`, `actorEmail`, `actorId`, `foreignAffairsComment`, `pmApprovalRequired` |
| `PUT` | `/requests/:id/resubmit` | Unprotected | Resubmit a returned/amended request | JSON: `actorEmail`, `actorId`, `role` |
| `PUT` | `/requests/bulk/submit-to-pm-office` | Unprotected | Submit multiple protocol-cleared requests to the PM Office | JSON: `requestIds`, `role`, `actorEmail`, `actorId`, `comment` |
| `POST` | `/requests/:id/send-reminder` | Unprotected | Send a decision reminder for the current pending stage | JSON: `role`, `actorEmail`, `actorId` |
| `GET` | `/requests/:id/workflow-approvers` | Unprotected | Return the approvers assigned to the request workflow | Path: `id` |
| `GET` | `/requests/:id/audit-trail` | Unprotected | Return workflow history for one request | Path: `id` |
| `GET` | `/audit-trail` | Unprotected | Return the full system audit trail | None |

### Travel Request Fields

The principal request fields accepted during create/update are:

`travelerCategory`, `workflowType`, `organizationName`, `fullName`, `position`, `department`, `sector`, `country`, `startDate`, `endDate`, `purpose`, `fundingSourceType`, `sponsor`, `passportNumber`, `email`, and `phone`.

Uploaded files use these field names: `passportFile`, `invitationLetter`, and `torFile` (one file each).

## Approvers and Users

| Method | Endpoint | Current access | Purpose | Main input |
|---|---|---|---|---|
| `GET` | `/state-ministers` | Unprotected | List configured workflow approvers | None |
| `POST` | `/state-ministers` | Unprotected | Create an approver account | JSON: `sector`, `department`, `fullName`, `email`, `password`, `role` |
| `PUT` | `/state-ministers/:id` | Unprotected | Update an approver | JSON: `sector`, `department`, `fullName`, `email`, `role` |
| `DELETE` | `/state-ministers/:id` | Unprotected | Delete an approver | Path: `id` |
| `GET` | `/users` | Unprotected | List user accounts | None |
| `GET` | `/users/pending` | **Admin JWT** | List pending account registrations | Header: `Authorization: Bearer <token>` |
| `POST` | `/users` | Unprotected | Create a user account | JSON: `fullName`, `email`, `password`, `role`, `phone`, `position`, `sector`, `department`, `organizationType`, `organizationName` |
| `PUT` | `/users/:id/approve` | **Admin JWT** | Approve a pending user account | Header plus path `id` |
| `PUT` | `/users/:id/reject` | **Admin JWT** | Reject a pending user account | Header plus path `id` |
| `PUT` | `/users/:id` | Unprotected | Update a user profile/access assignment | JSON user fields; path `id` |
| `DELETE` | `/users/:id` | Unprotected | Delete a user, subject to built-in role restrictions | Path: `id` |
| `PUT` | `/users/:id/reset-password` | Unprotected | Administratively replace a user's password | JSON: `newPassword` |
| `PUT` | `/users/:id/change-password` | Unprotected | Change password after checking the current password | JSON: `currentPassword`, `newPassword` |

## Dashboard and Reports

| Method | Endpoint | Current access | Purpose | Main input |
|---|---|---|---|---|
| `GET` | `/stats` | Unprotected | Dashboard totals scoped by supplied role | Query: `role` |
| `GET` | `/dashboard/pending-by-sector` | Unprotected | Pending decision counts grouped by sector | Query: `role` |
| `GET` | `/reports/status-summary` | Unprotected | Request totals grouped by final status | None |
| `GET` | `/reports/sector-status` | Unprotected | Request status grouped by sector/structure | None |
| `GET` | `/reports/monthly-requests` | Unprotected | Monthly travel request trend | None |
| `GET` | `/reports/stage-summary` | Unprotected | Requests grouped by workflow stage | None |
| `GET` | `/reports/funding-summary` | Unprotected | Requests grouped by funding source | None |
| `GET` | `/reports/office-minister-summary` | Unprotected | Leadership summary for MoA, sectors, and affiliates | None |
| `GET` | `/reports/currently-abroad` | Unprotected | Approved travelers currently abroad, with sector/department summaries | None |

## PDF Outputs

| Method | Endpoint | Current access | Purpose | Main input |
|---|---|---|---|---|
| `GET` | `/generate-pdf/:id` | Unprotected | Generate the detailed travel request PDF | Path: `id` |
| `GET` | `/generate-pdf-summary/:id` | Unprotected | Generate the summarized travel request PDF | Path: `id` |

## Organization Settings

| Method | Endpoint | Current access | Purpose | Main input |
|---|---|---|---|---|
| `GET` | `/moa-sectors` | Unprotected | List MoA structures/sectors | None |
| `POST` | `/moa-sectors` | Unprotected | Create a MoA structure | JSON: `name`, `workflowType` |
| `PUT` | `/moa-sectors/:id` | Unprotected | Update a MoA structure | JSON: `name`, `workflowType` |
| `DELETE` | `/moa-sectors/:id` | Unprotected | Delete a MoA structure when not in use | Path: `id` |
| `GET` | `/moa-executive-offices` | Unprotected | List lead executive offices | Optional query: `sectorId` |
| `POST` | `/moa-executive-offices` | Unprotected | Create a lead executive office | JSON: `sectorId`, `name` |
| `PUT` | `/moa-executive-offices/:id` | Unprotected | Update a lead executive office | JSON: `sectorId`, `name` |
| `DELETE` | `/moa-executive-offices/:id` | Unprotected | Delete a lead executive office when not in use | Path: `id` |
| `GET` | `/moa-projects` | Unprotected | List MoA projects | Optional query: `parentStructureId` |
| `POST` | `/moa-projects` | Unprotected | Create a project and coordinator account | JSON: `parentStructureId`, `projectName`, `coordinatorName`, `email`, `phone`, `password` |
| `PUT` | `/moa-projects/:id` | Unprotected | Update a project/coordinator | Same JSON fields; `password` may be optional |
| `DELETE` | `/moa-projects/:id` | Unprotected | Delete a project when not in use | Path: `id` |
| `GET` | `/affiliate-institutions` | Unprotected | List affiliate institutions | None |
| `POST` | `/affiliate-institutions` | Unprotected | Create an affiliate institution and general director account | JSON: `organizationName`, `generalDirectorName`, `email`, `phone`, `password` |
| `PUT` | `/affiliate-institutions/:id` | Unprotected | Update an affiliate institution/general director | Same JSON fields; `password` may be optional |
| `DELETE` | `/affiliate-institutions/:id` | Unprotected | Delete an affiliate institution | Path: `id` |

## Notifications

| Method | Endpoint | Current access | Purpose | Main input |
|---|---|---|---|---|
| `GET` | `/notifications` | Unprotected | List notifications for an email address | Query: `email` |
| `PUT` | `/notifications/:id/read` | Unprotected | Mark one notification as read | Path: `id` |
| `PUT` | `/notifications/read-all/:email` | Unprotected | Mark all notifications for an email as read | Path: `email` |

## Common Responses

- Success responses are JSON except the two PDF routes, which return PDF content.
- Validation failures generally return `400 Bad Request` with `{ "error": "..." }`.
- Authentication/authorization failures use `401 Unauthorized` or `403 Forbidden`.
- Missing records generally return `404 Not Found`.
- Duplicate account, structure, or overlapping travel conflicts may return `409 Conflict`.
- Unexpected server/database errors generally return `500 Internal Server Error`.

## Recommended Integration Procedure

1. Agree on exactly which FTMS data/functions the requesting system needs.
2. Do not provide ordinary FTMS user credentials or a production database account.
3. Add a dedicated integration identity with narrowly scoped permissions.
4. Protect all non-public endpoints with JWT/API-client authentication and role/scope checks.
5. Expose only required endpoints through a versioned API, preferably `/api/v1`.
6. Publish an OpenAPI specification with schemas, examples, error codes, and rate limits.
7. Test first in a non-production environment using non-sensitive data.
8. Record access in the audit trail and rotate/revoke integration credentials when required.

## Inventory Summary

- **60 API endpoints** under `/api`
- **6** authentication/account-access endpoints (including health)
- **11** travel/workflow/audit endpoints
- **13** approver/user-management endpoints
- **9** dashboard/report endpoints
- **2** PDF endpoints
- **16** organization-setting endpoints
- **3** notification endpoints

This catalogue reflects the route definitions in `backend/server.js` at the time it was generated. It is an implementation inventory, not yet a secured public API contract.
