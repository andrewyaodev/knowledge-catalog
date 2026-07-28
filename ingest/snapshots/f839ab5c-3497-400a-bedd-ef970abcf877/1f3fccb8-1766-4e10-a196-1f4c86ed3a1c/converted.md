# 1. MIRC (new) — Report Documentation

**Audience:** New team members, quality analysts, and delivery partner managers who need to understand MIRC (Most Impactful Root Cause) survey review tracking.

**Purpose:** Tracks whether bottom-box and middle-box customer satisfaction surveys have been reviewed through the MIRC process, what root causes were identified, and how those reasons trend over time by technology and category.

---

## Table of Contents

1. [Report Overview](#1-report-overview)
2. [Purpose & Business Questions](#2-purpose--business-questions)
3. [Key Business Glossary](#3-key-business-glossary)
4. [Report Pages](#4-report-pages)
5. [Report-Level Filters](#5-report-level-filters)
6. [Data Architecture](#6-data-architecture)
7. [Semantic Model — Tables & Relationships](#7-semantic-model--tables--relationships)
8. [DAX Measures](#8-dax-measures)
9. [Calculated Columns — Business Logic](#9-calculated-columns--business-logic)
10. [Dataflow / SQL Deep Dive](#10-dataflow--sql-deep-dive)
11. [Data Flow Diagram](#11-data-flow-diagram)
12. [Data Refresh & Freshness](#12-data-refresh--freshness)
13. [Key Findings & Observations](#13-key-findings--observations)
14. [Troubleshooting Scenarios](#14-troubleshooting-scenarios)
15. [Metrics Quick Reference](#15-metrics-quick-reference)
16. [File Listing](#16-file-listing)

**Technical Deep-Dives:**
- [Appendix A: SQL Deep Dive — Surveys Query](#appendix-a-sql-deep-dive--surveys-query)
- [Appendix B: Calculated Column Dependency Chain](#appendix-b-calculated-column-dependency-chain)

---

## 1. Report Overview

| Property | Value |
|----------|-------|
| **Report Name** | 1. MIRC (new) |
| **Workspace** | MSS DnA COE Production |
| **Last Modified** | November 24, 2025 |
| **Semantic Model** | 1. MIRC (new) |
| **Report ID** | `f90eb5b4-6a5b-43c4-a747-00b88455cf3a` |
| **Semantic Model ID** | `c2290d97-741a-4167-90b6-ef7b5570ec2e` |
| **Workspace ID** | `403be4e3-3c5f-46d2-ae47-c11a6664cf05` |
| **Report URL** | [Open in Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/f90eb5b4-6a5b-43c4-a747-00b88455cf3a) |
| **Source Database** | `udpsqlprod.database.windows.net` / `UDPCommercial` |
| **Tables** | 4 (Append1, Reasons, Surveys, UsersToDeliveryPartnersMapping) |
| **Measures** | 3 explicit |
| **Calculated Columns** | 17 on the Surveys table |

---

## 2. Purpose & Business Questions

This report is the **MIRC (Most Impactful Root Cause) review tracking dashboard** for the Modern Work (MW) Commercial support organization. MIRC reviews are manual quality analyses performed on customer satisfaction surveys — particularly bottom-box (ratings 1-2) and middle-box (ratings 3-4) surveys — to determine **why** customers were dissatisfied.

### Core Business Questions

1. **What percentage of surveys have been reviewed?** — `% MIRC` tracks review completion.
2. **What are the top root-cause categories?** — Primary, Secondary, Tertiary reason breakdowns.
3. **How do root causes trend over time?** — Monthly ribbon charts show category shifts.
4. **Which technologies generate the most dissatisfaction?** — Technology-by-category and technology-by-month views.
5. **What are the top sub-categories?** — Drill into sub-level reason granularity.
6. **Are reviews being done consistently across vendors?** — Audit page shows MIRC completion rates by vendor and planning category.

### Who Uses This Report

| Role | What They Look At |
|------|-------------------|
| Quality Analysts | MIRC completion rates, top root-cause categories, ticket-level details |
| Delivery Partner Managers | Vendor-specific MIRC audit status (% reviewed), reason trends |
| Program Managers | Technology-level dissatisfaction patterns, trending categories |
| Team Leads | Monthly subcategory shifts, coaching opportunities |

---

## 3. Key Business Glossary

| Term | Full Name | Meaning |
|------|-----------|---------|
| **MIRC** | Most Impactful Root Cause | Manual review process to classify why a customer survey scored poorly |
| **CSAT** | Customer Satisfaction | 1-5 rating from post-interaction survey |
| **CSAT_BOX** | CSAT Box Category | Top Box (5), Middle Box (3-4), Bottom Box (1-2) |
| **Top Box (TB)** | — | Rating = 5 |
| **Middle Box (MB)** | — | Rating = 3 or 4 |
| **Bottom Box (BB)** | — | Rating = 1 or 2 |
| **CVR** | Customer Verbatim Response / Customer Verified Resolution | Whether the customer confirmed the issue was resolved |
| **SSAT** | Support Satisfaction Score | Numeric CSAT score |
| **HasMirc** | — | Binary flag (0/1): does this survey have a MIRC review? |
| **SAP / SAPPath** | Support Area Path | Hierarchical product categorization |
| **DfM** | Delivery from Microsoft | The outsourced support delivery program |
| **Vendor** | — | Normalized delivery partner company name (e.g., Concentrix, Wicresoft) |
| **DeliveryRegion** | — | Geographic region of the support agent (EMEA, INDIA, APAC, LATAM, NOAM) |
| **NativeEmployeeAlias** | — | Agent's identity from the native (source) system |
| **FactSurveyKey** | — | Unique identifier for each survey response (the join key to MIRC data) |
| **ServiceRequestNumber** | — | The support ticket number |
| **PlanningCategory** | — | Business planning category (e.g., Modern O365, SMB O365) |
| **ServiceOfferingLevel1** | — | High-level service offering (report filters to "Broad Commercial") |

---

## 4. Report Pages

| # | Page Name | Purpose | Key Visuals |
|---|-----------|---------|-------------|
| 1 | **TopCategories** | Top 10 primary root-cause categories over time (Broad Commercial only) | Ticket Details table; Top 10 Reasons ribbon chart (count); Top 10 Reasons stacked column (%) |
| 2 | **Audit CSS** | MIRC review completion audit by vendor, planning category, and CSAT box | Ticket Details table with HasMirc flag; Pivot: SurveyDate × Vendor × PlanningCategory × CSAT_BOX with % MIRC, No Mirc, No Surveys |
| 3 | **By Technologies** | Root causes broken down by technology (Broad Commercial, non-null Tech only) | Ticket Details table; Technology by Category ribbon; Technology by SubTopic ribbon; Technology by Month ribbon |
| 4 | **Top Sub-Categories** | Top 10 sub-level reason categories over time (Broad Commercial only) | Ticket Details table with Vendor column; Top 10 Subcategory ribbon chart (count); Top 10 Subcategory stacked column (%) |
| 5 | **Draft** | Working/development page — pivot of Primary Reason × Subcategory with counts | Pivot table (MIRC_PrimaryReason × Subcategory → count); Detail table |

---

## 5. Report-Level Filters

These filters apply to **all pages** unless overridden at page or visual level:

| Filter | Condition | Effect |
|--------|-----------|--------|
| `Append1[Analysis Date]` | Last 3 months (rolling) | Limits MIRC reviews to recent 3-month window |
| `Surveys[SurveyDate]` | Last 3 months (rolling) | Limits surveys to same 3-month window |
| `Surveys[Rating]` | > 1 | **Excludes rating=1** — only shows ratings 2-5 |
| `Surveys[Vendor]` | NOT "Microsoft" | Excludes internal Microsoft agents — report focuses on delivery partners only |

**Page-level overrides:**
- Pages 1, 3, 4 also filter `ServiceOfferingLevel1 = 'Broad Commercial'`
- Page 3 additionally filters `Reasons[Technology] NOT NULL`
- Page 5 (Draft) filters `MIRC_PrimaryReason NOT NULL`

> **Note:** The report-level filter on `Rating > 1` means rating=1 surveys are excluded from all views. This may be intentional (different review process for rating=1) or a configuration to investigate.

---

## 6. Data Architecture

```
┌──────────────────────────┐     ┌────────────────────────────┐
│   SharePoint List(s)     │     │  udpsqlprod / UDPCommercial │
│   (MIRC Review Forms)    │     │  (Survey & Ticket Dims)     │
│                          │     │                              │
│  → Append1 table         │     │  → Surveys table (via M/SQL) │
│  → Reasons table         │     │                              │
│    (unpivoted categories)│     │                              │
└──────────┬───────────────┘     └──────────────┬───────────────┘
           │                                     │
           │         ┌──────────────────┐        │
           │         │  External Lookup  │        │
           │         │  UsersToDP Map   │        │
           │         └────────┬─────────┘        │
           │                  │                   │
           ▼                  ▼                   ▼
     ┌─────────────────────────────────────────────────┐
     │           Semantic Model: 1. MIRC (new)          │
     │                                                   │
     │  Surveys ──(FactSurveyKey)──▶ Reasons             │
     │     │                                              │
     │     └─── 17 calculated columns (MIRC lookups,     │
     │          Vendor normalization, CSAT box, etc.)     │
     │                                                   │
     │  3 Measures: % MIRC, No Surveys, No Mirc          │
     └──────────────────────┬────────────────────────────┘
                            │
                            ▼
     ┌───────────────────────────────────────────────────┐
     │              Report: 1. MIRC (new)                 │
     │  5 pages: Top Categories, Audit CSS,               │
     │  By Technologies, Top Sub-Categories, Draft        │
     └───────────────────────────────────────────────────┘
```

---

## 7. Semantic Model — Tables & Relationships

### Tables

| Table | Row Source | Purpose |
|-------|-----------|---------|
| **Surveys** | SQL query against `UDPCommercial` (via Power Query M) | Core fact table — one row per survey response, with agent/vendor/tenant context and 17 calculated columns |
| **Append1** | SharePoint list(s) — MIRC review records | Manual root-cause analysis data: primary/secondary/tertiary categories, technology, sub-topic, coaching notes |
| **Reasons** | Derived (likely unpivot of Append1 categories) | Flattened version of MIRC reason categories for ribbon/stacked charts — each row = one reason entry with Category, Subcategory, Technology, SubTopic |
| **UsersToDeliveryPartnersMapping** | External lookup | Maps agent email/alias to vendor company name; used for identity resolution |

### Relationships

| From Table | From Column | To Table | To Column | Direction |
|------------|-------------|----------|-----------|-----------|
| **Surveys** | FactSurveyKey | **Reasons** | Request ID | Surveys → Reasons (single-direction) |

> **Note:** Append1 is NOT formally related via a model relationship. Instead, MIRC data is brought into Surveys via **LOOKUPVALUE** calculated columns (e.g., `LOOKUPVALUE(Append1[Primary Category], Append1[Request ID], [FactSurveyKey])`). This means Append1 acts as a virtual lookup table.

---

## 8. DAX Measures

| Measure | Table | DAX Expression | Business Meaning |
|---------|-------|----------------|------------------|
| **No Surveys** | Surveys | `DISTINCTCOUNT([FactSurveyKey])` | Total distinct survey responses in current filter context |
| **No Mirc** | Surveys | `SUM([HasMirc])` | Count of surveys that have a MIRC review (HasMirc=1) |
| **% MIRC** | Surveys | `DIVIDE(SUM('Surveys'[HasMirc]), Surveys[No Surveys])` | Percentage of surveys with MIRC reviews — the primary KPI of this report |

### Implicit Measures (used in visuals but not defined as explicit measures)

| Visual Expression | Where Used | Meaning |
|-------------------|------------|---------|
| `COUNTNONNULL('Surveys'[SurveyID])` | Ribbon chart tooltips | Count of non-null survey IDs (tooltip context) |
| `COUNTNONNULL('Reasons'[Request ID])` | Ribbon/stacked charts (Y-axis) | Count of reason records — each survey can have multiple reason rows |
| `COUNTNONNULL('Reasons'[Request ID]) / SCOPEDEVAL(...)` | 100% stacked columns | Percentage of each category relative to total reasons |
| `COUNTNONNULL('Surveys'[FactSurveyKey])` | Draft pivot table | Survey count per Primary Reason × Subcategory |

---

## 9. Calculated Columns — Business Logic

All 17 calculated columns are on the **Surveys** table. They fall into three functional groups:

### Group 1: MIRC Lookups (9 columns)

These use `LOOKUPVALUE` to pull MIRC review data from the `Append1` table into each survey row, using `FactSurveyKey` ↔ `Request ID` as the join key.

| Column | Expression | Returns |
|--------|-----------|---------|
| `MIRC_PrimaryReason` | `LOOKUPVALUE(Append1[Primary Category], Append1[Request ID], [FactSurveyKey])` | Primary root-cause category |
| `MIRC_PrimaryReasonSubcategory` | `LOOKUPVALUE(Append1[Primary Subcategory], ...)` | Primary subcategory |
| `MIRC_SecondaryReason` | `LOOKUPVALUE(Append1[Secondary Category], ...)` | Secondary root-cause category |
| `MIRC_SecondaryReasonSubcategory` | `LOOKUPVALUE(Append1[Secondary Subcategory], ...)` | Secondary subcategory |
| `MIRC_TertiaryReason` | `LOOKUPVALUE(Append1[Tertiary Category], ...)` | Tertiary root-cause category |
| `MIRC_TertiaryReasonSubcategory` | `LOOKUPVALUE(Append1[Tertiary subcategory], ...)` | Tertiary subcategory |
| `MIRC_Technology` | `LOOKUPVALUE(Append1[Technology], ...)` | Technology from MIRC review |
| `MIRC_SubTopic` | `LOOKUPVALUE(Append1[Sub topic], ...)` | Sub-topic from MIRC review |
| `HasMirc` | `IF(ISBLANK(LOOKUPVALUE(Append1[Request ID], Append1[Request ID], [FactSurveyKey])), 0, 1)` | Binary flag: has MIRC review? |

### Group 2: Vendor / Agent Identity (6 columns)

These normalize vendor names and mask internal agents.

| Column | Expression Summary | Returns |
|--------|-------------------|---------|
| `Internal Or External` | `IF(CONTAINSSTRING([SupplierName], "Microsoft"), "Internal", "External")` | Classifies agent origin |
| `UnknownSupplierName` | `IF([SupplierName] = "Unknown-Unknown", 1, 0)` | Flag for unknown suppliers |
| `Survey NativeAgent` | External → NativeEmployeeAlias; Internal → "Internal Agent" | Agent identifier for grouping |
| `Vendor` | Complex: extracts vendor prefix from "Vendor-Site" format, falls back to other surveys for same agent when Unknown, applies name substitutions (Convergys→Concentrix, Tek Experts→Teknowledge Global Ltd, Avanade overrides for specific managers) | Normalized vendor name |
| `Vendor Site` | Extracts city/site after the "-" in SupplierName | Site location (e.g., "Cairo", "Pune") |
| `Agent Email` | Blank for Microsoft; prefers NativeEmployeeAlias, falls back to CurrentEmployeeEmail | Visible agent email |

<details>
<summary><strong>Full DAX for <code>Vendor</code> column (complex)</strong></summary>

```dax
var supplier = if(
    or([SupplierName]="Unknown-Unknown", ISBLANK([suppliername])),
    if(
        ISBLANK(
            maxx(
                FILTER(Surveys, AND(Surveys[Survey NativeAgent]=EARLIER([Survey NativeAgent]), Surveys[UnknownSupplierName]=0)),
                [SupplierName]
            )
        ),
        maxx(
            FILTER(Surveys, AND(Surveys[Survey NativeAgent]=EARLIER([Survey NativeAgent]), Surveys[UnknownSupplierName]=0)),
            [SupplierName]
        )
    ),
    [SupplierName]
)
return TRIM(SUBSTITUTE(
    SUBSTITUTE(
        if(or([CurrentManagerEmail]="v-lunalouie",[CurrentManagerEmail]="v-bcabaero"), "Avanade",
            if(supplier="Rhipe-Manila", "Rhipe",
                IF(OR(OR(supplier="Ntt Communications-Sapporo", supplier="Ntt Communications-Sendai"), supplier="Ntt Communications-Tokyo"), "NTT",
                    if(supplier="Concentrix Services Korea Limi-Seoul", "Concentrix",
                        IF(OR(supplier="CSS M365 Allyis", supplier="Devices-Allysis-Global"), "Allyis",
                            IF(CONTAINSSTRING(supplier,"Gigmo"), "Gigmos",
                                IF(CONTAINSSTRING(supplier,"Upwork"), "Upwork",
                                    IF(SEARCH("-", supplier, 1, -1) = -1,
                                        supplier,
                                        TRIM(LEFT(supplier, SEARCH("-", supplier, 1, -1) - 1))
                                    )
                                )
                            )
                        )
                    )
                )
            )
        ),
        "Convergys", "Concentrix"
    ),
    "Tek Experts", "Teknowledge Global Ltd"
))
```

**Logic flow:**
1. If SupplierName is "Unknown-Unknown" or blank → look up the most recent non-unknown supplier for the same NativeAgent
2. Override vendor for specific managers (`v-lunalouie`, `v-bcabaero`) → "Avanade"
3. Normalize specific names: Rhipe-Manila → "Rhipe", NTT Communications-* → "NTT", etc.
4. Generic: extract text before the first "-" (e.g., "Concentrix-Cairo" → "Concentrix")
5. Final substitutions: Convergys → Concentrix, Tek Experts → Teknowledge Global Ltd

</details>

### Group 3: Classification (2 columns)

| Column | Expression | Returns |
|--------|-----------|---------|
| `CSAT_BOX` | Rating=5 → "Top"; Rating=3-4 → "Middle"; Rating=1-2 → "Bottom" | Box category for survey rating |
| `Survey week` | `WEEKNUM([SurveyDate])` | ISO week number |

### Calculated Column Dependency Chain

```
SupplierName (source column)
  ├── Internal Or External  → classifies Microsoft vs non-Microsoft
  ├── UnknownSupplierName   → flags "Unknown-Unknown"
  ├── Survey NativeAgent    → depends on Internal Or External + NativeEmployeeAlias
  ├── Vendor                → depends on SupplierName, UnknownSupplierName,
  │                            Survey NativeAgent, CurrentManagerEmail
  ├── Vendor Site           → depends on SupplierName
  └── Agent Email           → depends on Vendor, NativeEmployeeAlias, CurrentEmployeeEmail

FactSurveyKey (source column)
  ├── HasMirc               → LOOKUPVALUE from Append1
  ├── MIRC_PrimaryReason    → LOOKUPVALUE from Append1
  ├── MIRC_PrimaryReasonSubcategory → LOOKUPVALUE from Append1
  ├── MIRC_SecondaryReason  → LOOKUPVALUE from Append1
  ├── MIRC_SecondaryReasonSubcategory → LOOKUPVALUE from Append1
  ├── MIRC_TertiaryReason   → LOOKUPVALUE from Append1
  ├── MIRC_TertiaryReasonSubcategory → LOOKUPVALUE from Append1
  ├── MIRC_Technology       → LOOKUPVALUE from Append1
  └── MIRC_SubTopic         → LOOKUPVALUE from Append1

Rating (source column)
  └── CSAT_BOX              → Top/Middle/Bottom classification

SurveyDate (source column)
  └── Survey week           → week number
```

---

## 10. Dataflow / SQL Deep Dive

The **Surveys** table is loaded via a Power Query M expression that executes a parameterized SQL query against `UDPCommercial`.

### Power Query M Wrapper

The M code:
1. Connects to `udpsqlprod.database.windows.net` / `UDPCommercial` via `Sql.Database`
2. Injects parameters `days` and `enddate` via string concatenation (`& Text.From(days) &`)
3. Executes a complex SQL query with 4 CTEs
4. Renames `CurrentManager` → `CurrentManagerEmail`
5. Adds a `report refresh survey` column with `DateTime.LocalNow()`
6. Casts the refresh timestamp to text

> **Security note:** The SQL parameters are injected via string concatenation rather than parameterized queries. This is a common Power Query pattern but worth noting.

### SQL Query Structure Overview

The SQL query has **4 CTEs** and a final SELECT:

| CTE | Purpose |
|-----|---------|
| **`orgs`** | Maps `EmployeeCompanyKey` → organization name, delivery area/region, supplier name. Contains hardcoded `CASE` statement mapping `CompanySiteName` → `DeliveryRegion1` (EMEA, INDIA, APAC, LATAM). |
| **`InternalAgent`** | Deduplicates employee records — picks the most recent record per email using `ROW_NUMBER()` partitioned by `EmployeeEmail`. |
| **`ManagerInternalPeople`** | Resolves manager email and skip-level manager ID by joining `InternalAgent` back to `vwDimEmployeeSecure` on `ManagerID`. |
| **`Surveys`** | The main CTE — joins `vwFactSurvey` with 20+ dimension/bridge tables to produce the full survey record with agent, vendor, tenant, geography, product, and native-system fields. Also contains a second hardcoded `DeliveryRegion1` CASE statement (more granular than `orgs`). |

The final SELECT simply returns all columns from the `Surveys` CTE.

See [Appendix A](#appendix-a-sql-deep-dive--surveys-query) for the full SQL breakdown.

---

## 11. Data Flow Diagram

```
┌──────────────────────┐       ┌──────────────────────────────┐
│   SharePoint Lists   │       │   udpsqlprod / UDPCommercial  │
│   (MIRC Reviews)     │       │                                │
│                      │       │   vwFactSurvey                 │
│   └─▶ Append1        │       │   vwFActSupportServiceRequest  │
│   └─▶ Reasons        │       │   vwDimSupportServiceReqDetail │
│                      │       │   vwDimEmployeeSecure          │
└──────────┬───────────┘       │   vwDimEmployeeCompany         │
           │                   │   vwDimPlanningCategory         │
           │                   │   + 15 more dim/bridge tables   │
           │                   └───────────────┬────────────────┘
           │                                   │
           │              SQL (4 CTEs)         │
           │              + M transforms       │
           │                                   │
           ▼                                   ▼
     ┌───────────────────────────────────────────────┐
     │        Semantic Model: 1. MIRC (new)           │
     │                                                 │
     │   Append1 ◄──LOOKUPVALUE── Surveys ──FK──▶ Reasons│
     │                              │                  │
     │                    17 calc columns              │
     │                    3 measures                   │
     └───────────────────────┬─────────────────────────┘
                             │
                             ▼
     ┌───────────────────────────────────────────────┐
     │              Report: 1. MIRC (new)             │
     │                                                 │
     │   TopCategories │ Audit CSS │ By Technologies   │
     │   Top Sub-Categories │ Draft                    │
     └───────────────────────────────────────────────┘
```

---

## 12. Data Refresh & Freshness

| Aspect | Detail |
|--------|--------|
| **SQL Date Range** | `@days` parameter lookback from `@EndDate` — configurable but typically covers ~100+ days |
| **Refresh Marker** | `report refresh survey` column = `DateTime.LocalNow()` at refresh time |
| **Source Freshness** | Commercial pipeline data — typically <24h lag from operational system |
| **MIRC Reviews (Append1)** | SharePoint list — real-time as reviewers submit; refresh frequency depends on Power BI dataset schedule |

---

## 13. Key Findings & Observations

| # | Finding | Impact | Where Documented |
|---|---------|--------|-------------------|
| 1 | **Append1 uses LOOKUPVALUE instead of a formal relationship.** The MIRC review data in Append1 is joined to Surveys via 9 DAX `LOOKUPVALUE` calculated columns keyed on `FactSurveyKey` ↔ `Request ID`, rather than a model relationship. | Slicers on Append1 columns will not cross-filter Surveys automatically. Performance may degrade on large datasets compared to a native relationship. | [Section 7 — Relationships](#7-semantic-model--tables--relationships) |
| 2 | **Vendor calculated column has complex normalization with hardcoded overrides.** Includes manager-based overrides (`v-lunalouie` → Avanade), name substitutions (Convergys → Concentrix, Tek Experts → Teknowledge Global Ltd), and a fallback that scans other survey rows from the same agent when the supplier is unknown. | Any vendor name change or manager reassignment requires updating DAX. The EARLIER-based self-lookup may be slow on large tables. | [Section 9 — Vendor column](#group-2-vendor--agent-identity-6-columns) |
| 3 | **Report-level filter excludes Rating = 1 surveys.** The filter is `Rating > 1`, meaning the worst customer ratings are excluded from all pages. | Rating-1 surveys never appear in any MIRC analysis. This may be intentional (separate process for rating-1) but could cause confusion if users expect to see all bottom-box surveys. | [Section 5 — Report-Level Filters](#5-report-level-filters) |
| 4 | **Report-level filter excludes Microsoft (internal) agents.** `Vendor NOT IN ('Microsoft')` is always active. | Internal agent surveys are invisible in this report. Use a different report if you need internal MIRC data. | [Section 5 — Report-Level Filters](#5-report-level-filters) |
| 5 | **Two separate `DeliveryRegion1` CASE statements exist in the SQL** — a simpler one in the `orgs` CTE (based only on CompanySiteName) and a more detailed one in the `Surveys` CTE (also considers `NativeTeamLineManager` aliases and `NativeEmployeeCurrentLineOfBusiness`). | The two can produce different region values for the same agent. The Surveys CTE version is the one used in the final output. | [Appendix A — CTE 1 vs CTE 4](#appendix-a-sql-deep-dive--surveys-query) |
| 6 | **SQL parameters injected via string concatenation** (`& Text.From(days) &`) rather than parameterized queries. | Standard Power Query pattern, but the SQL is assembled as a string at refresh time. | [Section 10 — SQL Deep Dive](#10-dataflow--sql-deep-dive) |

---

## 14. Troubleshooting Scenarios

### "% MIRC is lower than expected"
1. Check if `Append1` has recent review records — the MIRC reviews may not have been submitted yet
2. Verify the `FactSurveyKey` ↔ `Request ID` join key is consistent between Surveys and Append1
3. Check the date filter — `Analysis Date` and `SurveyDate` both filter to last 3 months

### "A vendor is missing from the Audit page"
1. The report-level filter excludes `Vendor = 'Microsoft'` — internal agents won't appear
2. Check whether the vendor's `SupplierName` maps correctly in the `Vendor` calculated column
3. Investigate whether the `UnknownSupplierName` fallback resolved correctly

### "Technology chart shows fewer records than expected"
1. Page "By Technologies" has an additional filter: `Reasons[Technology] NOT NULL`
2. Surveys without a MIRC review (HasMirc=0) will have NULL technology — these are excluded
3. Also, `ServiceOfferingLevel1 = 'Broad Commercial'` is a page-level filter

### "Some surveys are missing from all pages"
1. Report-level filter: `Rating > 1` excludes rating=1 surveys
2. Report-level filter: `Vendor NOT IN ('Microsoft')` excludes internal agents
3. SQL WHERE clause filters to `DataSourceKey IN (203, 9, 4)` and `ServiceRequestType IN ('Incident', 'Non-Incident', 'AzurePortalIntune', 'Intune Photocopy')`
4. Check `IsM365SR=1` or `PlanningCategoryBusiness IN (...)` scope conditions

### "Vendor name shows as the wrong company"
1. The `Vendor` calculated column has complex normalization logic with hardcoded overrides
2. Check `CurrentManagerEmail` — managers `v-lunalouie` and `v-bcabaero` force "Avanade"
3. "Convergys" is auto-renamed to "Concentrix"; "Tek Experts" to "Teknowledge Global Ltd"
4. For Unknown suppliers, the column falls back to other surveys from the same `Survey NativeAgent`

### "CSAT_BOX shows BLANK"
1. `CSAT_BOX` only classifies ratings 1-5. Any other value or NULL produces BLANK
2. The report-level filter `Rating > 1` means rating=1 surveys are excluded — but if bypassed, rating=1 maps to "Bottom"

---

## 15. Metrics Quick Reference

| Metric | Formula | What It Answers |
|--------|---------|-----------------|
| **% MIRC** | `SUM(HasMirc) / DISTINCTCOUNT(FactSurveyKey)` | What fraction of surveys have been reviewed? |
| **No Surveys** | `DISTINCTCOUNT(FactSurveyKey)` | How many surveys are in scope? |
| **No Mirc** | `SUM(HasMirc)` | How many surveys have a MIRC review? |
| **Top Reasons (count)** | `COUNTNONNULL(Reasons[Request ID])` per Category | Which root-cause categories are most common? |
| **Top Reasons (%)** | Count per category / total count (SCOPEDEVAL) | What's each category's share of total reasons? |
| **CSAT Distribution** | Count by `CSAT_BOX` (Top/Middle/Bottom) | How are ratings distributed? |

---

## 16. File Listing

```
1. MIRC/
├── dataflow-mcode/
│   └── Surveys.m                    -- Power Query M code for Surveys table
├── model/
│   ├── report-info.tsv              -- Report metadata (IDs, URLs, counts)
│   ├── tables.tsv                   -- Table registry
│   ├── measures.tsv                 -- DAX measures with expressions
│   ├── calculated-columns.tsv       -- DAX calculated columns with expressions
│   ├── relationships.tsv            -- Model relationships
│   └── source-registry.md           -- Source lineage (table → dataflow → database)
└── README.md                        -- This documentation
```

---

## Appendix A: SQL Deep Dive — Surveys Query

The Surveys table is populated by a single, large SQL query executed against `udpsqlprod.database.windows.net` / `UDPCommercial`. This section documents the query in detail.

### Parameters

| Parameter | Type | Injected Via | Purpose |
|-----------|------|-------------|---------|
| `@days` | INT | `& Text.From(days) &` in M code | Lookback window in days (negative value — e.g., -100 for 100 days back) |
| `@EndDate` | DATETIME | `& Text.From(enddate) &` in M code | End date of the query range |

### CTE 1: `orgs` — Organization Mapping

<details>
<summary>Show CTE details</summary>

**Purpose:** Maps each `EmployeeCompanyKey` to organization metadata (delivery area, region, supplier name) and computes a hardcoded `DeliveryRegion1` based on `CompanySiteName`.

**Source tables:**
| Table | Alias | Join Type | Join Key | What It Adds |
|-------|-------|-----------|----------|-------------|
| `vwDimSupportServiceRequestDetail` | sr | — | — | Service request dimension |
| `vwFActSupportServiceRequest` | B | LEFT | `ServiceRequestNumber` | Fact keys for further joins |
| `vwDimPlanningCategory` | pcy | LEFT | `PlanningCategoryKey` | Planning category |
| `vwDimServiceOfferingMaster` | som | LEFT | `ServiceOfferingMasterKey` | Service offering |
| `vwDimEmployeeSecure` | em | LEFT | `CurrentOwnerEmployeeKey` | Employee details |
| `vwDimEmployeeCompany` | ec | LEFT | `CompanyKey` | CompanySiteName, CompanyName |
| `vwDimQueue` | q | LEFT | `QueueKey` | Queue info |
| `vwDimGeography` | dg | LEFT | `EmployeeGeographyKey` | Area name, GeographyLevel2 |

**DeliveryRegion1 mapping (hardcoded CASE):**
| Region | Example CompanySiteNames |
|--------|-------------------------|
| EMEA | Concentrix-Cairo, Concentrix-La Coruna, Concentrix-Sofia, Tek Experts-Lagos, Teleperformance-Athens |
| INDIA | Concentrix-Gurgaon, Concentrix-Pune, Mindtree-Hyderabad, Microsoft-Bangalore, Sherweb%, Infosys%, Allyis% |
| APAC | Concentrix-Quezon City, Wicresoft-Shanghai, Concentrix-Sapporo, NTT-Tokyo, Transcosmos-Seoul |
| LATAM | Concentrix-Managua, Teleperformance-Lisbon |
| Unknown | Everything else |

**WHERE clause conditions:**
- `DataSourceKey IN (203, 9)` — DFM and Rave sources
- `IsM365SR=1` OR specific `PlanningCategoryBusiness` values OR Partner Center queues
- `ServiceRequestType IN ('Incident', 'Non-Incident')`
- Closed after `@days` lookback from `@EndDate` OR still open

</details>

### CTE 2: `InternalAgent` — Employee Deduplication

<details>
<summary>Show CTE details</summary>

**Purpose:** Deduplicates `vwDimEmployeeSecure` to get one row per employee email (most recent effective record).

```sql
ROW_NUMBER() OVER (PARTITION BY E.EmployeeEmail ORDER BY E.EffectiveDateTime DESC) AS Ern
...WHERE ERN=1
```

Filters: `EmployeeEmail IS NOT NULL` AND `IsCurrent='Yes'`

</details>

### CTE 3: `ManagerInternalPeople` — Manager Resolution

<details>
<summary>Show CTE details</summary>

**Purpose:** Resolves each employee's manager email and skip-level manager ID.

Joins `InternalAgent` → `vwDimEmployeeSecure` on `ManagerID` = `EmployeeID`, then picks the most recent manager record per email (`ROW_NUMBER()` partitioned by `D1.EmployeeEmail`).

Returns: `EmployeeKey`, `EmployeeEmail`, `ManagerID`, `ManagerEmail`, `SkipManagerID`

</details>

### CTE 4: `Surveys` — Main Query

<details>
<summary>Show CTE details</summary>

**Purpose:** The primary query — produces the full survey fact record by joining the survey fact table with 20+ dimension and bridge tables.

**FROM & JOIN tree:**

| Table | Alias | Join Type | Join Key | What It Adds |
|-------|-------|-----------|----------|-------------|
| `vwFactSurvey` | s | — | — | Base survey facts |
| `vwDimLanguage` | sl | LEFT | `LanguageKey` | Survey language |
| `vwDimSupportArea` | sa | LEFT | `SupportAreaKey` | Support area name |
| `vwDimSupportAreaPath` | sap | LEFT | `SAPKey` | SAP path, product family, product name |
| `vwDimQueue` | q | LEFT | `QueueKey` | Queue name |
| `vwFActSupportServiceRequest` | sr | LEFT | `ServiceRequestNumber` | SR fact keys |
| `vwDimSupportServiceRequestDetail` | sd | LEFT | `ServiceRequestNumber` | SR detail (closed date, type, reopen, critsit, severity) |
| `vwDimEmployeeSecure` | em | LEFT | See note* | Employee details for survey owner |
| `vwDimEmployeeMapping` | emp | LEFT | `EmployeeID` | SubOrg, ManagerEmail |
| `vwDimEmployeeCompany` | ec | LEFT | `CompanyKey` | CompanySiteName |
| `orgs` | og | LEFT | `EmployeeCompanyKey` | Organization metadata |
| `vwDimPlanningCategory` | pcy | LEFT | `PlanningCategoryKey` | Planning category |
| `vwDimPESProduct` | pm | LEFT | `PESProductKey` | Product hierarchy (CommercialProductLevel3Name, CloudProductsFilter) |
| `vwDimServiceOfferingMaster` | so1 | LEFT | `ServiceOfferingMasterKey` (survey) | Service offering (Level1/Level3, ServiceName) |
| `vwDimGeography` | g | LEFT | `CustomerGeographyKey` | Customer area, region |
| `vwDimEmployeeStaffingResourceType` | esf | LEFT | `StaffingResourceTypeKey` | Staffing type (Regular/Vendor/Other) |
| `vwDimFunctionHierarchy` | fh | LEFT | `FunctionHierarchyKey` | IsCCO flag for staffing classification |
| `vwDimTenant` | t | LEFT | `TenantKey` | Tenant name, country, paid seat count |
| `vwBridgeSRTpid` | TPID | LEFT | `SRNumber` | TPID bridge |
| `vwDimCalc` | c | LEFT | `ChildMSSalesID = PrimaryTpid` | Partner tenant name |
| `vwDimEmployeeSecure` | em1 | LEFT | `CurrentOwnerEmployeeKey` | Ticket owner details |
| `vwDimEmployeeMapping` | emp1 | LEFT | em1.EmployeeID | Ticket owner manager |
| `vwDimEmployeeCompany` | ec1 | LEFT | em1.EmployeeCompanyKey | Ticket owner supplier |
| `orgs` | og1 | LEFT | em1.EmployeeCompanyKey | Ticket owner org |
| `ManagerInternalPeople` | mip | LEFT | `ManagerID` | Manager email fallback |
| `vwBridgeNativeAgentEmployeeSecure` | b | LEFT | `EmployeeKey + DataSourceKey + IsEUSchrems` | Native agent fields for survey owner |
| `vwBridgeNativeAgentEmployeeSecure` | b1 | LEFT | em1.EmployeeKey + ... | Native agent fields for ticket owner |
| `vwDimServiceOfferingMaster` | som | LEFT | sr.ServiceOfferingMasterKey | Current SR service offering |

*Note: `em.EmployeeKey = CASE WHEN s.OwnerEmployeeKey=-1 THEN sr.CurrentOwnerEmployeeKey ELSE s.OwnerEmployeeKey END` — falls back to SR current owner when survey owner is -1 (unassigned).

**Key computed columns in SELECT:**

- **`DeliveryRegion1`** — Second, more granular CASE statement considering `CompanySiteName`, `NativeTeamLineManager` aliases, and `NativeEmployeeCurrentLineOfBusiness` to route to EMEA/INDIA/APAC/LATAM/NOAM
- **`StaffingResourceType`** — Regular→FTE, Vendor/Other (non-CCO)→Contractor, CCO→Outsourcer, EmployeeKey=1→Unknown
- **`IsTestCase`** — 1 if tenant name matches test patterns (contoso%, mstest_%, test_test_%, test, msft) or TenantId is null
- **`InvalidTicket`** — 0 if `IsCubeFlag=1`; else 1 unless test tenant (then 0)
- **`IsPartnerCenter`** — "Yes" if `CommercialProductLevel3Name='Partner Center'` or `PesProductName LIKE 'PC-%'`

**WHERE clause:**
- `DataSourceKey IN (203, 9, 4)` — DFM, Rave, and a third source
- Closed after lookback window OR `CustomerFeedbackDateTime` after lookback OR survey `ClosedDateTime` after lookback
- `OwnerEmployeeKey IS NOT NULL`
- `ServiceRequestType IN ('Incident', 'Non-Incident', 'AzurePortalIntune', 'Intune Photocopy')`
- `IsM365SR=1` OR specific `PlanningCategoryBusiness` values OR Partner Center queues

</details>

### Final SELECT

```sql
SELECT s.*
FROM Surveys AS s
```

Simply returns all columns from the `Surveys` CTE.

---

## Appendix B: Calculated Column Dependency Chain

```
                          ┌─────────────────────┐
                          │     Source Columns    │
                          └──┬──────────┬────────┘
                             │          │
              ┌──────────────┤          ├──────────────────┐
              ▼              ▼          ▼                  ▼
        SupplierName    FactSurveyKey  Rating         SurveyDate
              │              │          │                  │
   ┌──────┬──┼──────┐   ┌───┼──────┐   │                  │
   ▼      ▼  ▼      ▼   ▼   ▼      ▼   ▼                  ▼
Internal  Unknown  VendorSite │  HasMirc MIRC_*  CSAT_BOX  Survey week
OrExternal Supplier    │      │  (×9 lookups)
   │      Name         │      │
   ▼      │            │      │
Survey    └──────▶ Vendor ◄───┘
NativeAgent        │
   │               │
   └──────▶ Agent Email
```

**Evaluation order matters for:**
1. `Internal Or External` → feeds `Survey NativeAgent`
2. `UnknownSupplierName` → feeds `Vendor`
3. `Survey NativeAgent` + `UnknownSupplierName` → feeds `Vendor`
4. `Vendor` → feeds `Agent Email`
