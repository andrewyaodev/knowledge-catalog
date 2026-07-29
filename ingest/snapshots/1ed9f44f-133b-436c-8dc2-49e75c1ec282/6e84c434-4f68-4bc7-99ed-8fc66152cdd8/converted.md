# PCSE

#What is "PCSE"
PCSE, also knowed as Frontline, is Partner Center Support Experience. It is an internal Microsoft support analytics and reporting framework  
used by Partner Enablement teams to monitor, analyze, and improve partner support experience across the entire case lifecycle.

#What is the process to open a case in Partner Support?
Talk with AI assistant -> Check doc -> Open a case  
[Tool User Guide: Partner: DfM Case](https://internal.evergreen.microsoft.com/en-us/topic/4cc8d9fc-47cf-7f7f-a161-950d6e48b2b0)

#What are PCSE reports used for? What kind of data is included?
1. Track partner support cases actions end‑to‑end.  
2. Provide insights for suppliers and leaders, help team to evaluate their performance in multiple areas and make business decisions.  
3. Provide Power AI-driven insights (PCSE Copilot).

PCSE case data, survey data, escalation data and labor data are included.

#What is Escalation Tier?
Escalation Tier is the severity of Escalations. Users can open esclation tickets to escalate their cases when they  
want to speed up the process.  
Escalation is more important with the higher tier value.

1. T1 – No T2 Or T3 Escalation：Case not escalated to T2/T3/T4/T5  
2. T2 :  
   T2 – Active Escalation: There are 1+ DfM Collab with Case State = Open AND with RootCauseLevel3 = "Handled by DP T2".  
   T2 – Resolved Escalation: There are 1+ DfM Collab with Case State = Closed AND with RootCauseLevel3 = "Handled by DP T2".  
3. T3 :  
   T3 – Active Escalation: There are 1+ DfM Collab with Case State = Open AND with RootCauseLevel3 = "Handled by FTE T3"/"Handled by SEM"/"Handled by PTA".  
   T3 – Resolved Escalation: There are 1+ DfM Collab with Case State = Closed AND with RootCauseLevel3 = "Handled by FTE T3"/"Handled by SEM"/"Handled by PTA".  
4. T4 :  
   T4 – Active Escalation: There are 1+ DfM Collab with Case State = Open AND with Queue starts with "CSS PE Global Infosys...".  
   T4 – Resolved Escalation: There are 1+ DfM Collab with Case State = Closed AND with Queue starts with "CSS PE Global Infosys...".  
5. T5 :  
   T5 – Active Escalation: There are 1+ IcMs linked to the DfM parent case AND IcM state = "Resolved".  
   T5 – Resolved Escalation: There are 1+ IcMs linked to the DfM parent case AND IcM state <> "Resolved".  

Note: A case should only be categorized in 1 escalation level at any one time and that must be the highest level it reached according to the ranking order

#What is SAP?
SAP is support area place, it shows which area the case is related to.  
Normally it is the combination of Product Name, Support Topic and Support SubTopic.

#Main PCSE reports
**PCSE Key Results**: It shows the most important KPIs in different dimensions such as Delivery Team, SAP  
and mostly used by the leaders.  
**PCSE Supplier - Export/PCSE Supplier**: It shows the important KPIs but is designed for Supplier teams.
If they need the data in it, they should access to the export report.

Access to the Report Hub to check more PCSE reports: [Partner Enablement Report Hub](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/32324d01-808a-4976-b4aa-1a07229c30ff/ReportSectioncb26206deb9d60c059d6?experience=power-bi)
