# A.8 Testing and Quality Assurance

## A.8.1 Overview and Testing Strategy

The Inventory Management System (IMS) was verified through automated functional testing, performance testing and security-focused testing before release. Testing was performed at several levels so that defects could be detected as close as possible to where they were introduced.

The objectives of testing were:

1. To verify that every functional requirement of the IMS behaves as specified.
2. To confirm that the system responds acceptably under expected, peak and sudden user load.
3. To confirm that only authenticated and authorized users can access each module and that sensitive actions are recorded in the audit log.
4. To detect and correct defects before deployment, and to prevent previously fixed defects from recurring.

**Table A.8.1. Testing levels applied to the IMS**

| Testing level | Tool / framework | Scope |
| --- | --- | --- |
| Unit and integration testing | Vitest | Server actions, business rules, validation and database reads for each module |
| Component (user interface) testing | Vitest with React Testing Library | Forms, modals, tables, navigation and feedback messages |
| Visual regression testing | Playwright | Baseline screenshots of key screens compared against later builds |
| Performance testing | Grafana k6 | Load, stress and spike tests on read-only pages |
| Security testing | Vitest (access-control suites) | Sign-in handoff, route protection, module permissions and audit logging |
| Continuous integration | GitHub Actions | Automatic execution of build and tests on every change |

The system was tested against the modules defined in the functional requirements: Dashboard, Inventory, Resources and Suppliers, Orders and Procurement, Receiving, Production, Stock Transfer, Write-offs, Notifications, Audit Logs and Access Control.

## A.8.2 Test Environment

All tests were executed on a developer workstation against a local production build of the IMS. Configuration values such as database connection strings, session secrets and API keys were supplied through environment variables and are intentionally excluded from this document.

**Table A.8.2. Test environment specifications**

| Component | Specification |
| --- | --- |
| Operating system | Windows 11 Pro |
| Runtime | Node.js 24.12 |
| Application framework | Next.js 16.2 (App Router) with React 19.2 and TypeScript 5 |
| Database and ORM | PostgreSQL with Prisma ORM 5.22 |
| Unit and integration test runner | Vitest 4.1 with jsdom 26 |
| Component testing library | React Testing Library 16.3 |
| Visual regression testing | Playwright 1.65 (Chromium) |
| Performance testing | Grafana k6 (open source) |
| Continuous integration | GitHub Actions |
| Test accounts | Dedicated staff test accounts with role-specific module access; no production user accounts were used |

Test data consisted of sample items, suppliers, purchase orders and stock records created only for testing. Database-backed suites create a temporary PostgreSQL instance for each run and discard it afterwards, so tests never modify the live database.

## A.8.3 Test Cases and Requirements Traceability Matrix

Each test case below is traced to a functional (FR) or non-functional (NFR) requirement and to the automated test file that verifies it. All 26 representative test cases passed. The complete set of 1,817 passing automated tests is listed in the appendix.

> **Note to authors:** Replace the requirement IDs below with the exact IDs used in Chapter 3 (System Requirements) before submission.

**Table A.8.3. Requirements traceability matrix**

