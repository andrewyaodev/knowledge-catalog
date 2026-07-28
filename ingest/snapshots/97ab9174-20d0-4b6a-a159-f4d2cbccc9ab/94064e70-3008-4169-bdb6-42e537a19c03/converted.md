# 1. Quality Dashboard — Knowledge Base

> **Report:** 1. Quality Dashboard
> **Workspace:** MSS DnA COE Production
> **Last Modified:** 2026-02-12
> **Audience:** New team members, managers, and support leads tracking M365 CSS case quality

---

## Table of Contents

1. [Business Context — What Is This Report?](#1-business-context--what-is-this-report)
2. [Key Business Concepts & Terminology](#2-key-business-concepts--terminology)
3. [Report & Infrastructure IDs](#3-report--infrastructure-ids)
4. [End-to-End Data Pipeline](#4-end-to-end-data-pipeline)
5. [Report Pages & How to Use Them](#5-report-pages--how-to-use-them)
6. [Semantic Model Schema](#6-semantic-model-schema)
7. [Report Metrics, DAX Measures & Calculated Columns](#7-report-metrics-dax-measures--calculated-columns)
8. [Dataflow: Query Structure](#8-dataflow-query-structure)
9. [Complete SQL Logic — Source Queries](#9-complete-sql-logic--source-queries)
10. [Anti-Join & Output Queries — M Code Logic](#10-anti-join--output-queries--m-code-logic)
11. [Data Flow Diagram](#11-data-flow-diagram)
12. [Refresh Strategy & Data Freshness](#12-refresh-strategy--data-freshness)
13. [Common Scenarios & How to Investigate](#13-common-scenarios--how-to-investigate)
14. [Key Metrics Quick Reference](#14-key-metrics-quick-reference)
15. [File Listing & Related Assets](#15-file-listing--related-assets)

---

## 1. Business Context — What Is This Report?

The **Quality Dashboard** is the primary operational reporting tool for M365 CSS (Customer Service & Support) across Modern Work, SCIM, and MSS business units. It provides real-time visibility into support case health, engineer workload, escalation management, and service quality metrics.

### What business process does it track?

- **Support case lifecycle:** From creation through assignment, active work, escalation, and closure
- **Case quality indicators:** Idle cases, unassigned tickets, customer pending contact, case bouncing
- **Engineer workload:** Bin sizes (tickets per agent), capacity distribution, coverage gaps
- **Escalation management:** L1/L2 escalation aging, bug engagement, engineering escalation tracking
- **Operational health:** DAO (Dynamic Assignment Optimization) adherence, initial response compliance, closure trends

### Who uses it?

| Role | What They Look At |
|---|---|
| **Team Leads / Managers** | Manager View, idle cases, unassigned tickets, bin sizes per team |
| **Service Delivery Managers** | Synopsis, total backlog, days-to-clear, trend analysis |
| **Quality Analysts** | CVR rejects, CPC metrics, case bouncing patterns |
| **Operations / Shift Leads** | Critsits, unassigned AVA, pending closure, queue notifications |
| **Leadership** | Synopsis page, backlog trends, key KPI cards |

### Why does it matter?

This report drives daily operational decisions: which teams need help, which cases are stuck, where quality is degrading, and whether staffing is adequate. Cases shown here represent real customer issues — idle or unassigned tickets directly impact customer satisfaction.

---

## 2. Key Business Concepts & Terminology

| Term | Meaning |
|---|---|
| **SIPv2** | Service Improvement Platform v2 — the primary case data table (renamed from raw DfM data) |
| **DfM** | Dynamics for Microsoft — the CRM system where support cases originate |
| **NRT** | Near Real-Time — database with low-latency data (udpdatamartNRT) |
| **Commercial** | Production database with full historical data (udpsqlprod) |
| **DAO** | Dynamic Assignment Optimization — automated ticket routing to agents |
| **CPC** | Customer Pending Contact — working days since last customer email |
| **CWT** | Customer Wait Time — minutes from case creation to initial response |
| **FWR** | First Written Response — compliance metric for initial acknowledgment |
| **FDR** | First Delivery Response — compliance metric for first substantive response |
| **IR** | Initial Response — whether the IR SLA was met/missed |
| **CritSit** | Critical Situation — severity 1 / A cases requiring immediate attention |
| **PCY** | Planning Category — business classification of support areas |
| **SAP/SAPPath** | Support Area Path — hierarchical path identifying the technical area |
| **Bin Size** | Number of tickets assigned to a single agent |
| **Idle** | Days since last activity on a case (working days, excludes weekends) |
| **CVR** | Customer Verified Resolution — customer confirmation of fix |
| **ICM** | Incident Management — Microsoft's internal incident tracking system |
| **EG / IsEGEngaged** | Engineering Group — whether the case has a linked engineering bug |
| **PSFP** | Partner/Support for Partners flag |
| **Cube Flag / IsCubeFlag** | Indicates whether the ticket is included in official reporting cubes |
| **InvalidTicket** | Test/internal tickets filtered out (contoso, msft, test_ patterns) |
| **ALB** | Agent Line of Business — the LOB the assigned agent belongs to |
| **CompleteDateCalc** | Calculated column for normalized completion date logic |
| **RequestIDRankLatest** | Dedup rank — 1 = latest version of a ticket |

---

## 3. Report & Infrastructure IDs

| Property | Value |
|---|---|
| Report Name | 1. Quality Dashboard |
| Workspace | MSS DnA COE Production |
| Workspace ID | `403BE4E3-3C5F-46D2-AE47-C11A6664CF05` |
| Report ID | `6ad11bed-3aab-4d51-b79b-e36ed1c88fb8` |
| Semantic Model ID | `9a531448-21ab-4822-977c-2d48773f6b6f` |
| Report URL | [Open Report](https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/6ad11bed-3aab-4d51-b79b-e36ed1c88fb8/ReportSectione9476c1130f24569e499) |
| Dataflow 1 (NRT + Append) | `6bdb4305-6298-496c-aee0-d47943105883` |
| Dataflow 2 (Commercial) | `f79cabe2-37e0-4bce-9297-6391c2f464a1` |
| NRT Database | `udpdatamartNRT.database.windows.net` / `UDPCommercial_NRT` |
| Commercial Database | `udpsqlprod.database.windows.net` / `UDPCommercial` |
| Last Modified | 2026-02-12 |

---

## 4. End-to-End Data Pipeline

```
┌─────────────────────────┐    ┌─────────────────────────┐
│  udpdatamartNRT          │    │  udpsqlprod              │
│  UDPCommercial_NRT       │    │  UDPCommercial           │
│  (Near Real-Time)        │    │  (Production/Historical) │
│                          │    │                          │
│  vwFactSR + 15 JOINs    │    │  vwDimSupportSRDetail    │
│  + SREVENTSummary CTE   │    │  + vwFactSupportSR       │
│  + EmailEvents CTE      │    │  + Tickets CTE           │
│                          │    │  + Transfers CTE         │
│                          │    │  + EmailEvents CTE       │
└──────────┬──────────────┘    └──────────┬──────────────┘
           │                              │
           ▼                              ▼
    ┌──────────────┐              ┌──────────────────┐
    │  NRT Query   │              │  DfM-Cases-Comm  │
    │  (Dataflow   │              │  (Dataflow        │
    │   6bdb4305)  │              │   f79cabe2)       │
    └──────┬───────┘              └──────┬────────────┘
           │                             │
           │ ┌───────────────────────────┘
           │ │ DfM-Cases (reference)
           ▼ ▼
    ┌──────────────────────────────┐
    │  Append Query                │
    │  Table.Combine + Distinct    │
    │  Dedup on ServiceRequestNumber│
    │  Type casts + renames        │
    └──────────┬───────────────────┘
               │
               ▼
    ┌──────────────────────────────┐
    │  Semantic Model              │
    │  22 tables, 51 measures,     │
    │  250 calculated columns      │
    └──────────┬───────────────────┘
               │
               ▼
    ┌──────────────────────────────┐
    │  Report: Quality Dashboard   │
    │  42 pages, 200+ visuals      │
    └──────────────────────────────┘
```

---

## 5. Report Pages & How to Use Them

The report has **42 pages** organized by operational function:

### Core Operational Pages

| Page | Purpose | Default Filters |
|---|---|---|
| **Synopsis** | Executive summary — key KPIs at a glance | PCB = CSS MSS SBU, PCG = LSS_MW SMB Midmarket |
| **Manager View** | Per-manager ticket breakdown, bin sizes, idle/unassigned | Filtered to logged-in user's team |
| **Total Backlog** | Full backlog count with assigned vs unassigned split | Open cases, acknowledged |
| **Closures** | Recent closures — last 7 days volume, resolution patterns | CompletedDateTime in last 7 days |
| **Trend** | Time-series view of backlog, unassigned, and aged metrics | Uses TableTrend for 6-hour snapshots |

### Case Quality Pages

| Page | Purpose |
|---|---|
| **Idle Cases** | Cases idle > 2 working days with WaitingOnAgent status |
| **Aged Cases (>5 days)** | Cases open > 5 days — potential SLA risks |
| **Customer Pending Contact (> 2 days)** | Cases where last customer email > 2 working days ago |
| **CVR Rejects Resolution** | Cases where customer rejected the proposed resolution |
| **Pending Closure** | Cases in resolution-pending states but not yet closed |
| **Case Bouncing** | Cases transferred ≥ 3 times — quality/routing issues |
| **Case Bouncing (>=3)** | Variant with stricter transfer threshold |
| **Active Duplicate Cases** | Multiple open cases for same customer/issue |

### Assignment & Routing Pages

| Page | Purpose |
|---|---|
| **Unassigned Cases >3 days (SIPv2)** | Open cases without an assigned agent for 3+ days |
| **Total Unassigned Cases (SIPv2)** | All unassigned cases regardless of age |
| **Unassigned Transfers** | Cases unassigned after being transferred |
| **Unassigned AVA** | AVA (Automated Virtual Agent) cases awaiting assignment |
| **DAO Adherence** | % of cases routed via Dynamic Assignment Optimization |
| **No Bandwidth Engineers** | Engineers at or above capacity |

### Escalation Pages

| Page | Purpose |
|---|---|
| **Assistance** | L1/L2 escalation tracking — bins, aging, bug status |
| **Duplicate of Assistance** | Copy of Assistance page (likely for different default filters) |
| **L1 Aged Escalations** | L1 escalations older than threshold |
| **L2 Aged Escalations** | L2 escalations older than threshold |
| **Total Escalations** | All active escalations across both levels |
| **Total Unassigned Escalations** | Escalations without an assigned owner |
| **Engineering Escalations** | Cases with linked engineering bugs |

### Severity & Critical Pages

| Page | Purpose |
|---|---|
| **Critsits** | Critical situations (Sev 1/A) — real-time monitoring |
| **Customer Email After Closure** | Cases where customer responded after resolution |

### Utility / Lookup Pages

| Page | Purpose |
|---|---|
| **Top Cases** | Cases sorted by age/severity for quick triage |
| **Top Cases by Supplier** | Cases grouped by delivery partner |
| **Internal Users account** | Internal user lookup |
| **Queue Notification** | Queue-level status notifications |
| **LT Unassigned Reporting** | Leadership team unassigned reporting |
| **Spotty I / Spotty II** | Spotty (intermittent) issue tracking |
| **Team Checker** | Team-level health check |
| **OnPrem** | On-premises cases (filtered separately) |
| **OneCloud Usage** | Cloud usage metrics |
| **Cybot** | Automated tool (Cybot) engagement tracking |
| **Backlog AVA** | AVA backlog tracking |
| **Days to clear** | Estimated days to clear current backlog |
| **POD Hotspots** | Problem areas by POD/team |

---

## 6. Semantic Model Schema

### Primary Tables

| Table | Columns | Purpose |
|---|---|---|
| **SIPv2** | 177 | Main case data — combined NRT + Commercial tickets. 250 calculated columns for all business logic |
| **Assistance** | 58 | Escalation/assistance request data — L1/L2 escalations, bugs, collaboration tasks |
| **DfM Cases - Commercial_NRT** | 333 | Raw combined data before calculated columns (staging table) |
| **Partners** | (derived) | Agent/partner-level aggregations — bin sizes, ticket counts |
| **InternalPeople** | 23 | Internal employee lookup — managers, teams, LOBs |
| **UDP Commercial** | 17 | Supplementary commercial data |
| **DAO** | 8 | Dynamic Assignment Optimization tracking |
| **TableTrend** | 6 | Time-series snapshot data for trend charts (6-hour intervals) |

### Reference/Lookup Tables

| Table | Purpose |
|---|---|
| **Managers** | Manager email list for row-level security and filtering |
| **UsersToDeliveryPartnersMapping** | Maps user emails to delivery partner organizations |
| **TableSupplierManagersfor DfM** | Supplier-to-manager mapping |
| **OnPremTable** | OnPrem vs Cloud classification lookup |
| **CustomerRegionTable** | Customer region mapping |
| **TableLanguages** | Language reference |
| **StrategicTable** | Strategic account identification |
| **TableRegionMapping** | Region mapping reference |
| **OCV** | Open Customer Voice data |
| **All MS Collaborations** | Collaboration data across MS |
| **IdleSuppressTickets** | Tickets to suppress from idle calculations |

### Utility Tables

| Table | Purpose |
|---|---|
| **Refresh** | Report refresh timestamp |
| **CloseTicketsBug / ClosedTicketsBug 2** | Bug-linked closed ticket tracking |
| **ClosedTicketManual** | Manually closed tickets |
| **Missing CoPilot cases** | Cases missing from CoPilot |
| **Tablebk1 / tablebk2** | Bookmark/temp tables for trend calculations |
| **TableTrendQI** | QI (Quality Index) selector for trend visuals |
| **Sensors** | Visual sensor thresholds |
| **PremierTable** | Premier support identification |
| **PCMS v2 / PCMS Review History** | Case management system data |
| **Get Help** | Get Help integration data |

---

## 7. Report Metrics, DAX Measures & Calculated Columns

### Explicit DAX Measures (51 total)

#### Core Ticket Metrics (SIPv2 table)

| Measure | Expression | Purpose |
|---|---|---|
| **TicketCount** | `DISTINCTCOUNT(SIPv2[TicketNumber])` | Primary ticket count — basis for most KPIs |
| **NumTickets** | `DISTINCTCOUNT(SIPv2[TicketNumber])` | Alias of TicketCount |
| **Cases Last 24hrs** | `CALCULATE(DISTINCTCOUNT(...), DATEDIFF(AcknowledgeDateTime, NOW(), HOUR) <= 24)` | New cases in last 24 hours |
| **Created in Last 7 days** | `CALCULATE(DISTINCTCOUNT(...), DATEDIFF(CreateDate, NOW(), DAY) < 7)` | Weekly intake volume |
| **Completed in Last 7 days** | `CALCULATE(DISTINCTCOUNT(...), DATEDIFF(CompletedDateTime, NOW(), DAY) < 7, RequestIDRankLatest=1)` | Weekly completion volume |

#### Backlog & Capacity

| Measure | Expression | Purpose |
|---|---|---|
| **Backlog (without unassigned)** | Cases with no CompletedDate, Open status, Acknowledged, has agent assigned | Active workload (assigned cases) |
| **Unassigned** | Cases Open + Active/Acknowledged + no AcknowledgeDateTime + PartnerId = -1 | Cases without an assigned agent |
| **Unassigned Cases** | Same but with ALL() on Supplier/CurrentManager to ignore those filters | Cross-filter unassigned count |
| **Backlog (fraction of 7 days completed)** | `(Unassigned + Backlog) / Completed in Last 7 days` | How many weeks of work is current backlog |
| **backlog / ipd (Last 7 days)** | `(Unassigned + Backlog) / IPD` | Days to clear backlog at current completion rate |
| **IPD (Last 7 days Completed)** | `Completed in Last 7 days / (DISTINCTCOUNT weekdays - 1)` | Incoming Per Day — daily average completions |
| **Daily Diff** | `TicketCount - Closed on Day` | Net intake vs closure |

#### Engineer Workload

| Measure | Purpose |
|---|---|
| **Count of partners** | Distinct agents (PartnerId) |
| **Ticket Density** | Tickets per agent |
| **Average Bin (Tickets/Agents)** | Average bin size |
| **Average Engineer Bin Size** | Same calculation, SIPv2 scoped |
| **TicketNumber divided by Count of SEE** | Ticket-to-SEE ratio |
| **Average Agent Bin Size** (Partners table) | Sum(tickets) / distinct partners |

#### Quality Indicators

| Measure | Purpose |
|---|---|
| **Idle Tickets** | Cases idle > 2 days, acknowledged, not completed, not in certain callback statuses |
| **% Idle > 2 days** | Idle tickets / total eligible backlog (excl. "Waiting for product team", unknown supplier) |
| **CPC Measure** | Customer Pending Contact > 2 working days |
| **% CPC > 2 days** | CPC measure / total acknowledged, open cases |
| **% ticket reqid > 3** | % of cases transferred > 2 times (bouncing) |
| **IdleSensor** | Idle cases with specific agent/state conditions (for alerting) |

#### Escalations & Bugs

| Measure | Purpose |
|---|---|
| **Escalated Tickets** | Cases with AR Escalation Status = "Yes" |
| **Engineering Escalations** | Cases with BugID and no CompletedDateTime |
| **is with L1** | Cases at escalation level "1 (External)" |
| **is with L2** | Cases at escalation level "2 (Internal)" |
| **Not Escalated** | Cases with AR Escalation Status = "Not Escalated" |
| **% Bug** | Cases with BugID / total cases |

#### Assignment & Routing

| Measure | Purpose |
|---|---|
| **% DAO** | Cases assigned via DAO / (DAO + Direct Assignment) |
| **% DAO first assignment** | Same metric, explicit first-assignment scope |
| **% Direct Assignment** | Inverse of DAO — manually assigned cases |
| **Collabs** | Cases with collaboration tasks (CountOfCollaborations > 0) |

#### Assistance Table Measures

| Measure | Purpose |
|---|---|
| **Level 1 Avg Bin** | Avg L1 escalations per owner |
| **Level 2 Avg Bin** | Avg L2 escalations per owner |
| **% Escalations > 3 days** | L1 escalations aged > 3 days |
| **% Escalations > 10 days** | L2 escalations aged > 10 days |
| **Number of Bugs** | Distinct bug URLs |

#### Trend & QI Measures (TableTrend)

| Measure | Purpose |
|---|---|
| **bk2, bk3, bk4** | Backlog/Unassigned snapshots at -0.25, -0.5, -0.75 day offsets |
| **QI** | Quality Index — average of bk2/bk3/bk4 |
| **QI (max)** | Maximum across snapshots |
| **QI (min)** | Minimum across snapshots |
| **MaxDate** | Latest date in TableTrend |

#### Identity / Security

| Measure | Purpose |
|---|---|
| **Manager123** | Dynamic masking — shows agent email only to their manager or if external; shows "Internal" for Microsoft employees viewed by non-managers |
| **loggedinusermeasure** | Returns 1 if the logged-in user matches the CurrentManager — used for manager-view filtering |
| **Username 1** | Raw USERNAME() — current logged-in user |

### Calculated Columns — Key Categories (250 total, SIPv2 primary)

Calculated columns in the SIPv2 table implement the core business logic. Key categories:

#### Vendor & Supplier Identification

- **Vendor** — Extracted from SupplierName (e.g., text before "-")
- **SupplierName1** — Cleaned supplier name
- **Supplier** — Composite supplier identifier
- **NativeSupplierName** — Native (non-English) supplier name

#### Business Classification Flags

- **Is Modern Work Professional** — Whether the case belongs to MW Professional scope ("Yes", "Maybe (wrong ALB)", "No")
- **Is Modern Work Professional (Collabs)** — Collaboration-scoped MW flag
- **ExcludeClosedTickets (Bug)** — Bug exclusion flag
- **IsCritSit** — Binary critical situation flag (severity 1/A)
- **IsEveCritSit** — "Was ever a CritSit" flag
- **IsTestCase** — Test ticket identification (contoso, msft, mstest_ patterns)
- **InvalidTicket** — Non-cube or test tickets (0 = valid for reporting)

#### Scenario & Category Columns

- **Technology (List)** — Resolved technology name for display
- **Technology Groups** — Technology grouping
- **Concierge / Enterprise / ConciergeReqID** — Support area classification
- **SupportAreas** — CSS vs Non-CSS support area flag
- **Intune** — Intune-specific flag from SAPPath

#### Age & Time Calculations

- **Request Age (Days) (groups)** — Age bucketed into intervals
- **RequestAge (hours) (groups)** — Hourly age buckets
- **Working Days Intervals/Idle Cases** — Idle days in business-day intervals
- **Idle (working)** — Working-day idle calculation (excludes weekends)
- **CPC (working)** — Customer Pending Contact in working days
- **Last Contact (Days Intervals)** — Days since last customer contact, bucketed

#### Escalation & State

- **AR Escalation Status** — Assistance Request escalation status
- **Escalation Level** — L1/L2 escalation designation
- **InternalState calc** — Cleaned internal state for filtering
- **Case Status calc** — Normalized case status
- **State** / **Case Status** — Display-ready state values

#### Review & Quality Flags

- **ReviewIdle / ReviewAged / ReviewProactive** — Review type flags
- **Count of Idle Reviews / Count of Proactive Reviews** — Review counts
- **HasEverestReview** — Everest review system engagement
- **PG Bug / PG Bug old** — Product Group bug linkage

#### Identity & Display

- **Masked Agent Email** — Privacy-masked agent email for external display
- **SEE / SME** — Subject Expert Engineer / Subject Matter Expert identifiers
- **PartnerId** — Agent/partner identifier (EmployeeKey as varchar)

#### Transfer & Routing

- **TransferCount (inc reassignment)** — Total transfers including reassignments
- **DAO first Assignment** — Whether first assignment was via DAO ("DAO" / "Direct Assignment" / "Not DAO")
- **NoOfTransfers** — Transfer event count
- **SROwnerCount** — Number of distinct owners

### Implicit Measures (from visual bindings)

These are aggregations used directly in visuals, not defined as explicit measures:

| Implicit Measure | Used On |
|---|---|
| `count('Assistance'[CwsId])` | Assistance escalation counts |
| `sum('Assistance'[Bug])` | Bug counts in escalation views |
| `sum('Assistance'[Escalation Level])` | Escalation level aggregations |
| `sum('Assistance'[Escalation Age])` | Escalation age totals |
| `sum('SIPv2'[IdleDays])` | Idle days aggregation |
| `count('Partners'[AgentEmailMasked])` | Agent counts in Partner views |

---

## 8. Dataflow: Query Structure

### Parameters

| Parameter | Default | Purpose | Used By |
|---|---|---|---|
| **Days** | -2 (NRT) / variable (Commercial) | Lookback period in days | Both SQL queries — `DATEADD(DAY, @days, ...)` |
| **EndDate** | `getutcdate()` (NRT) / variable (Commercial) | End date for date range | Both SQL queries — `@startDate` |

### Source Queries

| Query | Database | DataSourceKey | Key Filter | M Code File |
|---|---|---|---|---|
| **NRT** | udpdatamartNRT / UDPCommercial_NRT | 203 | `SRLastModifiedDateTime >= DATEADD(DAY, @days, @startDate)` | NRT.m |
| **DfM-Cases-Commercial** | udpsqlprod / UDPCommercial | 203 | `ClosedDateTime >= DATEADD(DAY, @days, @startdate) OR ClosedDateTime IS NULL` | DfM-Cases-Commercial.m |

### Reference Query

| Query | Source | Purpose |
|---|---|---|
| **DfM-Cases** | Dataflow `f79cabe2` entity "DfM-Cases" | References the Commercial dataflow output |

### Output Query

| Query | Sources Combined | Dedup Method | Purpose |
|---|---|---|---|
| **Append** | NRT + DfM-Cases | `Table.Distinct` on `ServiceRequestNumber` | Combined, deduplicated case data |

---

## 9. Complete SQL Logic — Source Queries

### NRT Query (udpdatamartNRT.UDPCommercial_NRT)

**CTEs:**

| CTE | Purpose |
|---|---|
| **SREVENTSummary** | Aggregates SR events — transfer count, automated support flag, theme, initial owner, last email datetime |
| **EmailEvents** | Last inbound/outbound email timestamps per case |

**Main FROM + JOINs:**

```
dbo.vwFactSR AS A (nolock)                          -- Main fact table
├── LEFT JOIN vwDimSRResponse AS B                   -- Response metrics
├── LEFT JOIN vwDimlanguage AS g                     -- Language lookup
├── LEFT JOIN vwDimGeography AS geo                  -- Customer geography
├── LEFT JOIN vwDimPlanningCategory AS P             -- Planning category (PCB, PCG, PC)
├── LEFT JOIN vwDimSupportAreaPath sap               -- Support area path
├── LEFT JOIN vwDimSupportArea AS sa                 -- Support area name
├── LEFT JOIN vwDimServiceOfferingMaster AS so1      -- Service offering hierarchy
├── LEFT JOIN vwdimqueue AS q3                       -- Current queue
├── LEFT JOIN vwdimqueue AS q1                       -- Initial response queue
├── LEFT JOIN vwDimPESProduct pes                    -- PES product lookup
├── LEFT JOIN vwDimEmployee AS C1                    -- Current owner employee
├── LEFT JOIN vwDimEmployeeCompany ec                -- Employee company (supplier)
├── LEFT JOIN vwDimsrCustomerDetail srcd             -- Customer details
├── LEFT JOIN vwDimTenant AS TN                      -- Tenant info
├── LEFT JOIN SREVENTSummary AS sre1                 -- CTE: events rollup
├── LEFT JOIN EmailEvents AS sre2                    -- CTE: email events
├── LEFT JOIN vwBridgeNativeAgentEmployee br         -- Native agent mapping
├── LEFT JOIN vwDimGeography dg                      -- Delivery geography
└── LEFT JOIN vwFactCritsitSR AS crt                 -- CritSit status
```

**WHERE clause:**
1. `a.DataSourceKey = 203` — DfM data source only
2. `a.IsPurged <> 1` — Exclude purged records
3. `a.SRType IN ('Incident','Non-Incident','AzurePortalIntune','Intune Photocopy') OR NULL` — Supported case types
4. `a.IsM365SR = 1 OR PlanningCategoryBusiness IN ('Core - CSS Modern Work SBU','Core - CSS SCIM SBU','Core - CSS MSS SBU')` — M365 or MW/SCIM/MSS scope
5. `CAST(a.SRLastModifiedDateTime AS Date) >= DATEADD(DAY, @days, @startDate)` — Lookback period

**Key NRT-specific behaviors:**
- Uses `vwFactSR` (NRT-specific fact table) vs Commercial's `vwDimSupportServiceRequestDetail`
- CritSit logic uses `vwFactCritsitSR` for "was ever CritSit" tracking
- Idle (working) calculates working days between last modified and current date (excludes weekends)
- `IsTestCase` / `InvalidTicket` — dual-column test ticket detection using tenant name patterns

### Commercial Query (udpsqlprod.UDPCommercial)

**CTEs:**

| CTE | Purpose |
|---|---|
| **Tickets** | Pre-filtered ticket universe — joins fact + detail tables with planning category filter |
| **Transfers** | Transfer event aggregation — counts, PCY changes, SAP transfers, reopens, agent transfers |
| **EmailEvents** | Email interaction timestamps (Received/Sent) |

**Key differences from NRT:**

| Aspect | NRT | Commercial |
|---|---|---|
| **Fact table** | `vwFactSR` | `vwDimSupportServiceRequestDetail` + `vwFactSupportServiceRequest` |
| **Employee table** | `vwDimEmployee` | `vwDimEmployeeSecure` |
| **Bridge table** | `vwBridgeNativeAgentEmployee` | `vwBridgeNativeAgentEmployeeSecure` |
| **CritSit join** | `vwFactCritsitSR` | Not used (fields from detail table) |
| **Email events** | `vwEmailInteractionEvents` | `vwFactServiceRequestInteraction` |
| **SR events** | `vwsrevents` | `vwFactServiceRequestTransfer` |
| **Closure filter** | `SRLastModifiedDateTime >= ...` | `ClosedDateTime >= ... OR ClosedDateTime IS NULL` |
| **Idle (working)** | Calculated in SQL | Set to NULL (calculated in model) |
| **Complexity** | Not available | `ComplexityScore`, `ComplexityLabel`, `ComplexityQueue` |
| **Product lookup** | `vwDimPESProduct` | `vwDimProductMaster` (for Technology Group/Technology) |

---

## 10. Anti-Join & Output Queries — M Code Logic

### Append Query

```powerquery
let
    Source = Table.Combine({NRT, #"DfM-Cases"}),
    #"Removed duplicates" = Table.Distinct(Source, {"ServiceRequestNumber"}),
    -- Type casts for cross-source compatibility
    #"Transform columns" = Table.TransformColumnTypes(...),
    #"Replace errors" = Table.ReplaceErrorValues(..., {{"CurrentSeverity", null}}),
    #"Renamed columns" = Table.RenameColumns(..., {{"tenantname", "tenantname 1"}, {"tenantid", "tenantid 1"}})
in
    #"Renamed columns"
```

**Key logic:**
1. **Combine** NRT + DfM-Cases (Commercial) into one table
2. **Dedup** on `ServiceRequestNumber` — NRT data may overlap with Commercial for recently modified cases
3. **Type casts** — several columns cast to text for cross-source type compatibility (PSFP, TicketNumber, severity fields, boolean flags)
4. **Error handling** — `CurrentSeverity` errors replaced with null (NRT and Commercial have different severity representations)
5. **Renames** — `tenantname` → `tenantname 1` and `tenantid` → `tenantid 1` (avoids collision with model columns)

---

## 11. Data Flow Diagram

```
┌─────────────────────────────────────────────────────────────────────────┐
│                         LAYER 1: PARAMETERS                            │
│                                                                        │
│   Days (int, default: -2 NRT / variable Commercial)                    │
│   EndDate (datetime, default: getutcdate())                            │
└──────────────────────────┬──────────────────────────────────────────────┘
                           │
          ┌────────────────┴────────────────┐
          ▼                                 ▼
┌─────────────────────────┐    ┌─────────────────────────────────┐
│ LAYER 2A: NRT SOURCE    │    │ LAYER 2B: COMMERCIAL SOURCE     │
│                         │    │                                  │
│ DB: udpdatamartNRT      │    │ DB: udpsqlprod/UDPCommercial     │
│ Query: NRT.m            │    │ Query: DfM-Cases-Commercial.m    │
│ Dataflow: 6bdb4305      │    │ Dataflow: f79cabe2               │
│                         │    │                                  │
│ CTEs:                   │    │ CTEs:                            │
│  - SREVENTSummary       │    │  - Tickets                       │
│  - EmailEvents          │    │  - Transfers                     │
│                         │    │  - EmailEvents                   │
│ 15 LEFT JOINs           │    │ 18 LEFT JOINs                    │
│ Filter: Modified >= N   │    │ Filter: Closed >= N OR NULL      │
└─────────┬───────────────┘    └──────────────────┬───────────────┘
          │                                       │
          │              ┌────────────────────┐   │
          │              │ LAYER 2C: REFERENCE │   │
          │              │ DfM-Cases.m         │◄──┘
          │              │ (refs dataflow      │
          │              │  f79cabe2 output)   │
          │              └─────────┬──────────┘
          │                        │
          ▼                        ▼
┌──────────────────────────────────────────────────┐
│ LAYER 3: APPEND (OUTPUT)                         │
│                                                  │
│ Append.m                                         │
│ Table.Combine → Table.Distinct on SR#            │
│ Type casts (15 columns) + error handling         │
│ Column renames (tenantname, tenantid)            │
└──────────────────────────┬───────────────────────┘
                           │
                           ▼
┌──────────────────────────────────────────────────┐
│ LAYER 4: SEMANTIC MODEL                          │
│                                                  │
│ 22 tables | 51 DAX measures | 250 calc columns   │
│ Primary table: SIPv2 (177 cols + 250 calc cols)  │
│ Key calc columns: Vendor, Technology, Idle,       │
│   CPC, Is Modern Work Professional, etc.          │
└──────────────────────────┬───────────────────────┘
                           │
                           ▼
┌──────────────────────────────────────────────────┐
│ LAYER 5: REPORT                                  │
│                                                  │
│ 42 pages | 200+ visuals                          │
│ Key pages: Synopsis, Manager View, Idle Cases,    │
│  Critsits, Backlog, Assistance, Closures          │
└──────────────────────────────────────────────────┘
```

---

## 12. Refresh Strategy & Data Freshness

| Aspect | Value |
|---|---|
| **NRT Lookback** | Default -2 days (parameter `Days`) from `getutcdate()` |
| **Commercial Lookback** | Variable (parameter `Days`) — includes all cases closed within lookback OR still open |
| **Dedup Strategy** | `Table.Distinct` on `ServiceRequestNumber` — NRT wins for overlapping records (listed first in combine) |
| **Refresh Indicator** | `Refresh` table with `Date Last Refreshed` column; `Report Refresh` and `Data Refresh` measures show latest timestamps |
| **Latency** | NRT database likely refreshes every ~15 min; Commercial database likely refreshes daily |

**Why two databases?** NRT (near-real-time) provides low-latency updates for active cases, while Commercial provides the full historical dataset with more complete joins and dimensions. The Append query combines them, with NRT data preferred for recent cases.

---

## 13. Common Scenarios & How to Investigate

### Scenario 1: "A case is missing from the report"

1. Check if `DataSourceKey = 203` — only DfM cases are included
2. Check if `IsPurged` — purged cases are excluded
3. Check if `SRType` is valid (Incident, Non-Incident, AzurePortalIntune, Intune Photocopy)
4. Check if `IsM365SR = 1` or `PlanningCategoryBusiness` is in scope
5. Check the `Days` parameter — the case may be outside the lookback window
6. Check `InvalidTicket` and `IsTestCase` — test tenants (contoso, msft) are flagged

### Scenario 2: "Idle days looks wrong"

1. NRT calculates idle in SQL (working days between `SRLastModifiedDateTime` and current date, excluding weekends)
2. Commercial sets `Idle (working)` to NULL in SQL — it's calculated in the DAX model instead
3. The `IdleDays` column is separate from `Idle (working)` — different sources, different logic
4. Check `IdleSuppressTickets` table — some tickets are manually suppressed from idle calculations

### Scenario 3: "Duplicate tickets appearing"

1. The Append query deduplicates on `ServiceRequestNumber` — if duplicates appear, check if the same SR has different capitalization or whitespace
2. The `IsCubeFlag` column indicates official reporting inclusion — `InvalidTicket` = 0 and `IsCubeFlag` = 1 both needed for valid tickets

### Scenario 4: "CPC (Customer Pending Contact) seems off"

1. CPC is calculated as working days since last email interaction
2. NRT uses `sre1.LastEmailDateTime` (from `vwsrevents`); Commercial uses `sre2.LastEmailDateTime` (from `vwFactServiceRequestInteraction`)
3. If email data is missing in one source, CPC may be NULL — check `LastEmailInteractionDateTime`
4. Weekend exclusion logic may cause off-by-one on Monday mornings

### Scenario 5: "Unassigned count doesn't match expectation"

1. Unassigned = Open + Active/Acknowledged + no AcknowledgeDateTime + PartnerId = -1
2. Check if the `Unassigned Cases` measure uses `ALL()` on Supplier/CurrentManager — may give different counts depending on slicer context
3. Some measures use different state filters ("Open" vs "Active" vs "Acknowledged")

### Scenario 6: "Agent shows as 'Internal' in Manager View"

1. The `Manager123` measure implements dynamic masking: if the logged-in user is the agent's manager, show real email; if the agent is Microsoft internal and viewer is not their manager, show "Internal"; if external, show unmasked
2. This is DAX row-level display logic, not RLS — all data is still in the model

---

## 14. Key Metrics Quick Reference

| Metric | How Measured | Key Page(s) |
|---|---|---|
| **Total Backlog** | DISTINCTCOUNT open, acknowledged tickets with agent | Total Backlog, Synopsis |
| **Unassigned** | Open tickets with no assigned agent (PartnerId = -1) | Unassigned Cases, Synopsis |
| **Idle Tickets** | Idle > 2 working days, WaitingOnAgent, acknowledged, not completed | Idle Cases |
| **% Idle > 2 days** | Idle tickets / eligible backlog | Synopsis |
| **CPC > 2 days** | Cases with last customer email > 2 working days ago | Customer Pending Contact |
| **Case Bouncing (>3)** | Cases with > 2 transfers | Case Bouncing |
| **% DAO** | Cases routed via DAO / eligible cases | DAO Adherence |
| **Avg Bin Size** | Tickets / distinct agents | Manager View, Synopsis |
| **Days to Clear** | Backlog / IPD (Last 7 days) | Days to clear |
| **CritSits** | Severity 1/A cases | Critsits |
| **Engineering Escalations** | Cases with BugID, not completed | Engineering Escalations |
| **L1/L2 Escalations** | Active Assistance tasks at Level 1 / Level 2 | Assistance, L1/L2 Aged |
| **QI** | Quality Index — average of 4 intra-day backlog snapshots | Trend |
| **Created vs Completed (7d)** | Weekly intake vs closure volume | Synopsis, Closures |

---

## 15. File Listing & Related Assets

### M Code Files

| File | Size | Description |
|---|---|---|
| `NRT.m` | ~16 KB | NRT source query — SQL to udpdatamartNRT.UDPCommercial_NRT |
| `DfM-Cases.m` | ~0.3 KB | Reference to Commercial dataflow entity |
| `Append.m` | ~1 KB | Combine NRT + Commercial, dedup, type casts |
| `DfM-Cases-Commercial.m` | ~13 KB | Commercial source query — SQL to udpsqlprod.UDPCommercial (cleaned, comments removed) |

### Model Artifacts

| File | Description |
|---|---|
| `model/report-info.tsv` | Report metadata — IDs, URLs, databases |
| `model/tables.tsv` | 22 tables with column counts |
| `model/measures.tsv` | 51 DAX measures with expressions |
| `model/calculated-columns.tsv` | 250 calculated columns with expressions |
| `model/source-registry.md` | Table → Dataflow → Database mapping |
| `model/report/pages.tsv` | 42 report pages |
| `model/report/visuals.tsv` | All visuals with field bindings and filters |

### Links

- **Report:** [1. Quality Dashboard](https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/6ad11bed-3aab-4d51-b79b-e36ed1c88fb8/ReportSectione9476c1130f24569e499)
- **Semantic Model:** [9a531448-21ab-4822-977c-2d48773f6b6f](https://app.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/datasets/9a531448-21ab-4822-977c-2d48773f6b6f)
- **NRT Dataflow:** [6bdb4305-6298-496c-aee0-d47943105883](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/dataflows-gen2/6bdb4305-6298-496c-aee0-d47943105883)
- **Commercial Dataflow:** [f79cabe2-37e0-4bce-9297-6391c2f464a1](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/dataflows-gen2/f79cabe2-37e0-4bce-9297-6391c2f464a1)
