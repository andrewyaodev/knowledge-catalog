# 1. CoPilot - Complete Data & Report Documentation

> **Audience:** New Modern Work (MW) operations, analytics, and vendor-management team members  
> **Purpose:** Everything needed to understand the CoPilot report, its data pipeline, business logic, and how to use it for adoption and impact analysis.

---

## Table of Contents

1. Business Context - What Is This Report?
2. Key Business Concepts & Terminology
3. Report & Infrastructure IDs
4. End-to-End Data Pipeline
5. Report Pages & How to Use Them
6. Semantic Model Schema
7. Report Metrics, DAX Measures & Calculated Columns
8. Dataflow: Query Structure
9. Complete SQL Logic - Source Queries
10. Output Queries - M Code Logic
11. Data Flow Diagram
12. Refresh Strategy & Data Freshness
13. Common Scenarios & How to Investigate
14. Key Metrics Quick Reference
15. File Listing & Related Assets

---

## 1. Business Context - What Is This Report?

The **CoPilot** report tracks **Microsoft CoPilot adoption, usage, and impact** across Modern Work (MW) support delivery partners. It measures how support agents use CoPilot features (case summaries, email assist, answer assist, conversation summaries) and correlates that usage with quality metrics like customer satisfaction (SSAT), days-to-close (DTC), and ticket throughput.

**Who uses it:**

| Role | What they look at |
|---|---|
| Delivery Partner Managers | Agent-level CoPilot adoption, feedback rates, usage vs quality correlation |
| Program Leads | Vendor-level adoption trends, weekly active CoPilot user percentage |
| Operations/Analytics | Raw interaction data, knowledge source quality, usage by scenario type |

**Business questions answered:**
- Which delivery partner vendors have the highest/lowest CoPilot adoption?
- Are agents who use CoPilot more resolving tickets faster (lower DTC)?
- What percentage of agents are actively using CoPilot each week?
- Which CoPilot features (email assist, case summary, etc.) are most used?
- What is the positive feedback rate for CoPilot-generated content?

**Key findings & quirks:**
- **Commercial-only default:** The report has a report-level filter `DataSourceType = 'Commercial'`, so Consumer data (from UDPMLGCS) is loaded into the model but hidden by default. You must remove this filter to see Consumer usage.
- **Vendor name logic differs per table:** `Vendor` is a calculated column on all 3 main tables (Cases, Surveys, CoPilot Usage) but uses different derivation logic — Cases and Surveys split `SupplierName` on hyphen, while CoPilot Usage simply uses `NativeCompanyName` from the native agent bridge. Mismatches between these can cause agents to appear under different vendors on different pages.
- **Surveys "Unknown" supplier fallback:** When `SupplierName = "Unknown-Unknown"`, the Surveys table's `Vendor` column does a cross-table lookup into other survey rows (or Cases) to find the agent's true vendor. If this fallback returns blank, the agent appears as Unknown on survey pages.
- **`CoPilotusers` is a calculated table with 30-day hardcoded window:** All calculated columns in this table (`Usage`, `Tickets`, `DTC`, `SAT`, `Surveys`) filter to `Interaction Date > NOW()-30` or `ClosedDateTime > now()-30`. This window is hardcoded in DAX and cannot be sliced by the date slicer — it always shows the last 30 calendar days.
- **Dual email lookup in CoPilotusers:** Tickets, DTC, and SAT columns try both `EmployeeEmail` and `NativeEmployeeAlias` separately and return the larger value. If an agent's email differs between the UDP system and the native system, results may be double-counted (`s1+s2`).
- **CoPilot-to-ticket cross-reference is week-based:** The `CoPilot Any Usage By User (b yWeek)` column on Cases matches by `AgentEmail + Closed Week + Closed Year/Month`. If the week numbers don't perfectly align (e.g., year boundary), the cross-reference can miss interactions.
- **Legacy visual metadata names still appear:** Some older visuals still surface `ChatGPT` and `AllTickets` in exported report metadata even though the current schema snapshot exposes `CoPilot Usage`, `DfMCases - Modern and SMB`, and `CoPilotusers`. Treat the exported legacy names as historical aliases when tracing lineage.

---

## 2. Key Business Concepts & Terminology

| Term | Definition |
|---|---|
| **CoPilot** | AI assistant integrated into the support agent workflow (case summaries, email drafts, answer assist) |
| **DfM** | Delivery for Microsoft — the support delivery organization |
| **MW / Modern Work** | Microsoft 365 and related cloud products support business unit |
| **SSAT** | Support Satisfaction score (1-based survey metric) |
| **CVR** | Customer Value Rating |
| **DTC / DaysToClose** | Days from case creation to resolution |
| **Throughput** | Tickets per agent (calculated as tickets/distinct agents) |
| **NativeAgent** | The agent identity from the native staffing system (vs UDP employee system) |
| **Vendor** | Delivery partner company (Concentrix, Teleperformance, etc.) — derived from SupplierName |
| **Vendor Site** | Geographic site within a vendor (extracted from SupplierName after the hyphen) |
| **RankGroup** | Agent binned into Top/Middle/Bottom thirds by CoPilot usage |
| **AnyUsage (Event)** | Binary flag: 1 if the interaction row has any CoPilot usage (CaseSummaries, Conversations, EmailAssist, or AnswerAssist ≥ 1) |
| **Is Modern Work Professional** | Flag for agents belonging to recognized MW delivery partner vendors |
| **Commercial** | Support data from UDPCommercial (enterprise/commercial customers) |
| **Consumer** | Support data from UDPMLGCS (consumer customers) |
| **PCY** | Planning Category — organizational grouping for support tickets |

---

## 3. Report & Infrastructure IDs

| Property | Value |
|---|---|
| **Report Name** | 1. CoPilot |
| **Report ID** | `85b518b9-f512-4fd4-a693-28151556e818` |
| **Workspace** | MSS DnA COE Production |
| **Workspace ID** | `403be4e3-3c5f-46d2-ae47-c11a6664cf05` |
| **Semantic Model** | 1. CoPilot |
| **Semantic Model ID** | `042e627c-8497-45d5-acfd-ccb19b03b36a` |
| **Dataflow Name** | ChatGPT |
| **Dataflow ID** | `9c826c7f-a6aa-49ca-9ba6-3fcf81605720` |
| **Last Modified** | 2026-03-04 |
| **Report URL** | [Open Report](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/85b518b9-f512-4fd4-a693-28151556e818) |
| **Source Databases** | `udpsqlprod.database.windows.net/UDPCommercial`, `udpdatamartmst.database.windows.net/UDPMLGCS` |
| **Report-Level Filter** | `'CoPilot Usage'[DataSourceType] in ('Commercial')` |

### Source Databases

| Database | Server | Purpose |
|---|---|---|
| **UDPCommercial** | `udpsqlprod.database.windows.net` | Commercial/enterprise CoPilot interactions and knowledge-source telemetry |
| **UDPMLGCS** | `udpdatamartmst.database.windows.net` | Consumer CoPilot interactions |

---

## 4. End-to-End Data Pipeline

```
┌─────────────────────────┐     ┌──────────────────────┐     ┌─────────────────────┐     ┌──────────────┐
│  SQL Databases          │     │  Dataflow "ChatGPT"  │     │  Semantic Model     │     │  Report      │
│                         │────▶│                      │────▶│  "1. CoPilot"       │────▶│  "1. CoPilot"│
│  UDPCommercial          │     │  4 queries           │     │  8 tables           │     │  7 pages     │
│  UDPMLGCS               │     │  (2 source + 1 src   │     │  8 measures         │     │  35+ visuals │
│                         │     │   + 1 combine)       │     │  35 calc columns    │     │              │
└─────────────────────────┘     └──────────────────────┘     │  2 relationships    │     └──────────────┘
                                                             └─────────────────────┘
```

---

## 5. Report Pages & How to Use Them

| Page | Purpose | Key Visuals |
|---|---|---|
| **Page 1** | Weekly CoPilot usage overview | WOW usage % trend + total usage combo chart |
| **Page 2** | Survey-correlated CoPilot metrics | Pivot tables: vendor/site/agent with SSAT, CVR, Rating; SSAT trend line |
| **CoPilot Impacts old** | Legacy impact analysis with quality trends | CVR/DSAT/DTC/Tickets trend lines by week; User interactions pivot |
| **CoPilot Impacts** | Current impact analysis — usage vs quality by rank group | Detail table + pivot by Top/Middle/Bottom rank groups; DTC, SAT, Throughput charts |
| **CoPilot Usage 2** | Per-agent usage intensity and feedback | Feedback %, positive feedback %; usage per ticket and per user per day |
| **CoPilot Usage 1** | Raw interaction data by type and time | Usage by week (Email/Answer/Copy/Conversations); ThumbsUp/Down/Clear feedback; full detail table |
| **CoPilot Adoption** | Adoption tracking over time | % Active CoPilot Users by week/month; Ambassadors using/not using CoPilot |

