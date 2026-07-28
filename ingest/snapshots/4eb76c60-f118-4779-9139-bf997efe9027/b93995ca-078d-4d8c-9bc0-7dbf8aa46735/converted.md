# ACL (Advocate Competency Level) Project Overview 

##1. Project Overview 

The Advocate Competency Level (ACL) initiative is a Microsoft-wide framework designed to measure, monitor, and optimize the performance competency of customer support advocates across multiple Lines of Business (LOBs) and support channels. By consolidating multiple KPIs into a standardized five-level scoring model (L1–L5), ACL provides a data-driven foundation for: 

*   Performance evaluation of advocates. 
    
*   Targeted coaching and development activities. 
    
*   Operational optimization for teams and vendors. 
    
*   Incentive planning and resource allocation. 
    

ACL is used globally across Microsoft’s delivery operations, covering internal employees and vendor partners, and spans various business units including Advertiser, Consumer, GDS, and Save Desk. 

##2. Key KPIs and Scoring Logic

ACL is built on three core KPIs that balance quality, efficiency, and customer satisfaction: 

| KPI  | Definition  | Typical Target (Level 3)  |
| --- | --- | --- |
| CSAT  | Customer Satisfaction score, typically 5-star scale  | 4.5–4.7 |
| FCR / Save Rate  | First Contact Resolution (or successful retention rate for Save Desk)  | 80–85% |
| HR / Volume Metrics |Handle Rate or processed volume per advocate | Varies by LOB|

Each KPI is mapped to a five-level competency scale: 

*   Level 1: Significantly below standard 
    
*   Level 2: Below standard 
    
*   Level 3: Expected target performance 
    
*   Level 4: Above standard 
    
*   Level 5: Significantly above standard 
    

The overall ACL score for each advocate is calculated as the average of all KPI level scores. If an advocate spans multiple LOBs or languages, performance is aggregated proportionally across relevant KPIs to ensure a balanced view. 

##3. Business Objectives 

The ACL project serves multiple strategic purposes: 

*   Provide visibility into advocate competency distribution across LOBs, sites, and vendors. 
    
*   Support data-driven coaching and development, focusing on underperforming advocates and high performers. 
    
*   Enable LOB-specific operational insights for Microsoft’s Consumer, Commercial, and Gaming products. 
    
*   Measure Time to Competency (T2C) for new hires to ensure timely onboarding and skill development. 
    
##4. Supported Business Scenarios

ACL reporting supports a common set of business scenarios that reflect how stakeholders use advocate performance data to monitor operations, identify issues, and take action.  
These scenarios are consistent across all LOBs and are grounded in the metrics and views available in the ACL reports.

### 4.1 Monitoring Overall Advocate Performance Health

ACL is used to monitor the **overall health of advocate performance** across a selected time period.
This scenario focuses on:
*   Understanding the total active advocate population
    
*   Observing the distribution of advocates across ACL Levels (L1–L5)
    
*   Tracking month-over-month changes in advocate level distribution
    
*   Analyzing how handled volume is distributed across different performance levels

### 4.2 Identifying Performance Gaps and Risk Areas

ACL enables identification of performance gaps that may require operational or coaching attention.
This scenario includes:
*   Highlighting concentration of advocates at lower ACL levels (L1–L2)
    
*   Detecting sustained low performance across consecutive months
    
*   Surfacing delivery partners, sites, or channels with persistent performance challenges

### 4.3 Coaching, Development, and Performance Improvement

ACL supports data-driven coaching and development by providing consistent performance signals over time.
This scenario focuses on:
*   Evaluating advocate progression across ACL levels
    
*   Monitoring improvement or decline in core KPI-based APL scores
    
*   Assessing performance patterns by tenure group

### 4.4 Comparing Performance Across LOBs, Channels, and Delivery Partners

ACL enables comparative analysis across multiple operational dimensions.
This scenario covers:
*   Performance comparison by LOB, channel (Phone vs Messaging), and delivery partner
    
*   Analysis of advocate and volume distribution across performance levels by site or vendor
    
*   Evaluation of metric trends across different support channels

### 4.5 Understanding Business Impact of Top and Bottom Performers

ACL is used to evaluate the business impact of performance tiers.
This scenario focuses on:
*   Comparing handled volume and success metrics between top and bottom advocate groups
    
*   Understanding how performance distribution affects overall business outcomes
    
*   Highlighting the contribution of high-performing advocates to key metrics
### 4.6 Supporting Ongoing Performance Reviews and Reporting

ACL serves as a standardized reporting framework for recurring business reviews.
This includes:
*   Monthly and quarterly performance reporting
    
