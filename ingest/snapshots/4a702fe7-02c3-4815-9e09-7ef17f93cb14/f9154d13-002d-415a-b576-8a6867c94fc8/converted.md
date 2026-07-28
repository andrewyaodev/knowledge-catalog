# Consumer-Presales-Advocate-Performance-Level

**1. Report Purpose / Business Question It Answers** 

The Consumer Advocate Performance Level (APL) Report is a standardized capability assessment model used to measure, manage, and improve frontline Advocate performance in Consumer Pre-Sales operations. It answers the following business questions: 

*   How is the Consumer Pre-Sales advocate population performing across key KPIs (CSAT, Conversion, Direct Sales Conversion)? 
    
*   Which advocate groups, vendors, or modalities require coaching or intervention? 
    
*   How does advocate performance impact all-up KPI trends and business outcomes? 
    
*   How do tenure, language, region, and product category influence performance differences? 
    
*   Which advocates or teams should be prioritized for targeted coaching, escalation, or training investment? 
    

The APL provides a unified performance scoring system (L1–L5) that allows business stakeholders to evaluate capability health and track improvements month-over-month. 

**2. Intended Audience** 

*   Delivery Partner Coaches 
    
*   Quality Leads / QA roles 
    
*   Team Managers (DP and Microsoft FTE) 
    
*   Consumer Pre-Sales Operations (SDM, RSA, DE-PTA) 
    
*   APL Process Owners and Reporting Teams 
    
*   Leadership requiring capability insights for planning 
    

**3. Key Metrics & Definitions** 

APL (Advocate Performance Level) 

 5-level capability scoring model representing advocate performance based on weighted KPIs. 

Core KPIs used in APL scoring： 

| Metric | Definition | Notes|
| --- | --- | --- |
| CSAT | Post-interaction customer satisfaction (5-star scale) | Mapped to APL via predefined thresholds |
| Conversion Rate | % of interactions resulting in a sale |Includes all conversion types |
| Direct Sales Conversion Rate | Conversion explicitly tied to a direct purchase | A critical driver of APL scoring |
| Volume / Handled Volume | Number of interactions handled by an advocate | Used to determine sample size validity |
| Productivity| Flags non-actionable advocates (not enough volume) | Excluded from APL calculation |

Performance Levels 

*   L1–L2: Bottom performers requiring immediate coaching 
    
*   L3: Meets expectations (“Target Performance”) 
    
*   L4–L5: High performers who positively impact KPIs 
    

Minimum Sample Requirements 

 APL score requires adequate sample size per KPI; otherwise the advocate is considered Non-Productive and excluded. 

**4. How the Report Is Used in Real Workflows** 

Coaching 

*   Identify advocates with low Direct Sales Conversion or CSAT 
    
*   Prioritize based on volume impact 
    
*   Track coaching actions month-by-month using Drill Down tables 
    

Performance Management 

*   Support conversations with delivery partners 
    
*   Evaluate population balance across L1–L5 
    
*   Ensure staffing alignment aligns with expected KPI delivery 
    

Business Planning 

*   Identify capability gaps by vendor / region / language 
    
*   Support workforce planning and resourcing decisions 
    
*   Measure effectiveness of training programs through trends 
    

Quality Alignment 

*   Validate definitions and thresholds with partners 
    
*   Align APL scoring with KPI root-cause analysis 
    

**5. Report Pages and Their Usage** 

_General Overview_ : Used to determine where the largest performance risks exist. 

*   All-up APL score 
    
*   Distribution of L1–L5 advocates 
    
*   Volume distribution between top and bottom performers 
    
*   High-level population health check 
    

_Drill Down Page_ : This is the page for direct weekly coaching actions. 

Core operational page. Used to: 

*   Drill to Vendor → Site → Channel → Region → Advocate 
    
*   Understand which individual KPIs are driving low APL 
    
*   Identify high-volume low-performance advocates 
    
*   Track improvements after coaching activities 
    
_APL Table_ 

*   Links APL levels with actual KPI values 
    
*   Shows expected KPI targets (Level 3 baseline) 
    
*   Helps explain to partners “why” an advocate is L1 / L2 / L3 

_Channel Overview / Global Overview_ : Used by managers and SDMs to: 

*   Compare Chat vs Phone 
    
*   Validate region-level capability health 
    
_Tenure Analysis Page_ 

*   Shows performance maturity curve (0–3 months, 3–6, 6–12, etc.) 
    
*   Identify language / vendor combinations struggling after onboarding 
    
*   Used for training planning 
    
_Top vs Bottom Analysis_ 

*   Compare L1–L2 vs L4–L5 metrics 
    
*   Understand performance gap drivers 
    
*   Validate where systemic issues exist (e.g., conversion drop in a language)  

_Index Page_ 

*   Shows the threshold definitions for each metric 
    
*   Provides transparency to Delivery Partners 
    
*   Ensures alignment on how APL is calculated 
    
_Advocate Mapping_ 

*   Connects advocate IDs to vendor records 
    
*   Ensures auditability and mapping consistency 
    

**6. Known Data Sources** 

*   LSSBI Hub – Consumer Pre-Sales 
    
*   Semantic Models (APL Data Model) 
    
*   Underlying DP Data Pipelines 
    
*   Chat / Phone interaction logs 
    
*   Sales & conversion records 
    
*   CSAT survey data 
    
*   Monthly refresh schedule: Twice daily (AM / PM) 

Data is sourced from standard CP (Consumer Pre-Sales) pipeline governed by Microsoft BI engineering teams. 

**7. Technical Notes** 

*   APL always displays the latest available calendar month by default 
    
*   Non-productive advocates automatically excluded 
    
*   Direct Sales Conversion is the dominant weighting factor 
    
*   APL scores reflect APL value, not raw KPI values 
    
*   Mapping logic ensures global ID consistency across sites 
    
*   Filters are persistent across pages 
    

**8. Business Impact** 

A stable and well-understood APL report enables: 

*   Faster identification of advocates needing targeted coaching 
    
*   Reduced performance variance across vendors and languages 
    
*   Stronger correlation between capability management and CSAT/Sales outcomes 
    
*   Higher training ROI through trend-based intervention 
    
*   Consistent global operational alignment 
    

This directly contributes to improved conversion, better CSAT, and reduced operational cost. 

**9. Detail Technical Logic** 

 _Primary views:_ vwAstro_AgentCommonView_ConsumerPresales - Core KPI View (Shared Across LOBs) 

_ACL / APL Calculation View:_ vwAstro_AgentAPLView_ConsumerPresales 

Important metrics: 
*   Total Advocates 
    
*   Avg APL 
    
*   CSAT 
    
*   CSAT APL 
    
*   CR% 
    
*   CR APL 
    
*   DS CR% 
    
*   DS APL 
    
*   Survey Count 
    
*   Handled Volume