# Consumer Presales Overview and Business Context

## 1. Overview and business purpose

The Consumer Presales business assists non-commercial customers in purchasing products after those customers initiate conversations by phone or messaging through Microsoft websites such as Microsoft.com and Surface.com. Advocates greet customers, identify their needs, and guide them through the purchase process, including creating carts and linking cases in Dynamics for Consumer (DfC). Linking DfC cases with orders is known as fortification and enables sales and performance tracking.

## 2. Business workflows and scenarios

The source embeds the Consumer Presales KPI HeatMap:

![Consumer Presales KPI HeatMap](https://dev.azure.com/MSSCOE/02cb42ab-5134-46c3-88c6-cdc30498f276/_apis/git/repositories/4f6a56a3-78dc-4183-9c86-f4f180a95bf6/items?path=/.attachments/Consumer%20Presales%20-%20KPI%20HeatMap.png&versionDescriptor%5BversionOptions%5D=0&versionDescriptor%5BversionType%5D=0&versionDescriptor%5Bversion%5D=main&resolveLfs=true&%24format=octetStream&api-version=5.0)

### Customer interaction

Customers contact Consumer Presales by phone or messaging. An advocate greets and acknowledges the customer, creates a new case in DfC, and searches for the customer's details to determine whether they are an existing customer. If the customer has an existing Microsoft Store Account (MSA), the advocate links the case to that account.

The advocate seeks to understand the customer's needs. Technical or billing support needs are transferred to the appropriate team. When the customer wants to purchase a Microsoft product, the advocate guides the customer through the purchasing process.

During the conversation, advocates assign codes that classify the interaction and support reporting and DP management. Issue Resolution Classification (IRC) records the actions taken by the advocate to resolve the customer's issue. Additional DfC fields known as Part B provide deeper interaction insight. Part B details are available in `UDPMLGCS.vwDimServiceRequestEntityCAPS`.

### Sales process

Advocates identify customer needs, provide product information, and discuss the best solution. If the customer decides to purchase, the advocate creates a cart in the MSA with the agreed products and quantities, then shares it with the customer for final payment.

The advocate ensures that the DfC case is linked with the MSA so the purchase and case are connected. This linking process is fortification. The customer enters payment details and completes the purchase.

The complete process is called Purchase On Behalf Of (POBO). It lets advocates assist customers with product purchases without directly handling payment information. This supports privacy and security compliance while providing a seamless customer experience.

### Escalation process

Escalation moves a customer issue to a higher tier for resolution when it is beyond the initial advocate's control or expertise, such as website or shipment issues.

1. **Internal escalation:** Advocates first attempt to resolve the issue using resources and expertise available within the team.
2. **External escalation:** If the issue cannot be resolved internally, it is escalated to a specialized external, non-Consumer-Presales team. Website-functionality issues are handled by the DSS team. Shipment issues are handled by Fulfillment Team 4 (FT4).

## 3. Frequently asked questions and key considerations

### What is POBO?

POBO means Purchase On Behalf Of. Advocates assist customers in purchasing products without directly handling payment information. All Consumer sales use this process.

### Which tools do advocates use for the Presales process?

The two common tools are:

- **Dynamics for Consumer (DfC):** A CRM system for logging and managing customer cases.
- **Microsoft Store Account (MSA):** An account used to track customer purchases and link cases to orders.

### When are escalation and transfer needed?

Escalation moves a customer issue to a higher resolution tier, often involving specialized teams. Transfer moves a customer to a different team or advocate specializing in the product or issue being discussed.

## 4. Metric definitions

| Term | Definition |
| --- | --- |
| Avg. Handled Time | The average time an advocate spends talking to a customer: either the phone conversation length or the time between the first and last Live Engage message, measured in minutes. |
| Sales Prospect | The total number of sales that the advocate believes are potential or future sales prospects, where the disposition is Sales or PreSales. |
| Offered (Queue) | Calls offered to vendor plus messaging offered to advocates. |
| Handled | The combined number of cases handled by phone and chat by a human. |
| Abandon Rate % | The percentage of inbound calls terminated by the caller before reaching an agent or receiving any service. |
| Service Level | The percentage of interactions or cases that meet a predefined service standard within a specified time frame. |
| Case Conversion Rate | Created Cases divided by Total Orders. |
| 5 Scale Total Surveys | The count of surveys with a rating of 1, 2, 3, 4, or 5. |
| CSAT | The average customer survey rating from 1 to 5 for the question, "How satisfied are you with this Microsoft Experience?" |
| POBO Orders | The total number of orders made through POBO sales. |
| POBO Revenue | The total amount of POBO revenue. |
| Sales Prospect Conversion | Sales Prospect divided by Total Orders. |

## 5. Consumer Presales reports

| Report name | Link |
| --- | --- |
| Consumer Delivery Partner Report | [Consumer Delivery Partner Report - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/ce5f0d34-f5ad-4173-8e26-50f1bf7ef519/ReportSectione1d984e990bd47f8edef?experience=power-bi) |
| RDS Monthly Report | [RDS Monthly Report - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/44b3635c-c257-45fc-ab15-a92930b6eadb/642d32ee856494cd09bc?experience=power-bi) |
| Consumer Presales - Quick Start Report | [Consumer Presales - Quick Start Report - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/e5a53915-4936-4f38-968a-7ef8635571e0/ReportSection9b4df8eaa0894a09adc8?experience=power-bi) |
| Consumer Presales ROI Dashboard | [Consumer Presales ROI Dashboard - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/a2def129-78b6-4d80-95f7-338993df0a39/ReportSection?experience=power-bi) |
| Consumer Presales Case Wellness | [Consumer Presales Case Wellness - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/4cc3e6dd-dda0-417a-9c03-780890b44e7a/ReportSection1470c64600c992e2acc2?experience=power-bi) |
| Consumer Presales Key Results | [Consumer Presales KeyResults - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/4a60ebe9-8e34-4fe3-ac19-141c00ce1389/ReportSection9f2394650059e367e444?experience=power-bi) |
| Consumer Presales LP Metrics | [Consumer Presales LP Metrics - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/1bf7a23b-9681-4771-aab5-544e0007b40f/ReportSection6d2109aadb11e9c00564?experience=power-bi) |
| Consumer Presales MBR | [Consumer Presales MBR - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/10301ed8-b858-4c82-b459-bd3385981263/ReportSection9f2394650059e367e444?experience=power-bi) |
| Consumer Presales MS Complete Product Dashboard | [Consumer Presales MS Complete Product Dashboard - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/f806a2c3-e48e-4c27-a994-799cad8f12ba/ReportSection?experience=power-bi) |
| Consumer Presales Product Details | [Consumer Presales Product Details - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/c3f9508f-24eb-43b6-b265-33701839e8a7/ReportSection1470c64600c992e2acc2?experience=power-bi) |
| Cross Team Transfer Report | [Cross Team Transfer Report - Power BI](https://msit.powerbi.com/groups/403be4e3-3c5f-46d2-ae47-c11a6664cf05/reports/e1ae8520-b9a1-4927-a4b3-e0bf6253d2da/ReportSection4534719c109169990049?experience=power-bi) |
