### 1. Report Purpose

The Advertiser **ACL** is a competency assessment model designed for the advertising support business line. It answers a few core business questions:

- How skilled and effective are Advocates in delivering advertising support services?

- Which Advocates are meeting performance expectations across different KPIs and which require training or intervention?

- How do Advocates perform across languages, channels, and delivery partners, and where are the performance gaps?

- How well does the organization meet **ACL** target levels (L1–L5) across global operations?

The report evaluates Advocate performance using a standardized **KPI**-based scoring system, helping managers drive operational quality, resource planning, and coaching strategy.

### 2. Intended Audience

- Business Managers (Advertising Support)

- Delivery Partner Leadership (e.g., Majorel)

- Quality & Training Teams

- Program Managers / Operations PMs

- Regional or Language Leads

 This report is not designed for Advocates directly; it serves management and operational planning.

### 3. Key Metrics & Definitions

- **ACL** (Advocate Competency Level): Overall capability score mapped to L1–L5 tiers. Calculated using weighted **KPI** scores.

- **CSAT** (Customer Satisfaction Score): 5-star customer rating. Typical Level 3 target ≈ 4.7.

- **R24** (Resolution Within 24 Hours): % of cases closed within 24 hours. Target varies by language/channel.

- **AHT** (Average Handle Time): Time an Advocate spends handling cases. Targets vary by language/channel.

- **Segmentation** Key: Tag identifying Top **SMB** customers, used in Customer Analysis View.

- **SAP** Level: Issue Type dimension used in Drill Down analysis.

- **ACL** Sample Size Rule: **ACL** score requires minimum Survey count (e.g., ≥4) for statistical validity.

### 4. How the Report Is Used in Real Workflows

- Performance Review: Managers assess Advocate competency, compare against targets, and identify high/low performers.

- Training & Coaching Planning: Low-scoring KPIs trigger targeted coaching or training intervention.

- Resource & Workforce Allocation: Helps leaders understand channel or language bottlenecks and adjust staffing.

- **LOB** Performance Comparison: Compare delivery partners, languages, channels, and tenure groups.

- Quality Alignment: Ensures KPIs and thresholds maintain balanced distribution (avoiding skewed **ACL** levels).

- Customer-Level Risk Assessment: Customer Analysis page identifies performance gaps for Top **SMB** clients.

### 5. Known Data Sources

Primary Data Source: 
- Fabric → Agent Common View_Advertiser
- Notebook: AgentCommonView_Advertiser.py

Semantic Elements Integrated:

- Survey data

- Service Request metadata

- Tenure data

- Customer segmentation

- Channel (Chat / Phone)

Data Scope:

- Time: **FY24**–**FY25**, monthly trend

- Geography: Global

- Entities: Advocate-level data (Chat + Phone)

- Channel Logic: Uses Offered Volume instead of Handle Volume

### 6. Technical Notes & Rules

- **ACL** score is weighted across **KPI** levels; Level 3 = target.

- Level boundaries (L1/L5) differ across languages and channels.

- Rounding logic: ≥0.75 rounds up; otherwise rounds down.

- “Productive / Non-Productive” toggle removes non-actionable Advocates.

- Customer Analysis requires precise date grain alignment to avoid fact vs attribute mismatch.

- Threshold distribution must remain balanced across L1–L5 to avoid operational distortion.

### 7. Report Pages & Their Functions

- General Overview: High-level **ACL** distribution, **KPI** trends, performance summary.

- Customer Analysis: Advocate performance by customer, including Top **SMB** segmentation.

- Top vs Bottom Analysis: Compare **KPI** patterns of highest vs lowest performers.

- Drill Down (DP / Tenure / Language / Issue Type): Deep diagnostic layer with segmentation and **SAP** Level detail.

- Index Page: **KPI** targets, definitions, and **ACL** mapping levels.

Threshold / Target Analysis: Validate **KPI** thresholds and ensure proper **ACL** distribution.

### 8. Related Reports (for Reference)

- Advertiser **ACL** Threshold Analysis

- Advertiser **ACL** – Dev

- Agent Common View – Advertiser

### 9. Additional Notes

- Advertiser **ACL** includes one dedicated Customer Analysis Page focusing on performance across customer segments.

- Model originally evolved from Consumer Presales **ACL**, but adjusted for advertising business characteristics: service types, customer profiles, language coverage, channel behavior.