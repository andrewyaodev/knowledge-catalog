# Data-&-Logic


#Business Flow (Data & Reporting Perspective) 

This section outlines the end-to-end flow of how support data for Dev & Learning Programs moves through the system, from customer action to reporting. 

##High-Level Workflow: 

###1.  Customer submits a Service Request (SR)
    

*   Customers from Dev & Leaning programs open tickets via support channels (Chat, Email, Phone, Web).
    

*   Each SRs is tied to a Product Family/ Product Name that represents a specific program (e.g., Windows Developer Center, Enterprise Skills Initiative…) .
    

###2.  Support Case is handled 
    

*   The case is routed to a support agent.
    

- During the case lifecycle:
  - It may be transferred, escalated (ICM, bug, Collaboration Task), or resolved.
  - Tasks may be created if collaboration is needed.
  - Root Cause may be tagged to help understand the issue category.
    

###3.  Survey is sent 
    

*   After closure, a survey is sent to the customer.
    

*   The survey responses are captured and linked back to the original SR. 
    

###4.  Data is captured in Fact Tables 
    

All the above stages generate structured records in 
    

*   FactServiceRequest 
    

*   FactTask 
    

*   FactSurvey 
    

*   BridgeICMBugToSR (for escalations)
    

*   Each record includes keys to dimensions like Product Name, Language, Region, Site, Queue, etc. 
    

###5.  Reporting Layer Processes the Data
    

*   Power BI reports connect to views that transform raw data into report-friendly models. 
    

*   Metrics like CSAT, IPD, Misroutes, escalations, backlog aging, and root causes are calculated at program level using Product Name. 
    

###6.  Users view the reports by Role & Site 
    

*   Vendor users see only data for their own sites.
    

*   Internal stakeholders can view aggregated or program-specific performance.
    

*   All data is filtered by time (from July 2024 onward), and updated regularly.

![image.png](/.attachments/image-f97dbf71-cffc-4e17-a6c8-5b4e2a8f999e.png)