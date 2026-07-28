# Gaming-&-Devices---Modern-Life-Advocate-Competency-Level

##1. Introduction: What Is ACL (Advocate Competency Level) 

Advocate Competency Level (ACL) is Microsoft’s standardized metric for evaluating the performance maturity and operational readiness of customer support advocates across the Gaming, Devices and Surface (GDS). It consolidates three core KPIs into a single comparable score, enabling consistent evaluation across: 

*   Lines of Business (Xbox, Devices Consumer, Devices Commercial, Modern Life) 
    
*   Sites and Delivery Partners 
    
*   Support channels (Phone, Chat, Web) 
    
*   Languages and advocate profiles 
    

ACL provides a unified competency framework used in: 

*   Workforce performance management 
    
*   Coaching and L&D programs 
    
*   Vendor and site governance 
    
*   Time-to-Competency tracking (T2C) for new hires 
    
*   Monthly & quarterly business reviews (MBR/QBR) 
    

It is one of the most critical operational indicators in MSS (Modern Support Solutions) reporting. 

##2. LOB Context: Where ACL Is Used 

Understanding ACL requires understanding the business environment: 

**Xbox (Gaming Support)** 

*   High-volume, real-time interaction support. 

*   Customers expect immediate resolution, so FCR is the dominant KPI. 

**Devices Consumer**

*   Covers Surface and consumer hardware. 

*   Customer satisfaction is critical; CSAT has higher influence in coaching and vendor oversight. 

**Devices Commercial**

*   Enterprise hardware support for schools, government, and companies. 

*   Cases are higher complexity; HR is less emphasized, and multi-step resolution is common. 

**Modern Life**

*   Account, subscription, Microsoft 365 consumer issues. 

*   High frequency, high dependency on policy knowledge, blended across multiple support channels. 

##3. ACL Calculation Framework 

ACL is calculated using three fundamental KPIs: 

*   CSAT – Customer Satisfaction 
    
*   FCR – First Contact Resolution 
    
*   HR – Handle Rate (productivity) 
    

Each KPI has a Level 3 target (defined per LOB). 

 Example targets: 

*   CSAT: 4.55 
    
*   FCR: 80% 
    
*   HR: 90% 
    

Each KPI result is mapped to a 1–5 level scale: 

| Level  | Meaning  | Relative to Target |
| --- | --- | --- |
| 1 | Significantly below standard | -2 levels |
| 2 | Below standard | -1 level |
| 3 | Expected performance | Baseline target |
| 4 | Above standard | +1 level |
| 5 | Significantly above standard | +2 levels |

Final ACL is the average of all mapped KPI levels: 

ACL = (CSAT_Level + FCR_Level + HR_Level) / N 

N = number of KPIs applicable to the advocate 

 (Advocates may handle multiple LOBs / languages; ACL aggregates by weighted volume.) 

##4. Why ACL Represents “Competency” 

ACL is considered a validated competency measure due to: 

**(1) Direct linkage to business outcomes** 

CSAT → Customer experience 

 FCR → Technical capability 

 HR → Operational efficiency 

Consistently achieving Level 3 reflects full-role readiness. 

**(2) Stability over time** 

ACL uses multi-week or monthly aggregated KPIs—not a single moment. 

 This removes noise and reflects sustained performance. 

**(3) Cross-geography standardization** 

Regardless of region or vendor, Level 3 means the same thing, enabling unified coaching standards and fair governance. 

Interpretation: 

*   Level 3 → Fully competent 
    
*   Level 4–5 → High performer 
    
*   Level 1–2 → Coaching / performance intervention 
    

ACL is also foundational for T2C (Time to Competency) measurement for new hires. 

##5. Technical Logic: Data Sources, Views, Formulas, and Filters 

ACL metrics originate from the Astro reporting layer in the MSS ecosystem. 

_Primary views_: rptcapsastro.vwAstro_AgentCommonView_MLGCS - Core KPI View (Shared Across LOBs) 

_ACL / APL Calculation View_: rptcapsastro.vwAstro_AgentAPLView_MLGCS 

Both are derived from multiple fact and dimension tables via the Astro semantic model. 

###5.1 CSAT Calculation Logic (Technical Logic Expanded) 

