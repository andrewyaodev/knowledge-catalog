# 1. Training — Complete Data & Report Documentation

> **Audience:** New Modern Work (MW) LOB team members  
> **Purpose:** Everything you need to understand the Training report, its data pipeline, business logic, and how to use it day-to-day.

---

## Table of Contents

1. [Business Context — What Is This Report?](#1-business-context--what-is-this-report)
2. [Key Business Concepts & Terminology](#2-key-business-concepts--terminology)
3. [Report & Infrastructure IDs](#3-report--infrastructure-ids)
4. [End-to-End Data Pipeline](#4-end-to-end-data-pipeline)
5. [Report Pages & How to Use Them](#5-report-pages--how-to-use-them)
6. [Semantic Model Schema](#6-semantic-model-schema)
7. [Report Metrics, DAX Measures & Calculated Columns](#7-report-metrics-dax-measures--calculated-columns)
8. [Dataflow: Query Structure (1 Query)](#8-dataflow-query-structure-1-query)
9. [Complete SQL Logic — Source Queries](#9-complete-sql-logic--source-queries)
10. [Power Query Transformations — M Code Logic](#10-power-query-transformations--m-code-logic)
11. [Data Flow Diagram](#11-data-flow-diagram)
12. [Refresh Strategy & Data Freshness](#12-refresh-strategy--data-freshness)
13. [Common Scenarios & How to Investigate](#13-common-scenarios--how-to-investigate)
14. [Key Metrics Quick Reference](#14-key-metrics-quick-reference)
15. [File Listing & Related Assets](#15-file-listing--related-assets)

---

## 1. Business Context — What Is This Report?

The **Training Report** tracks delivery partner and employee training engagement and effectiveness across Modern Work (MW) support services. This report combines course enrollment data with customer satisfaction metrics to measure the impact of training programs on support team performance.

### Key Business Questions This Report Answers
- **Who** has completed training and when?
- **What** training courses are being offered and in which technology areas?
- **Impact:** How does training correlate with customer satisfaction (SAT), Customer Effort (CVR), and customer satisfaction trends (DTC)?
- **Coverage:** Which delivery partners and supplier teams have highest training participation?

### Who Uses This Report?
| Role | Uses For |
|------|----------|
| Training Managers | Track completion rates by supplier, location, and technology area |
| Delivery Partner Leadership | Monitor team training participation and effectiveness |
| Support Management | Correlate training investments with team performance metrics |
| Program Managers | Analyze training impact on customer satisfaction scores |

---

## 2. Key Business Concepts & Terminology

| Term | Definition |
|------|-----------|
| **SAT (Satisfaction)** | Customer satisfaction rating on support interaction (scale 1-5 typically) |
| **CVR** | Customer Effort Rating - how easy it is to resolve their issue |
| **DTC** | Days to close or time to resolution |
| **Survey** | Indicator flag (0/1) whether survey was completed post-interaction |
| **Modern Work (MW)** | Product area focused on Microsoft 365 Modern Workplace solutions |
| **Delivery Partner** | External vendor/supplier providing support services |
| **Supplier** | Company providing support agent resources (e.g., Concentrix, Allyis, etc.) |
| **Training Type** | Category of training (e.g., ModernWork based on TrainingType filter) |
| **Live Session** | Instructor-led training course delivery |
| **Agent Alias** | Username/identifier for support agent (extracted from email) |
| **Profile/Scenarios** | Predetermined training modules covering specific technologies |
| **EMEA** | Europe, Middle East, and Africa region |
| **SCIM** | System for Cross-domain Identity Management (identity-focused support) |
| **NRT** | Near Real-Time (live data source vs. batch-processed production data) |

---

## 3. Report & Infrastructure IDs

| Item | ID/Value |
|------|----------|
| **Report URL** | [1. Training Report](https://app.powerbi.com/groups/403BE4E3-3C5F-46D2-AE47-C11A6664CF05/reports/1e550a2e-9740-4c36-bf50-92ba13e47ecc) |
| **Workspace ID** | 403BE4E3-3C5F-46D2-AE47-C11A6664CF05 |
| **Workspace Name** | MSS DnA COE Production |
| **Semantic Model ID** | 21057150-f516-4ae3-a400-4409ce7276cc |
| **Semantic Model Name** | 1. Training |
| **Source Database** | UDPCommercial |
| **Database Server** | udpsqlprod.database.windows.net |
| **Dataflow: DfM People** | [UDPCommercial Dataflow](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/dataflows-gen2/a632da64-e764-4b30-a351-dc9caffdafff) |
| **Data Refresh Frequency** | Daily (based on Course Date filter patterns) |
| **Lookback Period** | 183 days (configured in @days parameter) |

---

## 4. End-to-End Data Pipeline

```
┌─────────────────────────────────────────────────────────────────┐
│ SOURCE DATABASES (UDPCommercial)                                │
│ - vwBridgeNativeAgentEmployeeSecure (employees)                 │
│ - vwFactSurvey (survey facts)                                   │
│ - vwDimEmployeeSecure (employee dimensions)                     │
│ - vwDimEmployeeCompany (company info)                           │
│ - vwDimSupportServiceRequestDetail (service request details)    │
│ - vwDimPlanningCategory (business categorization)               │
│ - vwDimSupportArea (support area/team)                          │
│ - vwdimqueue (queue/team mapping)                               │
└──────────────────────────────┬──────────────────────────────────┘
                               │
                               ▼
┌─────────────────────────────────────────────────────────────────┐
│ DATAFLOW: DfM People - UDPCommercial                           │
│ • Query: DfM People (Source)                                    │
│ • 183-day lookback from current date                            │
│ • Filters: IS_M365SR, Modern Work queue scope                   │
│ • Output: Enriched employee survey data                         │
│ • Record Count: ~50K-100K rows/week                             │
└──────────────────────────────┬──────────────────────────────────┘
                               │
                               ▼
┌──────────────────────────────────────────────────────────────────┐
│ SEMANTIC MODEL: 1. Training                                     │
│                                                                  │
│ Main Tables:                                                     │
│ • Courses (training enrollment, ~10K-15K records)              │
│ • Average Surveys (enriched survey data, ~50K records)         │
│ • DFM Surveys (raw survey detail)                              │
│ • CoursesSCIM (alternative course source)                      │
│ • MidToCorp (user alias mapping)                               │
│ • People (employee dimension)                                   │
│                                                                  │
│ Calculated Columns:  27+ (see Section 7)                        │
│ Explicit Measures: 4                                            │
│ Implicit Measures: 8+ (in visuals)                              │
└──────────────────────────────┬──────────────────────────────────┘
                               │
                               ▼
┌──────────────────────────────────────────────────────────────────┐
│ REPORT: 1. Training (9 pages, 20+ visuals)                      │
│                                                                  │
│ Pages:                                                           │
│ 1. KPIs - Training effectiveness metrics                        │
│ 2. Live Sessions - Course catalog & attendance                  │
│ 3. Drona Training - Team-level participation                    │
│ 4. Total Training by Supplier - Cross-vendor view              │
│ 5. User Mappings - Identity resolution                          │
│ 6. Page 1-4 - Detailed analytical views                        │
│                                                                  │
│ Key Visuals: Tables, Pivot Tables, Bar Charts, Pie Charts      │
└──────────────────────────────────────────────────────────────────┘
```

---

## 5. Report Pages & How To Use Them

| Page | Purpose | Default Filters | Key Visuals |
|------|---------|-----------------|------------|
| **KPIs** | Training program effectiveness dashboard | TrainingType = 'ModernWork', CourseDate in last 6 months | Course counts, attendance tables, SAT/CVR/DTC before/after metrics, supplier pivot |
| **Live Sessions** | Course catalog and enrollment | TrainingType = 'ModernWork' | Course count, course matrix by learning area/level, % courses per level pie chart, courses per technology bar chart |
| **Drona Training** | Team-level training participation | None | Completed trainings by supplier & team, course completion by technology |
| **Total Training** | Supplier and technology cross-tabulation | None | Attendance table (courses × supplier × team), courses per technology pivot |
| **User Mappings** | Identity mapping and enrichment reference | None | MidToCorp table, People dimension table, Average Surveys table |
| **Page 1-4** | Detailed analysis by course and agent | Various | Course-level SAT/CVR before/after, agent survey trends |

### How to Read Key Visuals

**SAT/CVR/DTC Before/After Metrics (KPIs page):**
- Shows training impact on customer satisfaction
- "Before" = surveys received before training date
- "After" = surveys received after training date
- Higher "After" values indicate training improved support quality

**Attendance Per Supplier and Team (Total Training page):**
- Rows: Course titles
- Columns: Supplier × Team manager
- Cells: Count of attendees (non-null)
- Use to identify training distribution gaps

---

## 6. Semantic Model Schema

### Main Tables and Column Groups

#### **Courses Table** (Training Enrollments)
The primary fact table for course attendance and effectiveness tracking.

**Identifiers:**
- `Course Date` — When the training was delivered (hourly/daily granularity)
- `Course name(topic)` — Title of the training course
- `Agent email` — Email of training participant
- `Agent Alias` — Username (extracted from email by calculated column)
- `UniqueAlias` — Normalized identity across CorpID and MIDID systems
- `Vendor new` — Normalized supplier name

**Dates & Time:**
- `CourseDate` — Calculated date version of Course Date for filtering
- `Days after training` — DATEDIFF from course date to today
- `Course Date` — Datetime of course delivery with date hierarchy

**Training Properties:**
- `Course name(topic)` — Course title/topic
- `Learning area` — Technology or subject area (e.g., "Agent Copilot")
- `Level` — Training level (Foundation, Intermediate, Advanced)
- `Program` — Training program name
- `Session type` — Live, recorded, async, etc.
- `Duration (min)` — Duration in minutes or time format
- `TrainingType` — Filter type (ModernWork)

**Business Metrics (Pre/Post Training):**
- `Survey (before)` — Count of surveys completed before training
- `Survey (after)` — Count of surveys completed after training
- `SAT (before)` — Average satisfaction rating before training
- `SAT (after)` — Average satisfaction rating after training
- `CVR (before)` — Average customer effort rating before training
- `CVR (after)` — Average customer effort rating after training
- `DTC (before)` — Average days to close before training
- `DTC (after)` — Average days to close after training

**Organizational Context:**
- `Agent Alias` — Person's system username
- `AgentCorp` — Corporate/primary system ID
- `AgentMid` — Secondary/mid-market system ID
- `UniqueAliasType` — Type of alias (MID, Corp, Unknown)
- `Supplier` — Delivery partner name
- `NativeAgentLineOfBusiness` — Agent's primary LOB
- `Planning Category Business` — Business categorization from DFM
- `TeamName` — Calculated via LOOKUPVALUE from People table

**Operational:**
- `Tickets` — Count of support tickets handled by agent
- `SAPs` — Service area path concatenation
- `Report Refresh` — Last refresh timestamp
- `Column9` — (Unknown/unused)

#### **Average Surveys Table** (Survey Aggregates)
Enriched survey data with employee and organizational context.

**Key Relationships:**
- Link to Courses via `UniqueAlias`, `AgentEmail`
- Fact table for survey-based metrics

**Identifiers:**
- `NativeEmployeeAlias` — Agent username
- `UniqueAlias` — Normalized identity key
- `CurrentEmployeeEmail` — Current email address
- `AgentCorp`, `AgentMid` — Identity variants

**Survey Outcomes:**
- `Rating` — Satisfaction rating (1-5)
- `CVR` — Customer Effort Rating
- `DTC` — Days to close
- `IsSurvey` — Flag (1 if survey completed, 0 otherwise)
- `% CVR` — Calculated CVR percentage

**Dates:**
- `ClosedDateTime (Survey)` — When ticket was closed (with date hierarchy)
- `SurveyDate` — When survey was submitted (with date hierarchy)

**Context:**
- `SupplierName` — Company providing support
- `NativeTeamLineManager` — Manager at time of ticket
- `NativeEmployeeCurrentLineOfBusiness` — Agent's LOB
- `PlanningCategoryBusiness` — Business category
- `CloudProductsFilter` — Product filtering
- `SAPPath` — Service area path
- `AccountRankLatest` — Account tier/rank

#### **DFM Surveys Table** (Raw Survey Detail)
Detailed transaction-level survey data from services.

- **Contains:** Over 100 columns covering service requests, survey data, employee/customer/organizational dimensions
- **Key Columns:** ServiceRequestNumber, Rating, CVR, DTC, OwnerEmployeeKey, various timestamps, organizational hierarchies
- **Note:** Enriched with data security fields (IsEUSchrems, DataSourceKey) for Schrems II compliance

#### **MidToCorp Table** (Identity Mapping)
Maps user IDs between corporate and mid-market systems.

- `AgentCorpAlias` — Principal ID in corporate system
- `AgentMIDAlias` — ID in secondary/mid-market system
- `Site` — Physical or logical site location
- `Delivery Partner` — DP name
- `MID` / `Corp ID` — System-specific IDs

#### **People Table** (Employee Dimension)
Employee attributes for organizational hierarchy and management reporting.

- `Agent Alias` → Corp system ID
- `SupplierName`, `Manager`, `NativeTeamLineManager` → Organizational context
- `AgentCorp`, `AgentMid`, `UniqueAlias` → Identity variants
- `UniqueAliasType` — Type of ID (MID, Corp, Unknown)

### Relationships (Implicit)

| From Table | Column(s) | To Table | Column(s) | Type | Purpose |
|-----------|-----------|----------|-----------|------|---------|
| Courses | UniqueAlias | Average Surveys | UniqueAlias | Many-to-One | Link training to survey outcomes |
| Courses | Agent email | Average Surveys | AgentEmail | Many-to-One | Email matching for metrics |
| Courses | Agent Alias | MidToCorp | AgentCorpAlias | Many-to-One | Map between identity systems |
| Average Surveys | UniqueAlias | People | Agent Alias | Many-to-One | Get organizational hierarchy |

---

## 7. Report Metrics, DAX Measures & Calculated Columns

### Explicit DAX Measures

#### **1. Data Refresh**
```dax
max(Courses[Course Date ])
```
- **Purpose:** Shows the latest course date in the dataset (proxy for freshness)
- **Use:** Displayed in a table to show when report data was last updated
- **Type:** DateTime
- **Related Visual:** KPIs page, "Min Course Date" and "Max Survey Closing DateTime"

#### **2. Avg Rating**
```dax
AVERAGE('Average Surveys'[Rating])
```
- **Purpose:** Compute average satisfaction rating across all surveys
- **Use:** Baseline satisfaction metric when no context is applied
- **Type:** Double (decimal)
- **Context Sensitivity:** Filtered by page-level filters and selections

#### **3. Bellicon** (Utility)
```dax
UNICHAR(128276)
```
- **Purpose:** Unicode bell character for visual indicators
- **Use:** Decorative element in visuals
- **Type:** Text
- **No business Impact**

#### **4. Measure (SAPs Table)**
```dax
CONCATENATEX(ALLSELECTED(SAPs[SAPPath]),[SAPPath])
```
- **Purpose:** Concatenate SAP paths for selected context
- **Use:** Build comma-separated business area list
- **Type:** Text

### Calculated Columns —  Key Business Logic

#### **Identity & User Resolution**

**Agent Alias** (Courses table)
```dax
if(
  search("@", [Agent email], 1, -1) = -1,
  [Agent email],
  left([Agent email], search("@", [Agent email], 1, -1) - 1)
)
```
- **Purpose:** Extract username portion from full email
- **Example:** "john.smith@microsoft.com" → "john.smith"
- **Use:** Key for joining with MidToCorp and People tables
- **Fallback:** If no "@" found, uses full email as alias

---

**Vendor new** (Courses table) — **Complex Normalization Logic**
```dax
TRIM(
  SUBSTITUTE(
    IF([Supplier]="Rhipe-Manila", "Rhipe",
    IF(OR([Supplier]="Ntt Communications-Sapporo", 
           [Supplier]="Ntt Communications-Sendai",
           [Supplier]="Ntt Communications-Tokyo"), "NTT",
    IF(OR([Supplier]="CSS M365 Allyis", 
           [Supplier]="Devices-Allysis-Global"), "Allyis",
    IF(OR([Supplier]="Gigmos-India", 
           [Supplier]="Gigmos - EMEA",
           [Supplier]="Gigmos - India",
           [Supplier]="Gigmo Solutions",
           [Supplier]="Gigmo Solutions-Home Office",
           [Supplier]="Gigmos (EMEA)"), "Gigmos",
    IF(CONTAINSSTRING([Supplier], "Upwork"), "Upwork",
    IF(SEARCH("-", [Supplier], 1, -1)=-1, [Supplier],
       TRIM(LEFT([Supplier], SEARCH("-", [Supplier], 1, -1)-1))
    ))))))
  , "Convergys", "Concentrix"
  )
)
```
- **Purpose:** Normalize vendor names across different naming conventions
- **Business Logic:** 
  - Maps location-specific names to single brand (e.g., NTT locations → "NTT")
  - Extracts prefix before first hyphen (fallback pattern)
  - Handles Upwork as special case
  - Finally: converts "Convergys" → "Concentrix" (company acquisition)
- **Use:** Primary vendor grouping for reporting and filtering
- **⚠️ Note:** 27 known mappings; additions may require formula update

---

**AgentCorp** (Courses table)
```dax
if(
  ISBLANK(LOOKUPVALUE(MidToCorp[AgentCorpAlias], 
                       MidToCorp[AgentMIDAlias], [Agent Alias])),
  "Unknown",
  LOOKUPVALUE(MidToCorp[AgentCorpAlias],
              MidToCorp[AgentMIDAlias], [Agent Alias])
)
```
- **Purpose:** Map agent alias from MID system to Corp system ID
- **Use:** Consistent identity across corporate platform
- **Fallback:** "Unknown" if not found in MidToCorp
- **Dependency:** Requires MidToCorp[RequestIDRankLatest]=1 (latest record)

---

**AgentMid** (Courses table)
```dax
if(
  ISBLANK(LOOKUPVALUE(MidToCorp[AgentMIDAlias],
                       MidToCorp[AgentCorpAlias], [Agent Alias],
                       MidToCorp[RequestIDRankLatest], 1)),
  "Unknown",
  LOOKUPVALUE(MidToCorp[AgentMIDAlias],
              MidToCorp[AgentCorpAlias], [Agent Alias],
              MidToCorp[RequestIDRankLatias], 1)
)
```
- **Purpose:** Reverse lookup: Corp Alias → MID system Alias
- **Use:** Cross-system identity resolution
- **Fallback:** "Unknown" if lookup fails

---

**UniqueAlias** (Courses & Average Surveys tables)
```dax
if(
  [AgentMid] = "Unknown",
  if([AgentCorp] = "Unknown", [Agent Alias], [AgentCorp]),
  [AgentMid]
)
```
- **Purpose:** Single unified identity key prioritizing MID > Corp > Original
- **Use:** PRIMARY KEY for joining Courses → Average Surveys → People
- **Selection Logic:** 
  1. Prefer MID system if available
  2. Fallback to Corp system
  3. Final fallback to original Agent Alias
- **⚠️ Critical:** This is THE join key used in all multi-table metrics

---

**UniqueAliasType** (Courses & Average Surveys tables)
```dax
if(
  [AgentMid] = "Unknown",
  if([AgentCorp] = "Unknown", "Unknown", "Corp"),
  "MID"
)
```
- **Purpose:** Tag which system UniqueAlias came from
- **Values:** "MID" | "Corp" | "Unknown"
- **Use:** Data quality flagging, troubleshooting mismatches

---

#### **Training Impact Metrics — Pre/Post Analysis**

These calculated columns show customer satisfaction metrics BEFORE and AFTER training, enabling impact measurement.

**Survey (before)** and **Survey (after)**
```dax
-- Survey (before)
CALCULATE(
  sum('Average Surveys'[IsSurvey]),
  'Average Surveys'[UniqueAlias] = EARLIER(Courses[UniqueAlias]),
  'Average Surveys'[ClosedDateTime (Survey)] < EARLIER(Courses[CourseDate])
)

-- Survey (after)
CALCULATE(
  sum('Average Surveys'[IsSurvey]),
  'Average Surveys'[UniqueAlias] = EARLIER(Courses[UniqueAlias]),
  'Average Surveys'[ClosedDateTime (Survey)] > EARLIER(Courses[CourseDate])
)
```
- **Purpose:** Count surveys submitted before vs. after the training date
- **Business Meaning:** 
  - Higher "after" count = agent handled more tickets post-training
  - Comparison basis for SAT/CVR/DTC improvements
- **Filter Logic:** Closure date is the boundary (when customer feedback was recorded)

---

**SAT (before)** and **SAT (after)**
```dax
-- SAT (before)
CALCULATE(
  AVERAGE('Average Surveys'[Rating]),
  'Average Surveys'[UniqueAlias]=EARLIER(Courses[UniqueAlias]),
  'Average Surveys'[ClosedDateTime (Survey)]<EARLIER(Courses[CourseDate])
)

-- SAT (after)
CALCULATE(
  'Average Surveys'[Avg Rating],  -- Note: uses measure, not direct AVERAGE
  'Average Surveys'[UniqueAlias]=EARLIER(Courses[UniqueAlias]),
  'Average Surveys'[ClosedDateTime (Survey)]>EARLIER(Courses[CourseDate])
)
```
- **Purpose:** Average satisfaction rating before vs. after training
- **Scale:** Typically 1-5 or 1-10 depending on source data
- **⚠️ Asymmetry:** "Before" uses AVERAGE(), "After" uses [Avg Rating] measure
  - Implementation differs; may cause slight calculation variance
  - Recommend standardizing both to use AVERAGE() for consistency

---

**CVR (before)** and **CVR (after)**
```dax
CALCULATE(
  AVERAGE('Average Surveys'[CVR]),
  'Average Surveys'[UniqueAlias] = EARLIER(Courses[UniqueAlias]),
  'Average Surveys'[ClosedDateTime (Survey)] < EARLIER(Courses[CourseDate])  -- or >
)
```
- **Purpose:** Customer Effort Rating before vs. after
- **Interpretation:** Lower CVR = easier resolution (training improves ease)
- **Use:** Measure efficiency gains from training

---

**DTC (before)** and **DTC (after)**
```dax
CALCULATE(
  AVERAGE('Average Surveys'[DTC]),
  'Average Surveys'[UniqueAlias] = EARLIER(Courses[UniqueAlias]),
  'Average Surveys'[ClosedDateTime (Survey)] < EARLIER(Courses[CourseDate])  -- or >
)
```
- **Purpose:** Average days to close before vs. after training
- **Interpretation:** Lower DTC = faster ticket resolution (positive training impact)
- **Use:** Operational efficiency metric

---

#### **Operational Context Columns**

**Planning Category Business** (Courses table)
```dax
LOOKUPVALUE(
  'Average Surveys'[PlanningCategoryBusiness],
  'Average Surveys'[UniqueAlias], Courses[UniqueAlias]
)
```
- **Purpose:** Get business category from survey fact table
- **Use:** Segment training by business area (MW, SCIM, etc.)
- **Fallback:** BLANK if not found

---

**Supplier** (Courses table)
```dax
LOOKUPVALUE(
  'Average Surveys'[SupplierName],
  'Average Surveys'[UniqueAlias], Courses[UniqueAlias],
  'Average Surveys'[AccountRankLatest], 1
)
```
- **Purpose:** Get primary supplier for agent (most recent/highest rank)
- **Filter:** AccountRankLatest=1 (latest account status)
- **Use:** Supplier/partner-level reporting
- **Fallback:** BLANK if not found

---

**NativeAgentLineOfBusiness** (Courses table)
```dax
LOOKUPVALUE(
  'Average Surveys'[NativeEmployeeCurrentLineOfBusiness],
  'Average Surveys'[UniqueAlias], Courses[UniqueAlias],
  'Average Surveys'[AccountRankLatest], 1
)
```
- **Purpose:** Agent's line of business from employee data
- **Use:** Segment training by agent's primary function
- **Filter:** Ranked by account tier

---

### Implicit Measures (Visuals-Only)

These metrics are used in report visuals but NOT defined as explicit measures:

| Visual | Implicit Measure | Definition | Use |
|--------|-----------------|-----------|-----|
| KPIs - Course Count | count('Courses'[Course name(topic)]) | Distinct course count | Attendance volume |
| KPIs - Attendance | count('Courses'[Agent email]) or countnonnull(...) | Unique attendees | Training reach |
| Drona Training | countnonnull('Total Trainings'[CourseStatus]) | Non-blank status count | Completion tracking |
| Live Sessions Matrix | count('Courses'[UniqueAlias]) | Agent count per course | Rows × Courses |
| Pie Chart | count('Courses'[Course name(topic)]) | Grouped by Level | % distribution |
| Bar Chart | count('Courses'[Course name(topic)]) | Grouped by Learning area | Technology breakdown |
| Supplier Pivot | sum('Courses'[Survey (before/after)]) | Pre/post survey sums | Training volume × Supplier |

---

### How Key Metrics Work Together

**Example: Measuring Training Impact on SAT Score**

1. **Page Filter:** "KPIs" page filters to `Courses[CourseDate] between [6 months ago] and [today]`
2. **Visual Binding:** Rows = `'Courses'[Course name(topic)]`; Values = `'Courses'[SAT (before)]`, `'Courses'[SAT (after)]`
3. **Calculation Path:**
   - For each course on row, CALCULATE SAT (before):
     - Find Courses record → UniqueAlias = "john.smith-MID"
     - CALCULATE AVERAGE(Average Surveys[Rating]) WHERE UniqueAlias="john.smith-MID" AND ClosedDateTime<CourseDate
     - Result: e.g., 3.8/5
   - For same course, CALCULATE SAT (after):
     - Same UniqueAlias filter, but ClosedDateTime > CourseDate
     - Result: e.g., 4.2/5
4. **Interpretation:** This course improved SAT from 3.8 to 4.2 (+0.4 point improvement)

**Key Insights:**
- MetricsLink via **UniqueAlias** — failure here breaks all pre/post comparisons
- **Boundary:** CourseDate is the critical split point
- **Implicit Filter:** Only agents with both before and after surveys show non-blank after values

---

## 8. Dataflow: Query Structure (1 Query)

### Source Query

| # | Query Name | Database | Server | Lookback | Key Filter |
|---|-----------|----------|--------|----------|-----------|
| 1 | **DfM People** ★ | UDPCommercial | udpsqlprod.database.windows.net | 183 days | MW agents with survey data (IsCubeFlag, M365/PCY/Queue scope) |

### Parameters

| Parameter | Value | Purpose |
|-----------|-------|---------|
| `@days` | `-183` | Lookback window in days — gets ~6 months of data |
| `@startDate` | `GETUTCDATE()` | Reference date — always current UTC time |
| `@Concierge` | (unused) | Legacy/placeholder variable |

### SQL JOIN Tree

```
Main Table: vwBridgeNativeAgentEmployeeSecure [b]
  (Employee-to-ticket bridge)

├─ INNER JOIN vwFactSurvey [FSSR]
│  └─ ON: b.EmployeeKey = FSSR.OwnerEmployeeKey 
│     AND b.DataSourceKey = 203 (MW data source)
│     AND b.IsEUSchrems = FSSR.IsEUSchrems (data residency match)

├─ LEFT JOIN vwDimEmployeeSecure [e]
│  └─ ON: e.EmployeeKey = b.EmployeeKey
│     AND 203 = b.DataSourceKey

├─ LEFT JOIN vwDimEmployeeCompany [ec]
│  └─ ON: e.EmployeeCompanyKey = ec.CompanyKey

├─ LEFT JOIN vwDimSupportServiceRequestDetail [SSRD]
│  └─ ON: SSRD.ServiceRequestNumber = FSSR.ServiceRequestNumber

├─ LEFT JOIN vwDimPlanningCategory [pcy]
│  └─ ON: FSSR.PlanningCategoryKey = pcy.PlanningCategoryKey

├─ LEFT JOIN vwDimSupportArea [sa]
│  └─ ON: sa.SupportAreaKey = FSSR.SupportAreaKey

└─ LEFT JOIN vwdimqueue [qu]
   └─ ON: qu.queuekey = FSSR.QueueKey
```

### Selected Columns (Key Output Fields)

```
SELECT DISTINCT
  b.NativeEmployeeAlias          -- Agent username/ID
  b.NativeAgentEmail AS NativeFullEmail      -- Agent email
  b.NativeTeamLineManager        -- Manager name at ticket time
  ec.CompanySiteName AS SupplierName         -- Vendor/supplier
  ec.CompanyName AS Organisation             -- Organization
  ec.CompanyLocation AS SiteName             -- Physical site
  b.NativeEmployeeCurrentLineOfBusiness      -- Agent's LOB
  e.iscurrent                    -- Is current employee (1/0)
  b.IsEUSchrems                  -- GDPR data residency flag
```

### WHERE Clause Breakdown

| Condition | Purpose | Values |
|-----------|---------|--------|
| `FSSR.IsCubeFlag = 1` | Remove tickets transferred from legacy Rave system | Cube data only |
| `SSRD.IsPurged <> 'Yes'` | Remove deleted/archived tickets | Active tickets only |
| `SSRD.ServiceRequestType IN (...)` | Filter to MW-relevant ticket types | 'Incident', 'Non-Incident', 'AzurePortalIntune', 'Intune Photocopy', or NULL |
| `sa.SupportAreaName NOT IN ('MagicCarpetPilot', ...)` | Exclude specialized pilot/trial teams | Remove: Amplify, Genie, SMB, CxEdu projects |
| **Modern Work Scope** | Identify MW tickets by multiple paths | **OR** chain: `IsM365SR=1` **OR** `PlanningCategoryBusiness IN ('Core - CSS Modern Work', 'Core - CSS SCIM', 'Unknown')` **OR** `QueueName IN ('MSaaS PC Partner EMEA', etc.)` |
| **Date Range** | Data from last 183 days | `CreatedTime >= DATEADD(DAY, -183, GETUTCDATE())` OR `ClosedDateTime >= DATEADD(DAY, -183, GETUTCDATE())` OR `ClosedDateTime IS NULL` (open tickets) |

### Business Logic Notes

- **Modern Work Identification:** Uses 3-part OR logic:
  1. Explicit `IsM365SR` flag
  2. Planning category business name match
  3. Queue name matching (partner solutions)
- **Date Logic:** Includes created, closed, and open tickets within window
- **Data Relevance:** Only DataSourceKey=203 (MW data source)
- **Compliance:** IsEUSchrems ensures GDPR-compliant data matching

### Complete Table Reference

| View/Table | Alias | Type | Description |
|-----------|-------|------|-------------|
| `vwBridgeNativeAgentEmployeeSecure` | `b` | Bridge | Employee-to-ticket bridge with native agent info and EU Schrems flag |
| `vwFactSurvey` | `FSSR` | Fact | Survey fact table — one row per survey response |
| `vwDimEmployeeSecure` | `e` | Dim | Employee dimension — GDPR-compliant, includes `IsCurrent` flag |
| `vwDimEmployeeCompany` | `ec` | Dim | Employee-to-company mapping — vendor, site, organisation |
| `vwDimSupportServiceRequestDetail` | `SSRD` | Detail | Service request detail — M365 flag, purge status, completion dates |
| `vwDimPlanningCategory` | `pcy` | Dim | Planning category hierarchy — business unit classification |
| `vwDimSupportArea` | `sa` | Dim | Support area — technology routing and team mapping |
| `vwdimqueue` | `qu` | Dim | Queue dimension — queue/team assignments |

---

## 9. Complete SQL Logic — Source Queries

```sql
-- Dataflow: DfM People
-- Query: DfM People
-- Description: Modern Work agent survey data with 183-day lookback

declare @days as int
Declare @Concierge as varchar
declare @startdate as datetime 
declare @CurrentDate as datetime

-- update here
set @days = -183
set @startDate = Getutcdate()

SELECT distinct
    B.NativeEmployeeAlias
    , b.NativeAgentEmail AS NativeFullEmail
    , b.[NativeTeamLineManager]        -- Manager at the time the ticket was taken
    , ec.CompanySiteName AS SupplierName
    , ec.CompanyName AS Organisation
    , ec.CompanyLocation AS SiteName
    , [NativeEmployeeCurrentLineOfBusiness]
    , e.iscurrent
    , b.[IsEUSchrems]
FROM 
    vwBridgeNativeAgentEmployeeSecure AS b  
    INNER JOIN vwFactSurvey AS FSSR WITH (NOLOCK) 
      ON b.EmployeeKey=FSSR.OwnerEmployeeKey  
      AND b.DataSourceKey=203 
      AND b.[IsEUSchrems]=fssr.[IsEUSchrems]
    LEFT JOIN vwDimEmployeeSecure AS e WITH (NOLOCK) 
      ON e.EmployeeKey=b.EmployeeKey  
      AND 203=b.DataSourceKey
    LEFT JOIN vwDimEmployeeCompany AS ec WITH (NOLOCK) 
      ON e.EmployeeCompanyKey=ec.CompanyKey
    LEFT JOIN [vwDimSupportServiceRequestDetail] SSRD 
      ON SSRD.ServiceRequestNumber=FSSR.ServiceRequestNumber
    LEFT JOIN vwDimPlanningCategory AS pcy WITH (NOLOCK) 
      ON FSSR.PlanningCategoryKey=pcy.PlanningCategoryKey
    LEFT JOIN vwDimSupportArea AS sa WITH (NOLOCK) 
      ON sa.SupportAreaKey=FSSR.SupportAreaKey
    LEFT JOIN vwdimqueue AS qu WITH (NOLOCK) 
      ON qu.queuekey=FSSR.QueueKey

WHERE 
    FSSR.IsCubeFlag=1 -- remove tickets transferred from Rave
    AND SSRD.IsPurged<>'Yes' 
    AND (SSRD.ServiceRequestType IN 
         ('Incident','Non-Incident','AzurePortalIntune','Intune Photocopy') 
         OR SSRD.ServiceRequestType IS NULL)
    AND (sa.SupportAreaName NOT IN 
         ('MagicCarpetPilot','ConciergeTrialsNurturing','SMBGenie',
          'CxEduEnterprise','ProactiveOutreachSurplus') 
         OR sa.SupportAreaName IS NULL)  -- remove tickets handled by Amplify teams
    AND (SSRD.IsM365SR=1 -- get MW tickets by PCY, queue or marked as MW
         OR pcy.PlanningCategoryBusiness IN 
            ('Core - CSS Modern Work SBU','Core - CSS SCIM SBU','Unknown')
         OR qu.QueueName in 
            ('MSaaS PC Partner EMEA (NNE)','MSaas Global PC Partner EN',
             'MSaas Global PC Partner EN-DP','PCTS Partner EN - Allyis'))
    AND (CAST(SSRD.CreatedTime AS Date) >= DATEADD(DAY, @days, @startDate)         
         OR CAST(SSRD.ClosedDateTime AS Date) >= DATEADD(DAY, @days, @startDate) 
         OR  SSRD.ClosedDateTime is null)
```

**Filter Logic Explained:**

| Filter | Why It Exists |
|--------|--------------|
| `IsCubeFlag = 1` | Standard UDP data quality filter — only records that passed ETL validation |
| `IsPurged <> 'Yes'` | Excludes GDPR-purged records (customer privacy compliance) |
| `ServiceRequestType IN (...)` | Only MW-relevant ticket types; includes Intune variants + NULL fallback |
| `SupportAreaName NOT IN (...)` | Removes pilot/trial teams: MagicCarpet, Concierge, SMBGenie, CxEdu, ProactiveOutreach |
| `IsM365SR = 1` | Catches all M365 SRs regardless of planning category |
| `PlanningCategoryBusiness IN (...)` | Catches MW/SCIM SBU + Unknown as fallback |
| `QueueName IN (...)` | Catches partner queues (EMEA, Global EN, Allyis) even if PCY doesn't match |
| `CreatedTime >= DATEADD(-183 days)` | 183-day lookback for created tickets |
| `ClosedDateTime >= DATEADD(-183 days)` | 183-day lookback for closed tickets |
| `ClosedDateTime IS NULL` | All open/in-progress tickets always appear regardless of age |

---

## 10. Power Query Transformations — M Code Logic

### DfM People (Source Query → Semantic Model)

```powerquery
let
  Source = Sql.Database("udpsqlprod.database.windows.net", "UDPCommercial",
    [
      Query = "...SQL from Section 9...",
      CommandTimeout = #duration(0, 0, 55, 0),
      CreateNavigationProperties = false
    ])
in
  Source
```

**Implicit transformations applied by Power Query after SQL execution:**

| Step | Transformation | Purpose |
|------|---------------|---------|
| Column aliasing | `CompanySiteName → SupplierName`, `CompanyName → Organisation`, etc. | Friendly column names (done in SQL SELECT AS) |
| NULL handling | NULLs → blanks or errors in Power Query | Type conversion side effect |
| Type inference | Text, DateTime, Integer auto-detected | Power Query schema binding |
| Timeout | 55 seconds (`CommandTimeout`) | Prevents long-running query hang |

### Other Table Sources (Non-SQL)

| Table | Source Type | Notes |
|-------|-----------|-------|
| **Courses** | SharePoint / Excel | Training enrollment data — imported from shared workbook |
| **CoursesSCIM** | SharePoint / Excel | SCIM-specific course data — separate workbook |
| **Live Sessions** | SharePoint / Excel | Instructor-led session catalog |
| **MidToCorp** | SharePoint / Excel | Identity mapping between MID and Corp systems |
| **People** | Dataflow (Gen2) | Employee dimension from `UsersToDeliveryPartnersMapping` dataflow |
| **DFM Surveys** | Dataflow (Gen2) | Raw survey detail from `Surveys` entity |
| **Average Surveys** | Calculated Table | DAX-computed from DFM Surveys + People enrichment |
| **SAPs** | Calculated Table | Support Area Path aggregation |
| **Total Trainings** | M Query | Merged/transformed from Courses + People |

---

## 11. Data Flow Diagram

```
┌──────────────────────────────┐
│ PARAMETERS                   │
├──────────────────────────────┤
│ @days = -183                 │  ──→ Used by: DfM People SQL query
│ @startDate = GETUTCDATE()    │  ──→ Used by: DfM People SQL query
└──────────────┬───────────────┘
               │
               ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ SOURCE QUERIES                                                           │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  Azure SQL (udpsqlprod / UDPCommercial)                                  │
│  ┌────────────────────────────────────────────┐                          │
│  │ ① DfM People ★                             │                          │
│  │   183-day lookback                         │                          │
│  │   MW scope: M365 + PCY + Queue filters     │                          │
│  │   Agent LOB via bridge table               │                          │
│  │   Output: Agent survey dimension           │                          │
│  └───────────────────────┬────────────────────┘                          │
│                          │                                               │
│  SharePoint / Excel      │    Dataflows (Gen2)                           │
│  ┌─────────────────┐     │    ┌────────────────────────────────┐         │
│  │ Courses          │     │    │ People (UsersToDP mapping)     │         │
│  │ CoursesSCIM      │     │    │ DFM Surveys (Surveys entity)  │         │
│  │ Live Sessions    │     │    └──────────────┬─────────────────┘         │
│  │ MidToCorp        │     │                   │                          │
│  └────────┬─────────┘     │                   │                          │
│           │               │                   │                          │
└───────────┼───────────────┼───────────────────┼──────────────────────────┘
            │               │                   │
            ▼               ▼                   ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ SEMANTIC MODEL: "1. Training" (21057150...)                               │
├──────────────────────────────────────────────────────────────────────────┤
│                                                                          │
│  Imported Tables                              Calculated Tables          │
│  ┌──────────────────────────────────┐        ┌────────────────────────┐  │
│  │ Courses (training enrollments)   │        │ Average Surveys        │  │
│  │ CoursesSCIM (SCIM courses)       │        │ SAPs                   │  │
│  │ Live Sessions (course catalog)   │        │ Total Trainings        │  │
│  │ MidToCorp (ID mapping)           │        └────────────────────────┘  │
│  │ People (employee dim)            │                                    │
│  │ DFM Surveys (raw survey data)    │  27+ Calculated Columns           │
│  └──────────────────────────────────┘  4 Explicit Measures               │
│                                        8+ Implicit Measures (visuals)    │
│                                                                          │
│  Key Relationships:                                                      │
│  • Total Trainings[UniqueAlias] ↔ People[UniqueAlias] (BothDirections)  │
│  • Courses → Average Surveys via UniqueAlias                             │
│  • Courses → MidToCorp via Agent Alias                                   │
│                                                                          │
└───────────────────────────────┬──────────────────────────────────────────┘
                                │
                                ▼
┌──────────────────────────────────────────────────────────────────────────┐
│ REPORT: "1. Training" (1e550a2e...)                                      │
│ • 9 pages: KPIs, Live Sessions, Drona Training, Total Training,          │
│   User Mappings, Page 1-4                                                │
│ • Key visuals: SAT/CVR/DTC before/after pivots, supplier attendance,     │
│   technology breakdowns, course catalog matrices                         │
└──────────────────────────────────────────────────────────────────────────┘
```

---

## 12. Refresh Strategy & Data Freshness

| Aspect | Detail |
|--------|--------|
| **SQL lookback** | 183 days — captures ~6 months of agent survey data |
| **Source databases** | Single source: `UDPCommercial` (production, full history) |
| **SharePoint sources** | Courses, CoursesSCIM, Live Sessions, MidToCorp — manually maintained Excel files |
| **Dataflow sources** | People (UsersToDP mapping), DFM Surveys — refreshed on dataflow schedule |
| **Calculated tables** | Average Surveys, SAPs — recomputed at each model refresh |
| **Refresh timestamp** | `Data Refresh` measure = `MAX(Courses[Course Date])` |
| **Data latency** | SQL: ~24 hours (ETL processing) / SharePoint: manual update cycle |
| **Refresh schedule** | Daily (aligned with dataflow refresh) |

### Data Source Characteristics

| Source | Freshness | Update Method | Impact if Stale |
|--------|----------|---------------|-----------------|
| **UDPCommercial (DfM People)** | ~24 hours | Automated ETL | Survey metrics lag; new agents missing |
| **Courses (SharePoint)** | Manual | Training team uploads | New courses don't appear; attendance gaps |
| **MidToCorp (SharePoint)** | Manual | Identity team maintains | UniqueAlias = "Unknown" spike; broken joins |
| **People (Dataflow)** | Daily | Dataflow auto-refresh | TeamName, Manager lookups fail |
| **DFM Surveys (Dataflow)** | Daily | Dataflow auto-refresh | Rating/CVR/DTC data missing |

### Report Infrastructure & Governance

| Aspect | Details |
|--------|---------|
| **Report Owner** | MSS DnA COE (Microsoft Support Services) |
| **Workspace** | "MSS DnA COE Production" (`403BE4E3-3C5F-46D2-AE47-C11A6664CF05`) |
| **Data Retention** | 183-day rolling window (configured in `@days` parameter) |
| **Compliance** | GDPR-aware (`IsEUSchrems` flag for Schrems II data residency) |
| **Access Model** | App-based (App ID: `94bbeceb-d6f8-4832-8c2b-c850227e617b`) |

---

## 13. Common Scenarios & How to Investigate

### "Missing data for an agent"

1. Check Courses[Agent Alias] — is the email parsed correctly? (@ symbol handling)
2. Check Courses[UniqueAlias] — should be MID ID, Corp ID, or original
3. Check Courses[UniqueAliasType] — if "Unknown", mapping failed in MidToCorp
4. Verify Average Surveys contains matching records:
   ```dax
   EVALUATE FILTER('Average Surveys', 'Average Surveys'[UniqueAlias] = "john.smith-MID")
   ```
5. Check Course Date vs. Survey Dates — surveys must exist both before AND after CourseDate
6. **Root Causes:** No survey data (legitimate), UniqueAlias mismatch, CourseDate parsing issue, Schrems mismatch

### "SAT Before/After metrics are identical or blank"

1. Verify Courses[CourseDate] is populated and valid
2. Check Average Surveys date coverage — surveys must exist both before AND after the course date
3. Verify filter logic: SAT (before) uses `ClosedDateTime < CourseDate`, SAT (after) uses `ClosedDateTime > CourseDate`
4. **Root Causes:** CourseDate = BLANK (all comparisons fail), insufficient survey history, timestamp vs. date mismatch

### "Numbers don't match between this report and another"

1. Check page-level filter: `Courses[TrainingType] = 'ModernWork'`
2. Compare lookback windows — Training uses 183 days vs. other reports using different windows
3. Check MW scope filter: `IsM365SR`, PCY categories, queue names
4. Verify join keys: UniqueAlias resolution may differ across reports

### "Unknown agents spike"

1. Trace identity mapping: Courses[AgentMid] = "Unknown" AND Courses[AgentCorp] = "Unknown"
2. Check MidToCorp table refresh — is it up to date?
3. Check if new vendors/suppliers are missing from MidToCorp mapping
4. **Temporary fix:** Filter report to `UniqueAliasType <> "Unknown"`, then update MidToCorp

### "Training effectiveness shows decline over time"

1. Check survey volume — is `Survey (after)` count declining?
2. Check for confounding factors: product changes, scope changes, staffing churn
3. Compare by supplier: do all suppliers show same trend, or is it isolated?
4. Compare by learning area: is decline across all technologies?
5. **Root Causes:** Legitimate market changes, survey data not fully populated, MW scope widened

### Troubleshooting Quick Reference

| Issue | First Step | Second Step |
|-------|-----------|-------------|
| Report loads slowly | Check page filters active count | Reduce date range or supplier selection |
| Blank/"Unknown" agents spike | Verify MidToCorp refresh | Check Agent Alias extraction (email format) |
| Pre/post metrics identical or missing | Check Courses[CourseDate] values | Verify Average Surveys contains data before & after |
| Supplier counts incorrect | Filter by each supplier manually | Compare Supplier column values vs. Vendor new |
| SAT/CVR/DTC values seem wrong | Query Average Surveys table directly | Compare SQL source data to Power Query transform |
| Training volume shows zero | Check TrainingType filter value | Verify Courses table has records with matching filter |

---

## 14. Key Metrics Quick Reference

| Metric | Definition | Calculation | Where Used | Data Source |
|--------|-----------|-------------|-----------|------------|
| **Training Volume** | Number of courses delivered | count(Courses[Course name(topic)]) | KPIs page, Live Sessions | Courses table |
| **Attendees** | Unique agents trained | count(Courses[UniqueAlias]) | Live Sessions, Drona Training | Courses table |
| **SAT Impact** | Change in satisfaction rating | SAT (after) - SAT (before) | KPIs pivot table | Courses calc columns |
| **CVR Impact** | Change in customer effort | CVR (after) - CVR (before) | KPIs pivot table | Courses calc columns |
| **DTC Impact** | Change in resolution time (days) | DTC (after) - DTC (before) | KPIs pivot table | Courses calc columns |
| **Survey Completion** | Surveys submitted | sum(Courses[Survey (after)]) or sum(Average Surveys[IsSurvey]) | KPIs, analysis | Average Surveys table |
| **Completion Rate** | % of courses with post-training data | Survey (after) / Survey (after + null) | Implicit in visuals | Courses calc columns |
| **Supplier Participation** | Agents trained per vendor | count(Courses[UniqueAlias]) grouped by Supplier | Total Training page | Courses + Supplier lookup |
| **Technology Coverage** | Courses by learning area | count(Courses[Course name(topic)]) grouped by Learning area | Live Sessions | Courses table |

---

## 15. File Listing & Related Assets

### M Code Files

```
Training-Report/
├── dataflow-mcode/
│   └── DfM People - UDPCommercial.m       ★ Source query (exact naming)
```

### Model Metadata (TSV)

```
├── model/
│   ├── report-info.tsv                      Report/model identification
│   ├── measures.tsv                         4 explicit DAX measures
│   ├── calculated-columns.tsv               27+ calculated columns with expressions
│   ├── tables.tsv                           28 tables with source classification
│   ├── relationships.tsv                    18 model relationships
│   ├── source-registry.md                   Table-to-data-source lineage
│   └── report/
│       ├── pages.tsv                        9 report pages with filters
│       └── visuals.tsv                      28 visuals with field bindings
└── README.md                                This file
```

### Related Assets

| Asset | Link |
|-------|------|
| **Power BI Report** | [Open in Power BI](https://app.powerbi.com/groups/403BE4E3-3C5F-46D2-AE47-C11A6664CF05/reports/1e550a2e-9740-4c36-bf50-92ba13e47ecc) |
| **Semantic Model** | [1. Training](https://app.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/datasets/21057150-f516-4ae3-a400-4409ce7276cc) |
| **Dataflow** | [DfM People - UDPCommercial](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/dataflows-gen2/a632da64-e764-4b30-a351-dc9caffdafff) |

---

## Extracted: March 25, 2026

**Source:** Power Platform Dataflow (Power Query Editor) + Power BI Remote MCP Server  
**Generated by:** document-powerbi-report skill
