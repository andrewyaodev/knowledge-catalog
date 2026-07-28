# Delivery Partner Performance Insights — Report Documentation

## Table of Contents

1. [Report Overview](#report-overview)
2. [Purpose & Business Questions](#purpose)
3. [Key Business Glossary](#key-business-glossary)
4. [Report Pages](#report-pages-16-pages)
5. [Data Architecture](#data-architecture)
6. [Table Data Sources](#table-data-sources)  where each table comes from and what it does
7. [DAX Measures](#dax-measures)
8. [Calculated Columns  Business Logic](#calculated-columns--business-logic--dax-code)
9. [How to Use This Report](#how-to-use-this-report--common-workflows)
10. [Troubleshooting](#common-troubleshooting-scenarios)
11. [Key Metrics Quick Reference](#key-metrics-quick-reference)

**Technical Deep-Dives (for debugging/modification):**
- [Appendix A: Infrastructure Reference](#appendix-a--infrastructure-reference)  Dataflow IDs, source databases, query parameters
- [Appendix B: M Code](#appendix-b--m-code-semantic-model--dataflow-connections)  Power Query connections
- [Appendix C: SQL Deep-Dives](#appendix-c--upstream-dataflow-sql-logic)  JOIN trees, WHERE clauses, CTEs

---

## Report Overview

| Property | Value |
|----------|-------|
| **Report Name** | 1. Delivery Partner Performance Insights |
| **Workspace** | MSS DnA COE Production |
| **Last Modified** | March 18, 2026 |
| **Semantic Model** | 1. Delivery Partner Performance Insights |
| **Report ID** | `670bad16-5f02-417e-a7b9-86f76d27b010` |
| **Semantic Model ID** | `38e50cad-df7d-44b5-b376-57e13944bc49` |
| **Workspace ID** | `403be4e3-3c5f-46d2-ae47-c11a6664cf05` |
| **Dataflows** | 8 Power Platform Dataflows (7 direct + 1 intermediate) — see [Dataflow Registry](#dataflow-registry) |
| **Report URL** | [Open in Power BI](https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010?experience=power-bi) |

---

## Purpose

This report is a **delivery partner (vendor) performance management tool** for **Microsoft Support Services (MSS)** — specifically the **Modern Work (MW) Commercial** line of business. It tracks the operational performance of **third-party delivery partners** (outsourced support agents from companies like Concentrix, Upwork, Wicresoft, Gigmos, Teleperformance, etc.) who handle Microsoft 365 customer support tickets.

### Core Business Questions

1. **How fast** are vendors responding to customer tickets? (CWT — Customer Wait Time)
2. **How effectively** are they resolving issues? (FDR, FWR, SRR, DTC)
3. **How satisfied** are customers with the support? (SSAT, DSAT, CVR)
4. **Where are failed chats** going and are there duplicate tickets?
5. **How do individual agents** perform over time? (PTA page)
6. **How do collaborations** (escalations between vendors) flow?

### Who Uses This Report

| Role | What They Look At |
|------|-------------------|
| Delivery Partner Managers | Vendor-level CWT, FDR, FWR, SRR, DTC metrics; agent drill-downs |
| Program Managers | Cross-vendor performance comparison; technology and LOB breakdowns |
| Quality Analysts | Survey ratings (SSAT/DSAT), verbatim review, CVR trends |
| Operations Leads | Chat volume health, failed chats, collaboration/escalation patterns |
| Individual Agents (PTAs) | Personal trending on %IR, %SRR, %FWCR, %Escalated, SSAT |

---

## Key Business Glossary

| Term | Full Name | Meaning |
|------|-----------|---------|
| **DfM** | Delivery from Microsoft | The outsourced support delivery program |
| **CWT** | Customer Wait Time | Minutes from ticket creation (or acknowledgment) to first agent contact |
| **IR** | Initial Response | Whether the SLA for first response was met ("Met" or "Missed") |
| **FDR** | First Day Resolution | Ticket resolved within the first day (FDRState=1) |
| **FWR** | First Week Resolution | Ticket resolved within the first week (FWRState=1) |
| **SRR** | Survey Response Rate | % of tickets that received a customer survey |
| **DTC(75)** | Days To Close (75th pctl) | 75th percentile of days to close — the "typical worst case" resolution time |
| **SSAT** | Support Satisfaction | Average customer satisfaction score |
| **DSAT** | Dissatisfaction | % of surveys rated 1 or 2 (out of 5) |
| **CVR** | Customer Verbatim Response | Whether the customer provided free-text feedback |
| **MAU** | Monthly Active Users | Agents who handled at least one chat ticket |
| **SAP / SAPPath** | Support Area Path | Hierarchical product categorization (e.g., "Office Products/Teams/Teams Meetings") |
| **PCY** | Planning Category | Business planning category (Modern O365, SMB O365, Partner O365, etc.) |
| **LOB** | Line of Business | Derived field: Concierge, Enterprise, Partner, Premier, Intune, CloudPC, or PlanningCategory |
| **PTA** | Primary Technical Advisor | The assigned support agent |
| **NRT / NRTRave** | Near Real-Time | Data source from the NRT pipeline (vs. commercial/standard pipeline) |
| **TB / MB / BB** | Top Box / Mid Box / Bottom Box | Survey rating buckets: TB=5, MB=3-4, BB=1-2 |
| **FWCR** | First Week Customer Resolution | Agent-level first week resolution rate |
| **CBR** | Case-Based Routing | Routing methodology with complexity scoring |

---

## Report Pages (16 pages)

| # | Page Name | Purpose | Key Visuals |
|---|-----------|---------|-------------|
| 1 | **DfM Volumes** | Main operational page — Created, Acknowledged, Completed ticket volumes by vendor, site, language, technology | Pivot tables for Created Volume, Completed Tickets, Completed/Acknowledged/Created volume by Year/Month/Day; "All Volume" detail table |
| 2 | **DfM Volumes (Agent Details)** | Same as DfM Volumes but drills down to individual agent level | Pivot tables with agent email + line manager hierarchy |
| 3 | **Volume Technology SAP** | Volumes broken down by Technology Group and SAP path | Created/Completed/Acknowledged volume pivots by Technology Group × SAP; "All Volume" detail table |
| 4 | **Technology And SAP** | Reference table mapping technologies to their SAP paths | Simple table: Technology Group → Technology (Calc) → SAPPath |
| 5 | **DfM Surveys** | Customer satisfaction deep dive | Surveys by vendor/agent, by closed date, by AgeBucket, by PCY/Language, by Technology; Survey Details table |
| 6 | **DfM Collaborations** | Cross-vendor escalation analysis | Ticket→Collab planning category matrix; Created/Acknowledged/Completed collab volumes; TicketVendor→EscalationVendor pivot; Collab Technology vs Ticket Technology pivot |
| 7 | **DfM CWT** | Deep dive on Customer Wait Time | CWT by Created Day, by Service Name, by Original Support Channel, by Created Hour (UTC), by Technology, by Current Queue, by Customer Region |
| 8 | **PTAs** | Individual agent performance trending | Agent summary table (%IR, %SRR, %FWCR, %Escalated, SSAT); line charts for each metric over time; escalation detail pivot |
| 9 | **CBR** | Case-Based Routing & complexity analysis | Complexity Label trends (created & closed); Completed Tickets by PlanningCategory and by LOB through Technology & SAP; Raw data table |
| 10 | **Chat Volume** | Chat-specific metrics | "Chats & Cases metrics" pivot; Chat vs Non-Chat comparison; Raw chat data table; ticket-to-visitID mapping |
| 11 | **Failed Chat** | Identifies failed chat sessions and potential duplicates | Failed Chats with/without duplicates; Failed Chat details; Potential Duplicate details |
| 12 | **Volumes by Month** | Simple monthly trend charts | Bar charts for created and completed ticket counts by month |
| 13 | **AmplifyUDP Export** | Data export page for downstream consumption | All Volume, All Surveys, and Collaboration flat tables |
| 14 | **Notes** | Documentation & metadata | Data refresh timestamps; links to walkthroughs, bug reporting, role-based docs |
| 15 | **Supplier Name** | Data quality: supplier name mismatches | Table filtered to `Suppliername mismatch = 1` showing calculated vs native supplier names |
| 16 | **UserAnd Supplier / Page 1 / Manager** | Admin/debugging pages | User-to-vendor mappings, agent alias lookups |

### Notes from Report Authors (Textboxes)

> **Notes page:** "All Datetime is in UTC. Report Refresh: Date & Time when the report is last refreshed. Data Refresh: Date & Time of most recent data available in report."

> **DfM Collaborations page:** "This page excludes Everest Reviews by default but these can be manually added by clearing the IsEverestReview filter in the filter pane."

> **Chat Volume page:** "Customer Engaged: Offered Chats that are engaged by an agent. Abandoned Chats: Offered chats that were not engaged by an agent. Ghost Chat: Chats engaged by an agent but receive no customer messages. MAU: Number of agents who handled at least one Chat ticket for the given date."

> **AmplifyUDP Export page:** "A new and official version of this report is now hosted by CESBI. To access it please use this link."

---

## Report-Level Filters (Always Active)

These filters are applied across the **entire report**:

| Filter | Effect |
|--------|--------|
| `DfM-Cases[InvalidTicket] = 0` | Excludes invalid/test tickets |
| `DPEmployeeResults[Vendor] NOT IN ("Microsoft")` | Excludes internal Microsoft agents — report is for external delivery partners only |
| `Surveys[InvalidTicket] = 0` | Excludes invalid survey records |
| `DfM-Cases[CreateDateTime]` within last ~100 days | Limits scope to recent data |

---

## Data Architecture

```
┌──────────────────────────┐   ┌──────────────────────────┐
│   COMMERCIAL DATABASE    │   │     NRT DATABASE         │
│  udpsqlprod.database.    │   │  udpdatamartNRT.database.│
│  windows.net             │   │  windows.net             │
│  DB: UDPCommercial       │   │  DB: UDPCommercial_NRT   │
└────────────┬─────────────┘   └────────────┬─────────────┘
             │                              │
             └──────────┬───────────────────┘
                        ▼
┌─────────────────────────────────────────────────────────────┐
│          8 POWER PLATFORM DATAFLOWS                          │
│         Workspace: MSS DnA COE Production                    │
│                                                              │
│  #8 f79cabe2... → "DfM-Cases" (Commercial SQL)               │
│       ↓ consumed by                                          │
│  #1 6bdb4305... → NRT SQL + #8 → "Append" → DfM-Cases        │
│  #2 83fa625f... → "Surveys"               → Surveys          │
│  #3 9c826c7f... → "DfM Collaborations Commercial"            │
│                                           → DfM-Collaboration│
│  #4 5dad08f6... → "MW Professional"       → InternalUsers    │
│  #5 79159320... → "Append"                → UsersToDP Map    │
│                                           → UsersToDP DPs    │
│  #6 e01a8ee0... → "DfM Chat"             → DfMChat           │
│  #7 2f3665cb... → "OCV Data"             → OCV               │
└──────────────────────┬──────────────────────────────────────┘
                       │
     ┌─────────────────┼──────────────────────┐
     │                 │                      │
     ▼                 ▼                      ▼
┌──────────────┐ ┌──────────────┐ ┌─────────────────────┐
│  SharePoint  │ │  SharePoint  │ │   SharePoint List   │
│  Excel       │ │  CSV         │ │   TopTens           │
│  IdleSuppress│ │  CoPilot2.csv│ │   (MWBCGlobalTech)  │
│  Tickets     │ │  → Missing   │ └──────────┬──────────┘
│  (o365bc...) │ │  CoPilot     │            │
└──────┬───────┘ │  Cases       │            │
       │         └──────┬───────┘            │
       │                │                    │
       ▼                ▼                    ▼
┌─────────────────────────────────────────────────────────────┐
│                    SEMANTIC MODEL                             │
│     "1. Delivery Partner Performance Insights"               │
│                                                              │
│  17 visible tables • 33 measures • 507 calc columns          │
│                                                              │
│  ┌─────────────┐  ┌──────────┐  ┌──────────────────┐        │
│  │ DfM-Cases   │  │ Surveys  │  │ DfM-Collaboration│        │
│  │ (main fact) │  │          │  │                  │        │
│  │ 16 measures │  │ 5 meas.  │  │                  │        │
│  └─────────────┘  └──────────┘  └──────────────────┘        │
│                                                              │
│  ┌─────────────┐  ┌──────────────────────┐                   │
│  │ DfMChat     │  │ DPEmployeeResults    │                   │
│  │ 6 measures  │  │ 5 measures           │                   │
│  └─────────────┘  └──────────────────────┘                   │
│                                                              │
│  + 3 fixed tables (hardcoded Binary.FromText)                │
│  + 10 lookup/mapping tables + Calendar + 2 parameter tbl     │
└──────────────────────┬──────────────────────────────────────┘
                       │
                       ▼
┌─────────────────────────────────────────────────────────────┐
│                       REPORT                                 │
│     16 pages  •  100+ visuals  •  4 report-level filters     │
└─────────────────────────────────────────────────────────────┘
```

---

## Semantic Model — Tables

### Core Fact Tables

| Table | Purpose | Key Columns |
|-------|---------|-------------|
| **DfM-Cases** | Every support ticket (service request) with all attributes | ServiceRequestNumber, TicketNumber, CreateDateTime, AcknowledgeDateTime, CompletedDateTime, ClosedDateTime, CWT, DaysToClose, IsIRMet, FDRState, FWRState, SAPPath, PlanningCategory, OriginalSupportChannel |
| **Surveys** | Customer satisfaction surveys linked to tickets | ServiceRequestNumber, Rating, SSAT, CVR, Verbatim, SurveyDate, SurveyType, ClosedDateTime (Survey) |
| **DfM-Collaboration** | Escalation/collaboration tasks between vendors | TaskNumber, TicketNumber, TicketVendor, EscalationVendor, Collab CreateDateTime, CollabAcknowledgeDateTime, Collab ClosedDateTime, EscalationLevel |
| **DfMChat** | Chat session data linked to tickets | ChatID, VisitId, factIncidentID, IsEngaged, IsAbandoned, ChatIsGhost, WaitSeconds, NpsScore, ChatStartDateTime |
| **DPEmployeeResults** | Pre-aggregated agent-level performance by month | AgentEmail, Vendor, CurrentManager, Date, Tickets, SSAT, SSRR, IRNOTMet, Escalated, FWCR |

### Lookup / Mapping Tables

| Table | Purpose |
|-------|---------|
| **UsersToDeliveryPartnersMapping** | Maps user aliases to delivery partner companies |
| **UsersToDeliveryPartnersMapping DPs** | Extended mapping with masking info and manager email |
| **TableSupplierManagersfor DfM** | Supplier-manager associations for regional classification (Gigmos EMEA, Upwork regions) |
| **InternalUsers** | List of internal Microsoft MW employees (used to flag `InternalMW=1`) |
| **IdleSuppressTickets** | Tickets with corrected completion dates/states from idle-suppress logic |
| **Chat Pilot SAP-Theme** | SAP paths eligible for chat channel (used for `ChatEligible` flag) |
| **Missing CoPilot Cases** | Tickets that should be tagged as Copilot but weren't detected by SAP path alone |
| **Calendar** | Date dimension table |
| **OCV** | Supplemental feedback/telemetry data (Office Customer Voice). Adds `Report Refresh ocv` timestamp. |
| **TableExternalRow** | Single-row hardcoded constant table (Supplier Company, Email Alias, Masked, Alias, ManagerEmail). Appended to UsersToDeliveryPartnersMapping as a catch-all entry. |
| **TopTens** | SharePoint list data from MW BC Global Tech Community (PromptLibrary items with Description + URL) |
| **Dimensions - Parameter** | Report parameter dimension table |
| **Parameter** | Report parameter value table |

---

## Table Data Sources

Tables in this semantic model pull from **8 Power Platform Dataflows** (7 direct + 1 intermediate), **3 SharePoint sources** (2 files + 1 list), and **3 hardcoded/fixed tables** — all within the MSS DnA COE Production workspace. Each table connects to a specific dataflow entity (or other source) as detailed below.

### Table-Level Source Details

Every table in the semantic model comes from one of four source types. The **Source** column below tells you where to look if you need to trace data upstream or debug a refresh failure.

> **Legend:**  
> **Dataflow N** = Power Platform Dataflow (see [Dataflow Registry](#dataflow-registry) for full IDs)  
> **SharePoint** = File or list hosted on SharePoint  
> **Fixed Table** = Data hardcoded inside the Power Query M code (no external source)  
> **Native PBI** = Created in Power BI Desktop (What-If parameters)

| Table | Source | Entity / Location | What Happens in Power Query | What This Table Is For | How the Dataflow Builds It |
|-------|--------|-------------------|----------------------------|----------------------|---------------------------|
| | **Core Fact Tables** | | | | |
| DfM-Cases | Dataflow 1 | Entity: `Append` | Renames `createdatetime` → `CreateDateTime` | **The main ticket table.** Every M365 support ticket with its full lifecycle: who created it, who owns it, which vendor, what product, how fast it was handled, and whether it's valid. Used by almost every report page. | Merges 2 SQL sources: Commercial DB (100-day history, 20+ dimension tables joined) + NRT DB (last 2 days of recently modified tickets). Computes CWT in minutes, remaps IR status to Met/Missed, derives Concierge/Enterprise/Intune flags from support area names, detects test tickets via tenant name patterns. Deduped by `ServiceRequestNumber` — NRT wins if both exist. |
| Surveys | Dataflow 2 | Entity: `Surveys` | Casts `OwnerEmployeeKey` and `EmployeeKey` to text | **Customer satisfaction feedback.** Each row = one survey response (a ticket can have multiple). Tracks SSAT/DSAT/CVR ratings posted by customers after case resolution. | 1 large SQL with 4 CTEs. Key challenge: the *survey owner* and *ticket owner* can be different agents, so it resolves both separately (2 sets of JOINs). Also hardcodes 50+ vendor sites into delivery regions (EMEA/INDIA/APAC/LATAM/NOAM) and computes a SurveyDate priority cascade since feedback timestamps are unreliable. |
| DfM-Collaboration | Dataflow 3 | Entity: `DfM Collaborations Commercial` | Direct load | **Cross-vendor escalation tasks.** When an agent can't solve a ticket alone, they create a collab task — this table records who escalated to whom, which vendor owns each side, and at what level (L1=vendor-to-vendor, L2=vendor-to-Microsoft). Feeds the DfM Collaborations page. | 4 SQL queries + anti-join dedup. Broader MW scope than DfM-Cases (6 SBUs + LOB + specific site/manager inclusions). Commercial data anti-joined with NRT to avoid duplicates. Labels each row with `DataSetType` so you can trace its origin. |
| DfMChat | Dataflow 6 | Entity: `DfM Chat` | Casts `factIncidentID` to text, `CsatScore` to Int64 | **Chat sessions.** Every chat between a customer and agent — engagement status (did agent respond?), wait time, CSAT/NPS scores, sentiment analysis, and verbatim feedback. Used for Chat Volume and Failed Chat pages. | 1 SQL with 2 CTEs. Joins 5 chat fact tables by `VisitId` (the chat session key, not ticket number). Also counts post-chat follow-up interactions (email, phone) to flag `ModalityChange` when a chat escalated to phone. |
| DPEmployeeResults | Dataflow (TBD) | (M code not yet extracted) | Pre-aggregated agent performance by month | **Agent scorecard data.** Pre-calculated monthly metrics per agent: tickets handled, SSAT avg, IR compliance, escalation rate, FWCR. Feeds the PTAs page for individual agent coaching. | (SQL not yet extracted) |
| | **Lookup & Mapping Tables** | | | | |
| UsersToDeliveryPartnersMapping | Dataflow 5 | Entity: `Append` | Replaces "Accenture" → "Avanade", filters to **Microsoft-only** rows, appends `TableExternalRow` | **Agent-to-vendor mapping (Microsoft side).** Maps each Microsoft employee alias to their company, with privacy masking (`Alias=NULL`). Used by calculated columns that need to identify which vendor an agent works for. | 2 SQL queries appended: Unmasked (all vendors with real email) + Masked (Microsoft only, email hidden). SQL normalizes messy company names (Convergys→Concentrix, Upwork/Lifted→Upwork, etc.). |
| UsersToDeliveryPartnersMapping DPs | Dataflow 5 | Entity: `Append` (same) | Replaces "Accenture" → "Avanade", filters to **non-Microsoft** rows | **Agent-to-vendor mapping (delivery partner side).** Same data source as above but filtered to external vendors only — emails are visible for coaching purposes. | Same upstream SQL — the semantic model splits the single output by Microsoft vs non-Microsoft filter. |
| InternalUsers | Dataflow 4 | Entity: `MW Professional (Internal People)` | Removes rows where `EmployeeEmail = "Unknown"` | **MW internal employee list, for privacy.** The DAX `InternalMW` column checks every agent against this table — if found, their email gets masked as "Internal Agent" on all report visuals. | Simple SQL: gets everyone reporting to MW leaders (`cmouille`, `brittma`) from org hierarchy view. Derives direct manager and skip-level manager from hierarchy levels L7-L13. |
| TableSupplierManagersfor DfM | Fixed Table | Embedded in M code (`Binary.FromText`) | Regional Gigmos / Upwork manager mapping | **Vendor regional classification helper.** Maps specific managers to vendor regions (e.g. Gigmos EMEA). Used by the `Supplier Name (Calc)` DAX column to split multi-region vendors. | N/A — hardcoded data. |
| Chat Pilot SAP-Theme | Fixed Table | Embedded in M code (`Binary.FromText`) | SAP paths eligible for chat channel | **Chat eligibility reference.** Lists which technology paths (SAPs) are part of the chat pilot. Drives the `ChatEligible` calculated column. | N/A — hardcoded data. |
| IdleSuppressTickets | SharePoint Excel | [closed_tickets_idleness_suppress_list_nrt 2.xlsx](https://microsoft.sharepoint.com/teams/o365bcconcierge/Files%20for%20Reporting/closed_tickets_idleness_suppress_list_nrt%202.xlsx) — Sheet `Sheet1` | Manual override list: `SRNumber`, `ClosedDateTime`, `ServiceRequestState` | **Idle-suppress override list.** Some tickets are closed by an automated idle-suppress process but the main database doesn't record this. This manually maintained Excel patches those completion dates so metrics like DTC are accurate. | N/A — manually maintained. |
| Missing CoPilot Cases | SharePoint CSV | [CoPilot2.csv](https://microsoft.sharepoint.com/teams/o365bcconcierge/Files%20for%20Reporting/CoPilot2.csv) | Supplemental Copilot ticket list | **Copilot catch-all.** Tickets that should be tagged as Copilot but weren't detected by SAP path alone (e.g. "Copilot" only appears in the title). Used by the `CoPilotFilter` DAX column. | N/A — manually maintained. |
| | **Dimension & Utility Tables** | | | | |
| Calendar | Dataflow (TBD) | (M code not yet extracted) | Standard date dimension: `Date`, `Year`, `MonthNo`, `Month`, `Quarter`, `Day` | **Date dimension** for time-based analysis (monthly trends, date slicers). | (SQL not yet extracted) |
| OCV | Dataflow 7 | Entity: `OCV Data` | Casts `TicketNumber` to text, adds `Report Refresh ocv` timestamp | **Customer feedback themes.** Links tickets to OCV (Office Customer Voice) issue categories like "Teams Meeting Quality" or "Outlook Sync Issues". Lets managers see *which product problems* drive support volume. | Simple SQL: joins `vwFactSR` with `vwDimOcvBucket` — only tickets that have been ML-classified by OCV (`OcvIssueBucket IS NOT NULL`). Standard MW scope filters. |
| TopTens | SharePoint List | [MWBCGlobalTechCommunity](https://microsoftapc.sharepoint.com/teams/MWBCGlobalTechCommunity) — List ID `86cad159...` | Expands `PromptLibrary` record (Description, Url) | **Shared resource links** from the MW BC Global Tech Community SharePoint list. | N/A — SharePoint list. |
| TableExternalRow | Fixed Table | Embedded in M code (`Binary.FromText`) | Single-row constant appended to UsersToDeliveryPartnersMapping | **Catch-all entry** — a single hardcoded row that acts as a fallback in the agent-to-vendor mapping. | N/A — hardcoded data. |
| Dimensions - Parameter | Native PBI | Created in Power BI Desktop | Report parameter dimension | **What-If parameter** for report interactivity. | N/A — PBI Desktop. |
| Parameter | Native PBI | Created in Power BI Desktop | Report parameter values | **What-If parameter values.** | N/A — PBI Desktop. |


### Data Refresh Strategy

| Layer | Refresh Frequency | Notes |
|-------|------------------|-------|
| **Source DBs** | Hourly (NRT) / Daily (Commercial) | Backend pipelines managed by UDP team |
| **Dataflow** | Scheduled refresh (exact frequency TBD) | Workspace: MSS DnA COE Production |
| **Semantic Model** | Scheduled refresh after dataflow | Report shows "Data Refresh" timestamp on Notes page |

**Data Freshness Indicator:** The `Max Dfm Date` measure on DfM-Cases shows the latest timestamp across all date fields — useful for verifying data recency.

---
## DAX Measures

### DfM-Cases Table

| Measure | DAX Expression | Business Meaning |
|---------|---------------|------------------|
| **% CWT <10 Mins (Create to contact)** | `CALCULATE(DISTINCTCOUNT(ServiceRequestNumber), CWT<=10 AND CWT NOT BLANK) / CALCULATE(DISTINCTCOUNT(ServiceRequestNumber), CWT NOT BLANK)` | % of tickets where first customer contact was within 10 minutes of creation |
| **% CWT <60 Mins (Create to contact)** | Same logic with `<=60` threshold | % within 60 minutes of creation |
| **% CWT <10 Mins (Ack to contact)** | Uses `[Ack to Contact]` column instead of CWT | % within 10 min from acknowledgment to contact |
| **% CWT <60 Mins (Ack to contact)** | Same with `<=60` | % within 60 min from acknowledgment |
| **% IRMet** | `DISTINCTCOUNT(SR WHERE IsIRMet="Met") / DISTINCTCOUNT(SR WHERE IsIRMet IN {"Met","Missed"})` | Initial Response SLA compliance rate |
| **IRNotMet** | `DISTINCTCOUNT(SR WHERE IsIRMet="Missed")` | Count of tickets that missed IR SLA |
| **%SRR** | `DISTINCTCOUNT(SR WHERE HasSurvey=1) / DISTINCTCOUNT(SR)` | Survey Response Rate |
| **DTC(75)** | `PERCENTILE.INC(DaysToClose, 0.75)` | 75th percentile days to close |
| **% FDR** | `DISTINCTCOUNT(SR WHERE FDRState=1) / DISTINCTCOUNT(SR)` | First Day Resolution rate |
| **% FWR** | `DISTINCTCOUNT(SR WHERE FWRState=1) / DISTINCTCOUNT(SR)` | First Week Resolution rate |
| **Ticket Count** | `DISTINCTCOUNT(TicketNumber)` | Unique ticket count |
| **MAU** | Count of distinct agents who had at least one chat ticket | Monthly Active Users (chat) |
| **Chat ELigible Volume** | `DISTINCTCOUNT(TicketNumber WHERE ChatEligible="Yes")` | Tickets eligible for chat (note: measure name has typo "ELigible" in the model) |
| **Tickets with missed CWT (10mins)** | `DISTINCTCOUNT(SR WHERE CWT>10 AND CWT NOT BLANK)` | Tickets that missed the 10-min CWT target |
| **Tickets with missed CWT (60mins)** | Same with `>60` | Tickets that missed the 60-min target |
| **Max Dfm Date** | Max of CreateDateTime, AcknowledgeDateTime, CompletedDateTime, ClosedDateTime | Latest data point across all date fields (data freshness indicator) |

### Surveys Table

| Measure | DAX Expression | Business Meaning |
|---------|---------------|------------------|
| **% DSAT1** | `COUNT(SR WHERE Rating IN {1,2}) / COUNT(SR WHERE Rating NOT BLANK)` | Dissatisfaction rate |
| **% CVR1** | `COUNT(SR WHERE CVR=1) / COUNT(SR WHERE HasCVR=1)` | Customer Verbatim Response rate |
| **% Voice Survey11** | `DISTINCTCOUNT(FactSurveyKey WHERE SurveyType="Voice") / DISTINCTCOUNT(FactSurveyKey)` | % of surveys from voice channel |
| **% Incident Survey1** | Same for `SurveyType="Incident"` | % incident surveys |
| **% Portal Survey1** | Same for `SurveyType="Portal"` | % portal surveys |

### DfMChat Table

| Measure | DAX Expression | Business Meaning |
|---------|---------------|------------------|
| **Total Chats** | `DISTINCTCOUNT(ChatID)` | Total chat sessions |
| **Customer Engaged Volume** | `DISTINCTCOUNT(factIncidentID WHERE IsEngaged=1)` | Chats where agent engaged |
| **Customer Engaged Rate** | `Customer Engaged Volume / DISTINCTCOUNT(factIncidentID) * 100` | Engagement rate |
| **Abandoned** | `COUNT(IsAbandoned WHERE Status="Abandoned")` | Abandoned chats |
| **Abandoned %** | `Abandoned / Total Chats` | Abandonment rate |
| **WaitMinute** | `AVERAGE(WaitSeconds) / 60` | Average wait time in minutes |

### DPEmployeeResults Table (PTA Page)

| Measure | DAX Expression | Business Meaning |
|---------|---------------|------------------|
| **% SRR** | `SUM(SSRR) / SUM(Tickets)` | Agent-level survey response rate |
| **% IR** | `(SUM(Tickets) - SUM(IRNOTMet)) / SUM(Tickets)` | Agent-level IR compliance |
| **% Escalated** | `SUM(Escalated) / SUM(Tickets)` | % of tickets escalated |
| **% FWCR** | `SUM(FWCR) / SUM(Tickets)` | First Week Customer Resolution |
| **Average SSAT** | `AVERAGE(SSAT)` | Agent's average satisfaction score |

---

## Calculated Columns — Business Logic & DAX Code

This section is the heart of the report. Almost every interesting column you see on visuals is **not from the source data** — it's computed in DAX. The model has **507 calculated columns** across all tables. Understanding the key columns (and how they chain into each other) is essential before you can replicate or troubleshoot anything.

### How to Read This Section

Each group below is organized as:
1. **Why it exists** — the business problem it solves
2. **Dependency chain** — which columns feed into which (read top-to-bottom)
3. **Reference table** — every column with its DAX, input→output examples, and where it's used

> **Tip for new BI analysts:** Start with the dependency chains. They show you the "order of operations" — if you change a column at the top of a chain, everything below it changes too.

---

### 1. Vendor & Supplier Classification

#### Why These Exist

The source data stores the raw `SupplierName` field with messy, inconsistent names like "Upworks-Redmond", "Convergys-Manila", "CSS M365 Allyis", "Ntt Communications-Tokyo". The report needs two clean levels:
- **`Vendor`** — the company name only (for high-level comparisons: "Concentrix" vs "Upwork")
- **`Supplier Name (Calc)`** — the company + region/site (for drill-downs: "Upwork Reactive (EMEA)" vs "Upwork (Proactive)")

Some vendors (Upwork, Wicresoft, Gigmos) operate in multiple regions and need to be split by the agent's `NativeEmployeeCurrentLineOfBusiness` or a manager lookup table. Microsoft internal agents need to be separately classified as "Microsoft - Modern Work Professional".

#### Dependency Chain

```
Source: SupplierName (raw, messy)
  │
  ├──► [Internal Or External]      — "Internal" if supplier contains "Microsoft"
  │       │
  │       ├──► [Agent Email]        — masked to "Internal Agent" if internal
  │       └──► [Native Agent Email] — masked to "Internal Agent" if internal
  │
  ├──► [InternalMW]                 — 1 if agent alias found in InternalUsers table
  │
  ├──► [Vendor]                     — clean company name (e.g. "Concentrix")
  │       │
  │       └──► used by: [Supplier Name (Calc)], report filters, all pivot table rows
  │
  └──► [Supplier Name (Calc)]       — company + region (e.g. "Upwork Reactive (EMEA)")
          │                            depends on: Vendor, InternalMW, NativeEmployeeCurrentLineOfBusiness,
          │                                        TableSupplierManagersfor DfM (lookup)
          │
          ├──► [Vendor Site]         — extracts site after the dash (e.g. "Manila")
          └──► [Suppliername mismatch] — QA flag: 1 if calc ≠ native
```

#### Reference Table — DfM-Cases

| Column | DAX (simplified) | Example: Raw → Result | Why It Exists | Used On Pages |
|--------|-------------------|----------------------|---------------|---------------|
| **`Internal Or External`** | `if(CONTAINSSTRING(SupplierName, "Microsoft"), "Internal", "External")` | "Microsoft-Lisbon" → "Internal"; "Concentrix-Manila" → "External" | Privacy: internal Microsoft agents must be masked | All pages (drives Agent Email masking) |
| **`InternalMW`** | `if(ISBLANK(LOOKUPVALUE(InternalUsers[EmployeeEmail], InternalUsers[EmployeeEmail], TRIM([NativeEmployeeAlias]))), 0, 1)` | Agent alias "v-jsmith" found in InternalUsers → 1; not found → 0 | Identifies MW professionals among Microsoft internal agents | Supplier Name (Calc), Is Modern Work Professional |
| **`Vendor`** | Extracts company name before "-" from SupplierName, then applies special-case mappings and legacy name substitutions. See full DAX below. | "Concentrix-Manila" → "Concentrix"; "Upworks-Redmond" → "Upwork"; "Ntt Communications-Tokyo" → "NTT"; "CSS M365 Allyis" → "Allyis"; "Convergys-Bogotá" → "Concentrix" | Normalizes 100+ raw supplier variants into ~20 clean vendor names for comparison | Every page with vendor breakdowns |
| **`Supplier Name (Calc)`** | Uses Vendor + NativeEmployeeCurrentLineOfBusiness + manager lookups from TableSupplierManagersfor DfM to assign regional variants. Then applies same legacy substitutions. See full DAX below. | Upwork agent in LOB "MW Commercial - DP EMEA" → "Upwork Reactive (EMEA)"; Upwork agent in LOB "MW Commercial - DP NOAM" → "Upwork Reactive (NOAM)"; Wicresoft-Beijing agent in LOB "MW Commercial DP – APGC" → "Wicresoft-Beijing (APGC)"; Microsoft agent with InternalMW=1 → "Microsoft - Modern Work Professional" | Provides granular vendor×region breakdown for performance tracking; critical for vendors like Upwork that have reactive vs proactive models | DfM Volumes, CWT, Surveys, AmplifyUDP Export |
| **`Vendor Site`** | `if(SEARCH("-", [Supplier Name (Calc)], 1, -1) = -1, [Supplier Name (Calc)], TRIM(MID([Supplier Name (Calc)], SEARCH("-", ...) + 1, 100)))` | "Concentrix-Manila" → "Manila"; "Upwork (Proactive)" → "Upwork (Proactive)" (no dash) | Extracts the city/site for site-level drill-downs | DfM Volumes, Agent Details |
| **`Suppliername mismatch`** | `if(TRIM([Supplier Name (Calc)]) <> [NativeSupplierName (calc)], 1, 0)` | Calc says "Concentrix-Manila" but native says "Convergys-Manila" → 1 | Data quality flag — lets analysts find mismatched supplier names | Supplier Name page |
| **`Is Modern Work Professional`** | `if(SEARCH("MW Commercial ", [AgentLineOfBusiness], 1, -1) = -1, "No", "Yes")` | AgentLineOfBusiness = "MW Commercial - DP EMEA" → "Yes" | Identifies agents in the MW Commercial delivery partner program | AmplifyUDP Export |



<details>
<summary><b>Full DAX — Vendor</b></summary>


```dax
TRIM (
    SUBSTITUTE(
    SUBSTITUTE (
        IF (
            'DfM-Cases'[SupplierName] = "Rhipe-Manila", "Rhipe",
            IF (
                OR(OR('DfM-Cases'[SupplierName] = "Ntt Communications-Sapporo",
                       'DfM-Cases'[SupplierName] = "Ntt Communications-Sendai"),
                    'DfM-Cases'[SupplierName] = "Ntt Communications-Tokyo"),
                "NTT",
                IF (
                    OR('DfM-Cases'[CurrentManager] = "v-lunalouie",
                       'DfM-Cases'[CurrentManager] = "v-bcabaero"),
                    "Avanade",
                    IF (
                        OR([SupplierName] = "CSS M365 Allyis",
                           [SupplierName] = "Devices-Allysis-Global"),
                        "Allyis",
                        IF (
                            CONTAINSSTRING('DfM-Cases'[SupplierName], "Gigmo"), "Gigmos",
                            IF (
                                -- multiple Upwork variants
                                OR(OR(OR(OR(OR(
                                    'DfM-Cases'[SupplierName] = "Upworks-Unknown",
                                    'DfM-Cases'[SupplierName] = "Upworks - EMEA"),
                                    'DfM-Cases'[SupplierName] = "Upwork"),
                                    'DfM-Cases'[SupplierName] = "Upwork Global Inc-Redmond"),
                                    'DfM-Cases'[SupplierName] = "Upworks-Redmond"),
                                    'DfM-Cases'[SupplierName] = "Upwork Global Inc-Home Office"),
                                "Upwork",
                                IF(CONTAINSSTRING([SupplierName], "Concentrix Services Korea Limi-Seoul"),
                                    "Concentrix",
                                    -- default: extract text before first dash
                                    IF (
                                        SEARCH("-", [SupplierName], 1, -1) = -1,
                                        [SupplierName],
                                        TRIM(LEFT([SupplierName], SEARCH("-", [SupplierName], 1, -1) - 1))
                                    )
                                )
                            )
                        )
                    )
                )
            )
        ),
        "Convergys", "Concentrix"           -- legacy rename
    ), "Tek Experts", "Teknowledge Global Ltd")  -- legacy rename
)
```
</details>



<details>
<summary><b>Full DAX — Supplier Name (Calc)</b></summary>


```dax
-- Step 1: Get base supplier name
var supplier = if(ISBLANK('DfM-Cases'[SupplierName]), "", 'DfM-Cases'[SupplierName])

-- Step 2: Regional splits for multi-region vendors
var EMEAUpworkManager = IF(AND('DfM-Cases'[Vendor]="Upwork",
    'DfM-Cases'[NativeEmployeeCurrentLineOfBusiness]="MW Commercial - DP EMEA"),
    "Upwork Reactive (EMEA)", supplier)
var LATAMUpworkManager = IF(AND('DfM-Cases'[Vendor]="Upwork",
    'DfM-Cases'[NativeEmployeeCurrentLineOfBusiness]="MW Commercial - DP LATAM"),
    "Upwork Reactive (LATAM)", supplier)
var NOAMUpworkManager = IF(AND('DfM-Cases'[Vendor]="Upwork",
    'DfM-Cases'[NativeEmployeeCurrentLineOfBusiness]="MW Commercial - DP NOAM"),
    "Upwork Reactive (NOAM)", supplier)
var ProactiveUpworkManager = IF(AND('DfM-Cases'[Vendor]="Upwork",
    AND(AND([NativeEmployeeCurrentLineOfBusiness]<>"MW Commercial - DP NOAM",
            [NativeEmployeeCurrentLineOfBusiness]<>"MW Commercial - DP LATAM"),
        [NativeEmployeeCurrentLineOfBusiness]<>"MW Commercial - DP EMEA")),
    "Upwork (Proactive)", supplier)

-- Gigmos region via manager lookup table
var EMEAGigmosManager = LOOKUPVALUE('TableSupplierManagersfor DfM'[Manager],
    [Manager Alias], 'DfM-Cases'[NativeTeamLineManager],
    'TableSupplierManagersfor DfM'[Supplier], "Gigmos (EMEA)")

-- Wicresoft per-city + LOB splits
var wicresoft = if(AND(supplier="Wicresoft-Beijing",
    [NativeEmployeeCurrentLineOfBusiness]="MW Commercial DP – APGC"),
    "Wicresoft-Beijing (APGC)",
    IF(AND(supplier="Wicresoft-Beijing",
        [NativeEmployeeCurrentLineOfBusiness]="MW Commercial DP - INDIA"),
        "Wicresoft-Beijing (INDIA)", /* ...similar for Shanghai, Wuxi... */ supplier))

-- Microsoft site preservation
var microsoft = if(AND(AND(AND(CONTAINSSTRING(supplier,"Microsoft"),
    supplier<>"Microsoft-Lisbon"), supplier<>"Microsoft-Cairo"),
    supplier<>"Microsoft-Bucharest"), "Microsoft", supplier)

-- Step 3: Priority cascade (first match wins)
var supplier1 = if(accenture=1, "Accenture-Other",
    if(ProactiveUpworkManager="Upwork (Proactive)", "Upwork (Proactive)",
    if(NOAMUpworkManager="Upwork Reactive (NOAM)", "Upwork Reactive (NOAM)",
    if(EMEAUpworkManager="Upwork Reactive (EMEA)", "Upwork Reactive (EMEA)",
    if(ISBLANK(EMEAGigmosManager)=FALSE(), "Gigmos (EMEA)",
    /* ...wicresoft, microsoft, teknowledge checks... */ supplier)))))

-- Step 4: Gigmos catchall
var supplier2 = if(LEFT(supplier1,5)="Gigmo",
    if(supplier1="Gigmos (EMEA)", supplier1, "Gigmos- Home Solutions"), supplier1)

-- Step 5: Internal MW override
var supplier3 = if(AND(OR(ISBLANK(supplier2),
    OR(LEFT([SupplierName],7)="CSS M365", LEFT(supplier2,9)="Microsoft")),
    [InternalMW]=1),
    "Microsoft - Modern Work Professional", supplier2)

-- Step 6: Final legacy name substitutions
return TRIM(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(
    SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(SUBSTITUTE(supplier3,
    "Convergys","Concentrix"), "CSS M365","Microsoft"), "Gigmo Solutions","Gigmos"),
    "Upworks","Upwork"), "Microsoft Other","Microsoft"), "GiG","Upwork (EMEA)"),
    "Korea",""), "Ntt Communications","NTT"), "Inc",""))
```
</details>


---

### 2. Technology Classification

#### Why These Exist

Every ticket has a `SAPPath` (Support Area Path) — a hierarchical string like `"Office Products/Teams/Teams Meetings/Audio Issues"`. The report needs to group these into meaningful product categories for analysis. The source data's `ProductFamily` and `Technology` fields are unreliable (often "Unknown"), so the model re-derives technology from the SAP path using a long priority-matched IF chain. This is done at two levels:

- **`Technology (Calc)`** — fine-grained product (e.g. "Copilot for Teams", "Exchange", "Commerce")
- **`Technology Groups`** — rolled-up category for summary views (e.g. "Exchange & Outlook", "Copilot")

#### Dependency Chain

```
Source: SAPPath, ProductFamily, ProductName, OriginatingSystem, SupportAreaName
  │
  └──► [Technology (Calc)]              — fine-grained product from SAP path
          │
          ├──► [Technology Groups]       — rolled-up bucket (8 groups + Other)
          ├──► [IsCommerce]             — TRUE if Technology (Calc) = "Commerce"
          ├──► [Technology Group]        — (same as Technology Groups, duplicate column)
          └──► used by: LOB logic, page filters, CBR page, all tech breakdowns
```

#### Reference Table — Technology (Calc)

The column is a **priority-matched IF chain** — first match wins. Here is the evaluation order:

| Priority | Output Value | Matches SAPPath Containing | Example SAPPath |
|----------|-------------|---------------------------|-----------------|
| 1 | Copilot for Teams | "Copilot for Teams", "Copilot for Whiteboard", "Copilot for Teams Admin Center" | `Teams/Copilot for Teams/Meeting Issues` |
| 2 | Copilot for Exchange | "Copilot for Outlook on the web", "Copilot for Exchange Admin Center" | `Exchange/Copilot for Outlook on the web` |
| 3 | Copilot for Outlook | "Copilot for Outlook" | `Exchange/Copilot for Outlook/Summarize` |
| 4 | Copilot for Office | "Copilot for Excel", "Copilot for Forms", "Copilot for Loop", "Copilot for Microsoft365.com", "Copilot for OneNote", "Copilot in Microsoft365.com", "Copilot for PowerPoint", "Copilot for Word", "Microsoft 365 Copilot app", "Copilot Actions", "Copilot Pages and Notebooks" | `Office Products/Copilot for Word/...` |
| 5 | Copilot for Sharepoint | "Copilot for M365 Chat", "Copilot for OneDrive", "Copilot for SharePoint", "Copilot for Stream", "Copilot for Syntex", "Semantic Index for Copilot", "Copilot (formerly BCE)", "Copilot for SharePoint Admin Center", "Microsoft 365 Copilot Chat" | `SharePoint/Copilot for SharePoint/...` |
| 6 | Copilot for M365AC | "Copilot for Microsoft 365 Admin Center", "Copilot Reporting" | `Microsoft 365/Copilot for Microsoft 365 Admin Center` |
| 7 | Copilot Graph | "Copilot for Microsoft 365 Extensibility" | `Microsoft 365/Copilot for Microsoft 365 Extensibility` |
| 8 | Copilot Other | ProductFamily="Microsoft 365" AND SAPPath contains "Copilot" (catch-all for new Copilot SAPs not yet in priorities 1-7) | `Microsoft 365/Something/Copilot New Feature` |
| 9 | Other | Exact match on generic O365 paths: "Office Products/Office 365/Office 365/Other", "Office Products/RiskOps", etc. (12 specific paths) | `Office Products/Office 365/Office 365/Concierge` |
| 10 | Commerce | "Microsoft 365/Subscription and Billing for Business", "M365 Enterprise Commerce" | `Microsoft 365/Subscription and Billing for Business` |
| 11 | Other (Azure identity) | Azure identity paths (PIM, RBAC) that shouldn't go to Identity | `Azure/Role Based Access Control...` |
| 12 | Azure | "Azure/Microsoft Entra Governance...Privileged Identity Management" | (rare, specific Azure PIM path) |
| 13 | MDO | "Security/Microsoft Defender for Office" | `Security/Microsoft Defender for Office 365/...` |
| 14 | Graph | "Office Products/Microsoft Graph", Graph API SDK paths | `Office Products/Microsoft Graph/Users` |
| 15 | Microsoft 365 Lighthouse | "Office Products/Microsoft 365 Lighthouse" | `Office Products/Microsoft 365 Lighthouse/...` |
| 16 | Exchange | "21Vianet Exchange Online", "Exchange/Exchange Online/Outlook on the web / OWA" | `Office Products/21Vianet Exchange Online` |
| 17 | Microsoft Intune | "Mobile Device Mgmt for O365", "21Vianet Intune related" | `Office Products/Mobile Device Mgmt for O365` |
| 18 | Teams | "21Vianet Teams" | `Office Products/21Vianet Teams` |
| 19-26 | SharePoint, Outlook, Viva Engage, Viva Connections, Viva Topics, OneDrive, Yammer, etc. | Various "Office Products/..." and "Microsoft Viva/..." patterns | (see DAX) |
| 27 | CloudPC | "Windows 365/Windows 365" | `Windows 365/Windows 365/...` |
| 28 | Identity | "Identity Management", "User and Domain Management", "Authentication and Access", "AADConnect", "Entra ID Connect" | `Microsoft 365/Authentication and Access/...` |
| 29 | Security_Compliance | "Microsoft Purview Compliance", "Microsoft Defender for Office 365", "O365 Security & Compliance Center" | `Office Products/Microsoft Purview Compliance` |
| 30 | Fallback | Uses ProductName, ProductFamily, or source Technology field | If nothing above matched |



<details>
<summary><b>Full DAX — Technology (Calc)</b></summary>


```dax
-- Priority 1-8: Copilot categories (first match wins)
if((CONTAINSSTRING([SAPPath],"Copilot for Teams")
    || CONTAINSSTRING([SAPPath],"Copilot for Whiteboard")
    || CONTAINSSTRING([SAPPath],"Copilot for Teams Admin Center")),
  "Copilot for Teams",

if((CONTAINSSTRING([SAPPath],"Copilot for Outlook on the web")
    || CONTAINSSTRING([SAPPath],"Copilot for Exchange Admin Center"))=TRUE(),
  "Copilot for Exchange",

if(CONTAINSSTRING([SAPPath],"Copilot for Outlook"), "Copilot for Outlook",

if((CONTAINSSTRING([SAPPath],"Copilot for Excel")
    || CONTAINSSTRING([SAPPath],"Copilot for Forms")
    || CONTAINSSTRING([SAPPath],"Copilot for Loop")
    || CONTAINSSTRING([SAPPath],"Copilot for Microsoft365.com")
    || CONTAINSSTRING([SAPPath],"Copilot for OneNote")
    || CONTAINSSTRING([SAPPath],"Copilot in Microsoft365.com")
    || CONTAINSSTRING([SAPPath],"Copilot for PowerPoint")
    || CONTAINSSTRING([SAPPath],"Copilot for Word")
    || CONTAINSSTRING([SAPPath],"Microsoft 365 Copilot app")
    || CONTAINSSTRING([SAPPath],"Copilot Actions")
    || CONTAINSSTRING([SAPPath],"Copilot Pages and Notebooks"))=TRUE(),
  "Copilot for Office",

if((CONTAINSSTRING([SAPPath],"Copilot for M365 Chat")
    || CONTAINSSTRING([SAPPath],"Copilot for OneDrive")
    || CONTAINSSTRING([SAPPath],"Copilot for SharePoint")
    || CONTAINSSTRING([SAPPath],"Copilot for Stream")
    || CONTAINSSTRING([SAPPath],"Copilot for Syntex")
    || CONTAINSSTRING([SAPPath],"Semantic Index for Copilot")
    || CONTAINSSTRING([SAPPath],"Copilot (formerly BCE)")
    || CONTAINSSTRING([SAPPath],"Copilot for SharePoint Admin Center")
    || CONTAINSSTRING([SAPPath],"Microsoft 365 Copilot Chat"))=TRUE(),
  "Copilot for Sharepoint",

if((CONTAINSSTRING([SAPPath],"Copilot for Microsoft 365 Admin Center")
    || CONTAINSSTRING([SAPPath],"Copilot Reporting"))=TRUE(),
  "Copilot for M365AC",

if(CONTAINSSTRING([SAPPath],"Copilot for Microsoft 365 Extensibility")=TRUE(),
  "Copilot Graph",

if(AND([ProductFamily]="Microsoft 365", CONTAINSSTRING([SAPPath],"Copilot")),
  "Copilot Other",

-- Priority 9: Generic O365 → "Other"
if(OR(OR(OR(/* ...12 specific "Other" paths... */
    [SAPPath]="Office Products/Office 365/Office 365/Other",
    [SAPPath]="Office Products/Office 365"),
    [SAPPath]="Office Products/RiskOps"),
    [SAPPath]="Office Products/Office LTSC"),
  "Other",

-- Priority 10: Commerce
IF(CONTAINSSTRING([SAPPath],"Microsoft 365/Subscription and Billing for Business")=TRUE(),
  "Commerce",

-- Priority 11-12: Azure identity exclusions
IF(CONTAINSSTRING([SAPPath],"Azure/Azure Load Testing/Identity Management")=TRUE(), "Other",
IF(CONTAINSSTRING([SAPPath],"Azure/Microsoft Entra Governance...Privileged Identity Management")=TRUE(), "Azure",

-- Priority 13: MDO
IF(CONTAINSSTRING([SAPPath],"Security/Microsoft Defender for Office")=TRUE(), "MDO",

-- Priority 14+: Product-specific matches
IF(SEARCH("Office Products/Microsoft Graph", [SAPPath], 1, -1) <> -1, "Graph",
IF(SEARCH("Office Products/Microsoft 365 Lighthouse", [SAPPath], 1, -1) <> -1, "Microsoft 365 Lighthouse",
IF(SEARCH("Office Products/21Vianet Exchange Online", [SAPPath], 1, -1) <> -1, "Exchange",
/* ... 20+ more product-specific IF branches ... */

-- Final fallback: use source ProductFamily or ProductName
[ProductFamily]
)))))))))))))))))))))))))))))))))))
```
</details>


#### Reference Table — Technology Groups

`Technology Groups` rolls up `Technology (Calc)` into 10 buckets. The mapping is straightforward:

| Technology Group | Includes These `Technology (Calc)` Values | DAX Pattern |
|-----------------|------------------------------------------|-------------|
| **Copilot** | Any value containing "Copilot" | `CONTAINSSTRING([Technology (Calc)], "Copilot")` |
| **Exchange & Outlook** | Exchange, Outlook, Microsoft Bookings | Direct equality checks |
| **Teams & Skype** | Teams, Skype, Teams_Skype, Microsoft Whiteboard | Direct equality checks |
| **SharePoint & OneDrive & Viva Engage & Delve & Project** | SharePoint, OneDrive, Delve, Project, Yammer, Viva Engage, Viva Connections, Viva Topics, Stream, Mover | Direct equality checks |
| **Security & Identity & Data Protection** | Security, Security_Compliance, Identity, DataProtection, Data Protection, MDO | Direct equality checks |
| **Intune & Cloud PC** | Microsoft Intune, Intune, CloudPC, Windows 365 | Direct equality checks |
| **Commerce & Philanthropies** | Commerce, Microsoft Philanthropies | Direct equality checks |
| **Office & Forms** | Visio, Office Products, Office, Forms | Direct equality checks |
| **MicroVolumes** | Flow, Graph, EDUMSStream, Microsoft Education, Power Apps, PowerBI, CRM, M365Lighthouse, Viva, MicroVolumes | Catch-all for low-volume products |
| **Other** | Everything not matched above | Default fallback |



<details>
<summary><b>Full DAX — Technology Groups</b></summary>


```DAX
Technology Groups = 
IF (
    OR ( [Technology (Calc)] = "Exchange", [Technology (Calc)] = "Outlook" ),
    "Exchange & Outlook",

    -- Copilot 
    if(CONTAINSSTRING('DfM-Cases'[Technology (Calc)],"Copilot"),"Copilot",
--If technology calc is Microsoft Bookings THEN Exchange & Outlook 

IF('DfM-Cases'[Technology (Calc)]="Microsoft Bookings","Exchange & Outlook",
--If technology calc is Microsoft Whiteboard THEN Teams & Skype
IF('DfM-Cases'[Technology (Calc)]="Microsoft Whiteboard","Teams & Skype",

    IF (
        OR (
            [Technology (Calc)] = "Windows 365",
            OR (
                [Technology (Calc)] = "Microsoft Intune",
                OR ( [Technology (Calc)] = "Intune", [Technology (Calc)] = "CloudPC" )
            )
        ),
        "Intune & Cloud PC",
        IF (
            or(( [Technology (Calc)] = "Commerce" ),[Technology (Calc)]="Microsoft Philanthropies"),
            "Commerce & Philanthropies",
            IF (
                OR (
                    [Technology (Calc)] = "Teams_Skype",
                    OR ( [Technology (Calc)] = "Teams", [Technology (Calc)] = "Skype" )
                ),
                "Teams & Skype",
                IF (
                    OR(OR (
                        [Technology (Calc)] = "Security",
                        OR (
                            [Technology (Calc)] = "Security_Compliance",
                            or(OR ( [Technology (Calc)] = "DataProtection", [Technology (Calc)] = "Identity" ),'DfM-Cases'[Technology (Calc)]="Data Protection")
                        )
                    ),'DfM-Cases'[Technology (Calc)]="MDO"),
                    "Security & Identity & Data Protection",
                    --if(or([Technology (Calc)]="Security_Compliance", [Technology (Calc)]="Identity"),"Security & Identity",
                    --if([Technology (Calc)]="DataProtection","DataProtection",
                    IF (
                        or('DfM-Cases'[Technology (Calc)]="Viva Engage",or('DfM-Cases'[Technology (Calc)]="Viva Connections",or('DfM-Cases'[Technology (Calc)]="Viva Topics",or([Technology (Calc)] = "Stream",OR (
                            [Technology (calc)] = "Mover",
                            OR (
                                [Technology (Calc)] = "Delve",
                                OR (
                                    [Technology (Calc)] = "Project",
                                    OR (
                                        [Technology (Calc)] = "Yammer",
                                        OR (
                                            [Technology (Calc)] = "SharePoint",
                                            OR ( [Technology (Calc)] = "OneDrive", [Technology (Calc)] = "Yammer" ) 
                                        )
                                    )
                                )
                            )
                        ))))),
                        "SharePoint & OneDrive & Viva Engage & Delve & Project",
                        IF (
                            OR (
                                [Technology (Calc)] = "Visio",
                                OR (
                                    [Technology (Calc)] = "Office Products",
                                    OR ( [Technology (Calc)] = "Office", [Technology (Calc)] = "Forms" )
                                )
                            ),
                            "Office & Forms",
                            IF (
                                
                                        OR (
                                            [Technology (Calc)] = "Flow",
                                            OR (
                                                [Technology (Calc)] = "Graph",
                                                OR (
                                                    [Technology (Calc)] = "EDUMSStream",
                                                    OR (
                                                        [Technology (Calc)] = "Microsoft Education",
                                                        OR (
                                                            [Technology (Calc)] = "Power Apps",
                                                            OR (
                                                                [Technology (Calc)] = "PowerBI",
                                                                OR (
                                                                    [Technology (Calc)] = "CRM",
                                                                    OR (
                                                                        [Technology (Calc)] = "M365Lighthouse",
                                                                       OR (
                                                                        [Technology (Calc)] = "Viva",
                                                                             [Technology (Calc)] = "MicroVolumes" )
                                                                        )
                                                                    
                                                                )
                                                            )
                                                        )
                                                    )
                                                )
                                            )
                                        )
                                    
                                ,
                                "MicroVolumes",
                                "Other"
                            )
                        )
                    )
                )
            )
        )
    )
))))

```
</details>


---

### 3. Ticket Classification (LOB, Partner, Enterprise, etc.)

#### Why These Exist

The report needs to segment tickets into "Lines of Business" (LOB) so managers can compare performance across contract types. But LOB isn't in the source data — it's derived from a **priority cascade** of flags, each of which is itself a calculated column. Understanding this chain is critical because if a ticket matches "Concierge", it won't show as "Enterprise" even if it also qualifies.

#### Dependency Chain

```
Source: PlanningCategory, ServiceOfferingLevel1, IsPartner, Critsits, SAPPath, Concierge
  │
  ├──► [isPremier]         — "Yes" if PlanningCategory contains "CSS"
  ├──► [is Partner (calc)] — "Yes" if IsPartner="Yes"/"true" OR (IsPartnerSkill AND not Concierge)
  ├──► [Critsits (calc)]   — "Yes" if Critsits="Yes"/"true"
  ├──► [IsCloudPC]         — "Yes" if SAPPath contains "Windows 365/Windows 365"
  ├──► [IsIntune]          — "Yes" if Intune field = "Intune" AND not Concierge
  ├──► [IsEnterprise]      — "Yes" if: not Concierge, not Intune, not Partner, Broad Commercial/Unknown SOL1
  │
  └──► [LOB]               — priority cascade using ALL of the above
          │
          ├──► used by: CBR page, AmplifyUDP Export, LOB-level filters
          │
          └──► [PlanningCategoryBusiness (Updated)] — overrides "Unknown" PCB using SAPPath keywords
```

#### Reference Table

| Column | DAX | Example | Why It Exists |
|--------|-----|---------|---------------|
| **`isPremier`** | `if(CONTAINSSTRING('DfM-Cases'[PlanningCategory], "CSS"), "Yes", "No")` | PlanningCategory="CSS M365" → "Yes" | Flags CSS/Premier support tier tickets |
| **`is Partner (calc)`** | `if(OR([IsPartner]="Yes", [IsPartner]="true"), "Yes", if(AND([IsPartnerSkill]="Yes", [ConciergeReqID]="Not Concierge SupportAreas"), "Yes", "No"))` | IsPartner="true" → "Yes" | Identifies partner channel tickets |
| **`Critsits (calc)`** | `if(OR([Critsits]="Yes", [Critsits]="true"), "Yes", "No")` | Critsits="Yes" → "Yes" | Normalizes boolean from source |
| **`IsCloudPC`** | `IF(CONTAINSSTRING([SAPPath], "Windows 365/Windows 365"), "Yes", "No")` | SAPPath="Windows 365/Windows 365/Cloud PC Setup" → "Yes" | Flags Cloud PC tickets for separate LOB tracking |
| **`IsIntune`** | `if(AND([Intune]="Intune", [Concierge]=BLANK()), "Yes", "No")` | Intune field="Intune", no Concierge → "Yes" | Flags Intune tickets (but not if also Concierge) |
| **`IsEnterprise`** | `if(AND(AND(AND(AND(OR([Enterprise]="Enterprise", ISBLANK([Enterprise])), [Concierge]=BLANK()), OR([ServiceOfferingLevel1]="Broad Commercial", [ServiceOfferingLevel1]="Unknown")), [Is Partner (calc)]="No"), [IsIntune]="No"), "Yes", "No")` | Broad Commercial, not partner, not intune, not concierge → "Yes" | Identifies enterprise commercial tickets — the "default" LOB |
| **`LOB`** | Priority cascade — see below | Concierge agent → "Concierge"; Intune ticket → "Intune"; Enterprise ticket → "Enterprise"; PlanningCategory="SMB O365" → "SMB O365" | **The primary LOB segmentation** — determines which business line "owns" the ticket |
| **`PlanningCategoryBusiness (Updated)`** | If PlanningCategoryBusiness="Unknown", checks SAPPath for keywords (Windows 365, Skype, SharePoint, Exchange, Teams, Office, Project, OneDrive) → "Core - CSS Modern Work SBU". Also forces this for Upwork (EMEA) and specific SAP paths. | PCB="Unknown" + SAPPath contains "Teams" → "Core - CSS Modern Work SBU" | Fixes missing business category assignments |



<details>
<summary><b>Full DAX — LOB</b></summary>


```dax
IF (
    'DfM-Cases'[Concierge] = "Concierge", "Concierge",
    IF (
        'DfM-Cases'[IsIntune] = "Yes", "Intune",
        if('DfM-Cases'[IsCloudPC] = "Yes", "CloudPC",
            IF (
                'DfM-Cases'[IsEnterprise] = "Yes", "Enterprise",
                IF (
                    'DfM-Cases'[Is Partner (calc)] = "Yes", "Partner",
                    IF (
                        'DfM-Cases'[isPremier] = "Yes", "Premier",
                        'DfM-Cases'[PlanningCategory]
                    )
                )
            )
        )
    )
)
```
</details>


---

### 4. Agent Identity & Privacy

#### Why These Exist

The report shows agent-level details (email, manager) for vendor coaching — but **Microsoft internal agents must be masked** for privacy. The model uses a chain of columns to determine if an agent is internal, and if so, replaces their email with "Internal Agent" throughout.

#### Dependency Chain

```
Source: SupplierName, AgentEmail, NativeAgentMIDEmail, NativeEmployeeAlias
  │
  ├──► [Internal Or External]        — "Internal" if SupplierName contains "Microsoft"
  │       │
  │       ├──► [Agent Email]          — masked if internal
  │       ├──► [Native Agent Email]   — masked if internal; uses MID alias if available
  │       └──► [Mapping (agent)]      — "External" or actual email (for join logic)
  │
  ├──► [NativeAgentMidIsblank]       — helper: 1 if MID email is blank/empty
  │       └──► [NativeAgentMIDAlias]  — extracts alias from MID email (before @)
  │
  └──► [InternalMW]                  — 1 if alias found in InternalUsers table
```

#### Reference Table

| Column | DAX | Example | Why It Exists |
|--------|-----|---------|---------------|
| **`Internal Or External`** | `if(CONTAINSSTRING([SupplierName], "Microsoft"), "Internal", "External")` | "Microsoft-Lisbon" → "Internal" | Root privacy flag |
| **`Agent Email`** | `if([Internal Or External]="Internal", "Internal Agent", [AgentEmail])` | Internal → "Internal Agent"; External → "john@concentrix.com" | Masks internal agents on all visuals |
| **`Native Agent Email`** | `if([Internal Or External]="Internal", "Internal Agent", if([NativeAgentMidIsblank]=0, [NativeAgentMIDAlias], [NativeEmployeeAlias]))` | External, MID available → "v-jdoe"; External, no MID → alias from source | Preferred agent identifier for external agents |
| **`NativeAgentMidIsblank`** | `if(ISBLANK([NativeAgentMIDEmail]), 1, if([NativeAgentMIDEmail]="", 1, 0))` | MID email is blank → 1 | Helper to decide which alias to use |
| **`NativeAgentMIDAlias`** | Finds the latest ticket for the same AgentEmail that has a non-blank MID, then extracts the alias (text before @). Falls back to current row's MID email. | MID email "v-jdoe@microsoft.com" → "v-jdoe" | Resolves agent alias from MID system, backfilling from other tickets if current row is blank |
| **`InternalMW`** | `if(ISBLANK(LOOKUPVALUE(InternalUsers[EmployeeEmail], InternalUsers[EmployeeEmail], TRIM([NativeEmployeeAlias]))), 0, 1)` | Alias in InternalUsers → 1 | Identifies MW professionals for Supplier Name (Calc) override |

---

### 5. Time, SLA & Ticket Lifecycle

#### Why These Exist

The core performance metrics — CWT, IR, DTC, FDR, FWR — all depend on correctly calculated time columns. Several source fields need correction (idle-suppress overrides, Rave exclusions), and some metrics need to be computed at the row level before they can be aggregated by measures.

#### Dependency Chain

```
Source: CreateDateTime, AcknowledgeDateTime, CompletedDateTime, ClosedDateTime,
        InitialResponseTime, IsIRMet, FDRState, FWRState, IsReopen, BugURL
  │
  ├──► [CompleteDateCalc]           — corrected completion date (idle-suppress override)
  │       ├──► [Ticket age (Days)]   — days from create to completion (or today if open)
  │       └──► [Case Status calc]    — corrected case status
  │
  ├──► [Ack to Contact]             — minutes from acknowledge to first contact (non-Rave only)
  ├──► [TimeToAssignment (hours)]   — hours from create to acknowledge
  ├──► [Created Hour]               — hour of day (UTC) for hourly analysis
  ├──► [CreateDate (cal)]           — date-only version of CreateDateTime
  ├──► [ResolutionTime]             — NETWORKDAYS from create to close
  ├──► [HasSurvey]                  — 1 if ticket has any survey data
  ├──► [Is Reopen (calc)]           — normalized boolean from "true"/"Yes" variants
  └──► [IsBug]                      — 1 if BugURL is not blank or "No"
```

#### Reference Table

| Column | DAX | Example | Why It Exists |
|--------|-----|---------|---------------|
| **`CompleteDateCalc`** | `if(ISBLANK([CompletedDateTime]), if(ISBLANK(LOOKUPVALUE(IdleSuppressTickets[ClosedDateTime], IdleSuppressTickets[SRNumber], [TicketNumber])), [CompletedDateTime], LOOKUPVALUE(IdleSuppressTickets[ClosedDateTime], ...)), [CompletedDateTime])` | CompletedDateTime is blank but IdleSuppressTickets has a date → uses that date | **Critical correction**: some tickets are closed via idle-suppress but the main source doesn't have their CompletedDateTime. This column patches it from a secondary table. |
| **`Ack to Contact`** | `if(AND(AND(ISBLANK([AcknowledgeDateTime])=FALSE(), ISBLANK([InitialResponseTime])=FALSE()), [OriginatingSystem]<>"Rave"), DATEDIFF([AcknowledgeDateTime], [InitialResponseTime], MINUTE), BLANK())` | Ack=10:00, IRT=10:15, not Rave → 15 minutes | Time from assignment acknowledgment to first customer contact. Rave tickets excluded because they don't have reliable ack/IRT timestamps. |
| **`TimeToAssignment (hours)`** | `if([AcknowledgeDateTime]=BLANK(), -1, DATEDIFF([CreateDateTime], [AcknowledgeDateTime], HOUR))` | Created 9:00, Acked 11:00 → 2; never acked → -1 | How long the ticket sat in queue before being picked up |
| **`Ticket age (Days)`** | `if([CompleteDateCalc]=BLANK(), DATEDIFF([CreateDateTime], TODAY(), DAY), DATEDIFF([CreateDateTime], [CompleteDateCalc], DAY))` | Created Jan 1, completed Jan 5 → 4; still open Mar 23 → 82 | Used on "All Volume" tables to show how old each ticket is |
| **`Case Status calc`** | `if(ISBLANK([CompletedDateTime]), if(ISBLANK(LOOKUPVALUE(IdleSuppressTickets[ServiceRequestState], ...)), [Case Status], LOOKUPVALUE(...)), [Case Status])` | Same idle-suppress correction but for status text | Patches case status for idle-suppressed tickets |
| **`Created Hour`** | `HOUR([CreateDateTime])` | Created at 14:30 UTC → 14 | For the CWT-by-hour-of-day pivot on the DfM CWT page |
| **`CreateDate (cal)`** | `DATE(YEAR([CreateDateTime]), MONTH([CreateDateTime]), DAY([CreateDateTime]))` | 2026-01-15 14:30:00 → 2026-01-15 | Date-only column for daily aggregation |
| **`HasSurvey`** | `if(OR(OR(ISBLANK([SurveyIsResolved])=FALSE(), ISBLANK([SurveyRating])=FALSE()), ISBLANK([SurveyDate])=FALSE()), 1, 0)` | Ticket has a SurveyRating → 1; no survey data → 0 | Used by %SRR measure: SRR = tickets with HasSurvey=1 / total tickets |
| **`SurveyRating`** | `LOOKUPVALUE(Surveys[Rating], Surveys[ServiceRequestNumber], [ServiceRequestNumber], Surveys[PrimarySurvey], 1)` | Ticket has a primary survey with Rating=4 → 4 | Pulls the primary survey rating onto the cases table |
| **`Is Reopen (calc)`** | `if(OR([IsReopen]="true", [IsReopen]="Yes"), TRUE(), FALSE())` | IsReopen="true" → TRUE | Normalizes inconsistent boolean format from source |
| **`IsBug`** | `if(OR([BugURL]="No", ISBLANK([BugURL])), 0, 1)` | BugURL="https://..." → 1; "No" → 0 | Flags tickets that had a bug filed |

---

### 6. Survey Columns (Surveys Table)

#### Why These Exist

A single ticket can have **multiple surveys** (voice, incident, portal). The model needs to pick a "primary" survey for metrics (so you don't double-count), classify ratings into top/mid/bottom boxes, and calculate age buckets for analysis.

#### Dependency Chain

```
Source: Rating, CVR, Verbatim, SurveyDate, ServiceRequestNumber, SupplierName
  │
  ├──► [HasRating]        — 1 if Rating is not blank
  ├──► [HasCVR]           — 1 if CVR is not blank
  ├──► [HasVerbatim]      — 1 if Verbatim is not blank
  │       │
  │       └──► [Flag Answers] = HasCVR + HasRating + HasVerbatim (0-3 score)
  │               │
  │               └──► [PrimarySurvey]  — dedup: 1 = this is the primary survey for this ticket
  │
  ├──► [TB1], [MB1], [BB] — rating bucket flags
  ├──► [IsDSAT]           — 1 if rating 1 or 2
  ├──► [CountOfSurveys]   — 1 if has any useful data
  ├──► [Multiple Surveys] — count of surveys for same SR number
  ├──► [AgeBucket1]       — age bucket from create to close
  │
  ├──► [Vendor], [Supplier Name (Calc)], [Technology (Calc)], [Technology Groups]
  │       — same classification logic as DfM-Cases, duplicated on Surveys table
  │
  └──► [Survey NativeAgent] — masked agent email (same Internal/External logic)
```

#### Reference Table

| Column | DAX | Example | Why It Exists |
|--------|-----|---------|---------------|
| **`TB1`** | `if([Rating]=5, 1, 0)` | Rating=5 → 1 | Top Box: highest satisfaction |
| **`MB1`** | `if(OR([Rating]=3, [Rating]=4), 1, 0)` | Rating=3 → 1 | Mid Box: neutral satisfaction |
| **`BB`** | `if(OR([Rating]=1, [Rating]=2), 1, 0)` | Rating=1 → 1 | Bottom Box: dissatisfied |
| **`IsDSAT`** | `if(OR([Rating]=1, [Rating]=2), 1, 0)` | Rating=2 → 1 | Same as BB; used for %DSAT measure |
| **`HasRating`** | `if(ISBLANK([Rating]), 0, 1)` | Rating=4 → 1; blank → 0 | Counts surveys with valid ratings |
| **`HasCVR`** | `if(ISBLANK([CVR]), 0, 1)` | CVR=1 → 1 | Counts surveys with customer verbatim |
| **`HasVerbatim`** | `if(ISBLANK([Verbatim]), 0, 1)` | Verbatim text present → 1 | Part of Flag Answers score |
| **`Flag Answers`** | `[HasCVR] + [HasRating] + [HasVerbatim]` | Has rating + verbatim → 2 | "Richness" score: surveys with more data get priority in dedup |
| **`Multiple Surveys`** | `COUNTROWS(FILTER('Surveys', [ServiceRequestNumber]=EARLIER([ServiceRequestNumber])))` | 3 surveys for SR1234 → 3 on each row | Lets analysts spot multi-survey tickets |
| **`PrimarySurvey`** | Ranks by Flag Answers score (highest wins), then by SurveyDate (latest wins). Returns 1 for the winning survey, -1 for duplicates. | SR1234 has 3 surveys; the one with most data and latest date gets PrimarySurvey=1 | **Critical for dedup**: all LOOKUPVALUE joins from DfM-Cases to Surveys filter on PrimarySurvey=1 |
| **`AgeBucket1`** | `var age = DATEDIFF([SRCreationDateTime], [ClosedDateTime (Survey)], DAY)` then bucketed: <1, 2-3, 4-7, 8-14, 15-30, 31-60, 61-90, >90 | Created Jan 1, closed Jan 3 → "b.2 to 3" | Segment surveys by how long the ticket was open when closed |
| **`CountOfSurveys`** | `if(OR([HasRating]=1, [HasCVR]=1), 1, 0)` | Has rating → 1; blanks for both → 0 | Counts "useful" surveys (has at least rating or CVR) |

---

### 7. Chat & Failed Chat Detection

#### Why These Exist

The chat support channel has a specific failure mode: a ticket is created via chat, but the chat session itself fails (no agent engages). These "failed chats" create tickets with no matching record in the DfMChat table. The model detects these and also looks for **potential duplicate tickets** — cases where a failed chat customer immediately creates another ticket.

#### Dependency Chain

```
Source: OriginalSupportChannel, InitialResponseQueue, ServiceRequestNumber, TenantId, CreateDateTime
  │
  ├──► [ChatEligible]              — "Yes" if SAPPath is in Chat Pilot SAP-Theme lookup
  │
  ├──► [FailedChat]                — "FailedChat" if chat ticket with no DfMChat record
  │       │
  │       ├──► [FailedChatWithDuplicate] — 1 if failed AND same tenant has potential duplicates
  │       │
  │       └──► [Potential Duplicate]     — count of failed chats from same tenant within ±1 day
  │               (computed on NON-failed tickets, pointing back at failed ones)
```

#### Reference Table

| Column | DAX | Example | Why It Exists |
|--------|-----|---------|---------------|
| **`ChatEligible`** | `IF(NOT(ISBLANK(LOOKUPVALUE('Chat Pilot SAP-Theme'[ChatPilotSAP], 'Chat Pilot SAP-Theme'[ChatPilotSAP], [SAPPath]))), "Yes", "No")` | SAPPath in chat pilot list → "Yes" | Identifies tickets whose technology is eligible for chat support |
| **`FailedChat`** | `If(AND(AND(ISBLANK(LOOKUPVALUE(DfMChat[ChatSR], DfMChat[ChatSR], [ServiceRequestNumber])), [OriginalSupportChannel]="Chat"), [InitialResponseQueue]="Universal M365 chat case manual pick"), "FailedChat", "NA")` | Chat ticket, no DfMChat match, universal queue → "FailedChat" | Detects chat sessions that failed before agent engagement |
| **`FailedChatWithDuplicate`** | `if([FailedChat]="FailedChat", if(COUNTROWS(FILTER('DfM-Cases', AND([Potential Duplicate]>=1, [TenantId]=EARLIER([TenantId]))))>=1, 1, 0), 0)` | Failed chat where same tenant also has a potential duplicate → 1 | Flags failed chats that likely caused the customer to re-create a ticket |
| **`Potential Duplicate`** | `if(AND(AND([FailedChat]="NA", ISBLANK([TenantId])=FALSE()), AND([TenantId]<>"00000000-...", LEN(TRIM([TenantId]))<>0)), COUNTROWS(FILTER('DfM-Cases', AND(AND(AND([FailedChat]="FailedChat", [TenantId]=EARLIER([TenantId])), DATEDIFF([CreateDateTime], EARLIER([CreateDateTime]), DAY)>=0), DATEDIFF([CreateDateTime], EARLIER([CreateDateTime]), DAY)<=1))), BLANK())` | Normal ticket, same tenant had a failed chat yesterday → 1 | On non-failed tickets: counts how many failed chats from the same tenant preceded this ticket within 1 day |

---

### 8. Collaboration / Escalation Flags

#### Why These Exist

When a delivery partner can't resolve a ticket alone, they create a **collaboration task** — either escalating to another vendor (L1) or to Microsoft internal (L2). These flags let the report track escalation rates and cross-vendor handoffs. They're computed by looking up each ticket's ServiceRequestNumber in the DfM-Collaboration table.

#### Reference Table

| Column | DAX | Example | Why It Exists |
|--------|-----|---------|---------------|
| **`HasCollab`** | `if(ISBLANK(LOOKUPVALUE('DfM-Collaboration'[TicketNumber], 'DfM-Collaboration'[TicketNumber], [ServiceRequestNumber]))=FALSE(), 1, 0)` | Ticket has a collab task → 1; no collab → 0 | "Does this ticket have any escalation?" — shown in All Volume tables |
| **`HasCollabL1`** | `if(COUNTROWS(FILTER('DfM-Collaboration', AND([TicketNumber]=EARLIER([ServiceRequestNumber]), [EscalationVendor]<>"Microsoft")))>0, 1, 0)` only if HasCollab=1 | Escalated to Concentrix → 1 | Vendor-to-vendor escalation (L1) |
| **`HasCollabL2`** | `if(COUNTROWS(FILTER('DfM-Collaboration', AND([TicketNumber]=EARLIER([ServiceRequestNumber]), [EscalationVendor]="Microsoft")))>0, 1, 0)` | Escalated to Microsoft → 1 | Escalation to Microsoft internal (L2) — more severe |

---

### 9. Copilot Detection (Special Filter)

#### Why It Exists

The `CoPilotFilter` column provides an alternative way to find Copilot tickets beyond just SAP path — it also checks ticket titles via the `Missing CoPilot Cases` lookup table. This catches tickets that should be Copilot but have a non-Copilot SAP path.

| Column | DAX | Example | Why It Exists |
|--------|-----|---------|---------------|
| **`CoPilotFilter`** | `var cp1 = if(AND(SEARCH("copilot", LOWER([SAPPath]), 1, -1)=-1, SEARCH("copilot", LOWER([PesProductName]), 1, -1)=-1), "No", "Yes")` then checks `Missing CoPilot cases` table. Returns: "CoPilotSAP", "CoPilot Title", "CoPilotSAP & Title", or "No" | SAP has "Copilot" → "CoPilotSAP"; title match only → "CoPilot Title" | Comprehensive Copilot ticket detection using both SAP path and title keyword matching |

---

## How to Use This Report — Common Workflows

### Workflow 1: Daily Vendor Performance Check
1. **DfM Volumes** → Check created/completed volumes and CWT metrics for your vendor/site
2. **DfM CWT** → If CWT targets are being missed, identify which hours, channels, or technologies are problematic
3. **DfM Surveys** → Check SSAT/DSAT for your team

### Workflow 2: Agent Coaching
1. **PTAs** → Review individual agent trending (%IR, %SRR, %FWCR, %Escalated, SSAT)
2. **DfM Volumes (Agent Details)** → Drill into specific agent's ticket volumes and CWT
3. **DfM Surveys** → "Survey Details" table to find verbatim feedback for specific agents

### Workflow 3: Escalation Analysis
1. **DfM Collaborations** → TicketVendor → EscalationVendor matrix to see who escalates to whom
2. **DfM Collaborations** → Technology comparison: Collab Technology vs Ticket Technology
3. **DfM Volumes** → Use `HasCollab` column in "All Volume" to identify tickets with collaborations

### Workflow 4: Chat Health Monitoring
1. **Chat Volume** → "Chats & Cases metrics" for volume, DTC, FDR, wait minutes
2. **Failed Chat** → Monitor failed chat rate and duplicate tickets
3. **Chat Volume** → "Chat vs Non-Chat" comparison to compare CWT across channels

### Workflow 5: Data Export
1. **AmplifyUDP Export** → "All Volume" (cases), "All Surveys", and Collaboration tables for downstream consumption

---

## Common Troubleshooting Scenarios

### Scenario 1: Missing Tickets
- **Check report-level filters:** InvalidTicket must be 0; Vendor must not be "Microsoft"
- **Check date range:** CreateDateTime filter limits to ~100 days
- **Check `Is Modern Work Professional`:** If agent's LOB doesn't contain "MW Commercial", they won't show as MW professional

### Scenario 2: Vendor Name Doesn't Match Expected
- **Go to "Supplier Name" page** → Filtered to `Suppliername mismatch = 1`
- **Check** the `Vendor` vs `Supplier Name (Calc)` vs source fields: NativeSupplierName, SupplierName
- **Root cause:** Usually a new supplier name variant not yet handled in the DAX classification tree

### Scenario 3: CWT Looks Wrong
- **Verify the CWT variant:** "Create to contact" uses `CWT` column; "Ack to contact" uses `Ack to Contact` column
- **Check for blanks:** CWT measures exclude blank CWT values from both numerator and denominator
- **Check Rave tickets:** `Ack to Contact` returns BLANK for OriginatingSystem="Rave"

### Scenario 4: Survey Metrics Don't Match Agent Expectations
- **Check `PrimarySurvey`:** Only surveys with PrimarySurvey=1 are used for LOOKUPVALUE joins
- **Check `Multiple Surveys`:** If >1, only the primary survey counts
- **Check `InvalidTicket`:** Survey must have InvalidTicket=0

### Scenario 5: Technology Classification Seems Wrong
- **Check SAPPath** on the "All Volume" table in the relevant page
- **Technology (Calc)** is derived from SAPPath with priority matching — the first match wins
- **"Other" catchall:** Many generic Office 365 paths land in "Other"

### Scenario 6: Duplicate/Failed Chats
- **Go to "Failed Chat" page** → Check "Failed Chats with potential duplicates"
- **Failed chat criteria:** No DfMChat record + OriginalSupportChannel="Chat" + specific initial queue
- **Duplicates:** Same TenantId, created within 1 day of a failed chat

---

## Key Metrics Quick Reference

| Metric | How Measured | Which Page(s) |
|--------|-------------|----------------|
| Created Volume | `COUNT(TicketNumber)` by CreateDateTime | DfM Volumes, DfM Volumes (Agent Details), Volume Technology SAP |
| Completed Volume | `COUNT(TicketNumber)` by CompletedDateTime/CompleteDateCalc | DfM Volumes, Volume Technology SAP |
| % CWT <10min | Distinct SRs with CWT<=10 / Distinct SRs with CWT not blank | DfM Volumes, DfM Volumes (Agent Details), DfM CWT |
| % CWT <60min | Same with <=60 | DfM Volumes, DfM Volumes (Agent Details), DfM CWT |
| % IRMet | SRs with IsIRMet="Met" / SRs with Met or Missed | DfM Volumes, DfM CWT |
| DTC(75) | 75th percentile of DaysToClose | DfM Volumes, Volume Technology SAP, CBR |
| %SRR | SRs with HasSurvey=1 / All SRs | DfM Volumes, Volume Technology SAP |
| % FDR | SRs with FDRState=1 / All SRs | Volume Technology SAP, CBR |
| % FWR | SRs with FWRState=1 / All SRs | DfM Volumes, Volume Technology SAP |
| Avg Rating | `AVG(Surveys[Rating])` | DfM Surveys |
| % DSAT | Rating IN {1,2} / Rating not blank | DfM Surveys |
| Avg SSAT | `AVG(DPEmployeeResults[SSAT])` | PTAs |
| % Escalated | Escalated / Tickets | PTAs |
| Total Chats | `DISTINCTCOUNT(ChatID)` | Chat Volume |
| Customer Engaged Rate | Engaged / Total * 100 | Chat Volume |
| Wait Minutes | `AVG(WaitSeconds)/60` | Chat Volume |

---

# Appendices  Technical Deep-Dives

---

## Appendix A  Infrastructure Reference

### Dataflow Registry

All dataflows live in **Workspace: MSS DnA COE Production** (`403be4e3-3c5f-46d2-ae47-c11a6664cf05`).

| # | Dataflow ID | Entity | Feeds Table(s) |
|---|-------------|--------|----------------|
| 1 | `6bdb4305-6298-496c-aee0-d47943105883` | `Append` | DfM-Cases |
| 2 | `83fa625f-7a24-4bdc-b2f1-3b0e6381a00f` | `Surveys` | Surveys |
| 3 | `9c826c7f-a6aa-49ca-9ba6-3fcf81605720` | `DfM Collaborations Commercial` | DfM-Collaboration |
| 4 | `5dad08f6-5e64-40f8-a765-7d6ccb9ff1c9` | `MW Professional (Internal People)` | InternalUsers |
| 5 | `79159320-3d38-4bba-8aa9-650858f71b37` | `Append` | UsersToDeliveryPartnersMapping, UsersToDeliveryPartnersMapping DPs |
| 6 | `e01a8ee0-7a44-4c3c-9d3d-8ce8a25a6821` | `DfM Chat` | DfMChat |
| 7 | `2f3665cb-aecf-4689-8f8c-2a0e9cc3083f` | `OCV Data` | OCV |
| 8 | `f79cabe2-37e0-4bce-9297-6391c2f464a1` | `DfM-Cases` | *(intermediate)* — consumed by Dataflow 1. Runs the Commercial SQL for DfM-Cases. |

### Source Databases

The dataflow connects to two backend SQL databases:

| Database Type | Server | Database Name | Purpose |
|--------------|--------|---------------|---------|
| **Commercial** | `udpsqlprod.database.windows.net` | `UDPCommercial` | Production data warehouse — primary source for DfM tickets, surveys, collaborations |
| **NRT (Near Real-Time)** | `udpdatamartNRT.database.windows.net` | `UDPCommercial_NRT` | Near real-time data feeds — supplements Commercial with latest open tickets & unassigned collaborations |

### Query Parameters

Key M code parameters used across dataflow queries:

| Parameter | Value | Purpose |
|-----------|-------|---------|
| **Days** | `-100` | Look-back window for Commercial queries (last 100 days) |
| **DaysNRT** | (varies) | Look-back window for NRT queries |
| **EndDate** | `GETUTCDATE()` | Current UTC timestamp — used as upper date boundary in SQL WHERE clauses |


---

## Appendix B  M Code (Semantic Model  Dataflow Connections)


<details>
  <summary><b>Appendix B  M Code (Semantic Model  Dataflow Connections)</b></summary>





<details>
<summary><b>DfM-Cases — Dataflow 1</b></summary>


```m
let
    Source = PowerPlatform.Dataflows(null),
    Workspaces = Source{[Id="Workspaces"]}[Data],
    #"403be4e3-3c5f-46d2-ae47-c11a6664cf05" = Workspaces{[workspaceId="403be4e3-3c5f-46d2-ae47-c11a6664cf05"]}[Data],
    #"6bdb4305-6298-496c-aee0-d47943105883" = #"403be4e3-3c5f-46d2-ae47-c11a6664cf05"{[dataflowId="6bdb4305-6298-496c-aee0-d47943105883"]}[Data],
    Append_ = #"6bdb4305-6298-496c-aee0-d47943105883"{[entity="Append",version=""]}[Data],
    #"Renamed Columns" = Table.RenameColumns(Append_,{{"createdatetime", "CreateDateTime"}})
in
    #"Renamed Columns"
```
</details>



<details>
<summary><b>Surveys — Dataflow 2</b></summary>


```m
let
    Source = PowerPlatform.Dataflows(null),
    Workspaces = Source{[Id="Workspaces"]}[Data],
    #"403be4e3-3c5f-46d2-ae47-c11a6664cf05" = Workspaces{[workspaceId="403be4e3-3c5f-46d2-ae47-c11a6664cf05"]}[Data],
    #"83fa625f-7a24-4bdc-b2f1-3b0e6381a00f" = #"403be4e3-3c5f-46d2-ae47-c11a6664cf05"{[dataflowId="83fa625f-7a24-4bdc-b2f1-3b0e6381a00f"]}[Data],
    Surveys_ = #"83fa625f-7a24-4bdc-b2f1-3b0e6381a00f"{[entity="Surveys",version=""]}[Data],
    #"Changed Type" = Table.TransformColumnTypes(Surveys_,{{"OwnerEmployeeKey", type text}, {"EmployeeKey", type text}})
in
    #"Changed Type"
```
</details>



<details>
<summary><b>DfM-Collaboration — Dataflow 3</b></summary>


```m
let
    Source = PowerPlatform.Dataflows(null),
    Workspaces = Source{[Id="Workspaces"]}[Data],
    #"403be4e3-3c5f-46d2-ae47-c11a6664cf05" = Workspaces{[workspaceId="403be4e3-3c5f-46d2-ae47-c11a6664cf05"]}[Data],
    #"9c826c7f-a6aa-49ca-9ba6-3fcf81605720" = #"403be4e3-3c5f-46d2-ae47-c11a6664cf05"{[dataflowId="9c826c7f-a6aa-49ca-9ba6-3fcf81605720"]}[Data],
    #"DfM Collaborations Commercial_" = #"9c826c7f-a6aa-49ca-9ba6-3fcf81605720"{[entity="DfM Collaborations Commercial",version=""]}[Data]
in
    #"DfM Collaborations Commercial_"
```
Full upstream SQL available in: [`1. Collaboration/DfM Collaborations Commercial.m`](../1.%20Collaboration/DfM%20Collaborations%20Commercial.m) and [`1. Collaboration/DfM Collaborations NRT (LatestData).m`](../1.%20Collaboration/DfM%20Collaborations%20NRT%20(LatestData).m)
</details>




<details>
<summary><b>InternalUsers — Dataflow 4</b></summary>


```m
let
    Source = PowerPlatform.Dataflows(null),
    Workspaces = Source{[Id="Workspaces"]}[Data],
    #"403be4e3-3c5f-46d2-ae47-c11a6664cf05" = Workspaces{[workspaceId="403be4e3-3c5f-46d2-ae47-c11a6664cf05"]}[Data],
    #"5dad08f6-5e64-40f8-a765-7d6ccb9ff1c9" = #"403be4e3-3c5f-46d2-ae47-c11a6664cf05"{[dataflowId="5dad08f6-5e64-40f8-a765-7d6ccb9ff1c9"]}[Data],
    #"MW Professional (Internal People)_" = #"5dad08f6-5e64-40f8-a765-7d6ccb9ff1c9"{[entity="MW Professional (Internal People)",version=""]}[Data],
    #"Filtered Rows" = Table.SelectRows(#"MW Professional (Internal People)_", each [EMployeeEmail] <> "Unknown")
in
    #"Filtered Rows"
```
</details>



<details>
<summary><b>UsersToDeliveryPartnersMapping — Dataflow 5</b></summary>


```m
let
    Source = PowerPlatform.Dataflows(null),
    Workspaces = Source{[Id="Workspaces"]}[Data],
    #"403be4e3-3c5f-46d2-ae47-c11a6664cf05" = Workspaces{[workspaceId="403be4e3-3c5f-46d2-ae47-c11a6664cf05"]}[Data],
    #"79159320-3d38-4bba-8aa9-650858f71b37" = #"403be4e3-3c5f-46d2-ae47-c11a6664cf05"{[dataflowId="79159320-3d38-4bba-8aa9-650858f71b37"]}[Data],
    Append_ = #"79159320-3d38-4bba-8aa9-650858f71b37"{[entity="Append",version=""]}[Data],
    #"Replaced Value1" = Table.ReplaceValue(Append_,"Accenture","Avanade",Replacer.ReplaceText,{"Supplier Company (New)"}),
    #"Filtered Rows" = Table.SelectRows(#"Replaced Value1", each ([#"Supplier Company (New)"] = "Microsoft")),
    #"Appended Query" = Table.Combine({#"Filtered Rows", TableExternalRow})
in
    #"Appended Query"
```

> **Key logic:** Loads entity `Append` from dataflow, renames "Accenture" → "Avanade", filters to Microsoft-only rows, then appends `TableExternalRow` (hardcoded constant table).
</details>



<details>
<summary><b>UsersToDeliveryPartnersMapping DPs — Dataflow 5</b></summary>


```m
let
    Source = PowerPlatform.Dataflows(null),
    Workspaces = Source{[Id="Workspaces"]}[Data],
    #"403be4e3-3c5f-46d2-ae47-c11a6664cf05" = Workspaces{[workspaceId="403be4e3-3c5f-46d2-ae47-c11a6664cf05"]}[Data],
    #"79159320-3d38-4bba-8aa9-650858f71b37" = #"403be4e3-3c5f-46d2-ae47-c11a6664cf05"{[dataflowId="79159320-3d38-4bba-8aa9-650858f71b37"]}[Data],
    UsersToDeliveryPartnersMapping_ = #"79159320-3d38-4bba-8aa9-650858f71b37"{[entity="Append",version=""]}[Data],
    #"Filtered Rows" = Table.SelectRows(UsersToDeliveryPartnersMapping_, each not Text.StartsWith([#"Supplier Company (New)"], "Microsoft")),
    #"Replaced Value1" = Table.ReplaceValue(#"Filtered Rows","Accenture","Avanade",Replacer.ReplaceText,{"Supplier Company (New)"})
in
    #"Replaced Value1"
```

> **Key logic:** Same dataflow entity as above, but filters to **non-Microsoft** rows (delivery partners only), then renames "Accenture" → "Avanade".
</details>



<details>
<summary><b>DfMChat — Dataflow 6</b></summary>


```m
let
    Source = PowerPlatform.Dataflows(null),
    Workspaces = Source{[Id="Workspaces"]}[Data],
    #"403be4e3-3c5f-46d2-ae47-c11a6664cf05" = Workspaces{[workspaceId="403be4e3-3c5f-46d2-ae47-c11a6664cf05"]}[Data],
    #"e01a8ee0-7a44-4c3c-9d3d-8ce8a25a6821" = #"403be4e3-3c5f-46d2-ae47-c11a6664cf05"{[dataflowId="e01a8ee0-7a44-4c3c-9d3d-8ce8a25a6821"]}[Data],
    #"DfM Chat_" = #"e01a8ee0-7a44-4c3c-9d3d-8ce8a25a6821"{[entity="DfM Chat",version=""]}[Data],
    #"Changed Type1" = Table.TransformColumnTypes(#"DfM Chat_",{{"factIncidentID", type text}}),
    #"Changed Type" = Table.TransformColumnTypes(#"Changed Type1",{{"CsatScore", Int64.Type}})
in
    #"Changed Type"
```
</details>



<details>
<summary><b>OCV — Dataflow 7</b></summary>


```m
let
    Source = PowerPlatform.Dataflows(null),
    Workspaces = Source{[Id="Workspaces"]}[Data],
    #"403be4e3-3c5f-46d2-ae47-c11a6664cf05" = Workspaces{[workspaceId="403be4e3-3c5f-46d2-ae47-c11a6664cf05"]}[Data],
    #"2f3665cb-aecf-4689-8f8c-2a0e9cc3083f" = #"403be4e3-3c5f-46d2-ae47-c11a6664cf05"{[dataflowId="2f3665cb-aecf-4689-8f8c-2a0e9cc3083f"]}[Data],
    #"OCV Data_" = #"2f3665cb-aecf-4689-8f8c-2a0e9cc3083f"{[entity="OCV Data",version=""]}[Data],
    #"Changed Type" = Table.TransformColumnTypes(#"OCV Data_",{{"TicketNumber", type text}}),
    #"Added Custom" = Table.AddColumn(#"Changed Type", "Report Refresh ocv", each DateTime.LocalNow())
in
    #"Added Custom"
```
</details>



<details>
<summary><b>TopTens — SharePoint List</b></summary>


```m
let
    Source = SharePoint.Tables("https://microsoftapc.sharepoint.com/teams/MWBCGlobalTechCommunity", [ApiVersion = 15]),
    #"86cad159-a629-407f-9221-5178eb04c1c4" = Source{[Id="86cad159-a629-407f-9221-5178eb04c1c4"]}[Items],
    #"Expanded PromptLibrary" = Table.ExpandRecordColumn(#"86cad159-a629-407f-9221-5178eb04c1c4", "PromptLibrary", {"Description", "Url"}, {"PromptLibrary.Description", "PromptLibrary.Url"}),
    #"Renamed Columns4" = Table.RenameColumns(#"Expanded PromptLibrary",{{"ID", "ID.1"}})
in
    #"Renamed Columns4"
```
</details>



<details>
<summary><b>Missing CoPilot Cases — SharePoint CSV</b></summary>


```m
let
    Source = Table.FromColumns({Lines.FromBinary(Web.Contents("https://microsoft.sharepoint.com/teams/o365bcconcierge/Files%20for%20Reporting/CoPilot2.csv"), null, null, 1252)}),
    #"Promoted Headers" = Table.PromoteHeaders(Source, [PromoteAllScalars=true])
in
    #"Promoted Headers"
```
</details>



<details>
<summary><b>TableExternalRow — Fixed/Hardcoded Table</b></summary>


```m
let
    Source = Table.FromRows(Json.Document(Binary.Decompress(Binary.FromText("i45Wcq0oSS3KS8xR0kFmhublJhZnp6YAmSAUGwsA", BinaryEncoding.Base64), Compression.Deflate)), let _t = ((type nullable text) meta [Serialized.Text = true]) in type table [#"Supplier Company (new)" = _t, #"Email Alias" = _t, Masked = _t, Alias = _t, ManagerEmail = _t]),
    #"Changed Type" = Table.TransformColumnTypes(Source,{{"Supplier Company (new)", type text}, {"Email Alias", type text}, {"Masked", type text}, {"Alias", type text}, {"ManagerEmail", type text}}),
    #"Renamed Columns" = Table.RenameColumns(#"Changed Type",{{"Supplier Company (new)", "Supplier Company (New)"}})
in
    #"Renamed Columns"
```

> **Note:** Data is embedded as a compressed Base64 blob — this is a single-row constant table used as a catch-all entry appended to `UsersToDeliveryPartnersMapping`.
</details>



<details>
  <summary><b>DfM-Collaboration — Upstream Dataflow SQL</b></summary>

The semantic model connects to dataflow entity `DfM Collaborations Commercial`. Inside that dataflow, the entity is built from 3 sub-queries combining SQL sources:

- **Commercial:** `udpsqlprod.database.windows.net` / `UDPCommercial` — uses `Days=-100` parameter
- **NRT:** `udpdatamartNRT.database.windows.net` / `UDPCommercial_NRT` — uses `DaysNRT` parameter
- **Combined:** `Table.Combine({Commercial, Open NRT, Unassigned NRT})`

Full upstream SQL available in: [`1. Collaboration/`](../1.%20Collaboration/)
</details>


</details>

----------------------------------------------------------------------------------------------

## Appendix C  Upstream Dataflow SQL Logic

### Upstream Dataflow SQL Logic

This section documents the SQL queries running **inside** each Power Platform Dataflow — the layer between the Azure SQL warehouse and the semantic model. If you need to understand why a column has a certain value, trace it back here.

> **How to read this section:** Each dataflow starts with a business summary explaining *what* the data is and *why* it matters. Key columns and business logic are called out. Technical details (JOIN trees, WHERE clauses, CTEs) are in collapsible blocks — open them when you need to debug or modify a query.

---


<details>
<summary><b>Dataflow 1 — DfM-Cases (6bdb4305)</b></summary>

**What it does:** Builds the **main ticket table** — every support ticket (service request) in the DfM program with ~150 columns covering the full ticket lifecycle. This is the backbone of the report; every page except Surveys and Chat uses this data.

**How data flows:**

```
UDPCommercial (100-day history)  ──► Intermediate Dataflow f79cabe2 ──► "DfM-Cases" entity
                                                                            │
UDPCommercial_NRT (last 2 days) ────────────────────────────────────► NRT query
                                                                            │
                                                              Table.Combine + dedup
                                                              by ServiceRequestNumber
                                                                            │
                                                                     ▼ "Append" entity
                                                              (consumed by semantic model)
```

**Key columns produced by the SQL:**

| Column Group | Key Columns | Business Purpose |
|-------------|------------|------------------|
| **Ticket identity** | `ServiceRequestNumber`, `TicketNumber`, `CreateDateTime`, `AcknowledgeDateTime`, `CompletedDateTime`, `ClosedDateTime` | Unique ticket ID + full lifecycle timestamps |
| **Agent & vendor** | `AgentEmail`, `SupplierName`, `NativeSupplierName`, `CurrentManager`, `NativeEmployeeAlias`, `NativeAgentMIDEmail` | Who owns the ticket and which vendor they work for. `SupplierName` comes from `vwDimEmployeeCompany.CompanySiteName` (e.g. "Concentrix-Manila") |
| **Technology routing** | `SAPPath`, `ProductFamily`, `ProductName`, `Technology Group`, `Technology` | What product the ticket is about. `SAPPath` is the hierarchical path; Technology columns come from `vwDimPESProduct` |
| **Performance metrics** | `CWT` (Customer Wait Time in minutes), `DaysToClose`, `IsIRMet` (Met/Missed/Unknown), `FDRState`, `FWRState` | SLA and resolution metrics — these feed the DAX measures on the report |
| **Ticket classification** | `PlanningCategory`, `PlanningCategoryBusiness`, `SupportAreaName`, `Concierge`, `Enterprise`, `Intune`, `IsPartnerSkill` | Business categorization flags — computed in SQL from `SupportAreaName` patterns |
| **Data quality** | `InvalidTicket`, `IsTestCase`, `IsCubeFlag`, `IsPurged` | Test/junk ticket detection using tenant name pattern matching (contoso, mstest, etc.) |
| **Email activity** | `LastCustomerEmailDateTime`, `LastAgentEmailDateTime`, `CPC (working)` | Last communication timestamps and "Customer-Pending Close" working days — used for idle detection |

**Business logic in the SQL (not in DAX):**
- **Concierge/Enterprise/Intune flags** are derived from `SupportAreaName` patterns directly in the SQL WHERE clause
- **InvalidTicket** is computed by checking if `IsCubeFlag=1` AND the tenant name doesn't match test patterns (contoso, mstest, etc.)
- **CWT** in Commercial is calculated as `DATEDIFF(minute, CreatedTime, InitialResponseTime)`; in NRT it uses a pre-calculated `SRTimetoInitialResponse` field
- **IR status** is remapped in Commercial: `Yes` → `Met`, `No` → `Missed`; NRT uses the raw `IRStatus` field
- **CPC (working)** computes business-day idle time using NETWORKDAYS logic (excludes weekends)


<details>
<summary><b>Commercial SQL — FROM & JOIN Tree</b></summary>

```
vwDimSupportServiceRequestDetail A (main SR detail)         ← ticket attributes, M365 flag, SR type
  LEFT JOIN vwFactSupportServiceRequest B                   ← SR fact: dates, keys, metrics, complexity
    ON A.ServiceRequestNumber = B.ServiceRequestNumber
  LEFT JOIN vwDimPlanningCategory P                         ← planning category (MW SBU classification)
    ON P.PlanningCategoryKey = B.PlanningCategoryKey
    ↓ CTE "Tickets" output ↓
  LEFT JOIN vwDimM365SRExtendedAttributes m365              ← M365-specific attributes
  LEFT JOIN vwFactServiceRequestTransfer (CTE: Transfers)   ← transfer counts, reopen counts
  LEFT JOIN vwFactServiceRequestInteraction (CTE: EmailEvents) ← last email timestamps
  LEFT JOIN vwDimServiceRequestCustomerDetail cd            ← tenant/customer name (InvalidTicket calc)
  LEFT JOIN vwDimSupportArea sa                             ← support area name → Concierge/Enterprise flags
  LEFT JOIN vwDimQueue q3, q1                               ← current + initial response queues
  LEFT JOIN vwDimProductMaster pm                           ← Technology Group, Technology columns
  LEFT JOIN vwDimLanguage g                                 ← ticket language
  LEFT JOIN vwDimGeography geo                              ← customer region, country, area
  LEFT JOIN vwDimSupportAreaPath sap                        ← SAPPath, ProductFamily, ProductName
  LEFT JOIN vwDimServiceOfferingMaster so1                  ← service offering hierarchy
  LEFT JOIN vwDimPESProduct pes                             ← PES product (CommercialProductLevel2/3)
  LEFT JOIN vwDimTenant tn                                  ← tenant name, seat counts, created date
  LEFT JOIN vwDimEmployeeSecure c1                          ← current owner: email, manager, LOB
  LEFT JOIN vwDimEmployeeCompany ec                         ← owner's company → SupplierName
  LEFT JOIN vwBridgeNativeAgentEmployeeSecure br            ← native agent alias, LOB, MID email
  LEFT JOIN vwDimGeography dg                               ← delivery region/area (agent location)
```


</details>

<details>
<summary><b>Commercial SQL — WHERE Clause (Business Filters)</b></summary>

```sql
WHERE
  -- 1. DATA SOURCE: DfM tickets only
  a.DataSourceKey = 203                             -- 203 = DfM, 9 = Rave, 4 = legacy

  -- 2. DATA QUALITY: Exclude purged/anonymized records
  AND a.IsPurged <> 'Yes'                           -- GDPR-purged records excluded

  -- 3. REQUEST TYPE: Only real customer incidents
  AND (a.ServiceRequestType IN ('Incident', 'Non-Incident', 'AzurePortalIntune', 'Intune Photocopy')
       OR a.ServiceRequestType IS NULL)

  -- 4. MODERN WORK SCOPE: M365 flag OR MW planning categories
  AND (a.IsM365SR = 1
       OR PlanningCategoryBusiness IN (
           'Core - CSS Modern Work SBU',
           'Core - CSS SCIM SBU',
           'Core - CSS MSS SBU'))

  -- 5. DATE RANGE: Closed within 100 days OR still open
  AND (CAST(a.ClosedDateTime AS Date) >= DATEADD(DAY, @days, @startdate)
       OR a.ClosedDateTime IS NULL)
```

**Filter Logic Explained:**

| Filter | Why It Exists |
|--------|--------------|
| `DataSourceKey = 203` | Restricts to DfM pipeline tickets only (excludes Rave=9 and legacy=4) |
| `IsPurged <> 'Yes'` | GDPR compliance — purged customer data must be excluded |
| `ServiceRequestType IN (...)` | Only actual customer issues — excludes advisory, training, internal requests |
| `IsM365SR = 1` | Catches all M365-flagged tickets regardless of planning category |
| `PlanningCategoryBusiness IN (3 SBUs)` | Catches MW/SCIM/MSS tickets even if M365 flag is missing |
| `ClosedDateTime >= -100 days` | 100-day lookback balances data volume vs history — configurable via `Days` parameter |
| `ClosedDateTime IS NULL` | Open/in-progress tickets always appear regardless of when they were created |


</details>

<details>
<summary><b>Key Calculated Columns in the SQL SELECT</b></summary>

```sql
-- CWT: Customer Wait Time (minutes from creation to initial response)
DATEDIFF(minute, tk.CreatedTime, tk.InitialResponseTime) AS CWT

-- IR Status: Remapped from Yes/No to Met/Missed for report consistency
IsIRMet = CASE WHEN IsIRMet='Yes' THEN 'Met' WHEN IsIRMet='No' THEN 'Missed' ELSE 'Unknown' END

-- Concierge flag: Derived from SupportAreaName patterns
CASE WHEN sa.SupportAreaName LIKE 'Concierge%' OR sa.SupportAreaName LIKE 'IVR%'
     OR sa.SupportAreaName LIKE '%GiGDutch%' THEN 'Concierge' ELSE NULL END

-- Enterprise flag: DataProtection, Intune, OneCommercePilot (but not OnPrem)
CASE WHEN (sa.SupportAreaName LIKE '%Enterprise%' OR ...LIKE '%Intune%')
     AND sa.SupportAreaName NOT LIKE '%OnPrem%' THEN 'Enterprise' ELSE NULL END

-- InvalidTicket: Test/junk detection via IsCubeFlag + tenant name patterns
CASE WHEN IsCubeFlag=1 THEN 0
     WHEN TenantName LIKE '%contoso%' OR LIKE 'mstest_%' OR LIKE 'test' THEN 0
     ELSE 1 END

-- CPC (working): Business-day idle time (excludes Sat/Sun)
DATEDIFF(day, LastEmailDateTime, ClosedDateTime)
  - DATEDIFF(wk, ...) * 2       -- subtract weekends
  - (CASE Saturday...) - (CASE Sunday...)
```

| Property | Commercial (via Dataflow `f79cabe2`) | NRT (direct SQL in Dataflow 1) |
|----------|--------------------------------------|--------------------------------|
| **Server** | `udpsqlprod.database.windows.net` | `udpdatamartNRT.database.windows.net` |
| **Database** | `UDPCommercial` | `UDPCommercial_NRT` |
| **Lookback** | ~100 days (`Days` param) — closed OR still open | ~2 days — recently modified (`SRLastModifiedDateTime`) |
| **Main SR table** | `vwDimSupportServiceRequestDetail` + `vwFactSupportServiceRequest` | `vwFactSR` |
| **Employee table** | `vwDimEmployeeSecure` (GDPR-compliant) | `vwDimEmployee` |
| **Agent LOB source** | `vwBridgeNativeAgentEmployeeSecure` (bridge table) | `vwBridgeNativeAgentEmployee` |
| **CTEs** | `Tickets`, `Transfers`, `EmailEvents` | `SREVENTSummary`, `EmailEvents` |
| **CWT calculation** | `DATEDIFF(minute, CreatedTime, InitialResponseTime)` | `SRTimetoInitialResponse` (pre-calculated) |
| **IR status** | Remapped: Yes→Met, No→Missed, else Unknown | Raw `IRStatus` field |
| **InvalidTicket** | Computed from `IsCubeFlag` + tenant name pattern matching (contoso, mstest, etc.) | Same logic |
| **Idle (working)** | Set to `NULL` (not computed) | Computed with NETWORKDAYS logic |
| **Parameters** | `Days`, `EndDate` (injected via M string concatenation) | Hardcoded `@days=-2`, `@startDate=getutcdate()` |



</details>

<details>
<summary><b>Commercial — CTE Documentation</b></summary>

**Commercial — CTE Documentation ****CTE 1: Tickets** — Main ticket extraction with 3-table core join and WHERE filters

```
vwDimSupportServiceRequestDetail A (main)
  LEFT JOIN vwFactSupportServiceRequest B → SR fact (metrics, keys, dates)
  LEFT JOIN vwDimPlanningCategory P → Planning category classification
WHERE DataSourceKey=203 AND IsPurged<>'Yes'
  AND ServiceRequestType IN ('Incident','Non-Incident','AzurePortalIntune','Intune Photocopy')
  AND (IsM365SR=1 OR PlanningCategoryBusiness IN ('Core - CSS Modern Work SBU','Core - CSS SCIM SBU','Core - CSS MSS SBU'))
  AND (ClosedDateTime >= DATEADD(DAY, @days, @startdate) OR ClosedDateTime IS NULL)
```

**CTE 2: Transfers** — Aggregates transfer events per ticket

```sql
SELECT ServiceRequestNumber,
  COUNT(*) AS NoOfTransfers,
  SUM(IsPCYChange) AS SumOfPCYChanges,
  SUM(IsSaptransfer) AS SumOfSapTransfer,
  SUM(IsReOpen) AS SumOfReopens,
  SUM(isAgentTransfer) AS SumOfAgentTransfers,
  SUM(CASE WHEN TimeBetweenTransfer>24 THEN 1 ELSE 0 END) AS Over24Hours
FROM vwFactServiceRequestTransfer INNER JOIN Tickets
GROUP BY ServiceRequestNumber
```

**CTE 3: EmailEvents** — Last inbound/outbound email timestamps per ticket

```sql
SELECT SRNumber,
  MAX(CASE WHEN InteractionStatus='Received' THEN UpdatedTime END) AS LastCustomerEmailDateTime,
  MAX(CASE WHEN InteractionStatus='Sent' THEN UpdatedTime END) AS LastAgentEmailDateTime,
  MAX(UpdatedTime) AS LastEmailDateTime
FROM vwFactServiceRequestInteraction INNER JOIN Tickets
WHERE InteractionType='Email' AND InteractionStatus IN ('Received','Sent')
GROUP BY SRNumber
```

**Final SELECT** joins `Tickets` with 15+ dimension tables:

```
Tickets tk
  LEFT JOIN vwDimM365SRExtendedAttributes m365
  LEFT JOIN Transfers tr
  LEFT JOIN EmailEvents sre2
  LEFT JOIN vwDimServiceRequestCustomerDetail cd → Tenant/customer name (for InvalidTicket calc)
  LEFT JOIN vwDimSupportArea sa → Support area name (for Concierge/Enterprise/Intune flags)
  LEFT JOIN vwDimQueue q3, q1 → Current and InitialResponse queues
  LEFT JOIN vwDimProductMaster pm → Technology Group and Technology columns
  LEFT JOIN vwDimLanguage g → Ticket language
  LEFT JOIN vwDimGeography geo → Customer region and country
  LEFT JOIN vwDimSupportAreaPath sap → SAPPath, ProductFamily, ProductName
  LEFT JOIN vwDimServiceOfferingMaster so1 → Service offering hierarchy
  LEFT JOIN vwDimPESProduct pes → PES product (CommercialProductLevel2/3)
  LEFT JOIN vwDimTenant tn → Tenant name, seat counts
  LEFT JOIN vwDimEmployeeSecure c1 → Current owner agent info
  LEFT JOIN vwDimEmployeeCompany ec → Agent company/supplier name
  LEFT JOIN vwBridgeNativeAgentEmployeeSecure br → Native agent alias, LOB, MID email
  LEFT JOIN vwDimGeography dg → Delivery region/area
```


</details>

<details>
<summary><b>NRT — CTE Documentation</b></summary>

**NRT — CTE Documentation ****CTE 1: SREVENTSummary** — Aggregates SR events (transfer count, theme, initial owner, last email)

```sql
SELECT SRNumber,
  COUNT(DISTINCT SRTransferReason) AS NoOfTransfers,
  MAX(AutomatedSupportEnabled) AS Isautomatedsupporteneabled,
  MAX(Themename) AS Theme,
  MAX(AgentIdAssignedCount) AS SumOfAgentTransfers,
  MAX(CASE WHEN AgentIdAssignedCount=1 THEN AgentID END) AS InitialOwner,
  MAX(LastEmailInteractionCreatedDateTime) AS LastEmailDateTime
FROM vwsrevents WHERE CreatedDateTime >= DATEADD(DAY, @days, @startdate) AND IsM365SR=1
GROUP BY SRNumber
```

**CTE 2: EmailEvents** — Same pattern as Commercial but uses `vwEmailInteractionEvents` (NRT view)

**Final SELECT** joins `vwFactSR` with 14 dimension tables (similar to Commercial but using NRT view names):

```
vwFactSR A
  LEFT JOIN vwDimSRResponse B
  LEFT JOIN vwDimLanguage g, vwDimGeography geo, vwDimPlanningCategory P
  LEFT JOIN vwDimSupportAreaPath sap, vwDimSupportArea sa
  LEFT JOIN vwDimServiceOfferingMaster so1
  LEFT JOIN vwDimQueue q3, q1
  LEFT JOIN vwDimPESProduct pes
  LEFT JOIN vwDimEmployee c1 → (not Secure variant)
  LEFT JOIN vwDimEmployeeCompany ec
  LEFT JOIN vwDimSRCustomerDetail srcd
  LEFT JOIN vwDimTenant tn
  LEFT JOIN SREVENTSummary sre1, EmailEvents sre2
  LEFT JOIN vwBridgeNativeAgentEmployee br → (not Secure variant)
  LEFT JOIN vwDimGeography dg
  LEFT JOIN vwFactCritsitSR crt → CritSit status lookup
```


</details>

<details>
<summary><b>NRT vs Commercial — Key WHERE Clause Differences</b></summary>

**NRT vs Commercial — Key WHERE Clause Differences **


| Filter | Commercial | NRT |
|--------|-----------|-----|
| **DataSourceKey** | `= 203` | `= 203` |
| **Purge check** | `IsPurged <> 'Yes'` (string) | `IsPurged <> 1` (integer) |
| **MW scope** | `IsM365SR=1 OR PlanningCategoryBusiness IN (3 SBUs)` | Same |
| **Request types** | `'Incident','Non-Incident','AzurePortalIntune','Intune Photocopy'` + `NULL` | Same |
| **Date filter** | `ClosedDateTime >= -100 days OR ClosedDateTime IS NULL` | `SRLastModifiedDateTime >= -2 days` |
| **IsCubeFlag** | Not checked (commented out) | Not checked |
| **CritSit join** | None | `LEFT JOIN vwFactCritsitSR` for CritSit status |



</details>

<details>
<summary><b>Append Query — Merge Logic</b></summary>


```m
let
    Source = Table.Combine({NRT, #"DfM-Cases"}),
    #"Removed duplicates" = Table.Distinct(Source, {"ServiceRequestNumber"}),
    -- Type transforms for 16+ columns to ensure schema compatibility
    #"Transform columns" = Table.TransformColumnTypes(#"Removed duplicates", {
        {"PSFP", type text}, {"TicketNumber", type text}, {"CreateDate", type text},
        {"CompletedDate", type text}, {"Critsits", type text}, ...}),
    #"Replace errors" = Table.ReplaceErrorValues(..., {{"CurrentSeverity", null}}),
    #"Renamed columns" = Table.RenameColumns(..., {{"tenantname", "tenantname 1"}, {"tenantid", "tenantid 1"}})
in #"Renamed columns"
```
</details>

**Dedup:** `Table.Distinct` on `ServiceRequestNumber` — NRT rows are appended first, so if a ticket exists in both NRT and Commercial, the NRT version wins (first occurrence kept).


</details>

---


<details>
<summary><b>Dataflow 2 — Surveys (83fa625f)</b></summary>

**What it does:** Pulls **customer satisfaction survey data** linked to tickets. Each row is one survey response — a ticket can have multiple surveys (voice, incident, portal). The query enriches each survey with the agent who owned the survey, the agent who owned the ticket (they can differ), and classifies both into delivery regions.

**Why it's complex:** The SQL has 4 CTEs because it needs to:
1. Build a delivery region lookup (`orgs`) — hardcoded mapping of 50+ vendor sites to EMEA/INDIA/APAC/LATAM/NOAM
2. Deduplicate employees (`InternalAgent`) — one row per email, most recent effective date
3. Resolve manager emails (`ManagerInternalPeople`) — fallback chain when `EmployeeMapping` table has no manager
4. Join everything together (`Surveys`) — 25+ JOINs to get survey + ticket + agent + vendor + geography

**Key columns produced:**

| Column | Business Purpose |
|--------|------------------|
| `Rating`, `SSAT` (CSATScore), `CVR`, `Verbatim` | The actual survey data — satisfaction score, customer resolution, and free-text feedback |
| `SurveyDate` | Priority cascade: `CustomerFeedbackDateTime` → `SubmittedDateTime` → `ClosedDateTime` |
| `DeliveryRegion1` | Hardcoded CASE chain: maps each agent's `CompanySiteName` + `NativeTeamLineManager` + `NativeEmployeeCurrentLineOfBusiness` → EMEA/INDIA/APAC/LATAM/NOAM |
| `StaffingResourceType` | Regular→FTE, Vendor with IsCCO=No→Contractor, EmployeeKey=1→Unknown, else Outsourcer |
| `SupplierName` vs `TicketSupplierName` | Survey owner's vendor vs ticket owner's vendor — they can differ if the survey was reassigned |
| `CurrentManager` | Fallback: `EmployeeMapping.ManagerEmail` → `ManagerInternalPeople.ManagerEmail` |
| `InvalidTicket` | Same tenant-name pattern matching as DfM-Cases |

**Single database:** Commercial only — the SQL comment notes that NRT and Commercial survey data are identical.
**Lookback:** `Days` parameter (~100 days) on `ClosedDateTime` OR `CustomerFeedbackDateTime`.


<details>
<summary><b>Surveys SQL — FROM & JOIN Tree</b></summary>

```
vwFactSurvey s (main survey fact)                           ← one row per survey response
  LEFT JOIN vwDimLanguage sl                                ← ticket language
  LEFT JOIN vwDimSupportArea sa                             ← support area name
  LEFT JOIN vwDimSupportAreaPath sap                        ← SAP path, product info
  LEFT JOIN vwDimQueue q                                    ← queue name
  LEFT JOIN vwFactSupportServiceRequest sr                  ← SR fact → gets CurrentOwnerEmployeeKey
  LEFT JOIN vwDimSupportServiceRequestDetail sd             ← SR detail: ClosedDateTime, IsReopen, CreatedTime
  LEFT JOIN vwDimEmployeeSecure em                          ← survey owner agent (conditional key — see note)
    ON em.EmployeeKey = CASE WHEN s.OwnerEmployeeKey=-1
                         THEN sr.CurrentOwnerEmployeeKey    ← fallback: if survey owner is -1, use SR owner
                         ELSE s.OwnerEmployeeKey END
  LEFT JOIN vwDimEmployeeMapping emp                        ← manager email resolution for survey owner
  LEFT JOIN vwDimEmployeeCompany ec                         ← survey owner's company/vendor → SupplierName
  LEFT JOIN orgs og (CTE)                                   ← delivery region lookup for survey owner
  LEFT JOIN vwDimPlanningCategory pcy                       ← planning category
  LEFT JOIN vwDimPESProduct pm                              ← Technology (CommercialProductLevel3Name)
  LEFT JOIN vwDimServiceOfferingMaster so1                  ← service offering hierarchy
  LEFT JOIN vwDimGeography g                                ← customer geography
  LEFT JOIN vwDimEmployeeStaffingResourceType esf           ← staffing type (for FTE/Contractor/Outsourcer)
  LEFT JOIN vwDimFunctionHierarchy fh                       ← function hierarchy (for IsCCO check)
  LEFT JOIN vwDimTenant t                                   ← tenant info (name, country, seat count)
  LEFT JOIN vwBridgeSRTpid TPID + vwDimCalc c              ← strategic account → PartnerTenantName
  LEFT JOIN vwDimEmployeeSecure em1                         ← ticket current owner (separate from survey owner)
  LEFT JOIN vwDimEmployeeMapping emp1                       ← ticket owner manager resolution
  LEFT JOIN vwDimEmployeeCompany ec1                        ← ticket owner company → TicketSupplierName
  LEFT JOIN orgs og1 (CTE)                                  ← delivery region for ticket owner
  LEFT JOIN ManagerInternalPeople mip (CTE)                 ← manager fallback (when EmployeeMapping has no data)
  LEFT JOIN vwBridgeNativeAgentEmployeeSecure b             ← survey owner native LOB/alias
  LEFT JOIN vwBridgeNativeAgentEmployeeSecure b1            ← ticket owner native LOB/alias
  LEFT JOIN vwDimServiceOfferingMaster som                  ← current SR service offering (may differ from survey)
```

> **Note:** The survey owner and ticket owner are resolved separately (two sets of JOINs: `em`/`ec`/`og` for survey, `em1`/`ec1`/`og1` for ticket). This is because the agent who owns the survey may not be the agent who owns the ticket (e.g., after reassignment).


</details>

<details>
<summary><b>Surveys SQL — WHERE Clause (Business Filters)</b></summary>

```sql
WHERE
  -- 1. DATA SOURCE: DfM + Rave + legacy
  (s.DataSourceKey = 203 OR s.DataSourceKey = 9 OR s.DataSourceKey = 4)

  -- 2. DATE RANGE: Surveys from closed tickets OR recent feedback
  AND (sd.ClosedDateTime >= DATEADD(DAY, @days, @EndDate)
       OR sd.ClosedDateTime IS NULL
       OR s.CustomerFeedbackDateTime >= DATEADD(DAY, @days, @EndDate)
       OR s.ClosedDateTime >= DATEADD(DAY, @days, @EndDate))

  -- 3. MUST HAVE OWNER: Skip orphan survey records
  AND s.OwnerEmployeeKey IS NOT NULL

  -- 4. REQUEST TYPE: Standard incident types
  AND sd.ServiceRequestType IN ('Incident', 'Non-Incident', 'AzurePortalIntune', 'Intune Photocopy')

  -- 5. MODERN WORK SCOPE: M365 flag OR MW SBUs OR partner queues
  AND (SR.IsM365SR = 1
       OR PlanningCategoryBusiness IN ('Core - CSS Modern Work SBU', 'Core - CSS SCIM SBU', 'Core - CSS MSS SBU')
       OR QueueName IN ('MSaaS PC Partner EMEA (NNE)', 'MSaas Global PC Partner EN', ...))
```

**Filter Logic Explained:**

| Filter | Why It Exists |
|--------|--------------|
| `DataSourceKey IN (203, 9, 4)` | Broader than DfM-Cases (which is 203 only) — surveys from Rave and legacy pipes are included |
| `ClosedDateTime OR CustomerFeedbackDateTime` | Catches surveys even if the ticket is still open but feedback was submitted recently |
| `OwnerEmployeeKey IS NOT NULL` | Skips orphan survey records with no assigned agent |
| `ServiceRequestType IN (...)` | Same standard incident types as DfM-Cases |
| MW SBUs + partner queues | Same MW scope; partner queues catch Partner Center tickets routed to specific queues |


</details>

<details>
<summary><b>Key Calculated Columns in the SQL + CTE Details</b></summary>

```sql
-- SurveyDate: Priority cascade (most reliable date first)
CASE WHEN s.CustomerFeedbackDateTime IS NOT NULL THEN s.CustomerFeedbackDateTime
     WHEN s.SubmittedDateTime IS NOT NULL THEN s.SubmittedDateTime
     WHEN s.ClosedDateTime IS NOT NULL THEN s.ClosedDateTime
     ELSE NULL END AS SurveyDate

-- DeliveryRegion1: Hardcoded site → region mapping (50+ sites)
CASE WHEN ec.CompanySiteName IN ('Concentrix-Cairo','Concentrix-La Coruna',...) THEN 'EMEA'
     WHEN ec.CompanySiteName IN ('Concentrix-Gurgaon','Mindtree-Hyderabad',...) THEN 'INDIA'
     WHEN ec.CompanySiteName IN ('Concentrix-Sapporo','Wicresoft-Shanghai',...) THEN 'APAC'
     -- Also uses NativeTeamLineManager aliases and NativeEmployeeCurrentLineOfBusiness
     ELSE 'Unknown' END

-- StaffingResourceType: Classifies agent employment type
CASE WHEN esf.StaffingResourceTypeCategory = 'Regular' THEN 'FTE'
     WHEN esf.StaffingResourceTypeCategory IN ('Vendor','Other') AND fh.IsCCO = 'No' THEN 'Contractor'
     WHEN em.EmployeeKey = 1 THEN 'Unknown'     -- EmployeeKey=1 = Unassigned
     ELSE 'Outsourcer' END

-- CurrentManager: Fallback chain for manager resolution
CASE WHEN emp.ManagerEmail IS NULL THEN mip.ManagerEmail    -- CTE fallback
     ELSE emp.ManagerEmail END
```

**CTE 1: orgs** — Builds a delivery region lookup from employee/company data

Maps each `EmployeeCompanyKey` to a delivery region using hardcoded site-to-region classification:
- EMEA: Concentrix-Cairo, Concentrix-La Coruna, Tek Experts-Lagos, Teleperformance-Athens, Upwork (EMEA), Gigmos (EMEA), Microsoft-Lisbon, etc.
- INDIA: Concentrix-Gurgaon, Concentrix-Pune, Mindtree-Hyderabad, Allyis-Bangalore, Avanade-Bangalore, etc.
- APAC: Concentrix-Quezon City, Wicresoft-Shanghai, Wicresoft-Wuxi, Relia-Yokohama, NTT-Tokyo, etc.
- LATAM: Concentrix-Managua, Teleperformance-Lisbon

**CTE 2: InternalAgent** — Deduplicates employees to get one row per email

```sql
ROW_NUMBER() OVER (PARTITION BY EmployeeEmail ORDER BY EffectiveDateTime DESC) AS Ern
WHERE IsCurrent='Yes' ... WHERE ERN=1
```

**CTE 3: ManagerInternalPeople** — Resolves manager email from `ManagerID`

Joins `InternalAgent` → `vwDimEmployeeSecure` on `ManagerID = EmployeeID` to get `ManagerEmail` and `SkipManagerID`.

**CTE 4: Surveys** — Main survey extraction with 25+ LEFT JOINs

Notable logic in SELECT:
- **SurveyDate priority:** `CustomerFeedbackDateTime` → `SubmittedDateTime` → `ClosedDateTime`
- **DeliveryRegion1:** Hardcoded CASE chain mapping `CompanySiteName` + `NativeTeamLineManager` + `NativeEmployeeCurrentLineOfBusiness` → EMEA/INDIA/APAC/LATAM/NOAM
- **CurrentManager fallback:** `CASE WHEN emp.ManagerEmail IS NULL THEN mip.ManagerEmail ELSE emp.ManagerEmail`
- **StaffingResourceType:** Regular→FTE, Vendor/Other with IsCCO=No→Contractor, EmployeeKey=1→Unknown, else Outsourcer
- **Two sets of agent columns:** Survey owner (`em`) and ticket owner (`em1`) with separate company/LOB lookups



</details>

<details>
<summary><b>JOIN Tree</b></summary>


```
vwFactSurvey s (main)
  LEFT JOIN vwDimLanguage sl → Ticket language
  LEFT JOIN vwDimSupportArea sa → Support area name
  LEFT JOIN vwDimSupportAreaPath sap → SAP path, product info
  LEFT JOIN vwDimQueue q → Queue name
  LEFT JOIN vwFactSupportServiceRequest sr → SR fact (for CurrentOwnerEmployeeKey)
  LEFT JOIN vwDimSupportServiceRequestDetail sd → SR detail (ClosedDateTime, IsReopen, etc.)
  LEFT JOIN vwDimEmployeeSecure em → Survey owner (conditional: if OwnerEmployeeKey=-1, use SR owner)
  LEFT JOIN vwDimEmployeeMapping emp → Manager email resolution
  LEFT JOIN vwDimEmployeeCompany ec → Survey owner's company/vendor
  LEFT JOIN orgs og → Delivery region for survey owner
  LEFT JOIN vwDimPlanningCategory pcy → Planning category
  LEFT JOIN vwDimPESProduct pm → Technology (CommercialProductLevel3Name)
  LEFT JOIN vwDimServiceOfferingMaster so1 → Service offering
  LEFT JOIN vwDimGeography g → Customer geography
  LEFT JOIN vwDimEmployeeStaffingResourceType esf → Staffing type
  LEFT JOIN vwDimFunctionHierarchy fh → Function hierarchy (for IsCCO check)
  LEFT JOIN vwDimTenant t → Tenant info
  LEFT JOIN vwBridgeSRTpid TPID → Strategic account mapping
  LEFT JOIN vwDimCalc c → Customer name from TPID
  LEFT JOIN vwDimEmployeeSecure em1 → Ticket current owner
  LEFT JOIN vwDimEmployeeMapping emp1 → Ticket owner manager
  LEFT JOIN vwDimEmployeeCompany ec1 → Ticket owner company
  LEFT JOIN orgs og1 → Delivery region for ticket owner
  LEFT JOIN ManagerInternalPeople mip → Manager fallback resolution
  LEFT JOIN vwBridgeNativeAgentEmployeeSecure b → Survey owner native LOB
  LEFT JOIN vwBridgeNativeAgentEmployeeSecure b1 → Ticket owner native LOB
  LEFT JOIN vwDimServiceOfferingMaster som → Current SR service offering
```
</details>

<details>
<summary><b>WHERE Clause Summary</b></summary>

**WHERE Clause **


| Filter | Value | Purpose |
|--------|-------|---------|
| `DataSourceKey` | `IN (203, 9, 4)` | DFM + Rave + legacy data source |
| `ClosedDateTime` | `>= DATEADD(DAY, @days, @EndDate) OR NULL` | Lookback window + open tickets |
| `CustomerFeedbackDateTime` | `>= DATEADD(DAY, @days, @EndDate)` | Also includes surveys with recent feedback |
| `OwnerEmployeeKey` | `IS NOT NULL` | Surveys must have an owner |
| `ServiceRequestType` | `IN ('Incident','Non-Incident','AzurePortalIntune','Intune Photocopy')` | Standard request types |
| `IsM365SR OR PlanningCategoryBusiness` | MW SBUs + partner queues | Standard MW scope |


</details>

</details>

---


<details>
<summary><b>Dataflow 3 — DfM Collaboration (9c826c7f)</b></summary>

**What it does:** Pulls **collaboration/escalation tasks** — when a support agent can't resolve a ticket alone, they create a collaboration task requesting help from another team or vendor. Each row is one collaboration task linked to a parent ticket. This data feeds the DfM Collaborations page showing cross-vendor escalation patterns.

**How data flows:** Same NRT+Commercial pattern as DfM-Cases:
1. **Commercial** (100-day lookback) — `vwFactTask` joined to `vwFactSupportServiceRequest` via `ServiceRequestKey`, filtered to `TaskType='CollaborationTask'`
2. **NRT LatestData** (3-day lookback) — `vwFactCollaborationTasks` (pre-filtered view) joined to `vwFactSR` via `SRNumber`
3. **NRT Unassigned** (100-day lookback) — same as LatestData but only tasks with `TaskOwnerEmployeeKey IS NULL/-1/0`
4. **Anti-join** removes NRT records already in Commercial (by `CwsId`)
5. **All Collaborations** = Commercial + NRT-only open + NRT-only unassigned

**Key columns produced:**

| Column | Business Purpose |
|--------|------------------|
| `TaskNumber`, `TicketNumber` | Collaboration task ID + parent ticket ID |
| `Collab Supplier Name`, `TicketSupplierName` | Which vendor owns the collab vs which vendor owns the ticket — the core of cross-vendor analysis |
| `CollabAgentLOB`, `TicketAgentLOB` | Agent Line of Business for collab owner vs ticket owner — drives the MW Agent LOB flags in DAX |
| `Collab Planning Category Business`, `TicketCurrentPlanningCategoryBusiness` | PCY for collab vs ticket — drives the cross-PCY analysis |
| `EscalationLevel` | Parsed from `InternalTitle`: L1 (vendor-to-vendor) or L2 (vendor-to-Microsoft) |
| `DataSetType` | Labels each row's source: "Closed and Open - Commercial", "Open - NRT", "Unassigned - NRT" |

**Broader MW scope than DfM-Cases:** The Commercial WHERE clause includes 6 PCY SBUs (not just 3) plus `EmployeeCurrentLineOfBusiness LIKE 'MW Commercial%'` plus specific site/manager inclusions — catches all MW-adjacent collaboration activity.




<details>
<summary><b>Commercial SQL — FROM & JOIN Tree</b></summary>


```
vwFactSupportServiceRequest sr (main SR fact)
  INNER JOIN vwDimSupportServiceRequestDetail A → SR detail (M365 flag, dates, purge status)
  INNER JOIN vwFactTask t → Collaboration tasks (on ServiceRequestKey)
  INNER JOIN vwDimTaskAttribute ta → Task type filter (TaskType = 'CollaborationTask')
  LEFT JOIN vwDimEmployeeSecure aes → Task owner agent info
  LEFT JOIN vwDimSupportAreaPath sap → Collab SAP path
  LEFT JOIN vwDimSupportAreaPath sap1 → Ticket SAP path
  LEFT JOIN vwDimEmployeeSecure C → Ticket current owner
  LEFT JOIN vwDimPlanningCategory P → Ticket current PCY
  LEFT JOIN vwDimPlanningCategory P2 → Ticket initial PCY
  LEFT JOIN vwDimPlanningCategory P1 → Collab task PCY
  LEFT JOIN vwDimEmployeeSecure es → Ticket owner (for email)
  LEFT JOIN vwDimEmployeeCompany ec → Ticket owner company
  LEFT JOIN vwDimEmployeeCompany ec1 → Collab owner company
  LEFT JOIN vwDimQueue q1 → Previous queue
  LEFT JOIN vwDimQueue q2 → Current queue
  LEFT JOIN vwDimProductMaster pm → Cloud product filter
  LEFT JOIN vwSAPToSubPlanningCategory SAPt → SAP→SubPCY mapping
  LEFT JOIN vwDimPlanningCategory tPCY → Derived collab PCY
  LEFT JOIN vwDimEmployeeSecure em1 → Task creator
  LEFT JOIN vwDimEmployeeSecure EM → Task owner (for reporting hierarchy)
  LEFT JOIN vwDimEmployeeReportingSecure er → Manager chain (Level7/8)
  LEFT JOIN vwDimEmployeeStaffingResourceType esf → Staffing type
  LEFT JOIN vwDimServiceOfferingMaster SOM → Service offering
  LEFT JOIN vwBridgeNativeAgentEmployeeSecure br1 → Native agent LOB
```
</details>

<details>
<summary><b>Commercial SQL — WHERE Clause</b></summary>

**Commercial SQL — WHERE Clause **


| Filter | Value | Purpose |
|--------|-------|---------|
| `TaskType` | `= 'CollaborationTask'` | Only collaboration tasks (not escalations, advisory, etc.) |
| `IsM365SR` | `= 1` | M365 service request flag |
| `PlanningCategoryBusiness` | `IN (6 SBUs: MW, SCIM, MSS, Apps&Infra, DTP, MLGCS)` | Broader scope than DfM-Cases |
| `EmployeeCurrentLineOfBusiness` | `LEFT(...,13) = 'MW Commercial'` | Catches MW agents regardless of ticket PCY |
| `CompanySiteName` | `= 'Concentrix-Quezon City'` | Specific site always included |
| `EmployeeLevel7ManagerEmail` | `= 'brittma'` | Specific manager org always included |
| `ClosedDateTime` | `>= -100 days OR IS NULL` | Lookback + open tickets |
| `ServiceRequestType` | `IN ('Incident','Non-Incident')` | Standard types |
| `IsCubeFlag` | `= 1` | Valid for reporting |
| `IsPurged` | `<> 'Yes'` | GDPR compliance |


</details>

<details>
<summary><b>NRT vs Commercial — Key Differences</b></summary>

**NRT vs Commercial — Key Differences **


| Aspect | Commercial | NRT (LatestData) | NRT (Unassigned) |
|--------|-----------|-------------------|-------------------|
| **Main SR table** | `vwFactSupportServiceRequest` | `vwFactSR` | `vwFactSR` |
| **Task table** | `vwFactTask` (join on `ServiceRequestKey`) | `vwFactCollaborationTasks` (join on `SRNumber`) | Same as LatestData |
| **Employee table** | `vwDimEmployeeSecure` | `vwDimEmployee` | Same |
| **Task type filter** | `TaskType = 'CollaborationTask'` via JOIN | Already filtered (view is collab-only) | Same |
| **Agent LOB** | `vwBridgeNativeAgentEmployeeSecure` | ALOB CTE (reconstructed from historical SRs) | Same |
| **MW scope** | 6 PCY SBUs + LOB + site + manager | 3 PCY SBUs + M365 flag | Same as LatestData |
| **Date filter** | `ClosedDateTime >= -100 days OR NULL` | `UpdatedDateTime >= -3 days` | `SRCreationDateTime >= -100 days` |
| **Extra filter** | — | — | `TaskOwnerEmployeeKey IS NULL/-1/0` |
| **DataSetType** | "Closed and Open - Commercial" | "Open - NRT" | "Unassigned - NRT" |
| **IsPurged** | `<> 'Yes'` (string) | `<> 1` (integer) | Same |


</details>

<details>
<summary><b>Anti-Join & Output Logic (M Code)</b></summary>

**Anti-Join & Output Logic (M Code) ****Open (only in NRT):** NRT LatestData minus Commercial by `CwsId` (LeftAnti join)
**Unassigned (only in NRT):** NRT Unassigned minus Commercial by `CwsId` (LeftAnti join)

```m
-- All Collaborations (main output → semantic model)
let
  Source = Table.Combine({
    #"DfM Collaborations Commercial",
    #"Open (only in NRT)",
    #"Unassigned (only in NRT)"
  }),
  -- Remove complex type columns, transform types, replace errors
in result
```


</details>

</details>

---


<details>
<summary><b>Dataflow 4 — InternalUsers (5dad08f6)</b></summary>

**What it does:** Builds the **list of Microsoft MW internal employees** (not vendors) with their manager chain. This small lookup table is critical for privacy — the semantic model's `InternalMW` calculated column checks every agent against this list to determine if they should be masked as "Internal Agent" on report visuals.

**How it works:** Queries the `vwDimEmployeeReporting` view, which stores the full org hierarchy (L1-L13 email chain). The filter `EmployeeL6Email IN ('cmouille','brittma')` selects everyone reporting to the two MW leaders. The CASE chain walks the hierarchy to derive each person's direct manager and skip-level manager.

**Key columns:** `EmployeeEmail` (the lookup key used by DAX `InternalMW` column), `Leader`, `SkipManager`, `employeemanageremail`

**Database:** `UDPCommercial_NRT` on `udpdatamartNRT.database.windows.net`




<details>
<summary><b>SQL Logic</b></summary>


```sql
SELECT
  EmployeeEmail, EmployeeID,
  Leader = A.EmployeeL6Email,
  SkipManager = CASE
    WHEN EmployeeEmail = A.EmployeeL7Email THEN A.EmployeeL5Email
    WHEN EmployeeEmail = A.EmployeeL8Email THEN A.EmployeeL6Email
    -- ... through L13
  END,
  employeemanageremail = CASE
    WHEN EmployeeEmail = A.EmployeeL7Email THEN A.EmployeeL6Email
    WHEN EmployeeEmail = A.EmployeeL8Email THEN A.EmployeeL7Email
    -- ... through L13
  END
FROM vwDimEmployeeReporting A
WHERE A.EmployeeL6Email IN ('cmouille','brittma')
```
</details>

**How it works:** The `vwDimEmployeeReporting` view stores the full hierarchy chain (L1-L13). The query finds everyone under the two MW leaders and derives their direct manager and skip-level manager by matching their email to the right hierarchy level.


</details>

---


<details>
<summary><b>Dataflow 5 — UsersToDeliveryPartnersMapping (79159320)</b></summary>

**What it does:** Builds the **agent-to-vendor lookup table** used by the semantic model's `UsersToDeliveryPartnersMapping` and `UsersToDeliveryPartnersMapping DPs` tables. Maps every active support agent's email alias to their company name, with **privacy masking** for Microsoft employees.

**How data flows:**
1. **Unmasked query** — pulls all active employees from `vwDimEmployeeSecure × vwDimEmployeeCompany`, normalizes vendor names in SQL (e.g. `CompanyName LIKE 'Convergys%'` → `'Concentrix'`, `LIKE 'Upwork%'` → `'Upwork'`). Exposes `Alias = EmployeeEmail`.
2. **Masked query** — same SQL but filtered to `CompanyName LIKE 'Microsoft%'` only, sets `Masked = 'Masked'` and `Alias = NULL` (no email exposed for Microsoft employees).
3. **Append** — combines both into one table. The semantic model then splits this back into two tables by filtering on Microsoft vs non-Microsoft.
4. **M transforms after SQL:** `"Tek Experts"` → `"Teknowledge Global Ltd"`, `"Accenture"` → `"Avanade"`

**Key columns:** `Supplier Company (New)` (normalized vendor name), `Email Alias`, `Masked` (Masked/Unmasked), `Alias` (email or NULL), `ManagerEmail`

**Business logic:** The CASE chain in SQL is the **first layer** of vendor name normalization (before the DAX `Vendor` calculated column applies the second layer). The SQL handles company-level grouping (Gigmos, NTT, WiCloud, Concentrix/Convergys, Upwork/Lifted, Limitless); the DAX handles site-level extraction and regional splits.




<details>
<summary><b>SQL Logic — Unmasked (All Vendors)</b></summary>


```sql
SELECT DISTINCT
  CASE
    WHEN ec.CompanyName LIKE 'gigmo%' THEN 'Gigmos'
    WHEN ec.CompanyName LIKE 'ntt%' THEN 'NTT'
    WHEN ec.CompanyName LIKE 'wicloud%' THEN 'WiCloud'
    WHEN ec.CompanyName LIKE 'TekExperts%' THEN 'Tek Experts'
    WHEN ec.CompanyName LIKE 'Convergys%' THEN 'Concentrix'
    WHEN ec.CompanyName LIKE 'Upwork%' OR ec.CompanyName LIKE 'Lifted%' THEN 'Upwork'
    WHEN ec.CompanyName LIKE 'Limitless%' THEN 'Limitless'
    ELSE ec.CompanyName
  END AS 'Supplier Company (New)',
  e.EmployeeEmail AS 'Email Alias',
  Masked = 'Unmasked',
  Alias = e.EmployeeEmail,
  e.ManagerEmail
FROM vwDimEmployeeSecure e
  INNER JOIN vwDimEmployeeCompany ec ON e.EmployeeCompanyKey = ec.CompanyKey
WHERE e.IsCurrent = 'Yes'
  AND e.EmployeeEmail NOT IN ('','unknown','no email','n/a','no agent','offagent')
  AND e.PersonStatus NOT IN ('inactive contingent','inactive','terminated')
  AND ec.CompanyName <> 'Unknown'
```
</details>

**M transforms after SQL:** `"Tek Experts"` → `"Teknowledge Global Ltd"`, `"Accenture"` → `"Avanade"`


<details>
<summary><b>SQL Logic — Masked (Microsoft Only)</b></summary>

**SQL Logic — Masked (Microsoft Only) **


Same SQL with two differences:
- `WHERE ec.CompanyName LIKE 'Microsoft%'` (Microsoft employees only)
- `Masked = 'Masked'`, `Alias = NULL` (privacy masking — no alias exposed)
- Uses `vwDimEmployee` (not `vwDimEmployeeSecure`)

**Append:** `Table.Combine({Masked, Unmasked})` with `Alias` cast to text.


</details>

</details>

---


<details>
<summary><b>Dataflow 6 — DfMChat (e01a8ee0)</b></summary>

**What it does:** Pulls **chat session data** — every chat interaction between a customer and a support agent, including chat surveys (CSAT, PSAT, NPS), agent sentiment analysis, verbatim feedback, and post-chat interaction counts. This feeds the Chat Volume and Failed Chat pages.

**How the SQL is structured (2 CTEs):**

1. **CTE `dfmchat`** — The core chat query joining 5 fact tables by `VisitId` (the chat session key):
   - `vwFactChat` — chat session (wait time, status, engaged/abandoned/ghost flags)
   - `vwFactChatSurvey` — CSAT/PSAT/NPS scores, resolution status
   - `vwFactChatAgent` — agent work time, sentiment scores, transfer count
   - `vwFactChatSurveyVerbatimML` — ML-predicted sentiment on verbatim
   - `vwFactChatSurveyVerbatimTranslated` — translated verbatim text

2. **CTE `Interactions`** — Counts post-chat interactions (emails, phone calls, web, chat) per ticket. This answers: "after the chat, did the agent follow up by other channels?"

**Key columns produced:**

| Column | Business Purpose |
|--------|------------------|
| `factIncidentID` | The ticket number linked to this chat — used by DAX `FailedChat` column to detect chats with no matching ticket |
| `IsEngaged`, `IsAbandoned`, `ChatIsGhost` | Chat outcome flags: engaged = agent responded; abandoned = customer left; ghost = agent responded but no customer messages |
| `WaitSeconds` | Customer wait time before agent pickup — feeds the `WaitMinute` DAX measure |
| `CsatScore`, `NpsScore`, `PsatScore` | Customer satisfaction scores from post-chat survey |
| `ModalityChange` | `IIF(PhoneCalls > 0, 'Yes', NULL)` — flags chats that switched to a phone call |
| `SupplierName` | Agent's vendor (from `vwDimEmployeeCompany`) |

**Lookback:** `Days` parameter (~100 days) on `ChatStartDateTime`.
**Database:** `UDPCommercial` on `udpsqlprod.database.windows.net`.


<details>
<summary><b>DfMChat SQL — FROM & JOIN Tree (CTE dfmchat)</b></summary>

```
vwFactChat FC (main chat fact)                              ← one row per chat session
  LEFT JOIN vwDimPlanningCategory dpc                       ← MW PCY filter (WHERE clause)
  LEFT JOIN vwFactChatSurvey FCS                            ← post-chat survey: CSAT, PSAT, NPS scores
    ON FCS.VisitId = FC.VisitId
  LEFT JOIN vwFactChatAgent FCA                             ← agent session: work/wrap seconds, sentiment
    ON FCA.VisitId = FC.VisitId
  LEFT JOIN vwFactChatSurveyVerbatimML FCSV                 ← ML-predicted sentiment on verbatim text
    ON FCSV.FactChatSurveyKey = FCS.FactChatSurveyKey
  LEFT JOIN vwFactChatSurveyVerbatimTranslated fcsvt        ← translated verbatim text + language
    ON fcsvt.FactChatSurveyKey = FCS.FactChatSurveyKey
  LEFT JOIN vwDimEmployeeSecure esc                         ← chat agent employee info
  LEFT JOIN vwDimEmployeeCompany ec                         ← agent's company → SupplierName
```

> **Key insight:** Everything joins on `VisitId` (the chat session key), not on ticket number. The `IncidentId` field (aliased as `factIncidentID`) links the chat back to the ticket — this is the column DAX uses for the `FailedChat` detection.


</details>

<details>
<summary><b>DfMChat SQL — WHERE Clause</b></summary>

```sql
WHERE
  -- 1. DATA SOURCE: DfM only
  fc.DataSourceKey = 203

  -- 2. MODERN WORK SCOPE: MW planning categories only
  AND dpc.PlanningCategoryBusiness IN (
      'Core - CSS Modern Work SBU',
      'Core - CSS SCIM SBU',
      'Core - CSS MSS SBU')

  -- 3. DATE RANGE: Chats started within lookback window
  AND fc.ChatStartDateTime >= DATEADD(DAY, @days, @startDate)
```

**Filter Logic Explained:**

| Filter | Why It Exists |
|--------|--------------|
| `DataSourceKey = 203` | DfM pipeline only |
| `PlanningCategoryBusiness IN (3 SBUs)` | Narrower than DfM-Cases (no `IsM365SR` fallback) — only tickets explicitly in MW SBUs |
| `ChatStartDateTime >= -100 days` | Lookback on chat start, not ticket close — captures active chats regardless of ticket status |


</details>

<details>
<summary><b>Key Calculated Columns in the SQL</b></summary>

```sql
-- ModalityChange: Did the chat escalate to a phone call?
IIF(PhoneCalls > 0, 'Yes', NULL) AS ModalityChange
-- Where PhoneCalls = SUM of 'Phone Call' interactions for the same ticket

-- Chat outcome flags (from vwFactChat directly):
-- IsEngaged: agent responded to the customer
-- IsAbandoned: customer left before agent engaged
-- IsGhost (ChatIsGhost): agent responded but customer sent no messages
-- WaitSeconds: time customer waited for agent pickup
```




</details>

<details>
<summary><b>CTE 1: dfmchat — JOIN Tree</b></summary>


```
vwFactChat FC (main chat fact)
  LEFT JOIN vwDimPlanningCategory dpc → MW PCY filter
  LEFT JOIN vwFactChatSurvey FCS → Chat survey (CSAT, PSAT, NPS, resolution)
    joined on VisitId
  LEFT JOIN vwFactChatAgent FCA → Chat agent details (work/wrap/rejoin seconds, sentiment)
    joined on VisitId
  LEFT JOIN vwFactChatSurveyVerbatimML FCSV → ML sentiment prediction
    joined on FactChatSurveyKey
  LEFT JOIN vwFactChatSurveyVerbatimTranslated fcsvt → Translated verbatim text
    joined on FactChatSurveyKey
  LEFT JOIN vwDimEmployeeSecure esc → Agent employee info
  LEFT JOIN vwDimEmployeeCompany ec → Agent company (SupplierName)
```
</details>

<details>
<summary><b>WHERE Clause</b></summary>

**WHERE:**
```sql
fc.DataSourceKey = 203
AND dpc.PlanningCategoryBusiness IN ('Core - CSS Modern Work SBU','Core - CSS SCIM SBU','Core - CSS MSS SBU')
AND fc.ChatStartDateTime >= DATEADD(DAY, @days, @startDate)
```


</details>

<details>
<summary><b>CTE 2: Interactions — Post-chat interaction counts</b></summary>

**CTE 2: Interactions — Post-chat interaction counts **


Counts interaction types (Email, Phone, Web, Chat) per SR number for tickets that had a chat:

```
vwFactServiceRequestInteraction sri
  INNER JOIN vwDimSupportServiceRequestDetail A → SR detail
  INNER JOIN vwFactChat C → Only SRs that had chats (on IncidentId)
  INNER JOIN vwFactSupportServiceRequest B → SR fact
  LEFT JOIN vwDimSupportArea sa, sa1 → Support area filters
  LEFT JOIN vwDimPlanningCategory P → PCY filter
  LEFT JOIN vwDimQueue q3 → Queue filter
```

**WHERE:** Standard MW scope + `DataSourceKey=203`, `IsCubeFlag=1`, `IsPurged<>'Yes'`

**Output:** `IIF(PhoneCalls > 0, 'Yes', NULL) AS ModalityChange` — flags tickets that switched to phone after chat.


</details>

</details>

---


<details>
<summary><b>Dataflow 7 — OCV Data (2f3665cb)</b></summary>

**What it does:** Pulls **Office Customer Voice (OCV) issue bucket data** — a Microsoft internal system that classifies customer feedback themes from support tickets. Each row links a ticket to an OCV issue bucket (e.g. "Teams Meeting Quality", "Outlook Sync Issues"). This supplemental dataset lets managers see which product issues are driving support volume.

**Simple query:** `vwFactSR` INNER JOIN `vwDimOcvBucket` on `ServiceRequestNumber`. Only tickets that have been classified by OCV (`OcvIssueBucket IS NOT NULL`) are included.

**Key columns:** `TicketNumber`, `OcvIssueBucket` (the classified issue category), `OcvIssueType`, `OcvParentAreaPath` (parent category), `Confidence` (classification confidence score), `State`, `ClassificationState`

**Filters:** Standard MW scope (`DataSourceKey=203`, MW SBU PCYs, `IsCubeFlag=1`, `IsPurged=0`, excludes Rave transfers and non-CSS support areas).

**Database:** `UDPCommercial_NRT` on `udpdatamartNRT.database.windows.net`. Lookback: `Days` parameter on `SRClosedDateTime`.




<details>
<summary><b>SQL Logic</b></summary>


```sql
SELECT sr.SRNumber AS TicketNumber,
  ocv.State, ocv.ClassificationState, ocv.Confidence, ocv.OcvIssueType,
  OcvParentAreaPath, ocv.Owner, ocv.OcvIssueBucket, ocv.ServiceRequestKey,
  ocv.LastModifiedDate, ocv.CSSBILastUpdatedDateTime, ocv.CSSBICreatedDateTime,
  ocv.OcvBucketGuid
FROM vwFactSR sr
  INNER JOIN vwDimOcvBucket ocv ON ocv.ServiceRequestNumber = CONVERT(VARCHAR, sr.SRNumber)
  LEFT JOIN vwDimSupportAreaPath sap ON sap.SAPKey = sr.SAPKey
  LEFT JOIN vwDimPlanningCategory pcy ON pcy.PlanningCategoryKey = sr.PlanningCategoryKey
  LEFT JOIN vwDimSupportArea sa ON sa.SupportAreaKey = sr.CurrentSupportAreaKey
WHERE ocv.OcvIssueBucket IS NOT NULL
  AND sr.DataSourceKey = 203
  AND (sr.SRClosedDateTime >= DATEADD(DAY, @Days, GETUTCDATE()) OR sr.SRClosedDateTime IS NULL)
  AND sr.IsCubeFlag = 1 AND IsPurged = 0
  AND sr.SRQueueFullName <> 'MSaaS Rave Transfers'
  AND sr.SRType IN ('Incident','Non-Incident')
  AND (pcy.PlanningCategoryBusiness IN ('Core - CSS Modern Work SBU','Core - CSS MSS SBU') OR sr.IsM365SR = 1)
  AND sa.SupportAreaName NOT IN ('MagicCarpetPilot','ConciergeTrialsNurturing','SMBGenie','CxEduEnterprise','ProactiveOutreachSurplus')
```
</details>


</details>