**Source table**: rptcapsastro.Fact_Survey_Data 

**Dimensions joined**: Dim_Agent, Dim_Product, Dim_LOB, Dim_Date 

**Core logic**: 

```
SELECT AgentId, SUM(CASE WHEN CSATScore >= 4 THEN 1 ELSE 0 END) * 100.0 / NULLIF(COUNT(CSATScore), 0) AS CSAT_Percentage,     

'Fact_Survey_Data' AS PrimaryDataSource 

FROM rptcapsastro.Fact_Survey_Data 

WHERE LOB IN ('Modern Life', 'Xbox', 'Devices Consumer', 'Devices Commercial')   AND SurveyDate >= DATEADD(month, -1, GETDATE()) GROUP BY AgentId;
```
 
Filtering logic applied in the final view: 

*   Exclude partial surveys 
    
*   Remove QA-only surveys 
    
*   Map to correct LOB hierarchy 
    
*   Normalize time zone handling 
    

LOB exceptions can exist, for example: Xbox surveys exclude repeat-contact dissatisfaction responses in FCR-sensitive scenarios. 

###5.2 FCR Calculation Logic 

Core logic: FCR = Number_of_contacts_resolved_on_first_touch        / Total_contacts   

Source tables: 

*   Fact_Interaction 
    
*   Fact_Case 
    
*   Fact_ContactResolution 
    

LOB-specific logic may apply: 

*   For Xbox, “repeat within 72 hours” may be excluded depending on contact type. 
    
*   For Devices Commercial, multi-agent escalations may be counted differently. 
    

###5.3 HR (Handle Rate) Logic 

HR = Handled_Volume / Productive_Hours   

Sources: 

*   Fact_HandleVolume 
    
*   Fact_WorkforceTime 
    
*   Telephony feeds (e.g., IEX, Genesis) 
    

Normalization steps: 

*   Deduplicate interactions 
    
*   Convert non-phone/chat volumes to standardized units 
    
*   Exclude non-productive exceptions (training, PTO, coaching) 
    

###5.4 KPI-to-Level Mapping Logic (APL Rules) 

KPI values are mapped to Levels using thresholds defined per LOB: 

Example (illustrative): 

| KPI | Level 1 | Level 2 | Level 3 | Level 4 | Level 5  |
| --- | --- | --- | --- | --- | --- |
| CSAT | <4.3 | 4.3–4.54 | 4.55–4.75 | 4.76–4.85 | >4.85 |
| FCR | <70% | 70–79% | 80–85%  | 86–92% | >92% |
| HR | <75 | 75–89 | 90–99 | 100–110| >110 |

Each threshold is configurable by LOB, by region, or by operational cycle. 

##6. ACL Reporting: Pages and Use Cases 

###6.1 General Overview Page 

Purpose: 

*   Understand productive advocate population 
    
*   View all-up average ACL 
    
*   Identify imbalance between quality and productivity 
    
Common business uses: Weekly operational review, site rhythm, coaching planning. 

###6.2 Drill-Down Page 

Users can define any hierarchy (e.g., LOB → Vendor → Site → Channel). 

 The order of selection dynamically defines the drill path. 

Used for: 

*   Root cause analysis 
    
*   Vendor governance 
    
*   Regional management insights 
    

###6.3 Channel Overview (Phone vs Chat) 

Shows performance segmentation by support modality. 

Example insights: 

*   Chat → higher HR 
    
*   Phone → higher CSAT on complex scenarios 
    
*   Xbox Chat volume spikes directly impacting FCR 
    

###6.4 Global Overview 

Microsoft-only view for comparing DP performance across countries. 

###6.5 Tenure Analysis 

Breaks down performance by advocate tenure group. 

Management insights: 

*   New hires failing to reach Level 3 → onboarding gap 
    
*   Highly tenured low performers → coaching saturation → potential PM actions 
    
*   Highly tenured high performers → candidates for shadowing or best practice sharing 
    

###6.6 Top vs Bottom Performance Analysis 

*   Compares top/bottom 25% or 50% performers. 

*   Used to quantify potential uplift if lower performers reach median levels. 

*   This page is frequently used in MBR/QBR discussions.