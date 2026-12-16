# MHV1 Prenatal visit openEHR target (OPT)

Operational template flattened from the Obstetrix MHV1 Better web template
and committed so example-set loads stay offline.

**Upstream:**  
https://github.com/regionstockholm/CKM-mirror-via-modellbibliotek/blob/Obstetrix-openEHR/MHV1-%20Prenatal%20visit.encounter.v1.t.json  
(branch `Obstetrix-openEHR`, CKM mirror via Modellbibliotek)

**In-repo legacy file:** `mhv1-prenatal-visit.encounter.v1.opt` (retained as a
regression fixture for OPT exports lacking `<term_definitions>`).

Example sets `obx-mhv1-*` now point at the cleanly resolved Web Template
`test/fixtures/Obstetric-legacy-via-generic-entry/MHV1/target-schema/mhv1-prenatal-visit.encounter.v1.wt.json`,
which preserves full template labels across 26 languages including `en` and `sv`.
