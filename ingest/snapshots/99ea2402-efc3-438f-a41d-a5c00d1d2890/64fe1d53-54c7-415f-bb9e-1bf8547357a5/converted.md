# MW FoF - Complete Data & Report Documentation

> **Audience:** Modern Work (MW) SMB Midmarket operations, analytics, and delivery partner management team members
> **Purpose:** Everything needed to understand the MW Front of Funnel report, its upstream pipeline, data lineage, business logic, and how to use each page for case tracking, collaboration analysis, MWEA (AI experience analytics), technology reviews, and transfer analysis.

---

## Table of Contents

1. [Business Context — What Is This Report?](#1-business-context--what-is-this-report)
2. [Key Business Concepts & Terminology](#2-key-business-concepts--terminology)
3. [Report & Infrastructure IDs](#3-report--infrastructure-ids)
4. [End-to-End Data Pipeline](#4-end-to-end-data-pipeline)
5. [Report Pages & How to Use Them](#5-report-pages--how-to-use-them)
6. [Semantic Model Schema](#6-semantic-model-schema)
7. [DAX Measures, Calculated Columns & Implicit Metrics](#7-dax-measures-calculated-columns--implicit-metrics)
8. [Dataflow / Query Structure](#8-dataflow--query-structure)
9. [SQL & Pipeline Deep Dives](#9-sql--pipeline-deep-dives)
10. [Output-Query / M-Code Logic](#10-output-query--m-code-logic)
11. [Data Flow Diagram](#11-data-flow-diagram)
12. [Refresh Strategy & Data Freshness](#12-refresh-strategy--data-freshness)
13. [Troubleshooting Scenarios](#13-troubleshooting-scenarios)
14. [Metrics Quick Reference](#14-metrics-quick-reference)
15. [File Listing & Related Assets](#15-file-listing--related-assets)

---

## 1. Business Context — What Is This Report?

The **MW FoF** (Modern Work Front of Funnel) report tracks **support case volume, collaboration patterns, CSAT/DSAT, IcM escalations, AI experience analytics (MWEA), and cross-team transfer analysis** for the MW SMB Midmarket business within Microsoft CSS (Customer Service & Support).

The report answers questions about front-of-funnel performance: how many cases came in, how were they handled, which tiers (Tier 1 DP, Tier 2 LSS FTE, Tier 3 Engineering) received collaboration escalations, and how does the new MWEA AI autonomous queue perform compared to human-handled cases.

**Who uses it:**

| Role | What they look at |
|---|---|
| Delivery Partner Managers | Case volume, collaboration rates, backlog age, CSAT/DSAT by site |
| Technology Review Leads | Tier 3 escalation volume by SAP/technology, low-quality collaboration flags, IcM severity/status trends |
| MWEA Program Leads | AI Only vs AI-Human Transfer performance comparison: resolution rate, CSAT, DTC, sentiment |
| Operations/Analytics | Transfer patterns (inbound/outbound by PCY group), idle case monitoring, CPC working days |

**Business questions answered:**
- What is the total SR volume and collaboration rate for MW SMB Midmarket this month?
- Which delivery partner sites have the highest backlog age?
- How do AI-Only cases perform vs AI-Human Transfers on CSAT, DSAT, DTC, and FDR?
- What was the Tier 3 Engineering escalation volume by SAP path, and how many were low-quality?
- How many IcMs were opened, what severity, and what is the average time-to-mitigate?
- Where are we transferring cases — which PCY groups receive the most transfers from LSS MW?

**Key findings & quirks:**

- **ConversationType is pipeline-computed:** The four categories (AI Only, AI-Human Transfer, Human-AI Transfer, Human Only) are determined by comparing `InitialQueueName` vs `QueueName` against the `MSS - MWEA Autonomous Cases` queue. This is computed in the pipeline's "Add new values" step, NOT in DAX.
- **ReviewMonth slicer drives TR measures:** All `1 - TR -` prefixed measures filter via `MWAll[CreatedMonth] IN VALUES(CommonDimensions[ReviewMonth])` (or `CollabCreatedMonth`/`IcMCreatedMonth`/`ClosedMonth` depending on the metric). If no ReviewMonth is selected, these measures show all-time data.
- **Tier cascade deduplication:** The pipeline's "Final Collaborations" step applies a strict tier cascade: if any collaboration for an SR was handled by Tier 3 Engineering, ALL rows for that SR are upgraded to Tier 3 and lower-tier duplicates are deleted. This means the same SR cannot appear under multiple tiers.
- **IsCollabTransferredByLSSFTE flag:** Used only on the Technology Reviews page to filter Tier 3 Engineering collaboration tasks that were specifically transferred from an LSS FTE (i.e., the previous owner was in the LSSFTE table AND the SAP path contains 'EEE').
- **Idle/CPC working days use business-day math:** Both `IdleWorkingDays` and `CPCWorkingDays` exclude weekends via `DATEDIFF(WEEK)` adjustment and partial-day fractions. They measure time since `LastModifiedTime` (idle) and `LastEmailDateTime` (CPC) respectively.
- **Transfer table is INACTIVE by default:** The `Transfer Data Refresh` activity is marked Inactive (onInactiveMarkAs: Succeeded), meaning `RPTMW.MW_Transfer` is not refreshed by this pipeline unless manually activated.
- **Company name remapping:** The pipeline remaps vendor names (e.g., 'Rhipe' → 'Crayon (RHIPE)', 'NTT Communications' → 'NTT', 'Avanade' → 'Accenture') for alignment with forecast naming. See the "All Tickets" SQL for the full CASE statement.
- **`HasE5` column renamed:** The M-code renames `HasE5` to `HasE5_AsOf20251211`, indicating a point-in-time snapshot of E5 license status.

---

## 2. Key Business Concepts & Terminology

| Term | Definition |
|---|---|
| **MW / Modern Work** | Microsoft 365 and related cloud products support business unit |
| **SMB Midmarket** | Small-Medium Business and Midmarket customer segments |
| **DfM** | Delivery for Microsoft — the support delivery organization |
| **LSS** | Large Scale Support — the operational support arm |
| **FoF / Front of Funnel** | The initial intake and triage stage of case handling |
| **SR / Service Request** | A support ticket (used interchangeably with "case") |
| **PCY** | Planning Category — organizational grouping (e.g., SMB O365) |
| **SAP / SAP Path** | Support Area Path — hierarchical product/technology classification |
| **CSAT** | Customer Satisfaction score (1–5 scale) |
| **DSAT** | Customer Dissatisfaction (boolean: Survey_DSAT=1) |
| **FDR** | First Day Resolution (ServiceRequestStatus='Resolved' AND FDRState=1) |
| **IRM** | Initial Response Met (IsIRMet='Yes') |
| **DTC / Days to Close** | Average days from case creation to resolution |
| **IPD** | Incidents Per Day (TotalSRs / distinct CreatedTimeKey) |
| **CWT** | Customer Wait Time |
| **IcM** | Incident Management escalation (tracks severity, outage status) |
| **MWEA** | Modern Work Experience Analytics — the AI autonomous support queue |
| **ConversationType** | AI Only / AI-Human Transfer / Human-AI Transfer / Human Only |
| **CollaborationHandledBy** | Tier classification: Tier 1 - LSS DP, Tier 2 - LSS FTE, Tier 2 - Non LSS FTE, Tier 3 - Engineering, Others, SR w/o Collaboration |
| **CollaborationType** | How the collaboration was detected: 'Collaboration Tasks', 'Parent Case Transfer', or '-' (none) |
| **LowQualityCollaborationFlag** | Escalation quality tag: Misrouted Escalation, Insufficient Supporting Data, TSG Not Followed, Unscoped Escalation, No Description, or Unknown |
| **IsCollabTransferredByLSSFTE** | Binary flag: 1 if a Tier 3 Engineering collaboration was previously owned by an LSS FTE person |
| **Idle Working Days** | Business-day count since LastModifiedTime for open cases (excludes weekends) |
| **CPC Working Days** | Business-day count since last email interaction for open cases |
| **EUSchremValue** | EU data sovereignty flag: 'EU' (IsEUSchrems=1), 'WW' (0), or BLANK |

---

## 3. Report & Infrastructure IDs

| Property | Value |
|---|---|
| **Report Name** | MW FoF |
| **Report ID** | `bb34c859-6608-4ede-b0f6-fcc9dfa2690c` |
| **Workspace** | MSS DnA COE Production |
| **Workspace ID** | `403be4e3-3c5f-46d2-ae47-c11a6664cf05` |
| **Semantic Model** | MW FoF |
| **Semantic Model ID** | `213c4ffc-585d-454f-bce6-51131314783b` |
| **Last Modified** | 2026-03-19 |
| **Report URL** | [Open Report](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/bb34c859-6608-4ede-b0f6-fcc9dfa2690c/0a0204a48868889092ad?experience=power-bi) |
| **Source Pattern** | Direct SQL table partitions (Fabric Warehouse) |
| **Upstream Pipeline** | MW Daily Data Refresh (`b4fc6d55-7b1f-48ad-b193-f3eb74286b51`) |
| **Source Database** | Azure SQL `UDPCommercial` (connection `ff0ee947-b098-4839-a5ee-7c28b8ef7142`) |
| **Fabric Warehouse** | COEDnA (workspaceId `403be4e3-3c5f-46d2-ae47-c11a6664cf05`, artifactId `24752207-6ac9-4181-9979-2dd11cd13899`) |

---

## 4. End-to-End Data Pipeline

```
┌────────────────────────┐     ┌────────────────────────────┐     ┌────────────────────┐     ┌───────────────┐
│  Azure SQL             │     │  Fabric Pipeline           │     │  Fabric Warehouse  │     │  Power BI     │
│  UDPCommercial         │────▶│  "MW Daily Data Refresh"   │────▶│  COEDnA            │────▶│  "MW FoF"     │
│                        │     │  20 activities              │     │  RPTMW schema      │     │  8 pages      │
│  30+ dimension views   │     │  Copy + Script steps       │     │                    │     │  83 measures   │
│  vwFact*, vwDim*       │     │                            │     │  Key output tables:│     │  5 calc cols   │
│                        │     │  Employee tier cascade      │     │  - CollaborationsFinal│  │  3 source tbls │
│                        │     │  Collaboration dedup        │     │  - CommonDimensions│     │  3 param tbls  │
│                        │     │  ConversationType compute   │     │  - MW_Transfer     │     │  14 auto-date  │
└────────────────────────┘     └────────────────────────────┘     └────────────────────┘     └───────────────┘
```

**Pipeline Activity Execution Order:**

1. **Transfer Data Refresh** (INACTIVE) → loads MW_Transfer
2. **All Employee Data** → loads MWCollaborationReport_AllEmployee
3. **LSS FTE** → loads LSSFTE org tree (root: cmouille, 4 levels)
4. **ALL CSS FTE** → loads AllCSSFTE org tree (root: johnbunney, 10 levels)
5. **Experiences and Devices Employee List** (INACTIVE)
6. **Cloud and AI Employee List** (INACTIVE)
7. **Get Employee Table Ready** → adds LSSBI_EmployeeCategory column
8. **Categorize Employee** → classifies employees into tiers
9. **All Tickets** → loads AllTicket from UDPCommercial
10. **Collabrations** → loads collaboration tasks
11. **Collaboration ParentCase Transfers** → loads parent case transfers
12. **Remove Collaborations from Existings** → deduplicates
13. **Final Collaborations** → assembles + tier cascade
14. **Get Final Table Ready for new values** → adds computed columns
15. **Get CPC - LastEmailDate** → loads last email datetime
16. **Collaboration Transfer** → loads collaboration task transfers
17. **Remove Collaborations from CollaborationTransfers** (INACTIVE)
18. **Add new values** → computes ConversationType, idle days, CPC days, age buckets, quality flags
19. **Review Month Filter** → creates CommonDimensions
20. **Import to Final Table** → finalizes CollaborationsFinal

---

## 5. Report Pages & How to Use Them

| # | Page | Purpose | Key Visuals |
|---|---|---|---|
| 1 | **Dynamic Visuals** | Flexible exploration — parameterized KPI pivots | Pivot table by CreatedMonth, column chart, line chart with dynamic KPI selection via Para_Fields and Para_KPIs |
| 2 | **MWEA** | AI experience analytics — AI Only vs Transfer performance | ConversationType donut, AI cases by TechGroup/Technology bar charts, trend lines, sentiment distribution, AI Only/Transfer case detail tables, monthly performance pivot tables by PCY |
| 3 | **Technology Reviews** | Engineering escalation quality & IcM monitoring | Tier 3 collab volume by month (EU/WW split), volume & avg DTC per SAP, low quality escalation flag charts, IcM status/severity trends, backlog by age bucket per partner, IcM detail table |
| 4 | **Data Dictionary** | Self-service glossary | KPIGlossary table (Category, Measure, Definition) |
| 5 | **Transfer Report** | Cross-PCY and cross-team transfer analysis | Transfer volume by type/month, CSAT/DSAT by transfer type, pie charts (from/to PCY group, DP, sub-PCY), pivot tables by technology/SAP, headline summary, >2 transfer case details |
| 6 | **MW FoF** | Main operational dashboard | SR count card, backlog matrix (partner × age bucket), collab matrix (tier × type), full detail pivot with 17 KPIs, technology breakdown, verbatim table |
| 7 | **Case Details** | Drill-through case-level detail | Full case table with collab type, geography, SAP, owner, status, and all core KPIs |
| 8 | **Tier 2 Collab Deepdive** | Tier 2 LSS FTE collaboration patterns | SR vol vs %collabs trend, collaboration rates by language/technology/SAP/tenant size/geography/OCV bucket, collab type donut, case-level detail table |

### How to Read the Main Pages

- **MW FoF (page 6):** Start here for the operational overview. The backlog matrix at top shows open SRs by partner site and age bucket. The collab matrix below shows how collaborations split across tiers. The full pivot at bottom is the most detailed cross-tab — slice by CreatedMonth, Manager, Owner, PCY, Technology, etc.
- **MWEA (page 2):** Focus page for AI autonomous queue performance. The donut chart shows the ConversationType split. Compare "AI Only" metrics (left side pivot) against "AI-Human Transfer" (right side pivot). Use CreatedMonth and ClosedMonth trend lines to track improvement over time.
- **Technology Reviews (page 3):** Use the ReviewMonth slicer (CommonDimensions) to focus on a specific month. All `1 - TR -` measures automatically filter to the selected months. The collab volume charts split EU vs WW. IcM charts at bottom show escalation severity and status trends.
- **Transfer Report (page 5):** The headline summary pivot shows transfer volume by SubTransferType. Use "From" pie charts to see where transfers originate and "To" charts for destinations. The case detail tables are filtered to LSS MW Internal transfers by default.

---

## 6. Semantic Model Schema

### Business Tables (3)

| Table | Source | Columns | Measures | Description |
|---|---|---|---|---|
| **MWAll** | `RPTMW.MWCollaborationReport_CollaborationsFinal` | 156 | 83 | Primary fact table — one row per SR+collaboration combination. Contains case details, collaboration info, computed fields (ConversationType, IdleWorkingDays, etc.), survey data, IcM data. |
| **CommonDimensions** | `RPTMW.MWCollaborationReport_CommonDimensions` | 4 | 0 | ReviewMonth dimension (YYYYMM), FiscalYear, FiscalQuarter. Used as slicer for all `1 - TR -` measures. |
| **Transfer** | `RPTMW.MW_Transfer` | 74 | 9 | Transfer history with before/after PCY, technology, queue, SAP, delivery partner, survey data. |

### Parameter & Static Tables (3)

| Table | Columns | Description |
|---|---|---|
| **Para_Fields** | 4 | Dynamic slicer for field selection on Dynamic Visuals page. Maps display labels to MWAll column names. |
| **Para_KPIs** | 4 | Dynamic slicer for KPI selection. Maps KPI labels to measure names. |
| **KPIGlossary** | 4 | Glossary table shown on Data Dictionary page. (Category, Measure, Definition) |

### Auto Date Tables (13)

Generated automatically for date/datetime columns on MWAll (9 tables) and Transfer (4 tables). All hidden from report. All relationships are single-direction, active.

### Relationships (14)

All relationships connect MWAll or Transfer datetime columns to their corresponding auto-generated LocalDateTable `[Date]` columns. No cross-table business relationships exist in this model (MWAll, CommonDimensions, and Transfer are independent).

---

## 7. DAX Measures, Calculated Columns & Implicit Metrics

### Measure Groups

The 83 DAX measures are organized into three display folders by naming prefix:

#### `0 -` General Measures (≈50 measures on MWAll)

Core operational metrics: `TotalSRs`, `TotalCollaborations`, `Collaborations Per SR`, `%DSAT`, `CSAT`, `%FDR`, `%IRM`, `IPD`, `Backlog`, `%Backlog`, `SRCreatedToAck`, `SRCreatedToCollab`, `%SurveyResponse`, `%HelpResolved`, `%PositiveSentiment`, `DayToClose`, `IcMs`, `%OverallEscalation`, `BacklogSRAge`, `IdleCases(>2Days)`, `CPCCases(>2Days)`, `CollabDayToClose`, `DaysToIcM`, `IcMTimeToMitigate`, `Tier2LSS-%Collaboration`, `Tier2LSS-TotalCollaborations`, `Tier2LSS-Collaborations Per SR`, `CSATBGColor`, `%DSATBGColor`, `CurrentUser`.

#### `1 - TR -` Technology Review Measures (≈15 measures on MWAll)

Same metrics as the `0 -` group but filtered through `ReviewMonth` slicer: `1 - TR - TotalCollaborations` filters to `CollabCreatedMonth IN VALUES(CommonDimensions[ReviewMonth])` AND `IsCollabTransferredByLSSFTE=1`. Other TR measures use `CreatedMonth`, `ClosedMonth`, or `IcMCreatedMonth` against `ReviewMonth`.

#### `2 - EA -` MWEA Measures (≈25 measures on MWAll)

AI experience analytics: `Total MWEA Cases`, `AI Only Cases`, `AI-Human Transfer Cases`, `Human-AI Transfer Cases`, `AI Resolution Rate`, `AI Transfer Rate`, `AI Only CSAT`, `AI Only %DSAT`, `AI Only DTC`, `AI Only %FDR`, `AI Only IPD`, `Transfer CSAT`, `Transfer %DSAT`, `Transfer %HelpResolved`, `Transfer DTC`, `Closure Rate`, `Negative Sentiment Cases/Pct`, `Avg Backlog Age`, `Closed SR`, `Daily Closed SR`, plus conditional formatting measures (`CSATBGColor`, `%DSATBGColor`).

#### Transfer Table Measures (9 measures on Transfer)

`TotalTransfers`, `TotalSRs`, `CSAT`, `CSATScore`, `%DSAT`, `%HelpResolved`, `TotalSurveyResponse`, `TransferPerSR`, `DTC`.

### Calculated Columns (5 on MWAll)

| Column | Expression | Purpose |
|---|---|---|
| `ClosedMonth` | `LEFT(MWAll[ClosedDate],6)` | YYYYMM from ClosedDate for monthly grouping |
| `CreatedMonth` | `LEFT(MWAll[CreatedTimeKey],6)` | YYYYMM from created date for monthly grouping |
| `CollabCreatedMonth` | `LEFT(MWAll[CollaborationCreatedTimeKey],6)` | YYYYMM for collaboration creation month |
| `IcMCreatedMonth` | `FORMAT(MWAll[IcMCreatedDate], "YYYYMM")` | YYYYMM for IcM creation month |
| `EUSchremValue` | `IF(MWAll[IsEUSchrems]=1,"EU",IF(MWAll[IsEUSchrems]=0,"WW",BLANK()))` | EU data residency label |

### Key Measure Patterns

- **CSAT threshold coloring:** ≤4 = red (#ffccd2), 4–4.72 = yellow (#FFEB84), ≥4.72 = green (#BFE8CC)
- **DSAT threshold coloring:** >4.5% = red, 4–4.5% = yellow, ≤4% = green
- **TotalCollaborations** uses `SWITCH(TRUE(), ...)` — counts DISTINCTCOUNT(CollaborationTaskNumber) for Collaboration Tasks and DISTINCTCOUNT(SRNumber) for Parent Case Transfers, combining both when no single CollaborationType is selected
- **Time display format:** Hours-based measures use `INT(_AvgHours/24) & " Day " & MOD(_AvgHours,24) & " Hour"` formatting

---

## 8. Dataflow / Query Structure

This report does **not** use Power Platform Dataflows. All three source tables are loaded via direct `Sql.Database()` queries against the Fabric Warehouse.

The upstream **MW Daily Data Refresh** pipeline (running in Microsoft Fabric) handles all ETL from Azure SQL (UDPCommercial) → Fabric Warehouse (COEDnA, schema RPTMW). The pipeline produces the three warehouse tables that the semantic model consumes.

See `model/source-registry.md` and `pipeline/MW_Daily_Data_Refresh.pipeline.json` for full source mapping and pipeline activity details.

---

## 9. SQL & Pipeline Deep Dives

The pipeline contains 20 activities with complex SQL queries against Azure SQL `UDPCommercial`. Below are the key activities with their query logic.

### 9.1 All Tickets (Primary case extraction)

<details>
<summary>FROM/JOIN tree (20+ tables)</summary>

```
vwFactSupportServiceRequest sr
├── LEFT JOIN vwDimSupportServiceRequestDetail srd (ServiceRequestKey)
├── LEFT JOIN vwDimTime tm (CreatedTimeKey)
├── LEFT JOIN vwDimEmployeeSecure em (CurrentOwnerEmployeeKey)
├── LEFT JOIN vwDimEmployeeCompany co (em.EmployeeCompanyKey)
├── LEFT JOIN vwDimGeography dpgeo (em.EmployeeGeographyKey)
├── LEFT JOIN vwDimEmployeeSecure emcreated (CreatedByEmployeeKey)
├── LEFT JOIN vwDimEmployeeSecure emclosed (ClosedByEmployeeKey)
├── LEFT JOIN vwDimPlanningCategory pcy (PlanningCategoryKey)
├── LEFT JOIN vwDimPESProduct pes (PESProductKey)
├── LEFT JOIN vwDimSupportArea SA (CurrentSupportAreaKey)
├── LEFT JOIN vwDimQueue qu (QueueKey)
├── LEFT JOIN InitialLanding CTE (ServiceRequestNumber)
├── LEFT JOIN vwDimQueue InitialQueue (InitialLandingQueueKey)
├── LEFT JOIN vwDimQueue InitialResponseQueue (InitialResponseQueueKey)
├── LEFT JOIN vwDimDataSource ds (DataSourceKey)
├── LEFT JOIN vwDimSupportAreaPath sp (SupportAreaPathKey)
├── LEFT JOIN vwBridgeNativeAgentEmployeeSecure br (EmployeeKey + DataSourceKey + IsEUSchrems)
├── LEFT JOIN vwDimServiceOfferingMaster SM (ServiceOfferingMasterKey)
├── LEFT JOIN vwDimGeography geo (CustomerGeographyKey)
├── LEFT JOIN vwDimLanguage DSL (LanguageKey)
├── LEFT JOIN vwDimOcvBucket OCV (ServiceRequestNumber)
├── LEFT JOIN vwDimProductMaster dpm (ProductMasterKey)
├── LEFT JOIN vwFactSurvey survey (ServiceRequestKey + IsEUSchrems)
├── LEFT JOIN vwFactSurveyVerbatimML sentiment (FactSurveyKey)
├── LEFT JOIN vwDimM365SRExtendedAttributes ExAtr (ServiceRequestNumber)
└── LEFT JOIN vwICMIncident IcM (ServiceRequestNumber)
```
</details>

<details>
<summary>WHERE clause & business filters</summary>

```sql
WHERE sr.DataSourceKey = 203               -- DfM data source only
  AND CAST(tm.FullDate AS DATE) >= @EndDate  -- Rolling 13 months from start of month
  AND SA.SupportAreaName != 'MagicCarpetPilot'
  AND pcy.PlanningCategoryGroup = 'LSS_MW SMB Midmarket'
  AND srd.IsPurged <> 'Yes'
  AND srd.ServiceRequestType IN ('Incident', 'Non-Incident', 'AzurePortalIntune', 'Intune Photocopy')
  AND sr.iscubeflag = 1                    -- Excludes DfM→Rave transfers
```

`@EndDate` = first day of the month 13 months ago.
</details>

<details>
<summary>CTE: TransferSequenced / InitialLanding</summary>

```sql
WITH TransferSequenced AS (
    SELECT A.ServiceRequestNumber, A.CurrentQueueKey,
           ROW_NUMBER() OVER (PARTITION BY A.ServiceRequestNumber 
                              ORDER BY A.CurrentAgentAssignedDateTime) AS TransferSequence
    FROM vwFactServiceRequestTransfer A
    WHERE A.CurrentEntityAction != 'CaseCreated'
      AND A.CurrentEmployeeKey IS NOT NULL
),
InitialLanding AS (
    SELECT ServiceRequestNumber, CurrentQueueKey AS InitialLandingQueueKey
    FROM TransferSequenced WHERE TransferSequence = 1
)
```

Identifies the first queue a case landed in after creation — used for `InitialQueueName`, which drives the `ConversationType` classification.
</details>

<details>
<summary>Company name remapping</summary>

```sql
CASE 
    WHEN co.CompanyName = 'Rhipe' THEN 'Crayon (RHIPE)'
    WHEN co.CompanyName = 'NTT Communications' THEN 'NTT'
    WHEN co.CompanyName = 'Subfero Ltd' THEN 'Subfero'
    WHEN co.CompanyName = 'Gigmo Solutions' THEN 'Gigmos'
    WHEN co.CompanyName IN ('Trans Cosmos Inc', 'Transcosmos Korea Inc', 'Transcosmos Korea', 'Transcosmos') THEN 'Transcosmos'
    WHEN co.companyname = 'Avanade' THEN 'Accenture'
    ELSE co.companyName
END AS ParentCaseOwnerDeliveryPartner
```
</details>

### 9.2 Employee Tier Classification

The pipeline builds an employee hierarchy through:
1. **LSS FTE** — Recursive CTE under `cmouille` (4 levels) → `MWCollaborationReport_LSSFTE`
2. **ALL CSS FTE** — Recursive CTE under `johnbunney` (10 levels) → `MWCollaborationReport_AllCSSFTE`
3. **Categorize Employee** — UPDATE cascade:
   - `Tier 2 - LSS FTE` if in LSSFTE table
   - `Tier 2 - Non LSS FTE` if in AllCSSFTE and not already categorized and email has no hyphens/underscores
   - `Tier 1 - LSS DP` if email contains hyphens/underscores (convention for contractor aliases)
   - `Others` for remaining

### 9.3 ConversationType Logic

Computed in the "Add new values" pipeline step:

```sql
ConversationType = CASE 
    WHEN InitialQueueName = 'MSS - MWEA Autonomous Cases' 
     AND QueueName = 'MSS - MWEA Autonomous Cases'       THEN 'AI Only'
    WHEN InitialQueueName = 'MSS - MWEA Autonomous Cases' 
     AND QueueName != 'MSS - MWEA Autonomous Cases'      THEN 'AI-Human Transfer'
    WHEN InitialQueueName != 'MSS - MWEA Autonomous Cases' 
     AND QueueName != 'MSS - MWEA Autonomous Cases'      THEN 'Human Only'
    WHEN InitialQueueName != 'MSS - MWEA Autonomous Cases' 
     AND QueueName = 'MSS - MWEA Autonomous Cases'       THEN 'Human-AI Transfer'
END
```

### 9.4 Collaboration Assembly & Tier Cascade

The "Final Collaborations" script step:
1. LEFT JOINs AllTicket with Collaborations (task-based) and ParentCaseTransfers (transfer-based)
2. Classifies each collaboration using the employee category lookup
3. UNIONs the two collaboration sources into `_Temp` table
4. Applies tier priority cascade via sequential DELETE: Tier 3 > Tier 2 LSS > Tier 2 Non-LSS > Tier 1
5. Special case: EEE SAP path → Tier 3 Engineering, and all other collabs under the same SR also get promoted

### 9.5 Idle & CPC Working Days

<details>
<summary>Business-day calculation</summary>

Both use the same formula pattern:
```sql
CAST(
  (DATEDIFF(DAY, start, end) - (DATEDIFF(WEEK, start, end) * 2))
  + [start partial day fraction]  -- 0 if weekend, else seconds-remaining/86400
  + [end partial day fraction]
AS DECIMAL(18,4))
```

- **Idle:** start = `LastModifiedTime`, end = `ISNULL(ClosedDateTime, GETDATE())`
- **CPC:** start = `LastEmailDateTime` (from CPC_LastEmailDate table), end = same as idle
</details>

---

## 10. Output-Query / M-Code Logic

The semantic model uses direct `Sql.Database()` partitions — no Power Platform Dataflows.

### MWAll partition
```
let
    Source = Sql.Database(ClusterPath, ClusterHost,
        [Query="SELECT * FROM [RPTMW].[MWCollaborationReport_CollaborationsFinal]"]),
    #"Renamed Columns" = Table.RenameColumns(Source,{{"HasE5", "HasE5_AsOf20251211"}})
in
    #"Renamed Columns"
```
**Why the rename:** The `HasE5` column was a point-in-time snapshot of E5 license status as of 2025-12-11. Renaming makes this explicit to report consumers.

### CommonDimensions partition
```
let
    Source = Sql.Database(ClusterPath, ClusterHost,
        [Query="SELECT * FROM [RPTMW].[MWCollaborationReport_CommonDimensions]"])
in Source
```
No transforms — straight pass-through of ReviewMonth, FiscalYear, FiscalQuarter.

### Transfer partition
```
let
    Source = Sql.Database(ClusterPath, ClusterHost,
        [Query="SELECT * FROM RPTMW.MW_Transfer"])
in Source
```
No transforms — straight pass-through.

---

## 11. Data Flow Diagram

```
Azure SQL UDPCommercial
│
│  ┌─ vwFactSupportServiceRequest ──┐
│  ├─ vwDimEmployee / EmployeeSecure │
│  ├─ vwFactTask + vwDimTaskAttribute│    Pipeline: "MW Daily Data Refresh"
│  ├─ vwFactServiceRequestTransfer   │    ┌────────────────────────────────────┐
│  ├─ vwFactCollaborationTaskTransfer│───▶│ 20 Copy + Script activities        │
│  ├─ vwDimSupportServiceRequestDetail│   │                                    │
│  ├─ vwDimPlanningCategory          │    │ ① Extract AllTickets (13mo window) │
│  ├─ vwDimSupportArea / AreaPath    │    │ ② Extract employees + org trees    │
│  ├─ vwFactSurvey + SurveyVerbatimML│    │ ③ Categorize tiers                │
│  ├─ vwICMIncident                  │    │ ④ Extract collabs + transfers      │
│  ├─ 15+ other dimension views      │    │ ⑤ Tier cascade deduplication       │
│  └─────────────────────────────────┘    │ ⑥ Compute ConversationType, ages   │
│                                         │ ⑦ Build CommonDimensions            │
│                                         │ ⑧ Promote to Final table            │
│                                         └──────────────┬─────────────────────┘
│                                                        │
│                                                        ▼
│                                          Fabric Warehouse (COEDnA)
│                                          RPTMW schema
│                                          ┌──────────────────────────────────┐
│                                          │ MWCollaborationReport_           │
│                                          │   CollaborationsFinal            │
│                                          │ MWCollaborationReport_           │
│                                          │   CommonDimensions               │
│                                          │ MW_Transfer (INACTIVE refresh)   │
│                                          └──────────────┬───────────────────┘
│                                                         │
│                                                         ▼
│                                          Semantic Model "MW FoF"
│                                          ┌──────────────────────────────────┐
│                                          │ MWAll (156 cols, 83 measures)    │
│                                          │ CommonDimensions (4 cols)        │
│                                          │ Transfer (74 cols, 9 measures)   │
│                                          │ Para_Fields, Para_KPIs (params)  │
│                                          │ KPIGlossary (data dictionary)    │
│                                          │ 13 auto-date tables (hidden)     │
│                                          └──────────────┬───────────────────┘
│                                                         │
│                                                         ▼
│                                          Report "MW FoF" (8 pages)
```

---

## 12. Refresh Strategy & Data Freshness

- **Pipeline:** MW Daily Data Refresh — scheduled daily (typical)
- **Data window:** Rolling 13 months from the first day of the month 13 months ago
- **Pattern:** Full truncate-and-reload — each Copy activity drops the target table (`IF OBJECT_ID ... DROP TABLE`) then recreates via `autoCreate`
- **Semantic model refresh:** Triggered after pipeline completes (or on a separate schedule)
- **CommonDimensions:** Rebuilt from scratch each run based on distinct months in the final data
- **Transfer table:** Currently INACTIVE — `RPTMW.MW_Transfer` is not refreshed unless the "Transfer Data Refresh" activity is manually activated
- **Latency:** Data is as fresh as the last successful pipeline run. No incremental/delta processing — full reload each time.

---

## 13. Troubleshooting Scenarios

### "Technology Reviews page shows no data"
The TR page relies on the `ReviewMonth` slicer from `CommonDimensions`. If no ReviewMonth is selected AND the `1 - TR -` measures are used, they will show all-time data. If `CommonDimensions` is empty, the pipeline's "Review Month Filter" step may have failed.

### "ConversationType is NULL or missing for some cases"
ConversationType is computed via `InitialQueueName` and `QueueName`. If either is NULL (e.g., the case was never transferred, so `InitialLanding` CTE returned no row), the CASE statement returns NULL. Check the "All Tickets" CTE for cases where no transfer record exists.

### "Collaboration counts seem too low"
The tier cascade in "Final Collaborations" deduplicates: if a Tier 3 collaboration exists for an SR, all Tier 2/Tier 1 rows for that same SR are deleted. This is by design — each SR appears under exactly one (highest) collaboration tier.

### "Transfer Report page shows stale data"
The "Transfer Data Refresh" activity is marked INACTIVE. If this hasn't been manually activated recently, the MW_Transfer table contains old data.

### "MWEA measures return BLANK for all months"
Check that cases exist with `ConversationType IN ('AI Only', 'AI-Human Transfer', 'Human-AI Transfer')`. The `2 - EA -` measures filter to `ConversationType <> 'Human Only' AND NOT ISBLANK(ConversationType)`. If the MWEA autonomous queue hasn't been active, these will be blank.

### "Idle/CPC working days show negative values"
The formulas check `ClosedDateTime < LastModifiedTime` (idle) or `ClosedDateTime < LastEmailDateTime` (CPC) and return NULL if the end date precedes the start date. Negative values should not appear — if they do, check for data quality issues in the upstream views.

---

## 14. Metrics Quick Reference

### Core (`0 -` prefix)
| Metric | DAX | Notes |
|---|---|---|
| TotalSRs | `DISTINCTCOUNT(MWAll[SRNumber])` | Base count for all % calculations |
| CSAT | `AVERAGE(MWAll[Survey_CSAT])` | 1–5 scale |
| %DSAT | Survey_DSAT=1 records / total surveys | Threshold: ≤4% green, 4–4.5% yellow, >4.5% red |
| %FDR | FDRState=1 + Resolved / all Resolved | First Day Resolution |
| Backlog | TotalSRs where State='Open' | |
| IdleCases(>2Days) | Open backlog, acknowledged, not "Waiting for product team", idle >2 days | |
| CPCCases(>2Days) | Same as idle but uses CPC working days from last email | |
| TotalCollaborations | DISTINCTCOUNT(CollaborationTaskNumber) for tasks + DISTINCTCOUNT(SRNumber) for parent transfers | Switches based on selected CollaborationType |

### MWEA (`2 - EA -` prefix)
| Metric | Scope |
|---|---|
| AI Only Cases | ConversationType = 'AI Only' |
| AI Resolution Rate | (AI Only + Survey_IsResolved='Yes' + Closed) / (AI Only + Closed) |
| AI Transfer Rate | AI-Human Transfer / Total MWEA |
| AI Only CSAT | AVERAGE(Survey_CSAT) filtered to AI Only |

### Technology Review (`1 - TR -` prefix)
All measures wrap corresponding `0 -` measures with a `ReviewMonth` filter:
```
CALCULATE([0 - metric], MWAll[dateColumn] IN VALUES(CommonDimensions[ReviewMonth]))
```

---

## 15. File Listing & Related Assets

```
1. MW FoF/
├── README.md                                ← This file
├── model/
│   ├── report-info.tsv                      ← Report/model IDs, workspace, source pattern
│   ├── measures.tsv                         ← 83 DAX measures (TableID, Table, Measure, Expression)
│   ├── calculated-columns.tsv               ← 5 calc columns on MWAll + auto-date table columns
│   ├── tables.tsv                           ← 21 tables with source type, column/measure counts
│   ├── relationships.tsv                    ← 14 relationships (all auto-date joins)
│   ├── source-registry.md                   ← Data source mapping + pipeline reference
│   └── report/
│       ├── pages.tsv                        ← 8 pages with order and filters
│       └── visuals.tsv                      ← 100+ visuals with page, type, fields, filters
├── sql/
│   └── source-table-selects.sql             ← SELECT statements for 3 warehouse source tables
├── dataflow-mcode/
│   └── README.md                            ← Note: no Power Platform Dataflows used
└── pipeline/
    └── MW_Daily_Data_Refresh.pipeline.json  ← Pipeline activity summary with SQL descriptions
```
