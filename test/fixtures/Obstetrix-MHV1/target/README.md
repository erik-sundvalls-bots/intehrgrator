# MHV1 Prenatal visit openEHR target (OPT)

Operational template exported from the committed Obstetrix MHV1 fileset
closure (`Obstetric-legacy-via-generic-entry/MHV1/target-schema/mhv1-prenatal-visit.encounter.v1.fileset.json`)
via `ehrtslib` v0.22 with `normalizeAdl14ForEhrtslib` (normalizing ADL 1.4 bare
`DV_ORDINAL` shorthands and node-id-less `use_node` paths before resolving so
`alcohol_audit.v0`, `body_weight.v2`, and `height.v2` resolve alongside the
other archetypes with zero bare `at`-codes) and `serializeOperationalTemplateToOptXml`
(`C_ARCHETYPE_ROOT`, EN/SV `<ontology>`/`<component_ontologies>`, and `L10n` annotations).

**Upstream:**  
https://github.com/regionstockholm/CKM-mirror-via-modellbibliotek/blob/Obstetrix-openEHR/MHV1-%20Prenatal%20visit.encounter.v1.t.json  
(branch `Obstetrix-openEHR`, CKM mirror via Modellbibliotek)

**In-repo file:** `mhv1-prenatal-visit.encounter.v1.opt`

Example sets `obx-mhv1-*` point at this OPT.