**Textbox context from report authors:**
- *"These tables show usage for the last 30 days only and only for active CoPilot users in that time."* (CoPilot Impacts, CoPilot Usage 2)
- *"These filters are to select top and bottom 10% of copilot users by usage for the last 30 days"* (CoPilot Impacts old)
- *"This filter is only for Pilot teams and not for general usage"* (CoPilot Impacts old)

### How to Read the Main Pages

- **CoPilot Usage 1:** Start here when validating whether a usage event actually exists. This page is closest to the row-level `CoPilot Usage` table and exposes raw interaction types plus feedback counts.
- **CoPilot Usage 2:** Use this for per-agent comparison. It sits on top of the `CoPilotusers` calculated table and is the clearest place to compare usage density, feedback rate, and usage-per-ticket.
- **CoPilot Impacts:** This is the manager-facing impact page. It answers whether higher-usage cohorts (Top/Middle/Bottom rank groups) also differ in Throughput, DTC, and SAT.
- **CoPilot Adoption:** This is the weekly adoption denominator/numerator page. If adoption percentages look wrong, debug here first because it relies on the week-based case-to-usage matching logic.
- **Page 2 / CoPilot Impacts old:** Treat these as legacy analysis pages. They are still useful for historical survey views and older metrics, but they are not the cleanest starting point for debugging current business logic.

### Metadata Notes

- Some older pages still emit visual bindings with legacy names such as `ChatGPT` and `AllTickets` in the report metadata export.
- The current schema snapshot does **not** expose those as current semantic-model tables, so use `CoPilot Usage`, `DfMCases - Modern and SMB`, `DfmSurveys - Modern and SMB`, and `CoPilotusers` as the authoritative model objects when documenting or debugging lineage.

---

## 6. Semantic Model Schema

### 6.1 Tables & Key Column Groups

**CoPilot Usage** (84) — Core interaction data from dataflow
- *Identifiers:* EmployeeEmail, CurrentOwnerEmployeeKey, InteractionForSRNumber
- *People:* ManagerEmail, NativeAgentEmail, NativeEmployeeAlias, NativeTeamLineManager
- *Organization:* CompanyName, NativeCompanyName, NativeSiteName, DataSourceType
- *Time:* Interaction Date, Interaction Week, Interaction Year, Interaction Year/Month, Interaction Year/Month/Week
- *Usage counts:* CaseSummaries, Conversations, AgentAssist, EmailAssist, AnswerAssist
- *Feedback:* ThumbsUp, ThumbsDown, ThumbsClear, StatusGood, SendToCustomer, EditAndSend, Copy, Generated
- *Calculated:* Vendor, Vendor Site, MaskedNativeEmail, AnyUsage (Event), Total Usage (interactions), Total Usage (feedback), Is Modern Work Professional, HasMWTickets

**DfMCases - Modern and SMB** (12) — Ticket/case data
- *Identifiers:* ServiceRequestNumber, TicketNumber, SRNumber
- *People:* AgentEmail, EmployeeEmail, CurrentManager, ManagerEmail
- *Case details:* State, Case Status, Resolution, DaysToSolution, DaysToClose, RequestAge
- *Organization:* SupplierName, CompanyName, Vendor, Vendor Site, Internal Or External
- *Taxonomy:* PlanningCategory, PlanningCategoryBusiness, PlanningCategoryGroup, ServiceOffering, Technology
- *Time:* CreateDateTime, ClosedDateTime, Closed Week, Closed Year/Month, Closed Year/Month/Week
- *CoPilot link:* CoPilot Any Usage By User (b yWeek)

**DfmSurveys - Modern and SMB** (63) — Survey responses
- *Identifiers:* ServiceRequestNumber, FactSurveyKey, SurveyID
- *Scores:* Rating, SSAT, CVR, Verbatim
- *People:* SROwner, CurrentEmployeeEmail, NativeEmployeeAlias, Survey NativeAgent
- *Organization:* Vendor, Vendor Site, Internal Or External, UnknownSupplierName

**CoPilotusers** (18000) — Aggregated per-user stats (calculated table)
- *Identity:* Vendor, Vendor Site, EmployeeEmail, NativeEmployeeAlias, MaskedNativeEmail, NativeTeamLineManager
- *Stats (last 30 days):* Usage, Tickets, Feedback, FeedbackThumbsUp, FeedbackThumbsDown, DTC, SAT, Surveys
- *Ranking:* RankTopAgentUsage, RankTopVendorAgentUsage, RankTopVendorSiteAgentUsage, RankGroup

**DateRange** (17681) — Date dimension: Closed Year/Month, Closed Week, Closed Year/Month/Week

**UsersToDeliveryPartnersMapping** (16345) — Supplier Company (New), Email Alias, Masked, Alias, ManagerEmail

**PilotGroups** (17215) — PilotGroups (text list)

### 6.2 Model Design Notes

- **Hidden auto date tables exist but are not business tables.** The semantic model also contains multiple `LocalDateTable_*` and `DateTableTemplate_*` tables automatically generated by Power BI for date hierarchies. They are intentionally excluded from the business documentation.
- **`CoPilotusers` is not sourced from SQL or dataflow directly.** It is a calculated table built in DAX from `CoPilot Usage`, `DfMCases - Modern and SMB`, and `DfmSurveys - Modern and SMB`.
- **`DfMCoPilotDataSources` is an extracted dataflow query but not a documented semantic-model table.** It appears to support knowledge-source analysis outside the visible report model rather than driving a current report page directly.

### 6.3 Relationships

| From (PK) | To (FK) | Direction |
|---|---|---|
| DateRange[Closed Year/Month/Week] | DfMCases - Modern and SMB[Closed Year/Month/Week] | Single (DateRange → Cases) |
| DateRange[Closed Year/Month/Week] | CoPilot Usage[Interaction Year/Month/Week] | Single (DateRange → Usage) |

---

## 7. Report Metrics, DAX Measures & Calculated Columns

### 7.1 Explicit DAX Measures

#### CoPilot Usage Table
| Measure | Expression | Purpose |
|---|---|---|
| **Positive Feedback** | `DIVIDE(SUM([ThumbsUp]), SUM([ThumbsDown])+SUM([ThumbsUp]))` | Ratio of positive to total feedback |

#### DfMCases - Modern and SMB Table
| Measure | Expression | Purpose |
|---|---|---|
| **Active Users** | `CALCULATE(DISTINCTCOUNT([NativeAgentEmail]), [CoPilot Any Usage By User (b yWeek)]>0)` | Count of agents with any CoPilot usage that week |
| **% Active CoPilot Users** | `DIVIDE(DISTINCTCOUNT(with usage), DISTINCTCOUNT(all agents))` | Adoption rate |

#### CoPilotusers Table
| Measure | Expression | Purpose |
|---|---|---|
| **Total Usage per EmployeeEmail per day** | `DIVIDE(SUM(Usage), DISTINCTCOUNT(EmployeeEmail) * 20)` | Average daily usage intensity (assumes 20 working days) |
| **Total Usage per ticket** | `DIVIDE(SUM(Usage), SUM(Tickets))` | CoPilot usage density per ticket |
| **% Feedback** | `DIVIDE(SUM(Feedback), SUM(Usage))` | Feedback rate |
| **% Positive Feedback** | `DIVIDE(SUM(ThumbsUp), SUM(ThumbsDown)+SUM(ThumbsUp))` | Positive feedback ratio |
| **Throughput** | `DIVIDE(SUM(Tickets), DISTINCTCOUNT(NativeEmployeeAlias))` | Tickets per agent |

---

### 7.2 Calculated Columns - Business Logic

#### Vendor Identification (all 3 main tables)

The **Vendor** column appears on DfMCases, DfmSurveys, and CoPilot Usage with different derivation logic:

- **DfMCases:** Extracts vendor name from `[SupplierName]` by splitting on hyphen, with explicit overrides for Rhipe, NTT, Avanade (by manager), Allyis, Gigmos, Upwork, Concentrix/Convergys → Concentrix, Tek Experts → Teknowledge Global Ltd
- **DfmSurveys:** Same logic but first resolves "Unknown-Unknown" suppliers by looking up the agent's vendor from other survey rows or from Cases table
- **CoPilot Usage:** Simply uses `[NativeCompanyName]` from the native agent bridge table

