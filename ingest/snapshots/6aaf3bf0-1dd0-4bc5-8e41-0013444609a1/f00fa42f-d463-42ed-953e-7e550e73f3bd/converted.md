# Delivery-Partner-Performance-Insights

#Delivery Partner Performance Insights

##I. Overview
The Delivery Partner Performance Insights dashboard provides a unified platform for tracking and analyzing key metrics related to delivery partner operations. It enables users to monitor survey results, case volumes, collaboration activities and operational performance across various dimensions.

##II. Dashboard Pages Description 
| Page Name                     | Description                                                                 | Link               |
|------------------------------|-----------------------------------------------------------------------------|--------------------|
| DfM Surveys                  | Displays survey results and feedback related to delivery partner performance and customer satisfaction. | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/8811cf18921e06814133?experience=power-bi |
| DfM Volumes (Agent Details)  | Shows detailed case and ticket volumes at the agent level, enabling granular performance analysis.       | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/097f56d104af463ac3e5?experience=power-bi |
| DfM Volumes                  | Presents overall case and ticket volumes, highlighting trends and workload distribution.                | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/d9ec15051ba60e6c2264?experience=power-bi |
| DfM Collaborations           | Analyzes collaboration activities between teams and partners, including ticket and SAP interactions.    | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/9883f6d899fbf33468b7?experience=power-bi |
| DfM CWT                      | Focuses on case wait times (CWT), providing insights into delays and process bottlenecks.                | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/f6148871bc54ed3e21fe?experience=power-bi |
| Failed Chat                  | Tracks failed chat interactions, helping to identify issues in customer engagement or support.          | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/7d59d3a00dc5cd038ffe?experience=power-bi |
| Chat Volume                  | Summarizes the volume of chat interactions over time, supporting analysis of support demand.             | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/6f96cc45f8c447a655af?experience=power-bi |
| Volumes by Months            | Breaks down ticket volumes by month to reveal trends and patterns.                     | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/dec233589f8e699c6957?experience=power-bi |
| Technology and SAP           | Show technology area and SAP for targeted analysis.            | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/24cae56401676365311b?experience=power-bi |
| New PCY    | Provides insights into new PCY  | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/f7b86a120d0812060dd6?experience=power-bi |
| PTAs       | Provides insights into vendor  | https://msit.powerbi.com/groups/me/apps/94bbeceb-d6f8-4832-8c2b-c850227e617b/reports/670bad16-5f02-417e-a7b9-86f76d27b010/20071f7b6535e79f06fb?experience=power-bi |

###Delivery Partner Performance Insights Key Dashboard
####2.1. DFM Volumes
- Managers use this report to get a view of volume of Completed, Created & Acknowledged tickets. It covers:

    - Volume/Count of tickets
    - DTC (average & 75th percentile)
    - CWT (Average-10/60 mins)
    - CWT & IR missed percentage
- The data can be filtered through date, Originating system, SAPPath, CurrentQueue, Case Status, Ticketlanguage, SupportAreaName, ServiceofferingLevel, CreateDateTime, AckowledgeDateTime, CompletedDateTime & more.
- The data is scoped for the respective Delivery Partner & PODs
####2.2. DFM Surveys

- This page gives the insights on surveys through CSAT, SSAT, CVR, Ratings and survey modalities.
- The details can be looked at from various perspectives such as date, technology, PCY, Language or closed date.
- Including other parameters, it can also be filtered through initial/current queue/manager/TA attributes of the surveyed ticket.
####2.3. DFM Collaborations
- This page gives the details of L1, L2 collaborations, the respective current & initial SBU, Ticket vendor vs Collaboration vendor & underlying raw data.
- The data can be filtered through Create, Acknowledged & Closed times, collab state, Primary & Secondary TA & more.
####2.4. DFM Volumes (Agent details)
- Managers use this report to get a view of volume of Completed, Created & Acknowledged tickets through the agent level details. It covers:

    - Volume/Count of tickets
    - DTC (average & 75th percentile)
    - CWT (Average-10/60 mins)
    - CWT & IR missed percentage
    - Total tickets vs the unique agents
- The data can be filtered through date, Originating system, SAPPath, CurrentQueue, Case Status, Ticketlanguage, SupportAreaName, ServiceofferingLevel, CreateDateTime, AckowledgeDateTime, CompletedDateTime & more.
- The data is scoped for the respective Delivery Partner & PODs.
####2.5. DFM CWT
- This page has further details on CWT. Over & above the details in DfM Volume, it gives the deeper insights on CWT <10 mins & CWT <60 mins. It shows the CWT split across technologies, language, support channel & current queue.
- The data can be filtered through date, Originating system, SAPPath, CurrentQueue, Case Status, Ticketlanguage, SupportAreaName, ServiceofferingLevel, CreateDateTime, AckowledgeDateTime, CompletedDateTime & more.
- The data is scoped for the respective Delivery Partner & PODs.

##III. Key Considerations
- Data Accuracy and Completeness: Ensure the data is up-to-date and covers all relevant cases and partners.
- Confidentiality: Be mindful of sensitive information, especially when sharing agent-level or customer-level data