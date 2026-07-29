# Reporting View Entity Relationships

## Visible text

- Reporting View
- Dimenssion Entity
- Mapping Entity
- Special Fact Entity
- DimRootCause
- DimSAP
- DimSAP_Current
- DimSAP_Initial
- DimLanguage
- DimGeography
- DimQueue
- DimTime
- DimCommonFilter
- FactServiceRequest
- FactSurvey
- FactTask
- FactOpenBacklog
- MapTransferredSR
- MapICMBLink
- MapVendorPermission

## Nodes

- DimRootCause — dimension entity.
- DimSAP — dimension entity.
- DimSAP_Current — dimension entity.
- DimSAP_Initial — dimension entity.
- DimLanguage — dimension entity.
- DimGeography — dimension entity.
- DimQueue — dimension entity.
- DimTime — dimension entity.
- DimCommonFilter — dimension entity.
- FactServiceRequest — special fact entity.
- FactSurvey — special fact entity.
- FactTask — special fact entity.
- FactOpenBacklog — special fact entity.
- MapTransferredSR — mapping entity.
- MapICMBLink — mapping entity.
- MapVendorPermission — mapping entity.

## Connections

- FactServiceRequest → DimRootCause — arrow shown toward the dimension entity.
- FactServiceRequest → DimSAP — arrow shown toward the dimension entity.
- FactServiceRequest → DimSAP_Current — arrow shown toward the dimension entity.
- FactServiceRequest → DimSAP_Initial — arrow shown toward the dimension entity.
- FactServiceRequest → DimLanguage — arrow shown toward the dimension entity.
- FactServiceRequest → DimGeography — arrow shown toward the dimension entity.
- FactServiceRequest → DimQueue — arrow shown toward the dimension entity.
- FactServiceRequest → DimTime — arrow shown toward the dimension entity.
- FactServiceRequest → DimCommonFilter — arrow shown toward the dimension entity.
- FactSurvey → DimRootCause — arrow shown toward the dimension entity.
- FactSurvey → DimSAP — arrow shown toward the dimension entity.
- FactSurvey → DimSAP_Current — arrow shown toward the dimension entity.
- FactSurvey → DimSAP_Initial — arrow shown toward the dimension entity.
- FactSurvey → DimLanguage — arrow shown toward the dimension entity.
- FactSurvey → DimGeography — arrow shown toward the dimension entity.
- FactSurvey → DimQueue — arrow shown toward the dimension entity.
- FactSurvey → DimTime — arrow shown toward the dimension entity.
- FactSurvey → DimCommonFilter — arrow shown toward the dimension entity.
- FactTask → DimRootCause — arrow shown toward the dimension entity.
- FactTask → DimSAP — arrow shown toward the dimension entity.
- FactTask → DimSAP_Current — arrow shown toward the dimension entity.
- FactTask → DimSAP_Initial — arrow shown toward the dimension entity.
- FactTask → DimLanguage — arrow shown toward the dimension entity.
- FactTask → DimGeography — arrow shown toward the dimension entity.
- FactTask → DimQueue — arrow shown toward the dimension entity.
- FactTask → DimTime — arrow shown toward the dimension entity.
- FactTask → DimCommonFilter — arrow shown toward the dimension entity.
- FactOpenBacklog → DimRootCause — arrow shown toward the dimension entity.
- FactOpenBacklog → DimSAP — arrow shown toward the dimension entity.
- FactOpenBacklog → DimSAP_Current — arrow shown toward the dimension entity.
- FactOpenBacklog → DimSAP_Initial — arrow shown toward the dimension entity.
- FactOpenBacklog → DimLanguage — arrow shown toward the dimension entity.
- FactOpenBacklog → DimGeography — arrow shown toward the dimension entity.
- FactOpenBacklog → DimQueue — arrow shown toward the dimension entity.
- FactOpenBacklog → DimTime — arrow shown toward the dimension entity.
- FactOpenBacklog → DimCommonFilter — arrow shown toward the dimension entity.
- FactServiceRequest → MapTransferredSR — arrow shown toward the mapping entity.
- FactServiceRequest → MapICMBLink — arrow shown toward the mapping entity.
- DimCommonFilter → MapVendorPermission — arrow shown toward the mapping entity.

## Groups

- Dimenssion Entity: DimRootCause; DimSAP; DimSAP_Current; DimSAP_Initial; DimLanguage; DimGeography; DimQueue; DimTime; DimCommonFilter.
- Mapping Entity: MapTransferredSR; MapICMBLink; MapVendorPermission.
- Special Fact Entity: FactServiceRequest; FactSurvey; FactTask; FactOpenBacklog.

## Narrative

The Reporting View groups entities by color: blue dimension entities, yellow mapping entities, and green special fact entities. The four special fact entities appear in the center and form a dense relationship pattern with the nine dimensions on the left; arrowheads are drawn at the dimension boxes. FactServiceRequest also points to the MapTransferredSR and MapICMBLink mapping entities on the right. Separately, DimCommonFilter points to MapVendorPermission. The legend itself spells the blue category as “Dimenssion Entity.”

## Uncertainty

- The center-to-left relationship lines cross densely. The connections above record the apparent all-to-all pattern between the four special fact entities and nine dimensions; individual crossed paths are less visually certain than the three isolated mapping-entity connections.
- The arrows document the direction of the arrowheads as drawn; the image does not define relationship cardinality or database join semantics.