#### Vendor Site Extraction
- **DfMCases/DfmSurveys:** `MID(SupplierName, after "-")` — extracts site location after hyphen
- **CoPilot Usage:** `LEFT(NativeSiteName, before "(")` — extracts site before parenthesis

#### Agent Email Masking
- **MaskedNativeEmail** (CoPilot Usage): Microsoft employees → show EmployeeKey only; external → show alias portion of NativeAgentEmail before "@"
- **Agent Email** (DfMCases): Internal → "Internal Agent"; External → actual AgentEmail

#### CoPilot-to-Ticket Cross-Reference
- **CoPilot Any Usage By User (b yWeek)** (DfMCases): Counts matching rows in CoPilot Usage where same agent + same week + same year/month has AnyUsage > 0. This is the key column that enables the adoption analysis.

#### Usage Classification
- **AnyUsage (Event)** (CoPilot Usage): Binary flag — 1 if any of CaseSummaries, Conversations, EmailAssist, or AnswerAssist ≥ 1
- **Total Usage (interactions)**: Sum of AgentAssist + CaseSummaries + Conversations + EmailAssist + AnswerAssist
- **Total Usage (feedback)**: Sum of ThumbsDown + ThumbsUp + StatusGood + ThumbsClear
- **Is Modern Work Professional**: Checks Vendor against a hardcoded list of 20 recognized MW delivery partners

#### CoPilotusers — Aggregated Stats (last 30 days)
- **Usage**: Per-user sum of Total Usage (interactions) in last 30 days
- **Tickets**: Distinct ticket count for the user in last 30 days (O365 Commercial only) — tries both EmployeeEmail and NativeEmployeeAlias, uses max
- **DTC**: Average DaysToClose for the user's tickets in last 30 days — same dual-lookup logic
- **SAT**: Average SSAT from surveys for the user in last 30 days
- **Surveys**: Distinct survey count for the user in last 30 days
- **RankTopAgentUsage / RankTopVendorAgentUsage / RankTopVendorSiteAgentUsage**: RANK(DENSE) by Usage, optionally partitioned by vendor or vendor+site
- **RankGroup**: Splits agents into Top/Middle/Bottom thirds based on rank

### 7.3 Implicit Metrics Used in Report Visuals

Many report visuals rely on implicit Power BI aggregations rather than explicit measures. These are the metrics users actually see on-page even when they do not exist as named DAX measures.

| Visual Metric | DAX Equivalent | Used On Pages | Meaning |
|---|---|---|---|
| Survey count | `COUNT('DfmSurveys - Modern and SMB'[FactSurveyKey])` | Page 2, CoPilot Impacts old | Number of survey responses |
| Average Rating | `AVERAGE('DfmSurveys - Modern and SMB'[Rating])` | Page 2, CoPilot Impacts old | Mean survey rating |
| Average SSAT | `AVERAGE('DfmSurveys - Modern and SMB'[SSAT])` | Page 2, CoPilot Impacts old | Mean satisfaction score |
| Average CVR | `AVERAGE('DfmSurveys - Modern and SMB'[CVR])` | Page 2, CoPilot Impacts old | Mean customer-verbatim response metric |
| Total Usage | `SUM('CoPilotusers'[Usage])` | CoPilot Impacts, CoPilot Usage 2 | Total 30-day usage volume by cohort/agent |
| Total Feedback | `SUM('CoPilotusers'[Feedback])` | CoPilot Usage 2 | Total feedback volume |
| Ticket volume | `COUNT('DfMCases - Modern and SMB'[TicketNumber])` | CoPilot Adoption | Ticket denominator for adoption views |
| Agent volume | `COUNT('DfMCases - Modern and SMB'[NativeAgentEmail])` | CoPilot Adoption | Agent count before the active-user filter |
| Usage marker count | `COUNTNONBLANK('DfMCases - Modern and SMB'[CoPilot Any Usage By User (b yWeek)])` | CoPilot Adoption | Number of agent-week rows with matched CoPilot usage |

**Note:** The report metadata export also surfaces legacy items such as `WOW usage %`, `Usage (total)`, and `HasTickets` on older visuals, but the current schema snapshot did not expose their formulas. Treat those as legacy report artifacts until re-extracted from a fuller metadata dump.

---

## 8. Dataflow: Query Structure (4 Queries)

### Parameters

The supplied M-code extract references two parameters but does not include their standalone Power Query definitions. Their values are therefore documented conceptually rather than from direct parameter objects.

| Parameter | Used In | Purpose |
|---|---|---|
| `days` | All SQL queries | Lookback period (negative integer, e.g., -60 or -90) |
| `Enddate` | All SQL queries | End date boundary for the query window |

### Source Queries

| Query | Database | Main Fact Table | DataSourceType | Key Filter |
|---|---|---|---|---|
| DfMCoPilotDataCommercial | UDPCommercial | vwFactCopilotInteraction | Commercial | InteractionType <> 'Available', ResponseStatus = 'Good', last @days |
| DfMCoPilotDataConsumer | UDPMLGCS | vwFactCopilotInteractionConsumer | Consumer | Same filters as Commercial |
| DfMCoPilotDataSources | UDPCommercial | vwBridgeCopilotInteractionToKnowledgeSources | N/A | ResponseStatus = 'Good' |

### Output Query

| Query | Sources Combined | Post-Processing |
|---|---|---|
| CombinedCoPilotData | DfMCoPilotDataConsumer + DfMCoPilotDataCommercial | Type cast NativeEmployeeCurrentLineOfBusiness, NativePrimaryTechnicalAdvisorEmail, NativeSecondaryTechnicalAdvisorEmail to text; replace errors with null |

---

## 9. Complete SQL Logic - Source Queries

This section documents the SQL running inside the CoPilot dataflow, using the same appendix-style pattern as the stronger reference report docs in this repo.

> **How to read this section:** Each query starts with a short business summary explaining what the query produces and why it exists. Technical details such as JOIN trees, WHERE clauses, CTE structure, and the full SQL are in collapsible blocks so you can open them only when you need to debug or modify the query.

### DfMCoPilotDataCommercial

**What it does:** Builds the Commercial CoPilot interaction dataset from `UDPCommercial`. Each row is an employee-date grain grouped interaction summary, with one branch for interactions tied to a ticket and a second branch for interactions tied directly to another employee without a ticket.

**Why it matters:** This is the primary upstream feed for the semantic-model `CoPilot Usage` table. The report-level filter later hides the Consumer rows, so this Commercial branch is what most visible report pages actually use by default.

**Key columns produced:**

| Column Group | Key Columns | Business Purpose |
|---|---|---|
| Identity | `EmployeeEmail`, `CurrentOwnerEmployeeKey`, `ManagerEmail`, `CompanyName` | Agent identity and manager/vendor context |
| Ticket linkage | `InteractionForSRNumber` | Distinguishes ticket-bound interactions from user-bound interactions |
| Time | `InteractionDate` | Daily grouping grain |
| Usage types | `CaseSummaries`, `Conversations`, `AgentAssist`, `EmailAssist`, `AnswerAssist` | Core CoPilot usage metrics by scenario type |
| Feedback/actions | `StatusGood`, `ThumbsDown`, `ThumbsClear`, `SendToCustomer`, `ThumbsUp`, `EditAndSend`, `Copy`, `Generated` | User action and feedback telemetry |
| Text payload | `Verbatim` | Concatenated free-text prompt/response traces |
| Native staffing columns | `NativeAgentEmail`, `NativeEmployeeAlias`, `NativeEmployeeCurrentLineOfBusiness`, `NativePrimaryTechnicalAdvisorEmail`, `NativeSecondaryTechnicalAdvisorEmail`, `NativeCompanyName`, `NativeSiteName`, `NativeTeamLineManager` | Vendor/site/LOB enrichment used later in DAX |
| Source marker | `DataSourceType='Commercial'` | Distinguishes Commercial vs Consumer once both are unioned |

**Business logic in the SQL:**
- The query collapses event-level telemetry into daily usage counts per employee.
- Scenario names are normalized inside the `SUM(CASE...)` blocks, so multiple spellings such as `CaseSummary` and `Case summary` land in the same metric.
- The first SELECT attributes usage to `CreatedByEmployeeKey`, while the second attributes usage to `InteractionForEmployeeKey`; together they capture both self-usage and usage performed for another employee.
- A large commented CTE block exists in the source M code for ticket scoping and internal-employee expansion, but it is not executed in the active query.

<details>
<summary><b>Commercial SQL - FROM & JOIN Tree</b></summary>

