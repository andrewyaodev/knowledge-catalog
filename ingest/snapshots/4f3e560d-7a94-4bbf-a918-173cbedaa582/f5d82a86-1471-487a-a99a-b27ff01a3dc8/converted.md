### 1. Project / Business Line Background 

Save Desk is a core retention function operated by Microsoft’s CE&S **CAPS** organization under the Customer Presales & Retention (**CPR**) business line. Its mission is straightforward but strategically heavy: prevent subscription churn at the moment customers intend to cancel. Every successful save directly extends customer lifetime value (**LTV**), safeguards recurring revenue, and reinforces long-term satisfaction.

The Save Desk **ACL** (Advocate Competency Level) is the standardized capability and performance evaluation system for all Advocates supporting retention. It quantifies operational effectiveness through KPIs such as Save Rate, Stick Rate, and **CSAT**, translating frontline performance into a 5-level competency model (L1–L5).

Save Desk supports both Consumer and Commercial customers and operates through Dedicated and Non-Dedicated delivery models. Across the global operation, the team manages approximately:

- ~**265**,**000** consumer cancellation requests per year

- ~**67,000** commercial cancellation requests per year

These volumes make accurate evaluation, capability uplift, and data transparency not just operational requirements but key business levers for revenue protection and customer experience.

The **ACL** framework connects these elements by providing data-driven visibility into performance, enabling targeted training, incentive design, and operational optimization across regions, vendors, and programs.

### 2. Business Objectives and Core Principles

- Business Objectives: The Save Desk **ACL** framework is designed to:
    
    - Measure Advocate competency using standardized metrics that reflect real retention impact.

    - Surface high and low performers to support targeted coaching, skills development, and incentive programs.

    - Provide management with clear visibility into **ACL** distribution, goal achievement, and performance patterns.

    - Enable differentiated operational strategies across Consumer vs. Commercial, Dedicated vs. Non-Dedicated, and Vendor/Site segments.

    Every **ACL** score is ultimately a business signal: where we are losing customers, where we are saving them, and where operational effort creates the strongest economic return.

- Core Principles of the **ACL** Model

    - Built around foundational KPIs—Save Rate, Stick Rate, **CSAT**—with each mapped to performance levels L1–L5.

    - Level 3 represents the stability target; Level 1 and Level 5 define the statistical boundaries of expected performance.

    - **ACL** calculations require minimum sample sizes (e.g., Survey Count ≥ 4, or Closed Volume ≥ 10) to ensure reliability.

    - The report offers “Productive” and “Non-Productive” data views to distinguish actionable retention work from noise.

    - The model’s design ensures fairness, statistical rigor, and comparability across individuals, sites, and vendors.

### 3. Key Terminology

- **ACL**: Advocate Competency Level (L1–L5), based on **KPI** scoring

- Save Rate: % of cancellation-intent cases successfully retained

- Stick Rate: % of retained customers still active after 30/60/90 days

- **CSAT**: 5-star customer satisfaction rating (Level 3 target often 4.7)

- Closed Volume: Total cancellation requests handled

- Cancelled Volume: Requests where cancellation occurred (Prospect)

- Non-Cancelled Volume: Requests where customer did not cancel (Non-Prospect)

- Misroute %: % of cases incorrectly routed

- Total Seat Saved: Total seats successfully retained

- Avg Seat Saved: Average seats saved per successful retention

- Influenced Revenue: Revenue impact driven by retention (**LTV** contribution)

- **DSAT** %: % of low satisfaction surveys

- **NSAT**: Net satisfaction (5-star – 1/2-star)

### 4. Report Overview – Save Desk ACL

Purpose of the Report

- The Save Desk **ACL** report provides a complete, quantitative view of Advocate retention capability. It measures how effectively Advocates prevent cancellations, sustain customer value, and deliver high-quality service during high-friction customer moments.

- It supports both Consumer and Commercial save operations and evaluates Advocates across Save Rate, Stick Rate, **CSAT**, and volume metrics to assign an **ACL** level.

- This report is currently in **DEV** stage (not production). Tracking PBIs includes: **388673**, **388689**, **393522**.

Key Report Pages

- Overview: Global **ACL** distribution, **KPI** trends, and volume performance.

- Program Breakdown: Side-by-side comparison of Consumer vs. Commercial.

- Vendor/Site Analysis: Insight into operational differences by partner and geography.

- Tenure Analysis: Performance progression across Advocate experience bands.

- Drilldown: Detailed slicing by Save Rate, Stick Rate, **CSAT**, etc.

- Target Analysis: **ACL** level distribution vs. targets for operational planning.

Data Scope

- Time: **FY24** & **FY25**, monthly granularity

- Geography: Global (e.g., Concentrix, Wicresoft; Quezon, Korea, etc.)

- Population: All Save Desk Advocates, across Dedicated and Non-Dedicated models

Data Model Summary

- Source: Fabric: Agent Common View_SaveDesk

- Main Script: Agent Common View_SaveDesk.py

Model Structure: Advocate-centric star model linking Surveys, Service Requests, Tenure, Program, etc.

**ACL** Logic: Threshold-based mapping of **KPI** performance to L1–L5

Metric Rules: 

- Consumer and Commercial have different formulas for Save Rate, Closed Volume, and some retention logic.

- **CSAT** and **DSAT** share the same calculation across both segments.

- **ACL** score rounding uses the rule: ≥ 0.75 rounds up; otherwise round down.

### 5. Additional Notes

Save Desk includes two sub-LOBs:

- Consumer

- Commercial

Their **KPI** formulas differ significantly due to pricing models, revenue structure, and seat-based licensing. This distinction must be preserved to avoid misinterpreting performance.