| TC ID | Req. ID | Module | Test case description | Expected result | Status | Test file |
| --- | --- | --- | --- | --- | --- | --- |
| TC-01 | FR-01 | Dashboard | Count active items per category | Categories listed with counts, largest first | Pass | dashboard-analytics.test.ts |
| TC-02 | FR-01 | Dashboard | Group orders for the last six months | Monthly totals oldest first; drafts and cancelled orders excluded | Pass | dashboard-analytics.test.ts |
| TC-03 | FR-02 | Inventory | Generate SKU codes | SKU follows PRODUCT-VARIANT-PACKAGING-WEIGHT format | Pass | sku-lot-format.test.ts |
| TC-04 | FR-02 | Inventory | Generate lot codes | Lot code follows CATEGORY-ITEM-YYMMDD-BATCH format | Pass | sku-lot-format.test.ts |
| TC-05 | FR-02 | Inventory | Save an inventory change that fails mid-transaction | No data saved and no audit event sent | Pass | inventory-actions.test.ts |
| TC-06 | FR-03 | Resources and Suppliers | Link a supplier to an item | Link recorded as created | Pass | resources-actions.test.ts |
| TC-07 | FR-03 | Resources and Suppliers | Submit an invalid item | Item rejected; no data written | Pass | resources-actions.test.ts |
| TC-08 | FR-04 | Orders and Procurement | Create a purchase requisition, order and delivery | Records saved under the signed-in user, not client-supplied names | Pass | orders-actions.test.ts |
| TC-09 | FR-04 | Orders and Procurement | Edit a requisition that is no longer a draft | Edit refused | Pass | orders-actions.test.ts |
| TC-10 | FR-04 | Orders and Procurement | Partially order an approved requisition (40 of 80 kg) | Requisition stays Approved until the full 80 kg is ordered | Pass | pr-lifecycle.test.ts |
| TC-11 | FR-04 | Orders and Procurement | Close a purchase requisition | Closes only after deliveries, receiving, QA and stock-in are complete | Pass | pr-lifecycle.test.ts |
| TC-12 | FR-05 | Receiving | Record stock-in from a delivery | Starting stock read from the database, not from the form | Pass | receiving-actions.test.ts |
| TC-13 | FR-05 | Receiving | Receive a record that does not exist | Request refused; no events produced | Pass | receiving-actions.test.ts |
| TC-14 | FR-06 | Production | Create a product without a variant | Warning shown; product still saved | Pass | production-actions.test.ts |
| TC-15 | FR-06 | Production | Submit a production request | Only Production approvers are notified | Pass | production-actions.test.ts |
| TC-16 | FR-07 | Stock Transfer | Schedule a transfer with booking proof | Proof saved as a file-storage reference | Pass | stock-transfer-actions.test.ts |
| TC-17 | FR-07 | Stock Transfer | Transfer fails and is rolled back | No audit event or notification sent | Pass | stock-transfer-actions.test.ts |
| TC-18 | FR-08 | Write-offs | Write off more than the available lot quantity (60 of 50) | Request rejected with validation message | Pass | write-off-validation.test.ts |
| TC-19 | FR-08 | Write-offs | Submit more than 5 items in one request | Request rejected | Pass | write-off-validation.test.ts |
| TC-20 | FR-08 | Write-offs | Enter decimal quantity for a count unit (pcs) | Only whole numbers accepted; weight units allow up to 3 decimals | Pass | write-off-validation.test.ts |
| TC-21 | FR-09 | Notifications | Notify staff holding a module | Only staff with that module receive it; the actor is excluded | Pass | notifications.test.ts |
| TC-22 | FR-10 | Audit Logs | Save an audit entry containing sensitive fields | Forbidden fields removed before storage | Pass | audit-actions.test.ts |
| TC-23 | FR-10 | Audit Logs | Submit an approval on behalf of another user | Action attributed to the signed-in staff; original requester kept | Pass | staff-attribution.test.ts |
| TC-24 | NFR-01 | Access Control | Open a module without permission | Access denied and the denial is audited | Pass | portal-route-guard.test.ts |
| TC-25 | NFR-01 | Access Control | Revoke a module from a staff member | Module removed from the sidebar on the next load | Pass | sidebar-access.test.ts |
| TC-26 | NFR-01 | Access Control | Sign in through the Portal | PKCE challenge matches the RFC 7636 S256 test vector | Pass | portal-pkce.test.ts |

## A.8.4 Automated Test Scripts and Continuous Integration

The IMS has 68 automated test files containing 1,862 test cases, plus one Playwright visual regression suite and three k6 performance scripts. Automated tests allow the full suite to be repeated after every change, which prevents fixed defects from returning (regression testing).

**Table A.8.4. Automated test assets**