```
Branch 1: ticket-linked interactions

dbo.vwFactCopilotInteraction B                            ← interaction events
    LEFT JOIN vwDimEmployeeSecure EM
        ON B.CreatedByEmployeeKey = EM.EmployeeKey            ← agent identity for creator
    LEFT JOIN vwBridgeNativeAgentEmployee br
        ON EM.EmployeeKey = br.EmployeeKey
     AND B.IsEUSchrems = br.IsEUSchrems
     AND br.DataSourceKey = 203                             ← native staffing/vendor/site enrichment


Branch 2: user-linked interactions

dbo.vwFactCopilotInteraction B                            ← interaction events
    LEFT JOIN vwDimEmployeeSecure EM
        ON B.InteractionForEmployeeKey = EM.EmployeeKey       ← attributed employee identity
    LEFT JOIN vwBridgeNativeAgentEmployee br
        ON EM.EmployeeKey = br.EmployeeKey
     AND B.IsEUSchrems = br.IsEUSchrems
     AND br.DataSourceKey = 203                             ← native staffing/vendor/site enrichment
```

</details>

<details>
<summary><b>Commercial SQL - WHERE Clause (Business Filters)</b></summary>

```sql
WHERE
    [InteractionType] <> 'Available'
    AND ISNULL([ResponseStatus], 'Good') = 'Good'
    AND B.CreatedDateTime >= DATEADD(DAY, @days, GETUTCDATE())
```

**Filter Logic Explained:**

| Filter | Why It Exists |
|---|---|
| `InteractionType <> 'Available'` | Excludes availability/heartbeat style events that do not represent real CoPilot usage |
| `ISNULL(ResponseStatus, 'Good') = 'Good'` | Keeps successful responses and treats nulls as acceptable instead of dropping them |
| `CreatedDateTime >= DATEADD(DAY, @days, GETUTCDATE())` | Applies the rolling lookback window controlled by the dataflow parameter |
| `InteractionForEmployeeKey <> -1` (branch 2 only) | Ensures the attributed employee exists for the user-linked branch |

</details>

<details>
<summary><b>Commercial SQL - Full SQL</b></summary>

```sql
DECLARE @days AS INT;
DECLARE @Enddate AS DATETIME;
SET @days = <days parameter>;
SET @EndDate = <Enddate parameter>;

-- Ticket-linked interactions
SELECT
        em.EmployeeEmail,
        em.EmployeeKey AS CurrentOwnerEmployeeKey,
        InteractionForSRNumber,
        em.ManagerEmail,
        em.CompanyName,
        CONVERT(date, b.CreatedDateTime) AS InteractionDate,
        SUM(CASE WHEN b.ScenarioType IN ('CaseSummary', 'Case summary', 'Timeline highlights') THEN 1 ELSE 0 END) AS CaseSummaries,
        SUM(CASE WHEN b.ScenarioType IN ('ConversationSummary', 'Live conversation summary', 'Live conversation response') THEN 1 ELSE 0 END) AS Conversations,
        SUM(CASE WHEN b.ScenarioType = 'AgentAssist' THEN 1 ELSE 0 END) AS AgentAssist,
        SUM(CASE WHEN b.ScenarioType IN ('EmailAssist', 'Write an email') THEN 1 ELSE 0 END) AS EmailAssist,
        SUM(CASE WHEN b.ScenarioType IN ('AnswerAssist', 'Knowledge draft assist', 'Ask a question') THEN 1 ELSE 0 END) AS AnswerAssist,
        SUM(CASE WHEN b.ResponseStatus = 'Good' THEN 1 ELSE 0 END) AS StatusGood,
        SUM(CASE WHEN b.InteractionType = 'ThumbsDown' THEN 1 ELSE 0 END) AS ThumbsDown,
        SUM(CASE WHEN b.InteractionType = 'ThumbsClear' THEN 1 ELSE 0 END) AS ThumbsClear,
        SUM(CASE WHEN b.InteractionType = 'SendToCustomer' THEN 1 ELSE 0 END) AS SendToCustomer,
        SUM(CASE WHEN b.InteractionType = 'ThumbsUp' THEN 1 ELSE 0 END) AS ThumbsUp,
        SUM(CASE WHEN b.InteractionType = 'EditAndSend' THEN 1 ELSE 0 END) AS EditAndSend,
        SUM(CASE WHEN b.InteractionType = 'Copy' THEN 1 ELSE 0 END) AS [Copy],
        SUM(CASE WHEN b.InteractionType = 'Generated' THEN 1 ELSE 0 END) AS [Generated],
        STRING_AGG(b.Verbatim, ',') AS Verbatim,
        br.NativeAgentEmail,
        br.NativeEmployeeAlias,
        br.NativeEmployeeCurrentLineOfBusiness,
        br.NativePrimaryTechnicalAdvisorEmail,
        br.NativeSecondaryTechnicalAdvisorEmail,
        br.NativeCompanyName,
        br.NativeSiteName,
        br.NativeTeamLineManager,
        'Commercial' AS DataSourceType
FROM dbo.vwFactCopilotInteraction AS B
LEFT JOIN vwDimEmployeeSecure AS EM
        ON b.CreatedByEmployeeKey = em.EmployeeKey
LEFT JOIN vwBridgeNativeAgentEmployee br
        ON em.EmployeeKey = br.EmployeeKey
     AND b.IsEUSchrems = br.IsEUSchrems
     AND br.DataSourceKey = 203
WHERE
        [InteractionType] <> 'Available'
        AND ISNULL([ResponseStatus], 'Good') = 'Good'
        AND B.CreatedDateTime >= DATEADD(DAY, @days, GETUTCDATE())
GROUP BY
        em.EmployeeEmail,
        em.EmployeeKey,
        em.ManagerEmail,
        em.CompanyName,
        CONVERT(date, b.CreatedDateTime),
        InteractionForSRNumber,
        br.NativeAgentEmail,
        br.NativeEmployeeAlias,
        br.NativeEmployeeCurrentLineOfBusiness,
        br.NativePrimaryTechnicalAdvisorEmail,
        br.NativeSecondaryTechnicalAdvisorEmail,
        br.NativeCompanyName,
        br.NativeSiteName,
        br.NativeTeamLineManager

UNION

-- User-linked interactions
SELECT
        em.EmployeeEmail,
        em.EmployeeKey AS CurrentOwnerEmployeeKey,
        NULL AS InteractionForSRNumber,
        em.ManagerEmail AS ManagerEmail,
        em.CompanyName,
        CONVERT(date, b.CreatedDateTime) AS InteractionDate,
        SUM(CASE WHEN b.ScenarioType IN ('CaseSummary', 'Case summary', 'Timeline highlights') THEN 1 ELSE 0 END) AS CaseSummaries,
        SUM(CASE WHEN b.ScenarioType IN ('ConversationSummary', 'Live conversation summary', 'Live conversation response') THEN 1 ELSE 0 END) AS Conversations,
        SUM(CASE WHEN b.ScenarioType = 'AgentAssist' THEN 1 ELSE 0 END) AS AgentAssist,
        SUM(CASE WHEN b.ScenarioType IN ('EmailAssist', 'Write an email') THEN 1 ELSE 0 END) AS EmailAssist,
        SUM(CASE WHEN b.ScenarioType IN ('AnswerAssist', 'Knowledge draft assist', 'Ask a question') THEN 1 ELSE 0 END) AS AnswerAssist,
        SUM(CASE WHEN b.ResponseStatus = 'Good' THEN 1 ELSE 0 END) AS StatusGood,
        SUM(CASE WHEN b.InteractionType = 'ThumbsDown' THEN 1 ELSE 0 END) AS ThumbsDown,
        SUM(CASE WHEN b.InteractionType = 'ThumbsClear' THEN 1 ELSE 0 END) AS ThumbsClear,
        SUM(CASE WHEN b.InteractionType = 'SendToCustomer' THEN 1 ELSE 0 END) AS SendToCustomer,
        SUM(CASE WHEN b.InteractionType = 'ThumbsUp' THEN 1 ELSE 0 END) AS ThumbsUp,
        SUM(CASE WHEN b.InteractionType = 'EditAndSend' THEN 1 ELSE 0 END) AS EditAndSend,
        SUM(CASE WHEN b.InteractionType = 'Copy' THEN 1 ELSE 0 END) AS [Copy],
        SUM(CASE WHEN b.InteractionType = 'Generated' THEN 1 ELSE 0 END) AS [Generated],
        STRING_AGG(b.Verbatim, ',') AS Verbatim,
        br.NativeAgentEmail,
        br.NativeEmployeeAlias,
        br.NativeEmployeeCurrentLineOfBusiness,
        br.NativePrimaryTechnicalAdvisorEmail,
        br.NativeSecondaryTechnicalAdvisorEmail,
        br.NativeCompanyName,
        br.NativeSiteName,
        br.NativeTeamLineManager,
        'Commercial' AS DataSourceType
FROM dbo.vwFactCopilotInteraction AS B
LEFT JOIN vwDimEmployeeSecure AS EM
        ON b.InteractionForEmployeeKey = em.EmployeeKey
LEFT JOIN vwBridgeNativeAgentEmployee br
        ON em.EmployeeKey = br.EmployeeKey
     AND b.IsEUSchrems = br.IsEUSchrems
     AND br.DataSourceKey = 203
WHERE
        [InteractionType] <> 'Available'
        AND b.InteractionForEmployeeKey <> -1
        AND ISNULL([ResponseStatus], 'Good') = 'Good'
        AND B.CreatedDateTime >= DATEADD(DAY, @days, GETUTCDATE())
GROUP BY
        em.EmployeeEmail,
        em.EmployeeKey,
        em.ManagerEmail,
        em.CompanyName,
        CONVERT(date, b.CreatedDateTime),
        br.NativeAgentEmail,
        br.NativeEmployeeAlias,
        br.NativeEmployeeCurrentLineOfBusiness,
        br.NativePrimaryTechnicalAdvisorEmail,
        br.NativeSecondaryTechnicalAdvisorEmail,
        br.NativeCompanyName,
        br.NativeSiteName,
        br.NativeTeamLineManager;
```