*   Consistent interpretation of advocate performance across LOBs and regions
    
*   Shared understanding of ACL levels and KPI targets
    
Key elements supporting this scenario are:
*   Last Refresh Date indicators
    
*   Index and glossary pages
    
*   Consistent ACL level definitions across reports
##5. Overview of LOB-Specific Reports 

ACL knowledge bases are maintained separately for four primary LOBs, each tailored to their business context: 

| LOB  | Scope  | Core Metrics  | Unique Features | Similarities  |
| --- | --- | --- | --- | --- |
| Advertiser | Microsoft Advertising services | CSAT, FCR, HR | Focuses on campaign support, billing inquiries, and ad optimization metrics | Standard ACL scoring logic, Level 1–5 competency model |
| Consumer| Xbox, Devices Consumer| CSAT, FCR, HR | Covers general consumer support, multi-channel (phone/chat/web), includes sub-LOBs for Xbox and Devices | Uses the same KPI-to-level mapping as other LOBs, aggregate score logic |
| GDS   | Internal MS delivery operations | CSAT, FCR, HR  | Includes multiple sub-LOBs, language-specific metrics, vendor comparison | Same five-level ACL model; emphasizes comparability across sites and vendors |
| Save Desk | Customer retention (subscription cancellations) | Save Rate, Stick Rate, CSAT | Focuses on retaining customers, LTV impact, Dedicated/Non-Dedicated mode differentiation | Uses ACL scoring but Save Rate and Stick Rate replace FCR; other principles remain consistent|

Key Takeaways: 

*   All four LOBs use the five-level ACL model and rely on aggregated KPI performance to determine advocate competency. 
    
*   Metrics differ slightly by business context: Save Desk uses retention-focused metrics, Advertiser emphasizes campaign resolution, GDS tracks global delivery operations, and Consumer includes both Xbox and device support channels. 
    
*   Data granularity and segmentation vary: Consumer and Save Desk support sub-LOB and channel filters, GDS tracks site/vendor performance, Advertiser focuses on campaign/advert type. 
    
*   Consistent reporting logic: Across all reports, minimum sample size validation, statistical rounding rules, and historical aggregation are applied to ensure fair, comparable evaluation. 
    

##6. Technical Documentation & Data Model 

*   Data sources: Fact and survey tables (e.g., Fact_Survey_Data, vwAstro_AgentCommonView_MLGCS) 
    
*   Processing scripts: Python or SQL notebooks parsing KPIs and applying ACL logic. 
    
*   Aggregation: Advocate-level scoring, LOB/sub-LOB grouping, site/vendor segmentation. 
    
*   Transparency: Full calculation logic and KPI mapping documented to allow reproducibility and auditing. 
    

##7. Reporting Pages & Usage

Each ACL report includes: 

*   Overview Page: High-level distribution of advocates, KPI trends, and all-up ACL scores.
    
*   Drilldown Pages: Detailed KPI analysis by LOB, vendor, site, channel, tenure, and advocate status.
    
*   Index & Glossary: KPI targets per ACL level, LOB-specific calculation rules, and terminology definitions. 
    
*   Top vs Bottom Analysis: Identifies performance impact of top/bottom advocate segments for targeted coaching.

This structure ensures a unified yet flexible framework for evaluating advocate competency across Microsoft’s diverse business lines, while accommodating LOB-specific nuances and operational objectives.**

##8. List of Consumer Presales Reports 

    
| Report Name | Link  |
| --- | --- |
| Consumer Presales Advocate Performance Level | [Consumer Presales Advocate Performance Level - Power BI](https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/8c57a2b9-042c-4204-bad7-5f188e4e985f/cbc9ffb48958089e2e92?experience=power-bi) <br> |
| Gaming & Devices Advocate Competency Level | [Gaming & Devices Advocate Competency Level - Power BI](https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/ec0f825e-33eb-42a1-898b-70161fbe5ff0/ReportSection?experience=power-bi)|
| Modern Life Advocate Competency Level | [Modern Life Advocate Competency Level - Power BI](https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/917080e0-3adb-4955-9569-3cf14668aeb8/ReportSection?experience=power-bi) |
| Save Desk Advocate Performance Level | [Save Desk Advocate Performance Level - Power BI](https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/0d97ffe6-7289-4667-a91d-ff44f7db7b98/ac73bbc8e41161082933?experience=power-bi) |
| Advertiser Advocate Competency Level | [Advertiser Advocate Competency Level - Power BI](https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/e865c86b-ecc5-4393-b518-a5cef91f8844/ac73bbc8e41161082933?experience=power-bi)  |

