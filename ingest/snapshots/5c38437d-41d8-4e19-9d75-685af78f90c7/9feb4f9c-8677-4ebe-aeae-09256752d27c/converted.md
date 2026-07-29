## 1. Fact Tables (13)

| # | Table Name | Definition |
|---|-----------|------------|
| 1 | `udpcaps.vwFactServiceRequestActivity` | Records individual activities and interactions within partner service requests. Tracks engagement touchpoints, activity types, timestamps, and associated metadata for each service request lifecycle event. |
| 2 | `udpcaps.vwFactSurvey` | Stores survey response data collected from partners. Contains satisfaction scores, response dates, survey types, and links to the associated service requests or engagements that triggered the survey. |
| 3 | `udpcaps.vwFactMCPPPCIMetricHistory` | Tracks historical Partner Capability Index (PCI) metric values over time for Microsoft Cloud Partner Program (MCPP) partners. Captures snapshot-based scoring across solution areas and performance categories. |
| 4 | `udpcaps.vwFactMCPPPartnerCapabilityScore` | Stores the computed capability scores for MCPP partners. Contains scoring breakdowns by solution area, designation thresholds, and achievement indicators used in partner program qualification. |
| 5 | `udpcaps.vwFactPartnerMCPPMembership` | Records partner membership status and enrollment details within the Microsoft Cloud Partner Program. Tracks membership levels, enrollment dates, renewal status, and program participation. |
| 6 | `udpcaps.vwFactPartnerBenefit` | Tracks partner benefits utilization and entitlements. Contains records of benefits assigned to partners, usage status, activation dates, benefit types, and consumption metrics. |
| 7 | `udpcaps.vwFactCEDBusinessProcessFlows` | Captures Customer Engagement Delivery (CED) business process flow stages. Tracks the progression of service engagements through defined workflow stages, including stage transitions and timestamps. |
| 8 | `udpcaps.vwFactActivityNotes` | Stores free-text notes and annotations attached to service request activities. Contains note content, authorship, creation timestamps, and links to parent activities or service requests. |
| 9 | `udpcaps.vwFactServiceRequest` | Contains the master record for each partner service request. Stores request creation date, current status, assigned resources, priority, resolution details, and overall request-level attributes. |
| 10 | `udpcaps.vwFactSurveyVerbatimML` | Stores machine learning-processed verbatim (free-text) responses from partner surveys. Contains sentiment analysis results, topic classification, and extracted themes from open-ended feedback. |
| 11 | `udpcaps.vwFactSurveyInvitations` | Tracks survey invitations sent to partners. Records invitation dates, delivery status, response status, associated service requests, and links to completed survey responses. |
| 12 | `udpcaps.vwFactActivityTasks` | Records individual tasks within service activities. Contains task assignments, due dates, completion status, task types, and links to parent service request activities. |
| 13 | `udpcaps.vwFactMCPPPCIQualificationHistory` | Tracks the historical qualification status of partners against PCI thresholds. Records when partners achieved or lost qualification for specific solution designations over time. |

---

## 2. Dimension Tables (16)

| # | Table Name | Definition |
|---|-----------|------------|
| 14 | `udpcaps.vwDimPartner` | Master dimension for partner organizations. Contains partner global ID, partner name, partner type, organizational hierarchy, and demographic attributes used to identify and classify partners. |
| 15 | `udpcaps.vwDimGeography` | Geographic dimension providing location hierarchies. Contains country/region, area, subsidiary, and geographic grouping attributes used to filter and aggregate data by location. |
| 16 | `udpcaps.vwDimDataSource` | Identifies the originating data source or system for service request activities. Used to distinguish between different intake channels, programs, and reporting sources (e.g., PSAS, CED, TPD). |
| 17 | `udpcaps.vwDimGTMService` | Go-To-Market (GTM) service dimension. Defines the catalog of services offered to partners, including service names, service categories, delivery models, and service lifecycle attributes. |
| 18 | `udpcaps.vwDimServiceRequestStatus` | Dimension for service request status values. Provides status labels, status categories (e.g., Open, In Progress, Closed), and status groupings used for reporting and filtering. |
| 19 | `udpcaps.vwDimSubService` | Sub-service dimension providing granular service classification. Contains sub-service names, parent service mappings, and detailed service taxonomy used to categorize specific engagement types. |
| 20 | `udpcaps.vwDimSupportTopic` | Support topic taxonomy dimension. Defines the hierarchical topic structure (Level 1/2/3) used to classify the subject matter of service requests and partner inquiries. |
| 21 | `udpcaps.vwDimDate` | Standard date dimension table. Contains calendar attributes including year, quarter, month, week, day, fiscal period mappings, and date-based flags used for time-based analysis and reporting. |
| 22 | `udpcaps.vwDimEmployee` | Employee/resource dimension. Contains information about Microsoft employees involved in partner service delivery, including names, roles, organizational assignments, and manager hierarchies. |
| 23 | `udpcaps.vwDimAccount` | Account dimension providing details about partner accounts in the CRM/business system. Contains account identifiers, account names, account types, and organizational attributes. |
| 24 | `udpcaps.vwDimDeliveryLanguage` | Lookup dimension for delivery languages. Provides language codes, language names, and language groupings used to track the language in which services are delivered to partners. |
| 25 | `udpcaps.vwDimFieldMotion` | Field motion dimension categorizing the type of partner engagement motion (e.g., proactive, reactive, targeted). Used to classify how and why a service engagement was initiated. |
| 26 | `udpcaps.vwDimEngagementLevel` | Engagement level dimension defining the depth or tier of partner engagement. Classifies engagements by intensity level (e.g., advisory, deep technical, strategic). |
| 27 | `udpcaps.vwDimRequestType` | Request type dimension categorizing the nature of service requests. Distinguishes between different request classifications such as consultation, technical assistance, or program support. |
| 28 | `udpcaps.vwDimMCPPProgramMetric` | Dimension defining MCPP program metrics and KPIs. Contains metric names, metric categories, solution area mappings, scoring thresholds, and metric definitions used in partner capability scoring. |
| 29 | `udpcaps.vwDimTPDTaxonomy` | Technical Pre-sales Delivery (TPD) taxonomy dimension. Provides the classification hierarchy for TPD topics, technologies, and specialization areas used in technical delivery engagements. |

---

## 3. Partner / Mapping Tables (3)

| # | Table Name | Definition |
|---|-----------|------------|
| 30 | `udpcaps.vwDMCPartnerIDLoginMapping` | Maps partner IDs to login/user identifiers in the DMC (Digital Marketing Content) system. Provides the cross-reference between partner organization IDs and individual user login credentials or accounts. |
| 31 | `udpcaps.vwDimPartnerMCPP` | Extended partner dimension specific to MCPP program attributes. Contains partner program-level details such as solutions partner designations, specializations, and program-specific statuses. |
| 32 | `udpcaps.vwDimPartnerGlobalAlliance` | Dimension for global alliance partner attributes. Identifies partners that are part of global/strategic alliance programs, including alliance tier, alliance type, and partnership classification. |

---

## 4. Campaign / List Tables (1)

| # | Table Name | Definition |
|---|-----------|------------|
| 33 | `udpcaps.vwPSASCampaignNameList` | Lookup table for PSAS campaign names and identifiers. Maps campaign codes to human-readable campaign names, used to tag service request activities to specific outreach or engagement campaigns. |

---

## Summary

| Category | Count |
|----------|-------|
| Fact Tables | 13 |
| Dimension Tables | 16 |
| Partner / Mapping | 3 |
| Campaign / List | 1 |
| **Total** | **33** |