</details>

### DfMCoPilotDataConsumer

**What it does:** Builds the Consumer interaction dataset from `UDPMLGCS` using the same overall shape as the Commercial query so both can be unioned cleanly in `CombinedCoPilotData`.

**Why it matters:** Even though the report defaults to Commercial-only rows, the Consumer branch is already in the model. If someone removes the report-level filter or reuses the semantic model elsewhere, this query becomes visible immediately.

**Key differences from Commercial:**
- Uses `vwFactCopilotInteractionConsumer` instead of `vwFactCopilotInteraction`
- Uses `vwDimEmployee` rather than `vwDimEmployeeSecure`
- Uses `vwDimEmployeeCompany` to resolve `CompanyName`
- Fills native-agent fields directly from the employee dimension rather than the native-agent bridge

<details>
<summary><b>Consumer SQL - FROM & JOIN Tree</b></summary>

```
Branch 1: ticket-linked interactions

dbo.vwFactCopilotInteractionConsumer B                    ← consumer interaction events
    LEFT JOIN vwDimEmployee EM
        ON B.CreatedByEmployeeKey = EM.EmployeeKey            ← creator identity
    LEFT JOIN vwDimEmployeeCompany ec
        ON ec.CompanyKey = em.EmployeeCompanyKey              ← company name enrichment


Branch 2: user-linked interactions

dbo.vwFactCopilotInteractionConsumer B                    ← consumer interaction events
    LEFT JOIN vwDimEmployee EM
        ON B.InteractionForEmployeeKey = EM.EmployeeKey       ← attributed employee identity
    LEFT JOIN vwDimEmployeeCompany ec
        ON ec.CompanyKey = em.EmployeeCompanyKey              ← company name enrichment
```

</details>

<details>
<summary><b>Consumer SQL - WHERE Clause (Business Filters)</b></summary>

```sql
WHERE
    [InteractionType] <> 'Available'
    AND ISNULL([ResponseStatus], 'Good') = 'Good'
    AND B.CreatedDateTime >= DATEADD(DAY, @days, GETUTCDATE())
```

**Filter Logic Explained:**

| Filter | Why It Exists |
|---|---|
| `InteractionType <> 'Available'` | Drops non-usage availability events |
| `ISNULL([ResponseStatus], 'Good') = 'Good'` | Keeps successful interactions and treats null responses as acceptable |
| `CreatedDateTime >= DATEADD(DAY, @days, GETUTCDATE())` | Uses the same rolling lookback as the Commercial branch |
| `InteractionForEmployeeKey <> -1` (branch 2 only) | Requires a valid target employee for the attributed-user branch |

</details>

<details>
<summary><b>Consumer SQL - Full SQL</b></summary>

```sql
DECLARE @days AS INT;
DECLARE @Enddate AS DATETIME;
SET @days = <days parameter>;
SET @EndDate = <Enddate parameter>;

-- Ticket-linked interactions
SELECT
        em.EmployeeEmail,
        em.EmployeeKey AS CurrentOwnerEmployeeKey,
        InteractionForSRNumber,
        em.ManagerEmail,
        ec.CompanyName,
        CONVERT(date, b.CreatedDateTime) AS InteractionDate,
        SUM(CASE WHEN b.ScenarioType IN ('CaseSummary', 'Case summary', 'Timeline highlights') THEN 1 ELSE 0 END) AS CaseSummaries,
        SUM(CASE WHEN b.ScenarioType IN ('ConversationSummary', 'Live conversation summary', 'Live conversation response') THEN 1 ELSE 0 END) AS Conversations,
        SUM(CASE WHEN b.ScenarioType = 'AgentAssist' THEN 1 ELSE 0 END) AS AgentAssist,
        SUM(CASE WHEN b.ScenarioType IN ('EmailAssist', 'Write an email') THEN 1 ELSE 0 END) AS EmailAssist,
        SUM(CASE WHEN b.ScenarioType IN ('AnswerAssist', 'Knowledge draft assist', 'Ask a question') THEN 1 ELSE 0 END) AS AnswerAssist,
        SUM(CASE WHEN b.ResponseStatus = 'Good' THEN 1 ELSE 0 END) AS StatusGood,
        SUM(CASE WHEN b.InteractionType = 'ThumbsDown' THEN 1 ELSE 0 END) AS ThumbsDown,
        SUM(CASE WHEN b.InteractionType = 'ThumbsClear' THEN 1 ELSE 0 END) AS ThumbsClear,
        SUM(CASE WHEN b.InteractionType = 'SendToCustomer' THEN 1 ELSE 0 END) AS SendToCustomer,
        SUM(CASE WHEN b.InteractionType = 'ThumbsUp' THEN 1 ELSE 0 END) AS ThumbsUp,
        SUM(CASE WHEN b.InteractionType = 'EditAndSend' THEN 1 ELSE 0 END) AS EditAndSend,
        SUM(CASE WHEN b.InteractionType = 'Copy' THEN 1 ELSE 0 END) AS [Copy],
        SUM(CASE WHEN b.InteractionType = 'Generated' THEN 1 ELSE 0 END) AS [Generated],
        STRING_AGG(CONVERT(varchar(20), b.Verbatim), ',') AS Verbatim,
        NULL AS NativeEmployeeCurrentLineOfBusiness,
        NULL AS NativePrimaryTechnicalAdvisorEmail,
        NULL AS NativeSecondaryTechnicalAdvisorEmail,
        em.EmployeeEmail AS NativeAgentEmail,
        em.EmployeeEmail AS NativeEmployeeAlias,
        em.Vendor AS NativeCompanyName,
        em.Site AS NativeSiteName,
        em.ManagerEmail AS NativeTeamLineManager,
        'Consumer' AS DataSourceType
FROM dbo.vwFactCopilotInteractionConsumer AS B
LEFT JOIN vwDimEmployee AS EM
        ON b.CreatedByEmployeeKey = em.EmployeeKey
LEFT JOIN vwDimEmployeeCompany AS ec
        ON ec.CompanyKey = em.EmployeeCompanyKey
WHERE
        [InteractionType] <> 'Available'
        AND ISNULL([ResponseStatus], 'Good') = 'Good'
        AND B.CreatedDateTime >= DATEADD(DAY, @days, GETUTCDATE())
GROUP BY
        em.EmployeeEmail,
        em.EmployeeKey,
        em.ManagerEmail,
        ec.CompanyName,
        CONVERT(date, b.CreatedDateTime),
        InteractionForSRNumber,
        em.Vendor,
        em.Site

UNION

-- User-linked interactions
SELECT
        em.EmployeeEmail,
        em.EmployeeKey AS CurrentOwnerEmployeeKey,
        NULL AS InteractionForSRNumber,
        em.ManagerEmail AS ManagerEmail,
        ec.CompanyName,
        CONVERT(date, b.CreatedDateTime) AS InteractionDate,
        SUM(CASE WHEN b.ScenarioType IN ('CaseSummary', 'Case summary', 'Timeline highlights') THEN 1 ELSE 0 END) AS CaseSummaries,
        SUM(CASE WHEN b.ScenarioType IN ('ConversationSummary', 'Live conversation summary', 'Live conversation response') THEN 1 ELSE 0 END) AS Conversations,
        SUM(CASE WHEN b.ScenarioType = 'AgentAssist' THEN 1 ELSE 0 END) AS AgentAssist,
        SUM(CASE WHEN b.ScenarioType IN ('EmailAssist', 'Write an email') THEN 1 ELSE 0 END) AS EmailAssist,
        SUM(CASE WHEN b.ScenarioType IN ('AnswerAssist', 'Knowledge draft assist', 'Ask a question') THEN 1 ELSE 0 END) AS AnswerAssist,
        SUM(CASE WHEN b.ResponseStatus = 'Good' THEN 1 ELSE 0 END) AS StatusGood,
        SUM(CASE WHEN b.InteractionType = 'ThumbsDown' THEN 1 ELSE 0 END) AS ThumbsDown,
        SUM(CASE WHEN b.InteractionType = 'ThumbsClear' THEN 1 ELSE 0 END) AS ThumbsClear,
        SUM(CASE WHEN b.InteractionType = 'SendToCustomer' THEN 1 ELSE 0 END) AS SendToCustomer,
        SUM(CASE WHEN b.InteractionType = 'ThumbsUp' THEN 1 ELSE 0 END) AS ThumbsUp,
        SUM(CASE WHEN b.InteractionType = 'EditAndSend' THEN 1 ELSE 0 END) AS EditAndSend,
        SUM(CASE WHEN b.InteractionType = 'Copy' THEN 1 ELSE 0 END) AS [Copy],
        SUM(CASE WHEN b.InteractionType = 'Generated' THEN 1 ELSE 0 END) AS [Generated],
        STRING_AGG(CONVERT(varchar(20), b.Verbatim), ',') AS Verbatim,
        NULL AS NativeEmployeeCurrentLineOfBusiness,
        NULL AS NativePrimaryTechnicalAdvisorEmail,
        NULL AS NativeSecondaryTechnicalAdvisorEmail,
        em.EmployeeEmail AS NativeAgentEmail,
        em.EmployeeEmail AS NativeEmployeeAlias,
        em.Vendor AS NativeCompanyName,
        em.Site AS NativeSiteName,
        em.ManagerEmail AS NativeTeamLineManager,
        'Consumer' AS DataSourceType
FROM dbo.vwFactCopilotInteractionConsumer AS B
LEFT JOIN vwDimEmployee AS EM
        ON b.InteractionForEmployeeKey = em.EmployeeKey
LEFT JOIN vwDimEmployeeCompany AS ec
        ON ec.CompanyKey = em.EmployeeCompanyKey
WHERE
        [InteractionType] <> 'Available'
        AND b.InteractionForEmployeeKey <> -1
        AND ISNULL([ResponseStatus], 'Good') = 'Good'
        AND B.CreatedDateTime >= DATEADD(DAY, @days, GETUTCDATE())
GROUP BY
        em.EmployeeEmail,
        em.EmployeeKey,
        em.ManagerEmail,
        ec.CompanyName,
        CONVERT(date, b.CreatedDateTime),
        em.Vendor,
        em.Site;
```