| Test asset | Location | Count | Purpose |
| --- | --- | --- | --- |
| Unit, integration and component tests | tests/ | 68 files, 1,862 tests | Verify business rules, server actions and screens |
| Visual regression tests | e2e/visual-baseline.spec.ts | 14 screens × 3 widths × 2 themes | Detect unintended layout or styling changes |
| Performance scripts | tests/load/ | 3 scripts (load, stress, spike) | Measure response time and error rate under load |
| Test doubles | tests/fake-portal.ts, tests/shop-database.ts | 2 helpers | Simulate the Portal sign-in service and create a temporary database |

The visual regression suite captures 14 screens, including the Dashboard, Inventory, Goods Receiving, Production Quality, Stock Transfer and No Access pages, at 375 px (mobile), 768 px (tablet) and 1440 px (desktop) widths in light and dark themes. A build fails the comparison if any pixel differs from the approved baseline.

**Figure A.8.1. Sample automated test script (write-off quantity validation)**

```
it("rejects affected quantity exceeding available lot quantity", () => {
  const errors = validateSwoInput(
    { items: [{ itemType: "Raw Materials", itemId: 10,
        lots: [{ lotId: 101, quantity: 60, reason: "Expired",
                 disposition: "Disposal / Destruction" }] }] },
    sampleLotMap // lot 101 holds 50 kg
  );

  expect(hasAnySwoErrors(errors)).toBe(true);
  expect(errors.items[0].lots[0].quantity)
    .toContain("Exceeds available quantity (50 kg)");
});
```

The test supplies a write-off of 60 kg against a lot that holds only 50 kg and confirms that the system rejects it with a clear message.

### Continuous integration

A GitHub Actions workflow runs automatically on every push and pull request to the main, develop and feature branches. It performs the following steps:

1. Check out the source code.
2. Install dependencies.
3. Build the application for production.
4. Run the automated test suite.

A failed build or test run is reported on the commit, so the team can correct the change before it is merged. Credentials needed by the workflow are stored as encrypted GitHub repository secrets and never appear in the workflow files or logs.

## A.8.5 Test Execution Results

The final test run on 30 November 2026 completed with 1,817 tests passed and 0 failed. The remaining 45 tests in 6 files were not executed because they require a local PostgreSQL installation that was not available on the test workstation; these are not counted as passed.

**Table A.8.5. Overall test execution summary**

| Measure | Result |
| --- | --- |
| Test files | 68 |
| Test files passed | 62 |
| Test files not executed (environment) | 6 |
| Total test cases | 1,862 |
| Passed | 1,817 |
| Failed | 0 |
| Not executed | 45 |
| Pass rate of executed tests | 100% |
| Execution time | 26.4 seconds |

**Table A.8.6. Test results by module**

| Module | Test files | Passed | Failed |
| --- | --- | --- | --- |
| Production | 4 | 398 | 0 |
| Receiving | 3 | 262 | 0 |
| Orders and Procurement | 4 | 254 | 0 |
| Stock Transfer | 4 | 192 | 0 |
| Inventory | 5 | 188 | 0 |
| Resources and Suppliers | 3 | 182 | 0 |
| Access Control and Sign-in | 11 | 92 | 0 |
| File Storage | 5 | 78 | 0 |
| Shared User Interface | 8 | 46 | 0 |
| Notifications | 5 | 42 | 0 |
| Audit Logs | 4 | 35 | 0 |
| Dashboard | 2 | 31 | 0 |
| Write-offs | 2 | 11 | 0 |
| External Integration (POS) | 2 | 6 | 0 |
| **Total** | **62** | **1,817** | **0** |

**Table A.8.7. Test files not executed**

| Test file | Tests | Reason |
| --- | --- | --- |
| shop-stock.test.ts | 21 | Requires local PostgreSQL |
| shop-inventory.test.ts | 8 | Requires local PostgreSQL |
| stock-events.test.ts | 7 | Requires local PostgreSQL |
| storefront-catalog-reconcile.test.ts | 5 | Requires local PostgreSQL |
| shop-products.test.ts | 3 | Requires local PostgreSQL |
| stock-http-verifier.test.ts | 1 | Requires local PostgreSQL |

