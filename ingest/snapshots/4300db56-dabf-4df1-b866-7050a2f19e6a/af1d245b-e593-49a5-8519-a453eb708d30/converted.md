# 1. Collaborations — Complete Data & Report Documentation

> **Audience:** New Modern Work (MW) LOB team members  
> **Purpose:** Everything you need to understand the Collaborations report, its data pipeline, business logic, and how to use it day-to-day.

---

## Table of Contents

1. [Business Context — What Is This Report?](#1-business-context--what-is-this-report)
2. [Key Business Concepts & Terminology](#2-key-business-concepts--terminology)
3. [Report & Infrastructure IDs](#3-report--infrastructure-ids)
4. [End-to-End Data Pipeline](#4-end-to-end-data-pipeline)
5. [Report Pages & How to Use Them](#5-report-pages--how-to-use-them)
6. [Semantic Model Schema](#6-semantic-model-schema)
7. [Report Metrics, DAX Measures & Calculated Columns](#7-report-metrics-dax-measures--calculated-columns)
8. [Dataflow: Query Structure (11 Queries)](#8-dataflow-query-structure-11-queries)
9. [Complete SQL Logic — Source Queries](#9-complete-sql-logic--source-queries)
10. [Anti-Join & Output Queries — M Code Logic](#10-anti-join--output-queries--m-code-logic)
11. [Data Flow Diagram](#11-data-flow-diagram)
12. [Refresh Strategy & Data Freshness](#12-refresh-strategy--data-freshness)
13. [Common Scenarios & How to Investigate](#13-common-scenarios--how-to-investigate)
14. [Key Metrics Quick Reference](#14-key-metrics-quick-reference)
15. [File Listing & Related Assets](#15-file-listing--related-assets)

---

## 1. Business Context — What Is This Report?

The **1. Collaborations** report tracks **Collaboration Tasks** within Microsoft's Modern Work (MW) Commercial support organization. In CSS (Customer Service & Support), when a support engineer (SE) needs help from another team or vendor on a customer ticket, they create a **Collaboration Task** attached to the parent **Service Request (SR / Ticket)**.

### Why does this matter?

- **Vendor management:** MW outsources support to delivery partners (Concentrix, LTIMindtree, etc.). This report tracks how collaborations flow between vendors and across planning categories.
- **Cross-PCY visibility:** A collaboration by an MW agent might be for a ticket owned by a different Planning Category Business (PCY/SBU) — this creates "leakage" that needs tracking.
- **Operational efficiency:** Leadership uses this to understand collaboration volumes, patterns, and whether the right teams are handling the right work.

### Who uses this report?

| Role | What they look at |
|------|------------------|
| **MW Operations Managers** | Overall collaboration volumes, vendor split, cross-vendor collabs |
| **Vendor Managers** | Which vendors are doing collabs for other vendors' tickets |
| **Planning Category Leads** | Cross-PCY leakage — MW agents working on non-MW tickets |
| **Data Analysts** | Ticket-level detail, trends, data quality checks |

---

## 2. Key Business Concepts & Terminology

| Term | Definition |
|------|-----------|
| **Service Request (SR / Ticket)** | A customer support case. Has a unique `SRNumber`/`ServiceRequestNumber`. Owned by one agent. |
| **Collaboration Task (Collab)** | A sub-task created on an SR when help is needed from another team. Has a unique `TaskNumber`. |
| **Planning Category (PCY)** | Organizational grouping of support work (e.g., "Core - CSS Modern Work SBU"). |
| **Planning Category Business (PCY SBU)** | Higher-level business unit grouping of planning categories. |
| **Support Area Path (SAP)** | Technology routing path (e.g., "Microsoft 365 > Teams > Meetings"). Used to classify the technical domain. |
| **Agent Line of Business (LOB)** | The agent's assigned line of business (e.g., "MW Commercial – Delivery Partner", "MW Commercial – FTE"). |
| **IsM365SR** | Flag = 1 when the ticket is a Microsoft 365 service request. |
| **IsCubeFlag** | Flag = 1 when the SR is valid for reporting (included in the data cube). Only valid SRs have this. |
| **IsPurged** | Flag indicating the SR data has been purged/anonymized. Excluded from reports. |
| **Vendor** | The company employing the support agent. Microsoft, Concentrix, LTIMindtree, etc. |
| **CollForOtherVendor** | Flag = 1 when a collaboration is done by an MW agent for a ticket owned by a different vendor. |
| **MW Agent LOB (Collab)** | Boolean — TRUE if the collaboration owner's AgentLOB starts with "MW Commercial". |
| **MW Agent LOB (Ticket)** | Boolean — TRUE if the ticket owner's AgentLOB starts with "MW Commercial". |
| **No MW Ticket Owner and MW Collab Owner** | TRUE when ticket owner is NOT MW but collab owner IS MW — cross-team work. |
| **DataSetType** | Labels the data source: "Closed and Open - Commercial", "Open - NRT", "Unassigned - NRT". |
| **NRT (Near Real Time)** | A replica database (`UDPCommercial_NRT`) with faster refresh for recent data. |
| **Commercial** | The main production database (`UDPCommercial`) with full historical data. |
| **Scenario / Scenario (updated)** | Categorizes each collaboration: "Collab for other vendor", "Collab for other PCY", "Collab for same vendor and PCY". |

---

## 3. Report & Infrastructure IDs

| Property | Value |
|----------|-------|
| **Workspace Name** | MSS DnA COE Production |
| **Workspace ID** | `403be4e3-3c5f-46d2-ae47-c11a6664cf05` |
| **Report Name** | 1. Collaborations |
| **Report ID** | `000d0c09-89f4-4fef-99d7-dbccdca6a6bf` |
| **Report URL** | [Open in Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/000d0c09-89f4-4fef-99d7-dbccdca6a6bf) |
| **Semantic Model Name** | 1. Collaborations |
| **Semantic Model ID** | `6353c5ea-8a15-4be8-9be9-57d90015e47d` |
| **Dataflow ID** | `9c826c7f-a6aa-49ca-9ba6-3fcf81605720` |
| **Last Modified** | 2026-01-15 |

### Source Databases

| Database | Server | Purpose |
|----------|--------|---------|
| **UDPCommercial** | `udpsqlprod.database.windows.net` | Production — full history (100-day lookback) |
| **UDPCommercial_NRT** | `udpdatamartNRT.database.windows.net` | Near-real-time — recent data (3-day lookback) |

---

## 4. End-to-End Data Pipeline

```
┌───────────────────────────────────────────────────────────────────────────┐
│                        DATA PIPELINE OVERVIEW                            │
├───────────────────────────────────────────────────────────────────────────┤
│                                                                           │
│  Azure SQL Databases                                                      │
│  ┌─────────────────────┐    ┌─────────────────────────────┐              │
│  │ UDPCommercial       │    │ UDPCommercial_NRT            │              │
│  │ (udpsqlprod)        │    │ (udpdatamartNRT)             │              │
│  │ - 100 day lookback  │    │ - 3 day lookback             │              │
│  └─────────┬───────────┘    └──────────────┬───────────────┘              │
│            │                                │                             │
│            ▼                                ▼                             │
│  ┌─────────────────────────────────────────────────────────────┐         │
│  │ Power Platform Dataflow (9c826c7f...)                        │         │
│  │ - 11 Queries (3 params, 4 SQL sources, 2 filters, 2 outputs)│         │
│  │ - Anti-join deduplication logic                               │         │
│  └───────────────────────────┬──────────────────────────────────┘         │
│                               │                                           │
│                               ▼                                           │
│  ┌────────────────────────────────────────────────────────────┐          │
│  │ Semantic Model: "1. Collaborations" (6353c5ea...)           │          │
│  │ - Table: DfM Collaborations (121+ columns, 2 measures)     │          │
│  │ - Table: Append1 (6 columns — vendor/alias mapping)        │          │
│  │ - Relationship: Append1[EmailAlias] → DfM[EscalationAlias] │          │
│  └───────────────────────────┬─────────────────────────────────┘          │
│                               │                                           │
│                               ▼                                           │
│  ┌────────────────────────────────────────────────────────────┐          │
│  │ Report: "1. Collaborations" (000d0c09...)                   │          │
│  │ - 9 pages with pivot tables, charts, detail tables          │          │
│  └─────────────────────────────────────────────────────────────┘          │
└───────────────────────────────────────────────────────────────────────────┘
```

---

## 5. Report Pages & How to Use Them

### Page Overview

| # | Page Name | Purpose | Default Filters |
|---|-----------|---------|----------------|
| 1 | **Summary** | Main dashboard — collab counts by vendor, PCY, scenario | TicketServiceOffering = Enterprise Support, MW Agent LOB = true, CollabVendor = LTIMindtree/Concentrix |
| 2 | **Premier SEE Collabs** | Premier Support Engineer Escalation collaborations (last 90 days) | TicketVendor ≠ Microsoft, Created in last 90 days |
| 3 | **Test** | Development/testing page (internal use only) | — |
| 4 | **Collabs for Other Vendors** | MW agents helping on tickets owned by other vendors | CollForOtherVendor = 1, MW Agent LOB = true, Enterprise Support |
| 5 | **Collabs for Other PCYs** | MW agents helping on non-MW planning category tickets | MW Collab = true, MW Ticket = false, No MW Ticket Owner = true |
| 6 | **Collabs by SAP for Other PCYs** | Breakdown by Support Area Path for cross-PCY collabs | MW Collab = true, MW Ticket = false, LTIMindtree/Microsoft |
| 7 | **MW Agents** | Which vendor individuals have MW Agent LOB assignments | MW Agent LOB = true, LTIMindtree/Concentrix |
| 8 | **Draft** | Working analysis — scenario breakdown by vendor | CollabAgentLOB in MW Commercial variants, Enterprise Support |
| 9 | **TicketSearch** | Ticket-level search/drill-down — no default filters | — |

### Key Visual Types

- **Pivot Tables:** Cross-tabulate collab counts by Vendor × PCY × SAP. Most pages use this.
- **Column Charts:** Trend collab volume over time by vendor or scenario.
- **Detail Tables:** Row-level data with TaskNumber, TicketNumber, Vendor, LOB, dates, etc.

### How to Read the Summary Page

The Summary page has three main pivot tables:

1. **"Collabs delivered for other vendors by MW Agents"** — `CollForOtherVendor = 1`. These are MW team members doing work on **other vendors'** tickets.
2. **"Same vendor Collabs for other PCYs"** — `CollForOtherVendor = 0`, non-MW PCY. MW agents working on tickets from different business units within the same vendor.
3. **"Collabs for MW by MW Agents"** — `CollForOtherVendor = 0`, MW PCY. The "normal" case — MW agents doing MW work.

### Page Descriptions (from textboxes in the report)

| Page | Description |
|------|-------------|
| **Collabs for Other Vendors** | "This is for collaborations done by MW teams for MW tickets owned by other vendors" |
| **Collabs for Other PCYs** | "This is for collaborations done by MW teams for non MW tickets" |
| **Collabs by SAP for Other PCYs** | "This is for collaborations done by MW teams for none MW planning category tickets and where ticket and collab AgentLOB is not the same but the vendor is the same" |
| **MW Agents** | "This is to see which individuals in vendors are set up with MW Agent LOBs" |

---

## 6. Semantic Model Schema

### Tables

#### DfM Collaborations (Main Fact Table)

The primary table with 121+ columns. Key column groups:

| Column Group | Key Columns | Description |
|-------------|------------|-------------|
| **Identifiers** | `CwsId`, `RequestId`, `TaskNumber`, `TicketNumber`, `Ticket Number` | Unique keys for tasks and tickets. `CwsId` = `FactTaskKey` (Commercial) or `TaskID` (NRT). |
| **Collaboration Fields** | `State`, `AR State`, `Type`, `AssistanceType`, `CollabInternalTitle` | Task status and type. All are "Assistance Request" type. |
| **Collab Dates** | `Collab CreateDateTime`, `Collab ClosedDateTime`, `CollabAcknowledgeDateTime` | When the collaboration was created, acknowledged, and closed. Auto date hierarchies (Year/Quarter/Month/Day). |
| **Ticket Dates** | `TicketCreateDate`, `TicketCompletedDate`, `TicketUpdateTime`, `Ticket CreateDateTime`, `Ticket CompletedDate`, `Ticket LastUpdatedTime` | Parent ticket lifecycle dates. Auto date hierarchies available. |
| **Collab People** | `OwnerFullname`, `EscalationOwner`, `Collab ManagerEmail`, `CreatedBy`, `AssistorPartnerId`, `EscalationAlias` | Who owns/created the collaboration. |
| **Ticket People** | `TicketOwnerFullname`, `CurrentPrimaryTechnicalAdvisorEmail`, `CurrentSecondaryTechnicalAdvisorEmail` | Parent ticket owner and advisors. |
| **Vendor Info** | `CollabVendor`, `TicketVendor`, `Collab Supplier Name`, `TicketSupplierName`, `SupplierLocation` | Vendor/supplier for both collab and ticket side. |
| **Agent LOB** | `CollabAgentLOB`, `CollabAgentLOB1`, `TicketAgentLOB`, `CollabAgentLOBUpdateDate`, `CollabAgentLOBUpdateDate1` | Agent Line of Business assignments. Two LOB sources: native (`CollabAgentLOB` via bridge table) and current (`CollabAgentLOB1` via employee secure). |
| **Planning Category** | `Collab Planning Category`, `Collab Planning Category Business`, `CollabPCY`, `CollabPCYSBU`, `TicketCurrentPlanningCategory`, `TicketCurrentPlanningCategoryBusiness`, `TicketInitialPlanningCategory`, `TicketInitialPlanningCategoryBusiness` | Organizational classification — both current and initial for ticket. |
| **SAP (Support Area)** | `Collab SAPPath`, `Collab SAP`, `Collab SAP1`, `TicketSAP`, `TicketSupportAreaPath`, `CollabSAPShort`, `CollabProductName`, `CollabProductFamilyName`, `TicketProductFamily`, `TicketProductName` | Technology routing paths and product mapping. |
| **Business Flags** | `CollForOtherVendor` (int), `MW Agent LOB (Collab)` (bool), `MW Agent LOB (Ticket)` (bool), `No MW Ticket Owner and MW Collab Owner` (bool), `Is Modern Work Collab For Other Vendor` (int), `Is Not Modern Work Ticket but MW Collab` (int), `Scenario`, `Scenario (updated)`, `PCY LOB conflict` (int) | Computed flags for analysis scenarios. |
| **Data Quality** | `IsPurged`, `IsCubeFlag`, `ServiceRequestType`, `DataSetType`, `IsPartnerServiceRequest` | Data filtering and source tracking. |
| **Service Info** | `TicketServiceName`, `TicketServiceOffering`, `CloudProductFilter`, `Technology`, `Escalated Technology` | Service offering and product classification. |
| **Queue & Routing** | `CurrentQueue`, `InitialQueue`, `StaffingResourceTypeCategory` | Queue assignments and staffing type. |
| **Manager Chain** | `Collab ManagerEmail`, `EmployeeLevel7ManagerEmail`, `employeelevel8manageremail` | Management hierarchy for the collab owner. |
| **Other** | `BUG`, `Ticket Language`, `Ticket Channel`, `Ticket Request Age (Days)`, `Ticket Status`, `Ticket InternalStatus`, `originatingsystem`, `Report refresh collab` | Miscellaneous operational fields. |

#### Append1 (Vendor-to-Alias Mapping Table)

| Column | Type | Description |
|--------|------|-------------|
| `Supplier Company (New)` | Text | Vendor company name |
| `Email Alias` | Text | Employee email alias |
| `Masked` | Text | Masked/anonymized value |
| `Alias` | Text | Display alias for the person |
| `EmailAlias` | Text | Email alias (used as relationship key) |
| `ManagerEmail` | Text | Manager's email |

### Measures

| Measure | Type | Description |
|---------|------|-------------|
| `User` | Text | Returns the current Power BI user identity (for RLS or dynamic display) |
| `test3` | Integer | Test measure (development — ignore) |

### Relationship

| From Table | From Column | To Table | To Column | Direction | Cardinality |
|-----------|-------------|----------|-----------|-----------|-------------|
| Append1 | EmailAlias | DfM Collaborations | EscalationAlias | Append1 → DfM Collaborations (single direction) | Many-to-One |

This relationship enables looking up vendor/alias information for the escalation owner of each collaboration. The `Append1` table acts as a mapping/lookup that enriches the `DfM Collaborations` table with readable alias names and supplier info.

---

## 7. Report Metrics, DAX Measures & Calculated Columns

This section documents every DAX measure and calculated column in the semantic model. Understanding these is essential to reading the report correctly — most of the business logic that determines "who did work for whom" lives here, **not** in the SQL.

### 7.1 DAX Measures

| Measure | DAX Expression | Purpose |
|---------|---------------|----------|
| **User** | `LEFT(LOWER(USERPRINCIPALNAME()), SEARCH("@", LOWER(USERPRINCIPALNAME())) - 1)` | Returns the current user's email alias (part before @). Used for row-level security or personalized display. |
| **test3** | `MAX(UsersToDeliveryPartnersMapping[Email Alias])` | Development/test measure — ignore. |

### 7.2 Calculated Columns — Business Classification Logic

These calculated columns are the **core business logic** of the report. They determine how each collaboration is classified.

#### Vendor Identification

| Column | DAX Expression | What It Does |
|--------|---------------|-------------|
| **CollabVendor** | `IF(SEARCH("-", [Collab Supplier Name], 1, -1) = -1, [Collab Supplier Name], LEFT([Collab Supplier Name], SEARCH("-", [Collab Supplier Name], 1, -1) - 1))` | Extracts the vendor name from `Collab Supplier Name` by taking everything before the first hyphen. E.g., "Concentrix-Quezon City" → "Concentrix". If no hyphen, uses the full name. |
| **TicketVendor** | `IF(SEARCH("-", [TicketSupplierName], 1, -1) = -1, [Collab Supplier Name], LEFT([TicketSupplierName], SEARCH("-", [TicketSupplierName], 1, -1) - 1))` | Same logic but for the ticket owner's supplier name. **Note:** Falls back to `[Collab Supplier Name]` (not TicketSupplierName) when no hyphen — this may be a bug or intentional default. |

#### Cross-Vendor / Cross-PCY Flags

| Column | DAX Expression | What It Does |
|--------|---------------|-------------|
| **CollForOtherVendor** | `IF([CollabVendor] <> [TicketVendor], 1, 0)` | **Key metric flag.** = 1 when the collaboration owner works for a **different vendor** than the ticket owner. This identifies cross-vendor leakage. |
| **MW Agent LOB (Collab)** | `IF(SEARCH("MW Commercial", [CollabAgentLOB], 1, -1) = -1, FALSE(), IF(SEARCH("FTE", [CollabAgentLOB], 1, -1) = -1, TRUE(), FALSE()))` | = TRUE when the collab owner's LOB contains "MW Commercial" but **NOT** "FTE". This means: MW Commercial delivery partners only (Concentrix, LTIMindtree), not Microsoft FTEs. |
| **MW Agent LOB (Ticket)** | `IF(SEARCH("MW Commercial", [TicketAgentLOB], 1, -1) = -1, FALSE(), IF(SEARCH("FTE", [CollabAgentLOB], 1, -1) = -1, TRUE(), FALSE()))` | Same logic for the ticket owner. **Note:** Uses `[CollabAgentLOB]` for the FTE check (not TicketAgentLOB) — this appears to be a copy-paste quirk, so both flags use the collab owner's LOB for the FTE exclusion. |
| **No MW Ticket Owner and MW Collab Owner** | `IF(AND([MW Agent LOB (Collab)] = TRUE(), [MW Agent LOB (Ticket)] = FALSE()), TRUE(), FALSE())` | = TRUE when the collaboration is owned by an MW agent but the parent ticket is NOT owned by an MW agent — cross-team work. |

#### Scenario Classification

| Column | DAX Expression | What It Does |
|--------|---------------|-------------|
| **Scenario** | `IF([Is Modern Work Collab For Other Vendor] = 1, "Scenario 1", IF([Is Not Modern Work Ticket but MW Collab] = 1, "Scenario 2", BLANK()))` | Original two-scenario classification. Scenario 1 = cross-vendor collab for MW ticket. Scenario 2 = MW collab on non-MW ticket. BLANK if neither. |
| **Scenario (updated)** | `IF([CollForOtherVendor] = 1, "Collab for other vendor", IF([TicketCurrentPlanningCategoryBusiness] <> "Core - CSS Modern Work SBU", "Collab for other PCY", "Collab for same vendor and PCY"))` | **Primary scenario column used in the report.** Three clear categories: (1) cross-vendor, (2) cross-PCY, (3) normal same-team. Every row gets a label — no blanks. |
| **Is Modern Work Collab For Other Vendor** | `IF(AND(AND([TicketCurrentPlanningCategoryBusiness] = "Core - CSS Modern Work SBU", LEFT([TicketCurrentPlanningCategory], 4) = "CSS "), [CollForOtherVendor] = 1), 1, 0)` | = 1 when the ticket is MW PCY AND the collab is for a different vendor. More restrictive than `CollForOtherVendor` because it also requires the ticket to be in MW PCY with a CSS prefix. |
| **Is Not Modern Work Ticket but MW Collab** | `IF(AND([TicketCurrentPlanningCategoryBusiness] <> "Core - CSS Modern Work SBU", AND([MW Agent LOB (Collab)], [MW Agent LOB (Ticket)] = FALSE())), 1, 0)` | = 1 when the ticket is NOT MW PCY but the collab owner is MW and ticket owner is not. Identifies MW agents doing work outside their org. |
| **PCY LOB conflict** | `IF([TicketCurrentPlanningCategoryBusiness] = "Core - CSS Modern Work SBU", 0, IF([No MW Ticket Owner and MW Collab Owner] = TRUE(), 0, 1))` | = 0 for MW tickets or cross-team work. = 1 when the ticket is non-MW AND the ticket/collab ownership alignment doesn't match "No MW Ticket Owner" pattern — flags potential misclassifications. |

#### Support Area Path Helpers

| Column | DAX Expression | What It Does |
|--------|---------------|-------------|
| **CollabSAPShort** | `IF(SEARCH("/", [Collab SAP], 1, -1) = -1, [Collab SAP], LEFT([Collab SAP], SEARCH("/", [Collab SAP], 1, -1) - 1))` | Extracts the first segment of the SAP path before the first "/". E.g., "Microsoft 365/Teams/Meetings" → "Microsoft 365". Used in pivot table columns for compact display. |
| **Collab SAP1** | `IF(SEARCH("/", [Collab SAPPath], 1, -1) = -1, [Collab SAPPath], LEFT([Collab SAPPath], SEARCH("/", [Collab SAPPath], 1, -1) - 1))` | Same logic applied to `[Collab SAPPath]` instead of `[Collab SAP]`. |

#### Escalation & Identity Columns

| Column | DAX Expression | What It Does |
|--------|---------------|-------------|
| **EscalationAlias** | `IF(SEARCH("@", [EscalationOwner], 1, -1) = -1, TRIM([EscalationOwner]), TRIM(LEFT([EscalationOwner], SEARCH("@", [EscalationOwner], 1, -1) - 1)))` | Extracts the email alias from `EscalationOwner` (part before @). Used as the **relationship key** to join with `Append1[EmailAlias]`. |
| **Escalation Owner Email** | *(complex — see below)* | Conditionally returns the escalation owner email. For Microsoft collabs, it cross-checks against the `Append1` table to verify the alias matches the ticket owner, collab manager, or the actual alias. Non-Microsoft collabs always return the email. |

**Escalation Owner Email — full DAX:**
```dax
VAR alias = TRIM(LEFT([EscalationOwner], SEARCH("@", [EscalationOwner], 1, -1) - 1))
VAR Ualias = TRIM(MAX(Append1[Email Alias]))
RETURN 
  IF(
    LEFT([CollabVendor], 8) = "Microsoft",
    IF(
      COUNTROWS(Append1) = 1,
      IF(
        OR([TicketOwnerFullname] = Ualias, 
           OR([Collab ManagerEmail] = Ualias, alias = Ualias)),
        [EscalationOwner], 
        BLANK()
      ),
      [EscalationOwner]
    )
  )
```
**Logic:** For Microsoft employees, this applies a privacy filter — it only reveals the escalation owner email if the logged-in user's alias (from `Append1`) matches the ticket owner, collab manager, or the escalation owner themselves. Non-Microsoft users see all emails. This implements a form of **dynamic data masking** based on the user's identity.

#### Append1 Table

| Column | DAX Expression | What It Does |
|--------|---------------|-------------|
| **EmailAlias** | `TRIM([Email Alias])` | Cleaned version of the raw email alias. Used as the relationship key to `DfM Collaborations[EscalationAlias]`. |

### 7.3 Implicit Measures Used in Report Visuals

The report doesn't rely heavily on explicit DAX measures. Instead, most visuals use **implicit aggregations** directly on columns:

| Visual Metric | DAX Equivalent | Used On Pages | What It Counts |
|--------------|---------------|---------------|----------------|
| **Count of TaskNumber** | `COUNT('DfM Collaborations'[TaskNumber])` | Summary, Other Vendors, Other PCYs, SAP Analysis, Draft | Total number of collaboration tasks |
| **Count of TicketNumber** | `COUNT('DfM Collaborations'[TicketNumber])` | Summary, Other Vendors, Other PCYs | Total number of parent tickets (may have multiple collabs per ticket) |
| **Count of Ticket Number** | `COUNT('DfM Collaborations'[Ticket Number])` | Summary | Alternate ticket count (different source column) |
| **Count of EscalationOwner** | `COUNT('DfM Collaborations'[EscalationOwner])` | MW Agents | Count of agents with escalation ownership |

### 7.4 How Metrics Work Together on Each Page

#### Summary Page Logic
```
Filter: TicketServiceOffering = 'Enterprise Support'
        AND MW Agent LOB (Collab) = TRUE
        AND CollabVendor IN ('Ltimindtree', 'Concentrix')

Pivot 1: CollForOtherVendor = 1  → "Collabs for other vendors"
         Rows: TicketVendor × TicketAgentLOB
         Cols: CollabVendor × CollabPCYSBU × CollabSAPShort
         Value: COUNT(TaskNumber)

Pivot 2: CollForOtherVendor = 0 AND Collab PCY Business ≠ 'Core - CSS Modern Work SBU'
         → "Same vendor, other PCY"

Pivot 3: CollForOtherVendor = 0 AND Collab PCY Business = 'Core - CSS Modern Work SBU'
         → "Collabs for MW"

Chart:   Scenario (updated) breakdown by CollabVendor
```

#### Key Insight: What "MW Agent LOB (Collab) = TRUE" Really Means

This filter selects only **MW Commercial delivery partners** (vendor agents), NOT Microsoft FTEs. The DAX checks for "MW Commercial" in LOB but **excludes** any LOB containing "FTE". So:
- `MW Commercial – Delivery Partner` → **TRUE** (included)
- `MW Commercial – Premier DP` → **TRUE** (included)
- `MW Commercial – FTE` → **FALSE** (excluded)

This means the report primarily tracks **vendor agent** collaborations, not internal Microsoft staff.

---

## 8. Dataflow: Query Structure (11 Queries)

### Parameters (3)

| Parameter | Value | Purpose |
|-----------|-------|---------|
| `Days` | `-100` | Lookback period in days for Commercial queries. Gets ~3.3 months of data. |
| `DaysNRT` | `-3` | Lookback period in days for NRT queries. Gets last 3 days only. |
| `EndDate` | `"GETUTCDATE()"` | Reference date — always current UTC time. Injected into SQL via string concatenation. |

### Source Queries (4) — SQL Database Connections

| # | Query Name | Database | Server | DataSetType | Key Filter |
|---|-----------|----------|--------|-------------|-----------|
| 1 | DfM Collaborations NRT (unassigned) | UDPCommercial_NRT | udpdatamartNRT | "Unassigned - NRT" | `TaskOwnerEmployeeKey IS NULL / -1 / 0` |
| 2 | DfM Collaborations Commercial | UDPCommercial | udpsqlprod | "Closed and Open - Commercial" | `TaskType = 'CollaborationTask'` + full MW filter set |
| 3 | DfM Collaborations NRT (LatestData) | UDPCommercial_NRT | udpdatamartNRT | "Open - NRT" | `UpdatedDateTime >= -3 days` |
| 4 | DfM Collaborations Commercial (2) | UDPCommercial | udpsqlprod | "Closed and Open - Commercial" | `CreatedTime >= -100 days OR ClosedDateTime >= -100 days OR NULL` |

### Filter Queries (2) — Anti-Join Logic

| # | Query Name | Input | Removes | Join Key | Purpose |
|---|-----------|-------|---------|----------|---------|
| 5 | Open (only in NRT) | NRT (LatestData) | Records in Commercial | `CwsId` | Get NRT-only open records |
| 6 | Unassigned (only in NRT) | NRT (unassigned) | Records in Commercial | `CwsId` | Get NRT-only unassigned records |

### Final Output Queries (2)

| # | Query Name | Sources Combined | Dedup | Used By |
|---|-----------|-----------------|-------|---------|
| 7 | **All Collaborations** ★ | Commercial + Open (only in NRT) + Unassigned (only in NRT) | Anti-join (no dupes by design) | Semantic Model → Report |
| 8 | All Collaborations (Latest) | NRT (LatestData) + Commercial (2) | DISTINCT on `CwsId` | Alternative output |

---

## 9. Complete SQL Logic — Source Queries

### 9.1 Common CTE: Agent Line of Business (ALOB)

Used by both NRT queries to get the **most recent** AgentLineOfBusiness for each employee:

```sql
WITH ALOB AS (
  SELECT * FROM (
    SELECT 
      A.AgentLineOfBusiness, 
      A.EmployeeKey, 
      A.SRCreationDateTime,
      C.CompanyName,
      ROW_NUMBER() OVER (
        PARTITION BY A.EmployeeKey
        ORDER BY A.SRCreationDateTime DESC
      ) AS Row_No
    FROM vwFactSR A
      LEFT JOIN vwDimEmployee B ON A.EmployeeKey = B.EmployeeKey
      LEFT JOIN vwDimEmployeeCompany C ON B.EmployeeCompanyKey = C.CompanyKey
      LEFT JOIN vwDimPlanningCategory D ON A.PlanningCategoryKey = D.PlanningCategoryKey
    WHERE A.AgentLineOfBusiness IS NOT NULL
      AND (D.PlanningCategoryBusiness IN (
            'Core - CSS Modern Work SBU',
            'Core - CSS MSS SBU')
           OR A.IsM365SR = 1)
  ) A 
  WHERE Row_No = 1
)
```

**What it does:**
- For each employee (`PARTITION BY EmployeeKey`), finds their most recent SR (`ORDER BY SRCreationDateTime DESC`).
- Only considers SRs where the agent had a non-NULL LOB and was working on MW/MSS/M365 tickets.
- `Row_No = 1` picks the latest record — this gives the "current" LOB for each agent.
- **Why:** NRT database doesn't have a `vwBridgeNativeAgentEmployeeSecure` table, so this CTE reconstructs the agent's LOB from historical SR data.

### 9.2 Query: DfM Collaborations Commercial (Main Query)

**Database:** `UDPCommercial` on `udpsqlprod.database.windows.net`  
**Parameters:** `Days = -100`, `EndDate = GETUTCDATE()`

#### FROM & JOIN — Complete Table Map

```
vwFactSupportServiceRequest sr                         ← Main fact: Service Requests
  ├─ INNER JOIN vwDimSupportServiceRequestDetail A     ← SR detail (M365 flag, dates, status)
  │     ON A.ServiceRequestNumber = sr.ServiceRequestNumber
  ├─ INNER JOIN vwFactTask t                           ← Collaboration tasks
  │     ON sr.ServiceRequestKey = t.ServiceRequestKey
  ├─ INNER JOIN vwDimTaskAttribute ta                  ← Task type filter
  │     ON t.TaskAttributeKey = ta.TaskAttributeKey
  ├─ LEFT JOIN vwDimEmployeeSecure aes                 ← Collab task owner (agent info)
  │     ON t.TaskOwnerEmployeeKey = aes.EmployeeKey
  ├─ LEFT JOIN vwDimSupportAreaPath sap                ← Collab SAP (technology path)
  │     ON t.SupportAreaPathKey = sap.SAPKey
  ├─ LEFT JOIN vwDimSupportAreaPath sap1               ← Ticket SAP
  │     ON sr.SupportAreaPathKey = sap1.SAPKey
  ├─ LEFT JOIN vwDimEmployeeSecure C                   ← Ticket current owner
  │     ON sr.CurrentOwnerEmployeeKey = C.EmployeeKey
  ├─ LEFT JOIN vwDimPlanningCategory P                 ← Ticket CURRENT planning category
  │     ON P.PlanningCategoryKey = sr.PlanningCategoryKey
  ├─ LEFT JOIN vwDimPlanningCategory P2                ← Ticket INITIAL planning category
  │     ON P2.PlanningCategoryKey = sr.InitialPlanningCategoryKey
  ├─ LEFT JOIN vwDimPlanningCategory P1                ← Collab task planning category
  │     ON P1.PlanningCategoryKey = t.PlanningCategoryKey
  ├─ LEFT JOIN vwDimEmployeeSecure es                  ← Ticket current owner (for email)
  │     ON sr.CurrentOwnerEmployeeKey = es.EmployeeKey
  ├─ LEFT JOIN vwDimEmployeeCompany ec                 ← Ticket owner's company/vendor
  │     ON es.EmployeeCompanyKey = ec.CompanyKey
  ├─ LEFT JOIN vwDimEmployeeCompany ec1                ← Collab owner's company/vendor
  │     ON aes.EmployeeCompanyKey = ec1.CompanyKey
  ├─ LEFT JOIN vwDimQueue q1                           ← Previous queue
  │     ON q1.QueueKey = t.PreviousAssignedQueueKey
  ├─ LEFT JOIN vwDimQueue q2                           ← Current queue
  │     ON q2.QueueKey = t.QueueKey
  ├─ LEFT JOIN vwDimProductMaster pm                   ← Product master (CloudProductFilter)
  │     ON pm.ProductMasterKey = t.ProductMasterKey
  ├─ LEFT JOIN vwSAPToSubPlanningCategory SAPt         ← SAP to sub-planning category mapping
  │     ON SAPt.SAPID = sap.SAPID
  ├─ LEFT JOIN vwDimPlanningCategory tPCY              ← Collab PCY derived from SAP
  │     ON tPCY.SubPlanningCategoryID = SAPt.SubPlanningCategoryKey
  ├─ LEFT JOIN vwDimEmployeeSecure em1                 ← Task creator (for email)
  │     ON t.CreatedByEmployeeKey = em1.EmployeeKey AND em1.IsCurrent = 'Yes'
  ├─ LEFT JOIN vwDimEmployeeSecure EM                  ← Task owner (for escalation)
  │     ON T.TaskOwnerEmployeeKey = EM.EmployeeKey
  ├─ LEFT JOIN vwDimEmployeeReportingSecure er         ← Reporting hierarchy (manager chain)
  │     ON er.EmployeeReportingKey = EM.EmployeeReportingKey
  ├─ LEFT JOIN vwDimEmployeeStaffingResourceType esf   ← Staffing type (FTE vs contractor)
  │     ON EM.StaffingResourceTypeKey = esf.StaffingResourceTypeKey
  ├─ LEFT JOIN vwDimServiceOfferingMaster SOM          ← Service offering (Enterprise Support, etc.)
  │     ON SOM.ServiceOfferingMasterKey = sr.ServiceOfferingMasterKey
  └─ LEFT JOIN vwBridgeNativeAgentEmployeeSecure br1   ← Native agent LOB (EU Schrems aware)
        ON br1.EmployeeKey = t.TaskOwnerEmployeeKey 
        AND br1.IsEUSchrems = t.IsEUSchrems
```

#### WHERE Clause — Business Filters (Explained)

```sql
WHERE
  -- 1. TASK TYPE FILTER: Only collaboration tasks
  TaskType = 'CollaborationTask' 

  -- 2. MODERN WORK SCOPE: ANY of these conditions qualifies the record
  AND (
    a.IsM365SR = 1                                              -- M365 service request flag
    OR p.PlanningCategoryBusiness IN (
      'Core - CSS Modern Work SBU',                             -- Modern Work
      'Core - CSS SCIM SBU',                                    -- Security, Compliance, Identity, Management
      'Core - CSS MSS SBU',                                     -- Microsoft Security Services
      'Core - CSS Apps and Infra SBU',                          -- Apps & Infrastructure
      'Core - CSS DTP SBU',                                     -- Desktop & Test Platform
      'Core - CSS MLGCS SBU'                                    -- Machine Learning / Global Customer Services
    )
    OR LEFT(aes.EmployeeCurrentLineOfBusiness, 13) = 'MW Commercial'  -- Agent LOB starts with "MW Commercial"
    OR ec1.CompanySiteName = 'Concentrix-Quezon City'           -- Specific Concentrix site (always included)
    OR ER.EmployeeLevel7ManagerEmail = 'brittma'                -- Specific manager chain (always included)
  )

  -- 3. DATE RANGE: Closed within last 100 days OR still open
  AND (
    CAST(a.ClosedDateTime AS Date) >= DATEADD(DAY, @days, @startdate) 
    OR a.ClosedDateTime IS NULL                                 -- Open tickets: always included
  )

  -- 4. REQUEST TYPE: Only real customer incidents
  AND a.ServiceRequestType IN ('Incident', 'Non-Incident')

  -- 5. DATA QUALITY: Only valid, non-purged records
  AND sr.IsCubeFlag = 1           -- Valid for reporting cube
  AND a.IsPurged <> 'Yes'         -- Not GDPR-purged
```

**Filter Logic Explained:**

| Filter | Why It Exists |
|--------|--------------|
| `TaskType = 'CollaborationTask'` | Excludes other task types (Escalation, Advisory, etc.) |
| `IsM365SR = 1` | Catches all M365 SRs regardless of which planning category they're in |
| `PlanningCategoryBusiness IN (...)` | Catches SRs in MW-related planning categories, even if agent is from another org |
| `LEFT(LOB, 13) = 'MW Commercial'` | Catches agents assigned to MW LOB even if the ticket's PCY isn't MW |
| `CompanySiteName = 'Concentrix-Quezon City'` | Specific site always included (historical org reason) |
| `EmployeeLevel7ManagerEmail = 'brittma'` | Specific manager org always included (likely an MW-adjacent team) |
| `ClosedDateTime >= DATEADD(-100 days)` | 100-day lookback for closed collabs — balances data volume with history |
| `ClosedDateTime IS NULL` | All open/in-progress collabs always appear regardless of age |
| `ServiceRequestType IN ('Incident', 'Non-Incident')` | Only actual customer issues — excludes advisory, training, etc. |
| `IsCubeFlag = 1` | Standard UDP data quality filter — only records that passed ETL validation |
| `IsPurged <> 'Yes'` | Excludes GDPR-purged records (customer privacy compliance) |

#### Key Calculated Columns in SELECT

```sql
-- Escalation Level: parsed from collaboration internal title
CASE 
  WHEN t.InternalTitle LIKE '%L2%' OR t.InternalTitle LIKE '%l2%' THEN 2
  WHEN t.InternalTitle LIKE '%L1%' OR t.InternalTitle LIKE '%l1%' THEN 1 
  ELSE NULL 
END AS EscalationLevel

-- Escalation Owner: full email with Microsoft domain appended
er.EmployeeEmail + '@microsoft.com' AS EscalationOwner

-- Dataset type label: hardcoded per query to track data source
DataSetType = 'Closed and Open - Commercial'

-- Agent LOB from bridge table (native, EU-Schrems-aware)
br1.NativeEmployeeCurrentLineOfBusiness AS CollabAgentLOB

-- Agent LOB from employee secure (current profile)
aes.EmployeeCurrentLineOfBusiness AS CollabAgentLOB1
```

#### Power Query M Transformations (after SQL)

```
Step 1: Rename — SkillIds → SkillIds.1, CreateDateTime → Collab CreateDateTime, 
        ClosedDateTime → Collab ClosedDateTime, Escalation SupportAreaName → Collab SAP
Step 2: Add column — "Report refresh collab" = DateTime.LocalNow() (refresh timestamp)
Step 3: Rename — ManagerEmail → Collab ManagerEmail, SupplierNameEscalation → Collab Supplier Name
Step 4: Transform — Report refresh collab → text type
Step 5: Replace errors — null for any conversion errors
```

### 9.3 Query: DfM Collaborations NRT (LatestData)

**Database:** `UDPCommercial_NRT` on `udpdatamartNRT.database.windows.net`  
**Parameters:** `DaysNRT = -3`, `EndDate = GETUTCDATE()`  
**Uses CTE:** `ALOB` (see section 8.1)

#### Key Differences from Commercial

| Aspect | Commercial | NRT (LatestData) |
|--------|-----------|-------------------|
| **Main SR table** | `vwFactSupportServiceRequest` | `vwFactSR` |
| **Task table** | `vwFactTask` (join on `ServiceRequestKey`) | `vwFactCollaborationTasks` (join on `SRNumber`) |
| **Employee table** | `vwDimEmployeeSecure` (GDPR-compliant) | `vwDimEmployee` |
| **Agent LOB source** | `vwBridgeNativeAgentEmployeeSecure` (bridge table) | ALOB CTE (computed from historical SRs) |
| **Task type filter** | `TaskType = 'CollaborationTask'` via `vwDimTaskAttribute` INNER JOIN | No task type filter — `vwFactCollaborationTasks` already filters for collabs |
| **MW scope filter** | 6 PCY categories + LOB + site + manager | 3 PCY categories + M365 flag only |
| **Date filter** | `ClosedDateTime >= -100 days OR NULL` | `UpdatedDateTime >= -3 days` |
| **Lookback** | 100 days | 3 days |
| **DataSetType** | "Closed and Open - Commercial" | "Open - NRT" |
| **Extra columns** | `CloudProductFilter`, `TicketServiceName`, `TicketServiceOffering`, reporting hierarchy | Fewer columns — no product master, no reporting hierarchy |
| **IsPurged check** | `<> 'Yes'` (string) | `<> 1` (integer) |

#### NRT WHERE Clause

```sql
WHERE
  -- Simpler MW scope: M365 flag or 3 core PCYs
  (t.IsM365SR = 1 
   OR p1.PlanningCategoryBusiness IN (
     'Core - CSS Modern Work SBU', 'Core - CSS MSS SBU') 
   OR sr.IsM365SR = 1)
  AND sr.SRType IN ('Incident', 'Non-Incident')
  AND sr.IsCubeFlag = 1
  AND sr.IsPurged <> 1
  -- Short lookback: recently updated only
  AND CAST(t.UpdatedDateTime AS Date) >= DATEADD(DAY, @days, @startDate)
```

### 9.4 Query: DfM Collaborations NRT (unassigned)

**Same as NRT (LatestData) except:**

| Difference | Detail |
|-----------|--------|
| **Extra WHERE filter** | `(t.TaskOwnerEmployeeKey IS NULL OR = -1 OR = 0)` — only unassigned tasks |
| **Lookback parameter** | Uses `Days` (-100) NOT `DaysNRT` (-3) — wider lookback for unassigned detection |
| **Date logic** | `SRCreationDateTime >= -100 days OR SRClosedDateTime >= -100 days OR SRClosedDateTime IS NULL` |
| **DataSetType** | "Unassigned - NRT" |
| **Purpose** | Captures collaboration tasks where no agent has been assigned as owner |

### 9.5 Query: DfM Collaborations Commercial (2)

**Same as Commercial (main) except:**

| Difference | Detail |
|-----------|--------|
| **Date filter** | `CreatedTime >= -100 days OR ClosedDateTime >= -100 days OR ClosedDateTime IS NULL` (includes creation date) |
| **Agent LOB** | Uses `aes.EmployeeCurrentLineOfBusiness` directly (no bridge table) |
| **Missing columns** | No `CollabAgentLOB1`, `CollabAgentLOBUpdateDate1` |
| **Purpose** | Alternative for "All Collaborations (Latest)" output — uses created OR closed date logic |

### Complete Table Reference

| View/Table | Alias(es) | Type | Description |
|-----------|-----------|------|-------------|
| `vwFactSupportServiceRequest` | `sr` | Fact | Service request fact (Commercial DB) |
| `vwFactSR` | `sr` | Fact | Service request fact (NRT DB) |
| `vwDimSupportServiceRequestDetail` | `A` | Detail | SR detail — M365 flag, completion dates, purge status, SR type |
| `vwFactTask` | `t` | Fact | Task fact (Commercial) — all task types |
| `vwFactCollaborationTasks` | `t` | Fact | Collaboration tasks only (NRT) — pre-filtered to collab type |
| `vwDimTaskAttribute` | `ta` | Dim | Task type classification (`TaskType` = 'CollaborationTask') |
| `vwDimEmployeeSecure` | `aes`, `C`, `es`, `em1`, `EM` | Dim | Employee data — GDPR-compliant (Commercial) |
| `vwDimEmployee` | `aes`, `es`, `B`, `EM` | Dim | Employee data (NRT) |
| `vwDimSupportAreaPath` | `sap`, `sap1` | Dim | Support Area Path — technology routing & product mapping |
| `vwDimPlanningCategory` | `P`, `P1`, `P2`, `tPCY`, `D` | Dim | Planning category hierarchy (multiple aliases for different join purposes) |
| `vwDimEmployeeCompany` | `ec`, `ec1` | Dim | Employee-to-company/vendor mapping |
| `vwDimQueue` | `q1`, `q2` | Dim | Queue assignments (initial and current) |
| `vwDimProductMaster` | `pm` | Dim | Product master — provides `CloudProductFilter` |
| `vwDimServiceOfferingMaster` | `SOM` | Dim | Service offering classification (Enterprise Support, Premier, etc.) |
| `vwDimEmployeeReportingSecure` | `er` | Dim | Reporting hierarchy — Level 7/8 manager emails |
| `vwDimEmployeeStaffingResourceType` / `vwDimStaffingResourceType` | `esf` | Dim | Staffing type — FTE, contractor, delivery partner |
| `vwBridgeNativeAgentEmployeeSecure` | `br1` | Bridge | Native agent LOB with EU Schrems II compliance flag |
| `vwSAPToSubPlanningCategory` | `SAPt` | Mapping | Maps SAP ID → Sub-Planning Category Key |

---

## 10. Anti-Join & Output Queries — M Code Logic

### Open (only in NRT)

```powerquery
let
  Source = Table.NestedJoin(
    #"DfM Collaborations NRT (LatestData)", {"CwsId"}, 
    #"DfM Collaborations Commercial", {"CwsId"}, 
    "DfM Collaborations Commercial", 
    JoinKind.LeftAnti
  ),
  #"Remove columns" = Table.RemoveColumns(Source, 
    Table.ColumnsOfType(Source, {type table, type record, type list, ...}))
in
  #"Remove columns"
```

**Logic:** Takes all rows from NRT (LatestData) and **removes** any that have a matching `CwsId` in Commercial. Result = records that exist ONLY in NRT (not yet replicated to Commercial).

### Unassigned (only in NRT)

Same pattern: NRT (unassigned) minus Commercial by `CwsId`.

### All Collaborations ★ (Main Output)

```powerquery
let
  Source = Table.Combine({
    #"DfM Collaborations Commercial",       -- Full Commercial data (100-day lookback)
    #"Open (only in NRT)",                   -- NRT open records not yet in Commercial
    #"Unassigned (only in NRT)"              -- NRT unassigned records not yet in Commercial
  }),
  #"Transform columns" = Table.TransformColumnTypes(#"Remove columns", {
    {"LastUpdatedByName", type text}, 
    {"AssistanceType", type text}, 
    {"TicketNumber", type text}, 
    {"IsPartnerServiceRequest", type text}
  }),
  #"Replace errors" = Table.ReplaceErrorValues(#"Transform columns", {
    {"LastUpdatedByName", null}, {"AssistanceType", null}, 
    {"TicketNumber", null}, {"IsPartnerServiceRequest", null}
  })
in
  #"Replace errors"
```

**Result:** A complete, deduplicated dataset where:
- Commercial data is the primary source (100-day lookback)
- NRT fills in recently-updated open records not yet in Commercial
- NRT fills in unassigned tasks not yet in Commercial

### All Collaborations (Latest)

```powerquery
let
  Source = Table.Combine({
    #"DfM Collaborations NRT (LatestData)",
    #"DfM Collaborations Commercial (2)"
  }),
  #"Removed duplicates" = Table.Distinct(Source, {"CwsId"}),
  -- Type transforms and error handling same as above
```

**Result:** Alternative view using `DISTINCT` on `CwsId` across both NRT and Commercial (2). Since NRT is listed first in the combine, its records take precedence during deduplication.

---

## 11. Data Flow Diagram

```
┌──────────────────────────────┐
│ PARAMETERS                   │
├──────────────────────────────┤
│ Days = -100                  │  ──→ Used by: Commercial, Commercial(2), NRT(unassigned)
│ DaysNRT = -3                 │  ──→ Used by: NRT(LatestData) only
│ EndDate = GETUTCDATE()       │  ──→ Used by: All SQL queries
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ SOURCE QUERIES (SQL → Azure SQL)                                         │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  UDPCommercial (udpsqlprod)              UDPCommercial_NRT (udpdatamartNRT)
│  ┌────────────────────────────┐          ┌─────────────────────────────┐ │
│  │ ② Commercial               │          │ ① NRT (unassigned)          │ │
│  │   -100 day lookback        │          │   -100 day lookback         │ │
│  │   TaskType = Collab        │          │   Owner IS NULL/-1/0        │ │
│  │   + LOB/PCY/site filters   │          │   + M365/PCY filters        │ │
│  │   ALOB via bridge table    │          │   ALOB via CTE              │ │
│  ├────────────────────────────┤          ├─────────────────────────────┤ │
│  │ ④ Commercial (2)           │          │ ③ NRT (LatestData)          │ │
│  │   -100 day lookback        │          │   -3 day lookback           │ │
│  │   Created OR Closed filter │          │   UpdatedDateTime filter    │ │
│  │   Direct LOB (no bridge)   │          │   ALOB via CTE              │ │
│  └────────────┬───────────────┘          └──────────────┬──────────────┘ │
│               │                                          │               │
└───────────────┼──────────────────────────────────────────┼───────────────┘
                │                                          │
                ▼                                          ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ ANTI-JOIN FILTERS (Power Query M)                                        │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  ⑤ Open (only in NRT) = ③ NRT(LatestData) ∖ ② Commercial               │
│     → Removes records already in Commercial by CwsId match               │
│                                                                          │
│  ⑥ Unassigned (only in NRT) = ① NRT(unassigned) ∖ ② Commercial         │
│     → Removes records already in Commercial by CwsId match               │
│                                                                          │
└──────────────────────────────┬───────────────────────────────────────────┘
                               │
                               ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ FINAL OUTPUTS                                                            │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  ⑦ All Collaborations ★  (MAIN)         ⑧ All Collaborations (Latest)   │
│     = ② Commercial                          = ③ NRT(LatestData)          │
│     + ⑤ Open (only in NRT)                  + ④ Commercial(2)            │
│     + ⑥ Unassigned (only in NRT)            → DISTINCT on CwsId         │
│     → Table.Combine (append)                                             │
│     → Type transforms                                                    │
│     → Error handling                                                     │
│                                                                          │
│  ★ = Primary output fed to Semantic Model                                │
│                                                                          │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 12. Refresh Strategy & Data Freshness

| Aspect | Detail |
|--------|--------|
| **Commercial lookback** | 100 days — captures closed + open collabs over ~3 months |
| **NRT lookback** | 3 days — recent updates only, fast refresh |
| **Deduplication** | Anti-join on `CwsId` ensures NRT-only records don't duplicate Commercial data |
| **Open tickets** | Always included from Commercial (`ClosedDateTime IS NULL`) |
| **Unassigned tasks** | Captured separately from NRT where `TaskOwnerEmployeeKey` is null/blank |
| **Refresh timestamp** | `Report refresh collab` column shows when data was last refreshed |
| **Data latency** | Commercial: ~24 hours (ETL processing) / NRT: near real-time (minutes to hours) |

### Why Two Databases?

- **Commercial (`UDPCommercial`)** is the authoritative, fully-processed production database. Data appears here after ETL processing (usually next day). It has more tables and columns available (bridge tables, reporting hierarchy, service offering master).
- **NRT (`UDPCommercial_NRT`)** is a near-real-time replica with faster data availability but potentially less complete processing. It uses different (simpler) view names and lacks some dimension tables.
- The dataflow combines both to get: **historical accuracy from Commercial** + **real-time freshness from NRT**.

---

## 13. Common Scenarios & How to Investigate

### "A collaboration is missing from the report"

1. Check if the task was created > 100 days ago and is already closed → it aged out of the lookback window
2. Check `IsCubeFlag = 1` — if 0, the record failed ETL validation and is excluded
3. Check `IsPurged` — if 'Yes' or 1, data was GDPR-purged and excluded
4. Check `ServiceRequestType` — must be 'Incident' or 'Non-Incident' (not 'Advisory')
5. Check if it matches MW scope filters: `IsM365SR`, PCY, LOB, specific site, or manager chain
6. Check in the dataflow source query directly with the `TaskNumber`

### "Numbers don't match between this report and another"

- NRT only looks back 3 days by default (`DaysNRT = -3`). Commercial looks back 100 days.
- The anti-join removes NRT records found in Commercial — timing of Commercial ETL affects the overlap
- `DataSetType` column shows the source: "Closed and Open - Commercial", "Open - NRT", "Unassigned - NRT"
- The MW scope filter in Commercial is broader (6 PCY categories + LOB + site + manager) than NRT (3 PCY + M365 only)

### "I see duplicate tasks"

- Check `CwsId` — this is the unique key used for deduplication in anti-joins and DISTINCT
- In "All Collaborations" output, anti-join should prevent dupes. If dupes exist, check if `CwsId` values differ between Commercial and NRT for the same logical task (possible if `FactTaskKey` ≠ `TaskID`)
- `TicketNumber` vs `Ticket Number` — these are separate columns and may have different values

### "Collab shows wrong vendor or LOB"

- `CollabVendor` = vendor of the **collaboration owner** (derived from `vwDimEmployeeCompany.CompanySiteName`)
- `TicketVendor` = vendor of the **ticket owner** (different join path, same dimension)
- `CollabAgentLOB` = from `vwBridgeNativeAgentEmployeeSecure` (native, EU Schrems-aware)
- `CollabAgentLOB1` = from `vwDimEmployeeSecure.EmployeeCurrentLineOfBusiness` (employee profile)
- These **two LOB sources may disagree** — the bridge table has the "native" (regional) LOB, while the employee profile has the "current" profile LOB
- `MW Agent LOB (Collab)` is derived from `CollabAgentLOB` — check which source is being used

### "What does Scenario (updated) mean?"

The `Scenario (updated)` column categorizes each collaboration:
- **"Collab for other vendor"** — CollabVendor ≠ TicketVendor (cross-vendor)
- **"Collab for other PCY"** — Same vendor, different planning category business (cross-PCY)
- **"Collab for same vendor and PCY"** — Normal same-team collaboration

### "How do I find a specific ticket?"

1. Go to the **TicketSearch** page (no default filters)
2. Use the built-in Power BI filter pane to search by `TaskNumber` or `TicketNumber`
3. Or use DAX: `EVALUATE FILTER('DfM Collaborations', 'DfM Collaborations'[TaskNumber] = "your_task_number")`

---

## 14. Key Metrics Quick Reference

| Metric | How It's Measured | Where to Find |
|--------|------------------|---------------|
| **Total Collaborations** | `COUNT(TaskNumber)` | Summary page |
| **Total Unique Tickets** | `COUNT(Ticket Number)` | Summary page |
| **Cross-Vendor Collabs** | `COUNT(TaskNumber)` WHERE `CollForOtherVendor = 1` | Collabs for Other Vendors page |
| **Cross-PCY Collabs** | `COUNT(TaskNumber)` WHERE MW Collab = true AND MW Ticket = false | Collabs for Other PCYs page |
| **Collab by Scenario** | `COUNT(TaskNumber)` BY `Scenario (updated)` | Summary page chart, Draft page |
| **Vendor Agent LOB Distribution** | Pivot by CollabVendor × CollabAgentLOB | MW Agents page |

---

## 15. File Listing & Related Assets

### M Code Files

```
1. Collaboration/
├── Days.m                                     (87 bytes)   Parameter: -100
├── DaysNRT.m                                  (86 bytes)   Parameter: -3
├── EndDate.m                                  (98 bytes)   Parameter: GETUTCDATE()
├── DfM Collaborations NRT (unassigned).m      (9,514 bytes) SQL + M code
├── DfM Collaborations Commercial.m            (9,829 bytes) SQL + M code
├── DfM Collaborations NRT (LatestData).m      (9,870 bytes) SQL + M code
├── DfM Collaborations Commercial (2).m        (9,325 bytes) SQL + M code
├── Open (only in NRT).m                       (376 bytes)  Anti-join M code
├── Unassigned (only in NRT).m                 (376 bytes)  Anti-join M code
├── All Collaborations.m                       (709 bytes)  ★ Main output
├── All Collaborations (Latest).m              (598 bytes)  Alt output
└── README.md                                               This file
```

### Related Assets

| Asset | Link |
|-------|------|
| **Power BI Report** | [Open in Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/000d0c09-89f4-4fef-99d7-dbccdca6a6bf) |
| **Dataflow** | [Power Platform Dataflow](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/dataflows/9c826c7f-a6aa-49ca-9ba6-3fcf81605720) |
| **Semantic Model** | [1. Collaborations model](https://app.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/datasets/6353c5ea-8a15-4be8-9be9-57d90015e47d) |

---

## Extracted: March 20, 2026

**Source:** Power Platform Dataflow (Power Query Editor) + Power BI Remote MCP Server  
**Generated by:** document-powerbi-report skill