</details>

### DfMCoPilotDataSources

**What it does:** Produces knowledge-source telemetry for CoPilot interactions, counting which URLs were used and whether those requests later received thumbs-up or thumbs-down feedback.

**Why it matters:** This query does not currently surface as a documented semantic-model table, but it is valuable for prompt/knowledge quality analysis and future debugging when someone asks which sources agents actually consumed.

**CTE design:**
1. `tickets` identifies MW-relevant ticket owners from DfM support data.
2. `Internal1`, `Internal2`, and `Internal3` expand an internal management hierarchy rooted at `makhadeer`.
3. `Internal4` unions those employee sets into the final eligible employee list.
4. The main SELECT joins knowledge-source rows back to interaction events and aggregates by source URL, timestamp, and employee.

<details>
<summary><b>DataSources SQL - CTE Flow</b></summary>

```
tickets
    ├─ Source: vwFactSupportServiceRequest + planning category + queue + employee + detail
    ├─ Purpose: define MW/DfM ticket-owner scope
    ▼
Internal1
    ├─ Source: vwDimEmployee
    ├─ Purpose: direct reports under manager 'makhadeer'
    ▼
Internal2
    ├─ Source: vwDimEmployee joined to Internal1
    ├─ Purpose: next level in hierarchy
    ▼
Internal3
    ├─ Source: vwDimEmployee joined to Internal2
    ├─ Purpose: third level in hierarchy
    ▼
Internal4
    ├─ Source: UNION of ticket owners + Internal1 + Internal2 + Internal3
    ├─ Purpose: final scoped employee set used for the query
    ▼
Main SELECT
    ├─ vwBridgeCopilotInteractionToKnowledgeSources A
    ├─ INNER JOIN vwFactCopilotInteraction B
    ├─ INNER JOIN Internal4 TK
    └─ LEFT JOIN vwDimEmployee EM
```

</details>

<details>
<summary><b>DataSources SQL - FROM & JOIN Tree</b></summary>

```
tickets CTE

vwFactSupportServiceRequest sr                           ← DfM tickets
    LEFT JOIN vwDimPlanningCategory pcy                   ← MW/CSS planning-category filter
    LEFT JOIN vwDimQueue qu                               ← queue exclusions and partner-center inclusions
    LEFT JOIN vwDimEmployee em                            ← ticket owner identity
    LEFT JOIN vwDimSupportServiceRequestDetail sd         ← created/closed dates + SR type


Main SELECT

dbo.vwBridgeCopilotInteractionToKnowledgeSources A      ← URL-level source records
    INNER JOIN dbo.vwFactCopilotInteraction B
        ON A.RequestId = B.ScenarioRequestId                ← tie source URLs to actual interaction events
    INNER JOIN Internal4 TK
        ON B.CreatedByEmployeeKey = TK.EmployeeKey          ← restrict to scoped employee population
    LEFT JOIN vwDimEmployee EM
        ON B.CreatedByEmployeeKey = EM.EmployeeKey          ← readable employee email
```

</details>

<details>
<summary><b>DataSources SQL - WHERE Clause (Business Filters)</b></summary>

```sql
-- tickets CTE
WHERE
    sr.DataSourceKey = 203
    AND (
                sd.CreatedTime >= DATEADD(DAY, @days, GETUTCDATE())
                OR CAST(sd.ClosedDateTime AS date) >= DATEADD(DAY, @days, GETUTCDATE())
                OR sd.ClosedDateTime IS NULL
            )
    AND sr.IsCubeFlag = 1
    AND IsPurged = 'No'
    AND qu.QueueName <> 'MSaaS Rave Transfers'
    AND sd.ServiceRequestType IN ('Incident', 'Non-Incident')
    AND (
                pcy.PlanningCategoryBusiness IN ('Core - CSS Modern Work SBU', 'Core - CSS MSS SBU')
                OR sr.IsM365SR = 1
                OR qu.QueueName IN (
                        'MSaaS PC Partner EMEA (NNE)',
                        'MSaas Global PC Partner EN',
                        'MSaas Global PC Partner EN-DP',
                        'PCTS Partner EN - Allyis'
                )
            )

-- main SELECT
WHERE
    ISNULL([ResponseStatus], 'Good') = 'Good'
```

**Filter Logic Explained:**

| Filter | Why It Exists |
|---|---|
| `sr.DataSourceKey = 203` | Limits to the DfM pipeline |
| Created/closed/open window logic | Keeps recent tickets plus still-open ones |
| `sr.IsCubeFlag = 1` | Excludes invalid transfer/cube-excluded rows |
| `IsPurged = 'No'` | Excludes purged/anonymized rows |
| `qu.QueueName <> 'MSaaS Rave Transfers'` | Explicitly excludes Rave transfer noise |
| `ServiceRequestType IN ('Incident', 'Non-Incident')` | Keeps only real support case types |
| MW PCY / IsM365SR / partner-center queue logic | Broadens the scoped employee pool to the relevant MW-related population |
| `ISNULL([ResponseStatus], 'Good') = 'Good'` | Only counts knowledge-source events tied to valid responses |

</details>

<details>
<summary><b>DataSources SQL - Full SQL</b></summary>