> **Note to authors:** Install PostgreSQL on the test machine and re-run the suite to execute these 45 tests, then update Tables A.8.5 to A.8.7. Attach a screenshot of the final terminal summary as Figure A.8.2.

## A.8.6 Bug Reports

Defects found during development and testing were logged, corrected and re-tested before release. Between May and November 2026, the project history records 173 changes made to correct defects. Table A.8.9 lists the most significant ones; all are resolved and covered by the automated test suite.

**Table A.8.8. Severity classification**

| Severity | Definition |
| --- | --- |
| Critical | Causes incorrect stock or financial data, data loss, or a security weakness |
| High | Blocks a user from completing a core task |
| Medium | A feature works incorrectly but a workaround exists |
| Low | Cosmetic or layout issue with no effect on data |

**Table A.8.9. Bug report log (newest first)**

| Bug ID | Date found | Module | Description | Severity | Resolution | Status |
| --- | --- | --- | --- | --- | --- | --- |
| BUG-15 | 2026-11-30 | External Integration (POS) | Connection settings for the POS integration were stored in source code instead of secure configuration | Critical | Moved to protected environment configuration; fallback values removed | Resolved |
| BUG-14 | 2026-11-29 | Receiving | Goods Receiving Note line items showed the wrong lot number | High | Lot number now read from the linked stock-in and inventory lot records | Resolved |
| BUG-13 | 2026-11-29 | Access Control | IMS Manager could not open Inbound Processing because the module was missing from the Portal | High | Module access granted to the Manager role pending Portal update | Resolved |
| BUG-12 | 2026-11-26 | Production | Deleting a finished product with zero stock failed because of linked shop stock lines | High | Linked lines are cleared before deletion | Resolved |
| BUG-11 | 2026-11-26 | Production | Stock updates sent to the online shop could be lost when the server finished responding early | Critical | Updates are now completed after the response using a guaranteed background step | Resolved |
| BUG-10 | 2026-11-25 | Receiving | Already-received deliveries still appeared in the GRN dropdown, allowing duplicate receiving | Critical | Received deliveries filtered out; completed GRNs locked | Resolved |
| BUG-09 | 2026-11-25 | Stock Transfer | Confirmation dialog inside the transfer modal could not be clicked | High | Modal replaced with the shared confirmation component | Resolved |
| BUG-08 | 2026-11-24 | Orders and Procurement | Confirmed purchase order quantity could exceed the quantity sent | Critical | Confirmed quantity capped at sent quantity; past dates blocked | Resolved |
| BUG-07 | 2026-11-24 | File Storage | Delivery attachments failed to load when the file service responded slowly | Medium | Timeout increased to 20 seconds and attachments loaded in batches | Resolved |
| BUG-06 | 2026-11-24 | Orders and Procurement | Purchase order items were not filtered by the selected supplier's catalog | Medium | Items filtered by supplier catalog | Resolved |
| BUG-05 | 2026-11-23 | Inventory | Duplicate header displayed on the stock write-off tab | Low | Duplicate header removed | Resolved |
| BUG-04 | 2026-11-20 | Production | Per-variant selling prices were lost and product photos did not display | High | File references resolved and prices restored | Resolved |
| BUG-03 | 2026-11-16 | Inventory | Expired lots could be recommended for production and stock transfers | Critical | Expired lots flagged and excluded from recommendations | Resolved |
| BUG-02 | 2026-11-16 | Write-offs | Approved write-offs did not deduct stock correctly | Critical | Stock deduction logic corrected | Resolved |
| BUG-01 | 2026-11-15 | Inventory | Stocked-in items disappeared from the active lot breakdown | High | Stocked-in items preserved and active lots displayed | Resolved |

Each resolved defect was re-tested by re-running the full automated suite (regression testing) before the change was accepted.

## A.8.7 Performance Testing (Load, Stress and Spike)

Performance tests run on 23 November 2026 showed that the IMS stayed available with 0% errors at 10 concurrent users, but response times exceeded the 3-second target and errors rose sharply above 25 concurrent users. The results identify response time and concurrency as the main areas for improvement.

