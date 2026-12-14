# MHV1 Prenatal visit openEHR target (OPT)

Operational template exported from the committed Obstetrix MHV1 fileset
closure (`Obstetric-legacy-via-generic-entry/MHV1/target-schema/mhv1-prenatal-visit.encounter.v1.fileset.json`)
via `ehrtslib` v0.22 (`C_ARCHETYPE_ROOT`, EN/SV `<ontology>`/`<component_ontologies>`,
and `L10n` annotations), with `body_weight.v2.adl` and `height.v2.adl` parsed via
`ehrtslib` v0.20 alongside v0.22 resolution to avoid a v0.22 `use_node` parse
regression (matching the sibling `.wt.json` / `.opt2`), so example-set loads stay
offline with full labels.

**Upstream:**  
https://github.com/regionstockholm/CKM-mirror-via-modellbibliotek/blob/Obstetrix-openEHR/MHV1-%20Prenatal%20visit.encounter.v1.t.json  
(branch `Obstetrix-openEHR`, CKM mirror via Modellbibliotek)

**In-repo file:** `mhv1-prenatal-visit.encounter.v1.opt`

Example sets `obx-mhv1-*` point at this OPT.
