# 1. FTE Dashboard - Complete Data & Report Documentation

> **Audience:** Modern Work leadership, operations analysts, and support performance reviewers  
> **Purpose:** Everything needed to understand the FTE Dashboard report, its SQL-backed semantic model, the business meaning of its metrics, and how to investigate discrepancies page by page.

---

## Table of Contents

1. [Business Context - What Is This Report?](#1-business-context---what-is-this-report)
2. [Key Business Concepts & Terminology](#2-key-business-concepts--terminology)
3. [Report & Infrastructure IDs](#3-report--infrastructure-ids)
4. [End-to-End Data Pipeline](#4-end-to-end-data-pipeline)
5. [Report Pages & How to Use Them](#5-report-pages--how-to-use-them)
6. [Semantic Model Schema](#6-semantic-model-schema)
7. [Report Metrics, DAX Measures & Calculated Columns](#7-report-metrics-dax-measures--calculated-columns)
8. [Source Query Structure (No Power BI Dataflow)](#8-source-query-structure-no-power-bi-dataflow)
9. [Complete SQL Logic - Source Query](#9-complete-sql-logic---source-query)
10. [Output Query / M-Code Logic](#10-output-query--m-code-logic)
11. [Data Flow Diagram](#11-data-flow-diagram)
12. [Refresh Strategy & Data Freshness](#12-refresh-strategy--data-freshness)
13. [Common Scenarios & How to Investigate](#13-common-scenarios--how-to-investigate)
14. [Key Metrics Quick Reference](#14-key-metrics-quick-reference)
15. [File Listing & Related Assets](#15-file-listing--related-assets)

---

## 1. Business Context - What Is This Report?

The **1. FTE Dashboard** report tracks ticket and collaboration performance for a Microsoft support leadership slice. At the data-source level, it pulls employees in the reporting chain where `EmployeeLevel6ManagerEmail = 'lisinaco'`, restricts them to `Regular` staffing resources, then combines both **ticket** work and **collaboration** work into a single operational fact table.

This report is used to answer practical leadership questions such as:

- How many tickets and collaborations did each manager and employee handle?
- What are the response and quality outcomes for those work items?
- How do proactive collaborations compare with reactive collaborations?
- Which planning categories and segments are driving the work mix?
- Which agents look strongest on the filtered “Top Performers” slice?

### Why this matters

- **Leadership reporting:** The report is organized around manager and employee rollups, including special LT views and a top-performer slice.
- **Quality tracking:** It blends volume metrics with quality metrics such as `CSATScore`, `CVR`, `SRR`, `IsIRMet`, and `DTC`.
- **Work-type comparison:** It separates tickets from collaborations and also splits collaborations into **Reactive** and **Proactive** using calculated logic.
- **Operational slicing:** It adds strategic/unified flags, planning-category business, and segment groupings so leaders can compare like-for-like workloads.

### Important implementation notes

- **Primary source is embedded SQL, not a Power BI dataflow.** The main table is loaded through an embedded `Sql.Database(..., [Query=...])` partition against `UDPCommercial`.
- **The query window is hardcoded to roughly 347 days.** Comments mention “one month at a time,” but the active SQL uses `DATEadd(day,-347,getdate())`.
- **The report population is scoped to Lisa’s org.** The employee seed comes from `vwDimEmployeeReportingsecure` filtered to `EmployeeLevel6ManagerEmail = 'lisinaco'`.
- **Collaborations are limited to `CollaborationTask`.** Anything outside that task type will never land in the semantic model.
- **Lineage is fully covered in this KB from warehouse SQL to report visuals.**

---

## 2. Key Business Concepts & Terminology

| Term | Definition |
|------|------------|
| **Ticket** | A support service request row from `vwFactSupportServiceRequest`. In the model these rows have `Type = 'Tickets'`. |
| **Collaboration** | A support collaboration task from `vwFactTask` where `TaskType = 'CollaborationTask'`. In the final model these rows have `Type = 'Collaborations'`. |
| **SRR** | A response/completion coverage measure. It divides rows that have either `Rating` or `IsResolved` populated by the ticket count in current context. |
| **CVR** | Calculated as resolved-yes rows divided by nonblank `IsResolved` rows in context. |
| **CSATScore** | Survey satisfaction score coming from `vwFactSurvey`, used heavily on the CSAT & SRR page. |
| **DTC** | Days to close. Ticket rows use `sr.DaysToClose`; collaboration rows use `DATEDIFF(DAY, ft.CreatedTime, ClosedTime)`. |
| **IPD** | Items per day. In this model it is a productivity-style measure using counts, working days, and distinct employees. |
| **IsIRMet** | Source field indicating whether the item met the IR target; surfaced as both raw field and ratio measures. |
| **IsEverestReview** | Calculated flag that identifies proactive collaboration items where `CreatedBy = EmployeeEmail` on collaboration rows. |
| **Type_2** | Calculated business classification: `Proactive Collaboration`, `Reactive Collaboration`, or `Tickets`. |
| **Segment** | Calculated grouping based on `PCY` or `PlanningCategoryBusiness`, returning values like `Premier`, `SCIM`, `Concierge`, `Enterprise`, `Partner`, or `Other`. |
| **IsUnified** | Boolean flag derived from `ServiceOfferingLevel1 = 'Enterprise Support'`. |
| **IsStrategicOrUnified** | Boolean flag that combines the source `IsS500` strategic flag with `IsUnified`. |
| **Planning Category Business** | Higher-level business grouping used for LT pivots and page segmentation. |
| **ICMS** | Binary flag indicating whether the service request appears in `vwBridgeICMBugToSR`. |
| **Leader / AreaLeader** | Manager-chain fields used to scope and analyze the reporting population. |
| **NewTable** | A DAX-calculated manager/month summary table used by Overview and LT Overview visuals. |

---

## 3. Report & Infrastructure IDs

| Property | Value |
|----------|-------|
| **Report Name** | 1. FTE Dashboard |
| **Report ID** | `fcd66ad9-85a8-4459-8372-6f3e82ef8263` |
| **Workspace Name** | MSS DnA COE Production |
| **Workspace ID** | `403be4e3-3c5f-46d2-ae47-c11a6664cf05` |
| **Semantic Model Name** | 1. FTE Dashboard |
| **Semantic Model ID** | `c963f323-7a71-4cbf-9aef-076416a186a8` |
| **Last Modified** | 2026-01-22T10:06:12Z |
| **Report URL** | [Open Report](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/fcd66ad9-85a8-4459-8372-6f3e82ef8263) |
| **Semantic Model URL** | [Open Semantic Model](https://app.powerbi.com/groups/403BE4E3-3C5F-46D2-AE47-C11A6664CF05/datasets/c963f323-7a71-4cbf-9aef-076416a186a8) |
| **Primary Server** | `udpsqlprod.database.windows.net` |
| **Primary Database** | `UDPCommercial` |
| **Source Pattern** | Direct SQL partition in semantic model |

---

## 4. End-to-End Data Pipeline

```text
UDPCommercial warehouse objects
  - vwFactSupportServiceRequest
  - vwFactTask
  - vwFactSurvey
  - multiple dimensional views
            │
            ▼
Semantic model partition: All MS Tickets & Collaborations
  - embedded SQL query in Sql.Database(..., [Query=...])
  - unions tickets + collaborations
  - joins survey and ICMS data
  - adds ReportRefresh in M
            │
            ▼
DAX helper tables
  - Year/Month (Closed)
  - NewTable
  - DistinctManagers
  - MS People
            │
            ▼
Report pages
  - CSAT & SRR
  - Overview
  - LT Overview
  - Top Performers
  - Page 1
```

### Pipeline interpretation

This report is a **direct semantic-model SQL pattern** rather than a Power BI dataflow pattern:

1. A warehouse query builds the main business grain.
2. Power Query M only adds a `ReportRefresh` timestamp after the SQL executes.
3. DAX then creates helper tables and derived business flags used by visuals.
4. The report applies page-level relative-date and business filters on top of the model.

---

## 5. Report Pages & How to Use Them

### Page Overview

| # | Page Name | Purpose | Default Filters |
|---|-----------|---------|-----------------|
| 1 | **CSAT & SRR** | Ticket-only quality trends by manager and employee across recent months | `Type = Tickets`; `ClosedDate` in last 6 months |
| 2 | **Overview** | Main mixed-detail page for tickets and collaborations, with separate reactive/proactive manager summaries | `ClosedDate` not null |
| 3 | **LT Overview** | Leadership-team page for last completed months under leader `makhadeer` | last 4 completed months; `Leader = makhadeer` |
| 4 | **Top Performers** | Narrow slice of strategic/unified O365 Commercial population under selected leaders | leader in `makhadeer`, `mineferu`, `stma`; `IsStrategicOrUnified = true`; `PlanningCategoryGroup = O365 Commercial`; `IsCubeFlag = true` |
| 5 | **Page 1** | Scratch/debug page containing a single employee email table | none |

### How the main pages are used

- **CSAT & SRR:** Compares `SRR` and average `CSATScore` over time by manager and employee. This is the cleanest starting point for satisfaction and response-rate questions.
- **Overview:** Mixes row-level tables with matrix-style summaries. It is the primary page for comparing tickets, reactive collaborations, and proactive collaborations at employee or manager level.
- **LT Overview:** Focuses on planning-category and segment summaries for a specific leader slice, including volume, people counts, and `IPD`.
- **Top Performers:** Acts like a leaderboard / targeted review page for a pre-filtered performance cohort.
- **Page 1:** Looks like a holding or debug page rather than a finished business page.

### Textbox cues from report authors

The metadata export captures these page textboxes:

- **Overview:** `Documentation`, `Feedback`, `Tickets`, `Reactive Collaborations`, `Team Overview`, `Proactive Collaborations`, `Individual Metrics`
- **LT Overview:** `Tickets Volume and Agents`, `Tickets - IPD and Agents`, `Reactive Collaborations Volumes and Agents`, `Proactive Collaborations Volumes and Agents`, `Proactive Collaborations IPD and Agents`, `Summary`, `Reactive Collaborations IPD and Agents`

These labels are useful because they confirm the intended business reading order of the page even when visual titles are not exported.

---

## 6. Semantic Model Schema

### 6.1 Business Tables

#### All MS Tickets & Collaborations

This is the main fact-style table and the core of the model.

| Column Group | Key Columns | What They Represent |
|--------------|-------------|---------------------|
| **Calendar** | `Year`, `Month`, `Day`, `ClosedDate`, `CreatedDateTime`, `Closed Year/Month`, `ReportRefresh` | Raw and derived time fields used for slicing and freshness checks |
| **Identity / Ownership** | `EmployeeEmail`, `CurrentManagerEmail`, `Leader`, `AreaLeader`, `CreatedBy` | Employee and manager hierarchy fields |
| **Work Classification** | `Type`, `Type_2`, `Segment`, `DataSourceName`, `PCY`, `PlanningCategoryBusiness`, `PlanningCategoryGroup`, `Technology`, `SupportAreaName`, `PesProductName`, `SAPPath` | What type of work it is, where it belongs organizationally, and what product/technology it covers |
| **Identifiers** | `TicketNumber`, `TaskNumber` | Ticket and collaboration identifiers |
| **Quality / Satisfaction** | `Rating`, `IsResolved`, `CSATScore`, `IsIRMet`, `Verbatim` | Satisfaction and resolution fields joined in from survey data |
| **Performance / Duration** | `DTC` | Days to close for both tickets and collaboration tasks |
| **Flags** | `ICMS`, `IsEverestReview`, `IsEdu`, `IsS500`, `IsStrategic`, `IsUnified`, `IsStrategicOrUnified`, `IsCubeFlag` | Business or inclusion flags used for filtering and analysis |
| **Service Offering** | `ServiceOfferingLevel1` | Used to derive unified-support logic |

#### NewTable

`NewTable` is a DAX-calculated summary table generated with `SUMMARIZE(...)` over the main fact table. It keeps manager/month/type slices and powers several Overview and LT Overview matrices. Key fields include:

- `CurrentManagerEmail`
- `Closed Year/Month`
- `ClosedDate`
- `Type`
- `Type_2`
- `Rating`
- `IsResolved`
- `IsIRMet`
- `DTC`
- `TaskNumber`
- `TicketNumber`
- `Counter`

#### Helper tables

| Table | Role |
|------|------|
| `Year/Month (Closed)` | Month grain helper table for period calculations like `FirstDayOfMonth`, `LastDayOrToday`, and `NetWorkDays` |
| `DistinctManagers` | Distinct manager list used for navigation/filtering |
| `MS People` | Helper table for Leader → CurrentManagerEmail → EmployeeEmail relationships |

### 6.2 Hidden Auto Date Tables

The semantic model also contains several `LocalDateTable_*` tables and a `DateTableTemplate_*` table. These are auto-generated date helpers and are intentionally excluded from the business artifact files, although they do participate in hidden relationships.

### 6.3 Relationships

| PK Table | PK Column | FK Table | FK Column | Why It Exists |
|----------|-----------|----------|-----------|---------------|
| Year/Month (Closed) | Closed Year/Month | All MS Tickets & Collaborations | Closed Year/Month | Supports month filtering against the main fact table |
| Year/Month (Closed) | Closed Year/Month | NewTable | Closed Year/Month | Applies month context to manager summary visuals |
| DistinctManagers | CurrentManagerEmail | All MS Tickets & Collaborations | CurrentManagerEmail | Allows manager-level filtering on detail table |
| DistinctManagers | CurrentManagerEmail | NewTable | CurrentManagerEmail | Allows manager-level filtering on summary table |
| MS People | CurrentManagerEmail | All MS Tickets & Collaborations | CurrentManagerEmail | Provides people-navigation context on the fact table |
| All MS Tickets & Collaborations | Closed Year/Month | NewTable | Closed Year/Month | Direct relationship between detail and manager summary slices |

---

## 7. Report Metrics, DAX Measures & Calculated Columns

The model contains **30 explicit measures** and **12 documented business calculated columns**. The exact DAX is stored in `model/measures.tsv` and `model/calculated-columns.tsv`. This section focuses on the ones that matter most for reading the report.

### 7.1 Core Explicit Measures

| Measure | Meaning | Main Usage |
|---------|---------|------------|
| **SRR** | Ratio of rows with either `Rating` or `IsResolved` populated over ticket count | Response / survey completeness on ticket pages |
| **CVR** | Ratio of `IsResolved = Yes` over nonblank `IsResolved` rows | Resolution conversion view |
| **IPD** | Ticket count divided by working days and distinct people | Productivity measure on ticket views |
| **IPD Collabs** | Collaboration task count divided by working days and distinct people | Productivity measure on collaboration views |
| **IsIRMet_Measure** | Share of nonblank `IsIRMet` rows that equal `Yes` | SLA-style quality signal |
| **Tickets Resolved** | Distinct ticket count where `Type = Tickets` | Volume metric |
| **Collaboration Resolved (Ticket)** | Distinct ticket count where `Type = Collaborations` | Collaboration coverage |
| **Collaboration Resolved (Task)** | Distinct task count where `Type = Collaborations` | Collaboration volume |
| **Total Surveys** | Count of ratings > 0 | Survey count |
| **Latest Date** | Max of `CreatedDateTime` and `ClosedDate` | Freshness and latest-activity checks |
| **SRR_Manager / CVR_Measure / IPD2** | Manager-level equivalents on `NewTable` | Overview and LT Overview matrices |

### 7.2 Utility / Technical Measures

These are important for implementation but less important for business interpretation:

- `RLS email`
- `RLS measure allias`
- `FirstDayOfPeriod`
- `LastDayOfPeriod`
- `TotalWorkingDays2`
- `Bellicon`
- `CountPeopleMeasure`
- `TotalWorkingDays4`

### 7.3 Calculated Columns That Drive Business Logic

| Table | Column | Purpose |
|-------|--------|---------|
| All MS Tickets & Collaborations | `Closed Year/Month` | Text month key used by relationships and period calculations |
| All MS Tickets & Collaborations | `IsEverestReview` | Flags proactive collaboration rows where creator and owner align |
| All MS Tickets & Collaborations | `Segment` | Buckets work into business segments like Premier, SCIM, Enterprise, and Partner |
| All MS Tickets & Collaborations | `Type_2` | Converts raw work into `Tickets`, `Reactive Collaboration`, or `Proactive Collaboration` |
| All MS Tickets & Collaborations | `IsUnified` | Flags Enterprise Support items |
| All MS Tickets & Collaborations | `IsStrategicOrUnified` | Combines strategic and unified filters for the Top Performers page |
| Year/Month (Closed) | `FirstDayOfMonth` / `LastDayOrToday` / `NetWorkDays` | Computes month boundaries and working-day counts |
| NewTable | `Counter` | Uses task number when present, otherwise ticket number |
| NewTable | `Type_2` | Mirrors the same proactive/reactive/ticket classification at summary-table grain |

### 7.4 Implicit Metrics Used Directly in Visuals

The report also relies heavily on implicit measures that only exist in visual bindings, including:

- `count(TaskNumber)`
- `count(TicketNumber)`
- `count(EmployeeEmail)`
- `countnonnull(TicketNumber)`
- `countnonnull(Rating)`
- `avg(Rating)`
- `avg(DTC)`
- `avg(CSATScore)`
- column-share ratios using `scopedeval(..., roleref([Columns]))` on LT Overview

These are not defined as explicit measures in the model, but they are real KPIs shown on report pages.

---

## 8. Source Query Structure (No Power BI Dataflow)

There is **no Power BI dataflow layer** exposed by the semantic model. Instead, the model is built from one direct SQL partition plus several DAX helper tables.

### 8.1 Direct SQL partition

- **Table:** `All MS Tickets & Collaborations`
- **Connector:** `Sql.Database("udpsqlprod.database.windows.net", "UDPCommercial", [Query="..."])`
- **Pattern:** one embedded SQL statement with CTEs and a final `UNION`
- **Purpose:** return a unified row set for both tickets and collaboration tasks, enriched with surveys and ICMS flags

### 8.2 DAX helper tables

| Table | Pattern | Purpose |
|------|---------|---------|
| `Year/Month (Closed)` | `SUMMARIZE(FILTER(...))` | Month grain lookup and date arithmetic |
| `NewTable` | `SUMMARIZE('All MS Tickets & Collaborations', ...)` | Manager/month summary for pivot visuals |
| `DistinctManagers` | `DISTINCT(...)` | Manager filter helper |
| `MS People` | `SUMMARIZE(...)` | People hierarchy helper |

### 8.3 Hidden auto date helpers

The report still has auto date tables behind the scenes, but they are implementation scaffolding rather than business tables.

---

## 9. Complete SQL Logic - Source Query

### Plain-English summary

The embedded SQL does four major things:

1. Builds a scoped employee population under Lisa’s org.
2. Pulls all relevant tickets for those employees from the support-request warehouse.
3. Pulls all collaboration tasks owned by those employees.
4. Joins survey fields and ICMS bridge data, then unions tickets and collaborations into one shared schema.

### Key findings from the SQL

- The data set is explicitly scoped to `DataSourceKey = 203`.
- Only `Regular` staffing resources are included.
- Ticket rows are restricted to the service-request types `Incident`, `Non-Incident`, `AzurePortalIntune`, and `Intune Photocopy`.
- Collaboration rows are restricted to `TaskType = 'CollaborationTask'`.
- The SQL comments mention monthly execution limits, but the live filter is a 347-day rolling window.

<details>
<summary>FROM and JOIN tree</summary>

```text
Employee scope
  vwDimEmployeeReportingsecure
    -> vwDimEmployeesecure
    -> vwDimEmployeeStaffingResourceType

Ticket branch
  vwFactSupportServiceRequest
    -> vwDimSupportServiceRequestDetail
    -> vwDimPlanningCategory
    -> vwDimPESProduct
    -> vwDimSupportArea
    -> vwDimQueue
    -> vwDimDataSource
    -> vwDimSupportAreaPath
    -> vwDimServiceOfferingMaster
    -> vwBridgeICMBugToSR
    -> vwFactSurvey (via SurveysTickets)

Collaboration branch
  vwFactTask
    -> vwDimTaskAttribute
    -> vwDimEmployeesecure (CreatedBy)
    -> vwDimPlanningCategory
    -> vwDimSupportAreaPath
    -> vwDimPESProduct
    -> vwBridgeICMBugToSR
    -> vwDimSupportServiceRequestDetail
    -> vwFactSupportServiceRequest
    -> vwDimServiceOfferingMaster
    -> vwFactSurvey (via SurveysCollabs)
```

</details>

<details>
<summary>WHERE clause and business filters</summary>

| Filter | Meaning |
|--------|---------|
| `EmployeeLevel6ManagerEmail = 'lisinaco'` | Scope the employee population to Lisa’s organization |
| `StaffingResourceTypeCategory = 'Regular'` | Exclude non-regular staffing-resource types |
| `sr.DataSourceKey = 203` | Restrict the ticket source to a specific warehouse data source |
| `ClosedDateTime >= @date1` with `@date1 = DATEadd(day,-347,getdate())` | Rolling data window |
| `sr.IsCubeFlag = 1` | Exclude records not valid for cube/reporting inclusion |
| `ServiceRequestType in (...)` | Restrict to supported request types |
| `TA.TaskType = 'CollaborationTask'` | Include only collaboration tasks in the task branch |
| `ft.ClosedTime >= @date1 or null` | Keep collaboration rows in the same rolling window |

</details>

<details>
<summary>CTE flow and notes</summary>

| CTE | Purpose |
|-----|---------|
| `AllUsers` | Seeds the reporting population from the employee reporting hierarchy |
| `AllUserswithKeys` | Converts reporting-scope employees into keys and emails needed for joins to facts |
| `AllTickets` | Pulls ticket rows and enriches them with planning-category, product, and service metadata |
| `Collaborations` | Pulls collaboration tasks and aligns columns with the ticket branch |
| `SurveysCollabs` | Pulls survey rows for collaboration-linked service requests |
| `SurveysTickets` | Pulls survey rows for ticket-linked service requests |
| `AllSurveys` | Combined survey helper CTE; final query uses branch-specific joins rather than this union directly |
```

</details>

<details>
<summary>Full SQL text</summary>

The verbatim SQL extracted from the semantic model partition is stored here:

- [sql/all-ms-tickets-and-collaborations.sql](sql/all-ms-tickets-and-collaborations.sql)

That file is the exact captured query text and should be treated as the authoritative source for SQL-level debugging.

</details>

---

## 10. Output Query / M-Code Logic

The Power Query M layer on top of the SQL is intentionally thin:

```powerquery
let
    Source = Sql.Database("udpsqlprod.database.windows.net", "UDPCommercial", [Query="...", CreateNavigationProperties=false, CommandTimeout=#duration(0, 0, 55, 0)]),
    #"Added Custom" = Table.AddColumn(Source, "ReportRefresh", each DateTime.LocalNow())
in
    #"Added Custom"
```

### What M changes after SQL

- Executes the embedded SQL against `UDPCommercial`
- Disables navigation-property creation
- Sets a 55-minute command timeout
- Adds a `ReportRefresh` column using the local refresh timestamp

### Why this matters

- Most business logic lives in **SQL + DAX**, not in Power Query transformations.
- The `ReportRefresh` column is the clearest model-side freshness marker once the dataset has refreshed.
- If values look stale, you should inspect refresh history and warehouse load timing rather than looking for complex M transformations.

---

## 11. Data Flow Diagram

```text
Employee Reporting Secure + Employee Secure + Staffing Type
                    │
                    ▼
          Scoped employee population
                    │
       ┌────────────┴────────────┐
       │                         │
       ▼                         ▼
vwFactSupportServiceRequest   vwFactTask
       │                         │
       ▼                         ▼
ticket enrichments            collaboration enrichments
       │                         │
       └────────────┬────────────┘
                    ▼
             survey / ICMS joins
                    ▼
      All MS Tickets & Collaborations fact table
                    │
      ┌─────────────┼─────────────┐
      ▼             ▼             ▼
Year/Month      DistinctManagers  MS People
      │
      ▼
   NewTable
      │
      ▼
  Power BI report visuals
```

---

## 12. Refresh Strategy & Data Freshness

### What determines freshness

- The SQL query uses a rolling window of roughly **347 days**.
- The model adds `ReportRefresh` at refresh time in M.
- The report pages then apply their own relative-date windows:
  - `CSAT & SRR`: last 6 months
  - `LT Overview`: last 4 completed months
  - `Top Performers`: filtered performance cohort, no explicit relative date exported beyond `ClosedDate` nonblank

### Practical freshness checks

1. Check the semantic-model refresh timestamp.
2. Check the latest value of `ReportRefresh` in the fact table.
3. Use the `Latest Date` measure to see the newest business date present.
4. If data still appears stale, validate warehouse load timing and semantic-model refresh schedule.

### Known freshness caveat

There is no additional pipeline dependency documented for this report in the current lineage. The source path is warehouse SQL -> semantic model -> report.

---

## 13. Common Scenarios & How to Investigate

1. **An employee is missing from the report.**
   Check whether the employee is under `EmployeeLevel6ManagerEmail = 'lisinaco'`, has `StaffingResourceTypeCategory = 'Regular'`, and has qualifying tickets or collaboration tasks within the rolling window.

2. **Ticket counts do not match a warehouse query someone ran separately.**
   Confirm they applied `DataSourceKey = 203`, `IsCubeFlag = 1`, the supported service-request types, and the same rolling date window.

3. **Collaboration totals look too low or too high.**
   Verify `TaskType = 'CollaborationTask'`, check the `Type` vs `Type_2` split, and determine whether the page is filtering `IsEverestReview` to reactive or proactive collaborations.

4. **IPD looks wrong.**
   Check the current date selection, the working-day measures (`Total Working Days`, `TotalWorkingDays4`), and whether the denominator is using distinct employees in the intended context.

5. **Top Performers numbers do not reconcile with Overview.**
   The Top Performers page applies a much narrower filter set: selected leaders only, `IsStrategicOrUnified = true`, `PlanningCategoryGroup = 'O365 Commercial'`, and `IsCubeFlag = true`.

6. **The data looks stale.**
  Inspect `ReportRefresh`, the `Latest Date` measure, and the semantic-model refresh schedule. Then validate warehouse load timing on `UDPCommercial`.

---

## 14. Key Metrics Quick Reference

| Metric | Definition | Used On |
|--------|------------|---------|
| **SRR** | Rows with `Rating` or `IsResolved` over ticket count | CSAT & SRR, Overview, manager pivots |
| **CVR** | `IsResolved = Yes` over nonblank `IsResolved` | Overview, manager pivots |
| **Average CSATScore** | Mean of joined survey CSAT score | CSAT & SRR |
| **Average Rating** | Mean of survey rating | Overview, LT Overview, Top Performers |
| **DTC** | Days to close | Overview, LT Overview |
| **IPD** | Ticket productivity per working day and employee | Overview, LT Overview, Top Performers |
| **IPD Collabs** | Collaboration productivity per working day and employee | Overview |
| **IsIRMet_Measure** | Share of rows with `IsIRMet = Yes` among populated values | Overview |
| **Tickets Resolved** | Distinct tickets where `Type = Tickets` | Top Performers |
| **Collaboration Resolved (Ticket)** | Distinct ticket count among collaboration rows | Top Performers |
| **Collaboration Resolved (Task)** | Distinct task count among collaboration rows | Top Performers |
| **Total Surveys** | Count of positive-rating records | Top Performers |

---

## 15. File Listing & Related Assets

| Path | Purpose |
|------|---------|
| `model/report-info.tsv` | Report/model/workspace IDs and source pattern |
| `model/tables.tsv` | Business table inventory and source classification |
| `model/measures.tsv` | Full explicit measure inventory with DAX |
| `model/calculated-columns.tsv` | Business calculated-column inventory |
| `model/relationships.tsv` | Core business relationships |
| `model/report/pages.tsv` | Page list and page filters |
| `model/report/visuals.tsv` | Visual bindings and visual-level filters |
| `model/source-registry.md` | Source mapping and dependency chain |
| `sql/all-ms-tickets-and-collaborations.sql` | Verbatim SQL extracted from the semantic model |

### Related local assets

- `1. FTE Dashboard.pbix` exists at the workspace root.