```sql
DECLARE @days AS INT;
DECLARE @Enddate AS DATETIME;
SET @days = <days parameter>;
SET @EndDate = <Enddate parameter>;

WITH tickets AS (
        SELECT DISTINCT
                em.EmployeeEmail,
                sr.CurrentOwnerEmployeeKey,
                em.ManagerEmail,
                em.CompanyName
        FROM vwFactSupportServiceRequest sr
        LEFT JOIN vwDimPlanningCategory AS pcy
                ON sr.PlanningCategoryKey = pcy.PlanningCategoryKey
        LEFT JOIN vwDimQueue AS qu
                ON qu.QueueKey = sr.QueueKey
        LEFT JOIN vwDimEmployee AS em
                ON sr.CurrentOwnerEmployeeKey = em.EmployeeKey
        LEFT JOIN vwDimSupportServiceRequestDetail AS sd
                ON sd.ServiceRequestNumber = sr.ServiceRequestNumber
        WHERE
                sr.DataSourceKey = 203
                AND (
                        sd.CreatedTime >= DATEADD(DAY, @days, GETUTCDATE())
                        OR CAST(sd.ClosedDateTime AS date) >= DATEADD(DAY, @days, GETUTCDATE())
                        OR sd.ClosedDateTime IS NULL
                )
                AND sr.IsCubeFlag = 1
                AND IsPurged = 'No'
                AND qu.QueueName <> 'MSaaS Rave Transfers'
                AND sd.ServiceRequestType IN ('Incident', 'Non-Incident')
                AND (
                        pcy.PlanningCategoryBusiness IN ('Core - CSS Modern Work SBU', 'Core - CSS MSS SBU')
                        OR sr.IsM365SR = 1
                        OR qu.QueueName IN (
                                'MSaaS PC Partner EMEA (NNE)',
                                'MSaas Global PC Partner EN',
                                'MSaas Global PC Partner EN-DP',
                                'PCTS Partner EN - Allyis'
                        )
                )
),
Internal1 AS (
        SELECT
                E.EmployeeEmail,
                e.EmployeeKey,
                e.ManagerEmail
        FROM vwDimEmployee AS E
        WHERE ManagerEmail IN ('makhadeer')
            AND e.IsCurrent = 'Yes'
),
Internal2 AS (
        SELECT
                E.EmployeeEmail,
                e.EmployeeKey,
                e.ManagerEmail
        FROM vwDimEmployee AS E
        INNER JOIN Internal1 AS i1
                ON i1.EmployeeEmail = e.ManagerEmail
        WHERE e.IsCurrent = 'Yes'
),
Internal3 AS (
        SELECT
                E.EmployeeEmail,
                e.EmployeeKey,
                e.ManagerEmail
        FROM vwDimEmployee AS E
        INNER JOIN Internal2 AS i1
                ON i1.EmployeeEmail = e.ManagerEmail
        WHERE e.IsCurrent = 'Yes'
),
Internal4 AS (
        SELECT DISTINCT CurrentOwnerEmployeeKey AS EmployeeKey FROM tickets
        UNION
        SELECT DISTINCT EmployeeKey FROM Internal2
        UNION
        SELECT DISTINCT EmployeeKey FROM Internal1
        UNION
        SELECT DISTINCT EmployeeKey FROM Internal3
)
SELECT
        COUNT(DISTINCT RequestID) AS Requests,
        KnowledgeSourceURL,
        COUNT(DISTINCT CASE WHEN b.InteractionType = 'ThumbsUp' THEN RequestID ELSE NULL END) AS ThumbsUp,
        COUNT(DISTINCT CASE WHEN b.InteractionType = 'ThumbsDown' THEN RequestID ELSE NULL END) AS ThumbsDown,
        b.CreatedDateTime,
        em.EmployeeEmail
FROM dbo.vwBridgeCopilotInteractionToKnowledgeSources AS A
INNER JOIN dbo.vwFactCopilotInteraction AS B
        ON a.RequestId = b.ScenarioRequestId
INNER JOIN Internal4 AS TK
        ON b.CreatedByEmployeeKey = TK.EmployeeKey
LEFT JOIN vwDimEmployee AS EM
        ON B.CreatedByEmployeeKey = em.EmployeeKey
WHERE
        ISNULL([ResponseStatus], 'Good') = 'Good'
GROUP BY
        KnowledgeSourceURL,
        b.CreatedDateTime,
        em.EmployeeEmail;
```

</details>

### Commercial vs Consumer Differences

| Aspect | Commercial | Consumer |
|---|---|---|
| Database | UDPCommercial | UDPMLGCS |
| Fact table | `vwFactCopilotInteraction` | `vwFactCopilotInteractionConsumer` |
| Identity join for branch 1 | `CreatedByEmployeeKey -> vwDimEmployeeSecure` | `CreatedByEmployeeKey -> vwDimEmployee` |
| Identity join for branch 2 | `InteractionForEmployeeKey -> vwDimEmployeeSecure` | `InteractionForEmployeeKey -> vwDimEmployee` |
| Company source | `em.CompanyName` | `vwDimEmployeeCompany.CompanyName` |
| Native enrichment | `vwBridgeNativeAgentEmployee` with `IsEUSchrems` and `DataSourceKey=203` | Directly derived from employee dimension columns |
| Native LOB / advisor fields | Populated | Set to `NULL` |
| Output marker | `DataSourceType='Commercial'` | `DataSourceType='Consumer'` |

---

## 10. Output Queries - M Code Logic

Unlike the larger reference reports in this repo, this CoPilot dataflow is structurally simple. It does **not** use anti-joins or staged dedup queries in the provided extract. Instead, it has 3 SQL-backed source queries and 1 lightweight output/combine query.

### Query-by-Query M Logic

| Query | M Pattern | What the M Layer Does After SQL |
|---|---|---|
| `DfMCoPilotDataCommercial` | `Sql.Database(..., [Query="..."])` | No additional M transforms. SQL does the full shaping and aggregation. |
| `DfMCoPilotDataConsumer` | `Sql.Database(..., [Query="..."])` | No additional M transforms. SQL does the full shaping and aggregation. |
| `DfMCoPilotDataSources` | `Sql.Database(..., [Query="..."])` | No additional M transforms. SQL returns grouped knowledge-source telemetry directly. |
| `CombinedCoPilotData` | `Table.Combine` + `Table.TransformColumnTypes` + `Table.ReplaceErrorValues` | Unions Consumer and Commercial interaction sets, coerces 3 native-agent columns to text, and replaces type errors with nulls. |

### Why This Matters

- **Most logic lives in SQL and DAX, not in Power Query steps.** If a number looks wrong, investigate the SQL filters or the DAX first.
- **Commercial and Consumer are combined only at the final M layer.** Any mismatch between the two source queries will flow directly into `CoPilot Usage` after the union.
- **Error replacement is intentional.** `CombinedCoPilotData` masks type issues in native-agent identity columns by converting errors to null, which avoids refresh failures but can hide data-quality issues.

---

## 11. Data Flow Diagram

