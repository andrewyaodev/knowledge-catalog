# 📘 FAQ / Common Questions – Partner Program Concierge❓

This section captures frequently asked questions related to Partner Program Concierge reports, data flows, metrics, and access.  
The goal is to provide clear, reusable explanations for BI, ETL, operations, and stakeholders.


## 1. Why are some Concierge cases missing from the report?
Cases may be excluded if upstream attributes are incomplete, if ETL pipelines haven't loaded the latest data, or if the case type is not included in the Concierge reporting scope.


##2. Why do metrics vary across different Concierge dashboards (MBR, Operational, Supplier)?
Each dashboard uses different KPI definitions, filters, or reporting windows. Variance is expected unless explicitly aligned across dashboards.


##3. Why does the report not show the latest case, SLA, or activity data?
Data only appears after the next successful semantic model refresh. If an upstream system sends delayed updates, the report will also lag.


##4. When will newly added Concierge fields appear in the report?
A field must pass through ETL onboarding, semantic model updates, and dataset refresh. Missing values usually mean one of these steps is not yet completed. This process will go through UAT first, then go to PROD after stakeholders confirms the UAT versions.


##5. Why are UAT and Production showing different Concierge results?
UAT uses isolated pipelines and rolls out draft visualizations, so it may not reflect the most recent logic or data. Production shows final, validated data.


##6. How often do Concierge datasets refresh?
Refresh frequencies vary by environment and deployment pipeline, but usually twice per day. Reports reflect data only after the corresponding dataset has refreshed successfully.


##7. Why do some fields appear blank even though source systems show values?

Possible reasons:

- Field not onboarded to the semantic model  
- Null or inconsistent values upstream  
- Delayed ETL processing  
- Field filtered out by report-level logic  


##8. How do I request access to Concierge dashboards?
Access is controlled by Azure AD security groups. Users must be added to the appropriate Read/Export group before permissions are granted. Please submit COE form for the access.


##9.  How long does it take for access changes to take effect?
Access updates depend on Azure AD sync and workspace permission refresh. Propagation may take several minutes or longer depending on service caching (~12 hours after being added to the security groups).


##10. Can temporary business logic or workarounds be applied?
Yes. BI can provide temporary columns/measures to unblock stakeholders while waiting for upstream fixes or model updates.


##11. Why do Supplier-level metrics sometimes show high variance?
Supplier metrics depend on multi-source joins (Service Request, Activity, Wellness). Variance occurs if any join path has missing or delayed data.


##12. How do I raise new data or metric change requests?
Requests outside current reporting scope should be logged as backlog items, so BI and Platform teams can review and schedule properly. Please submit COE form if you have any requests.


##13. Are KPI definitions standardized across all Concierge reports?
Not always. Some KPIs differ by dashboard purpose (engagement vs. operational vs. supplier views). Alignment requires explicit cross-team agreement.