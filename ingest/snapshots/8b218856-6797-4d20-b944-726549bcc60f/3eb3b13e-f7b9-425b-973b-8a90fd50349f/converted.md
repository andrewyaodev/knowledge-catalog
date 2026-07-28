# 1. Outliers - Knowledge Base

> Audience: New Modern Work analysts, operations leads, vendor managers, and anyone debugging why a case appears as an outlier in this report.
> Purpose: Document the report, semantic model, filters, recovered dataflow query, and operational logic so the report can be understood and investigated without reopening Power BI Desktop first.

---

## Table of Contents

1. [Business Context - What Is This Report?](#1-business-context---what-is-this-report)
2. [Key Business Concepts and Terminology](#2-key-business-concepts-and-terminology)
3. [Report and Infrastructure IDs](#3-report-and-infrastructure-ids)
4. [End-to-End Data Pipeline](#4-end-to-end-data-pipeline)
5. [Report Pages and How to Use Them](#5-report-pages-and-how-to-use-them)
6. [Semantic Model Schema](#6-semantic-model-schema)
7. [DAX Measures, Calculated Columns, and Implicit Metrics](#7-dax-measures-calculated-columns-and-implicit-metrics)
8. [Dataflow Query Structure](#8-dataflow-query-structure)
9. [SQL Logic - Source Query Deep Dive](#9-sql-logic---source-query-deep-dive)
10. [Output Query and M Code Logic](#10-output-query-and-m-code-logic)
11. [Data Flow Diagram](#11-data-flow-diagram)
12. [Refresh Strategy and Data Freshness](#12-refresh-strategy-and-data-freshness)
13. [Common Scenarios and How to Investigate](#13-common-scenarios-and-how-to-investigate)
14. [Metrics Quick Reference](#14-metrics-quick-reference)
15. [File Listing and Related Assets](#15-file-listing-and-related-assets)

---

## 1. Business Context - What Is This Report?

The **1. Outliers** report is a focused operational triage report for **open support cases that look abnormal enough to need attention**. It is not a broad KPI dashboard. Instead, it narrows the support backlog to cases that are still open, are not marked invalid, are not in RiskOps, and frequently have missing or `Unknown` company attribution.

The report is built to answer a practical question: **which open tickets are most likely to require manual intervention right now?**

### Primary business questions

1. Which open tickets are sitting idle for too long?
2. Which tickets are unassigned or effectively orphaned?
3. Which aged tickets are accumulating in specific queues, planning categories, or product families?
4. Are the same outlier patterns visible in both commercial and near-real-time slices?
5. Which queue or planning category should operations inspect first when unknown-company cases spike?

### Who uses this report

| Role | What they look at |
|---|---|
| Operations leads | Idle, unassigned, and aged case counts by queue and planning category |
| Queue managers | Which queues are holding the most abnormal open tickets |
| Vendor managers | Which unknown-company or partner cases are stuck and who owns them |
| Analysts | Field-level detail for each case, including queue, SAP path, planning category, age, and language |

### What makes a case an outlier here

The report-level filters make the intent very clear:

- `InvalidTicket = 0`
- `Case Status calc <> 'Closed'`
- `SAPPath_Current` does not contain `RiskOps`
- one report slice requires `SRClosedDateTime` to be blank
- `CompanyName` is blank or contains `Unknown`

So the report is effectively a **cleaned open-case exception list**, not a general support volume report.

---

## 2. Key Business Concepts and Terminology

| Term | Meaning in this report |
|---|---|
| Outlier | An open case that survives the report filters and appears abnormal enough to review |
| IdleDays | Number of idle days recorded on the ticket |
| IdleMinutes | Fine-grained idle duration in minutes |
| Request Age (Days) | Ticket age in days |
| PlanningCategory | Business planning classification used to group work |
| SAPPath / SAPPath_Current | Support Area Path used to classify product/technology routing |
| InvalidTicket | Filter flag used to exclude test or non-reportable cases |
| Case Status calc | The only calculated column in the model; normalizes status using `IdleSuppressTickets` |
| Unknown company | Cases where `CompanyName` is blank or contains `Unknown`; these are intentionally emphasized by the report |
| NRT | Near-real-time source from `UDPCommercial_NRT` |
| Commercial | Separate report-page slice using legacy `Outliers` table labels in metadata |
| UsersToDeliveryPartnersMapping | Alias-to-vendor lookup table loaded into the model |
| IdleSuppressTickets | SharePoint Excel import that overrides status for selected tickets |

---

## 3. Report and Infrastructure IDs

| Property | Value |
|---|---|
| Report Name | 1. Outliers |
| Workspace | MSS DnA COE Production |
| Workspace ID | `403BE4E3-3C5F-46D2-AE47-C11A6664CF05` |
| Report ID | `93b400bb-0f7d-4f21-94ce-0d34040abe41` |
| Semantic Model Name | 1. Outliers |
| Semantic Model ID | `03e72bd5-9605-42fd-aab0-38c4a4224fb6` |
| Last Modified | 2026-02-11T08:38:46Z |
| Main Dataflow | `bcf14322-eb61-443d-9211-deefc5806a13` entity `DfM Cases - Commercial_NRT` |
| Mapping Dataflow | `79159320-3d38-4bba-8aa9-650858f71b37` entity `UsersToDeliveryPartnersMapping` |
| NRT Database | `udpdatamartNRT.database.windows.net` / `UDPCommercial_NRT` |
| SharePoint Workbook | `closed_tickets_idleness_suppress_list_nrt 2.xlsx` |
| Report URL | [Open in Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/93b400bb-0f7d-4f21-94ce-0d34040abe41/d66bba67f68c962eaeb9?experience=power-bi) |

---

## 4. End-to-End Data Pipeline

```text
UDPCommercial_NRT SQL source
    |
    |  recovered upstream M query from Untitled-1
    |  file: dataflow-mcode/DfM Cases - Commercial_NRT.m
    v
Power Platform Dataflow
    dataflowId: bcf14322-eb61-443d-9211-deefc5806a13
    entity: DfM Cases - Commercial_NRT
    |
    v
Semantic model table
    DFM Cases - UDPCommercial_NRT

UsersToDeliveryPartnersMapping dataflow
    dataflowId: 79159320-3d38-4bba-8aa9-650858f71b37
    entity: UsersToDeliveryPartnersMapping
    |
    v
Semantic model lookup table
    UsersToDeliveryPartnersMapping

SharePoint workbook
    closed_tickets_idleness_suppress_list_nrt 2.xlsx
    |
    v
Semantic model helper table
    IdleSuppressTickets
    |
    v
Calculated column
    Case Status calc
    |
    v
Report filters and visuals
    6 pages / 15 visuals
```

---

## 5. Report Pages and How to Use Them

| # | Page | Purpose | Key visual pattern |
|---|---|---|---|
| 1 | Outliners (Idle) - DataFlow | Current idle outliers grouped by company and current queue | Pivot tables by `PlanningCategory`; detail table with ticket, supplier, owner, idle, age, queue |
| 2 | Outliners (Unassigned) - DataFlow | Unassigned or unowned outliers broken down by product family and SAP path | Pivot by `ProductFamily`, `productname`, `SAPPath_Current`; queue pivot; detail table |
| 3 | Outliners (Aged) - DataFlow | Older open cases that still match the outlier filters | Same structure as Idle page, but focused on aging patterns |
| 4 | Outliers - Commercial | Commercial slice of the outlier population | Company x planning category pivot plus detail table |
| 5 | Outliners - NRT | Near-real-time slice of the outlier population | Company x planning category pivot plus detail table |
| 6 | Outliers - by Queue | Queue-centered triage view | Queue x planning category pivot plus queue detail table |

### Important metadata note

The report metadata shows a naming mismatch:

- the semantic model inventory exposes one main business table: `DFM Cases - UDPCommercial_NRT`
- some report visuals still bind to legacy table labels: `Outliers` and `Outliers (2)`

Treat those page bindings as **legacy report-surface names** until the PBIX is inspected directly. For debugging the current semantic model, `DFM Cases - UDPCommercial_NRT` is the authoritative table name.

### Report-level filters that shape every page

| Filter | Effect |
|---|---|
| `InvalidTicket = 0` | Removes invalid/test rows |
| `Case Status calc <> 'Closed'` | Keeps the report focused on still-open work |
| `SAPPath_Current` not containing `RiskOps` | Excludes a routing path outside the report scope |
| `CompanyName` blank or containing `Unknown` | Narrows the report to attribution problems and ambiguous ownership |
| `SRClosedDateTime` blank on the NRT/legacy slice | Keeps the NRT page open-case only |

---

## 6. Semantic Model Schema

### Table inventory

| Table | Columns | Purpose |
|---|---|---|
| `DFM Cases - UDPCommercial_NRT` | 335 | Main fact-style case table powering every visual in the report |
| `UsersToDeliveryPartnersMapping` | 5 | Alias-to-vendor lookup table loaded into the model |
| `IdleSuppressTickets` | 4 | SharePoint-based helper table used only inside `Case Status calc` |
| 33 auto date tables | generated | Auto-created date dimensions for date/time fields |

### Main fact-table column groups

| Group | Representative fields |
|---|---|
| Identifiers | `ServiceRequestNumber`, `TicketNumber`, `RequestID`, `PartnerId` |
| Ownership | `EmployeeEmail`, `ManagerEmail`, `CurrentManager`, `CurrentQueue`, `InitialResponseQueue` |
| Time and aging | `CreateDateTime`, `AcknowledgeDateTime`, `CompletedDateTime`, `ClosedDateTime`, `IdleDays`, `IdleMinutes`, `Request Age (Days)` |
| Classification | `PlanningCategory`, `PlanningCategoryBusiness`, `ProductFamily`, `productname`, `SupportAreaName`, `SAPPath_Current` |
| Customer / tenant | `TenantId`, `TenantName`, `CustomerSegment`, `CompanyName`, `SupplierName`, `CustomerRegion` |
| Escalation and quality | `IsCritSit`, `FDRState`, `FWRState`, `CWT`, `CustomerWaitTime`, `InvalidTicket` |

### Relationship model

This semantic model is structurally simple:

1. There are **32 physical relationships**, all of them auto date relationships.
2. There is **no physical relationship** between `DFM Cases - UDPCommercial_NRT` and `UsersToDeliveryPartnersMapping`.
3. `IdleSuppressTickets` is also **not joined physically**; it is accessed through `LOOKUPVALUE` inside the calculated column.

This means the report depends much more on **filters, raw columns, and the single calculated status override** than on a rich star schema.

---

## 7. DAX Measures, Calculated Columns, and Implicit Metrics

### Explicit measures

There are **no explicit DAX measures** in this semantic model.

That is an important design choice: the report is primarily driven by **implicit counts in visuals** and by report/page filters rather than by curated measure logic.

### Calculated columns

Only one calculated column exists:

| Column | Expression purpose | Why it matters |
|---|---|---|
| `Case Status calc` | If `CompletedDateTime` is blank, check `IdleSuppressTickets` for an override state; otherwise keep `[Case Status]` | This is the filter field that keeps closed or suppressed tickets from showing incorrectly as active outliers |

Expression:

```dax
if(
    ISBLANK([CompletedDateTime]),
    if(
        ISBLANK(LOOKUPVALUE(IdleSuppressTickets[ServiceRequestState], IdleSuppressTickets[SRNumber], [TicketNumber])),
        [Case Status],
        LOOKUPVALUE(IdleSuppressTickets[ServiceRequestState], IdleSuppressTickets[SRNumber], [TicketNumber])
    ),
    [Case Status]
)
```

### Implicit metrics used by the report

| Page pattern | Implicit metric |
|---|---|
| DataFlow pages | `count('DFM Cases - UDPCommercial_NRT'[TicketNumber])` |
| Commercial page | `count('Outliers'[ServiceRequestNumber])` |
| NRT page | `count('Outliers (2)'[SRNumber])` |
| Queue page | count of cases grouped by `QueueName` and `PlanningCategory` |

---

## 8. Dataflow Query Structure

### Files in this KB

| File | Role |
|---|---|
| `dataflow-mcode/DfM Cases - Commercial_NRT.m` | Recovered upstream query from `Untitled-1`; contains the real SQL and downstream M transforms |
| `dataflow-mcode/DFM Cases - UDPCommercial_NRT.m` | Semantic-model partition loader that reads the `bcf14322...` dataflow entity |
| `dataflow-mcode/UsersToDeliveryPartnersMapping.m` | Direct dataflow loader for alias-to-vendor mapping |
| `dataflow-mcode/IdleSuppressTickets.m` | SharePoint workbook query used by the status override logic |

### Query dependency chain

```text
Days / EndDate parameters
        |
        v
DfM Cases - Commercial_NRT
        |
        v
DFM Cases - UDPCommercial_NRT model partition
        |
        v
Report visuals

IdleSuppressTickets
        |
        v
Case Status calc
        |
        v
Report-level open-case filter
```

### Parameter note

The recovered `Untitled-1` query references two dataflow parameters:

- `Days`
- `EndDate`

The parameter definitions were not present in the recovered untitled backup itself, so they are documented here but not materialized as separate `.m` files.

---

## 9. SQL Logic - Source Query Deep Dive

### What the main source query does

The recovered `DfM Cases - Commercial_NRT` query reads from `UDPCommercial_NRT` and builds a wide operational case record by:

1. starting from `dbo.vwFactSR`
2. enriching with queue, planning category, employee, tenant, product, service offering, geography, staffing, and critsit lookups
3. deriving exception flags such as test case, partner, strategic, staffing type, and invalid ticket
4. carrying many operational timestamps so the report can pivot by queue, age, and planning category

<details>
<summary><b>CTE flow</b></summary>

| CTE | Purpose |
|---|---|
| `SREVENTSummary` | Aggregates transfer and email-event facts per SR, including transfer count, first owner, theme, and last email datetime |
| `EmailEvents` | Pulls the most recent inbound and outbound email timestamps per SR |

</details>

<details>
<summary><b>FROM and JOIN tree</b></summary>

Main fact table:

- `dbo.vwFactSR as A`

Major enrichment joins:

- `vwDimSRResponse`
- `vwDimLanguage`
- `vwDimGeography`
- `vwDimPlanningCategory`
- `vwDimSupportAreaPath`
- `vwDimSupportArea`
- `vwDimServiceOfferingMaster`
- three queue joins for initial, previous, and current queue
- `vwBridgeSRTpid` and `vwDimCalc` for TPID and account metadata
- `vwDimPESProduct`
- `vwDimEmployee`, `vwDimEmployeeCompany`, `vwDimStaffingResourceType`, `vwDimFunctionHierarchy`
- `vwDimsrCustomerDetail` and multiple tenant joins
- `vwBridgeNativeAgentEmployee`
- `vwFactCritsitSR`
- the two CTEs for transfer/email summarization

</details>

<details>
<summary><b>WHERE clause and business filters</b></summary>

- `DataSourceKey = 203`
- `IsPurged <> 1`
- SR type limited to operational incident-style records
- in-scope if `IsM365SR = 1`, if planning category business is Modern Work / SCIM / MSS, or if current queue is one of the partner-center queues hardcoded in the query
- closed date inside the parameterized date window, or still open

These filters explain why the report behaves like an **active operational exception monitor** instead of a full historical archive.

</details>

<details>
<summary><b>Why this matters</b></summary>

The outlier report is not assembling a small derived mart after the fact. It is selecting from a wide operational case extract where most of the required columns already exist in the source query. That means investigation usually starts with:

1. source-query filters,
2. model filter fields such as `InvalidTicket` and `Case Status calc`,
3. then visual bindings.

</details>

<details>
<summary><b>Full query location</b></summary>

The full recovered M wrapper and embedded SQL are preserved in:

- `dataflow-mcode/DfM Cases - Commercial_NRT.m`

That file is the authoritative reference for the source logic used to build this KB.

</details>

---

## 10. Output Query and M Code Logic

After the SQL block returns rows, the M query performs several important cleanup steps.

| Step | What it does | Why it matters |
|---|---|---|
| Type conversions | Re-types dozens of datetime, text, integer, and logical columns | Prevents model import issues and normalizes mixed source typing |
| Rename `createdatetime` to `CreateDateTime` | Standardizes the primary case creation column | This is the field used by one of the auto date relationships |
| `Table.Distinct` on `TicketNumber` | Removes duplicate ticket rows | Prevents double-counting in implicit visual measures |
| Rename `SupportAreaName (initial)` to `SupportAreaName (current)` | Aligns naming to the current queue/area view | Makes page detail tables easier to read |
| Add `report refresh cases` | Stamps local refresh time | Gives a report-level freshness hint inside the table |
| Rename `InitialQueue` to `InitialResponseQueue` | Clarifies queue meaning | Avoids ambiguity with `CurrentQueue` |
| Rename `IsM365SR` and `iscubeflag` to suffixed copies | Preserves alternate field variants in the imported table | Signals the query evolved over time and retained old/new columns side by side |

### Other M queries in scope

- `UsersToDeliveryPartnersMapping.m` is a straight dataflow entity load with no added transformations.
- `IdleSuppressTickets.m` imports an Excel table, adds an index, types `ClosedDateTime` and `SRNumber`, and de-duplicates by `SRNumber`.

---

## 11. Data Flow Diagram

```text
                    +-----------------------------+
                    | UDPCommercial_NRT SQL source|
                    | dbo.vwFactSR + many joins   |
                    +-------------+---------------+
                                  |
                                  v
              +-------------------------------------------+
              | DfM Cases - Commercial_NRT (recovered M)  |
              | parameter-driven date window              |
              | type normalization + dedup                |
              +-------------------+-----------------------+
                                  |
                                  v
              +-------------------------------------------+
              | Dataflow entity: DfM Cases - Commercial_  |
              | NRT (bcf14322...)                         |
              +-------------------+-----------------------+
                                  |
                                  v
              +-------------------------------------------+
              | Semantic model: DFM Cases - UDPCommercial |
              | _NRT                                       |
              +-------------------+-----------------------+
                                  |
        +-------------------------+-----------------------+
        |                                                 |
        v                                                 v
UsersToDeliveryPartnersMapping                    IdleSuppressTickets
dataflow loader                                   SharePoint Excel loader
                                                  |
                                                  v
                                           Case Status calc
                                                  |
                                                  v
                                           Report filters
                                                  |
                                                  v
                                            6 report pages
```

---

## 12. Refresh Strategy and Data Freshness

What is verified from the recovered query and model:

1. The primary source is the **NRT database**, so the report is designed for operational recency.
2. The query uses **parameterized date-window logic** via `Days` and `EndDate`.
3. The table carries both `Last Refresh UTC` and an added `report refresh cases` field.

What is **not** verified from the available metadata:

- the actual Power BI service refresh schedule
- whether any upstream dataflow refresh dependencies delay the report

Operationally, treat this report as a **near-real-time exception monitor** rather than a month-end historical report.

---

## 13. Common Scenarios and How to Investigate

### Scenario 1 - A case looks closed elsewhere but still appears here

Check:

1. `CompletedDateTime`
2. `Case Status`
3. `Case Status calc`
4. matching row in `IdleSuppressTickets`

The report uses `Case Status calc`, not the raw source status alone.

### Scenario 2 - A ticket is missing from the outlier report

Check whether it was filtered out by one of these conditions:

1. `InvalidTicket <> 0`
2. `Case Status calc = 'Closed'`
3. `SAPPath_Current` contains `RiskOps`
4. `CompanyName` is populated with a non-unknown company
5. date window defined by `Days` and `EndDate`

### Scenario 3 - Unknown-company volume suddenly spikes

Inspect these columns in the detail tables:

1. `CompanyName`
2. `SupplierName`
3. `PlanningCategory`
4. `CurrentQueue`
5. `SAPPath_Current`

This usually indicates a routing or attribution problem rather than a measure issue, because the report has no explicit measures.

### Scenario 4 - Commercial and NRT pages do not line up

Use the metadata note in section 5. Some report pages still reference legacy table names `Outliers` and `Outliers (2)`, while the semantic model inventory exposes `DFM Cases - UDPCommercial_NRT`. Validate whether the discrepancy is naming-only or reflects separate source logic in the PBIX.

### Scenario 5 - A queue appears overloaded

Start on **Outliers - by Queue**, then move to the detail table and inspect:

1. `QueueName` / `CurrentQueue`
2. `PlanningCategory`
3. `Request Age (Days)`
4. `IdleDays`
5. `ProductFamily` and `SAPPath_Current`

### Scenario 6 - You need to explain why a row qualifies as an outlier

Walk the chain in this order:

1. source row in `DFM Cases - UDPCommercial_NRT`
2. `InvalidTicket`
3. `Case Status calc`
4. `CompanyName`
5. report-level filters
6. visual aggregation (`count(...)`)

---

## 14. Metrics Quick Reference

| Page | Aggregation | What the user sees |
|---|---|---|
| Idle DataFlow | `count(TicketNumber)` | Open idle outliers by company, queue, and planning category |
| Unassigned DataFlow | `count(TicketNumber)` | Unassigned outliers by product family, product, SAP path, and queue |
| Aged DataFlow | `count(TicketNumber)` | Older outlier backlog by company and planning category |
| Commercial | `count(ServiceRequestNumber)` | Commercial outlier slice |
| NRT | `count(SRNumber)` | Near-real-time outlier slice |
| By Queue | `count(ServiceRequestNumber)` | Queue-centered exception volume |

Supporting detail fields that appear repeatedly across tables:

- `TicketNumber` / `ServiceRequestNumber`
- `CompanyName`
- `EmployeeEmail`
- `ManagerEmail` / `CurrentManagerEmail`
- `IdleDays`
- `Request Age (Days)` or `SRAge`
- `CurrentQueue` / `QueueName`
- `PlanningCategory`
- `ProductFamily`
- `SAPPath_Current` or `SAPPath`

---

## 15. File Listing and Related Assets

| File | Purpose |
|---|---|
| `README.md` | Main report documentation |
| `model/report-info.tsv` | Report IDs, source pattern, and high-level counts |
| `model/tables.tsv` | Business-table inventory and source mapping |
| `model/measures.tsv` | Empty by design because the model has no explicit measures |
| `model/calculated-columns.tsv` | The single calculated column used by the report |
| `model/relationships.tsv` | Auto date relationship inventory |
| `model/source-registry.md` | Source lineage and report-level filters |
| `model/report/pages.tsv` | Page inventory |
| `model/report/visuals.tsv` | Visual-level binding inventory |
| `dataflow-mcode/DfM Cases - Commercial_NRT.m` | Recovered upstream query from `Untitled-1` |
| `dataflow-mcode/DFM Cases - UDPCommercial_NRT.m` | Dataflow entity loader used by the semantic model |
| `dataflow-mcode/UsersToDeliveryPartnersMapping.m` | Alias-to-vendor lookup loader |
| `dataflow-mcode/IdleSuppressTickets.m` | SharePoint workbook import used by the status override |

### Related investigation starting points

1. Start with `Case Status calc` if a row appears or disappears unexpectedly.
2. Start with `CurrentQueue`, `PlanningCategory`, and `CompanyName` if the issue is operational triage.
3. Start with `dataflow-mcode/DfM Cases - Commercial_NRT.m` if the issue looks upstream and source-related.