```
Parameters: [days], [Enddate]
    │
    ▼
┌───────────────────────────────────────────────────────────────────────────┐
│  SOURCE QUERIES                                                          │
│                                                                          │
│  ┌─────────────────────────────┐   ┌────────────────────────────────┐    │
│  │ DfMCoPilotDataCommercial    │   │ DfMCoPilotDataConsumer         │    │
│  │ udpsqlprod/UDPCommercial    │   │ udpdatamartmst/UDPMLGCS       │    │
│  │ vwFactCopilotInteraction    │   │ vwFactCopilotInteractionConsumer│   │
│  │ DataSourceType='Commercial' │   │ DataSourceType='Consumer'      │    │
│  └──────────────┬──────────────┘   └──────────────┬─────────────────┘    │
│                 │                                  │                      │
│                 └──────────┬───────────────────────┘                      │
│                            ▼                                             │
│               ┌────────────────────────┐                                 │
│               │ CombinedCoPilotData    │                                 │
│               │ Table.Combine + type   │                                 │
│               │ casts + error replace  │                                 │
│               └────────────┬───────────┘                                 │
│                            │                                             │
│  ┌─────────────────────────┤                                             │
│  │ DfMCoPilotDataSources   │  (separate — knowledge source URLs)         │
│  │ udpsqlprod/UDPCommercial│                                             │
│  └─────────────────────────┘                                             │
└───────────────────────────────────────────────────────────────────────────┘
                             │
                             ▼
┌───────────────────────────────────────────────────────────────────────────┐
│  SEMANTIC MODEL: "1. CoPilot"                                            │
│                                                                          │
│  CoPilot Usage ◄── CombinedCoPilotData                                   │
│       │                                                                  │
│       │  DateRange[Year/Month/Week] ──► CoPilot Usage[Year/Month/Week]   │
│       │  DateRange[Year/Month/Week] ──► DfMCases[Year/Month/Week]        │
│       │                                                                  │
│  DfMCases - Modern and SMB ◄── separate dataflow                         │
│  DfmSurveys - Modern and SMB ◄── separate dataflow                       │
│  CoPilotusers ◄── calculated from CoPilot Usage + Cases + Surveys        │
└───────────────────────────────────────────────────────────────────────────┘
                             │
                             ▼
┌───────────────────────────────────────────────────────────────────────────┐
│  REPORT: "1. CoPilot" (7 pages)                                         │
│  Report-level filter: DataSourceType = 'Commercial'                      │
│                                                                          │
│  Page 1: Weekly overview                                                 │
│  Page 2: Survey-correlated metrics                                       │
│  CoPilot Impacts old: Legacy impact analysis                             │
│  CoPilot Impacts: Current — usage vs quality by rank group               │
│  CoPilot Usage 2: Per-agent usage intensity                              │
│  CoPilot Usage 1: Raw interaction breakdown                              │
│  CoPilot Adoption: % active CoPilot users over time                      │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## 12. Refresh Strategy & Data Freshness

This report has **multiple overlapping freshness windows**, and understanding them is essential before interpreting any number.

| Layer | Freshness / Window Behavior | Why It Matters |
|---|---|---|
| Source SQL queries | Controlled by `days` and `Enddate` parameters | Defines how far back the extracted interaction history goes |
| Report-level filter | `DataSourceType = 'Commercial'` | Consumer data exists in the model but is hidden by default |
| Page-level filters | Mix of 30-day and 50-day relative-date filters | Different pages answer different time-window questions |
| `CoPilotusers` calculated table | Hardcoded `NOW()-30` logic in DAX | Core per-user metrics ignore the `DateRange` table and always show a rolling 30-day view |
| Surveys pages | Often filtered to last 50 days | Quality pages are not aligned to the 30-day per-user usage layer |

### Freshness Validation Checklist

1. Check the latest `Interaction Date` in `CoPilot Usage`.
2. Check the latest `ClosedDateTime (Survey)` in `DfmSurveys - Modern and SMB`.
3. Confirm whether the page or report filter is suppressing Consumer rows.
4. For agent-level views, remember that `CoPilotusers` recalculates on a hardcoded rolling 30-day window even if the visible page is filtered differently.

### What We Know vs. What We Do Not Know

- The metadata exposes the report **last modified date** (`2026-03-04T11:00:41Z`).
- The metadata **does not** expose the actual semantic-model refresh schedule or last successful refresh timestamp.
- `DfMCoPilotDataSources` provides knowledge-source telemetry from the same dataflow, but it is not surfaced as a visible semantic-model table in this report.

---

## 13. Common Scenarios & How to Investigate

### 1. Agent shows no CoPilot usage but claims they use it
- Check `CoPilot Usage` table: filter by EmployeeEmail or NativeAgentEmail
- Verify the `DataSourceType` filter — report defaults to Commercial only
- Check if agent is in Consumer database instead (DataSourceType='Consumer')
- Verify the lookback window (`days` parameter) hasn't excluded recent data

### 2. Vendor shows incorrect name
- Trace: `SupplierName` → `Vendor` calculated column
- Check if the supplier name matches any of the hardcoded overrides (Rhipe, NTT, Avanade, Allyis, etc.)
- For Surveys table, check if `UnknownSupplierName` = 1 (means "Unknown-Unknown" supplier — fallback lookup applied)

### 3. CoPilot adoption % seems wrong
- `% Active CoPilot Users` = agents with any CoPilot usage / all agents with tickets
- The `CoPilot Any Usage By User (b yWeek)` column matches on AgentEmail + same week + same year/month
- If agent emails differ between Cases and CoPilot Usage tables, the cross-reference will miss

### 4. Duplicate interactions inflating usage numbers
- CombinedCoPilotData UNIONs two SELECTs per database — one by ticket, one by user
- If the same interaction appears in both, it's counted in both SELECTs
- The GROUP BY on each SELECT prevents duplicates within each SELECT

### 5. Missing survey data for an agent
- Surveys table uses `Survey NativeAgent` (= NativeEmployeeAlias for external, "Internal Agent" for internal)
- If the alias doesn't match between CoPilotusers and Surveys, the SAT/Surveys calc columns will return blank

### 6. RankGroup assignment seems off
- RankGroup divides agents into thirds by `RankTopAgentUsage`
- The threshold is `max(rank)/3` — so if there are 99 agents, Top = rank 1-33, Middle = 34-66, Bottom = 67-99
- This is a global rank (not per-vendor) unless using RankTopVendorAgentUsage

---

## 14. Key Metrics Quick Reference

| Metric | DAX / Calculation | Page(s) |
|---|---|---|
| Total Usage (interactions) | AgentAssist + CaseSummaries + Conversations + EmailAssist + AnswerAssist | CoPilot Impacts, Usage 1, Usage 2 |
| Positive Feedback | ThumbsUp / (ThumbsDown + ThumbsUp) | CoPilot Usage 1, Usage 2 |
| % Active CoPilot Users | Agents with CoPilot usage / All agents | CoPilot Adoption |
| Throughput | Tickets / Distinct Agents | CoPilot Impacts |
| Usage per ticket | Total Usage / Total Tickets | CoPilot Usage 2 |
| Usage per user per day | Total Usage / (Distinct Users × 20) | CoPilot Usage 2 |
| SSAT (avg) | Survey satisfaction score average | Page 2, CoPilot Impacts old |
| DTC (avg) | Average DaysToClose per user | CoPilot Impacts |

---

## 15. File Listing & Related Assets

```
1. CoPilot/
├── README.md                                    ← This file
├── dataflow-mcode/
│   ├── DfMCoPilotDataCommercial.m               ← Commercial CoPilot interactions (UDPCommercial)
│   ├── DfMCoPilotDataConsumer.m                  ← Consumer CoPilot interactions (UDPMLGCS)
│   ├── DfMCoPilotDataSources.m                   ← Knowledge source URLs with feedback
│   └── CombinedCoPilotData.m                     ← Combines Consumer + Commercial
└── model/
    ├── report-info.tsv                           ← Report/model IDs and metadata
    ├── measures.tsv                              ← 8 DAX measures
    ├── calculated-columns.tsv                    ← 35 business-logic calculated columns
    ├── tables.tsv                                ← 8 tables with source types
    ├── relationships.tsv                         ← 2 active relationships
    ├── source-registry.md                        ← Database + dataflow source mapping
    └── report/
        ├── pages.tsv                             ← 7 report pages
        └── visuals.tsv                           ← 35+ visuals with field bindings
```

### Local Documentation Assets

| File | Purpose |
|---|---|
| [README.md](README.md) | Main report documentation |
| [model/report-info.tsv](model/report-info.tsv) | Report IDs, workspace IDs, URLs, filter context |
| [model/measures.tsv](model/measures.tsv) | Extracted explicit DAX measures |
| [model/calculated-columns.tsv](model/calculated-columns.tsv) | Business-logic calculated columns |
| [model/tables.tsv](model/tables.tsv) | Table inventory and source types |
| [model/relationships.tsv](model/relationships.tsv) | Active relationships |
| [model/source-registry.md](model/source-registry.md) | Source-database and query registry |
| [model/report/pages.tsv](model/report/pages.tsv) | Page inventory |
| [model/report/visuals.tsv](model/report/visuals.tsv) | Visual inventory and bindings |
| [dataflow-mcode/DfMCoPilotDataCommercial.m](dataflow-mcode/DfMCoPilotDataCommercial.m) | Commercial SQL-backed query |
| [dataflow-mcode/DfMCoPilotDataConsumer.m](dataflow-mcode/DfMCoPilotDataConsumer.m) | Consumer SQL-backed query |
| [dataflow-mcode/DfMCoPilotDataSources.m](dataflow-mcode/DfMCoPilotDataSources.m) | Knowledge-source telemetry query |
| [dataflow-mcode/CombinedCoPilotData.m](dataflow-mcode/CombinedCoPilotData.m) | Output combine query |

### External Assets

| Asset | Link |
|---|---|
| Report | [Open in Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/85b518b9-f512-4fd4-a693-28151556e818) |
| Semantic Model | [Open semantic model](https://app.powerbi.com/groups/403BE4E3-3C5F-46D2-AE47-C11A6664CF05/datasets/042e627c-8497-45d5-acfd-ccb19b03b36a) |
| Dataflow | [Open ChatGPT dataflow](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/dataflows/9c826c7f-a6aa-49ca-9ba6-3fcf81605720) |