### Method

The tests used Grafana k6 against a local production build of the IMS. Every test was read-only (HTTP GET requests only), so no records were created or changed. Each simulated user (virtual user, or VU) signed in with a test session and repeatedly opened the Main Dashboard, the Inventory page and the Purchase Order Records page. A request was counted as an error when it did not return HTTP 200 or when it was redirected to the Sign-in, No Access or Unavailable page.

**Table A.8.10. Performance test design**

| Test | Question answered | Load pattern | Duration |
| --- | --- | --- | --- |
| Load | Can the system handle the expected number of users? | Ramp to 10 VUs, hold, ramp down | 90 seconds |
| Stress | At what point does the system fail? | Steps of 10, 25, 50 and 100 VUs | About 4 minutes |
| Spike | Does it survive a sudden surge and recover? | 5 VUs, jump to 50 VUs, back to 5 VUs | 130 seconds |

The acceptance criteria were an error rate below 5% and a 95th-percentile (P95) response time below 3 seconds.

### Load test results

**Table A.8.11. Load test results (10 virtual users)**

| Metric | Result | Target | Verdict |
| --- | --- | --- | --- |
| Requests completed | 94 | — | — |
| Error rate | 0% | Below 5% | Pass |
| Average response time | 8.3 s | — | — |
| Median response time | 8.5 s | — | — |
| P95 response time | 18.5 s | Below 3 s | Fail |

### Stress test results

**Table A.8.12. Stress test results by load level**

| Virtual users | Average response time | P95 response time | Error rate |
| --- | --- | --- | --- |
| 10 | 12.0 s | 22.5 s | 0% |
| 25 | 17.2 s | 60.0 s (timeout) | 9.2% |
| 50 | 21.8 s | 60.0 s (timeout) | 49.1% |
| 100 | 5.4 s | 5.5 s | 99.5% |

The system served all requests correctly at 10 VUs and began to fail at 25 VUs, where some requests reached the 60-second timeout. At 100 VUs almost every request was rejected quickly, which explains the lower response time at that level. The observed capacity limit of the test build is therefore between 10 and 25 concurrent users.

### Spike test results

**Table A.8.13. Spike test results by phase**

| Phase | Virtual users | Average response time | P95 response time | Error rate |
| --- | --- | --- | --- | --- |
| Before spike | 5 | 9.5 s | 21.2 s | 25.0% (5 of 20 requests) |
| During spike | 50 | 14.0 s | 24.2 s | 1.0% |
| After spike | 5 | 9.2 s | 13.4 s | 2.4% |

The system remained available during the 10-fold surge and returned to its baseline response time after the load dropped. The high error rate before the spike comes from a small sample taken while the first sessions were starting.

### Interpretation and recommendations

The IMS met the error-rate criterion under expected load but did not meet the response-time criterion. The tests were run on a single workstation that also generated the load, with the database hosted remotely, so absolute response times are expected to be lower on the production server. The following improvements are recommended before scaling beyond the expected user count:

1. Cache the Portal module-permission check for 15 to 30 seconds instead of validating it on every page request.
2. Use a pooled database connection and review the database connection limit.
3. Add database indexes for the queries used by the Inventory and Purchase Order pages.
4. Repeat the load, stress and spike tests against the deployed production environment and update Tables A.8.11 to A.8.13.

> **Note to authors:** Attach the k6 HTML reports (load-report.html, stress-report.html and spike-report.html) as appendices. Crop any screenshot so that no session cookie value appears.

## A.8.8 Security Testing

All automated security tests passed: the IMS rejects unauthenticated and unauthorized access, ignores user identities supplied by the browser, and records sensitive actions in the audit log. A dependency scan found 15 known vulnerabilities in third-party packages, all of which have fixes available. Security testing covered access control, data integrity, audit logging, secure configuration and third-party dependencies.

In line with responsible disclosure, this section reports the security controls and the results only. It does not include credentials, configuration values, server addresses or step-by-step attack details.

### Security test cases

**Table A.8.14. Security test cases and results**

| TC ID | Security control | Test scenario | Expected result | Status |
| --- | --- | --- | --- | --- |
| SEC-01 | Authentication | Open any IMS page without a valid session | Redirected to sign-in; no data loaded | Pass |
| SEC-02 | Secure sign-in | Sign in through the central Portal using the PKCE handoff | Code challenge matches the RFC 7636 S256 standard; session cookie issued only after validation | Pass |
| SEC-03 | Authorization | Staff without a module opens that module's page | Access denied before any data loads; denial recorded | Pass |
| SEC-04 | Authorization | A module is revoked while the user is signed in | Access removed on the next request | Pass |
| SEC-05 | Authorization | Staff holding no IMS module signs in | Denied access to all modules | Pass |
| SEC-06 | Fail-safe behaviour | Portal permission service is unavailable | Access denied (fails closed) rather than granted | Pass |
| SEC-07 | Identity integrity | Browser sends a forged creator, approver or requester name | Ignored; the signed-in user is recorded instead | Pass |
| SEC-08 | Audit logging | Create, update, approve or delete a record | One audit event recorded only after the change is saved | Pass |
| SEC-09 | Audit data protection | Audit entry contains sensitive fields | Forbidden fields removed before storage; entry size limited | Pass |
| SEC-10 | Input validation | Submit invalid quantities, units or too many items | Request rejected; no data written | Pass |
| SEC-11 | File handling | Upload a delivery or production proof file | File sent directly to file storage; only a file reference is stored in the IMS | Pass |
| SEC-12 | Secure configuration | Review source code for embedded secrets | No credentials stored in source code (see BUG-15) | Pass |

These scenarios are verified by 127 automated tests in the Access Control, Sign-in and Audit Log suites (Table A.8.6).

### Dependency vulnerability scan

The third-party packages used by the IMS were scanned with npm audit on 30 November 2026. The scan checked 704 packages.

**Table A.8.15. Dependency scan results**

| Severity | Count | Fix available |
| --- | --- | --- |
| Critical | 1 | Yes |
| High | 3 | Yes |
| Moderate | 10 | Yes |
| Low | 1 | Yes |
| **Total** | **15** | **15** |

The critical finding is in the web application framework and is resolved by upgrading to its latest patch release. Most moderate findings are in development-only tools (code linting) that are not deployed to users. All packages with findings will be upgraded, and the full test suite re-run, before the final release.

> **Note to authors:** After upgrading the packages, re-run npm audit and update Table A.8.15. Optionally add an OWASP ZAP baseline scan of the deployed site and report its alert counts by risk level only.

## A.8.9 Summary and Conclusion

The IMS satisfied its functional and security requirements: all 1,817 executed automated tests passed and all 15 logged defects were resolved. Performance met the error-rate criterion under expected load but not the response-time criterion.

**Table A.8.16. Summary of testing outcomes**

| Testing area | Result | Verdict |
| --- | --- | --- |
| Functional testing | 1,817 of 1,817 executed tests passed; 45 not executed (environment) | Pass |
| Requirements traceability | 26 of 26 representative test cases passed | Pass |
| Defect resolution | 15 of 15 logged defects resolved and re-tested | Pass |
| Security testing | 12 of 12 security test cases passed | Pass |
| Dependency scan | 15 known package vulnerabilities, all with fixes available | Action required |
| Load testing (10 users) | 0% errors; P95 response time 18.5 s against a 3 s target | Partial |
| Stress and spike testing | Capacity limit of 10 to 25 concurrent users; recovered after spike | Partial |

Based on these results, the IMS is functionally ready for use by its intended users. The following actions remain before final release:

1. Upgrade the third-party packages identified in Table A.8.15 and re-run the test suite.
2. Execute the 45 database-dependent tests on a machine with PostgreSQL installed.
3. Apply the performance improvements in Section A.8.7 and repeat the performance tests on the production environment.
